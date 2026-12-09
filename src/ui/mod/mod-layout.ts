// Mod IDE layout (docs/architecture/ui-modules.md, Mod IDE step 4): the section list on the left is open, folded or
// automatic, like the side columns of 3D Design. Folded, it is a narrow column of section icons (the names show as
// tooltips); automatic folds it on narrow windows. The choice is saved in `sbx.mod.layout.v1`.

export type NavMode = 'auto' | 'open' | 'folded';

export interface ModLayoutPrefs {
  nav: NavMode;
}

export const DEFAULT_MOD_LAYOUT: Readonly<ModLayoutPrefs> = Object.freeze({ nav: 'auto' });
export const MOD_LAYOUT_STORAGE_KEY = 'sbx.mod.layout.v1';
/** Automatic folds the section list when the Mod IDE is narrower than this. */
export const NAV_FOLD_BELOW_PX = 900;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function storage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function normalizeModLayout(raw: unknown): ModLayoutPrefs {
  const nav = (raw as { nav?: unknown } | null)?.nav;
  return { nav: nav === 'open' || nav === 'folded' ? nav : 'auto' };
}

export function loadModLayout(store: StorageLike | null = storage()): ModLayoutPrefs {
  try {
    const raw = store?.getItem(MOD_LAYOUT_STORAGE_KEY);
    return normalizeModLayout(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_MOD_LAYOUT };
  }
}

export function saveModLayout(prefs: ModLayoutPrefs, store: StorageLike | null = storage()): void {
  try {
    store?.setItem(MOD_LAYOUT_STORAGE_KEY, JSON.stringify(normalizeModLayout(prefs)));
  } catch {
    /* storage full or blocked: the choice lasts for this session */
  }
}

/** Whether the section list is folded for `mode` in a Mod IDE `width` px wide (0: not laid out yet). */
export function isNavFolded(mode: NavMode, width: number): boolean {
  if (mode === 'auto') return width > 0 && width < NAV_FOLD_BELOW_PX;
  return mode === 'folded';
}

/** Applies the layout to the Mod IDE's DOM (`root` holds `.mh-body` and `#mh-nav`) and keeps it applied on resize. */
export class ModLayoutController {
  prefs: ModLayoutPrefs;
  private ro: ResizeObserver | null = null;
  private listeners = new Set<() => void>();

  constructor(private readonly root: HTMLElement, private readonly store: StorageLike | null = storage()) {
    this.prefs = loadModLayout(store);
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.apply());
      this.ro.observe(root);
    }
    this.apply();
  }

  isNavFolded(): boolean {
    return isNavFolded(this.prefs.nav, this.root.clientWidth || 0);
  }

  setNav(mode: NavMode): void {
    this.prefs = { ...this.prefs, nav: mode };
    saveModLayout(this.prefs, this.store);
    this.apply();
  }

  /** Folds an open list and opens a folded one (the choice then stays until changed again). */
  toggleNav(): void {
    this.setNav(this.isNavFolded() ? 'open' : 'folded');
  }

  /** Runs `fn` after the layout changes. Returns the remover. */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  apply(): void {
    const body = this.root.querySelector<HTMLElement>('.mh-body');
    if (!body) return;
    const folded = this.isNavFolded();
    const was = body.classList.contains('nav-folded');
    body.classList.toggle('nav-folded', folded);
    // Folded, the names are only in the tooltips.
    this.root.querySelectorAll<HTMLElement>('#mh-nav button[data-sec]').forEach((btn) => {
      const name = btn.dataset.label ?? btn.querySelector('span')?.textContent?.trim() ?? '';
      if (folded) btn.setAttribute('title', name);
      else if (btn.getAttribute('title') === name) btn.removeAttribute('title');
    });
    if (was !== folded) for (const fn of this.listeners) fn();
  }

  dispose(): void {
    this.ro?.disconnect();
    this.ro = null;
    this.listeners.clear();
  }
}
