// 3D Design layout: how the centre is shared between the texture editor and the 3D view, and whether the side columns
// are open or folded into labelled strips (docs/architecture/ui-modules.md, section 3.4).
//
// - Balanced (default): the texture editor keeps its share of the centre (half, until the divider is dragged) when the
//   window or the side columns change size, so neither view gets squeezed to a strip.
// - Classic: the texture editor keeps its width in pixels, as before.
// - Each side column is open, folded, or automatic: on narrow windows the left column folds first (below
//   COLLAPSE_BELOW_PX.left), then the right one, which holds the parts list and palette (below COLLAPSE_BELOW_PX.right).

export type CenterMode = 'balanced' | 'classic';
export type SideMode = 'auto' | 'open' | 'folded';

export interface StudioLayoutPrefs {
  center: CenterMode;
  /** Texture editor's share of the centre in Balanced mode. */
  uvShare: number;
  left: SideMode;
  right: SideMode;
}

export const DEFAULT_STUDIO_LAYOUT: Readonly<StudioLayoutPrefs> = Object.freeze({
  center: 'balanced',
  uvShare: 0.5,
  left: 'auto',
  right: 'auto',
});

export const STUDIO_LAYOUT_STORAGE_KEY = 'sbx.studio.layout.v1';
/** Side columns set to automatic fold when the workspace is narrower than this. */
export const COLLAPSE_BELOW_PX = Object.freeze({ left: 1100, right: 900 });
/** Width of a folded side column. */
export const STRIP_PX = 28;
/** Neither the texture editor nor the 3D view is made narrower than this by the Balanced share. */
export const MIN_VIEW_PX = 240;

const MIN_SHARE = 0.2;
const MAX_SHARE = 0.8;

export function clampShare(v: number): number {
  return Number.isFinite(v) ? Math.min(MAX_SHARE, Math.max(MIN_SHARE, v)) : DEFAULT_STUDIO_LAYOUT.uvShare;
}

export function normalizeStudioLayout(raw: unknown): StudioLayoutPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<StudioLayoutPrefs>;
  const side = (v: unknown): SideMode => (v === 'open' || v === 'folded' ? v : 'auto');
  return {
    center: r.center === 'classic' ? 'classic' : 'balanced',
    uvShare: clampShare(typeof r.uvShare === 'number' ? r.uvShare : DEFAULT_STUDIO_LAYOUT.uvShare),
    left: side(r.left),
    right: side(r.right),
  };
}

interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function storage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadStudioLayout(store: StorageLike | null = storage()): StudioLayoutPrefs {
  try {
    const raw = store?.getItem(STUDIO_LAYOUT_STORAGE_KEY);
    return normalizeStudioLayout(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_STUDIO_LAYOUT };
  }
}

export function saveStudioLayout(prefs: StudioLayoutPrefs, store: StorageLike | null = storage()): void {
  try {
    store?.setItem(STUDIO_LAYOUT_STORAGE_KEY, JSON.stringify(normalizeStudioLayout(prefs)));
  } catch {
    /* storage full or unavailable: the layout still applies for this session */
  }
}

/** Whether a side column is folded at this workspace width. */
export function isFolded(mode: SideMode, workspaceWidth: number, side: 'left' | 'right'): boolean {
  if (mode === 'auto') return workspaceWidth > 0 && workspaceWidth < COLLAPSE_BELOW_PX[side];
  return mode === 'folded';
}

/**
 * Width of the texture editor for a centre `centerPx` wide in Balanced mode: `share` of it, but leaving both views at
 * least MIN_VIEW_PX when there is room for that.
 */
export function balancedUvWidth(centerPx: number, share: number): number {
  const want = Math.round(centerPx * clampShare(share));
  if (centerPx < MIN_VIEW_PX * 2) return Math.max(0, Math.round(centerPx / 2));
  return Math.min(centerPx - MIN_VIEW_PX, Math.max(MIN_VIEW_PX, want));
}

const SIDE_LABELS = { left: 'Blocks · Transform', right: 'Parts · Block · Palette · Textures' } as const;

/** Applies the layout to the 3D Design columns and keeps it applied as the window changes size. */
export class StudioLayoutController {
  prefs: StudioLayoutPrefs;
  private readonly cols: { left: HTMLElement | null; uv: HTMLElement | null; right: HTMLElement | null };
  private ro: ResizeObserver | null = null;
  private mo: MutationObserver | null = null;
  private raf = 0;
  private readonly offs: Array<() => void> = [];

  /** `onApplied` runs after every change (resize the 3D view, relight the ribbon). */
  constructor(private readonly main: HTMLElement, private readonly onApplied: () => void) {
    this.prefs = loadStudioLayout();
    const cols = Array.from(main.querySelectorAll<HTMLElement>(':scope > .st-col'));
    this.cols = { left: cols[0] ?? null, uv: cols.length > 2 ? cols[1]! : null, right: cols.length > 1 ? cols[cols.length - 1]! : null };
    for (const side of ['left', 'right'] as const) {
      const col = this.cols[side];
      if (!col) continue;
      col.classList.add(`st-side-${side}`);
      if (col.querySelector(':scope > .st-side-strip')) continue;
      const strip = main.ownerDocument.createElement('button');
      strip.type = 'button';
      strip.className = 'st-side-strip';
      strip.dataset.side = side;
      strip.title = `Show the ${side} panels`;
      strip.textContent = SIDE_LABELS[side];
      const onStrip = () => this.setSide(side, 'open');
      strip.addEventListener('click', onStrip);
      col.insertBefore(strip, col.firstChild);
      this.offs.push(() => {
        strip.removeEventListener('click', onStrip);
        strip.remove();
      });
    }
    // Dragging the divider between the texture editor and the 3D view sets the Balanced share;
    // double-clicking it goes back to half and half.
    const onUp = (e: Event) => {
      if ((e.target as HTMLElement | null)?.closest?.('.ui-splitter[data-splitter-id="studio-col2"]')) this.recordShare();
    };
    const onDbl = (e: Event) => {
      if ((e.target as HTMLElement | null)?.closest?.('.ui-splitter[data-splitter-id="studio-col2"]')) {
        setTimeout(() => this.setShare(DEFAULT_STUDIO_LAYOUT.uvShare), 0);
      }
    };
    main.addEventListener('pointerup', onUp);
    main.addEventListener('dblclick', onDbl);
    this.offs.push(() => {
      main.removeEventListener('pointerup', onUp);
      main.removeEventListener('dblclick', onDbl);
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.queueApply());
      this.ro.observe(main);
    }
    // Switching between 2D, Split and 3D (or hiding the UV pane) changes the centre: lay it out again.
    if (typeof MutationObserver !== 'undefined') {
      this.mo = new MutationObserver(() => this.queueApply());
      this.mo.observe(main, { attributes: true, attributeFilter: ['class'] });
    }
    this.apply();
  }

  isFolded(side: 'left' | 'right'): boolean {
    return isFolded(this.prefs[side], this.main.clientWidth, side);
  }

  setCenter(center: CenterMode): void {
    this.update({ center });
  }

  /** Opens a folded column or folds an open one. */
  toggleSide(side: 'left' | 'right'): void {
    this.setSide(side, this.isFolded(side) ? 'open' : 'folded');
  }

  setSide(side: 'left' | 'right', mode: SideMode): void {
    this.update({ [side]: mode } as Partial<StudioLayoutPrefs>);
  }

  /** Applies a layout preset (a plugin's, for example): only the settings it names change. */
  applyPreset(preset: Partial<StudioLayoutPrefs>): void {
    const patch: Partial<StudioLayoutPrefs> = {};
    if (preset.center !== undefined) patch.center = preset.center;
    if (preset.uvShare !== undefined) patch.uvShare = clampShare(preset.uvShare);
    if (preset.left !== undefined) patch.left = preset.left;
    if (preset.right !== undefined) patch.right = preset.right;
    this.update(patch);
  }

  setShare(share: number): void {
    this.update({ uvShare: clampShare(share) });
  }

  private update(patch: Partial<StudioLayoutPrefs>): void {
    this.prefs = normalizeStudioLayout({ ...this.prefs, ...patch });
    saveStudioLayout(this.prefs);
    this.apply();
  }

  /** Reads the texture editor's share after the divider was dragged. */
  private recordShare(): void {
    if (this.prefs.center !== 'balanced' || !this.cols.uv) return;
    const center = this.centerWidth();
    const track = parseFloat((getComputedStyle(this.main).gridTemplateColumns || '').split(' ')[1] ?? '');
    const uv = Number.isFinite(track) ? track : this.cols.uv.getBoundingClientRect().width;
    if (center > 0 && uv > 0) this.setShare(uv / center);
  }

  private centerWidth(): number {
    // The grid's own tracks are exact; the column boxes are a few pixels narrower than theirs (margins).
    const tracks = (getComputedStyle(this.main).gridTemplateColumns || '').split(' ').map(parseFloat);
    if (tracks.length === 4 && tracks.every(Number.isFinite)) return tracks[1]! + tracks[2]!;
    const w = (el: HTMLElement | null) => (el ? el.getBoundingClientRect().width : 0);
    return Math.max(0, this.main.clientWidth - w(this.cols.left) - w(this.cols.right));
  }

  private queueApply(): void {
    if (this.raf) return;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f: () => void) => setTimeout(f, 16) as unknown as number;
    this.raf = raf(() => {
      this.raf = 0;
      this.apply();
    });
  }

  apply(): void {
    const m = this.main;
    const width = m.clientWidth;
    m.classList.toggle('side-folded-left', isFolded(this.prefs.left, width, 'left'));
    m.classList.toggle('side-folded-right', isFolded(this.prefs.right, width, 'right'));
    m.classList.toggle('layout-balanced', this.prefs.center === 'balanced');
    const centerShown = !m.classList.contains('layout-2d') && !m.classList.contains('layout-3d') && !m.classList.contains('uv-hidden');
    if (this.prefs.center === 'balanced' && centerShown && this.cols.uv) {
      const uv = balancedUvWidth(this.centerWidth(), this.prefs.uvShare);
      if (uv > 0) m.style.setProperty('--st-col2-w', `${uv}px`);
    }
    this.onApplied();
  }

  dispose(): void {
    this.ro?.disconnect();
    this.ro = null;
    this.mo?.disconnect();
    this.mo = null;
    for (const off of this.offs.splice(0)) off();
  }
}
