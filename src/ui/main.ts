// Browser entry point: initializes boot splash progression, 3D Viewer & StudioStore, Ship Builder controller,
// unified workspace shell, desktop menus & command palette, Preferences dialog, dev/remote GameSet loader, and initial route.

import { Viewer } from '../viewer/viewer';
import { APP_BRAND, BUILD_INFO, buildDescription, detectReleaseChannel, formatBuildDate, versionLabel } from '../core/brand';
import { globalPluginRegistry } from '../core/plugins';
import {
  DEFAULT_APPEARANCE_PREFS,
  DEFAULT_WM_PREFS,
  DEFAULT_WORKSPACE_DEFAULTS,
  loadAppearancePrefs,
  loadKeybindingOverrides,
  loadWindowManagerPrefs,
  loadWorkspaceDefaultsPrefs,
  saveAppearancePrefs,
  saveKeybindingOverrides,
  saveWindowManagerPrefs,
  saveWorkspaceDefaultsPrefs,
} from '../core/preferences';
import { DEFAULT_WIKI_ADDON_PREFS, loadWikiAddonPrefs, saveWikiAddonPrefs } from '../core/wiki-prefs';
import { isSupportedVersionId, type SpaceboxVersionId } from '../schema/versions';
import { loadStudioKeymap, saveStudioKeymap, studioShortcutsForPreset } from '../studio/keymap';
import { StudioStore, isAutosaveEnabled, setAutosaveEnabled, type WorkspaceTabId } from './studio-store';
import { attachCollapsibleBoxes, attachNumericScrubbing } from './components/splitter';
import { RIBBON_HOOK_CSS, loadRibbonPrefs, saveRibbonPrefs } from './components/ribbon';
import { loadNavPrefs, saveNavPrefs } from './components/nav-bar';
import { PreferencesDialog, applyAppearanceToDocument } from './components/preferences-dialog';
import { loadGraphicsPrefs, saveGraphicsPrefs } from './components/graphics-prefs';
import {
  WelcomeModal,
  loadStartupScreenMode,
  rememberRecent,
  saveStartupScreenMode,
  shouldShowWelcomeOnStartup,
  type WelcomeAction,
} from './components/welcome-modal';
import { applyUiScale, getUiScale } from './components/ui-scale';
import { mountGlobalProgressBar } from './components/progress-bar';
import { ensureBuiltinPluginsRegistered, globalPluginHost, syncRegistryWithStore } from './plugins';
import { bindShipPlugins } from './ships/ship-plugins';
import { fetchRemoteDefaultGameSet } from './remote-gameset-loader';
import { $, nextFrame } from './ships/ship-builder-core';
import { createShipBuilderController } from './ships/ship-builder-panel';
import { createShipCommands } from './ships/ship-commands';
import { createShipLayoutCommands } from './ships/ship-layout';
import { appCommands } from './commands/registry';
import { installUnsavedChangesGuard } from './unsaved-guard';
import { createWorkspaceShell, type WorkspaceShell } from './shell/workspace-shell';
import { mountAppMenusAndPalette } from './shell/app-menus-and-palette';

type BootApi = { set(pct: number, msg?: string): void; done(): void };
const boot = (window as unknown as { __boot?: BootApi }).__boot;
boot?.set(25, 'Initializing Workspaces...');

const viewer = new Viewer($('view'));
boot?.set(55, 'Creating 3D viewport...');

const status = (msg: string): void => {
  $('status').textContent = msg;
  $('error').textContent = '';
};
const fail = (msg: string): void => {
  $('error').textContent = msg;
};

const studioStore = new StudioStore();
installUnsavedChangesGuard(studioStore);
ensureBuiltinPluginsRegistered(globalPluginRegistry);
syncRegistryWithStore(studioStore, globalPluginRegistry);
applyAppearanceToDocument(loadAppearancePrefs());
const appRoot = document.getElementById('app');
if (appRoot) mountGlobalProgressBar(appRoot);
const initialNavPrefs = loadNavPrefs();
let shellRef: WorkspaceShell | null = null;

const shipBuilder = createShipBuilderController({
  store: studioStore,
  viewer,
  getActiveWs: () => shellRef?.getActiveWs() ?? 'mod',
  getNavPrefs: () => shellRef?.getNavPrefs() ?? initialNavPrefs,
  registerNavBar: (nb) => shellRef?.registerNavBar(nb),
  registerDockManager: (dm) => shellRef?.registerDockManager(dm),
  onUpdateWorkspaceHeader: () => shellRef?.updateWorkspaceHeader(),
  onStatus: status,
  onFail: fail,
});
// Ship Builder commands: the Ships ribbon, the command search and plugins run the builder's actions through them.
appCommands.register([...createShipCommands(() => shipBuilder.actions), ...createShipLayoutCommands(() => shipBuilder.layout)]);
// Plugins reach the Ship Builder as env.ships; their Ship Builder layout presets become Layout: commands.
bindShipPlugins(shipBuilder, globalPluginHost);

if (new URLSearchParams(location.search).has('demo')) {
  void shipBuilder.loadDemo();
}

// ---------- dev server shortcut: /?dev loads files named by BLOCKPORT_DEV_* (see vite.config.ts) ----------
if (import.meta.env.DEV && new URLSearchParams(location.search).has('dev')) {
  void (async () => {
    const info = (await (await fetch('/__dev/info')).json()) as { gameset: boolean; model: string | null };
    if (info.gameset && new URLSearchParams(location.search).get('dev') !== 'model') {
      const files = (await (await fetch('/__dev/list')).json()) as string[];
      await shipBuilder.setGameSet({
        list: () => files,
        read: async (p) => new Uint8Array(await (await fetch(`/__dev/file?p=${encodeURIComponent(p)}`)).arrayBuffer()),
      });
    }
    if (info.model) {
      await shipBuilder.setModel(new Uint8Array(await (await fetch('/__dev/model')).arrayBuffer()), info.model);
    }
  })();
}

// ---------- Unified Spacebox Studio Workspace Orchestration ----------
boot?.set(75, 'Preparing editors...');
await nextFrame();

const shell = createWorkspaceShell({
  store: studioStore,
  viewer,
  ships: shipBuilder,
  initialNavPrefs,
  onStatus: status,
  onFail: fail,
});
shellRef = shell;

// Hidden panel controls the ribbon now drives (kept in the DOM for handlers and tests).
{
  const st = document.createElement('style');
  st.id = 'ribbon-hook-css';
  st.textContent = RIBBON_HOOK_CSS;
  document.head.appendChild(st);
}
attachCollapsibleBoxes(document.body);
attachNumericScrubbing(document.body);

let prefsDialog: PreferencesDialog | null = null;
let triggerMenuActionRef: ((action: 'file:load-gameset' | 'window:toggle-left' | 'window:reset-layout') => void) | null = null;
let getMenuTargetVersionRef: (() => SpaceboxVersionId) | null = null;
let suppressAutoRecent = false;

const loadDevGameSet = async (): Promise<void> => {
  const files = (await (await fetch('/__dev/list')).json()) as string[];
  await shipBuilder.setGameSet({
    list: () => files,
    read: async (p) => new Uint8Array(await (await fetch(`/__dev/file?p=${encodeURIComponent(p)}`)).arrayBuffer()),
  });
};

const loadDevGameSetSafe = async (preferredVersion?: SpaceboxVersionId): Promise<void> => {
  const requestedVer =
    preferredVersion ??
    (studioStore.hasActiveSession ? studioStore.targetVersion : getMenuTargetVersionRef?.() ?? studioStore.targetVersion);
  let dev = false;
  if (import.meta.env.DEV) {
    try {
      dev = !!((await (await fetch('/__dev/info')).json()) as { gameset?: boolean }).gameset;
    } catch {
      dev = false;
    }
  }
  if (dev) {
    try {
      let devMatchesVersion = !preferredVersion;
      if (!devMatchesVersion) {
        const cfgRes = await fetch('/__dev/file?p=config.json');
        if (cfgRes.ok) {
          const cfgJson = (await cfgRes.json()) as { Version?: string };
          if (typeof cfgJson?.Version === 'string' && cfgJson.Version.trim() === requestedVer) {
            devMatchesVersion = true;
          }
        }
      }
      if (devMatchesVersion) {
        await loadDevGameSet();
        return;
      }
    } catch {
      /* fall through to remote mirror */
    }
  }
  try {
    const res = await fetchRemoteDefaultGameSet({ version: requestedVer, onStatus: status });
    suppressAutoRecent = true;
    try {
      await shipBuilder.setGameSet(res.src);
    } finally {
      suppressAutoRecent = false;
    }
    if (isSupportedVersionId(res.version)) {
      studioStore.workspace.remoteDefaultVersion = res.version;
    }
    rememberRecent(`Spacebox Default (${res.version})`, 'load-dev-gameset', {
      path: 'Mods/GameSets/Default',
      version: isSupportedVersionId(res.version) ? res.version : undefined,
    });
    void shell.switchWorkspace('mod', { modSection: 'overview' });
    status(
      `Spacebox ${res.version} Default GameSet loaded (${studioStore.workspace.projects.length} blocks, ${studioStore.entities.items.size} items${res.fromCache ? ', cached' : ''})`,
    );
    return;
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  if (dev) {
    try {
      await loadDevGameSet();
      return;
    } catch {
      /* fall through to file picker */
    }
  }
  triggerMenuActionRef?.('file:load-gameset');
};

studioStore.onSwitchRemoteDefaultVersion = (ver) => {
  studioStore.dirty = false;
  studioStore.openNextInNewTab = false;
  void loadDevGameSetSafe(ver);
};

let welcomeModalRef: WelcomeModal | null = null;
const {
  triggerMenuAction,
  runRecentEntry,
  getTargetVersion,
  setTargetVersion,
  syncPluginChrome,
} = mountAppMenusAndPalette({
  store: studioStore,
  viewer,
  ships: shipBuilder,
  shell,
  openPreferences: (tab) => {
    if (!prefsDialog) return false;
    prefsDialog.open(tab);
    return true;
  },
  openWelcomeFallback: () => {
    void welcomeModalRef?.open();
  },
  loadDevGameSetSafe,
  onStatus: status,
  onFail: fail,
});
triggerMenuActionRef = triggerMenuAction;
getMenuTargetVersionRef = getTargetVersion;

const welcome = new WelcomeModal(
  (a: WelcomeAction) => {
    switch (a) {
      case 'open-gameset':
        triggerMenuAction('file:load-gameset');
        break;
      case 'open-extension':
        triggerMenuAction('file:open-folder');
        break;
      case 'new-extension':
        triggerMenuAction('file:new-mod');
        break;
      case 'load-mechworks':
        triggerMenuAction('file:demo-mechworks');
        break;
      case 'open-studio':
        void shell.switchWorkspace('studio');
        break;
      case 'open-ships':
        void shell.switchWorkspace('ships');
        break;
      case 'load-dev-gameset':
        void loadDevGameSetSafe(getTargetVersion());
        break;
      case 'demo-ship':
        void shell.switchWorkspace('ships').then(() => shipBuilder.loadDemo());
        break;
    }
  },
  async () => {
    if (!import.meta.env.DEV) return false;
    const info = (await (await fetch('/__dev/info')).json()) as { gameset?: boolean };
    return !!info.gameset;
  },
  {
    getVersion: getTargetVersion,
    setVersion: setTargetVersion,
    onRecent: runRecentEntry,
  },
);
welcomeModalRef = welcome;

document.querySelector('header .brand')?.addEventListener('click', () => shell.openStartScreen() || void welcome.open());
(document.querySelector('header .brand') as HTMLElement | null)?.setAttribute('style', 'cursor:pointer');
studioStore.subscribe((kind) => {
  if (kind !== 'workspace' || suppressAutoRecent) return;
  const w = studioStore.workspace;
  if (w.config && w.projects.length > 0) {
    const isGameSet = w.extendsMod?.toLowerCase() === 'empty';
    rememberRecent(
      w.modName || w.modId,
      isGameSet ? 'open-gameset' : 'open-extension',
      isGameSet ? { path: `Mods/GameSets/${w.modName || w.modId}` } : undefined,
    );
  }
});

// Launch startup screen after Backstage is initialized so "Start Hub" and "Compact Splash" both work deterministically.
if (!new URLSearchParams(location.search).has('dev')) {
  void (async () => {
    let dev = false;
    if (import.meta.env.DEV) {
      try {
        dev = !!((await (await fetch('/__dev/info')).json()) as { gameset?: boolean }).gameset;
      } catch {
        dev = false;
      }
    }
    if (dev) {
      try {
        await loadDevGameSet();
        return;
      } catch {
        /* fall through to startup screen */
      }
    }
    const mode = loadStartupScreenMode();
    if (mode === 'hub') {
      if (!shell.openStartScreen('start')) {
        studioStore.hasActiveSession = true;
        shell.renderDocTabs();
        void welcome.open();
      }
    } else if (mode === 'splash') {
      studioStore.hasActiveSession = true;
      shell.renderDocTabs();
      void welcome.open();
    } else {
      studioStore.hasActiveSession = true;
      shell.renderDocTabs();
    }
  })();
} else {
  studioStore.hasActiveSession = true;
}

// Title bar & Release Channel visual theme (deep purple Nightly styling for dev builds).
const releaseChannel = detectReleaseChannel();
document.documentElement.classList.toggle('channel-dev', releaseChannel === 'dev');
document.title =
  releaseChannel === 'dev'
    ? `${APP_BRAND.name} (dev-nightly-build) - Mod IDE, 3D Block Designer & Ship Builder`
    : `${APP_BRAND.name} - Mod IDE, 3D Block Designer & Ship Builder`;
const ver = document.getElementById('hdr-version');
const buildText = buildDescription();
if (ver) {
  ver.textContent = versionLabel(releaseChannel);
  if (buildText) ver.title = buildText;
}
const footVer = document.getElementById('status-app-version');
if (footVer) {
  const date = formatBuildDate(BUILD_INFO.date);
  footVer.textContent = `${versionLabel(releaseChannel, BUILD_INFO, 'Epoch 0 Alpha')}${date ? ` · ${date}` : ''}`;
  if (buildText) footVer.title = buildText;
}
document.getElementById('hdr-toggle-browser')?.addEventListener('click', () => triggerMenuAction('window:toggle-left'));
document.getElementById('hdr-prefs-btn')?.addEventListener('click', () => prefsDialog?.open('general'));

// Preferences dialog (Ctrl+, / Window > Preferences / ribbon gear).
const prefsRoot = document.getElementById('prefs-root');
if (prefsRoot) {
  prefsDialog = new PreferencesDialog(prefsRoot, {
    get: () => ({
      ribbon: shell.getRibbon()?.preferences ?? loadRibbonPrefs(),
      nav: { ...shell.getNavPrefs(), slots: shell.getNavPrefs().slots.slice() },
      graphics: loadGraphicsPrefs(),
      uiScale: getUiScale(),
      autosave: isAutosaveEnabled(),
      showStart: shouldShowWelcomeOnStartup(),
      startupScreen: loadStartupScreenMode(),
      sync: shipBuilder.state.syncModToShips,
      studioKeymap: loadStudioKeymap(),
      wikiAddon: loadWikiAddonPrefs(),
      wm: loadWindowManagerPrefs(),
      appearance: loadAppearancePrefs(),
      keybinds: loadKeybindingOverrides(),
      workspaceDefaults: loadWorkspaceDefaultsPrefs(),
    }),
    apply: (v) => {
      saveRibbonPrefs(v.ribbon);
      shell.getRibbon()?.applyPrefs(v.ribbon);
      saveNavPrefs(v.nav);
      shell.setNavPrefs(v.nav);
      if (Math.abs(v.uiScale - getUiScale()) > 1e-3) {
        applyUiScale(v.uiScale);
        window.dispatchEvent(new Event('resize'));
      }
      setAutosaveEnabled(v.autosave);
      saveStartupScreenMode(v.startupScreen ?? (v.showStart ? 'hub' : 'off'));
      saveStudioKeymap(v.studioKeymap ?? 'default');
      saveWikiAddonPrefs(v.wikiAddon ?? DEFAULT_WIKI_ADDON_PREFS);
      const savedWm = saveWindowManagerPrefs(v.wm ?? DEFAULT_WM_PREFS);
      shell.applyWindowManagerPrefs(savedWm);
      const savedApp = saveAppearancePrefs(v.appearance ?? DEFAULT_APPEARANCE_PREFS);
      applyAppearanceToDocument(savedApp);
      saveKeybindingOverrides(v.keybinds ?? {});
      saveWorkspaceDefaultsPrefs(v.workspaceDefaults ?? DEFAULT_WORKSPACE_DEFAULTS);
      syncPluginChrome();
      if (v.sync !== shipBuilder.state.syncModToShips) {
        const chk = $('chk-sync-mod') as HTMLInputElement;
        chk.checked = v.sync;
        chk.dispatchEvent(new Event('change'));
      }
      const oldGfx = loadGraphicsPrefs();
      saveGraphicsPrefs(v.graphics);
      status(
        oldGfx.antialias !== v.graphics.antialias
          ? 'Preferences applied. Anti-aliasing reaches 3D views opened from now on; reload to update the open ones.'
          : 'Preferences applied',
      );
    },
    shortcuts: () => [
      ['Ctrl+N', 'New (Start screen)'],
      ['Ctrl+O', 'Open a Mod or GameSet folder'],
      ['Ctrl+S', 'Save folder'],
      ['Ctrl+Shift+S', 'Save As (.zip)'],
      ['Ctrl+,', 'Preferences'],
      ['Esc', 'Close the Start screen / dialogs'],
      ['/ or Ctrl+K', 'Search commands'],
      ...studioShortcutsForPreset(loadStudioKeymap()),
      ['Double-click a ribbon tab', "Show only the ribbon's tabs"],
      ['Right-click the ribbon', 'Show / hide clusters'],
    ],
    onResetLayout: () => triggerMenuAction('window:reset-layout'),
    registry: globalPluginRegistry,
    onSaveCurrentLayoutPreset: (name) => {
      const saved = shell.saveCurrentLayoutPreset(name);
      if (saved) syncPluginChrome();
      return saved;
    },
    onApplyLayoutPreset: (presetId) => {
      shell.applyLayoutPreset(presetId);
    },
  });
}

shell.updateWorkspaceHeader();
{
  const params = new URLSearchParams(location.search);
  const rawHash = location.hash.replace(/^#/, '').toLowerCase();
  const initialTab: WorkspaceTabId =
    rawHash === 'studio' ? 'studio' : rawHash === 'ships' || params.has('dev') || params.has('demo') ? 'ships' : 'mod';
  void shell.switchWorkspace(initialTab, { updateHash: false });
  // Follow the URL hash after start-up too: Back / Forward and edited or pasted #mod, #studio, #ships links.
  const followHash = (): void => {
    const h = location.hash.replace(/^#/, '').toLowerCase();
    const ws: WorkspaceTabId = h === 'mod' || h === 'studio' || h === 'ships' ? h : initialTab;
    if (ws !== shell.getActiveWs()) void shell.switchWorkspace(ws, { updateHash: false });
  };
  window.addEventListener('hashchange', followHash);
  window.addEventListener('popstate', followHash);
}

boot?.set(100, 'Ready');
await nextFrame();
boot?.done();
