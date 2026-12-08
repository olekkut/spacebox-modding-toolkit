// Floating viewport navigation bar (bottom-centre pill) for the 3D Studio and the Ship & World Builder. Its slots
// are configurable in Preferences > Layout; every slot clicks an existing viewport control, so the panels keep
// their own logic and ids.

import { ribbonIconSvg } from './icons';

export type NavSlot = 'spin' | 'wire' | 'grid' | 'cell' | 'inactive' | 'door' | 'fit' | 'iso' | 'front' | 'top' | 'side' | 'sep';
export type NavWorkspace = 'studio' | 'ships';

export interface NavBarPrefs {
  show: boolean;
  idle: 'always' | 'fade' | 'hover';
  slots: NavSlot[];
  size: 'compact' | 'regular';
  buttons: 'icons' | 'labels';
}

export const NAV_SLOTS: Record<Exclude<NavSlot, 'sep'>, { label: string; icon: string; studio?: string; ships?: string }> = {
  fit: { label: 'Fit', icon: 'fit', studio: '#st-cam-btns button[data-cam="fit"]', ships: '#cams button[data-view="fit"]' },
  iso: { label: 'Iso', icon: 'viewIso', studio: '#st-cam-btns button[data-cam="iso"]', ships: '#cams button[data-view="iso"]' },
  front: { label: 'Front', icon: 'viewFront', studio: '#st-cam-btns button[data-cam="front"]', ships: '#cams button[data-view="front"]' },
  top: { label: 'Top', icon: 'viewTop', studio: '#st-cam-btns button[data-cam="top"]', ships: '#cams button[data-view="top"]' },
  side: { label: 'Side', icon: 'viewSide', studio: '#st-cam-btns button[data-cam="side"]', ships: '#cams button[data-view="side"]' },
  spin: { label: 'Spin', icon: 'turntable', studio: '#st-auto-rot', ships: '#cam-rotate' },
  wire: { label: 'Wireframe', icon: 'wireframe', studio: '#st-wire-vis' },
  grid: { label: 'Grid', icon: 'grid', studio: '#st-grid-vis' },
  cell: { label: 'Cell Bounds', icon: 'cellBounds', studio: '#st-cell-vis' },
  inactive: { label: 'Inactive', icon: 'power', studio: '#st-prev-state' },
  door: { label: 'Test Door', icon: 'door', studio: '#st-door-test' },
};

export const NAV_SLOT_MAX = 16;

export const DEFAULT_NAV_PREFS: NavBarPrefs = {
  show: true,
  idle: 'always',
  slots: ['fit', 'front', 'top', 'side', 'iso', 'sep', 'spin', 'wire', 'grid', 'cell', 'sep', 'inactive', 'door'],
  size: 'regular',
  buttons: 'icons',
};

const NAV_KEY = 'sbx.navbar.v1';

export function loadNavPrefs(): NavBarPrefs {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(NAV_KEY);
    if (raw) return { ...DEFAULT_NAV_PREFS, ...(JSON.parse(raw) as Partial<NavBarPrefs>) };
  } catch { /* storage unavailable or bad JSON */ }
  return { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() };
}

export function saveNavPrefs(p: NavBarPrefs): void {
  try { localStorage.setItem(NAV_KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
}

export class NavBar {
  readonly el: HTMLElement;

  constructor(private host: HTMLElement, private ws: NavWorkspace, private prefs: NavBarPrefs, private doc: Pick<Document, 'querySelector' | 'createElement'> = document) {
    this.el = doc.createElement('div');
    this.el.className = 'nav-bar';
    this.el.id = `nav-bar-${ws}`;
    this.el.setAttribute?.('role', 'toolbar');
    host.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest?.('button') as HTMLButtonElement | null;
      const slot = b?.dataset.nav as NavSlot | undefined;
      if (!slot || slot === 'sep') return;
      this.target(slot)?.click();
      requestAnimationFrame?.(() => this.refresh());
    });
    this.render();
  }

  private target(slot: Exclude<NavSlot, 'sep'>): HTMLElement | null {
    const sel = NAV_SLOTS[slot][this.ws];
    return sel ? (this.doc.querySelector(sel) as HTMLElement | null) : null;
  }

  setPrefs(p: NavBarPrefs): void {
    this.prefs = p;
    this.render();
  }

  render(): void {
    const p = this.prefs;
    this.el.hidden = !p.show;
    this.el.dataset.idle = p.idle;
    this.el.classList.toggle('compact', p.size === 'compact');
    this.el.classList.toggle('labels', p.buttons === 'labels');
    const size = p.size === 'compact' ? 14 : 17;
    let html = '';
    let lastSep = true;
    for (const slot of p.slots) {
      if (slot === 'sep') { if (!lastSep) html += '<span class="nav-sep"></span>'; lastSep = true; continue; }
      const def = NAV_SLOTS[slot];
      if (!def || !def[this.ws]) continue;
      html += `<button type="button" data-nav="${slot}" title="${def.label}">${ribbonIconSvg(def.icon, size)}<span>${def.label}</span></button>`;
      lastSep = false;
    }
    this.el.innerHTML = html;
    this.refresh();
  }

  /** Mirrors on/hidden state of the targets. */
  refresh(): void {
    for (const b of Array.from(this.el.querySelectorAll<HTMLButtonElement>('button[data-nav]'))) {
      const t = this.target(b.dataset.nav as Exclude<NavSlot, 'sep'>);
      b.classList.toggle('on', Boolean(t?.classList.contains('on')));
      const hidden = !t || t.style?.display === 'none';
      const disabled = Boolean((t as HTMLButtonElement | null)?.disabled);
      // Only write on change: the shell watches `disabled` in the stage and would otherwise refresh in a loop.
      if (b.hidden !== hidden) b.hidden = hidden;
      if (b.disabled !== disabled) b.disabled = disabled;
    }
  }

  get hostElement(): HTMLElement { return this.host; }
}
