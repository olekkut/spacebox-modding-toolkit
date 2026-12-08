// Texel density check for box parts: pixels per block on each face, compared with the
// model's typical density (the median over all visible box faces). Spacebox textures can
// be 16 or 32 px per block, so the reference comes from the model, not a fixed number.
import type { StudioBox, StudioElement, StudioFaceName, StudioProject } from '../../core/model-studio';

export interface FaceDensity {
  face: StudioFaceName;
  /** Pixels per block across the face's width and height. */
  u: number;
  v: number;
  /** Face area in blocks², used to weight the model's reference density. */
  area: number;
}

const FACE_AXES: Record<StudioFaceName, [0 | 1 | 2, 0 | 1 | 2]> = {
  north: [0, 1], south: [0, 1], east: [2, 1], west: [2, 1], up: [0, 2], down: [0, 2],
};

/** How far a face may differ from the reference before it is reported. */
const OFF_RATIO = 1.5;
/** How unequal a face's width and height densities may be before it counts as stretched. */
const STRETCH_RATIO = 1.25;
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

const boxes = (project: StudioProject): StudioBox[] =>
  project.elements.filter((e): e is StudioBox => e.kind === 'box' && e.visible !== false);

/** Area-weighted median px per block over every visible box face, or null when there are none. */
export function referenceDensity(project: StudioProject): number | null {
  const all = boxes(project)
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

const fmt = (n: number): string => String(Math.round(n * 10) / 10);

/** A one-line warning for the part, or '' when its faces match the reference. */
export function texelDensityWarning(el: StudioElement, reference: number | null): string {
  if (el.kind !== 'box' || !reference) return '';
  const off: string[] = [];
  const stretched: string[] = [];
  for (const d of boxFaceDensities(el)) {
    if (Math.max(d.u, d.v) / Math.min(d.u, d.v) > STRETCH_RATIO) stretched.push(`${d.face} ${fmt(d.u)}×${fmt(d.v)}`);
    else {
      const mean = (d.u + d.v) / 2;
      const r = mean / reference;
      if (r > OFF_RATIO || r < 1 / OFF_RATIO) off.push(`${d.face} ${fmt(mean)}`);
    }
  }
  const parts: string[] = [];
  if (off.length) parts.push(`${off.join(', ')} px/block (model: ${fmt(reference)})`);
  if (stretched.length) parts.push(`stretched: ${stretched.join(', ')}`);
  return parts.join(' · ');
}
