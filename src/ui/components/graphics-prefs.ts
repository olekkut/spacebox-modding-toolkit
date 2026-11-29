// Graphics preferences (Preferences > Graphics): a preset, the default cylinder resolution for new parts in 3D Design,
// anti-aliasing and supersampling. Supersampling changes the pixel ratio of every live 3D renderer at once.
// Anti-aliasing is a WebGL context option, so it applies to viewports created after the change (a reload updates
// the open ones); browsers pick the MSAA sample count themselves, the level is stored as the requested maximum.

export type GraphicsPreset = 'performance' | 'quality' | 'custom';

export interface GraphicsPrefs {
  preset: GraphicsPreset;
  /** Segments of new cylinder parts in 3D Design. */
  cylinderSegments: 8 | 16 | 32 | 64;
  /** Requested MSAA level; 0 turns it off. */
  antialias: 0 | 2 | 4 | 8;
  /** Render scale on top of the screen's pixel ratio. */
  supersampling: 1 | 1.5 | 2;
}

export const DEFAULT_GRAPHICS_PREFS: GraphicsPrefs = { preset: 'custom', cylinderSegments: 16, antialias: 4, supersampling: 1 };

export const GRAPHICS_PRESETS: Record<Exclude<GraphicsPreset, 'custom'>, Omit<GraphicsPrefs, 'preset'>> = {
  performance: { cylinderSegments: 8, antialias: 0, supersampling: 1 },
  quality: { cylinderSegments: 32, antialias: 8, supersampling: 2 },
};

const KEY = 'sbx.graphics.v1';

/** Applies a preset's values (custom keeps the current ones). */
export function withPreset(p: GraphicsPrefs, preset: GraphicsPreset): GraphicsPrefs {
  return preset === 'custom' ? { ...p, preset } : { preset, ...GRAPHICS_PRESETS[preset] };
}

/** The preset a set of values matches, or custom. */
export function presetFor(p: Omit<GraphicsPrefs, 'preset'>): GraphicsPreset {
  for (const [k, v] of Object.entries(GRAPHICS_PRESETS) as Array<[Exclude<GraphicsPreset, 'custom'>, Omit<GraphicsPrefs, 'preset'>]>) {
    if (v.cylinderSegments === p.cylinderSegments && v.antialias === p.antialias && v.supersampling === p.supersampling) return k;
  }
  return 'custom';
}

let current: GraphicsPrefs | null = null;

export function loadGraphicsPrefs(): GraphicsPrefs {
  if (current) return { ...current };
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    current = raw ? { ...DEFAULT_GRAPHICS_PREFS, ...(JSON.parse(raw) as Partial<GraphicsPrefs>) } : { ...DEFAULT_GRAPHICS_PREFS };
  } catch { current = { ...DEFAULT_GRAPHICS_PREFS }; }
  return { ...current };
}

/** Pixel ratio for 3D viewports: the screen's (capped at 2) times supersampling, at most 4. */
export function graphicsPixelRatio(p: GraphicsPrefs = loadGraphicsPrefs()): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return Math.min(4, Math.min(dpr, 2) * p.supersampling);
}

/** WebGLRenderer constructor flag for anti-aliasing. */
export function graphicsAntialias(p: GraphicsPrefs = loadGraphicsPrefs()): boolean {
  return p.antialias > 0;
}

interface PixelRatioTarget { setPixelRatio(r: number): void }
const renderers = new Set<WeakRef<PixelRatioTarget>>();

/** Registers a renderer so supersampling changes reach it; sets its pixel ratio now. */
export function trackRenderer<T extends PixelRatioTarget>(r: T): T {
  r.setPixelRatio(graphicsPixelRatio());
  renderers.add(new WeakRef(r));
  return r;
}

/** Saves the preferences and updates every live renderer's pixel ratio. */
export function saveGraphicsPrefs(p: GraphicsPrefs): void {
  current = { ...p };
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
  const ratio = graphicsPixelRatio(p);
  for (const ref of Array.from(renderers)) {
    const r = ref.deref();
    if (!r) { renderers.delete(ref); continue; }
    try { r.setPixelRatio(ratio); } catch { renderers.delete(ref); }
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('resize'));
}
