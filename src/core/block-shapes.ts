// Pure helpers for how special blocks are shaped and shaded in previews (no DOM, no Three.js).

export interface ShapeMeta {
  blockId: string;
  /** Original `Type` string from the block JSON (e.g. "frame", "sign", "door"). */
  rawType?: string;
  category?: string;
  isTransparent?: boolean;
  size?: { x?: number; y?: number; z?: number } | { X?: number; Y?: number; Z?: number };
  frame?: { Width?: number; Height?: number };
  sign?: { Width?: number; Height?: number };
  /** `.obj` model text or name; blocks with their own model are never glass panes. */
  modelObj?: string;
  model?: string;
  /** `Model` stem as the project stores it; the built-in `sign_plate` model is a thin plate. */
  modelName?: string;
}

/** Block size in cells; reads both `{x,y,z}` (game files) and `{X,Y,Z}` (older editor state). Defaults to 1x1x1. */
export function blockCellSize(meta: Pick<ShapeMeta, 'size'>): { x: number; y: number; z: number } {
  const s = (meta.size ?? {}) as Record<string, number | undefined>;
  const n = (a: unknown, b: unknown) => {
    const v = Number(a ?? b ?? 1);
    return Number.isFinite(v) && v >= 1 ? Math.round(v) : 1;
  };
  return { x: n(s.x, s.X), y: n(s.y, s.Y), z: n(s.z, s.Z) };
}

/** Wall shapes the game builds in, with no model file: `Model` stems and block `Type`s. */
const PLATE_MODELS = new Set(['sign_plate']);
const PANEL_TYPES = new Set(['frame', 'sign', 'neonsign', 'charger']);

/** True for wall-mounted picture frames, signs, neon signs, chargers and `sign_plate` models such as the ladder. */
export function isFlatPanel(meta: ShapeMeta): boolean {
  const t = (meta.rawType ?? '').toLowerCase();
  const model = (meta.model ?? meta.modelName ?? '').toLowerCase();
  return PANEL_TYPES.has(t) || PLATE_MODELS.has(model) || meta.blockId.startsWith('picture_frame_') || meta.blockId.startsWith('sign_');
}

export const FLAT_PANEL_DEPTH = 0.08;
/** A wall charger is a box mounted on the wall, deeper than a sign. */
export const CHARGER_DEPTH = 0.25;

/** Width x height x depth for frames, signs and other wall panels, or null for ordinary blocks. */
export function flatPanelSize(meta: ShapeMeta): { width: number; height: number; depth: number } | null {
  if (!isFlatPanel(meta)) return null;
  const t = (meta.rawType ?? '').toLowerCase();
  const cells = blockCellSize(meta);
  // Neon signs are always one block wide.
  const width = t === 'neonsign' ? 1 : Number(meta.frame?.Width ?? meta.sign?.Width ?? cells.x) || 1;
  const height = Number(meta.frame?.Height ?? meta.sign?.Height ?? (meta.size ? cells.y : 1)) || 1;
  return { width: Math.max(1, width), height: Math.max(1, height), depth: t === 'charger' ? CHARGER_DEPTH : FLAT_PANEL_DEPTH };
}

/** Windows and barriers are rendered see-through. */
export function isGlassBlock(meta: ShapeMeta): boolean {
  const cat = (meta.category ?? '').toLowerCase();
  if (cat === 'windows' || meta.blockId === 'barrier') return true;
  // `IsTransparent` on a block with its own .obj model only stops the engine from culling neighbour faces;
  // the model itself is opaque geometry and must keep writing depth.
  if (hasCustomModel(meta)) return false;
  return meta.isTransparent === true;
}

/** Does the block render its own model (an `.obj` or a named `Model`) instead of a plain cube? */
export function hasCustomModel(meta: Pick<ShapeMeta, 'modelObj' | 'model'>): boolean {
  return Boolean((meta.modelObj && meta.modelObj.trim()) || (meta.model && meta.model.trim()));
}

/**
 * Makes the interior pane of an opaque glass texture translucent while keeping the border frame opaque.
 * Only touches fully opaque, darkish interior pixels; textures that already carry alpha are returned unchanged.
 * Returns a new RGBA buffer.
 */
export function makeGlassTranslucent(rgba: Uint8Array, width: number, height: number, paneAlpha = 90): Uint8Array {
  const out = rgba.slice();
  let hasAlpha = false;
  for (let i = 3; i < out.length; i += 4) {
    if (out[i]! < 255) { hasAlpha = true; break; }
  }
  if (hasAlpha) return out;
  const border = Math.max(2, Math.round(Math.min(width, height) * 0.12));
  for (let y = border; y < height - border; y++) {
    for (let x = border; x < width - border; x++) {
      const i = (y * width + x) * 4;
      const luma = 0.299 * out[i]! + 0.587 * out[i + 1]! + 0.114 * out[i + 2]!;
      if (luma < 150) out[i + 3] = paneAlpha;
    }
  }
  return out;
}

export type DoorDirection = 'Up' | 'Down' | 'Left' | 'Right' | 'Forward' | 'Back';

/**
 * Unit vector a door slides along. Directions are relative to the block's FrontDirection (a left-handed frame:
 * Right = up x front), so with the default front (0,0,1) Right is +X and Left is -X.
 */
export function doorMoveVector(dir: string, front: { x: number; y: number; z: number } = { x: 0, y: 0, z: 1 }): [number, number, number] {
  const len = Math.hypot(front.x, front.y, front.z) || 1;
  const f: [number, number, number] = [front.x / len, front.y / len, front.z / len];
  // right = cross(up, front) with up = (0, 1, 0)
  let r: [number, number, number] = [f[2], 0, -f[0]];
  const rl = Math.hypot(r[0], r[1], r[2]);
  r = rl < 1e-6 ? [1, 0, 0] : [r[0] / rl, 0, r[2] / rl];
  switch (dir) {
    case 'Up': return [0, 1, 0];
    case 'Down': return [0, -1, 0];
    case 'Left': return [-r[0], 0, -r[2]];
    case 'Forward': return f;
    case 'Back': return [-f[0], -f[1], -f[2]];
    case 'Right':
    default: return r;
  }
}

/** How far a door travels to be fully open: its extent along the move axis, in blocks. */
export function doorTravel(size: { x: number; y: number; z: number }, vec: readonly [number, number, number]): number {
  const t = Math.abs(vec[0]) * size.x + Math.abs(vec[1]) * size.y + Math.abs(vec[2]) * size.z;
  return Math.max(1, Math.round(t * 1000) / 1000);
}

/** Box faces named like the editor: +Z south, -Z north, +X east, -X west, +Y up, -Y down. */
export type ObjBoxFace = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';

export interface ObjSingleBox {
  min: [number, number, number];
  max: [number, number, number];
  /** Per face, the part of that face's texture the model samples, as [u0, v0, u1, v1] with v up (0..1). */
  uv: Partial<Record<ObjBoxFace, [number, number, number, number]>>;
}

/**
 * Reads an `.obj` that is one axis-aligned box (a bed, a wall torch) and returns its bounds and each face's UV rect.
 * The game textures such a model like a block: each face shows the texture named for its direction in `Textures`.
 * Returns null for any other shape.
 */
export function objSingleBox(objText: string): ObjSingleBox | null {
  const pos: number[][] = [];
  const tex: number[][] = [];
  const faces: Array<Array<[number, number]>> = [];
  for (const raw of objText.split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/);
    if (t[0] === 'v') pos.push(t.slice(1, 4).map(Number));
    else if (t[0] === 'vt') tex.push(t.slice(1, 3).map(Number));
    else if (t[0] === 'f') {
      faces.push(t.slice(1).map((tok) => {
        const [a, b] = tok.split('/');
        const fix = (n: number, len: number) => (n < 0 ? len + n : n - 1);
        return [fix(Number(a), pos.length), b ? fix(Number(b), tex.length) : -1];
      }));
    }
  }
  if (pos.length < 8 || faces.length < 6 || pos.some((p) => p.length < 3 || p.some((n) => !Number.isFinite(n)))) return null;
  const min = [0, 1, 2].map((i) => Math.min(...pos.map((p) => p[i]!))) as [number, number, number];
  const max = [0, 1, 2].map((i) => Math.max(...pos.map((p) => p[i]!))) as [number, number, number];
  const eps = 1e-4;
  if ([0, 1, 2].some((i) => max[i]! - min[i]! < eps)) return null;
  const onCorner = (p: number[]) => [0, 1, 2].every((i) => Math.abs(p[i]! - min[i]!) < eps || Math.abs(p[i]! - max[i]!) < eps);
  if (!pos.every(onCorner)) return null;
  const names: Array<[ObjBoxFace, ObjBoxFace]> = [['west', 'east'], ['down', 'up'], ['north', 'south']];
  const uv: ObjSingleBox['uv'] = {};
  const seen = new Set<ObjBoxFace>();
  for (const f of faces) {
    if (f.some(([vi]) => !pos[vi])) return null;
    const axis = [0, 1, 2].find((i) => f.every(([vi]) => Math.abs(pos[vi]![i]! - pos[f[0]![0]]![i]!) < eps));
    if (axis === undefined) return null;
    const side = Math.abs(pos[f[0]![0]]![axis]! - max[axis]!) < eps ? 1 : 0;
    const name = names[axis]![side]!;
    seen.add(name);
    const uvs = f.map(([, ti]) => tex[ti]).filter((v): v is number[] => Boolean(v));
    if (!uvs.length) continue;
    const r: [number, number, number, number] = [
      Math.min(...uvs.map((v) => v[0]!)), Math.min(...uvs.map((v) => v[1]!)),
      Math.max(...uvs.map((v) => v[0]!)), Math.max(...uvs.map((v) => v[1]!)),
    ];
    const prev = uv[name];
    uv[name] = prev ? [Math.min(prev[0], r[0]), Math.min(prev[1], r[1]), Math.max(prev[2], r[2]), Math.max(prev[3], r[3])] : r;
  }
  return seen.size === 6 ? { min, max, uv } : null;
}
