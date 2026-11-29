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

/** True for wall-mounted picture frames and signs. */
export function isFlatPanel(meta: ShapeMeta): boolean {
  const t = (meta.rawType ?? '').toLowerCase();
  return t === 'frame' || t === 'sign' || meta.blockId.startsWith('picture_frame_') || meta.blockId.startsWith('sign_');
}

export const FLAT_PANEL_DEPTH = 0.08;

/** Width x height x 0.08 for frames and signs, or null for ordinary blocks. */
export function flatPanelSize(meta: ShapeMeta): { width: number; height: number; depth: number } | null {
  if (!isFlatPanel(meta)) return null;
  const cells = blockCellSize(meta);
  const width = Number(meta.frame?.Width ?? meta.sign?.Width ?? cells.x) || 1;
  const height = Number(meta.frame?.Height ?? meta.sign?.Height ?? (meta.size ? cells.y : 1)) || 1;
  return { width: Math.max(1, width), height: Math.max(1, height), depth: FLAT_PANEL_DEPTH };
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
