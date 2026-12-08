import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMockDom } from './helpers/mock-dom';
import { PluginRegistry } from '../src/core/plugins';
import { createPresetProject } from '../src/core/model-studio';
import type { MigrationChange, MigrationPreview } from '../src/schema/migrator';
import type { SpaceboxVersionId } from '../src/schema/versions';
import {
  computeStoreMigrationPreview,
  openMigrationModal,
  type MigratableStore,
  type MigrationApplyResult,
} from '../src/ui/components/migration-modal';
import { DEFAULT_NAV_PREFS } from '../src/ui/components/nav-bar';
import type { ModHubCallbacks } from '../src/ui/mod-hub-types';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { ToolkitPluginHost, ensureBuiltinPluginsRegistered } from '../src/ui/plugins';
import { mountAppMenusAndPalette } from '../src/ui/shell/app-menus-and-palette';
import { createWorkspaceShell } from '../src/ui/shell/workspace-shell';
import type { ShipBuilderController } from '../src/ui/ships/ship-builder-panel';
import { StudioStore, setAutosaveEnabled } from '../src/ui/studio-store';
import type { Viewer } from '../src/viewer/viewer';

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

describe('Milestone 2: Migration Preview Diff Modal & One-Click 0.1.5.1 -> 0.1.6 UI', () => {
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
    setAutosaveEnabled(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanupDom();
  });

  it('1. Renders all diff change kinds, warning callouts, JSON formatting, and XSS-safe HTML escaping', () => {
    const store = new StudioStore() as MigratableStore;
    store.workspace.modName = 'Orbital <script>alert(1)</script> Pack';
    const longObj = {
      Power: 18,
      Delay: 2.5,
      Explosion: { Radius: 12, Force: 420, BreakBlocks: true, ExtraTag: 'long_payload_value_test_string_padding' },
    };
    const sampleChanges: MigrationChange[] = [
      {
        kind: 'update-field',
        entityType: 'config',
        entityId: 'config.json',
        field: 'MinBaseVersion',
        fromValue: '0.1.5.1',
        toValue: '0.1.6',
        description: 'Update MinBaseVersion to 0.1.6.',
      },
      {
        kind: 'update-field',
        entityType: 'block',
        entityId: 'gravity_core',
        field: 'Gravity.BlackHole',
        fromValue: true,
        toValue: longObj,
        description: 'Convert legacy boolean BlackHole to structured 0.1.6 object.',
      },
      {
        kind: 'add-field',
        entityType: 'item',
        entityId: 'plasma_blade',
        field: 'Durability',
        toValue: 250,
        description: 'Seed default melee durability.',
      },
      {
        kind: 'remove-field',
        entityType: 'projectile',
        entityId: 'arc_bolt',
        field: 'LegacyFlag',
        fromValue: null,
        description: 'Remove obsolete projectile flag.',
      },
      {
        kind: 'rename-id',
        entityType: 'mob',
        entityId: 'sentry_<img src=x onerror=alert(1)>',
        fromValue: 'legacy_guard',
        toValue: 'guard',
        description: 'Upgrade mob behaviour identifier.',
      },
      {
        kind: 'notice',
        entityType: 'block',
        entityId: 'blast_door',
        field: 'Door.AutoClose',
        description: 'Inspect Door.AutoCloseMode for 0.1.6 airlock setups.',
      },
    ];

    store.previewActiveMigration = (): MigrationPreview => ({
      from: '0.1.5.1',
      to: '0.1.6',
      supported: true,
      changes: sampleChanges,
      warnings: ['Check custom <script>evil()</script> shader overrides before publishing.'],
    });

    const handle = openMigrationModal(store);
    const modal = document.querySelector('#app-migration-modal');
    expect(modal).not.toBeNull();
    expect(modal?.querySelector('#mig-change-count')?.textContent).toBe('6');
    expect(modal?.querySelector('#mig-warning-count')?.textContent).toContain('1 warning');
    expect(modal?.querySelector('#mig-version-pill')?.textContent).toContain('0.1.5.1');
    expect(modal?.querySelector('#mig-version-pill')?.textContent).toContain('0.1.6');

    const rows = modal?.querySelectorAll<HTMLElement>('.mig-diff-row') ?? [];
    expect(rows.length).toBe(6);
    expect(rows[0]?.dataset.changeKind).toBe('update-field');
    expect(rows[2]?.dataset.changeKind).toBe('add-field');
    expect(rows[3]?.dataset.changeKind).toBe('remove-field');
    expect(rows[4]?.dataset.changeKind).toBe('rename-id');
    expect(rows[5]?.dataset.changeKind).toBe('notice');

    // Truncated object value & formatted primitives
    expect(rows[1]?.textContent).toContain('...');
    expect(rows[2]?.textContent).toContain('250');
    expect(rows[3]?.textContent).toContain('null');

    // Warning list rendered & XSS tags escaped (zero <script> or injected <img> elements)
    expect(modal?.querySelector('#mig-warnings-list')?.textContent).toContain('shader overrides');
    expect(modal?.querySelectorAll('script').length).toBe(0);
    expect(modal?.querySelectorAll('img').length).toBe(0);

    handle.destroy();
    expect(document.querySelector('#app-migration-modal')).toBeNull();
  });

  it('2. Applies migration via store.applyActiveMigration and reverts cleanly via Undo Migration -> store.undo()', () => {
    const store = new StudioStore() as MigratableStore;
    store.workspace.modName = 'Frontier Doors';
    store.workspace.config = { ModId: 'frontier_doors', ModName: 'Frontier Doors', MinBaseVersion: '0.1.5.1' };

    const plannedChanges: MigrationChange[] = [
      {
        kind: 'update-field',
        entityType: 'config',
        entityId: 'config.json',
        field: 'MinBaseVersion',
        fromValue: '0.1.5.1',
        toValue: '0.1.6',
        description: 'Set MinBaseVersion to 0.1.6.',
      },
    ];

    let undoStack: { targetVersion: SpaceboxVersionId; minBase: string } | null = null;
    store.previewActiveMigration = (to: SpaceboxVersionId = '0.1.6'): MigrationPreview => ({
      from: store.targetVersion,
      to,
      supported: store.targetVersion === '0.1.5.1' && to === '0.1.6',
      changes: store.targetVersion === '0.1.5.1' ? plannedChanges : [],
      warnings: [],
    });

    const applySpy = vi.fn((to: SpaceboxVersionId = '0.1.6'): MigrationApplyResult => {
      undoStack = {
        targetVersion: store.targetVersion,
        minBase: String(store.workspace.config?.MinBaseVersion ?? '0.1.5.1'),
      };
      store.setTargetVersion(to);
      return { applied: true, changes: plannedChanges, warnings: [] };
    });
    store.applyActiveMigration = applySpy;

    const origUndo = store.undo.bind(store);
    const undoSpy = vi.fn((): boolean => {
      if (undoStack) {
        store.setTargetVersion(undoStack.targetVersion);
        if (store.workspace.config) store.workspace.config.MinBaseVersion = undoStack.minBase;
        undoStack = null;
        return true;
      }
      return origUndo();
    });
    store.undo = undoSpy;

    const statuses: string[] = [];
    let appliedCount = 0;
    let undoneCount = 0;

    const handle = openMigrationModal(store, {
      toVersion: '0.1.6',
      onStatus: (m) => statuses.push(m),
      onApplied: () => {
        appliedCount++;
      },
      onUndone: () => {
        undoneCount++;
      },
    });

    const applyBtn = document.querySelector<HTMLButtonElement>('#mig-apply-btn');
    expect(applyBtn).not.toBeNull();
    expect(applyBtn?.disabled).toBe(false);
    applyBtn?.click();

    expect(applySpy).toHaveBeenCalledWith('0.1.6');
    expect(store.targetVersion).toBe('0.1.6');
    expect(appliedCount).toBe(1);
    expect(statuses.at(-1)).toContain('Migrated mod to Spacebox 0.1.6');

    const appliedBanner = document.querySelector('#mig-applied-banner');
    const undoBtn = document.querySelector<HTMLButtonElement>('#mig-undo-btn');
    expect(appliedBanner).not.toBeNull();
    expect(undoBtn).not.toBeNull();

    // Trigger Undo Migration
    undoBtn?.click();
    expect(undoSpy).toHaveBeenCalledTimes(1);
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(undoneCount).toBe(1);
    expect(statuses.at(-1)).toContain('Reverted Spacebox 0.1.6 migration');
    expect(document.querySelector('#mig-reverted-banner')).not.toBeNull();
    expect(document.querySelector<HTMLButtonElement>('#mig-apply-btn')?.disabled).toBe(false);

    handle.close();
    expect(document.querySelector('#app-migration-modal')).toBeNull();
  });

  it('3. Supports standalone pre-integration fallback, zero-change mods, and unsupported 0.1.6 -> 0.1.6 state', () => {
    const store = new StudioStore();
    store.workspace.projects = [];
    store.workspace.config = { ModId: 'clean_pack', ModName: 'Clean Pack' };

    // computeStoreMigrationPreview falls back to pure previewMigration when previewActiveMigration is absent
    const preview = computeStoreMigrationPreview(store, '0.1.6');
    expect(preview.from).toBe('0.1.5.1');
    expect(preview.to).toBe('0.1.6');
    expect(preview.supported).toBe(true);

    // Zero-change mod preview renders #mig-empty-diff when previewActiveMigration returns 0 changes
    const customZeroStore = new StudioStore() as MigratableStore;
    customZeroStore.previewActiveMigration = () => ({
      from: '0.1.5.1',
      to: '0.1.6',
      supported: true,
      changes: [],
      warnings: [],
    });
    const zeroHandle = openMigrationModal(customZeroStore);
    expect(document.querySelector('#mig-empty-diff')).not.toBeNull();
    // Apply via standalone fallback + Undo via standalone fallback
    document.querySelector<HTMLButtonElement>('#mig-apply-btn')?.click();
    expect(customZeroStore.targetVersion).toBe('0.1.6');
    document.querySelector<HTMLButtonElement>('#mig-undo-banner-btn')?.click();
    expect(customZeroStore.targetVersion).toBe('0.1.5.1');
    zeroHandle.close();

    // Unsupported path (0.1.6 -> 0.1.6) disables #mig-apply-btn and shows #mig-unsupported-note
    store.setTargetVersion('0.1.6');
    const unsupportedHandle = openMigrationModal(store, { toVersion: '0.1.6' });
    expect(document.querySelector('#mig-unsupported-note')).not.toBeNull();
    const disabledApply = document.querySelector<HTMLButtonElement>('#mig-apply-btn');
    expect(disabledApply?.disabled).toBe(true);
    disabledApply?.click();
    expect(document.querySelector('#mig-applied-banner')).toBeNull();
    unsupportedHandle.close();
  });

  it('4. Dismisses modal via Close button, Escape key, backdrop click, and replaces duplicate instances cleanly', () => {
    const store = new StudioStore();
    let closedCount = 0;

    openMigrationModal(store, { onClose: () => closedCount++ });
    // Opening a second modal closes the first cleanly
    const second = openMigrationModal(store, { onClose: () => closedCount++ });
    expect(closedCount).toBe(1);
    expect(document.querySelectorAll('#app-migration-modal').length).toBe(1);

    // Close via Escape key on overlay
    second.el.dispatchEvent({ type: 'keydown', key: 'Escape' } as unknown as Event);
    expect(closedCount).toBe(2);
    expect(document.querySelector('#app-migration-modal')).toBeNull();

    // Backdrop click closes modal
    const third = openMigrationModal(store, { onClose: () => closedCount++ });
    third.el.dispatchEvent({ type: 'click', target: third.el } as unknown as Event);
    expect(closedCount).toBe(3);
    expect(document.querySelector('#app-migration-modal')).toBeNull();

    // Header close button closes modal
    openMigrationModal(store, { onClose: () => closedCount++ });
    document.querySelector<HTMLButtonElement>('#mig-modal-close')?.click();
    expect(closedCount).toBe(4);
    expect(document.querySelector('#app-migration-modal')).toBeNull();
  });

  it('5. Wires Migrate Mod to Spacebox 0.1.6 across OverviewPanel, Validate & Inspect Ribbon, Schema Rules, Tools menu, and Command Palette', () => {
    buildMinimalShellDom();
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const pluginHost = new ToolkitPluginHost(registry);
    const store = new StudioStore();
    store.workspace.projects = [createPresetProject()];
    store.workspace.config = { ModId: 'hull_works', ModName: 'Hull Works', MinBaseVersion: '0.1.5.1' };
    // An opened 0.1.5.1 mod (new mods default to the newest version when no session is open).
    store.hasActiveSession = true;
    store.targetVersion = '0.1.5.1';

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

    const ovContainer = document.createElement('div');
    document.body.appendChild(ovContainer);
    const ovCallbacks: ModHubCallbacks = {
      onStatus: (m) => statuses.push(m),
      onError: () => {},
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };
    const overview = new OverviewPanel(ovContainer, store, ovCallbacks);
    overview.mount();

    // 1) Tools menu & Command Palette expose tools:migrate-016 on 0.1.5.1
    expect(document.querySelector('[data-menu-action="tools:migrate-016"]')).not.toBeNull();
    const paletteCmd = menus.buildPaletteCommands().find((c) => c.id === 'tools:migrate-016');
    expect(paletteCmd).toBeDefined();
    expect(paletteCmd?.label).toBe('Migrate Mod to Spacebox 0.1.6');

    // 2) Validate & Inspect Ribbon tab renders #rb-migrate-016 and opens the modal
    shell.getRibbon()!.setTab('Validate & Inspect');
    const rbMigrate = document.querySelector<HTMLButtonElement>('#rb-migrate-016');
    expect(rbMigrate).not.toBeNull();
    rbMigrate?.click();
    expect(document.querySelector('#app-migration-modal')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('#mig-cancel-btn')?.click();
    expect(document.querySelector('#app-migration-modal')).toBeNull();

    // 3) Validate & Inspect -> Schema Rules renders #schema-rules-migrate-btn, closes #app-info-modal, and opens #app-migration-modal
    menus.triggerMenuAction('help:schema-rules');
    expect(document.querySelector('#app-info-modal')).not.toBeNull();
    const schemaRulesMigrateBtn = document.querySelector<HTMLButtonElement>('#schema-rules-migrate-btn');
    expect(schemaRulesMigrateBtn).not.toBeNull();
    expect(schemaRulesMigrateBtn?.textContent).toContain('Migrate Mod to Spacebox 0.1.6');
    schemaRulesMigrateBtn?.click();
    expect(document.querySelector('#app-info-modal')).toBeNull();
    expect(document.querySelector('#app-migration-modal')).not.toBeNull();

    // 4) Apply migration -> both shell chrome and OverviewPanel update to 0.1.6 while modal stays open with Undo Migration
    document.querySelector<HTMLButtonElement>('#mig-apply-btn')?.click();
    expect(store.targetVersion).toBe('0.1.6');
    expect(ovContainer.querySelector('#ov-migrate-016-btn')).toBeNull();
    expect(document.querySelector('#rb-migrate-016')).toBeNull();
    expect(document.querySelector('[data-menu-action="tools:migrate-016"]')).toBeNull();
    expect(document.querySelector('#mig-undo-btn')).not.toBeNull();

    // 5) Undo Migration -> restores 0.1.5.1 in store, OverviewPanel, Tools menu, and Validate & Inspect Ribbon!
    document.querySelector<HTMLButtonElement>('#mig-undo-btn')?.click();
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(ovContainer.querySelector('#ov-migrate-016-btn')).not.toBeNull();
    expect(document.querySelector('#rb-migrate-016')).not.toBeNull();
    expect(document.querySelector('[data-menu-action="tools:migrate-016"]')).not.toBeNull();

    document.querySelector<HTMLButtonElement>('#mig-cancel-btn')?.click();
    overview.destroy();
    menus.destroy();
    if (store.autosaveTimer) {
      clearTimeout(store.autosaveTimer);
      store.autosaveTimer = null;
    }
    store.cancelBackground();
  });
});
