import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMockDom } from './helpers/mock-dom';
import {
  PluginRegistry,
  pluginStorageKey,
  type ToolkitPlugin,
} from '../src/core/plugins';
import { createPresetProject } from '../src/core/model-studio';
import {
  DEFAULT_WIKI_ADDON_PREFS,
  WIKI_ADDON_STORAGE_KEY,
  cloneWikiAddonPrefs,
  createCustomWikiPreset,
  loadWikiAddonPrefs,
  onWikiAddonPrefsChange,
  saveWikiAddonPrefs,
} from '../src/core/wiki-prefs';
import { DEFAULT_GRAPHICS_PREFS } from '../src/ui/components/graphics-prefs';
import { DEFAULT_NAV_PREFS } from '../src/ui/components/nav-bar';
import { DockManager } from '../src/ui/components/dock-manager';
import { PreferencesDialog, type PrefsValues } from '../src/ui/components/preferences-dialog';
import { DEFAULT_RIBBON_PREFS } from '../src/ui/components/ribbon';
import {
  MEDIAWIKI_PLUGIN_ID,
  ToolkitPluginHost,
  bindEntityPluginActions,
  ensureBuiltinPluginsRegistered,
  renderEntityPluginActionsHtml,
  syncRegistryWithStore,
} from '../src/ui/plugins';
import { mountAppMenusAndPalette } from '../src/ui/shell/app-menus-and-palette';
import { createWorkspaceShell } from '../src/ui/shell/workspace-shell';
import type { ShipBuilderController } from '../src/ui/ships/ship-builder-panel';
import { StudioStore } from '../src/ui/studio-store';
import type { Viewer } from '../src/viewer/viewer';

function defaultPrefsValues(): PrefsValues {
  return {
    ribbon: { ...DEFAULT_RIBBON_PREFS, hiddenGroups: [], hiddenButtons: [], hiddenTabs: [] },
    nav: { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() },
    graphics: { ...DEFAULT_GRAPHICS_PREFS },
    uiScale: 1,
    autosave: true,
    showStart: true,
    startupScreen: 'hub',
    sync: true,
    studioKeymap: 'default',
    wikiAddon: cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS),
  };
}

function buildMinimalShellDom(): HTMLElement {
  const app = document.createElement('div');
  app.id = 'app';
  app.innerHTML = `
    <header>
      <div id="app-menubar"></div>
      <div id="doc-tabs"></div>
      <div id="ws-tabs">
        <button type="button" data-ws="mod" class="on">Mod</button>
        <button type="button" data-ws="studio">Studio</button>
        <button type="button" data-ws="ships">Ships</button>
      </div>
      <button type="button" id="ctx-mod-btn"><span id="ctx-mod-name"></span><span id="ctx-mod-cnt"></span></button>
      <input type="checkbox" id="chk-sync-mod" />
      <div id="hdr-search">
        <input type="text" id="hdr-cmd-search" />
        <div id="hdr-cmd-results"></div>
      </div>
    </header>
    <div id="app-ribbon"></div>
    <div id="ws-stage">
      <div id="ws-mod" class="on"></div>
      <div id="ws-studio"></div>
      <div id="ws-ships">
        <aside class="left"></aside>
        <div id="view"></div>
        <aside class="right"></aside>
      </div>
    </div>
    <input type="file" id="in-gameset" style="display:none" />
    <input type="file" id="in-model" style="display:none" />
    <footer><span id="status"></span><span id="error"></span><span id="status-target-ver"></span></footer>
  `;
  document.body.appendChild(app);
  return app;
}

describe('Milestone 2: UI Plugin Host, MediaWiki Bidirectional Sync, Shell Chrome & Dynamic Preferences', () => {
  let cleanupDom: () => void;
  let storageMap: Map<string, string>;

  beforeEach(() => {
    cleanupDom = installMockDom();
    const docWithById = document as Document & {
      getElementById?: (id: string) => HTMLElement | null;
    };
    if (typeof docWithById.getElementById !== 'function') {
      docWithById.getElementById = (id: string) =>
        document.querySelector<HTMLElement>(`#${id}`);
    }
    storageMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
      setItem: (k: string, v: string) => {
        storageMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
      clear: () => {
        storageMap.clear();
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanupDom();
  });

  it('1. Bridges MEDIAWIKI_PLUGIN <-> sbx.addon.wiki.v1 bidirectionally with zero recursion and reconciles external storage writes', () => {
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const store = new StudioStore();

    let wikiEventCount = 0;
    let regEventCount = 0;
    const unsubWiki = onWikiAddonPrefsChange(() => {
      wikiEventCount++;
    });
    const unsubReg = registry.subscribe(() => {
      regEventCount++;
    });

    const customPreset = createCustomWikiPreset('My Custom Wiki');
    saveWikiAddonPrefs({
      enabled: false,
      scope: 'mods',
      showListLinks: false,
      imageSize: 1024,
      activePresetId: customPreset.id,
      customPresets: [customPreset],
    });

    // Exactly 1 notification per side (no re-entrant ping-pong)
    expect(wikiEventCount).toBe(1);
    expect(regEventCount).toBe(1);

    const stateAfterWikiSave = registry.getState(MEDIAWIKI_PLUGIN_ID)!;
    expect(stateAfterWikiSave.enabled).toBe(false);
    expect(stateAfterWikiSave.scope).toBe('mods');
    expect(stateAfterWikiSave.active).toBe(false);
    expect(stateAfterWikiSave.settings.imageSize).toBe('1024');
    expect(stateAfterWikiSave.settings.showListLinks).toBe(false);
    expect(stateAfterWikiSave.settings.activePresetId).toBe(customPreset.id);

    // Mutating via PluginRegistry updates sbx.addon.wiki.v1 while preserving customPresets
    registry.enable(MEDIAWIKI_PLUGIN_ID);
    registry.setScope(MEDIAWIKI_PLUGIN_ID, 'gamesets');
    registry.updateSettings(MEDIAWIKI_PLUGIN_ID, { imageSize: '600', showListLinks: true });

    const syncedWikiPrefs = loadWikiAddonPrefs();
    expect(syncedWikiPrefs.enabled).toBe(true);
    expect(syncedWikiPrefs.scope).toBe('gamesets');
    expect(syncedWikiPrefs.imageSize).toBe(600);
    expect(syncedWikiPrefs.showListLinks).toBe(true);
    expect(syncedWikiPrefs.customPresets).toHaveLength(1);
    expect(syncedWikiPrefs.customPresets[0]!.id).toBe(customPreset.id);

    // Direct external write to localStorage reconciles on syncRegistryWithStore
    localStorage.setItem(
      WIKI_ADDON_STORAGE_KEY,
      JSON.stringify({
        ...syncedWikiPrefs,
        enabled: false,
        scope: 'all',
      }),
    );
    syncRegistryWithStore(store, registry);
    expect(registry.getState(MEDIAWIKI_PLUGIN_ID)?.enabled).toBe(false);
    expect(registry.isActive(MEDIAWIKI_PLUGIN_ID)).toBe(false);

    unsubWiki();
    unsubReg();
  });

  it('2. Renders and binds entity context actions for MEDIAWIKI_PLUGIN (#blk-wiki-btn, #it-wiki-btn, #mo-wiki-btn) and custom plugins respecting scope', async () => {
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const store = new StudioStore();
    store.workspace.projects = [createPresetProject()];
    if (store.workspace.config) store.workspace.config.Extends = 'default';
    store.workspace.extendsMod = 'default';

    const ranTargets: Array<{ id: string; settings: Record<string, unknown> }> = [];
    const customPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.block-inspector',
        name: 'Block Inspector Action',
        version: '1.0.0',
        description: 'Adds a quick inspect button on blocks.',
        category: 'tool',
        scope: 'mods',
        defaultEnabled: true,
        settingsSchema: [{ key: 'tag', label: 'Tag', type: 'string', defaultValue: 'mk2' }],
        capabilities: { entityActions: true },
      },
      activate(ctx) {
        ctx.registerEntityAction({
          id: 'test.block-inspector:ping',
          buttonId: 'blk-custom-ping',
          label: 'Ping Block',
          icon: 'check',
          entityKinds: ['block'],
          run: (env, entity) => {
            const rec = entity as { blockId: string };
            ranTargets.push({ id: rec.blockId, settings: env.settings });
          },
        });
      },
    };
    registry.register(customPlugin);

    const toolbar = document.createElement('div');
    const entityPayload = {
      blockId: store.project.meta.blockId,
      project: store.project,
    };
    toolbar.innerHTML = renderEntityPluginActionsHtml(store, 'block', entityPayload, { registry });
    bindEntityPluginActions(toolbar, store, 'block', () => entityPayload, { registry });

    const wikiBtn = toolbar.querySelector('#blk-wiki-btn') as HTMLButtonElement | null;
    const customBtn = toolbar.querySelector('#blk-custom-ping') as HTMLButtonElement | null;
    expect(wikiBtn).not.toBeNull();
    expect(wikiBtn!.classList.contains('rb-hook')).toBe(true);
    expect(wikiBtn!.textContent?.trim()).toBe('Wiki');
    expect(customBtn).not.toBeNull();

    customBtn!.click();
    await Promise.resolve();
    expect(ranTargets).toEqual([{ id: store.project.meta.blockId, settings: { tag: 'mk2' } }]);

    // Scope filtering: setting scope to 'gamesets' while Extends='default' hides buttons
    registry.setScope(MEDIAWIKI_PLUGIN_ID, 'gamesets');
    const filteredHtml = renderEntityPluginActionsHtml(store, 'block', entityPayload, { registry });
    expect(filteredHtml).not.toContain('blk-wiki-btn');
    expect(filteredHtml).toContain('blk-custom-ping');
  });

  it('3. Integrates plugin commands, ribbon buttons, menu items, and Validate & Inspect diagnostics into shell chrome', async () => {
    buildMinimalShellDom();
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const pluginHost = new ToolkitPluginHost(registry);
    const store = new StudioStore();
    store.workspace.projects = [createPresetProject()];

    let customCommandRuns = 0;
    const qaPlugin: ToolkitPlugin = {
      manifest: {
        id: 'test.qa-suite',
        name: 'QA Diagnostics & Tool',
        version: '1.2.0',
        description: 'Adds a Tools menu action, Ribbon button, and custom workspace validator.',
        category: 'validator',
        scope: 'all',
        defaultEnabled: true,
        capabilities: { commands: true, validators: true },
      },
      activate(ctx) {
        ctx.registerCommand({
          id: 'qa:run-audit',
          label: 'Run QA Audit',
          category: 'Tools',
          menuGroup: 'Tools',
          defaultShortcut: 'Ctrl+Alt+Q',
          ribbon: {
            workspace: 'mod',
            group: 'Validate',
            icon: 'check',
            buttonId: 'rb-qa-audit',
            title: 'Execute QA Audit',
          },
          run: (env) => {
            customCommandRuns++;
            env.status?.('QA Audit complete');
          },
        });
        ctx.registerValidator({
          id: 'qa:mass-note',
          label: 'Mass Advisory',
          validate: () => [
            {
              severity: 'info',
              code: 'QA_INFO_01',
              entityType: 'block',
              entityId: 'demo_hull',
              field: 'Mass',
              message: 'Consider balancing hull mass for orbital thrusters.',
              suggestion: 'Keep light hull blocks under 12.',
            },
          ],
        });
      },
    };
    registry.register(qaPlugin);

    const fakeViewer = {
      setActive: vi.fn(),
      requestRender: vi.fn(),
    } as unknown as Viewer;

    const fakeShips = {
      state: { syncModToShips: true, gameSet: { blocks: [], byId: new Map() }, placeId: '' },
      syncModToShipBuilder: vi.fn(),
      mountShipsChrome: vi.fn(),
      updateGameSetBadge: vi.fn(),
      toggleLeftSplitter: vi.fn(),
      toggleRightSplitter: vi.fn(),
      loadDemo: vi.fn(),
      renderPicker: vi.fn(),
    } as unknown as ShipBuilderController;

    const statuses: string[] = [];
    const shell = createWorkspaceShell({
      store,
      viewer: fakeViewer,
      ships: fakeShips,
      initialNavPrefs: { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() },
      onStatus: (m) => statuses.push(m),
      onFail: () => {},
      pluginHost,
    });

    const menus = mountAppMenusAndPalette({
      store,
      viewer: fakeViewer,
      ships: fakeShips,
      shell,
      openPreferences: () => false,
      openWelcomeFallback: () => {},
      loadDevGameSetSafe: async () => {},
      onStatus: (m) => statuses.push(m),
      onFail: () => {},
      pluginRegistry: registry,
      pluginHost,
    });

    // Custom plugin menu item appears in Tools dropdown & Command Palette
    expect(document.querySelector('[data-menu-action="qa:run-audit"]')).not.toBeNull();
    expect(document.querySelector('[data-menu-action="tools:export-wiki-pack"]')).not.toBeNull();
    expect(menus.buildPaletteCommands().some((c) => c.id === 'plugin:qa:run-audit')).toBe(true);

    // Switch Ribbon to 'Validate & Inspect' tab -> custom ribbon button #rb-qa-audit renders and executes command
    shell.getRibbon()!.setTab('Validate & Inspect');
    const rbQa = document.querySelector('#rb-qa-audit') as HTMLButtonElement | null;
    expect(rbQa).not.toBeNull();
    rbQa!.click();
    await Promise.resolve();
    expect(customCommandRuns).toBe(1);
    expect(statuses.at(-1)).toBe('QA Audit complete');

    // Validate & Inspect (`help:schema-rules`) merges plugin info diagnostics with `var(--info)` styling
    menus.triggerMenuAction('help:schema-rules');
    const infoModal = document.querySelector('#app-info-modal') as HTMLElement | null;
    expect(infoModal).not.toBeNull();
    expect(infoModal!.textContent).toContain('1 info');
    expect(infoModal!.textContent).toContain('Consider balancing hull mass for orbital thrusters.');
    const infoRow = infoModal!.querySelector('[data-diag-severity="info"]') as HTMLElement | null;
    expect(infoRow).not.toBeNull();
    const rawStyle =
      (infoRow as unknown as { attributes?: Record<string, string> }).attributes?.style ??
      infoRow!.style.cssText;
    expect(String(rawStyle)).toContain('var(--info)');

    // Disabling MediaWiki plugin hides #rb-wiki, #rb-wikipack, Tools > Export MediaWiki Pack, and palette entries
    shell.getRibbon()!.setTab('Edit');
    expect(document.querySelector('#rb-wiki')).not.toBeNull();
    registry.disable(MEDIAWIKI_PLUGIN_ID);
    expect(document.querySelector('#rb-wiki')).toBeNull();
    expect(document.querySelector('[data-menu-action="tools:export-wiki-pack"]')).toBeNull();
    expect(menus.buildPaletteCommands().some((c) => c.id === 'menu:tools:export-wiki-pack')).toBe(false);

    // Re-enabling restores #rb-wiki and menu item immediately
    registry.enable(MEDIAWIKI_PLUGIN_ID);
    expect(document.querySelector('#rb-wiki')).not.toBeNull();
    expect(document.querySelector('[data-menu-action="tools:export-wiki-pack"]')).not.toBeNull();

    menus.destroy();
    shell.destroy?.();
  });

  it('4. Mounts, unmounts, and cleanly re-mounts dockable plugin panels via WorkspaceShell and DockManager', () => {
    buildMinimalShellDom();
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const pluginHost = new ToolkitPluginHost(registry);
    const store = new StudioStore();

    let mountCount = 0;
    let unmountCount = 0;

    registry.register({
      manifest: {
        id: 'test.telemetry-panel',
        name: 'Ship Telemetry Panel',
        version: '1.0.0',
        description: 'Dockable telemetry tool window for Ship Builder.',
        category: 'panel',
        scope: 'all',
        defaultEnabled: true,
        capabilities: { panels: true },
      },
      activate(ctx) {
        ctx.registerPanel({
          id: 'ship-telemetry',
          title: 'Ship Telemetry',
          workspace: 'ships',
          defaultZone: 'right',
          mount(container) {
            mountCount++;
            const el = container as HTMLElement;
            el.innerHTML = '<div class="telemetry-readout">Mass: 420t</div>';
            return () => {
              unmountCount++;
            };
          },
        });
      },
    });

    const shell = createWorkspaceShell({
      store,
      viewer: { setActive: vi.fn(), requestRender: vi.fn() } as unknown as Viewer,
      ships: {
        state: { syncModToShips: true, gameSet: { blocks: [], byId: new Map() }, placeId: '' },
        syncModToShipBuilder: vi.fn(),
        mountShipsChrome: vi.fn(),
        updateGameSetBadge: vi.fn(),
        toggleLeftSplitter: vi.fn(),
        toggleRightSplitter: vi.fn(),
        loadDemo: vi.fn(),
        renderPicker: vi.fn(),
      } as unknown as ShipBuilderController,
      initialNavPrefs: { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() },
      onStatus: () => {},
      onFail: () => {},
      pluginHost,
    });

    // Before Ships DockManager is registered, panel waits safely (`mountCount === 0`)
    expect(mountCount).toBe(0);

    const shipsRoot = document.getElementById('ws-ships')!;
    const leftZone = shipsRoot.querySelector('aside.left') as HTMLElement;
    const rightZone = shipsRoot.querySelector('aside.right') as HTMLElement;
    const dm = new DockManager(shipsRoot, 'ships', { left: leftZone, right: rightZone });
    shell.registerDockManager(dm, 'ships', { left: leftZone, right: rightZone });

    // Panel immediately mounts into DockManager on registration!
    expect(mountCount).toBe(1);
    expect(dm.has('plugin:ship-telemetry')).toBe(true);
    expect(shipsRoot.querySelector('.telemetry-readout')?.textContent).toBe('Mass: 420t');

    // Disabling plugin runs cleanup and hides panel
    registry.disable('test.telemetry-panel');
    expect(unmountCount).toBe(1);
    expect(dm.panel('plugin:ship-telemetry')?.hidden).toBe(true);
    expect(shipsRoot.querySelector('.telemetry-readout')).toBeNull();

    // Re-enabling plugin re-mounts cleanly into existing DockManager slot without duplicating wrappers
    registry.enable('test.telemetry-panel');
    expect(mountCount).toBe(2);
    expect(dm.panel('plugin:ship-telemetry')?.hidden).toBe(false);
    expect(
      Array.from(shipsRoot.querySelectorAll<HTMLElement>('.dock-panel')).filter(
        (el) => el.dataset.dockId === 'plugin:ship-telemetry',
      ).length,
    ).toBe(1);
    expect(shipsRoot.querySelector('.telemetry-readout')?.textContent).toBe('Mass: 420t');

    shell.destroy?.();
    expect(unmountCount).toBe(2);
  });

  it('5. PreferencesDialog dynamically renders registered plugins and enforces strict draft-until-apply semantics', () => {
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    registry.register({
      manifest: {
        id: 'test.custom-exporter',
        name: 'Custom Blueprint Exporter',
        version: '2.1.0',
        description: 'Exports custom JSON blueprints with configurable precision.',
        author: 'olekkut',
        category: 'exporter',
        scope: 'all',
        defaultEnabled: true,
        settingsSchema: [
          { key: 'prettyPrint', label: 'Pretty-print JSON', type: 'boolean', defaultValue: true },
          { key: 'AuthorTag', label: 'Author tag', type: 'string', defaultValue: 'spacebox' },
          { key: 'precision', label: 'Float precision', type: 'number', defaultValue: 3, min: 1, max: 6 },
          {
            key: 'compression',
            label: 'Compression mode',
            type: 'select',
            defaultValue: 'fast',
            options: [
              { value: 'none', label: 'None' },
              { value: 'fast', label: 'Fast' },
              { value: 'max', label: 'Maximum' },
            ],
          },
        ],
        capabilities: { exporters: true },
      },
      activate() {},
    });

    const root = document.createElement('div');
    document.body.appendChild(root);
    const appliedSnapshots: PrefsValues[] = [];
    const dlg = new PreferencesDialog(root, {
      get: defaultPrefsValues,
      apply: (v) => appliedSnapshots.push(v),
      shortcuts: () => [],
      onResetLayout: () => {},
      registry,
    });

    dlg.open('addons');
    expect(root.querySelector('[data-plugin-card="builtin.mediawiki"]')).not.toBeNull();
    expect(root.querySelector('[data-plugin-card="test.custom-exporter"]')).not.toBeNull();

    // Edit custom plugin scope & settings, then click Cancel -> registry & localStorage MUST stay untouched!
    const modsScopeBtn = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-pf-plugin-scope="test.custom-exporter"]'),
    ).find((b) => b.dataset.v === 'mods')!;
    modsScopeBtn.click();

    const prettyChk = Array.from(root.querySelectorAll<HTMLInputElement>('input')).find(
      (el) =>
        el.dataset.pfPluginSetting === 'test.custom-exporter' &&
        el.dataset.pfSettingKey === 'prettyPrint',
    )!;
    prettyChk.checked = false;
    prettyChk.dispatchEvent({ type: 'change', bubbles: true } as unknown as Event);

    const precInput = Array.from(root.querySelectorAll<HTMLInputElement>('input')).find(
      (el) =>
        el.dataset.pfPluginSetting === 'test.custom-exporter' &&
        el.dataset.pfSettingKey === 'precision',
    )!;
    precInput.value = '5';
    precInput.dispatchEvent({ type: 'input', bubbles: true } as unknown as Event);

    // Before Apply/OK: registry is untouched and localStorage has NOT written sbx.plugin.test.custom-exporter
    expect(registry.getState('test.custom-exporter')?.scope).toBe('all');
    expect(registry.getState('test.custom-exporter')?.settings.prettyPrint).toBe(true);
    expect(localStorage.getItem(pluginStorageKey('test.custom-exporter'))).toBeNull();

    // Click Cancel -> changes discarded
    (root.querySelector('[data-pf="cancel"]') as HTMLButtonElement).click();
    expect(dlg.isOpen).toBe(false);
    expect(appliedSnapshots.length).toBe(0);
    expect(registry.getState('test.custom-exporter')?.scope).toBe('all');
    expect(localStorage.getItem(pluginStorageKey('test.custom-exporter'))).toBeNull();

    // Re-open, edit custom plugin + disable MediaWiki, and click Apply -> commits to registry & storage!
    dlg.open('addons');
    const compSelect = Array.from(root.querySelectorAll<HTMLSelectElement>('select')).find(
      (el) =>
        el.dataset.pfPluginSetting === 'test.custom-exporter' &&
        el.dataset.pfSettingKey === 'compression',
    )!;
    compSelect.value = 'max';
    compSelect.dispatchEvent({ type: 'change', bubbles: true } as unknown as Event);

    const gamesetsBtn = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[data-pf-plugin-scope="test.custom-exporter"]'),
    ).find((b) => b.dataset.v === 'gamesets')!;
    gamesetsBtn.click();

    const wikiToggle = root.querySelector<HTMLInputElement>('[data-pf-check="wikiAddon.enabled"]')!;
    wikiToggle.checked = false;
    wikiToggle.dispatchEvent({ type: 'change', bubbles: true } as unknown as Event);

    expect(registry.getState(MEDIAWIKI_PLUGIN_ID)?.enabled).toBe(true);
    (root.querySelector('[data-pf="apply"]') as HTMLButtonElement).click();

    expect(appliedSnapshots.length).toBe(1);
    expect(registry.getState(MEDIAWIKI_PLUGIN_ID)?.enabled).toBe(false);
    expect(registry.getState('test.custom-exporter')?.scope).toBe('gamesets');
    expect(registry.getState('test.custom-exporter')?.settings.compression).toBe('max');
    expect(localStorage.getItem(pluginStorageKey('test.custom-exporter'))).not.toBeNull();

    dlg.destroy();
  });
});
