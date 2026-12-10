// "Stick to surface": a new part waits for one click on a face and is placed flush on it.
import type { V3 } from '../../core/model-studio';
import type { StudioContext } from './studio-state-and-shell';

const KEY = 'sbx.studio.stickToSurface.v1';
const PENDING = new WeakMap<StudioContext, string>();

export function loadStickToSurface(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function saveStickToSurface(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage unavailable */ }
}

let stickOn = loadStickToSurface();

export function isStickToSurface(): boolean {
  return stickOn;
}

export function setStickToSurface(on: boolean): void {
  stickOn = on;
  saveStickToSurface(on);
}

/** The part waiting to be placed, if any. */
export function pendingPlacement(ctx: StudioContext): string | null {
  return PENDING.get(ctx) ?? null;
}

export function setPendingPlacement(ctx: StudioContext, id: string | null): void {
  if (id) PENDING.set(ctx, id);
  else PENDING.delete(ctx);
  const canvas = (ctx as { renderer?: { domElement?: HTMLElement } }).renderer?.domElement;
  if (canvas?.style) canvas.style.cursor = id ? 'copy' : '';
}

/**
 * Centre for a part of `size` resting against a face: `axis` is the face normal's axis and
 * `sign` its direction. Along the face the part is centred on `point`, with its min edge
 * moved onto the grid when `steps` (grid steps per block) is given.
 */
export function surfacePlacementCenter(point: V3, axis: 0 | 1 | 2, sign: 1 | -1, size: V3, steps: number | null): V3 {
  const c: V3 = [0, 0, 0];
  for (let j = 0; j < 3; j++) {
    if (j === axis) {
      c[j] = point[j]! + (sign * size[j]!) / 2;
    } else {
      let min = point[j]! - size[j]! / 2;
      if (steps) min = Math.round(min * steps) / steps;
      c[j] = min + size[j]! / 2;
    }
  }
  return c;
}

/** The dominant axis and direction of a face normal. */
export function normalAxis(n: { x: number; y: number; z: number }): { axis: 0 | 1 | 2; sign: 1 | -1 } {
  const a = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
  const axis = (a[0]! >= a[1]! && a[0]! >= a[2]! ? 0 : a[1]! >= a[2]! ? 1 : 2) as 0 | 1 | 2;
  const v = axis === 0 ? n.x : axis === 1 ? n.y : n.z;
  return { axis, sign: v < 0 ? -1 : 1 };
}
