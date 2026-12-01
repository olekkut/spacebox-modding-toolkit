import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { StudioStore } from '../src/ui/studio-store';
import type { ModHubCallbacks } from '../src/ui/mod-hub-types';
import { globalPluginRegistry, type ToolkitPlugin } from '../src/core/plugins';
import { MEDIAWIKI_PLUGIN_ID, ensureBuiltinPluginsRegistered } from '../src/ui/plugins';
import { loadWikiAddonPrefs, saveWikiAddonPrefs } from '../src/core/wiki-prefs';
import { BlocksPanel } from '../src/ui/panels/blocks-panel';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { MobsPanel } from '../src/ui/panels/mobs-panel';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { createShipBuilderController } from '../src/ui/ships/ship-builder-panel';
import { DEFAULT_NAV_PREFS } from '../src/ui/components/nav-bar';
import type { Viewer } from '../src/viewer/viewer';

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

function createMockContainer(): MockElement {
  const doc = (globalThis as unknown as { document: { createElement: (tag: string) => MockElement } }).document;
  return doc.createElement('div');
}

function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 15));
}

function installInMemoryLocalStorage(): Map<string, string> {
  const map = new Map<string, string>();
  (globalThis as unknown as Record<string, unknown>).localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
  return map;
}

describe('Milestone 2 — Panel Entity Context Actions & Exporter Plugin Hooks', () => {
  let cleanupDom: () => void;
  let store: StudioStore;
  let statuses: string[];
  let errors: string[];
  let cb: ModHubCallbacks;
  const registeredTestPluginIds: string[] = [];

  beforeEach(() => {
    cleanupDom = installMockDom();
    installInMemoryLocalStorage();
    ensureBuiltinPluginsRegistered();
    globalPluginRegistry.applyDraftState(MEDIAWIKI_PLUGIN_ID, {
      enabled: true,
      scope: 'all',
    });

    store = new StudioStore();
    statuses = [];
    errors = [];
    cb = {
      onStatus: (msg) => statuses.push(msg),
      onError: (msg) => errors.push(msg),
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };
  });

  afterEach(() => {
    while (registeredTestPluginIds.length > 0) {
      const id = registeredTestPluginIds.pop()!;
      globalPluginRegistry.unregister(id);
    }
    globalPluginRegistry.applyDraftState(MEDIAWIKI_PLUGIN_ID, {
      enabled: true,
      scope: 'all',
    });
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. gates MediaWiki #blk-wiki-btn, #it-wiki-btn, and #mo-wiki-btn on plugin enable/disable, legacy prefs, and workspace scope', () => {
    store.entities.items.set('laser_cell', {
      ID: 'laser_cell',
      Name: 'Laser Cell',
      Category: 'Components',
      Type: 'item',
      MaxStack: 64,
    });
    store.entities.itemOrder = ['laser_cell'];

    const blkEl = createMockContainer();
    const itEl = createMockContainer();
    const moEl = createMockContainer();

    const blocks = new BlocksPanel(asHtml(blkEl), store, cb);
    const items = new ItemsPanel(asHtml(itEl), store, cb);
    const mobs = new MobsPanel(asHtml(moEl), store, cb);

    blocks.mount();
    items.mount();
    mobs.mount();

    // Enabled by default -> all 3 Wiki buttons render with exact legacy IDs and label
    expect(blkEl.querySelector<MockElement>('#blk-wiki-btn')?.textContent).toContain('Wiki');
    expect(itEl.querySelector<MockElement>('#it-wiki-btn')?.textContent).toContain('Wiki');
    expect(moEl.querySelector<MockElement>('#mo-wiki-btn')?.textContent).toContain('Wiki');

    // Disable via PluginRegistry -> all 3 buttons disappear immediately
    globalPluginRegistry.disable(MEDIAWIKI_PLUGIN_ID);
    expect(blkEl.querySelector<MockElement>('#blk-wiki-btn')).toBeNull();
    expect(itEl.querySelector<MockElement>('#it-wiki-btn')).toBeNull();
    expect(moEl.querySelector<MockElement>('#mo-wiki-btn')).toBeNull();

    // Re-enable -> all 3 buttons reappear immediately
    globalPluginRegistry.enable(MEDIAWIKI_PLUGIN_ID);
    expect(blkEl.querySelector<MockElement>('#blk-wiki-btn')).not.toBeNull();
    expect(itEl.querySelector<MockElement>('#it-wiki-btn')).not.toBeNull();
    expect(moEl.querySelector<MockElement>('#mo-wiki-btn')).not.toBeNull();

    // Scope gating: restrict to standalone 'gamesets' while workspace extends 'default' -> hidden
    store.workspace.extendsMod = 'default';
    store.workspace.config = { ...(store.workspace.config ?? {}), Extends: 'default' };
    globalPluginRegistry.setScope(MEDIAWIKI_PLUGIN_ID, 'gamesets');
    expect(blkEl.querySelector<MockElement>('#blk-wiki-btn')).toBeNull();
    expect(itEl.querySelector<MockElement>('#it-wiki-btn')).toBeNull();
    expect(moEl.querySelector<MockElement>('#mo-wiki-btn')).toBeNull();

    // Switch workspace to standalone GameSet (Extends = '') -> reappears automatically
    store.workspace.extendsMod = '';
    store.workspace.config = { ...(store.workspace.config ?? {}), Extends: '' };
    store.notify('workspace');
    expect(blkEl.querySelector<MockElement>('#blk-wiki-btn')).not.toBeNull();
    expect(itEl.querySelector<MockElement>('#it-wiki-btn')).not.toBeNull();
    expect(moEl.querySelector<MockElement>('#mo-wiki-btn')).not.toBeNull();

    // Legacy saveWikiAddonPrefs(enabled: false) bridge also hides all 3 buttons
    saveWikiAddonPrefs({ ...loadWikiAddonPrefs(), enabled: false, scope: 'all' });
    expect(blkEl.querySelector<MockElement>('#blk-wiki-btn')).toBeNull();
    expect(itEl.querySelector<MockElement>('#it-wiki-btn')).toBeNull();
    expect(moEl.querySelector<MockElement>('#mo-wiki-btn')).toBeNull();

    blocks.destroy();
    items.destroy();
    mobs.destroy();
  });

  it('2. renders custom block, item, and mob entity actions, executes run() with typed entity payloads, and removes on disable', async () => {
    store.entities.items.set('plasma_core', {
      ID: 'plasma_core',
      Name: 'Plasma Core',
      Category: 'Materials',
      Type: 'item',
      MaxStack: 16,
    });
    store.entities.itemOrder = ['plasma_core'];

    const invocations: Array<{ kind: string; id: string }> = [];

    const customPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.entity-inspector',
        name: 'Entity Inspector Actions',
        version: '1.0.0',
        description: 'Adds test entity context buttons across block, item, and mob inspectors.',
        author: 'olekkut',
        category: 'tool',
        scope: 'all',
        defaultEnabled: true,
        capabilities: { entityActions: true },
      },
      activate(ctx) {
        ctx.registerEntityAction({
          id: 'test.entity:block',
          buttonId: 'test-blk-act-btn',
          label: 'Audit Block',
          icon: 'info',
          entityKinds: ['block'],
          run: (env, entity) => {
            const payload = entity as { blockId?: string };
            invocations.push({ kind: 'block', id: String(payload.blockId ?? '') });
            env.status?.(`Audited block ${String(payload.blockId ?? '')}`);
          },
        });
        ctx.registerEntityAction({
          id: 'test.entity:item',
          buttonId: 'test-it-act-btn',
          label: 'Audit Item',
          entityKinds: ['item'],
          run: (env, entity) => {
            const payload = entity as { itemId?: string };
            invocations.push({ kind: 'item', id: String(payload.itemId ?? '') });
            env.status?.(`Audited item ${String(payload.itemId ?? '')}`);
          },
        });
        ctx.registerEntityAction({
          id: 'test.entity:mob',
          buttonId: 'test-mo-act-btn',
          label: 'Audit Mob',
          entityKinds: ['mob'],
          run: (env, entity) => {
            const payload = entity as { mobId?: string };
            invocations.push({ kind: 'mob', id: String(payload.mobId ?? '') });
            env.status?.(`Audited mob ${String(payload.mobId ?? '')}`);
          },
        });
      },
    };

    registeredTestPluginIds.push(customPlugin.manifest.id);
    globalPluginRegistry.register(customPlugin);

    const blkEl = createMockContainer();
    const itEl = createMockContainer();
    const moEl = createMockContainer();

    const blocks = new BlocksPanel(asHtml(blkEl), store, cb);
    const items = new ItemsPanel(asHtml(itEl), store, cb);
    const mobs = new MobsPanel(asHtml(moEl), store, cb);

    blocks.mount();
    items.mount();
    mobs.mount();

    const blkBtn = blkEl.querySelector<MockElement>('#test-blk-act-btn');
    const itBtn = itEl.querySelector<MockElement>('#test-it-act-btn');
    const moBtn = moEl.querySelector<MockElement>('#test-mo-act-btn');

    expect(blkBtn).not.toBeNull();
    expect(itBtn).not.toBeNull();
    expect(moBtn).not.toBeNull();

    blkBtn?.click();
    itBtn?.click();
    moBtn?.click();
    await flushAsync();

    const activeBlockId = store.workspace.projects[0]?.meta.blockId ?? '';
    expect(invocations).toEqual([
      { kind: 'block', id: activeBlockId },
      { kind: 'item', id: 'plasma_core' },
      { kind: 'mob', id: 'mineral_parasite' },
    ]);
    expect(statuses).toContain(`Audited item plasma_core`);
    expect(errors).toEqual([]);

    // Disabling removes all 3 custom buttons immediately
    globalPluginRegistry.disable(customPlugin.manifest.id);
    expect(blkEl.querySelector<MockElement>('#test-blk-act-btn')).toBeNull();
    expect(itEl.querySelector<MockElement>('#test-it-act-btn')).toBeNull();
    expect(moEl.querySelector<MockElement>('#test-mo-act-btn')).toBeNull();

    blocks.destroy();
    items.destroy();
    mobs.destroy();
  });

  it('3. surfaces custom plugin exporters in OverviewPanel alongside gated MediaWiki Pack export', async () => {
    let exportedCount = 0;
    const exporterPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.csv-exporter',
        name: 'CSV Balance Exporter',
        version: '1.0.0',
        description: 'Exports balance spreadsheets.',
        author: 'olekkut',
        category: 'exporter',
        scope: 'all',
        defaultEnabled: true,
        capabilities: { exporters: true },
      },
      activate(ctx) {
        ctx.registerExporter({
          id: 'test:export-csv',
          label: 'Export Balance Table (.csv)',
          extensions: ['.csv'],
          description: 'Export CSV balance sheet',
          exportWorkspace: (env) => {
            exportedCount++;
            env.status?.('Exported CSV balance sheet');
          },
        });
      },
    };

    registeredTestPluginIds.push(exporterPlugin.manifest.id);
    globalPluginRegistry.register(exporterPlugin);

    const ovEl = createMockContainer();
    const ov = new OverviewPanel(asHtml(ovEl), store, cb);
    ov.mount();

    expect(ovEl.querySelector<MockElement>('#ov-export-wiki-zip')).not.toBeNull();
    const csvBtn = ovEl
      .querySelectorAll<MockElement>('.ov-plugin-exporter-btn')
      .find((b) => b.dataset.exporterId === 'test:export-csv');
    expect(csvBtn).toBeDefined();

    csvBtn?.click();
    await flushAsync();
    expect(exportedCount).toBe(1);
    expect(statuses).toContain('Exported CSV balance sheet');

    // Disabling MediaWiki hides #ov-export-wiki-zip while keeping custom plugin exporter visible
    globalPluginRegistry.disable(MEDIAWIKI_PLUGIN_ID);
    expect(ovEl.querySelector<MockElement>('#ov-export-wiki-zip')).toBeNull();
    expect(ovEl.querySelectorAll<MockElement>('.ov-plugin-exporter-btn')).toHaveLength(1);

    // Disabling custom exporter removes #ov-plugin-exporters section cleanly
    globalPluginRegistry.disable(exporterPlugin.manifest.id);
    expect(ovEl.querySelector<MockElement>('#ov-plugin-exporters')).toBeNull();

    ov.destroy();
  });

  it('4. renders and executes ship entity context actions in ShipBuilderPanel without disturbing existing toolbar IDs', async () => {
    const rawHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
    const bodyInner = (bodyMatch?.[1] ?? '').replace(/<script[\s\S]*?<\/script>/gi, '');

    const doc = document as unknown as {
      documentElement: MockElement;
      body: MockElement;
      getElementById?: (id: string) => MockElement | null;
      querySelector?: (sel: string) => MockElement | null;
      querySelectorAll?: (sel: string) => MockElement[];
    };
    doc.body.innerHTML = bodyInner;
    doc.getElementById = (id: string) => doc.documentElement.querySelector(`#${id}`);
    doc.querySelector = (sel: string) => doc.documentElement.querySelector(sel);
    doc.querySelectorAll = (sel: string) => doc.documentElement.querySelectorAll(sel);

    const win = window as unknown as Record<string, unknown>;
    const winTarget = new MockElement('WINDOW');
    win.addEventListener = (ev: string, fn: (e: unknown) => void) => winTarget.addEventListener(ev, fn);
    win.removeEventListener = (ev: string, fn: (e: unknown) => void) => winTarget.removeEventListener(ev, fn);

    const stubViewer = {
      tool: 'remap',
      onPick: () => {},
      onHover: () => {},
      fit: () => {},
      snap: () => {},
      setAutoRotate: () => {},
      setGrid: () => {},
      setHighlight: () => {},
      setCropBox: () => {},
      setGhost: () => {},
      requestRender: () => {},
      registerModel: () => {},
      indexOfCell: () => -1,
      captureClean: () => 'data:image/jpeg;base64,',
    } as unknown as Viewer;

    let shipActionRuns = 0;
    const shipPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.ship-analyzer',
        name: 'Ship Hull Analyzer',
        version: '1.0.0',
        description: 'Inspects ship hull metrics in Ship Builder.',
        author: 'olekkut',
        category: 'tool',
        scope: 'all',
        defaultEnabled: true,
        capabilities: { entityActions: true },
      },
      activate(ctx) {
        ctx.registerEntityAction({
          id: 'test.ship:analyze',
          buttonId: 'test-ship-analyze-btn',
          label: 'Analyze Hull',
          entityKinds: ['ship'],
          run: (env, entity) => {
            const payload = entity as { blockCount?: number };
            shipActionRuns++;
            env.status?.(`Hull analyzed (${Number(payload.blockCount ?? 0)} blocks)`);
          },
        });
      },
    };

    registeredTestPluginIds.push(shipPlugin.manifest.id);

    createShipBuilderController({
      store,
      viewer: stubViewer,
      getActiveWs: () => 'ships',
      getNavPrefs: () => DEFAULT_NAV_PREFS,
      registerNavBar: () => {},
      registerDockManager: () => {},
      onUpdateWorkspaceHeader: () => {},
      onStatus: (m) => statuses.push(m),
      onFail: (m) => errors.push(m),
    });

    // Core Ship Builder buttons remain untouched
    for (const id of [
      'btn-model',
      'btn-generate',
      'btn-undo',
      'btn-redo',
      'btn-export',
      'btn-demo',
      'btn-reset-rules',
      'tools',
    ]) {
      expect(doc.getElementById(id)).not.toBeNull();
    }

    // Registering the ship plugin renders #test-ship-analyze-btn live via registry subscription
    globalPluginRegistry.register(shipPlugin);
    const shipActBtn = doc.getElementById('test-ship-analyze-btn');
    expect(shipActBtn).not.toBeNull();
    expect(shipActBtn?.textContent).toContain('Analyze Hull');

    shipActBtn?.click();
    await flushAsync();
    expect(shipActionRuns).toBe(1);
    expect(statuses).toContain('Hull analyzed (0 blocks)');
    expect(errors).toEqual([]);

    // Disabling removes the button and hides #ship-plugin-actions
    globalPluginRegistry.disable(shipPlugin.manifest.id);
    expect(doc.getElementById('test-ship-analyze-btn')).toBeNull();
    expect(doc.getElementById('ship-plugin-actions')?.style.display).toBe('none');
  });
});
