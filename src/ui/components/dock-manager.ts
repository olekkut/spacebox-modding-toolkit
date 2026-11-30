// Detachable tool windows. Each registered panel gets one window titlebar (drag grip, title or tabs, Float / Dock,
// Collapse and a "..." menu). Docked panels sit in the workspace columns (left / right / bottom zones) or share a
// container as tabs; a tab set shows one titlebar with the tabs in it. Floating a panel (the Float button, the menu,
// or dragging its titlebar more than 6 px) detaches it from the column into a fixed-position window that can be moved
// (pointer capture, kept fully on screen) and resized from 8 handles. Dragging a floating window within 36 px of the
// workspace's left or right edge, or over another panel's titlebar, shows a blue snap preview; releasing there docks
// it. A column left without panels collapses (`dock-zone-empty`, `dock-empty-<key>` on its parent) so the viewport
// grows. Layout changes are stored per workspace; Reset Window Layout re-docks everything where the workspace built it.

import { escapeHtml } from '../../core/syntax-highlight';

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
export const SNAP_EDGE = 36;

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
  const y = Math.round(Math.max(0, Math.min(r.y, viewH - DOCK_TITLE_H)));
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

interface PanelRec {
  id: string;
  title: string;
  el: HTMLElement;
  bar: HTMLElement;
  home: HTMLElement;
}

type Doc = Pick<Document, 'createElement'>;

/** Ancestor walk (test DOMs have no `contains`). */
const isInside = (node: HTMLElement, root: HTMLElement): boolean => {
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
  private z = 500;
  private menu: HTMLElement | null = null;
  private preview: HTMLElement;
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
    this.preview = this.doc.createElement('div');
    this.preview.className = 'dock-snap-preview';
    this.preview.hidden = true;
    this.stage.appendChild(this.preview);
  }

  get state(): DockLayout { return JSON.parse(JSON.stringify(this.layout)) as DockLayout; }
  has(id: string): boolean { return this.panels.has(id); }
  panel(id: string): HTMLElement | null { return this.panels.get(id)?.el ?? null; }
  isFloating(id: string): boolean { return this.layout[id]?.mode === 'floating' && !this.layout[id]?.closed; }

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
    wrap.addEventListener('pointerdown', () => { if (wrap.classList.contains('dock-floating')) this.raise(wrap); });
    this.panels.set(id, { id, title, el: wrap, bar, home });
    this.updateColumns();
    return wrap;
  }

  /**
   * A titlebar: grip, title (or the tabs of `tabs`), Float / Dock, Collapse, "...". In a tab set the buttons act on
   * the visible tab (`id`).
   */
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
      // Buttons other than the grip and tabs keep their click; everything else on the bar drags.
      if (t?.closest?.('button') && !t.closest('.dock-grip') && !t.closest('.dock-tab')) return;
      this.startDrag(id, e as PointerEvent);
    });
    bar.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('button:not(.dock-tab)')) return;
      this.toggleFloat(id);
    });
    return bar;
  }

  /** Rebuilds a panel's own titlebar (its Float / Dock button follows the mode). */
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

  /** Collapses a window to its titlebar; again restores its exact size (inline sizes are kept while collapsed). */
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

  /** Groups a panel with another as tabs by default (the target stays the visible tab). */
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

  /** Hides a panel until Reset Window Layout. */
  close(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    this.leaveTabset(p.el);
    this.layout = closePanel(this.layout, id);
    p.el.classList.add('dock-closed');
    this.commit();
  }

  /** Expands, shows (tab) and scrolls to a panel, with a short highlight. */
  focus(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    if (p.el.classList.contains('dock-collapsed')) this.toggleCollapsed(id);
    const set = this.setOf(p.el);
    if (set) this.activateTab(set, id);
    if (p.el.classList.contains('dock-floating')) this.raise(p.el);
    p.el.scrollIntoView?.({ block: 'nearest' });
    p.el.classList.add('dock-flash');
    setTimeout(() => p.el.classList.remove('dock-flash'), 700);
  }

  /** Drops the panel's custom docked size. */
  resetHeight(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
    p.el.style.flex = '';
    p.el.style.height = '';
    if (this.layout[id]?.size) { const { size: _s, ...rest } = this.layout[id]!; this.layout[id] = rest; this.commit(); }
  }

  /** Floating: back to the default window size near the top left of the workspace. Docked: default height. */
  resetPositionAndSize(id: string): void {
    if (this.isFloating(id)) this.float(id, this.defaultFloatRect());
    else this.resetHeight(id);
  }

  /** Moves a tab one place left/right inside its tab set; outside a tab set, docks it to that side. */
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

  // ---------- state transitions ----------

  private defaultFloatRect(near?: DOMRect): DockRect {
    const sr = this.stage.getBoundingClientRect();
    const v = viewSize();
    if (near && near.width > 0) return { x: near.left + 24, y: near.top + 24, w: Math.max(260, near.width), h: Math.max(220, Math.min(near.height, 520)) };
    return { x: (sr.left || 0) + 80, y: (sr.top || 0) + 60, w: 300, h: Math.min(420, Math.max(FLOAT_MIN_H, v.h - 160)) };
  }

  /** Detaches a panel from its column into a floating window (viewport rect). */
  float(id: string, rect?: DockRect): void {
    const p = this.panels.get(id);
    if (!p) return;
    const want = rect ?? this.defaultFloatRect(p.el.getBoundingClientRect());
    const v = viewSize();
    this.layout = floatPanel(this.layout, id, clampFloatRect(want, v.w, v.h));
    this.applyOne(id);
    this.commit();
  }

  /** Float button / titlebar double-click: floats a docked window, re-docks a floating one where it came from. */
  toggleFloat(id: string): void {
    if (this.isFloating(id)) this.dockHome(id);
    else this.float(id);
  }

  /** Re-docks a panel where the workspace built it (its column, and its default tab set). */
  dockHome(id: string): void {
    const p = this.panels.get(id);
    if (!p) return;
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
    this.layout = dockPanel(this.layout, id, zone);
    this.applyOne(id);
    this.commit();
  }

  tab(id: string, targetId: string): void {
    if (!this.panels.has(id) || !this.panels.has(targetId) || id === targetId) return;
    this.layout = tabPanel(this.layout, id, targetId);
    this.applyOne(id);
    this.commit();
  }

  /** Moves a floating window (viewport coordinates), kept fully on screen. */
  moveFloat(id: string, x: number, y: number): void {
    const p = this.panels.get(id);
    const s = this.layout[id];
    if (!p || s?.mode !== 'floating' || !s.rect) return;
    const v = viewSize();
    s.rect = clampFloatRect({ ...s.rect, x, y }, v.w, v.h);
    this.placeFloat(p.el, s.rect);
  }

  /** Resizes a floating window from handle `dir` by (dx, dy) relative to `start` (its rect when the drag began). */
  resizeFloat(id: string, dir: ResizeDir, dx: number, dy: number, start?: DockRect): void {
    const p = this.panels.get(id);
    const s = this.layout[id];
    if (!p || s?.mode !== 'floating' || !s.rect) return;
    const v = viewSize();
    s.rect = resizeFloatRect(start ?? s.rect, dir, dx, dy, v.w, v.h);
    this.placeFloat(p.el, s.rect);
  }

  /** Splits a panel out of its tab set, stacking it under the set (vertical) or beside it (horizontal). */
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
        row.className = 'dock-row';
        zoneEl.insertBefore(row, anchor);
        move(anchor, row);
      }
      move(p.el, row);
    } else {
      move(p.el, zoneEl, (anchor.nextElementSibling as HTMLElement | null) ?? null);
    }
    this.clearFloat(p.el);
    this.addSplitter(p.el);
    this.commit();
  }

  /** Puts every panel back where it was registered (floating windows re-dock) and forgets the stored layout. */
  resetLayout(): void {
    for (const p of this.panels.values()) {
      this.leaveTabset(p.el);
      p.el.classList.remove('dock-closed', 'dock-collapsed');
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
      for (const c of Array.from(row.children) as HTMLElement[]) move(c, parent, row);
      row.remove();
    }
    this.layout = {};
    for (const id of this.panels.keys()) this.refreshBar(id);
    for (const [a, t] of this.defaultTabs) this.applyDefaultTab(a, t);
    this.commit();
  }

  /** Applies the stored layout (after all panels are registered). */
  restore(): void {
    const ids = Object.keys(this.layout).filter((id) => this.panels.has(id));
    ids.sort((a, b) => this.layout[a]!.order - this.layout[b]!.order);
    for (const id of ids) this.applyOne(id);
    for (const id of Object.keys(this.layout)) if (!this.panels.has(id)) delete this.layout[id];
    this.updateColumns();
  }

  private commit(): void {
    saveDockLayout(this.key, this.layout);
    this.afterChange();
  }

  /** Column emptiness, listeners, and a resize so 3D canvases follow the freed space. */
  private afterChange(): void {
    this.updateColumns();
    this.opts.onChange?.(this.state);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('resize'));
  }

  /** Marks columns without a visible docked panel so the workspace grid can give their width to the viewport. */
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
    el.classList.remove('dock-floating');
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

  /** Shows tab `id` and rebuilds the set's titlebar (tabs + the buttons for that tab). */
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
      ev.preventDefault();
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
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        this.commit();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
    el.appendChild(bar);
  }

  // ---------- pointer interaction ----------

  /** Titlebars of other visible panels (viewport coordinates), for tab snapping. */
  private headerRects(skip: string): Array<{ id: string; rect: DockRect }> {
    const out: Array<{ id: string; rect: DockRect }> = [];
    for (const p of this.panels.values()) {
      if (p.id === skip || p.el.classList.contains('dock-closed')) continue;
      const set = this.setOf(p.el);
      if (set && p.el.classList.contains('dock-tab-hidden')) continue;
      const bar = set ? kids(set, 'dock-tabstrip')[0] : p.bar;
      const r = bar?.getBoundingClientRect();
      if (r && r.width > 0) out.push({ id: p.id, rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
    }
    return out;
  }

  /**
   * Titlebar drag. A docked window floats once the pointer moves 6 px, then follows the pointer (pointer capture,
   * one style update per animation frame). Near the workspace's left / right edge or over another titlebar a snap
   * preview shows; releasing there docks or tabs the window, anywhere else it stays floating where it was dropped.
   */
  private startDrag(id: string, e: PointerEvent): void {
    const p = this.panels.get(id);
    if (!p || e.button !== 0) return;
    const sx = e.clientX, sy = e.clientY;
    const capEl = e.target as HTMLElement | null;
    let dragging = false;
    let target: SnapTarget = null;
    let grab = { dx: 0, dy: 0 };
    let frame = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      frame = 0;
      const m = last;
      if (!m) return;
      this.moveFloat(id, m.clientX - grab.dx, m.clientY - grab.dy);
      const sr = this.stage.getBoundingClientRect();
      const t = snapTargetAt({ x: sr.left, y: sr.top, w: sr.width, h: sr.height }, m.clientX, m.clientY, this.headerRects(id), SNAP_EDGE, id);
      target = t && 'zone' in t && t.zone === 'bottom' ? null : t;
      this.showPreview(target);
    };
    const onMove = (m: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) < 6) return;
        dragging = true;
        const r = p.el.getBoundingClientRect();
        if (!this.isFloating(id)) {
          // Detach under the pointer, keeping the grab point on the titlebar.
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
      last = m;
      if (!frame) frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(apply) : (apply(), 0);
    };
    const onUp = (u: PointerEvent) => {
      try { capEl?.releasePointerCapture?.(u.pointerId); } catch { /* not captured */ }
      capEl?.removeEventListener('pointermove', onMove as EventListener);
      capEl?.removeEventListener('pointerup', onUp as EventListener);
      capEl?.removeEventListener('pointercancel', onUp as EventListener);
      if (frame && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(frame); apply(); }
      this.preview.hidden = true;
      p.el.classList.remove('dock-dragging');
      if (!dragging) return;
      if (target && 'zone' in target) this.dock(id, target.zone);
      else if (target && 'tab' in target) this.tab(id, target.tab);
      else this.commit();
    };
    try { capEl?.setPointerCapture?.(e.pointerId); } catch { /* synthetic event */ }
    capEl?.addEventListener('pointermove', onMove as EventListener);
    capEl?.addEventListener('pointerup', onUp as EventListener);
    capEl?.addEventListener('pointercancel', onUp as EventListener);
  }

  /** Blue highlight where a dropped window would go (viewport coordinates). */
  private showPreview(t: SnapTarget): void {
    const pv = this.preview;
    if (!t) { pv.hidden = true; return; }
    let r: DockRect;
    const sr = this.stage.getBoundingClientRect();
    if ('tab' in t) {
      const el = this.panels.get(t.tab)?.el;
      const set = el ? this.setOf(el) : null;
      const b = (set ?? el)?.getBoundingClientRect();
      if (!b) { pv.hidden = true; return; }
      r = { x: b.left, y: b.top, w: b.width, h: b.height };
      pv.dataset.kind = 'tab';
    } else {
      const zr = this.zones[t.zone]?.getBoundingClientRect();
      const zw = zr && zr.width > 40 ? zr.width : Math.min(300, sr.width * 0.25);
      r = t.zone === 'left' ? { x: sr.left, y: sr.top, w: zw, h: sr.height }
        : { x: sr.left + sr.width - zw, y: sr.top, w: zw, h: sr.height };
      pv.dataset.kind = t.zone;
    }
    Object.assign(pv.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    pv.hidden = false;
    pv.style.zIndex = String(this.z + 10);
  }

  private startResize(id: string, dir: ResizeDir, e: PointerEvent): void {
    const p = this.panels.get(id);
    const s = this.layout[id];
    if (!p || !s?.rect) return;
    e.preventDefault();
    e.stopPropagation();
    this.raise(p.el);
    const start = { ...s.rect };
    const sx = e.clientX, sy = e.clientY;
    const h = e.target as HTMLElement | null;
    const onMove = (m: PointerEvent) => this.resizeFloat(id, dir, m.clientX - sx, m.clientY - sy, start);
    const onUp = (u: PointerEvent) => {
      try { h?.releasePointerCapture?.(u.pointerId); } catch { /* not captured */ }
      h?.removeEventListener('pointermove', onMove as EventListener);
      h?.removeEventListener('pointerup', onUp as EventListener);
      h?.removeEventListener('pointercancel', onUp as EventListener);
      this.commit();
    };
    try { h?.setPointerCapture?.(e.pointerId); } catch { /* synthetic event */ }
    h?.addEventListener('pointermove', onMove as EventListener);
    h?.addEventListener('pointerup', onUp as EventListener);
    h?.addEventListener('pointercancel', onUp as EventListener);
  }

  // ---------- "..." menu ----------

  private openMenu(id: string, anchor: HTMLElement): void {
    this.closeMenu();
    const m = this.doc.createElement('div');
    m.className = 'dock-menu';
    const floating = this.isFloating(id);
    const items: Array<[string, string, boolean] | null> = [
      ['float', floating ? 'Dock window' : 'Float window', true],
      ['dock-left', 'Dock Left', Boolean(this.zones.left)],
      ['dock-right', 'Dock Right', Boolean(this.zones.right)],
      ['reset-size', 'Reset position & size', true],
      null,
      ['close', 'Close panel', true],
      ['reset', 'Reset window layout', true],
    ];
    m.innerHTML = items.map((it) => it ? `<button type="button" data-dock-act="${escapeHtml(it[0])}"${it[2] ? '' : ' disabled'}>${escapeHtml(it[1])}</button>` : '<hr />').join('');
    const ar = anchor.getBoundingClientRect();
    const v = viewSize();
    m.style.left = `${Math.max(0, Math.min(ar.right - 190, v.w - 200))}px`;
    m.style.top = `${Math.min(ar.bottom + 2, v.h - 200)}px`;
    m.style.zIndex = String(this.z + 20);
    m.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest?.('button') as HTMLButtonElement | null;
      const act = b?.dataset.dockAct;
      if (!act || b?.disabled) return;
      this.closeMenu();
      if (act === 'float') this.toggleFloat(id);
      else if (act === 'dock-left') this.dock(id, 'left');
      else if (act === 'dock-right') this.dock(id, 'right');
      else if (act === 'reset-size') this.resetPositionAndSize(id);
      else if (act === 'close') this.close(id);
      else if (act === 'reset') this.resetLayout();
    });
    this.stage.appendChild(m);
    this.menu = m;
    const off = (ev: Event) => {
      if (this.menu && !this.menu.contains(ev.target as Node)) { this.closeMenu(); window.removeEventListener('pointerdown', off, true); }
    };
    if (typeof window !== 'undefined') window.addEventListener('pointerdown', off, true);
  }

  private closeMenu(): void {
    this.menu?.remove();
    this.menu = null;
  }
}
