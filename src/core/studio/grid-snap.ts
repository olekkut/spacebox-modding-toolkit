// Grid snapping math for the 3D Design viewport (gizmo drags, modal grab/scale/rotate, inspector steps).
// Positions are in block units: one block spans [-0.5, +0.5] and one texel is 1/16 block.
// Zero DOM / Three.js imports.
import { getElementBounds, rotatePointDeg } from './mesh-compiler';
import { round4, type StudioElement, type V3 } from './types';

/** Grid steps offered in the viewport, as steps per block (16 = one texel, 1 = a whole block). */
export const GRID_STEP_OPTIONS = [16, 8, 4, 2, 1] as const;
export type GridStepsPerBlock = (typeof GRID_STEP_OPTIONS)[number];
export const DEFAULT_GRID_STEPS: GridStepsPerBlock = 16;
/** Rotation increment used while snapping is on. */
export const ROTATION_SNAP_DEG = 15;

const EPS = 1e-6;

export function isGridSteps(v: unknown): v is GridStepsPerBlock {
  return (GRID_STEP_OPTIONS as readonly unknown[]).includes(v);
}

/** Snapping is on when the toggle is on, unless the invert modifier (Ctrl) is held, and vice versa. */
export function isSnapActive(snapOn: boolean, invertHeld: boolean): boolean {
  return snapOn !== invertHeld;
}

/** Short label for a grid step: "1/16", "1/2", "1". */
export function gridStepLabel(steps: number): string {
  return steps === 1 ? '1' : `1/${steps}`;
}

/** Rounds a block-unit value onto the grid; `steps` null keeps it free (4 decimals). */
export function snapToGrid(v: number, steps: number | null): number {
  return steps ? round4(Math.round(v * steps) / steps) : round4(v);
}

/**
 * Turns a raw drag delta into one that puts `anchor` (usually the part's min corner) exactly on the grid.
 * Axes the drag has not moved keep a zero delta, so a part that sits off-grid on another axis stays put there.
 */
export function snapTranslationDelta(anchor: V3, raw: V3, steps: number | null): V3 {
  const out: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const d = raw[i]!;
    if (Math.abs(d) < EPS) continue;
    // No rounding of the difference itself: the caller adds it to stored coordinates, which land exactly on the grid.
    out[i] = steps ? snapToGrid(anchor[i]! + d, steps) - anchor[i]! : round4(d);
  }
  return out;
}

/**
 * Resizes bounds about their center by `scale` and snaps the moved edges to the grid.
 * Axes with a scale of 1 are left untouched; a snapped axis never collapses below one grid step.
 */
export function snapResizedBounds(min: V3, max: V3, scale: V3, steps: number | null): { min: V3; max: V3 } {
  const outMin: V3 = [min[0], min[1], min[2]];
  const outMax: V3 = [max[0], max[1], max[2]];
  const minSize = steps ? 1 / steps : 1 / 64;
  for (let i = 0; i < 3; i++) {
    const s = Math.abs(scale[i]!);
    if (Math.abs(s - 1) < EPS) continue;
    const c = (min[i]! + max[i]!) / 2;
    const half = Math.max(minSize / 2, ((max[i]! - min[i]!) / 2) * s);
    let lo = snapToGrid(c - half, steps);
    let hi = snapToGrid(c + half, steps);
    if (hi - lo < minSize - EPS) {
      // Too thin after rounding: grow away from the center by one step, keeping the low edge on the grid.
      lo = snapToGrid(c - minSize / 2, steps);
      hi = round4(lo + minSize);
    }
    outMin[i] = lo;
    outMax[i] = hi;
  }
  return { min: outMin, max: outMax };
}

/** Rounds an angle to the snap increment, or to 0.1 degree when snapping is off. */
export function snapAngleDeg(deg: number, incrementDeg: number | null): number {
  const inc = incrementDeg && incrementDeg > 0 ? incrementDeg : 0.1;
  return round4(Math.round(deg / inc) * inc);
}

/** Moves bounds edges onto the grid (min and max independently, at least one step apart). */
export function snapBoundsToGrid(min: V3, max: V3, steps: number): { min: V3; max: V3 } {
  const outMin: V3 = [0, 0, 0];
  const outMax: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const lo = snapToGrid(min[i]!, steps);
    let hi = snapToGrid(max[i]!, steps);
    if (hi - lo < 1 / steps - EPS) hi = round4(lo + 1 / steps);
    outMin[i] = lo;
    outMax[i] = hi;
  }
  return { min: outMin, max: outMax };
}

/** Minimum corner of the part's world-space bounding box (its rotated corners included). */
export function getElementWorldMin(el: StudioElement): V3 {
  const b = getElementBounds(el);
  if (!el.rotation[0] && !el.rotation[1] && !el.rotation[2]) return [b.min[0], b.min[1], b.min[2]];
  const out: V3 = [Infinity, Infinity, Infinity];
  for (let k = 0; k < 8; k++) {
    const p = rotatePointDeg(
      [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]],
      el.pivot,
      el.rotation,
    );
    for (let i = 0; i < 3; i++) out[i] = Math.min(out[i]!, p[i]!);
  }
  return [round4(out[0]), round4(out[1]), round4(out[2])];
}
