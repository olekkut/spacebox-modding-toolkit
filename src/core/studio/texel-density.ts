// Pixels per block on box faces, and the model's typical density (area-weighted median).
// Spacebox textures can be 16 or 32 px per block, so the reference comes from the model.
import type { StudioBox, StudioElement, StudioFaceName } from './types';

export interface FaceDensity {
  face: StudioFaceName;
  /** Pixels per block across the face's width and height. */
  u: number;
  v: number;
  /** Face area in blocks², used to weight the reference density. */
  area: number;
}

const FACE_AXES: Record<StudioFaceName, [0 | 1 | 2, 0 | 1 | 2]> = {
  north: [0, 1], south: [0, 1], east: [2, 1], west: [2, 1], up: [0, 2], down: [0, 2],
};

/** Faces narrower than this (2 texels) are edges of thin panels; their density does not show. */
const MIN_FACE_BLOCKS = 2 / 16;

export function boxFaceDensities(el: StudioBox): FaceDensity[] {
  // Box UV lays out the whole net at one density, so it cannot drift per face.
  if (el.uvMode === 'box') return [];
  const size = [Math.abs(el.to[0] - el.from[0]), Math.abs(el.to[1] - el.from[1]), Math.abs(el.to[2] - el.from[2])];
  const out: FaceDensity[] = [];
  for (const face of Object.keys(FACE_AXES) as StudioFaceName[]) {
    const f = el.faces[face];
    if (!f || f.hidden) continue;
    const [a, b] = FACE_AXES[face];
    const wb = size[a]!;
    const hb = size[b]!;
    if (wb < MIN_FACE_BLOCKS - 1e-6 || hb < MIN_FACE_BLOCKS - 1e-6) continue;
    let w = Math.abs(f.uv[2] - f.uv[0]);
    let h = Math.abs(f.uv[3] - f.uv[1]);
    if (w < 1e-6 || h < 1e-6) continue;
    if (f.rotation === 90 || f.rotation === 270) [w, h] = [h, w];
    const rep = f.repeat ?? [1, 1];
    out.push({ face, u: (w * rep[0]) / wb, v: (h * rep[1]) / hb, area: wb * hb });
  }
  return out;
}

/** Area-weighted median px per block over the visible box faces, or null when there are none. */
export function referenceDensity(elements: readonly StudioElement[]): number | null {
  const all = elements
    .filter((e): e is StudioBox => e.kind === 'box' && e.visible !== false)
    .flatMap((el) => boxFaceDensities(el).map((d) => ({ density: (d.u + d.v) / 2, area: d.area })))
    .sort((x, y) => x.density - y.density);
  const total = all.reduce((sum, d) => sum + d.area, 0);
  if (!all.length || total <= 0) return null;
  let acc = 0;
  for (const d of all) {
    acc += d.area;
    if (acc >= total / 2) return d.density;
  }
  return all[all.length - 1]!.density;
}
