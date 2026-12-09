// Desktop menu bar action dispatcher (File / Edit / View / Window / Tools / Help), CAD Ribbon,
// Start / File Backstage hub, command search palette, quick header controls, and global app shortcuts.

import { CHROMA_FOLDER_NAME, buildChromaHullFiles } from '../../core/chromahull';
import { AERO_FOLDER_NAME, buildAeroShapesFiles } from '../../core/aeroshapes';
import { DOORS_FOLDER_NAME, buildDoorsFiles } from '../../core/doors';
import { importWorkspaceFromFiles } from '../../core/studio-workspace';
import { globalPluginRegistry, type PluginRegistry } from '../../core/plugins';
import {
  BUILTIN_SHORTCUT_CATALOG,
  loadKeybindingOverrides,
  loadWorkspaceDefaultsPrefs,
  normalizeShortcutCombo,
  resolveEffectiveKeybindings,
} from '../../core/preferences';
import { listLayoutPresets } from '../../core/window-layout';
import { mechworksIconPng } from '../../core/mechworks-icon';
import { defaultGameSetIconPng, corvetteIconPng } from '../../core/sample-icons';
import { escapeHtml } from '../../core/syntax-highlight';
import { LATEST_VERSION_ID, getVersionProfile, type SpaceboxVersionId } from '../../schema/versions';
import { canMigrate } from '../../schema/migrator';
import { loadStudioKeymap, studioShortcutsForPreset } from '../../studio/keymap';
import type { Viewer } from '../../viewer/viewer';
import { isAutosaveEnabled, setAutosaveEnabled, type StudioStore } from '../studio-store';
import { iconSvg } from '../components/icons';
import {
  computeStoreMigrationPreview,
  openMigrationModal,
  type MigratableStore,
  type MigrationModalHandle,
} from '../components/migration-modal';
import { Splitter } from '../components/splitter';
import { DesktopMenuBar, STUDIO_MENUS, showInfoModal, type MenuActionId, type MenuItemDef } from '../components/menu-bar';
import { Ribbon, loadRibbonPrefs, type PluginRibbonButtonSpec } from '../components/ribbon';
import { Backstage, type BackstageSample } from '../components/backstage';
import { attachCommandPalette, type PaletteCommand } from '../components/command-palette';
import {
  parseRecentVersion,
  rememberRecent,
  setShowWelcomeOnStartup,
  shouldShowWelcomeOnStartup,
  type RecentEntry,
  type WelcomeAction,
} from '../components/welcome-modal';
import { applyUiScale, getUiScale, handleUiScaleAction, loadUiScale } from '../components/ui-scale';
import { bindQuickUndoButtons, runStoreHistory } from '../components/quick-undo';
import { handleDynamicImportFailure } from '../components/chunk-recovery';
import { downloadBlob } from '../components/render-preserve';
import {
  MEDIAWIKI_PLUGIN_ID,
  ToolkitPluginHost,
  ensureBuiltinPluginsRegistered,
  globalPluginHost,
  syncRegistryWithStore,
} from '../plugins';
import { $ } from '../ships/ship-builder-core';
import type { ShipBuilderController } from '../ships/ship-builder-panel';
import type { WorkspaceShell } from './workspace-shell';
import { appCommands } from '../commands/registry';
import { MOD_COMMAND_ACTIONS, NO_ENTRY_ACTION, createModCommands } from '../mod/mod-commands';

const MENU_GROUP_LABELS = ['File', 'Edit', 'View', 'Window', 'Tools', 'Help'] as const;


/** Ribbon buttons that click a control doing the same thing as a menu action (listed once in command search). */
const RIBBON_MENU_TWINS: Record<string, string> = { 'rb-sbs': 'file:export-sbs', 'rb-exp-mod': 'file:export-mod-zip' };

export function mountAppMenusAndPalette(opts: {
  store: StudioStore;
  viewer: Viewer;
  ships: ShipBuilderController;
  shell: WorkspaceShell;
  openPreferences: (tab: 'general' | 'layout') => boolean;
  openWelcomeFallback: () => void;
  loadDevGameSetSafe: (preferredVersion?: SpaceboxVersionId) => Promise<void>;
  onStatus: (msg: string) => void;
  onFail: (msg: string) => void;
  pluginRegistry?: PluginRegistry;
  pluginHost?: ToolkitPluginHost;
}) {
  const { store: studioStore, viewer, ships, shell, onStatus: status, onFail: fail } = opts;
  const registry = ensureBuiltinPluginsRegistered(opts.pluginRegistry ?? globalPluginRegistry);
  const pluginHost = opts.pluginHost ?? globalPluginHost;
  let newModTargetVersion: SpaceboxVersionId =
    loadWorkspaceDefaultsPrefs().defaultTargetVersion ?? LATEST_VERSION_ID;
  let activeMigrationModal: MigrationModalHandle | null = null;

  const setSelectedTargetVersion = (v: SpaceboxVersionId): void => {
    newModTargetVersion = v;
    if (!studioStore.hasActiveSession) {
      studioStore.targetVersion = v;
      studioStore.workspace.targetVersion = v;
      const footerVer = document.getElementById('status-target-ver');
      if (footerVer) footerVer.textContent = `Target: ${getVersionProfile(v).label}`;
    }
  };
  if (!studioStore.hasActiveSession) {
    setSelectedTargetVersion(newModTargetVersion);
  }

  const applyNewWorkspaceDefaults = (): SpaceboxVersionId => {
    const wd = loadWorkspaceDefaultsPrefs();
    const ver = wd.defaultTargetVersion || newModTargetVersion;
    newModTargetVersion = ver;
    return ver;
  };

  const stampBlankWorkspaceMeta = (): void => {
    const wd = loadWorkspaceDefaultsPrefs();
    if (studioStore.workspace.config) {
      studioStore.workspace.config.Author = wd.defaultAuthor;
      studioStore.workspace.config.Extends = wd.defaultExtends;
    }
    studioStore.workspace.extendsMod = wd.defaultExtends;
    studioStore.dirty = false;
    studioStore.notify('saved');
  };

  const triggerMenuAction = (action: MenuActionId): void => {
    if (handleUiScaleAction(action)) return;
    const activeWs = shell.getActiveWs();
    switch (action) {
      // File
      case 'file:new-mod':
        void shell.switchWorkspace('mod', { modSection: 'overview' }).then(() => {
          const ver = applyNewWorkspaceDefaults();
          studioStore.loadBlankMod(ver);
          stampBlankWorkspaceMeta();
          status(`Created new blank Mod Workspace (${getVersionProfile(ver).label})`);
        });
        break;
      case 'file:open-folder':
        void shell.switchWorkspace('mod').then(() => {
          const btn = document.getElementById('mh-open-dir') as HTMLButtonElement | null;
          if (btn) btn.click(); else (document.getElementById('mh-in-folder') as HTMLInputElement | null)?.click();
        });
        break;
      case 'file:demo-mechworks':
        void shell.switchWorkspace('mod', { modSection: 'overview' }).then(() => {
          studioStore.loadDemoMechWorks();
          status('Loaded MechWorks Demo Workspace');
        });
        break;
      case 'file:save-folder':
        void shell.switchWorkspace('mod').then(() => (document.getElementById('mh-save-dir') as HTMLButtonElement | null)?.click());
        break;
      case 'file:load-gameset':
        $('in-gameset').click();
        break;
      case 'file:load-default-online':
        void opts.loadDevGameSetSafe(studioStore.hasActiveSession ? studioStore.targetVersion : newModTargetVersion);
        break;
      case 'file:open-structure':
        void shell.switchWorkspace('ships').then(() => $('in-model').click());
        break;
      case 'file:import-model':
        void shell.switchWorkspace('studio').then(() => (document.getElementById('st-in-import') as HTMLInputElement | null)?.click());
        break;
      case 'file:export-mod-zip':
        void studioStore
          .exportZipAsync()
          .then(() => {
            status(`Exported "${studioStore.workspace.modName}" (${studioStore.workspace.projects.length} blocks)`);
          })
          .catch((err) => {
            fail(err instanceof Error ? err.message : String(err));
          });
        break;
      case 'file:export-sbs':
        void shell.switchWorkspace('ships').then(() => $('btn-export').click());
        break;

      // Edit
      case 'edit:undo':
        if (activeWs === 'ships') $('btn-undo').click();
        else status(runStoreHistory(studioStore, activeWs, 'undo') ? 'Undo' : 'Nothing to undo');
        break;
      case 'edit:redo':
        if (activeWs === 'ships') $('btn-redo').click();
        else status(runStoreHistory(studioStore, activeWs, 'redo') ? 'Redo' : 'Nothing to redo');
        break;
      case 'edit:reset-remaps':
        void shell.switchWorkspace('ships').then(() => (document.getElementById('btn-reset-rules') as HTMLButtonElement | null)?.click());
        break;
      case 'edit:auto-unwrap-uvs':
        void shell.switchWorkspace('studio').then(() => (document.getElementById('st-unwrap') as HTMLButtonElement | null)?.click());
        break;
      case 'edit:bake-rotation':
        void shell.switchWorkspace('studio').then(() => (document.querySelector('button[data-qact="rot-bake"]') as HTMLButtonElement | null)?.click());
        break;

      // View
      case 'view:cam-fit':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="fit"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="fit"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:cam-front':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="front"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="front"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:cam-top':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="top"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="top"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:cam-side':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="side"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="side"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:cam-iso':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="iso"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="iso"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:toggle-autorotate':
        if (activeWs === 'ships') (document.getElementById('cam-rotate') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.getElementById('st-auto-rot') as HTMLButtonElement | null)?.click();
        break;
      case 'view:toggle-wireframe':
        if (activeWs === 'studio') (document.getElementById('st-wire-vis') as HTMLButtonElement | null)?.click();
        else void shell.switchWorkspace('studio').then(() => (document.getElementById('st-wire-vis') as HTMLButtonElement | null)?.click());
        break;
      case 'view:preview-inactive':
        if (activeWs === 'studio') (document.getElementById('st-prev-state') as HTMLButtonElement | null)?.click();
        else {
          const chk = document.getElementById('blk-preview-inactive-toggle') as HTMLInputElement | null;
          if (chk) { chk.checked = !chk.checked; chk.dispatchEvent(new Event('change')); }
        }
        break;

      // Window
      case 'window:toggle-left':
        if (activeWs === 'ships') ships.toggleLeftSplitter();
        else if (activeWs === 'studio') Splitter.toggleById('studio-col1');
        else Splitter.toggleById('mod-nav');
        break;
      case 'window:toggle-right':
        if (activeWs === 'ships') ships.toggleRightSplitter();
        else if (activeWs === 'studio') document.querySelector<HTMLElement>('.ui-splitter[data-splitter-id="studio-col4"]')?.dispatchEvent(new MouseEvent('dblclick'));
        break;
      case 'window:toggle-float': {
        const dm = shell.getActiveDockManager();
        if (dm?.activePanelId) {
          dm.toggleFloat(dm.activePanelId);
          status(dm.isFloating(dm.activePanelId) ? 'Floated active window (Alt+F)' : 'Tiled active window back to dock (Alt+F)');
        }
        break;
      }
      case 'window:toggle-monocle': {
        const dm = shell.getActiveDockManager();
        if (dm?.toggleMonocle()) {
          status(dm.isMonocle() ? 'Monocle focus enabled (Alt+M to restore)' : 'Exited monocle focus');
        }
        break;
      }
      case 'window:toggle-split': {
        const dm = shell.getActiveDockManager();
        if (dm?.toggleSplitDirection()) {
          status('Toggled tile split orientation (Alt+V)');
        }
        break;
      }
      case 'window:preset-default-studio':
        if (shell.applyLayoutPreset('default-studio')) status('Applied layout preset: Default Studio');
        break;
      case 'window:preset-wide-3d':
        if (shell.applyLayoutPreset('wide-3d')) status('Applied layout preset: Wide 3D');
        break;
      case 'window:preset-dual-inspector':
        if (shell.applyLayoutPreset('dual-inspector')) status('Applied layout preset: Dual Inspector');
        break;
      case 'window:preset-tiling-focus':
        if (shell.applyLayoutPreset('tiling-focus')) status('Applied layout preset: Tiling Focus');
        break;
      case 'window:save-preset': {
        const rawName =
          typeof window !== 'undefined' && typeof window.prompt === 'function'
            ? window.prompt('Save current window layout as preset:', 'Custom Studio Layout')
            : 'Custom Studio Layout';
        if (rawName && rawName.trim()) {
          const saved = shell.saveCurrentLayoutPreset(rawName.trim());
          if (saved) {
            syncPluginChrome();
            status(`Saved window layout preset "${saved.name}"`);
          }
        }
        break;
      }
      case 'window:reset-layout':
        for (const dm of shell.getDockManagers()) dm.resetLayout();
        Splitter.resetAll();
        viewer.requestRender();
        status('Window layout reset: every panel is back in its default dock');
        break;
      case 'app:preferences':
        opts.openPreferences('general');
        break;
      case 'window:reset-splitters':
        Splitter.resetAll();
        viewer.requestRender();
        status('Reset all panel splitter widths to default');
        break;

      // Tools
      case 'tools:generate-sdf':
        void shell.switchWorkspace('ships').then(() => $('btn-generate').click());
        break;
      case 'tools:compile-atlas':
        void shell.switchWorkspace('mod', { modSection: 'atlases' }).then(() => {
          studioStore.cachedAtlas = null;
          studioStore.getAtlas();
          status('Compiled texture atlases (Active, Emissions, Items)');
        });
        break;
      case 'tools:export-wiki-pack': {
        syncRegistryWithStore(studioStore, registry);
        if (!registry.isActive(MEDIAWIKI_PLUGIN_ID)) {
          status('MediaWiki Exporter add-on is disabled for this workspace (configure in Preferences > Add-ons).');
          break;
        }
        void import('../components/wiki-modal')
          .then(({ exportWikiPackZipAsync }) => exportWikiPackZipAsync(studioStore, { includeBlockRenders: true }))
          .then((msg) => status(msg))
          .catch((err) => {
            if (
              handleDynamicImportFailure(
                err,
                'MediaWiki Exporter',
                shell.notifyStaleDeploy ?? ((ctx) => status(`Update deployed on server; reload to open ${ctx}`)),
              )
            ) {
              return;
            }
            fail(err instanceof Error ? err.message : String(err));
          });
        break;
      }
      case 'tools:toggle-sync-mod': {
        const chk = $('chk-sync-mod') as HTMLInputElement;
        chk.checked = !chk.checked;
        chk.dispatchEvent(new Event('change'));
        break;
      }
      case 'tools:migrate-016': {
        activeMigrationModal?.destroy();
        activeMigrationModal = openMigrationModal(studioStore as MigratableStore, {
          toVersion: '0.1.6',
          onStatus: status,
          onApplied: () => {
            shell.refreshChrome();
            shell.refreshModHub?.();
          },
          onUndone: () => {
            shell.refreshChrome();
            shell.refreshModHub?.();
          },
          onClose: () => {
            activeMigrationModal = null;
          },
        });
        break;
      }

      // Help
      case 'help:shortcuts': {
        const preset = loadStudioKeymap();
        const rows = studioShortcutsForPreset(preset);
        showInfoModal(
          `Keyboard Shortcuts (3D Studio: ${preset === 'blender' ? 'Blender' : 'Default'})`,
          `<div style="display:grid;grid-template-columns:150px 1fr;gap:6px 12px">${rows.map(([k, v]) => `<kbd>${escapeHtml(k)}</kbd><span>${escapeHtml(v)}</span>`).join('')}</div>`,
        );
        break;
      }
      case 'help:schema-rules': {
        const prof = getVersionProfile(studioStore.targetVersion);
        const valInput = studioStore.getValidationInput();
        const val = studioStore.validateActiveWorkspace();
        const evalCtx = syncRegistryWithStore(studioStore, registry);
        const pluginDiags = registry.runValidators(valInput, evalCtx);
        const allDiags: Array<{
          severity: 'error' | 'warning' | 'deprecated' | 'info';
          code: string;
          entityId: string;
          field?: string;
          message: string;
          suggestion?: string;
          pluginId?: string;
        }> = [...val.diagnostics, ...pluginDiags];
        let errorCount = val.counts.error;
        let warnCount = val.counts.warning;
        let depCount = val.counts.deprecated;
        let infoCount = 0;
        for (const pd of pluginDiags) {
          if (pd.severity === 'error') errorCount++;
          else if (pd.severity === 'warning') warnCount++;
          else if (pd.severity === 'deprecated') depCount++;
          else infoCount++;
        }
        const mig = studioStore.targetVersion === '0.1.5.1' && canMigrate('0.1.5.1', '0.1.6')
          ? computeStoreMigrationPreview(studioStore as MigratableStore, '0.1.6') : null;
        const borderForSeverity = (sev: 'error' | 'warning' | 'deprecated' | 'info'): string =>
          sev === 'error' ? 'var(--bad)' : sev === 'info' ? 'var(--info)' : 'var(--warn)';
        const diagHtml = allDiags.length === 0
          ? `<div style="color:var(--ok);margin-bottom:10px;">All active workspace entries pass ${prof.label} schema validation (0 errors, 0 warnings).</div>`
          : `<div style="margin-bottom:10px;">
              <div style="margin-bottom:6px;font-weight:600;">Active Workspace Diagnostics (${errorCount} errors, ${warnCount} warnings, ${depCount} deprecated${infoCount > 0 ? `, ${infoCount} info` : ''}):</div>
              <div style="max-height:210px;overflow:auto;display:grid;gap:4px;">
                ${allDiags.slice(0, 60).map((d) => `<div data-diag-severity="${escapeHtml(d.severity)}" style="padding:4px 6px;background:var(--panel2);border-left:2px solid ${borderForSeverity(d.severity)};font-size:11.5px;">
                  <b>${escapeHtml(d.severity.toUpperCase())}</b> <code>${escapeHtml(d.entityId)}${d.field ? `.${escapeHtml(d.field)}` : ''}</code>${d.pluginId ? ` <small style="color:var(--dim);">[${escapeHtml(d.pluginId)}]</small>` : ''}<span>: ${escapeHtml(d.message)}</span>
                  ${d.suggestion ? `<div style="color:var(--dim);font-size:11px;">Hint: ${escapeHtml(d.suggestion)}</div>` : ''}
                </div>`).join('')}
              </div>
            </div>`;
        const migHtml = mig
          ? `<div id="schema-rules-mig-card" style="margin-bottom:10px;padding:8px 10px;background:var(--panel2);border:1px solid var(--line2);border-radius:6px;display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:11.5px;">
              <div>
                <b>0.1.5.1 -&gt; 0.1.6 Migration Preview:</b>
                ${
                  mig.changes.length > 0
                    ? `${mig.changes.length} planned update${mig.changes.length === 1 ? '' : 's'} ready to inspect and apply.`
                    : 'Ready to upgrade workspace schema profile to Spacebox 0.1.6.'
                }
              </div>
              <button type="button" id="schema-rules-migrate-btn" class="primary" data-migrate-target="0.1.6" style="flex:none;padding:4px 10px;font-size:11px;">
                ${iconSvg('refresh', 11)} <span>Migrate Mod to Spacebox 0.1.6</span>
              </button>
            </div>`
          : '';
        showInfoModal(
          `${prof.label} Schema Rules & Validation`,
          `${diagHtml}${migHtml}
          <ul style="margin:0;padding-left:18px;display:grid;gap:6px">
            <li><b>Active Profile:</b> <code>${prof.id}</code> (${prof.blockTypes.length} block types, ${prof.itemTypes.length} item types, ${prof.components.length} components, ${prof.mobBehaviours.length} mob behaviours).</li>
            <li><b>Block Name / Description:</b> Max 20 / 72 chars; Mass &amp; Durability <code>1..255</code>; PowerToDrill <code>0..255</code>.</li>
            <li><b>3D Bounds:</b> Volumetric <code>.obj</code> vertices fit within <code>[-0.5, 0.5]</code> (centered) or <code>[0, 1]</code> (Spacebox patch convention).</li>
            <li><b>Textures:</b> <code>16px..1024px</code> PNG (Active, Inactive, and Emissions glow layer; <code>4096px</code> atlases).</li>
          </ul>`,
        );
        const schemaMigBtn = document.querySelector<HTMLButtonElement>('#schema-rules-migrate-btn');
        schemaMigBtn?.addEventListener('click', () => {
          document.querySelector('#app-info-modal')?.remove();
          triggerMenuAction('tools:migrate-016');
        });
        break;
      }
      case 'help:welcome':
        shell.openStartScreen() || opts.openWelcomeFallback();
        break;
      case 'help:github':
        window.open('https://github.com/PasterLak/SpaceboxModding', '_blank', 'noopener,noreferrer');
        break;
      default: {
        const actStr = String(action);
        if (actStr.startsWith('window:preset:')) {
          const presetId = actStr.slice('window:preset:'.length);
          const preset = listLayoutPresets().find((p) => p.id === presetId);
          if (shell.applyLayoutPreset(presetId)) {
            status(`Applied layout preset: ${preset?.name ?? presetId}`);
          }
          break;
        }
        void pluginHost.runCommand(actStr);
        break;
      }
    }
  };

  // ---------- Desktop Menu Bar & Header Quick Controls ----------
  const menuEl = document.getElementById('app-menubar');
  const menuBar = menuEl ? new DesktopMenuBar(menuEl, { onAction: triggerMenuAction }) : null;

  document.getElementById('hdr-ui-scale-down')?.addEventListener('click', () => triggerMenuAction('view:ui-scale-down'));
  document.getElementById('hdr-ui-scale-up')?.addEventListener('click', () => triggerMenuAction('view:ui-scale-up'));
  document.getElementById('hdr-ui-scale-reset')?.addEventListener('click', () => triggerMenuAction('view:ui-scale-reset'));
  applyUiScale(loadUiScale(), false);
  document.getElementById('hdr-quick-open')?.addEventListener('click', () => triggerMenuAction('file:open-folder'));
  document.getElementById('hdr-quick-save')?.addEventListener('click', () => triggerMenuAction('file:save-folder'));
  document.getElementById('hdr-quick-export')?.addEventListener('click', () => {
    triggerMenuAction(shell.getActiveWs() === 'ships' ? 'file:export-sbs' : 'file:export-mod-zip');
  });

  // ---------- Contextual CAD Ribbon ----------
  const ribbonEl = document.getElementById('app-ribbon');
  if (ribbonEl) {
    const ribbon = new Ribbon(ribbonEl, {
      onWorkspace: (ws) => void shell.switchWorkspace(ws),
      onAction: (a) => {
        if (a === 'studio:toggle-uv-pane') {
          const hidden = document.querySelector('#ws-studio .st-main')?.classList.toggle('uv-hidden') ?? false;
          window.dispatchEvent(new Event('resize'));
          status(hidden ? '2D UV pane hidden: full-width 3D viewport' : '2D UV pane shown');
        } else if (a === 'app:preferences-layout') opts.openPreferences('layout');
        else triggerMenuAction(a as MenuActionId);
      },
      onStatus: status,
      prefs: loadRibbonPrefs(),
      searchEl: document.getElementById('hdr-search'),
    });
    // Mod IDE commands: what the Mod IDE ribbon buttons run (src/ui/mod/mod-commands.ts).
    appCommands.register(createModCommands({
      action: (a) => triggerMenuAction(a as MenuActionId),
      scope: () => document.getElementById('ws-mod'),
      doc: () => document,
      entryAction: (kind) => {
        if (shell.getActiveWs() !== 'mod') return null;
        const acts = shell.getModHub?.()?.entryActions();
        // A section that offers list actions but leaves one out: that command is greyed out, not looked up by label.
        return acts ? acts[kind] ?? NO_ENTRY_ACTION : null;
      },
      layout: () => (shell.getActiveWs() === 'mod' ? shell.getModHub?.()?.layout ?? null : null),
    }));
    shell.setRibbon(ribbon);
    ribbon.setWorkspace(shell.getActiveWs());
    document.getElementById('ws-stage')?.addEventListener('click', () => shell.refreshChrome(), true);
    document.getElementById('ws-stage')?.addEventListener('change', () => shell.refreshChrome(), true);
    studioStore.subscribe(() => shell.refreshChrome());
    // Keyboard shortcuts run commands without a click on the page: relight the ribbon after each one.
    appCommands.onRun(() => shell.refreshChrome());
    // Panels enable controls after async work (a ship finished loading, a file was read): keep the ribbon in step.
    const stage = document.getElementById('ws-stage');
    if (stage && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => shell.refreshChrome()).observe(stage, { subtree: true, attributes: true, attributeFilter: ['disabled'] });
    }
  }

  const syncPluginChrome = (): void => {
    const evalCtx = syncRegistryWithStore(studioStore, registry);
    const wikiActive = registry.isActive(MEDIAWIKI_PLUGIN_ID);
    const activeCommands = registry.getCommands(evalCtx);

    const canUpgradeTo016 = studioStore.targetVersion === '0.1.5.1' && canMigrate('0.1.5.1', '0.1.6');

    if (menuBar) {
      menuBar.setHiddenActions(wikiActive ? [] : ['tools:export-wiki-pack']);
      const byGroup = new Map<string, MenuItemDef[]>();
      if (canUpgradeTo016) {
        const toolsList = byGroup.get('Tools') ?? [];
        toolsList.push({
          id: 'tools:migrate-016',
          label: 'Migrate Mod to Spacebox 0.1.6...',
        });
        byGroup.set('Tools', toolsList);
      }
      for (const cmd of activeCommands) {
        if (!cmd.menuGroup) continue;
        const list = byGroup.get(cmd.menuGroup) ?? [];
        list.push({
          id: cmd.id,
          label: cmd.label,
          shortcut: cmd.defaultShortcut,
        });
        byGroup.set(cmd.menuGroup, list);
      }
      const customPresets = listLayoutPresets().filter((p) => !p.builtIn);
      if (customPresets.length > 0) {
        const winList = byGroup.get('Window') ?? [];
        for (const cp of customPresets) {
          winList.push({
            id: `window:preset:${cp.id}`,
            label: `Layout Preset: ${cp.name} (Custom)`,
          });
        }
        byGroup.set('Window', winList);
      }
      for (const grp of MENU_GROUP_LABELS) {
        menuBar.setDynamicItems(grp, byGroup.get(grp) ?? []);
      }
    }

    const r = shell.getRibbon();
    if (r) {
      const pluginBtns: PluginRibbonButtonSpec[] = [];
      if (canUpgradeTo016) {
        pluginBtns.push({
          workspace: 'mod',
          group: 'Validate',
          button: {
            id: 'rb-migrate-016',
            label: 'Migrate 0.1.6',
            icon: 'sync',
            title: 'Migrate Mod to Spacebox 0.1.6 (preview schema diff and apply with Undo)',
            target: { action: 'tools:migrate-016' },
          },
        });
      }
      for (const cmd of activeCommands) {
        if (!cmd.ribbon) continue;
        pluginBtns.push({
          workspace: cmd.ribbon.workspace,
          group: cmd.ribbon.group,
          button: {
            id: cmd.ribbon.buttonId || `rb-plug-${cmd.id.replace(/[^a-z0-9_-]+/gi, '-')}`,
            label: cmd.label,
            icon: cmd.ribbon.icon,
            title: cmd.ribbon.title || cmd.label,
            target: { action: cmd.id },
          },
        });
      }
      r.setPluginButtons(pluginBtns, wikiActive ? [] : ['rb-wiki', 'rb-wikipack']);
    }
  };

  const unsubRegistryChrome = registry.subscribe(() => {
    syncPluginChrome();
    shell.refreshModHub?.();
  });
  // New mods start at the default target version (Preferences, newest by default) or the one picked on the Start
  // page; they no longer inherit the version of whichever session happens to be open.
  const unsubStoreChrome = studioStore.subscribe(() => syncPluginChrome());
  const unsubSessionChrome = studioStore.onSessionChange(() => syncPluginChrome());
  syncPluginChrome();

  // ---------- Start / File Backstage Hub & Sample Icons ----------
  const inNewTab = (): void => { if (studioStore.hasActiveSession) studioStore.openNextInNewTab = true; };
  const openDemoShip = (): void => {
    if (studioStore.hasActiveSession) studioStore.createNewSessionTab({ title: 'Starter Corvette Mk1', workspaceTab: 'ships' });
    else studioStore.hasActiveSession = true;
    void shell.switchWorkspace('ships').then(() => ships.loadDemo());
  };

  const runWelcomeAction = (a: WelcomeAction): void => {
    if (a === 'open-gameset' || a === 'open-extension' || a === 'load-mechworks' || a === 'load-dev-gameset' || a === 'new-extension') inNewTab();
    switch (a) {
      case 'open-gameset': triggerMenuAction('file:load-gameset'); break;
      case 'open-extension': triggerMenuAction('file:open-folder'); break;
      case 'new-extension': triggerMenuAction('file:new-mod'); break;
      case 'load-mechworks': triggerMenuAction('file:demo-mechworks'); break;
      case 'open-studio': void shell.switchWorkspace('studio'); break;
      case 'open-ships': void shell.switchWorkspace('ships'); break;
      case 'load-dev-gameset': void opts.loadDevGameSetSafe(newModTargetVersion); break;
      case 'demo-ship': openDemoShip(); break;
    }
  };

  const runRecentEntry = (entry: RecentEntry): void => {
    const entryVer = parseRecentVersion(entry);
    if (entry.action === 'load-dev-gameset') {
      inNewTab();
      const targetVer = entryVer ?? newModTargetVersion;
      setSelectedTargetVersion(targetVer);
      void opts.loadDevGameSetSafe(targetVer);
      return;
    }
    if (entryVer) setSelectedTargetVersion(entryVer);
    runWelcomeAction(entry.action);
  };

  const sampleIcons: Partial<Record<BackstageSample, string>> = {};
  const pngUrl = (b: Uint8Array | undefined) => (b ? URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/png' })) : undefined);
  setTimeout(() => {
    const put = (k: BackstageSample, f: () => Uint8Array | undefined) => {
      try { const u = pngUrl(f()); if (u) sampleIcons[k] = u; } catch { /* keep vector art */ }
    };
    put('mechworks', () => mechworksIconPng());
    put('doors', () => buildDoorsFiles()['icon.png']);
    put('aero', () => buildAeroShapesFiles()['icon.png']);
    put('chroma', () => buildChromaHullFiles()['icon.png']);
    put('default', () => defaultGameSetIconPng());
    put('corvette', () => corvetteIconPng());
    shell.getBackstage()?.refreshIcons();
    if (import.meta.env.DEV) {
      void fetch('/__dev/info')
        .then(async (infoRes) => {
          if (!infoRes.ok) return;
          const info = (await infoRes.json()) as { gameset?: boolean };
          if (!info.gameset) return;
          const listRes = await fetch('/__dev/list');
          if (!listRes.ok) return;
          const list = (await listRes.json()) as string[];
          if (!Array.isArray(list) || !list.includes('icon.png')) return;
          const r = await fetch('/__dev/file?p=icon.png');
          if (!r.ok || !(r.headers.get('content-type') ?? 'image/png').includes('png')) return;
          const b = new Uint8Array(await r.arrayBuffer());
          if (b[0] === 0x89 && b[1] === 0x50) { sampleIcons.default = pngUrl(b)!; shell.getBackstage()?.refreshIcons(); }
        })
        .catch(() => { /* no dev GameSet */ });
    }
  }, 50);

  const loadPack = (label: string, files: Record<string, Uint8Array>): void => {
    inNewTab();
    void shell.switchWorkspace('mod', { modSection: 'overview' }).then(() => {
      studioStore.replaceWorkspace(importWorkspaceFromFiles(files), null);
      rememberRecent(label, 'open-extension');
      status(`Loaded ${label} (${studioStore.workspace.projects.length} blocks)`);
    });
  };

  const importAnyFile = (): void => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.zip,.sbs,.schem,.litematic,.schematic,.nbt,.mcstructure,.obj,.bbmodel,.json,.png';
    inp.addEventListener('change', () => {
      const f = inp.files?.[0];
      if (!f) return;
      if (/\.zip$/i.test(f.name) && inp.files) {
        inNewTab();
        void shell.switchWorkspace('mod', { modSection: 'overview' }).then(() =>
          studioStore
            .openFromFileList(inp.files!)
            .then((msg) => status(msg))
            .catch((err) => fail(err instanceof Error ? err.message : String(err))),
        );
        return;
      }
      const structure = /\.(sbs|schem|litematic|schematic|nbt|mcstructure)$/i.test(f.name);
      const targetId = structure ? 'in-model' : 'st-in-import';
      void shell.switchWorkspace(structure ? 'ships' : 'studio').then(() => {
        const target = document.getElementById(targetId) as HTMLInputElement | null;
        if (!target) return;
        const dt = new DataTransfer();
        dt.items.add(f);
        target.files = dt.files;
        target.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
    inp.click();
  };

  const backstageEl = document.getElementById('backstage');
  if (backstageEl) {
    const backstage = new Backstage(backstageEl, {
      projectName: () => {
        const cur = studioStore.sessions.find((t) => t.id === studioStore.activeSessionId);
        return cur ? studioStore.sessionTitle(cur) : 'Untitled';
      },
      hasSession: () => studioStore.hasActiveSession,
      sampleIcons: () => sampleIcons,
      onPreferences: () => opts.openPreferences('general'),
      getNewModVersion: () => newModTargetVersion,
      setNewModVersion: (v) => setSelectedTargetVersion(v),
      onNew: (kind) => {
        if (kind === 'mod') {
          if (studioStore.hasActiveSession) {
            studioStore.createNewSessionTab({ title: undefined, targetVersion: newModTargetVersion });
            void shell.switchWorkspace('mod', { modSection: 'overview' });
            status(`New blank mod opened (${getVersionProfile(newModTargetVersion).label})`);
          } else triggerMenuAction('file:new-mod');
        } else if (kind === 'block') {
          if (studioStore.hasActiveSession) studioStore.createNewSessionTab({ workspaceTab: 'studio', targetVersion: newModTargetVersion });
          else studioStore.loadBlankMod(newModTargetVersion);
          void shell.switchWorkspace('studio').then(() => (document.getElementById('st-new-block') as HTMLButtonElement | null)?.click());
        } else if (kind === 'open') { inNewTab(); triggerMenuAction('file:open-folder'); }
        else { studioStore.hasActiveSession = true; importAnyFile(); }
      },
      onSave: () => triggerMenuAction('file:save-folder'),
      onSaveAs: () => triggerMenuAction('file:export-mod-zip'),
      onExport: () => {
        const activeWs = shell.getActiveWs();
        if (activeWs === 'ships') triggerMenuAction('file:export-sbs');
        else if (activeWs === 'studio') (document.getElementById('st-btn-obj') as HTMLButtonElement | null)?.click();
        else triggerMenuAction('file:export-mod-zip');
      },
      onModProperties: () => void shell.switchWorkspace('mod', { modSection: 'overview' }),
      onSample: (key) => {
        if (key === 'mechworks') { inNewTab(); triggerMenuAction('file:demo-mechworks'); }
        else if (key === 'doors') loadPack(DOORS_FOLDER_NAME, buildDoorsFiles());
        else if (key === 'aero') loadPack(AERO_FOLDER_NAME, buildAeroShapesFiles());
        else if (key === 'chroma') loadPack(CHROMA_FOLDER_NAME, buildChromaHullFiles());
        else if (key === 'corvette') openDemoShip();
        else { inNewTab(); void opts.loadDevGameSetSafe(newModTargetVersion); }
      },
      onRecent: (entry) => runRecentEntry(entry),
      listRecover: () => studioStore.autosaves.list(),
      onRestore: async (id) => {
        const meta = await studioStore.restoreAutosave(id);
        if (meta) status(`Restored "${meta.modName}" from ${new Date(meta.at).toLocaleString()}`);
        else fail('That recovery snapshot could not be read');
      },
      onDownload: async (id) => {
        const z = await studioStore.autosaveZip(id);
        if (z) downloadBlob(new Blob([z.bytes as BlobPart], { type: 'application/zip' }), z.name);
      },
      onDelete: async (id) => { await studioStore.autosaves.remove(id); status('Recovery snapshot deleted'); },
      getUiScale: () => getUiScale(),
      setUiScale: (v) => { applyUiScale(v); window.dispatchEvent(new Event('resize')); },
      getAutosave: () => isAutosaveEnabled(),
      setAutosave: (v) => setAutosaveEnabled(v),
      getShowStart: () => shouldShowWelcomeOnStartup(),
      setShowStart: (v) => setShowWelcomeOnStartup(v),
      shortcuts: () => [
        ['Ctrl+N', 'New (Start screen)'], ['Ctrl+O', 'Open a Mod or GameSet folder'], ['Ctrl+S', 'Save folder'],
        ['Ctrl+Shift+S', 'Save As (.zip)'], ['Ctrl+,', 'Preferences'], ['Esc', 'Close the Start screen'],
        ['/ or Ctrl+K', 'Search commands'],
        ...studioShortcutsForPreset(loadStudioKeymap()),
      ],
    });
    shell.setBackstage(backstage);
    document.getElementById('btn-home-backstage')?.addEventListener('click', () => backstage.toggle('start'));
    document.getElementById('hdr-help-btn')?.addEventListener('click', () => backstage.toggle('shortcuts'));
    document.getElementById('btn-file-backstage')?.addEventListener('click', () => backstage.toggle('start'));
    shell.bindDocTabs();
  }

  // ---------- Command Palette & Global Keyboard Shortcuts ----------
  const cmdInput = document.getElementById('hdr-cmd-search') as HTMLInputElement | null;
  const cmdResults = document.getElementById('hdr-cmd-results');
  const buildPaletteCommands = (): PaletteCommand[] => {
    const evalCtx = syncRegistryWithStore(studioStore, registry);
    const wikiActive = registry.isActive(MEDIAWIKI_PLUGIN_ID);
    const out: PaletteCommand[] = [];
    const wsName = { mod: 'Mod IDE', studio: '3D Studio', ships: 'Ships' } as const;
    // One entry per command: ribbon buttons that run a menu action are listed once, under the menu's fuller label,
    // with the ribbon label kept as a search keyword.
    const menuIds = new Set(STUDIO_MENUS.flatMap((g) => g.items.filter((it) => !it.separator && it.id).map((it) => String(it.id))));
    const ribbonAliases = new Map<string, string[]>();
    for (const c of Ribbon.allCommands()) {
      if (c.group === 'Window' && c.ws !== 'mod') continue;
      if (!wikiActive && (c.button.id === 'rb-wiki' || c.button.id === 'rb-wikipack')) continue;
      const t = c.button.target;
      const sameAs =
        'action' in t ? t.action : 'command' in t && MOD_COMMAND_ACTIONS[t.command] ? MOD_COMMAND_ACTIONS[t.command]! : (RIBBON_MENU_TWINS[c.button.id] ?? '');
      if (sameAs && menuIds.has(sameAs)) {
        ribbonAliases.set(sameAs, [...(ribbonAliases.get(sameAs) ?? []), c.button.label]);
        continue;
      }
      out.push({
        id: `rb:${c.ws}:${c.button.id}`, label: c.button.label, hint: `${wsName[c.ws]} / ${c.group}`, keywords: c.button.title,
        run: () => void shell.switchWorkspace(c.ws).then(() => requestAnimationFrame(() => shell.getRibbon()?.run(c.button.id))),
      });
    }
    const addedActionIds = new Set<string>();
    for (const g of STUDIO_MENUS) {
      for (const it of g.items) {
        if (it.separator || !it.id) continue;
        if (!wikiActive && it.id === 'tools:export-wiki-pack') continue;
        addedActionIds.add(String(it.id));
        const aliases = ribbonAliases.get(String(it.id));
        out.push({
          id: `menu:${it.id}`, label: it.label ?? String(it.id), hint: `${g.label}${it.shortcut ? `  ${it.shortcut}` : ''}`,
          keywords: aliases?.join(' '),
          run: () => triggerMenuAction(it.id as MenuActionId),
        });
      }
    }
    for (const cmd of registry.getCommands(evalCtx)) {
      if (addedActionIds.has(cmd.id)) continue;
      out.push({
        id: `plugin:${cmd.id}`,
        label: cmd.label,
        hint: cmd.hint ?? `${cmd.category}${cmd.defaultShortcut ? `  ${cmd.defaultShortcut}` : ''}`,
        keywords: cmd.keywords,
        run: () => {
          if (cmd.workspace && cmd.workspace !== 'any' && cmd.workspace !== shell.getActiveWs()) {
            void shell.switchWorkspace(cmd.workspace).then(() => pluginHost.runCommand(cmd.id));
          } else {
            void pluginHost.runCommand(cmd.id);
          }
        },
      });
    }
    for (const cp of listLayoutPresets().filter((p) => !p.builtIn)) {
      out.push({
        id: `preset:${cp.id}`,
        label: `Layout Preset: ${cp.name}`,
        hint: 'Window / Custom Preset',
        keywords: `layout preset window ${cp.name}`,
        run: () => triggerMenuAction(`window:preset:${cp.id}`),
      });
    }
    out.push({
      id: 'tools:migrate-016',
      label: 'Migrate Mod to Spacebox 0.1.6',
      hint: 'Validate & Inspect / Schema Migration',
      keywords: 'upgrade 0.1.5.1 0.1.6 migrate version schema diff undo',
      run: () => triggerMenuAction('tools:migrate-016'),
    });
    out.push({ id: 'bs:start', label: 'Start screen', hint: 'File', run: () => void shell.getBackstage()?.open('start') });
    out.push({ id: 'bs:recover', label: 'Recover autosaved session', hint: 'File', keywords: 'restore autosave backup', run: () => void shell.getBackstage()?.open('recover') });
    studioStore.workspace.projects.forEach((p, i) => out.push({
      id: `block:${p.meta.blockId}`, label: p.meta.name || p.meta.blockId, hint: `Block ${p.meta.blockId}`, keywords: p.meta.blockId,
      run: () => void shell.switchWorkspace('studio', { blockIndex: i }),
    }));
    for (const [id, it] of studioStore.entities.items) {
      out.push({ id: `item:${id}`, label: String((it as { Name?: string }).Name ?? id), hint: `Item ${id}`, keywords: id, run: () => void shell.switchWorkspace('mod', { modSection: 'items' }) });
    }
    return out;
  };
  const palette = cmdInput && cmdResults ? attachCommandPalette(cmdInput, cmdResults, buildPaletteCommands) : null;

  cmdInput?.addEventListener('input', () => { const r = shell.getRibbon(); if (r?.preferences.searchInRibbon) r.filter(cmdInput.value); });
  cmdInput?.addEventListener('blur', () => { setTimeout(() => { const r = shell.getRibbon(); if (r?.preferences.searchInRibbon) r.filter(''); }, 200); });

  const onWindowKeyDown = (e: KeyboardEvent) => {
    const prefsOverlay =
      typeof document.getElementById === 'function'
        ? document.getElementById('prefs-root')
        : document.querySelector<HTMLElement>('#prefs-root');
    if (prefsOverlay && !prefsOverlay.hidden) return;
    const prefsDialogEl = document.querySelector?.('#prefs-dialog') as HTMLElement | null;
    if (prefsDialogEl && !prefsDialogEl.hidden && !prefsDialogEl.closest?.('[hidden]')) return;
    if (document.querySelector?.('#app-migration-modal')) return;

    const t = e.target as HTMLElement | null;
    const tag = (t?.tagName ?? '').toUpperCase();
    const typing = Boolean(
      t && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable),
    );
    const ctrl = Boolean(e.ctrlKey || e.metaKey);

    if (!typing && !ctrl && !e.altKey && e.key === '/') {
      e.preventDefault?.();
      palette?.focus();
      return;
    }

    const combo = normalizeShortcutCombo({
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
    });
    if (!combo) return;

    const eff = resolveEffectiveKeybindings(BUILTIN_SHORTCUT_CATALOG, loadKeybindingOverrides());
    if (combo === eff['shell:command-palette']) {
      e.preventDefault?.();
      palette?.focus();
    } else if (combo === eff['app:preferences']) {
      e.preventDefault?.();
      if (!opts.openPreferences('general')) void shell.getBackstage()?.open('preferences');
    } else if (combo === eff['file:new-mod'] && !typing) {
      e.preventDefault?.();
      void shell.getBackstage()?.open('new');
    } else if (combo === eff['file:open-folder']) {
      e.preventDefault?.();
      triggerMenuAction('file:open-folder');
    } else if (combo === eff['file:export-mod-zip']) {
      e.preventDefault?.();
      triggerMenuAction('file:export-mod-zip');
    } else if (combo === eff['file:save-folder']) {
      e.preventDefault?.();
      triggerMenuAction('file:save-folder');
    } else if (!typing && combo === eff['edit:undo'] && eff['edit:undo'] !== 'Ctrl+Z') {
      e.preventDefault?.();
      triggerMenuAction('edit:undo');
    } else if (!typing && combo === eff['edit:redo'] && eff['edit:redo'] !== 'Ctrl+Y') {
      e.preventDefault?.();
      triggerMenuAction('edit:redo');
    } else if (!typing && shell.getActiveWs() === 'ships' && combo === eff['ships:export-sbs']) {
      e.preventDefault?.();
      triggerMenuAction('file:export-sbs');
    } else if (!typing && shell.getActiveWs() === 'ships' && combo === eff['ships:fit-camera']) {
      e.preventDefault?.();
      triggerMenuAction('view:cam-fit');
    }
  };
  window.addEventListener('keydown', onWindowKeyDown);

  bindQuickUndoButtons(
    document.getElementById('hdr-quick-undo'),
    document.getElementById('hdr-quick-redo'),
    (dir) => triggerMenuAction(dir === 'undo' ? 'edit:undo' : 'edit:redo'),
  );

  return {
    triggerMenuAction,
    runWelcomeAction,
    runRecentEntry,
    getTargetVersion: () => newModTargetVersion,
    setTargetVersion: setSelectedTargetVersion,
    menuBar,
    buildPaletteCommands,
    syncPluginChrome,
    destroy: () => {
      window.removeEventListener('keydown', onWindowKeyDown);
      unsubRegistryChrome();
      unsubStoreChrome();
      unsubSessionChrome();
      activeMigrationModal?.destroy();
      activeMigrationModal = null;
      menuBar?.destroy();
    },
  };
}
