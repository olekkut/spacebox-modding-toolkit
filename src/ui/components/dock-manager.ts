// Hybrid tiling + floating tool window manager. Each registered panel gets one 26px titlebar
// (grip, title or tabs, Float / Dock, Collapse, and "..."), supports zone docking (left/right/bottom),
// BSP horizontal/vertical splits, tabbing, monocle view, half/quarter grid snapping, magnetic edge/center
// floating alignment (with Shift bypass), directional keyboard focus/swap, and layout presets.

import { escapeHtml } from '../../core/syntax-highlight';
import { loadWindowManagerPrefs } from '../../core/preferences';
import {
  DEFAULT_WINDOW_GAPS,
  clampGapConfig,
  computeGridSnapRect,
  deserializeHybridLayout,
  findNeighborPanel,
  listLayoutPresets,
  migrateDockV2Layout,
  saveCustomLayoutPreset,
  serializeHybridLayout,
  solveDropSnap,
  solveMagneticSnap,
  type CardinalDir,
  type HybridWorkspaceLayout,
  type LayoutRect,
  type SnapSolution,
  type SnapZoneKind,
  type WindowGapConfig,
  type WorkspaceLayoutPreset,
} from '../../core/window-layout';
import {
  applyActivePanelHighlight,
  computeMaximizedRect,
  createBspSplitterElement,
  createSnapOverlay,
  type SnapOverlayController,
} from '../windowing';

export type DockZone = 'left' | 'right' | 'bottom';

export interface DockRect { x: number; y: number; w: number; h: number }

export interface PanelState {
  mode: 'docked' | 'floating';
  zone?: DockZone;
  /** Insertion order inside the zone (later moves come later). */
  order: number;
  /** Id of the panel whose tab set this panel joined. */
  tabWith?: string;
  /** Floating window rect in viewport pixels. */
  rect?: DockRect;
  /** Docked size in px along the zone's stacking axis. */
  size?: number;
  /** Closed with "Close panel" (hidden until Reset Window Layout). */
  closed?: boolean;
}

/** Panels that left their default place, by id. Panels not listed are where the workspace built them. */
export type DockLayout = Record<string, PanelState>;

export type SnapTarget = { zone: DockZone } | { tab: string } | null;

/** Titlebar height in px. */
export const DOCK_TITLE_H = 26;
/** Smallest floating window. */
export const FLOAT_MIN_W = 200;
export const FLOAT_MIN_H = 120;
/** Distance from the workspace's left / right edge that docks a dragged window. */
export const SNAP_EDGE = 24;

const nextOrder = (l: DockLayout) => Object.values(l).reduce((m, s) => Math.max(m, s.order), 0) + 1;

/** Undocks a panel into a floating window. Panels tabbed with it stay where they are. */
export function floatPanel(layout: DockLayout, id: string, rect: DockRect): DockLayout {
  const out: DockLayout = { ...layout, [id]: { mode: 'floating', order: nextOrder(layout), rect: { ...rect } } };
  for (const [k, s] of Object.entries(out)) if (s.tabWith === id) out[k] = { ...s, tabWith: undefined };
  return out;
}

/** Docks a panel at the end of a zone. */
export function dockPanel(layout: DockLayout, id: string, zone: DockZone): DockLayout {
  const out: DockLayout = { ...layout, [id]: { mode: 'docked', zone, order: nextOrder(layout) } };
  for (const [k, s] of Object.entries(out)) if (s.tabWith === id) out[k] = { ...s, tabWith: undefined };
  return out;
}

/** Hides a panel until Reset Window Layout. */
export function closePanel(layout: DockLayout, id: string): DockLayout {
  const cur = layout[id];
  return { ...layout, [id]: { ...(cur ?? { mode: 'docked', order: nextOrder(layout) }), closed: true } };
}

/** Puts a panel into the tab set of another panel (the target keeps its place). */
export function tabPanel(layout: DockLayout, id: string, targetId: string): DockLayout {
  if (id === targetId) return layout;
  const root = layout[targetId]?.tabWith ?? targetId;
  return { ...layout, [id]: { mode: 'docked', order: nextOrder(layout), tabWith: root } };
}

/** Which zone or tab set a dragged panel would snap to at a pointer position (same coordinates as `stage`). */
export function snapTargetAt(stage: DockRect, x: number, y: number, headers: Array<{ id: string; rect: DockRect }>, edge = 56, skip?: string): SnapTarget {
  for (const h of headers) {
    if (h.id === skip) continue;
    const r = h.rect;
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return { tab: h.id };
  }
  if (x < stage.x || x > stage.x + stage.w || y < stage.y || y > stage.y + stage.h) return null;
  if (x - stage.x <= edge) return { zone: 'left' };
  if (stage.x + stage.w - x <= edge) return { zone: 'right' };
  if (stage.y + stage.h - y <= edge) return { zone: 'bottom' };
  return null;
}

/** Clamps a floating window to the viewport: at least the minimum size, and the whole titlebar always on screen. */
export function clampFloatRect(r: DockRect, viewW: number, viewH: number): DockRect {
  const w = Math.round(Math.max(FLOAT_MIN_W, Math.min(r.w, viewW)));
  const h = Math.round(Math.max(FLOAT_MIN_H, Math.min(r.h, viewH)));
  const x = Math.round(Math.max(0, Math.min(r.x, viewW - w)));
  const y = Math.round(Math.max(0, Math.min(r.y, viewH - h)));
  return { x, y, w, h };
}

export type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * New rect for dragging resize handle `dir` by (dx, dy) from `start`. The opposite edge stays put, the window never
 * gets smaller than the minimum and never leaves the viewport.
 */
export function resizeFloatRect(start: DockRect, dir: ResizeDir, dx: number, dy: number, viewW: number, viewH: number): DockRect {
  let x0 = start.x, y0 = start.y, x1 = start.x + start.w, y1 = start.y + start.h;
  if (dir.includes('w')) x0 = Math.max(0, Math.min(x0 + dx, x1 - FLOAT_MIN_W));
  if (dir.includes('e')) x1 = Math.min(viewW, Math.max(x1 + dx, x0 + FLOAT_MIN_W));
  if (dir.includes('n')) y0 = Math.max(0, Math.min(y0 + dy, y1 - FLOAT_MIN_H));
  if (dir.includes('s')) y1 = Math.min(viewH, Math.max(y1 + dy, y0 + FLOAT_MIN_H));
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

const STORE_PREFIX = 'sbx.dock.v2.';
const HYBRID_STORE_PREFIX = 'sbx.dock.v3.';

export function loadDockLayout(key: string): DockLayout {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORE_PREFIX + key);
    return raw ? (JSON.parse(raw) as DockLayout) : {};
  } catch { return {}; }
}

export function saveDockLayout(key: string, layout: DockLayout): void {
  try {
    if (Object.keys(layout).length) localStorage.setItem(STORE_PREFIX + key, JSON.stringify(layout));
    else localStorage.removeItem(STORE_PREFIX + key);
  } catch { /* storage unavailable */ }
}

function loadHybridState(key: string): HybridWorkspaceLayout | null {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(HYBRID_STORE_PREFIX + key);
    return raw ? deserializeHybridLayout(raw) : null;
  } catch {
    return null;
  }
}

function saveHybridState(key: string, hybrid: HybridWorkspaceLayout | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (hybrid) localStorage.setItem(HYBRID_STORE_PREFIX + key, serializeHybridLayout(hybrid));
    else localStorage.removeItem(HYBRID_STORE_PREFIX + key);
  } catch {
    /* storage unavailable */
  }
}

interface PanelRec {
  id: string;
  title: string;
  el: HTMLElement;
  bar: HTMLElement;
  home: HTMLElement;
  homeZone?: DockZone;
}

interface MonocleSavedPlace {
  id: string;
  parent: HTMLElement | null;
  next: HTMLElement | null;
  left: string;
  top: string;
  width: string;
  height: string;
  zIndex: string;
}

type Doc = Pick<Document, 'createElement'>;

/** Ancestor walk (test DOMs have no `contains`). */
const isInside = (node: HTMLElement | null, root: HTMLElement): boolean => {
  for (let n: HTMLElement | null = node; n; n = n.parentElement) if (n === root) return true;
  return false;
};

const RESIZE_DIRS: readonly ResizeDir[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** Direct children with a class (plain child walk, so test DOMs work too). */
const kids = (el: HTMLElement, cls: string): HTMLElement[] => (Array.from(el.children) as HTMLElement[]).filter((c) => c.classList?.contains(cls));

const move = (node: HTMLElement, parent: HTMLElement, before: HTMLElement | null = null) => {
  node.remove();
  if (before && before.parentElement === parent) parent.insertBefore(node, before);
  else parent.appendChild(node);
};

const SVG = (body: string) => `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const DOCK_ICONS = {
  grip: '<svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true" fill="currentColor"><circle cx="2" cy="3" r="1"/><circle cx="6" cy="3" r="1"/><circle cx="2" cy="7" r="1"/><circle cx="6" cy="7" r="1"/><circle cx="2" cy="11" r="1"/><circle cx="6" cy="11" r="1"/></svg>',
  float: SVG('<rect x="5" y="2.5" width="8.5" height="7"/><path d="M2.5 6v7.5h8.5"/>'),
  dock: SVG('<rect x="2.5" y="2.5" width="11" height="11"/><path d="M6.5 2.5v11" /><path d="M2.5 5h4" />'),
  collapse: SVG('<path d="M3.5 8h9"/>'),
  expand: SVG('<path d="m4 10 4-4 4 4"/>'),
  more: SVG('<circle cx="3.5" cy="8" r=".6" fill="currentColor"/><circle cx="8" cy="8" r=".6" fill="currentColor"/><circle cx="12.5" cy="8" r=".6" fill="currentColor"/>'),
};

export interface DockManagerOptions {
  doc?: Doc;
  onChange?: (layout: DockLayout) => void;
  gaps?: Partial<WindowGapConfig>;
  showSnapGuides?: boolean;
  /**
   * Containers that collapse when no panel is left in them, by key: they get `dock-zone-empty` and their parent gets
   * `dock-empty-<key>` (the workspace CSS turns that grid column to 0 px).
   */
  columns?: Record<string, HTMLElement | null | undefined>;
}

const viewSize = (): { w: number; h: number } => ({
  w: (typeof window !== 'undefined' && window.innerWidth) || 1280,
  h: (typeof window !== 'undefined' && window.innerHeight) || 800,
});

export class DockManager {
  private panels = new Map<string, PanelRec>();
  private titles = new Map<string, string>();
  /** Tab sets the workspace builds by default (not stored; re-applied by Reset Window Layout). */
  private defaultTabs: Array<[string, string]> = [];
  private layout: DockLayout;
  private gaps: WindowGapConfig;
  private explicitShowSnapGuides: boolean | undefined;
  private _activeId: string | null = null;
  private monocleId: string | null = null;
  private monocleSaved: MonocleSavedPlace | null = null;
  private maximizedFloat: Record<string, DockRect> = {};
  private snapped: Record<string, { kind: SnapZoneKind; rect: DockRect }> = {};
  private rowRatios = new Map<HTMLElement, number>();
  private z = 500;
  private menu: HTMLElement | null = null;
  private menuOff: ((ev: Event) => void) | null = null;
  private menuKey: ((ev: KeyboardEvent) => void) | null = null;
  private preview: HTMLElement;
  private snapOverlay: SnapOverlayController;
  private doc: Doc;

  constructor(
    /** The workspace pane: floating windows, the snap preview and menus live in it. */
    private stage: HTMLElement,
    private key: string,
    private zones: Partial<Record<DockZone, HTMLElement>>,
    private opts: DockManagerOptions = {},
  ) {
    this.doc = opts.doc ?? document;
    this.layout = loadDockLayout(key);
    const storedHybrid = loadHybridState(key);
    const migrated =
      storedHybrid ??
      (Object.keys(this.layout).length > 0 ? migrateDockV2Layout(this.layout) : null);
    this.gaps = clampGapConfig({
      ...DEFAULT_WINDOW_GAPS,
      ...(migrated?.gaps ?? {}),
      ...(opts.gaps ?? {}),
    });
    this.explicitShowSnapGuides = opts.showSnapGuides;
    if (migrated?.activeId) this._activeId = migrated.activeId;
    if (migrated?.snapped) {
      for (const [id, entry] of Object.entries(migrated.snapped)) {
        this.snapped[id] = { kind: entry.kind, rect: { ...entry.rect } };
      }
    }
    this.preview = this.doc.createElement('div');
    this.preview.className = 'dock-snap-preview';
    this.preview.hidden = true;
    this.stage.appendChild(this.preview);
    this.snapOverlay = createSnapOverlay(this.stage, this.doc, this.preview);
    this.applyGapCssVars();
    if (migrated?.monocleId) {
      this.monocleId = migrated.monocleId;
    }
  }

  get state(): DockLayout { return JSON.parse(JSON.stringify(this.layout)) as DockLayout; }
  get activePanelId(): string | null { return this._activeId; }
  has(id: string): boolean { return this.panels.has(id); }
  panel(id: string): HTMLElement | null { return this.panels.get(id)?.el ?? null; }
  isFloating(id: string): boolean { return this.layout[id]?.mode === 'floating' && !this.layout[id]?.closed; }
  isMonocle(id?: string): boolean { return id !== undefined ? this.monocleId === id : this.monocleId !== null; }
  getGapConfig(): WindowGapConfig { return { ...this.gaps }; }

  setActivePanel(id: string | null): void {
    this._activeId = id && this.panels.has(id) ? id : null;
    applyActivePanelHighlight(this.panels.values(), this._activeId);
  }

  setSnapAnimationsEnabled(enabled: boolean): void {
    this.snapOverlay.setAnimationsEnabled(enabled);
  }

  setShowSnapGuides(enabled: boolean | undefined): void {
    this.explicitShowSnapGuides = enabled;
    if (!this.isSnapGuidesEnabled()) {
      this.snapOverlay.showGuides([]);
    }
  }

  private isSnapGuidesEnabled(): boolean {
    if (typeof this.explicitShowSnapGuides === 'boolean') {
      return this.explicitShowSnapGuides;
    }
    return loadWindowManagerPrefs().showSnapGuides;
  }

  setGapConfig(gaps: Partial<WindowGapConfig>): void {
    this.gaps = clampGapConfig({ ...this.gaps, ...gaps });
    this.applyGapCssVars();
    if (this.monocleId && this.panels.has(this.monocleId)) {
      const p = this.panels.get(this.monocleId)!;
      if (p.el.classList.contains('dock-monocle')) {
        this.placeFloat(p.el, computeMaximizedRect(this.stageViewportRect(), this.gaps));
      }
    }
    this.commit();
  }

  private applyGapCssVars(): void {
    this.stage.style?.setProperty?.('--dock-inner-gap', `${this.gaps.innerGap}px`);
    this.stage.style?.setProperty?.('--dock-outer-gap', `${this.gaps.outerGap}px`);
  }

  private inferZoneOfElement(node: HTMLElement | null): DockZone | undefined {
    if (!node) return undefined;
    for (const z of ['left', 'right', 'bottom'] as const) {
      const zEl = this.zones[z];
      if (zEl && isInside(node, zEl)) return z;
    }
    return undefined;
  }

  /**
   * Wraps the given nodes into a window: a titlebar, then a `.dock-body` holding the nodes. The wrapper takes the
   * first node's place; a hidden marker remembers that place for Reset Window Layout. The nodes' own title (the first
   * h2) is hidden, since the titlebar shows it.
   */
  register(id: string, title: string, nodes: HTMLElement[]): HTMLElement | null {
    const first = nodes[0];
    const parent = first?.parentElement as HTMLElement | null;
    if (!first || !parent || this.panels.has(id)) return null;
    this.titles.set(id, title);
    const home = this.doc.createElement('span');
    home.className = 'dock-home';
    home.hidden = true;
    home.dataset.dockHome = id;
    const wrap = this.doc.createElement('div');
    wrap.className = 'dock-panel';
    wrap.dataset.dockId = id;
    parent.insertBefore(home, first);
    parent.insertBefore(wrap, home);
    const bar = this.makeBar(id, null);
    wrap.appendChild(bar);
    const body = this.doc.createElement('div');
    body.className = 'dock-body';
    wrap.appendChild(body);
    for (const n of nodes) move(n, body);
    const h2 = first.querySelector('h2') as HTMLElement | null ?? (first.tagName === 'H2' ? first : null);
    h2?.classList.add('dock-title-src');
    wrap.addEventListener('pointerdown', () => {
      this.setActivePanel(id);
      if (wrap.classList.contains('dock-floating')) this.raise(wrap);
    });
    const homeZone = this.inferZoneOfElement(home);
    this.panels.set(id, { id, title, el: wrap, bar, home, homeZone });
    if (!this._activeId) this.setActivePanel(id);
    else applyActivePanelHighlight(this.panels.values(), this._activeId);
    this.updateColumns();
    return wrap;
  }

  private makeBar(id: string, tabs: string[] | null): HTMLElement {
    const bar = this.doc.createElement('div');
    bar.className = tabs ? 'dock-titlebar dock-tabstrip' : 'dock-titlebar';
    const btn = (cls: string, title: string, html: string, data: string) => {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.title = title;
      b.innerHTML = html;
      b.dataset[data] = id;
      return b;
    };
    const grip = btn('dock-grip', 'Drag to float the window, or onto a column edge to dock it', DOCK_ICONS.grip, 'dockGrip');
    bar.appendChild(grip);
    if (tabs) {
      for (const t of tabs) {
        const b = this.doc.createElement('button');
        b.type = 'button';
        b.className = `dock-tab${t === id ? ' on' : ''}`;
        b.dataset.dockTab = t;
        b.textContent = this.titles.get(t) ?? t;
        b.addEventListener('click', (e) => {
          e.stopPropagation?.();
          this.setActivePanel(t);
          const set = bar.parentElement as HTMLElement | null;
          if (set) this.activateTab(set, t);
        });
        bar.appendChild(b);
      }
    } else {
      const t = this.doc.createElement('span');
      t.className = 'dock-title';
      t.textContent = this.titles.get(id) ?? '';
      bar.appendChild(t);
    }
    const tools = this.doc.createElement('span');
    tools.className = 'dock-tools';
    const floating = this.layout[id]?.mode === 'floating';
    const fl = btn('dock-float', floating ? 'Dock window' : 'Float window', floating ? DOCK_ICONS.dock : DOCK_ICONS.float, 'dockFloat');
    const chev = btn('dock-chev', 'Collapse or restore', DOCK_ICONS.collapse, 'dockCollapse');
    const more = btn('dock-more', 'Window options', DOCK_ICONS.more, 'dockMenu');
    tools.appendChild(fl);
    tools.appendChild(chev);
    tools.appendChild(more);
    bar.appendChild(tools);
    fl.addEventListener('click', (e) => { e.stopPropagation?.(); this.toggleFloat(id); });
    chev.addEventListener('click', (e) => { e.stopPropagation?.(); this.toggleCollapsed(id); });
    more.addEventListener('click', (e) => { e.stopPropagation?.(); this.openMenu(id, more); });
    bar.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement | null;
      const tabBtn = t?.closest?.('.dock-tab') as HTMLElement | null;
      const dragId = tabBtn?.dataset?.dockTab || id;
      this.setActivePanel(dragId);
      if (t?.closest?.('button') && !t.closest('.dock-grip') && !tabBtn) return;
      this.startDrag(dragId, e as PointerEvent);
    });
    bar.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('button:not(.dock-tab)')) return;
      if (this.isFloating(id)) this.toggleMaximizeFloat(id);
      else this.toggleFloat(id);
    });
    return bar;
  }

  private refreshBar(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    const bar = this.makeBar(id, null);
    p.el.insertBefore(bar, p.bar);
    p.bar.remove();
    p.bar = bar;
    if (p.el.classList.contains('dock-collapsed')) this.markCollapsedBar(bar, true);
  }

  private markCollapsedBar(bar: HTMLElement, collapsed: boolean): void {
    const chev = bar.querySelector('.dock-chev') as HTMLElement | null;
    if (chev) { chev.innerHTML = collapsed ? DOCK_ICONS.expand : DOCK_ICONS.collapse; chev.title = collapsed ? 'Restore' : 'Collapse to the titlebar'; }
  }

  toggleCollapsed(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    const set = this.setOf(p.el);
    const c = !p.el.classList.contains('dock-collapsed');
    const members = set ? this.setPanels(set) : [p.el];
    for (const el of members) {
      el.classList.toggle('dock-collapsed', c);
      const box = (el.querySelector('.box') as HTMLElement | null) ?? el;
      box.classList.toggle('collapsed', c);
      const rec = this.panels.get(el.dataset.dockId ?? '');
      if (rec) this.markCollapsedBar(rec.bar, c);
    }
    if (set) {
      set.classList.toggle('dock-collapsed', c);
      const strip = kids(set, 'dock-tabstrip')[0];
      if (strip) this.markCollapsedBar(strip, c);
    }
    this.afterChange();
  }

  setDefaultTab(id: string, targetId: string): void {
    if (!this.panels.has(id) || !this.panels.has(targetId)) return;
    this.defaultTabs.push([id, targetId]);
    this.applyDefaultTab(id, targetId);
  }

  private applyDefaultTab(id: string, targetId: string): void {
    const a = this.panels.get(id)!.el;
    const t = this.panels.get(targetId)!.el;
    if (this.layout[id] || this.layout[targetId]?.mode === 'floating') return;
    this.joinTabset(a, t);
    const set = t.parentElement as HTMLElement;
    this.activateTab(set, targetId);
  }

  close(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    if (this.monocleId === id) this.exitMonocleInternal();
    this.leaveTabset(p.el);
    this.layout = closePanel(this.layout, id);
    p.el.classList.add('dock-closed');
    if (this._activeId === id) {
      this.setActivePanel(this.firstVisiblePanelId(id));
    }
    this.commit();
  }

  focus(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    this.setActivePanel(id);
    if (p.el.classList.contains('dock-collapsed')) this.toggleCollapsed(id);
    const set = this.setOf(p.el);
    if (set) this.activateTab(set, id);
    if (p.el.classList.contains('dock-floating')) this.raise(p.el);
    p.el.scrollIntoView?.({ block: 'nearest' });
    p.el.classList.add('dock-flash');
    setTimeout(() => p.el.classList.remove('dock-flash'), 700);
  }

  resetHeight(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    p.el.style.flex = '';
    p.el.style.height = '';
    if (this.layout[id]?.size) { const { size: _s, ...rest } = this.layout[id]!; this.layout[id] = rest; this.commit(); }
  }

  resetPositionAndSize(id: string): void {
    delete this.maximizedFloat[id];
    delete this.snapped[id];
    if (this.isFloating(id)) this.float(id, this.defaultFloatRect(undefined, id));
    else this.resetHeight(id);
  }

  moveTab(id: string, dir: 'left' | 'right'): void {
    const p = this.panels.get(id);
    if (!p) return;
    const set = this.setOf(p.el);
    if (!set) { this.dock(id, dir); return; }
    const panels = this.setPanels(set);
    const i = panels.indexOf(p.el);
    const j = dir === 'left' ? i - 1 : i + 1;
    if (j < 0 || j >= panels.length) return;
    if (dir === 'left') move(p.el, set, panels[j]!);
    else { const k = (Array.from(set.children) as HTMLElement[]).indexOf(panels[j]!); move(p.el, set, (set.children[k + 1] as HTMLElement | undefined) ?? null); }
    this.activateTab(set, id);
  }

  // ---------- Hybrid tiling, directional navigation, monocle & presets ----------

  private isSyntheticStubRect(r?: { left: number; top: number; width: number; height: number } | null): boolean {
    if (!r || r.width <= 0 || r.height <= 0) return true;
    return r.left === 0 && r.top === 0 && r.width === 320 && r.height === 240;
  }

  private stageViewportRect(): LayoutRect {
    const sr = this.stage.getBoundingClientRect?.();
    if (sr && !this.isSyntheticStubRect(sr)) {
      return { x: sr.left, y: sr.top, w: sr.width, h: sr.height };
    }
    const v = viewSize();
    return { x: 0, y: 0, w: v.w, h: v.h };
  }

  private firstVisiblePanelId(excludeId?: string): string | null {
    for (const [id, p] of this.panels.entries()) {
      if (id === excludeId) continue;
      if (p.el.classList.contains('dock-closed') || p.el.hidden) continue;
      if (this.setOf(p.el) && p.el.classList.contains('dock-tab-hidden')) continue;
      return id;
    }
    return null;
  }

  private resolveTargetId(explicitId?: string): string | null {
    if (explicitId && this.panels.has(explicitId)) return explicitId;
    if (this._activeId && this.panels.has(this._activeId)) {
      const p = this.panels.get(this._activeId)!;
      if (!p.el.classList.contains('dock-closed') && !p.el.hidden) return this._activeId;
    }
    return this.firstVisiblePanelId();
  }

  /**
   * Computes viewport rects for all visible panels (both tiled and floating).
   * Falls back to deterministic zone geometry in headless unit tests where `MockElement` returns a stub rect.
   */
  private collectPanelRects(opts?: { tiledOnly?: boolean; skipId?: string }): Map<string, LayoutRect> {
    const out = new Map<string, LayoutRect>();
    const sr = this.stageViewportRect();
    const zoneFallbackPanels: Record<DockZone, string[]> = { left: [], right: [], bottom: [] };

    const walkDomZone = (container: HTMLElement | undefined, zone: DockZone) => {
      if (!container) return;
      for (const child of Array.from(container.children) as HTMLElement[]) {
        if (child.classList?.contains('dock-panel')) {
          const id = child.dataset.dockId ?? '';
          if (id && id !== opts?.skipId && !child.classList.contains('dock-closed') && !child.hidden) {
            zoneFallbackPanels[zone].push(id);
          }
        } else if (child.classList?.contains('dock-tabset')) {
          const vis = this.setPanels(child).find((p) => !p.classList.contains('dock-tab-hidden'));
          const id = vis?.dataset.dockId ?? '';
          if (id && id !== opts?.skipId && !vis?.classList.contains('dock-closed')) {
            zoneFallbackPanels[zone].push(id);
          }
        } else if (child.classList?.contains('dock-row')) {
          const rowKids = kids(child, 'dock-panel').filter(
            (p) => !p.classList.contains('dock-closed') && !p.hidden && p.dataset.dockId !== opts?.skipId,
          );
          const colW = Math.min(320, Math.max(200, Math.round(sr.w * 0.24)));
          const baseX = zone === 'left' ? sr.x : zone === 'right' ? sr.x + sr.w - colW : sr.x;
          const baseY = zone === 'bottom' ? sr.y + sr.h - 180 : sr.y + zoneFallbackPanels[zone].length * 220;
          const eachW = Math.max(80, Math.floor((zone === 'bottom' ? sr.w : colW) / Math.max(1, rowKids.length)));
          rowKids.forEach((rk, rIdx) => {
            const rid = rk.dataset.dockId ?? '';
            const domR = rk.getBoundingClientRect?.();
            if (domR && !this.isSyntheticStubRect(domR)) {
              out.set(rid, { x: domR.left, y: domR.top, w: domR.width, h: domR.height });
            } else {
              out.set(rid, { x: baseX + rIdx * eachW, y: baseY, w: eachW, h: 200 });
            }
          });
        }
      }
    };

    walkDomZone(this.zones.left, 'left');
    walkDomZone(this.zones.right, 'right');
    walkDomZone(this.zones.bottom, 'bottom');

    for (const z of ['left', 'right', 'bottom'] as const) {
      const ids = zoneFallbackPanels[z];
      if (!ids.length) continue;
      const zRect = this.zones[z]?.getBoundingClientRect?.();
      const hasZoneRect = Boolean(zRect && !this.isSyntheticStubRect(zRect));
      const colW = hasZoneRect ? zRect!.width : Math.min(280, Math.max(200, Math.round(sr.w * 0.22)));
      const bottomH = hasZoneRect ? zRect!.height : Math.min(200, Math.max(120, Math.round(sr.h * 0.25)));
      ids.forEach((id, idx) => {
        if (out.has(id)) return;
        const p = this.panels.get(id)!;
        const set = this.setOf(p.el);
        const domR = (set ?? p.el).getBoundingClientRect?.();
        if (domR && !this.isSyntheticStubRect(domR)) {
          out.set(id, { x: domR.left, y: domR.top, w: domR.width, h: domR.height });
          return;
        }
        if (z === 'left') {
          const baseX = hasZoneRect ? zRect!.left : sr.x;
          const baseY = hasZoneRect ? zRect!.top : sr.y;
          const totalH = hasZoneRect ? zRect!.height : sr.h;
          const slotH = Math.floor(totalH / ids.length);
          out.set(id, { x: baseX, y: baseY + idx * slotH, w: colW, h: slotH });
        } else if (z === 'right') {
          const baseX = hasZoneRect ? zRect!.left : sr.x + sr.w - colW;
          const baseY = hasZoneRect ? zRect!.top : sr.y;
          const totalH = hasZoneRect ? zRect!.height : sr.h;
          const slotH = Math.floor(totalH / ids.length);
          out.set(id, { x: baseX, y: baseY + idx * slotH, w: colW, h: slotH });
        } else {
          const baseX = hasZoneRect ? zRect!.left : sr.x;
          const baseY = hasZoneRect ? zRect!.top : sr.y + sr.h - bottomH;
          const totalW = hasZoneRect ? zRect!.width : sr.w;
          const slotW = Math.floor(totalW / ids.length);
          out.set(id, { x: baseX + idx * slotW, y: baseY, w: slotW, h: bottomH });
        }
      });
    }

    if (!opts?.tiledOnly) {
      for (const [id, p] of this.panels.entries()) {
        if (id === opts?.skipId || out.has(id)) continue;
        if (p.el.classList.contains('dock-closed') || p.el.hidden) continue;
        if (this.isFloating(id) && this.layout[id]?.rect) {
          out.set(id, { ...this.layout[id]!.rect! });
        } else if (this.monocleId === id) {
          out.set(id, computeMaximizedRect(sr, this.gaps));
        }
      }
    }

    return out;
  }

  focusDirection(dir: CardinalDir): boolean {
    const cur = this.resolveTargetId();
    if (!cur) return false;
    const rects = this.collectPanelRects();
    const neighbor = findNeighborPanel(rects, cur, dir);
    if (!neighbor) return false;
    this.focus(neighbor);
    return true;
  }

  swapDirection(dir: CardinalDir): boolean {
    const cur = this.resolveTargetId();
    if (!cur) return false;
    const rects = this.collectPanelRects();
    const neighbor = findNeighborPanel(rects, cur, dir);
    if (!neighbor || neighbor === cur) return false;

    const pA = this.panels.get(cur)!;
    const pB = this.panels.get(neighbor)!;
    const floatA = this.isFloating(cur);
    const floatB = this.isFloating(neighbor);

    if (floatA && floatB) {
      const rectA = { ...this.layout[cur]!.rect! };
      const rectB = { ...this.layout[neighbor]!.rect! };
      this.layout[cur] = { ...this.layout[cur]!, rect: rectB };
      this.layout[neighbor] = { ...this.layout[neighbor]!, rect: rectA };
      this.placeFloat(pA.el, rectB);
      this.placeFloat(pB.el, rectA);
    } else if (floatA && !floatB) {
      const rectA = { ...this.layout[cur]!.rect! };
      const zoneB = this.inferZoneOfElement(pB.el) ?? pB.homeZone ?? 'right';
      this.dock(cur, zoneB);
      this.float(neighbor, rectA);
    } else if (!floatA && floatB) {
      const rectB = { ...this.layout[neighbor]!.rect! };
      const zoneA = this.inferZoneOfElement(pA.el) ?? pA.homeZone ?? 'left';
      this.dock(neighbor, zoneA);
      this.float(cur, rectB);
    } else {
      const zoneA = this.inferZoneOfElement(pA.el) ?? pA.homeZone;
      const zoneB = this.inferZoneOfElement(pB.el) ?? pB.homeZone;
      const parentA = pA.el.parentElement as HTMLElement | null;
      const parentB = pB.el.parentElement as HTMLElement | null;
      if (!parentA || !parentB) return false;
      const marker = this.doc.createElement('span');
      parentA.insertBefore(marker, pA.el);
      move(pA.el, parentB, pB.el);
      move(pB.el, parentA, marker);
      marker.remove();

      const ordA = this.layout[cur]?.order ?? nextOrder(this.layout);
      const ordB = this.layout[neighbor]?.order ?? nextOrder(this.layout) + 1;
      this.layout[cur] = { mode: 'docked', zone: zoneB, order: ordB };
      this.layout[neighbor] = { mode: 'docked', zone: zoneA, order: ordA };
    }

    this.setActivePanel(cur);
    this.commit();
    return true;
  }

  private exitMonocleInternal(): void {
    if (!this.monocleId) return;
    const prevId = this.monocleId;
    const saved = this.monocleSaved;
    this.monocleId = null;
    this.monocleSaved = null;
    const p = this.panels.get(prevId);
    if (!p) return;
    p.el.classList.remove('dock-monocle');
    if (this.isFloating(prevId) && this.layout[prevId]?.rect) {
      this.placeFloat(p.el, this.layout[prevId]!.rect!);
      this.raise(p.el);
    } else if (saved?.parent) {
      p.el.style.left = saved.left;
      p.el.style.top = saved.top;
      p.el.style.width = saved.width;
      p.el.style.height = saved.height;
      p.el.style.zIndex = saved.zIndex;
      move(p.el, saved.parent, saved.next);
    } else if (p.home.parentElement) {
      this.clearFloat(p.el);
      move(p.el, p.home.parentElement as HTMLElement, p.home);
    }
  }

  toggleMonocle(id?: string): boolean {
    if (this.monocleId && (id === undefined || id === this.monocleId)) {
      this.exitMonocleInternal();
      this.commit();
      return true;
    }
    const targetId = this.resolveTargetId(id);
    if (!targetId) return false;
    if (this.monocleId) this.exitMonocleInternal();

    const p = this.panels.get(targetId)!;
    if (p.el.classList.contains('dock-collapsed')) this.toggleCollapsed(targetId);
    this.monocleSaved = {
      id: targetId,
      parent: p.el.parentElement as HTMLElement | null,
      next: (p.el.nextElementSibling as HTMLElement | null) ?? null,
      left: p.el.style.left,
      top: p.el.style.top,
      width: p.el.style.width,
      height: p.el.style.height,
      zIndex: p.el.style.zIndex,
    };
    this.monocleId = targetId;
    move(p.el, this.stage);
    p.el.classList.add('dock-monocle');
    this.placeFloat(p.el, computeMaximizedRect(this.stageViewportRect(), this.gaps));
    p.el.style.zIndex = String(this.z + 60);
    this.setActivePanel(targetId);
    this.commit();
    return true;
  }

  toggleMaximizeFloat(id: string): boolean {
    if (!this.isFloating(id)) return false;
    const p = this.panels.get(id)!;
    const restored = this.maximizedFloat[id];
    if (restored) {
      delete this.maximizedFloat[id];
      p.el.classList.remove('dock-maximized');
      this.float(id, restored);
      return true;
    }
    this.maximizedFloat[id] = { ...this.layout[id]!.rect! };
    p.el.classList.add('dock-maximized');
    this.float(id, computeMaximizedRect(this.stageViewportRect(), this.gaps));
    return true;
  }

  snapPanel(id: string, kind: SnapZoneKind, targetId?: string): void {
    if (!this.panels.has(id)) return;
    if (this.monocleId === id && kind !== 'monocle') {
      this.exitMonocleInternal();
    }
    delete this.maximizedFloat[id];
    delete this.snapped[id];

    if (kind === 'zone-left') { this.dock(id, 'left'); return; }
    if (kind === 'zone-right') { this.dock(id, 'right'); return; }
    if (kind === 'zone-bottom') {
      if (this.zones.bottom) this.dock(id, 'bottom');
      else {
        const rect = computeGridSnapRect(this.stageViewportRect(), 'half-bottom', this.gaps);
        this.snapped[id] = { kind: 'half-bottom', rect };
        this.float(id, rect);
      }
      return;
    }
    if (kind === 'tab') {
      if (targetId && this.panels.has(targetId)) this.tab(id, targetId);
      return;
    }
    if (kind === 'monocle') {
      if (!this.isMonocle(id)) this.toggleMonocle(id);
      return;
    }
    if (
      (kind === 'tile-left' || kind === 'tile-right' || kind === 'tile-top' || kind === 'tile-bottom') &&
      targetId &&
      this.panels.has(targetId)
    ) {
      const targetRec = this.panels.get(targetId)!;
      const zone = this.inferZoneOfElement(targetRec.el) ?? targetRec.homeZone;
      if (zone && this.zones[zone]) {
        this.dock(id, zone);
        const dir = kind === 'tile-left' || kind === 'tile-right' ? 'horizontal' : 'vertical';
        this.splitBeside(id, targetId, dir, kind === 'tile-left' || kind === 'tile-top');
      }
      return;
    }

    const rect = computeGridSnapRect(this.stageViewportRect(), kind, this.gaps);
    this.snapped[id] = { kind, rect };
    this.float(id, rect);
    this.setActivePanel(id);
  }

  private splitBeside(id: string, targetId: string, dir: 'horizontal' | 'vertical', before: boolean): void {
    const p = this.panels.get(id);
    const t = this.panels.get(targetId);
    if (!p || !t || p === t) return;
    this.leaveTabset(p.el);
    this.clearFloat(p.el);
    const anchor = this.setOf(t.el) ?? t.el;
    const parent = anchor.parentElement as HTMLElement | null;
    if (!parent) return;

    if (dir === 'horizontal') {
      let row = parent.classList.contains('dock-row') ? parent : null;
      if (!row) {
        row = this.doc.createElement('div');
        row.className = 'dock-row dock-bsp-split';
        parent.insertBefore(row, anchor);
        move(anchor, row);
      }
      move(p.el, row, before ? anchor : ((anchor.nextElementSibling as HTMLElement | null) ?? null));
      this.attachRowBspSplitter(row);
    } else {
      move(p.el, parent, before ? anchor : ((anchor.nextElementSibling as HTMLElement | null) ?? null));
      this.addSplitter(p.el);
    }
    this.commit();
  }

  private attachRowBspSplitter(row: HTMLElement): void {
    kids(row, 'dock-bsp-splitter').forEach((s) => s.remove());
    const rowPanels = kids(row, 'dock-panel');
    if (rowPanels.length < 2) return;
    if (!this.rowRatios.has(row)) this.rowRatios.set(row, 0.5);
    const applyRatio = (r: number) => {
      this.rowRatios.set(row, r);
      const first = rowPanels[0];
      const second = rowPanels[1];
      if (first && second) {
        first.style.flex = `${(r * 100).toFixed(1)} 1 0%`;
        second.style.flex = `${((1 - r) * 100).toFixed(1)} 1 0%`;
      }
    };
    applyRatio(this.rowRatios.get(row) ?? 0.5);
    const splitter = createBspSplitterElement(
      this.doc,
      `row-${rowPanels[0]!.dataset.dockId ?? 'split'}`,
      'h',
      row,
      () => this.rowRatios.get(row) ?? 0.5,
      (next) => {
        applyRatio(next);
        this.commit();
      },
    );
    row.insertBefore(splitter, rowPanels[1]!);
  }

  toggleSplitDirection(id?: string): boolean {
    const targetId = this.resolveTargetId(id);
    if (!targetId || this.isFloating(targetId)) return false;
    const p = this.panels.get(targetId)!;
    const parent = p.el.parentElement as HTMLElement | null;
    if (!parent) return false;

    if (parent.classList.contains('dock-row')) {
      const grand = parent.parentElement as HTMLElement | null;
      if (!grand) return false;
      const children = kids(parent, 'dock-panel');
      for (const c of children) {
        c.style.flex = '';
        move(c, grand, parent);
        this.addSplitter(c);
      }
      this.rowRatios.delete(parent);
      parent.remove();
      this.commit();
      return true;
    }

    const siblings = kids(parent, 'dock-panel').filter(
      (c) => c !== p.el && !c.classList.contains('dock-closed') && !c.hidden,
    );
    if (siblings.length === 0) return false;
    const partner = siblings[0]!;
    const partnerId = partner.dataset.dockId ?? '';
    if (!partnerId) return false;
    this.splitBeside(targetId, partnerId, 'horizontal', false);
    return true;
  }

  resizeActiveStep(delta: number): boolean {
    const targetId = this.resolveTargetId();
    if (!targetId) return false;
    const p = this.panels.get(targetId)!;

    if (this.isFloating(targetId) && this.layout[targetId]?.rect) {
      const cur = this.layout[targetId]!.rect!;
      const stepPx = Math.round(delta * 400);
      const v = viewSize();
      const next = clampFloatRect({ ...cur, w: cur.w + stepPx, h: cur.h + Math.round(stepPx * 0.6) }, v.w, v.h);
      this.layout[targetId] = { ...this.layout[targetId]!, rect: next };
      this.placeFloat(p.el, next);
      this.commit();
      return true;
    }

    const parent = p.el.parentElement as HTMLElement | null;
    if (parent?.classList.contains('dock-row')) {
      const curRatio = this.rowRatios.get(parent) ?? 0.5;
      const rowPanels = kids(parent, 'dock-panel');
      const sign = rowPanels[0] === p.el ? 1 : -1;
      const next = Math.max(0.15, Math.min(0.85, curRatio + sign * delta));
      this.rowRatios.set(parent, next);
      if (rowPanels[0] && rowPanels[1]) {
        rowPanels[0].style.flex = `${(next * 100).toFixed(1)} 1 0%`;
        rowPanels[1].style.flex = `${((1 - next) * 100).toFixed(1)} 1 0%`;
      }
      this.commit();
      return true;
    }

    const curSize = this.layout[targetId]?.size ?? (p.el.getBoundingClientRect?.().height || 240);
    const nextSize = Math.max(80, Math.round(curSize + delta * 400));
    p.el.style.flex = `0 0 ${nextSize}px`;
    const zone = this.inferZoneOfElement(p.el) ?? p.homeZone;
    this.layout[targetId] = {
      ...(this.layout[targetId] ?? { mode: 'docked', zone, order: nextOrder(this.layout) }),
      size: nextSize,
    };
    this.commit();
    return true;
  }

  applyLayoutPreset(presetIdOrPreset: string | WorkspaceLayoutPreset): boolean {
    const preset =
      typeof presetIdOrPreset === 'string'
        ? listLayoutPresets().find((p) => p.id === presetIdOrPreset)
        : presetIdOrPreset;
    if (!preset) return false;

    this.resetLayout();
    if (preset.gaps) {
      this.gaps = clampGapConfig({ ...this.gaps, ...preset.gaps });
      this.applyGapCssVars();
    }

    if (preset.dockLayout && Object.keys(preset.dockLayout).length > 0) {
      const next: DockLayout = {};
      for (const [id, entry] of Object.entries(preset.dockLayout)) {
        if (!this.panels.has(id)) continue;
        next[id] = { ...entry, rect: entry.rect ? { ...entry.rect } : undefined };
      }
      this.layout = next;
      this.restore();
    } else if (preset.mode === 'wide-3d') {
      // Collapse or re-dock left panels onto right zone so the 3D viewport expands full-width
      for (const [id, rec] of this.panels.entries()) {
        if (rec.homeZone === 'left') {
          if (this.zones.right) this.dock(id, 'right');
          else this.close(id);
        }
      }
    } else if (preset.mode === 'dual-inspector') {
      // Un-tab right-zone panels and split the top two side-by-side when available
      const rightPanels = Array.from(this.panels.values()).filter((r) => r.homeZone === 'right');
      for (const rp of rightPanels) this.leaveTabset(rp.el);
      if (rightPanels.length >= 2) {
        this.splitBeside(rightPanels[1]!.id, rightPanels[0]!.id, 'horizontal', false);
      }
    } else if (preset.mode === 'tiling-focus') {
      this.gaps = clampGapConfig({ ...this.gaps, innerGap: 8, outerGap: 8, magneticSnap: true });
      this.applyGapCssVars();
    }

    if (preset.hybrid?.snapped) {
      for (const [id, snap] of Object.entries(preset.hybrid.snapped)) {
        if (this.panels.has(id)) this.snapPanel(id, snap.kind);
      }
    }
    if (preset.hybrid?.monocleId && this.panels.has(preset.hybrid.monocleId)) {
      this.toggleMonocle(preset.hybrid.monocleId);
    }

    this.commit();
    return true;
  }

  captureAsPreset(name: string, description = 'Custom saved workspace layout'): WorkspaceLayoutPreset {
    const hybrid = this.buildHybridSnapshot();
    return saveCustomLayoutPreset({
      name,
      description,
      workspace: this.key === 'studio' || this.key === 'ships' || this.key === 'mod' ? this.key : 'any',
      gaps: this.getGapConfig(),
      dockLayout: this.state,
      hybrid,
    });
  }

  private buildHybridSnapshot(): HybridWorkspaceLayout {
    const base = migrateDockV2Layout(this.layout);
    return {
      ...base,
      version: 3,
      monocleId: this.monocleId,
      activeId: this._activeId,
      gaps: { ...this.gaps },
      snapped: Object.keys(this.snapped).length > 0 ? { ...this.snapped } : undefined,
    };
  }

  // ---------- state transitions ----------

  private defaultFloatRect(near?: DOMRect, panelId?: string): DockRect {
    const sr = this.stageViewportRect();
    const v = viewSize();
    const minW = panelId === 'st-uv' ? 360 : panelId === 'st-transform' || panelId === 'st-blockdef' ? 304 : 280;
    const minH = panelId === 'st-uv' ? 420 : 240;
    const maxH = panelId === 'st-uv' ? Math.max(420, Math.min(560, sr.h - 24)) : 480;

    let x: number;
    let y: number;
    let w: number;
    let h: number;

    if (near && near.width > 0 && !this.isSyntheticStubRect(near)) {
      w = Math.max(minW, Math.min(440, Math.round(near.width)));
      h = Math.max(minH, Math.min(Math.round(near.height), maxH));
      const fromRight = near.left > sr.x + sr.w * 0.55;
      x = fromRight
        ? Math.max(sr.x + 24, Math.round(near.left - Math.min(180, w * 0.55)))
        : Math.round(near.left + 28);
      y = Math.max(sr.y + 16, Math.round(near.top + 20));
    } else {
      w = panelId === 'st-uv' ? 380 : 300;
      h = Math.min(panelId === 'st-uv' ? 500 : 400, Math.max(FLOAT_MIN_H, v.h - 160));
      x = Math.round(sr.x + 80);
      y = Math.round(sr.y + 48);
    }

    // Stagger newly detached floating windows so multiple panels stay readable without stacking on top of each other.
    const existing = Object.entries(this.layout)
      .filter(([k, st]) => k !== panelId && st.mode === 'floating' && !st.closed && Boolean(st.rect))
      .map(([, st]) => st.rect!);
    for (let step = 0; step < 8; step++) {
      const candidate = clampFloatRect({ x, y, w, h }, v.w, v.h);
      const collides = existing.some(
        (other) => Math.abs(other.x - candidate.x) < 28 && Math.abs(other.y - candidate.y) < 28,
      );
      if (!collides) return candidate;
      x += 28;
      y += 28;
      if (x + w > sr.x + sr.w - 16) x = Math.round(sr.x + 48 + ((step + 1) % 4) * 32);
      if (y + DOCK_TITLE_H + 60 > sr.y + sr.h) y = Math.round(sr.y + 32 + ((step + 1) % 3) * 28);
    }

    return clampFloatRect({ x, y, w, h }, v.w, v.h);
  }

  float(id: string, rect?: DockRect): void {
    const p = this.panels.get(id);
    if (!p) return;
    if (this.monocleId === id) this.exitMonocleInternal();
    const tabSet = this.setOf(p.el);
    const measured = p.el.getBoundingClientRect?.();
    const anchorRect =
      measured && measured.width > 0 ? measured : tabSet?.getBoundingClientRect?.();
    const want = rect ?? this.defaultFloatRect(anchorRect, id);
    const v = viewSize();
    this.layout = floatPanel(this.layout, id, clampFloatRect(want, v.w, v.h));
    this.applyOne(id);
    this.commit();
  }

  toggleFloat(id: string): void {
    if (this.isFloating(id)) this.dockHome(id);
    else this.float(id);
  }

  dockHome(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    if (this.monocleId === id) this.exitMonocleInternal();
    delete this.maximizedFloat[id];
    delete this.snapped[id];
    this.leaveTabset(p.el);
    this.clearFloat(p.el);
    kids(p.el, 'dock-split').forEach((k) => k.remove());
    p.el.style.flex = p.el.style.height = p.el.style.width = '';
    p.el.classList.remove('dock-closed');
    const parent = p.home.parentElement as HTMLElement | null;
    if (parent) move(p.el, parent, p.home);
    delete this.layout[id];
    this.refreshBar(id);
    for (const [a, t] of this.defaultTabs) {
      if (a === id || t === id) {
        const other = a === id ? t : a;
        if (!this.layout[other] && !this.panels.get(other)!.el.classList.contains('dock-closed')) {
          this.joinTabset(this.panels.get(a)!.el, this.panels.get(t)!.el);
          this.activateTab(this.panels.get(t)!.el.parentElement as HTMLElement, id);
        }
      }
    }
    this.commit();
  }

  dock(id: string, zone: DockZone): void {
    if (!this.panels.has(id) || !this.zones[zone]) return;
    if (this.monocleId === id) this.exitMonocleInternal();
    delete this.maximizedFloat[id];
    delete this.snapped[id];
    this.layout = dockPanel(this.layout, id, zone);
    this.applyOne(id);
    this.commit();
  }

  tab(id: string, targetId: string): void {
    if (!this.panels.has(id) || !this.panels.has(targetId) || id === targetId) return;
    if (this.monocleId === id) this.exitMonocleInternal();
    delete this.maximizedFloat[id];
    delete this.snapped[id];
    this.layout = tabPanel(this.layout, id, targetId);
    this.applyOne(id);
    this.commit();
  }

  moveFloat(id: string, x: number, y: number): void {
    const p = this.panels.get(id);
    const s = this.layout[id];
    if (!p || s?.mode !== 'floating' || !s.rect) return;
    const v = viewSize();
    s.rect = clampFloatRect({ ...s.rect, x, y }, v.w, v.h);
    this.placeFloat(p.el, s.rect);
  }

  resizeFloat(id: string, dir: ResizeDir, dx: number, dy: number, start?: DockRect): void {
    const p = this.panels.get(id);
    const s = this.layout[id];
    if (!p || s?.mode !== 'floating' || !s.rect) return;
    const v = viewSize();
    s.rect = resizeFloatRect(start ?? s.rect, dir, dx, dy, v.w, v.h);
    this.placeFloat(p.el, s.rect);
  }

  split(id: string, dir: 'vertical' | 'horizontal'): void {
    const p = this.panels.get(id);
    if (!p) return;
    const set = this.setOf(p.el);
    const anchor = set ?? p.el;
    const zoneEl = anchor.parentElement as HTMLElement | null;
    if (!zoneEl) return;
    this.layout = { ...this.layout, [id]: { ...(this.layout[id] ?? { order: 0 }), mode: 'docked', tabWith: undefined, order: this.layout[id]?.order ?? 0 } };
    if (set) this.leaveTabset(p.el);
    if (dir === 'horizontal') {
      let row = anchor.parentElement?.classList.contains('dock-row') ? anchor.parentElement as HTMLElement : null;
      if (!row) {
        row = this.doc.createElement('div') as HTMLElement;
        row.className = 'dock-row dock-bsp-split';
        zoneEl.insertBefore(row, anchor);
        move(anchor, row);
      }
      move(p.el, row);
      this.attachRowBspSplitter(row);
    } else {
      move(p.el, zoneEl, (anchor.nextElementSibling as HTMLElement | null) ?? null);
      this.addSplitter(p.el);
    }
    this.clearFloat(p.el);
    this.commit();
  }

  resetLayout(): void {
    this.exitMonocleInternal();
    this.snapOverlay.clear();
    this.maximizedFloat = {};
    this.snapped = {};
    this.rowRatios.clear();
    for (const p of this.panels.values()) {
      this.leaveTabset(p.el);
      p.el.classList.remove('dock-closed', 'dock-collapsed', 'dock-monocle', 'dock-maximized');
      for (const b of Array.from(p.el.querySelectorAll('.box.collapsed')) as HTMLElement[]) b.classList.remove('collapsed');
      this.clearFloat(p.el);
      kids(p.el, 'dock-split').forEach((k) => k.remove());
      p.el.style.flex = '';
      p.el.style.height = '';
      p.el.style.width = '';
      const parent = p.home.parentElement as HTMLElement | null;
      if (parent) move(p.el, parent, p.home);
    }
    for (const row of Array.from(this.stage.querySelectorAll<HTMLElement>('.dock-row'))) {
      const parent = row.parentElement as HTMLElement | null;
      if (!parent) continue;
      kids(row, 'dock-bsp-splitter').forEach((s) => s.remove());
      for (const c of Array.from(row.children) as HTMLElement[]) move(c, parent, row);
      row.remove();
    }
    this.layout = {};
    saveHybridState(this.key, null);
    for (const id of this.panels.keys()) this.refreshBar(id);
    for (const [a, t] of this.defaultTabs) this.applyDefaultTab(a, t);
    this.commit();
  }

  restore(): void {
    const ids = Object.keys(this.layout).filter((id) => this.panels.has(id));
    ids.sort((a, b) => this.layout[a]!.order - this.layout[b]!.order);
    for (const id of ids) this.applyOne(id);
    for (const id of Object.keys(this.layout)) if (!this.panels.has(id)) delete this.layout[id];
    if (this.monocleId && this.panels.has(this.monocleId)) {
      const mId = this.monocleId;
      this.monocleId = null;
      this.toggleMonocle(mId);
    }
    applyActivePanelHighlight(this.panels.values(), this._activeId);
    this.updateColumns();
  }

  destroy(): void {
    this.closeMenu();
    this.snapOverlay.destroy();
  }

  private commit(): void {
    saveDockLayout(this.key, this.layout);
    const hasHybridCustom =
      Object.keys(this.layout).length > 0 ||
      this.monocleId !== null ||
      Object.keys(this.snapped).length > 0 ||
      this.gaps.innerGap !== DEFAULT_WINDOW_GAPS.innerGap ||
      this.gaps.outerGap !== DEFAULT_WINDOW_GAPS.outerGap ||
      this.gaps.magneticSnap !== DEFAULT_WINDOW_GAPS.magneticSnap ||
      this.gaps.snapThreshold !== DEFAULT_WINDOW_GAPS.snapThreshold;
    saveHybridState(this.key, hasHybridCustom ? this.buildHybridSnapshot() : null);
    this.afterChange();
  }

  private afterChange(): void {
    this.updateColumns();
    this.opts.onChange?.(this.state);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('resize'));
  }

  private updateColumns(): void {
    for (const [k, col] of Object.entries(this.opts.columns ?? {})) {
      if (!col) continue;
      const live = (Array.from(col.querySelectorAll('.dock-panel')) as HTMLElement[]).some((el) => !el.classList.contains('dock-closed'));
      const hasPanels = Array.from(this.panels.values()).some((p) => isInside(p.home, col));
      const empty = hasPanels && !live;
      col.classList.toggle('dock-zone-empty', empty);
      col.parentElement?.classList.toggle(`dock-empty-${k}`, empty);
    }
  }

  private raise(el: HTMLElement): void {
    el.style.zIndex = String(++this.z);
  }

  private placeFloat(el: HTMLElement, r: DockRect): void {
    el.style.left = `${r.x}px`;
    el.style.top = `${r.y}px`;
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
  }

  private clearFloat(el: HTMLElement): void {
    el.classList.remove('dock-floating', 'dock-maximized');
    el.style.left = el.style.top = '';
    if (el.classList.contains('dock-panel')) { el.style.width = ''; el.style.height = ''; }
    el.style.zIndex = '';
    for (const h of kids(el, 'dock-rz')) h.remove();
  }

  private applyOne(id: string): void {
    const p = this.panels.get(id);
    const s = this.layout[id];
    if (!p || !s) return;
    if (s.closed) { this.leaveTabset(p.el); p.el.classList.add('dock-closed'); }
    if (s.closed && !s.zone && !s.tabWith && s.mode !== 'floating') return;
    this.leaveTabset(p.el);
    kids(p.el, 'dock-split').forEach((k) => k.remove());
    if (s.mode === 'floating' && s.rect) {
      move(p.el, this.stage);
      p.el.classList.add('dock-floating');
      const v = viewSize();
      s.rect = clampFloatRect(s.rect, v.w, v.h);
      this.placeFloat(p.el, s.rect);
      this.raise(p.el);
      if (!kids(p.el, 'dock-rz').length) {
        for (const d of RESIZE_DIRS) {
          const h = this.doc.createElement('div');
          h.className = `dock-rz dock-rz-${d}`;
          h.dataset.dir = d;
          h.addEventListener('pointerdown', (e) => this.startResize(id, d, e as PointerEvent));
          p.el.appendChild(h);
        }
      }
      this.refreshBar(id);
      return;
    }
    this.clearFloat(p.el);
    this.refreshBar(id);
    if (s.tabWith && this.panels.has(s.tabWith)) {
      this.joinTabset(p.el, this.panels.get(s.tabWith)!.el);
      return;
    }
    const zoneEl = s.zone ? this.zones[s.zone] : null;
    if (!zoneEl) return;
    move(p.el, zoneEl);
    if (s.size) p.el.style.flex = `0 0 ${s.size}px`;
    this.addSplitter(p.el);
  }

  // ---------- tab sets ----------

  private setOf(el: HTMLElement): HTMLElement | null {
    return el.parentElement?.classList.contains('dock-tabset') ? el.parentElement as HTMLElement : null;
  }

  private setPanels(set: HTMLElement): HTMLElement[] {
    return kids(set, 'dock-panel');
  }

  private joinTabset(el: HTMLElement, target: HTMLElement): void {
    let set = this.setOf(target);
    if (!set) {
      set = this.doc.createElement('div') as HTMLElement;
      set.className = 'dock-tabset';
      const parent = target.parentElement as HTMLElement;
      parent.insertBefore(set, target);
      move(target, set);
    }
    move(el, set);
    this.activateTab(set, el.dataset.dockId ?? '');
  }

  private leaveTabset(el: HTMLElement): void {
    const set = this.setOf(el);
    if (!set) return;
    el.classList.remove('dock-tab-hidden');
    const parent = set.parentElement as HTMLElement | null;
    if (parent) move(el, parent, set);
    const rest = this.setPanels(set);
    if (rest.length <= 1 && parent) {
      for (const r of rest) { r.classList.remove('dock-tab-hidden'); move(r, parent, set); }
      set.remove();
    } else if (rest[0]) {
      this.activateTab(set, rest[0].dataset.dockId ?? '');
    }
  }

  private activateTab(set: HTMLElement, id: string): void {
    const panels = this.setPanels(set);
    for (const p of panels) p.classList.toggle('dock-tab-hidden', p.dataset.dockId !== id);
    for (const old of kids(set, 'dock-tabstrip')) old.remove();
    const strip = this.makeBar(id, panels.map((p) => p.dataset.dockId ?? ''));
    set.insertBefore(strip, set.firstChild as HTMLElement | null);
    if (set.classList.contains('dock-collapsed')) this.markCollapsedBar(strip, true);
  }

  // ---------- splitters ----------

  private addSplitter(el: HTMLElement): void {
    if (kids(el, 'dock-split').length) return;
    const bar = this.doc.createElement('div');
    const horizontal = el.parentElement?.classList.contains('dock-row') || el.parentElement === this.zones.bottom;
    bar.className = `dock-split ${horizontal ? 'dock-split-v' : 'dock-split-h'}`;
    bar.title = 'Drag to resize';
    bar.addEventListener('pointerdown', (e) => {
      const ev = e as PointerEvent;
      ev.preventDefault?.();
      const id = el.dataset.dockId ?? '';
      const r = el.getBoundingClientRect();
      const start = horizontal ? ev.clientX : ev.clientY;
      const base = horizontal ? r.width : r.height;
      const onMove = (m: PointerEvent) => {
        const size = Math.max(60, Math.round(base + ((horizontal ? m.clientX : m.clientY) - start)));
        el.style.flex = `0 0 ${size}px`;
        if (this.layout[id]) this.layout[id] = { ...this.layout[id]!, size };
      };
      const onUp = () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        }
        this.commit();
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      }
    });
    el.appendChild(bar);
  }

  // ---------- pointer drag & magnetic resize ----------

  private headerRects(skip: string, panelRects?: ReadonlyMap<string, LayoutRect>): Array<{ id: string; rect: DockRect }> {
    const rects = panelRects ?? this.collectPanelRects({ skipId: skip });
    const out: Array<{ id: string; rect: DockRect }> = [];
    for (const p of this.panels.values()) {
      if (p.id === skip || p.el.classList.contains('dock-closed') || p.el.hidden) continue;
      const set = this.setOf(p.el);
      if (set && p.el.classList.contains('dock-tab-hidden')) continue;
      const bar = set ? kids(set, 'dock-tabstrip')[0] : p.bar;
      const r = bar?.getBoundingClientRect?.();
      if (r && !this.isSyntheticStubRect(r)) {
        out.push({ id: p.id, rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
      } else {
        const pr = rects.get(p.id);
        if (pr) out.push({ id: p.id, rect: { x: pr.x, y: pr.y, w: pr.w, h: DOCK_TITLE_H } });
      }
    }
    return out;
  }

  private siblingRectsForMagneticSnap(skipId: string): LayoutRect[] {
    return Array.from(this.collectPanelRects({ skipId }).values());
  }

  /**
   * Drop zone for a panel whose own column is empty (and so collapsed to 0 px): a band where that column sits, so the
   * panel can be dragged back to its original place. Null when the pointer is elsewhere or the column still has panels.
   */
  private homeColumnDrop(id: string, x: number, y: number): SnapSolution | null {
    const p = this.panels.get(id);
    if (!p) return null;
    for (const col of Object.values(this.opts.columns ?? {})) {
      if (!col || !isInside(p.home, col) || !col.classList.contains('dock-zone-empty')) continue;
      const r = col.getBoundingClientRect?.();
      if (!r || r.height <= 0) return null;
      const band = 28;
      if (x < r.left - 4 || x > r.left + band || y < r.top || y > r.top + r.height) return null;
      const w = Math.max(FLOAT_MIN_W, Math.min(this.layout[id]?.rect?.w ?? 380, 420));
      return { kind: 'zone-left', previewRect: { x: r.left, y: r.top, w, h: r.height }, label: 'Dock back in its column' };
    }
    return null;
  }

  private startDrag(id: string, e: PointerEvent): void {
    const p = this.panels.get(id);
    if (!p || (typeof e.button === 'number' && e.button !== 0)) return;
    const sx = e.clientX, sy = e.clientY;
    const capEl = (e.target as HTMLElement | null) ?? p.bar;
    let dragging = false;
    let activeDropKind: SnapZoneKind | null = null;
    let activeDropTargetId: string | undefined;
    let homeDrop = false;
    let grab = { dx: 0, dy: 0 };

    const applyMove = (m: PointerEvent) => {
      const sr = this.stageViewportRect();
      const curState = this.layout[id];
      const curW = curState?.rect?.w ?? 280;
      const curH = curState?.rect?.h ?? 320;
      const rawRect: LayoutRect = {
        x: m.clientX - grab.dx,
        y: m.clientY - grab.dy,
        w: curW,
        h: curH,
      };
      const shiftBypass = Boolean(m.shiftKey);
      const mag = solveMagneticSnap(
        rawRect,
        sr,
        this.siblingRectsForMagneticSnap(id),
        this.gaps.magneticSnap ? this.gaps.snapThreshold : 0,
        shiftBypass,
        this.gaps.outerGap,
      );
      this.moveFloat(id, mag.rect.x, mag.rect.y);
      this.snapOverlay.showGuides(this.isSnapGuidesEnabled() ? mag.guides : []);

      homeDrop = false;
      if (shiftBypass) {
        activeDropKind = null;
        activeDropTargetId = undefined;
        this.snapOverlay.showSnap(null);
        return;
      }

      const home = this.homeColumnDrop(id, m.clientX, m.clientY);
      if (home) {
        homeDrop = true;
        activeDropKind = null;
        activeDropTargetId = undefined;
        this.snapOverlay.showSnap(home);
        this.preview.style.zIndex = String(this.z + 10);
        return;
      }

      const tiledRects = this.collectPanelRects({ tiledOnly: true, skipId: id });
      const allPeerRects = this.collectPanelRects({ skipId: id });
      const altSnap = Boolean(m.altKey);
      const dropSol = solveDropSnap(
        sr,
        { x: m.clientX, y: m.clientY },
        tiledRects,
        this.headerRects(id, allPeerRects),
        id,
        this.gaps,
        {
          preferHalves: altSnap,
          allowTopSnap: altSnap,
          edgePx: 20,
          tileEdgePx: 18,
        },
      );
      if (dropSol && dropSol.kind === 'zone-bottom' && !this.zones.bottom) {
        if (altSnap) {
          activeDropKind = 'half-bottom';
          activeDropTargetId = undefined;
          this.snapOverlay.showSnap({
            kind: 'half-bottom',
            previewRect: computeGridSnapRect(sr, 'half-bottom', this.gaps),
            label: 'Bottom Half',
          });
          this.preview.style.zIndex = String(this.z + 10);
        } else {
          activeDropKind = null;
          activeDropTargetId = undefined;
          this.snapOverlay.showSnap(null);
        }
      } else {
        activeDropKind = dropSol?.kind ?? null;
        activeDropTargetId = dropSol?.targetId;
        this.snapOverlay.showSnap(dropSol);
        if (dropSol) {
          this.preview.style.zIndex = String(this.z + 10);
        }
      }
    };

    const targetWin =
      typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
    let lastMoveEv: Event | null = null;
    let ended = false;

    const onMove = (ev: Event) => {
      if (ended || ev === lastMoveEv) return;
      lastMoveEv = ev;
      const m = ev as PointerEvent;
      if (!dragging) {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) < 6) return;
        dragging = true;
        delete this.maximizedFloat[id];
        delete this.snapped[id];
        if (this.monocleId === id) this.exitMonocleInternal();
        const r = p.el.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 280, height: 320 };
        if (!this.isFloating(id)) {
          const w = Math.max(FLOAT_MIN_W, r.width || 280), h = Math.max(FLOAT_MIN_H, Math.min(r.height || 320, 560));
          const gx = Math.min(Math.max(12, sx - r.left), w - 40);
          this.float(id, { x: m.clientX - gx, y: m.clientY - 12, w, h });
          grab = { dx: gx, dy: 12 };
        } else {
          const rect = this.layout[id]!.rect!;
          grab = { dx: sx - rect.x, dy: sy - rect.y };
        }
        p.el.classList.add('dock-dragging');
      }
      applyMove(m);
    };

    const onUp = (ev: Event) => {
      if (ended) return;
      ended = true;
      const u = ev as PointerEvent;
      try { capEl?.releasePointerCapture?.(u.pointerId); } catch { /* not captured */ }
      capEl?.removeEventListener('pointermove', onMove);
      capEl?.removeEventListener('pointerup', onUp);
      capEl?.removeEventListener('pointercancel', onUp);
      targetWin?.removeEventListener('pointermove', onMove);
      targetWin?.removeEventListener('pointerup', onUp);
      targetWin?.removeEventListener('pointercancel', onUp);
      this.snapOverlay.clear();
      p.el.classList.remove('dock-dragging');
      if (!dragging) return;
      if (homeDrop) {
        this.dockHome(id);
      } else if (activeDropKind) {
        this.snapPanel(id, activeDropKind, activeDropTargetId);
      } else {
        this.commit();
      }
    };

    try { capEl?.setPointerCapture?.(e.pointerId); } catch { /* synthetic event */ }
    capEl?.addEventListener('pointermove', onMove);
    capEl?.addEventListener('pointerup', onUp);
    capEl?.addEventListener('pointercancel', onUp);
    targetWin?.addEventListener('pointermove', onMove);
    targetWin?.addEventListener('pointerup', onUp);
    targetWin?.addEventListener('pointercancel', onUp);
  }

  private startResize(id: string, dir: ResizeDir, e: PointerEvent): void {
    const p = this.panels.get(id);
    const s = this.layout[id];
    if (!p || !s?.rect) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    this.setActivePanel(id);
    this.raise(p.el);
    delete this.maximizedFloat[id];
    delete this.snapped[id];
    const start = { ...s.rect };
    const sx = e.clientX, sy = e.clientY;
    const h = (e.target as HTMLElement | null) ?? p.el;

    const onMove = (ev: Event) => {
      const m = ev as PointerEvent;
      const v = viewSize();
      const candidate = resizeFloatRect(start, dir, m.clientX - sx, m.clientY - sy, v.w, v.h);
      const shiftBypass = Boolean(m.shiftKey);
      const sr = this.stageViewportRect();
      const mag = solveMagneticSnap(
        candidate,
        sr,
        this.siblingRectsForMagneticSnap(id),
        this.gaps.magneticSnap ? this.gaps.snapThreshold : 0,
        shiftBypass,
        this.gaps.outerGap,
      );
      s.rect = clampFloatRect(mag.rect, v.w, v.h);
      this.placeFloat(p.el, s.rect);
      this.snapOverlay.showGuides(this.isSnapGuidesEnabled() ? mag.guides : []);
    };

    const onUp = (ev: Event) => {
      const u = ev as PointerEvent;
      try { h?.releasePointerCapture?.(u.pointerId); } catch { /* not captured */ }
      h?.removeEventListener('pointermove', onMove);
      h?.removeEventListener('pointerup', onUp);
      h?.removeEventListener('pointercancel', onUp);
      this.snapOverlay.clear();
      this.commit();
    };

    try { h?.setPointerCapture?.(e.pointerId); } catch { /* synthetic event */ }
    h?.addEventListener('pointermove', onMove);
    h?.addEventListener('pointerup', onUp);
    h?.addEventListener('pointercancel', onUp);
  }

  // ---------- "..." menu ----------

  private openMenu(id: string, anchor: HTMLElement): void {
    this.closeMenu();
    const m = this.doc.createElement('div');
    m.className = 'dock-menu';
    const floating = this.isFloating(id);
    const classicItems: Array<[string, string, boolean] | null> = [
      ['float', floating ? 'Dock window' : 'Float window', true],
      ['dock-left', 'Dock Left', Boolean(this.zones.left)],
      ['dock-right', 'Dock Right', Boolean(this.zones.right)],
      ['reset-size', 'Reset position & size', true],
      null,
      ['close', 'Close panel', true],
      ['reset', 'Reset window layout', true],
    ];
    const snapItems: Array<[string, string, string?]> = [
      ['half-left', 'Snap Left Half'],
      ['half-right', 'Snap Right Half'],
      ['quarter-tl', 'Snap Top-Left Quarter'],
      ['quarter-tr', 'Snap Top-Right Quarter'],
      ['quarter-bl', 'Snap Bottom-Left Quarter'],
      ['quarter-br', 'Snap Bottom-Right Quarter'],
      ['monocle', this.isMonocle(id) ? 'Exit Monocle' : 'Toggle Monocle', 'Alt+M'],
      ['split-h', 'Split Side-by-Side', 'Alt+V'],
      ['split-v', 'Split Top / Bottom'],
    ];
    const classicHtml = classicItems
      .map((it) =>
        it
          ? `<button type="button" data-dock-act="${escapeHtml(it[0])}"${it[2] ? '' : ' disabled'}>${escapeHtml(it[1])}</button>`
          : '<hr />',
      )
      .join('');
    const snapHtml =
      '<hr /><div class="dock-menu-h">Tile &amp; Snap</div>' +
      snapItems
        .map(
          ([code, label, kbd]) =>
            `<button type="button" data-dock-snap="${escapeHtml(code)}">${escapeHtml(label)}${kbd ? `<kbd>${escapeHtml(kbd)}</kbd>` : ''}</button>`,
        )
        .join('');

    const closedIds = Array.from(this.panels.keys()).filter((pid) => this.panels.get(pid)!.el.classList.contains('dock-closed'));
    const reopenHtml = closedIds.length
      ? '<hr /><div class="dock-menu-h">Reopen</div>' +
        closedIds
          .map((pid) => `<button type="button" data-dock-reopen="${escapeHtml(pid)}">${escapeHtml(this.titles.get(pid) ?? pid)}</button>`)
          .join('')
      : '';

    m.innerHTML = classicHtml + reopenHtml + snapHtml;
    const ar = anchor.getBoundingClientRect?.() ?? { right: 200, bottom: 30 };
    const v = viewSize();
    m.style.left = `${Math.max(0, Math.min(ar.right - 190, v.w - 220))}px`;
    m.style.top = `${Math.min(ar.bottom + 2, v.h - 320)}px`;
    m.style.zIndex = String(this.z + 20);
    m.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest?.('button') as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      const act = b.dataset.dockAct;
      const snap = b.dataset.dockSnap;
      const reopen = b.dataset.dockReopen;
      if (!act && !snap && !reopen) return;
      this.closeMenu();
      if (reopen) { this.dockHome(reopen); this.setActivePanel(reopen); return; }
      if (act === 'float') this.toggleFloat(id);
      else if (act === 'dock-left') this.dock(id, 'left');
      else if (act === 'dock-right') this.dock(id, 'right');
      else if (act === 'reset-size') this.resetPositionAndSize(id);
      else if (act === 'close') this.close(id);
      else if (act === 'reset') this.resetLayout();
      else if (snap === 'half-left') this.snapPanel(id, 'half-left');
      else if (snap === 'half-right') this.snapPanel(id, 'half-right');
      else if (snap === 'quarter-tl') this.snapPanel(id, 'quarter-tl');
      else if (snap === 'quarter-tr') this.snapPanel(id, 'quarter-tr');
      else if (snap === 'quarter-bl') this.snapPanel(id, 'quarter-bl');
      else if (snap === 'quarter-br') this.snapPanel(id, 'quarter-br');
      else if (snap === 'monocle') this.toggleMonocle(id);
      else if (snap === 'split-h') this.split(id, 'horizontal');
      else if (snap === 'split-v') this.split(id, 'vertical');
    });
    this.stage.appendChild(m);
    // The menu grows with the Reopen list: keep it on screen and scroll it if the window is short.
    m.style.maxHeight = `${Math.max(160, v.h - 8)}px`;
    m.style.overflowY = 'auto';
    const mh = m.getBoundingClientRect?.().height ?? 0;
    if (mh > 0) m.style.top = `${Math.max(4, Math.min(ar.bottom + 2, v.h - mh - 4))}px`;
    this.menu = m;
    const off = (ev: Event) => {
      if (this.menu && !isInside(ev.target as HTMLElement | null, this.menu)) {
        this.closeMenu();
      }
    };
    this.menuOff = off;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      this.closeMenu();
      anchor.focus?.();
    };
    this.menuKey = onKey;
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', off, true);
      window.addEventListener('keydown', onKey, true);
    }
    (m.querySelector('button:not([disabled])') as HTMLElement | null)?.focus?.();
  }

  private closeMenu(): void {
    if (this.menuOff && typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.menuOff, true);
    }
    this.menuOff = null;
    if (this.menuKey && typeof window !== 'undefined') window.removeEventListener('keydown', this.menuKey, true);
    this.menuKey = null;
    this.menu?.remove();
    this.menu = null;
  }
}
