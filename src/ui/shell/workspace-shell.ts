// Unified multi-workspace shell orchestration: workspace switching (Mod IDE, 3D Studio, Ship Builder),
// lazy editor chunk loading & stale-deploy recovery, multi-session document tabs, Studio dock/history chrome, and status bar.

import type { TextureLayer } from '../../core/model-studio';
import { APP_BRAND } from '../../core/brand';
import { getVersionProfile } from '../../schema/versions';
import { escapeHtml } from '../../core/syntax-highlight';
import type { Viewer } from '../../viewer/viewer';
import type { StudioStore, WorkspaceTabId } from '../studio-store';
import type { ModHubSection, ModPackHubPanel } from '../mod-hub-panel';
import type { ModelStudioPanel } from '../studio-panel';
import { mountPanel } from '../workspace/panel';
import { showInfoModal } from '../components/menu-bar';
import type { Ribbon } from '../components/ribbon';
import { NavBar, type NavBarPrefs } from '../components/nav-bar';
import { DockManager, type DockZone } from '../components/dock-manager';
import { ribbonIconSvg } from '../components/icons';
import type { Backstage } from '../components/backstage';
import { handleDynamicImportFailure, installChunkRecovery, scheduleChunkWarmup } from '../components/chunk-recovery';
import {
  loadKeybindingOverrides,
  loadWindowManagerPrefs,
  type WindowManagerPrefs,
} from '../../core/preferences';
import { listLayoutPresets, type WorkspaceLayoutPreset } from '../../core/window-layout';
import { ToolkitPluginHost, globalPluginHost } from '../plugins';
import { attachTilingKeybinds } from '../windowing';
import { $ } from '../ships/ship-builder-core';
import type { ShipBuilderController } from '../ships/ship-builder-panel';

const WS_TAB_ICON: Record<WorkspaceTabId, string> = {
  mod: 'modIde',
  studio: 'studio',
  ships: 'ship',
};

export interface SwitchWorkspaceOptions {
  blockIndex?: number;
  layer?: TextureLayer;
  paintMode?: boolean;
  modSection?: ModHubSection;
  updateHash?: boolean;
}

export interface WorkspaceShell {
  getActiveWs: () => WorkspaceTabId;
  getNavPrefs: () => NavBarPrefs;
  setNavPrefs: (prefs: NavBarPrefs) => void;
  registerNavBar: (nb: NavBar) => void;
  registerDockManager: (dm: DockManager, ws?: WorkspaceTabId, zones?: Partial<Record<DockZone, HTMLElement>>) => void;
  getDockManagers: () => readonly DockManager[];
  getActiveDockManager: () => DockManager | null;
  applyWindowManagerPrefs: (wm: WindowManagerPrefs) => void;
  applyLayoutPreset: (presetIdOrPreset: string | WorkspaceLayoutPreset) => boolean;
  saveCurrentLayoutPreset: (name: string) => WorkspaceLayoutPreset | null;
  setRibbon: (r: Ribbon | null) => void;
  getRibbon: () => Ribbon | null;
  setBackstage: (b: Backstage | null) => void;
  getBackstage: () => Backstage | null;
  openStartScreen: (view?: 'start' | 'new' | 'recover') => boolean;
  renderDocTabs: () => void;
  bindDocTabs: () => void;
  updateWorkspaceHeader: () => void;
  switchWorkspace: (tab: WorkspaceTabId, opts?: SwitchWorkspaceOptions) => Promise<void>;
  refreshChrome: () => void;
  refreshModHub?: () => void;
  notifyStaleDeploy?: (context: string) => void;
  destroy?: () => void;
}

export function createWorkspaceShell(opts: {
  store: StudioStore;
  viewer: Viewer;
  ships: ShipBuilderController;
  initialNavPrefs: NavBarPrefs;
  onStatus: (msg: string) => void;
  onFail: (msg: string) => void;
  pluginHost?: ToolkitPluginHost;
}): WorkspaceShell {
  const { store: studioStore, viewer, ships, onStatus: status, onFail: fail } = opts;
  const pluginHost = opts.pluginHost ?? globalPluginHost;

  let activeWs: WorkspaceTabId = 'mod';
  let modHubPanel: ModPackHubPanel | null = null;
  let modHubLoading: Promise<ModPackHubPanel> | null = null;
  let studioPanel: ModelStudioPanel | null = null;
  let studioLoading: Promise<ModelStudioPanel> | null = null;
  let modShipsStale = true;

  let ribbon: Ribbon | null = null;
  let backstage: Backstage | null = null;
  let navPrefs: NavBarPrefs = opts.initialNavPrefs;
  const navBars: NavBar[] = [];
  const dockManagers: DockManager[] = [];
  const dockByWorkspace = new Map<
    WorkspaceTabId,
    { dm: DockManager; zones: Partial<Record<DockZone, HTMLElement>> }
  >();
  let currentWmPrefs: WindowManagerPrefs = loadWindowManagerPrefs();

  function applyWmPrefsToDock(dm: DockManager, wm: WindowManagerPrefs): void {
    dm.setGapConfig({
      innerGap: wm.innerGap,
      outerGap: wm.outerGap,
      magneticSnap: wm.magneticSnap,
      snapThreshold: wm.snapThreshold,
    });
    dm.setSnapAnimationsEnabled(wm.snapAnimations);
  }

  function applyWindowManagerPrefs(wm: WindowManagerPrefs): void {
    currentWmPrefs = { ...wm };
    if (typeof document !== 'undefined') {
      document.documentElement?.style?.setProperty?.('--dock-inner-gap', `${wm.innerGap}px`);
      document.documentElement?.style?.setProperty?.('--dock-outer-gap', `${wm.outerGap}px`);
      const stageEl = typeof document.getElementById === 'function'
        ? document.getElementById('ws-stage')
        : document.querySelector<HTMLElement>('#ws-stage');
      stageEl?.style?.setProperty?.('--dock-inner-gap', `${wm.innerGap}px`);
      stageEl?.style?.setProperty?.('--dock-outer-gap', `${wm.outerGap}px`);
    }
    for (const dm of dockManagers) {
      applyWmPrefsToDock(dm, currentWmPrefs);
    }
  }

  applyWindowManagerPrefs(currentWmPrefs);

  function ensureModDockEntry(): { dm: DockManager; zones: Partial<Record<DockZone, HTMLElement>> } | null {
    const existing = dockByWorkspace.get('mod');
    if (existing) return existing;
    const wsMod = document.getElementById('ws-mod');
    if (!wsMod) return null;
    let bottom = wsMod.querySelector<HTMLElement>('.mod-plugin-dock-zone');
    if (!bottom) {
      bottom = document.createElement('div');
      bottom.className = 'dock-zone-bottom mod-plugin-dock-zone';
      wsMod.appendChild(bottom);
    }
    const zones: Partial<Record<DockZone, HTMLElement>> = {
      left: bottom,
      right: bottom,
      bottom,
    };
    const dm = new DockManager(wsMod, 'mod', zones);
    applyWmPrefsToDock(dm, currentWmPrefs);
    dockManagers.push(dm);
    const entry = { dm, zones };
    dockByWorkspace.set('mod', entry);
    return entry;
  }

  let docTabsSig = '';

  let chromePending = false;
  function refreshChrome(): void {
    if (chromePending) return;
    chromePending = true;
    requestAnimationFrame(() => {
      chromePending = false;
      ribbon?.refresh();
      for (const n of navBars) n.refresh();
    });
  }

  /** One title-bar tab per open document; the active one keeps the `#doc-tab-active` / `#doc-tab-name` ids. */
  function renderDocTabs(): void {
    const host = document.getElementById('doc-tabs');
    if (!host) return;
    const tabs = studioStore.hasActiveSession ? studioStore.sessions : [];
    const rows = tabs.map((t) => {
      const on = t.id === studioStore.activeSessionId;
      return {
        id: t.id,
        on,
        title: studioStore.sessionTitle(t),
        dirty: studioStore.sessionDirty(t),
        icon: WS_TAB_ICON[on ? activeWs : t.workspaceTab],
      };
    });
    const sig = JSON.stringify(rows);
    if (sig === docTabsSig && host.querySelector('#doc-tab-new')) return;
    docTabsSig = sig;
    host.innerHTML =
      rows
        .map(
          (r) => `
    <div class="doc-tab${r.on ? ' on' : ''}"${r.on ? ' id="doc-tab-active"' : ''} data-session="${r.id}" role="tab" aria-selected="${r.on}" title="${escapeHtml(r.title)}">
      ${ribbonIconSvg(r.icon, 13)}
      <span class="doc-tab-title"${r.on ? ' id="doc-tab-name"' : ''}>${escapeHtml(r.title)}</span>
      <span class="doc-dirty"${r.on ? ' id="doc-tab-dirty"' : ''} title="Unsaved changes"${r.dirty ? '' : ' hidden'}>&#8226;</span>
      <button type="button" class="doc-tab-close" data-close-session="${r.id}" title="Close ${escapeHtml(r.title)}">&times;</button>
    </div>`,
        )
        .join('') + '<button type="button" id="doc-tab-new" class="doc-tab-new" title="New document (opens Start)">+</button>';
  }

  /** Opens the Start/File backstage; false when it is not mounted yet. */
  function openStartScreen(view: 'start' | 'new' | 'recover' = 'start'): boolean {
    if (!backstage) return false;
    void backstage.open(view);
    return true;
  }

  function updateWorkspaceHeader(): void {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    if (!document.getElementById('ctx-mod-btn')) return;
    const ws = studioStore.workspace;
    renderDocTabs();
    ribbon?.setWorkspace(activeWs);
    const modBtn = $('ctx-mod-btn');
    modBtn.classList.toggle('dirty', studioStore.dirty);
    $('ctx-mod-name').textContent = ws.modName || ws.modId;
    $('ctx-mod-cnt').textContent = `${ws.projects.length} blk`;
    const chkSync = $('chk-sync-mod') as HTMLInputElement;
    if (chkSync.checked !== ships.state.syncModToShips) chkSync.checked = ships.state.syncModToShips;
    document.querySelectorAll('#ws-tabs button[data-ws]').forEach((b) => {
      const on = (b as HTMLButtonElement).dataset.ws === activeWs;
      b.classList.toggle('on', on);
      b.setAttribute?.('aria-selected', on ? 'true' : 'false');
    });
  }

  function syncModToShipsNow(refit = false): void {
    ships.syncModToShipBuilder(refit);
    modShipsStale = false;
  }

  // ---------- lazy panel loading & stale deploy recovery ----------
  let staleUpdateShownAt = 0;
  function notifyStaleDeploy(context: string): void {
    const now = Date.now();
    if (now - staleUpdateShownAt < 4000) return;
    staleUpdateShownAt = now;
    if (studioStore.hasActiveSession && studioStore.dirty) {
      void studioStore.autosaveNow();
    }
    status(`Update deployed on server; reload to open ${context}`);
    showInfoModal(
      'App Update Available',
      `<p style="margin:0 0 10px">A newer version of <b>${escapeHtml(APP_BRAND.name)}</b> was deployed while this tab was open, so <code>${escapeHtml(context)}</code> could not load from the previous build.</p>
     <p style="margin:0 0 12px;color:var(--dim)">Your open session is untouched and a browser recovery snapshot (<code>File &gt; Recover</code>) has been saved if you have unsaved edits. Save or export any local changes first if needed, then reload.</p>
     <div style="display:flex;justify-content:flex-end;gap:8px">
       <button type="button" id="app-stale-dismiss">Keep Working</button>
       <button type="button" id="app-stale-reload" class="primary">Reload Now</button>
     </div>`,
    );
    document.getElementById('app-stale-dismiss')?.addEventListener('click', () => document.getElementById('app-info-modal')?.remove());
    document.getElementById('app-stale-reload')?.addEventListener('click', () => location.reload());
  }

  installChunkRecovery({ onStaleChunk: notifyStaleDeploy });
  scheduleChunkWarmup([
    () => import('../mod-hub-panel'),
    () => import('../studio-panel'),
    () => import('../components/wiki-modal'),
  ]);

  async function ensureModHub(sec?: ModHubSection): Promise<ModPackHubPanel> {
    if (modHubPanel) return modHubPanel;
    if (!modHubLoading) {
      modHubLoading = import('../mod-hub-panel')
        .then(({ ModPackHubPanel: Ctor }) => {
          const p = new Ctor($('ws-mod'), studioStore, {
            onOpenInStudio: (blockIndex, layer, paintMode) => {
              void switchWorkspace('studio', { blockIndex, layer, paintMode });
            },
            onOpenInShips: () => {
              void switchWorkspace('ships');
            },
            onStatus: (msg) => status(msg),
            onError: (msg) => fail(msg),
          });
          modHubPanel = p;
          p.mount(sec);
          return p;
        })
        .catch((err) => {
          modHubLoading = null;
          if (handleDynamicImportFailure(err, 'Mod IDE', notifyStaleDeploy)) {
            throw err;
          }
          fail(err instanceof Error ? err.message : String(err));
          throw err;
        });
    }
    return modHubLoading;
  }

  async function ensureStudioPanel(): Promise<ModelStudioPanel> {
    if (studioPanel) return studioPanel;
    if (!studioLoading) {
      studioLoading = import('../studio-panel')
        .then(({ ModelStudioPanel: Ctor }) => {
          const p = new Ctor($('ws-studio'), studioStore, {
            onOpenModPack: (section) => {
              void switchWorkspace('mod', { modSection: section ?? 'overview' });
            },
            onAddToPalette: (project) => {
              ships.state.syncModToShips = true;
              ($('chk-sync-mod') as HTMLInputElement).checked = true;
              modShipsStale = true;
              void switchWorkspace('ships').then(() => {
                const blkId = project.meta.blockId;
                const targetKey = project.meta.isPatch
                  ? (ships.state.gameSet.blocks.find((b) => b.localId === blkId)?.id ?? blkId)
                  : `${studioStore.workspace.modId}:${blkId}`;
                if (ships.state.gameSet.byId.has(targetKey)) {
                  ships.state.placeId = targetKey;
                  ships.renderPicker();
                }
                status(
                  `Synced ${studioStore.workspace.modName} (${studioStore.workspace.projects.length} blocks) to Ship Builder — selected ${targetKey}`,
                );
              });
            },
            onStatus: (msg) => status(msg),
            onError: (msg) => fail(msg),
            onClose: () => {
              void switchWorkspace('mod');
            },
          });
          studioPanel = p;
          return p;
        })
        .catch((err) => {
          studioLoading = null;
          if (handleDynamicImportFailure(err, '3D Design Studio', notifyStaleDeploy)) {
            throw err;
          }
          fail(err instanceof Error ? err.message : String(err));
          throw err;
        });
    }
    return studioLoading;
  }

  // ---------- 3D Studio dockable chrome & clickable undo/redo timeline ----------
  let studioChromeMounted = false;
  function mountStudioChrome(): void {
    if (studioChromeMounted) return;
    const root = document.getElementById('ws-studio');
    const vp = document.getElementById('st-vp-dock')?.parentElement as HTMLElement | null;
    if (!root || !vp) return;
    studioChromeMounted = true;
    navBars.push(new NavBar(vp, 'studio', navPrefs));
    const cols = Array.from(root.querySelectorAll<HTMLElement>('.st-main > .st-col'));
    const bottom = document.createElement('div');
    bottom.className = 'dock-zone-bottom';
    vp.appendChild(bottom);
    const dm = new DockManager(
      root,
      'studio',
      { left: cols[0], right: cols[cols.length - 1], bottom },
      {
        onChange: () => {
          requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
        },
        columns: { c1: cols[0], c2: cols.length > 2 ? cols[1] : null, c4: cols[cols.length - 1] },
      },
    );
    const box = (sel: string) => (root.querySelector(sel)?.closest('.box') as HTMLElement | null);
    const reg = (id: string, title: string, nodes: Array<HTMLElement | null>) => {
      const list = nodes.filter((n): n is HTMLElement => Boolean(n));
      if (list.length === nodes.length) dm.register(id, title, list);
    };
    reg('st-blocks', 'Project Blocks', [box('#st-block-filter'), root.querySelector<HTMLElement>('#st-blocks')]);
    reg('st-textures', 'Textures', [root.querySelector<HTMLElement>('#st-tex-box')]);
    reg('st-uv', 'Texture & UV Editor', [root.querySelector<HTMLElement>('#st-pane-uv')]);
    reg('st-outliner', 'Parts Outliner', [box('#st-outliner')]);
    const olBox = box('#st-outliner');
    if (olBox?.parentElement) {
      const hist = document.createElement('div');
      hist.className = 'box';
      hist.id = 'st-history-box';
      hist.innerHTML =
        '<div class="st-rowhead"><h2>History</h2><small class="muted" id="st-history-count"></small></div><div id="st-history" class="st-history" role="list"></div>';
      olBox.parentElement.insertBefore(hist, olBox.nextSibling);
      reg('st-history', 'History', [hist]);
      dm.setDefaultTab('st-history', 'st-outliner');
      const list = hist.querySelector('#st-history') as HTMLElement;
      const render = () => {
        const t = studioStore.historyTimeline();
        const when = (at?: number) =>
          at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
        const rows: string[] = [];
        rows.push(
          `<div class="hist-row${t.past.length === 0 ? ' cur' : ''}" data-hist="${t.past.length}"><span class="hist-dot"></span><span>Opened ${escapeHtml(studioStore.project.meta.name || studioStore.project.meta.blockId)}</span></div>`,
        );
        t.past.forEach((e, i) =>
          rows.push(
            `<div class="hist-row${i === t.past.length - 1 ? ' cur' : ''}" data-hist="${t.past.length - 1 - i}"><span class="hist-dot"></span><span>${escapeHtml(e.label)} ${i + 1}${e.parts !== undefined ? ` <small>${e.parts} parts before</small>` : ''}</span><small>${when(e.at)}</small></div>`,
          ),
        );
        for (let i = 0; i < t.future; i++) {
          rows.push(`<div class="hist-row redo" data-hist="${-(i + 1)}"><span class="hist-dot"></span><span>Redo step ${i + 1}</span></div>`);
        }
        list.innerHTML = rows.join('');
        const cnt = hist.querySelector('#st-history-count');
        if (cnt) cnt.textContent = `${t.past.length} steps`;
      };
      list.addEventListener('click', (e) => {
        const row = (e.target as HTMLElement).closest<HTMLElement>('[data-hist]');
        if (!row) return;
        const n = Number(row.dataset.hist);
        for (let i = 0; i < Math.abs(n); i++) {
          if (!(n > 0 ? studioStore.undo('studio') : studioStore.redo('studio'))) break;
        }
        render();
        status(n > 0 ? `Undid ${n} step${n === 1 ? '' : 's'}` : n < 0 ? `Redid ${-n} step${n === -1 ? '' : 's'}` : 'Already at this step');
      });
      studioStore.subscribe(() => render());
      studioStore.onWorkChange(() => render());
      render();
    }
    reg('st-transform', 'Transform', [box('#st-el-props')]);
    reg('st-blockdef', 'Spacebox Block', [box('#st-form-fields')]);
    dm.setDefaultTab('st-blockdef', 'st-transform');
    // Windows built as modules: each gets an empty box in its default column and builds itself inside it.
    const zoneEls = { left: cols[0], right: cols[cols.length - 1], bottom };
    for (const def of studioPanel?.modulePanels() ?? []) {
      const zoneEl = zoneEls[def.defaultZone ?? 'right'];
      if (!zoneEl) continue;
      const boxEl = document.createElement('div');
      boxEl.className = 'box module-panel';
      boxEl.dataset.modulePanel = def.id;
      zoneEl.appendChild(boxEl);
      if (!mountPanel(def, boxEl, fail)) continue;
      dm.register(def.id, def.title, [boxEl]);
      if (def.defaultTabWith) dm.setDefaultTab(def.id, def.defaultTabWith);
    }
    root.addEventListener('st:focus-panel', (e) => dm.focus((e as CustomEvent<string>).detail));
    dm.restore();
    applyWmPrefsToDock(dm, currentWmPrefs);
    dockManagers.push(dm);
    dockByWorkspace.set('studio', {
      dm,
      zones: { left: cols[0], right: cols[cols.length - 1], bottom },
    });
    pluginHost.refreshPanels();
  }

  async function switchWorkspace(tab: WorkspaceTabId, swOpts?: SwitchWorkspaceOptions): Promise<void> {
    if (swOpts?.blockIndex !== undefined && swOpts.blockIndex >= 0 && swOpts.blockIndex < studioStore.workspace.projects.length) {
      studioStore.activeBlockIndex = swOpts.blockIndex;
      const p = studioStore.project;
      studioStore.selectedPartId = p.elements[0]?.id ?? null;
      if (swOpts.layer) studioStore.activeLayer = swOpts.layer;
      studioStore.notify('block');
    } else if (swOpts?.layer) {
      studioStore.activeLayer = swOpts.layer;
    }

    activeWs = tab;
    studioStore.activeWorkspaceTab = tab;
    $('ws-mod').classList.toggle('on', tab === 'mod');
    $('ws-studio').classList.toggle('on', tab === 'studio');
    $('ws-ships').classList.toggle('on', tab === 'ships');
    updateWorkspaceHeader();

    if (swOpts?.updateHash !== false && typeof window !== 'undefined' && window.location && window.history) {
      // A new history entry per workspace switch, so Back / Forward move between workspaces (see main.ts).
      const nextHash = `#${tab}`;
      const h = window.history;
      if (window.location.hash !== nextHash) {
        if (typeof h.pushState === 'function') h.pushState(null, '', nextHash);
        else h.replaceState?.(null, '', nextHash);
      }
    }

    if (modHubPanel && tab !== 'mod') modHubPanel.setActive(false);
    if (studioPanel && tab !== 'studio') studioPanel.setActive(false);
    if (tab !== 'ships') viewer.setActive?.(false);

    if (tab === 'mod') {
      try {
        const p = await ensureModHub(swOpts?.modSection);
        if (activeWs === 'mod') p.setActive(true, swOpts?.modSection);
      } catch {
        return;
      }
    } else if (tab === 'studio') {
      try {
        const p = await ensureStudioPanel();
        if (activeWs === 'studio') p.setActive(true);
        if (swOpts?.paintMode) p.enterPaintMode(swOpts.layer);
        mountStudioChrome();
      } catch {
        return;
      }
    } else if (tab === 'ships') {
      viewer.setActive?.(true);
      ships.mountShipsChrome();
      if (modShipsStale) syncModToShipsNow(false);
      else viewer.requestRender();
      requestAnimationFrame(() => viewer.requestRender());
    }
    refreshChrome();
  }

  // ---------- document tab clicks, store activity, and footer target version ----------
  let docTabsBound = false;
  function bindDocTabs(): void {
    if (docTabsBound) return;
    const host = document.getElementById('doc-tabs');
    if (!host) return;
    docTabsBound = true;
    host.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('#doc-tab-new')) {
        studioStore.openNextInNewTab = false;
        void backstage?.open('new');
        return;
      }
      const close = t.closest<HTMLButtonElement>('button[data-close-session]');
      if (close) {
        const id = close.dataset.closeSession!;
        const tab = studioStore.sessions.find((x) => x.id === id);
        if (
          tab &&
          studioStore.sessionDirty(tab) &&
          !window.confirm(`Close "${studioStore.sessionTitle(tab)}"? Its unsaved changes stay only in File > Recover.`)
        ) {
          return;
        }
        studioStore.closeSessionTab(id);
        if (!studioStore.hasActiveSession) {
          renderDocTabs();
          void backstage?.open('start');
        } else {
          void switchWorkspace(
            studioStore.activeWorkspaceTab,
            studioStore.activeWorkspaceTab === 'mod' ? { modSection: studioStore.activeSection as ModHubSection } : undefined,
          );
        }
        return;
      }
      const tabEl = t.closest<HTMLElement>('[data-session]');
      if (tabEl?.dataset.session && tabEl.dataset.session !== studioStore.activeSessionId) {
        studioStore.openNextInNewTab = false;
        studioStore.switchSessionTab(tabEl.dataset.session);
        void switchWorkspace(
          studioStore.activeWorkspaceTab,
          studioStore.activeWorkspaceTab === 'mod' ? { modSection: studioStore.activeSection as ModHubSection } : undefined,
        );
      }
    });
    studioStore.onSessionChange(() => renderDocTabs());
  }

  studioStore.onWorkChange((working, label) => {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const dot = document.getElementById('app-state-dot');
    const text = document.getElementById('app-state-text');
    const pill = document.getElementById('app-state-pill');
    const recentAutosave = studioStore.lastAutosaveAt > 0 && Date.now() - studioStore.lastAutosaveAt < 30000;
    const msg = working ? (label ? `Applying: ${label}...` : 'Applying changes...') : recentAutosave ? 'Autosaved · Ready' : 'Ready';
    if (dot) dot.style.background = working ? '#d9a54c' : '#68b86a';
    if (text) {
      text.textContent = msg;
      text.style.color = working ? '#d9a54c' : '';
    }
    if (pill) pill.classList.toggle('busy', working);
    updateWorkspaceHeader();
  });

  studioStore.onAutosave(() => {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    if (studioStore.isWorking()) return;
    const text = document.getElementById('app-state-text');
    if (text) text.textContent = 'Autosaved · Ready';
  });

  studioStore.subscribe((kind) => {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    updateWorkspaceHeader();
    ships.updateGameSetBadge();
    if (kind !== 'saved' && kind !== 'block') {
      modShipsStale = true;
      if (activeWs === 'ships' && ships.state.syncModToShips) syncModToShipsNow(false);
      else if (activeWs !== 'ships' && studioStore.dirty) status('Unsaved mod edits — Export or Save Folder');
    }
  });

  const syncStatusTargetVersion = (): void => {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const el = document.getElementById('status-target-ver');
    if (el) el.textContent = `Target: ${getVersionProfile(studioStore.targetVersion).label}`;
  };
  studioStore.subscribe((kind) => {
    if (kind === 'workspace' || kind === 'meta') syncStatusTargetVersion();
  });
  studioStore.onSessionChange(() => syncStatusTargetVersion());
  syncStatusTargetVersion();

  $('ws-tabs').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-ws]') as HTMLButtonElement | null;
    if (btn?.dataset.ws) void switchWorkspace(btn.dataset.ws as WorkspaceTabId);
  });
  $('ctx-mod-btn').addEventListener('click', () => void switchWorkspace('mod', { modSection: 'overview' }));
  $('chk-sync-mod').addEventListener('change', (e) => {
    ships.state.syncModToShips = (e.target as HTMLInputElement).checked;
    modShipsStale = true;
    if (activeWs === 'ships') syncModToShipsNow(false);
    status(
      ships.state.syncModToShips
        ? `Included ${studioStore.workspace.modName} blocks in Ship Builder palette`
        : 'Custom Mod Pack blocks hidden from Ship Builder',
    );
  });

  const unbindPluginHost = pluginHost.bind(studioStore, {
    onMountPanel: (panel, runtimeCtx) => {
      const entry =
        panel.workspace === 'mod'
          ? dockByWorkspace.get('mod') ?? ensureModDockEntry()
          : dockByWorkspace.get(panel.workspace);
      if (!entry) return false;
      const preferredZone = panel.defaultZone ?? 'right';
      const targetZone =
        entry.zones[preferredZone] ?? entry.zones.right ?? entry.zones.left ?? entry.zones.bottom;
      if (!targetZone) return false;

      const dockId = `plugin:${panel.id}`;
      let mountEl: HTMLElement | null = null;
      if (entry.dm.has(dockId)) {
        const wrap = entry.dm.panel(dockId);
        if (!wrap) return false;
        wrap.hidden = false;
        wrap.classList.remove('dock-closed');
        mountEl =
          wrap.querySelector<HTMLElement>('.plugin-panel-mount') ??
          wrap.querySelector<HTMLElement>('.dock-body');
      } else {
        const boxEl = document.createElement('div');
        boxEl.className = 'box plugin-dock-panel';
        boxEl.dataset.pluginPanel = panel.id;
        mountEl = document.createElement('div');
        mountEl.className = 'plugin-panel-mount';
        boxEl.appendChild(mountEl);
        targetZone.appendChild(boxEl);
        entry.dm.register(dockId, panel.title, [boxEl]);
      }
      if (!mountEl) return false;
      mountEl.innerHTML = '';
      const cleanup = panel.mount(mountEl, runtimeCtx);
      return () => {
        if (typeof cleanup === 'function') cleanup();
        mountEl!.innerHTML = '';
      };
    },
    onUnmountPanel: (panelId, workspace) => {
      const entry = dockByWorkspace.get(workspace);
      const wrap = entry?.dm.panel(`plugin:${panelId}`);
      if (wrap) {
        wrap.hidden = true;
        wrap.classList.add('dock-closed');
      }
    },
    onRefreshMenus: () => refreshChrome(),
    onStatus: status,
    onError: fail,
  });

  function getActiveDockManager(): DockManager | null {
    const entry = dockByWorkspace.get(activeWs);
    if (entry) return entry.dm;
    return dockManagers[dockManagers.length - 1] ?? null;
  }

  function applyLayoutPreset(presetIdOrPreset: string | WorkspaceLayoutPreset): boolean {
    const dm = getActiveDockManager();
    if (!dm) return false;
    const ok = dm.applyLayoutPreset(presetIdOrPreset);
    if (ok) viewer.requestRender();
    return ok;
  }

  function saveCurrentLayoutPreset(name: string): WorkspaceLayoutPreset | null {
    const dm = getActiveDockManager();
    if (!dm) return null;
    return dm.captureAsPreset(name);
  }

  const unbindTilingKeybinds = attachTilingKeybinds({
    focusDirection: (dir) => {
      const dm = getActiveDockManager();
      return dm ? dm.focusDirection(dir) : false;
    },
    swapDirection: (dir) => {
      const dm = getActiveDockManager();
      return dm ? dm.swapDirection(dir) : false;
    },
    toggleFloatActive: () => {
      const dm = getActiveDockManager();
      if (!dm) return false;
      const targetId = dm.activePanelId;
      if (!targetId) return false;
      dm.toggleFloat(targetId);
      return true;
    },
    toggleMonocleActive: () => {
      const dm = getActiveDockManager();
      return dm ? dm.toggleMonocle() : false;
    },
    toggleSplitDirection: () => {
      const dm = getActiveDockManager();
      return dm ? dm.toggleSplitDirection() : false;
    },
    resizeActiveStep: (delta) => {
      const dm = getActiveDockManager();
      return dm ? dm.resizeActiveStep(delta) : false;
    },
    applyPresetByIndex: (index) => {
      const presets = listLayoutPresets();
      const hit = presets[index];
      if (!hit) return false;
      const ok = applyLayoutPreset(hit);
      if (ok) status(`Applied window layout preset "${hit.name}"`);
      return ok;
    },
  }, {
    getCustomBindings: () => loadKeybindingOverrides(),
  });

  return {
    getActiveWs: () => activeWs,
    getNavPrefs: () => navPrefs,
    setNavPrefs: (prefs) => {
      navPrefs = prefs;
      for (const n of navBars) n.setPrefs(prefs);
    },
    registerNavBar: (nb) => navBars.push(nb),
    registerDockManager: (dm, ws, zones) => {
      if (!dockManagers.includes(dm)) dockManagers.push(dm);
      applyWmPrefsToDock(dm, currentWmPrefs);
      const inferredWs: WorkspaceTabId = ws ?? 'ships';
      if (!dockByWorkspace.has(inferredWs)) {
        const shipsRoot = inferredWs === 'ships' ? document.getElementById('ws-ships') : null;
        const resolvedZones: Partial<Record<DockZone, HTMLElement>> = zones ?? {
          left: shipsRoot?.querySelector<HTMLElement>('aside.left') ?? undefined,
          right: shipsRoot?.querySelector<HTMLElement>('aside.right') ?? undefined,
          bottom: shipsRoot?.querySelector<HTMLElement>('.dock-zone-bottom') ?? undefined,
        };
        dockByWorkspace.set(inferredWs, { dm, zones: resolvedZones });
      }
      pluginHost.refreshPanels();
    },
    getDockManagers: () => dockManagers,
    getActiveDockManager,
    applyWindowManagerPrefs,
    applyLayoutPreset,
    saveCurrentLayoutPreset,
    setRibbon: (r) => {
      ribbon = r;
    },
    getRibbon: () => ribbon,
    setBackstage: (b) => {
      backstage = b;
    },
    getBackstage: () => backstage,
    openStartScreen,
    renderDocTabs,
    bindDocTabs,
    updateWorkspaceHeader,
    switchWorkspace,
    refreshChrome,
    refreshModHub: () => {
      if (modHubPanel && activeWs === 'mod') {
        modHubPanel.mount();
        refreshChrome();
      }
    },
    notifyStaleDeploy,
    destroy: () => {
      unbindTilingKeybinds();
      unbindPluginHost();
      for (const dm of dockManagers) dm.destroy();
    },
  };
}
