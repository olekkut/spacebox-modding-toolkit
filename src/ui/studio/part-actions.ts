// One-click part edits (centre, floor, snap to grid, pivot, rotation, mirror), shared by the Transform window's
// buttons and the ribbon commands. Pure geometry on one part; the caller records undo and redraws.

import {
  bakeElementRotation,
  getElementBounds,
  getElementWorldCenter,
  mirrorElementAxis,
  setElementPivot,
  setElementPosition,
  setElementSize,
  snapBoundsToGrid,
  translateElementBy,
  type StudioElement,
} from '../../core/model-studio';

export const PART_ACTIONS = [
  'center-xz', 'floor-y', 'snap-px', 'piv-center', 'piv-origin',
  'rot-90y', 'rot-zero', 'rot-bake', 'mirror-x', 'mirror-y', 'mirror-z',
] as const;
export type PartAction = (typeof PART_ACTIONS)[number];

export function isPartAction(v: string): v is PartAction {
  return (PART_ACTIONS as readonly string[]).includes(v);
}

/** Applies `act` to `el`. `gridSteps`: grid cells per block, for snap-px. */
export function applyPartAction(el: StudioElement, act: PartAction, gridSteps: number): void {
  const b = getElementBounds(el);
  switch (act) {
    case 'center-xz': setElementPosition(el, [0, b.center[1], 0]); break;
    case 'floor-y': translateElementBy(el, [0, -0.5 - b.min[1], 0]); break;
    case 'snap-px': {
      const g = snapBoundsToGrid(b.min, b.max, gridSteps);
      setElementSize(el, [g.max[0] - g.min[0], g.max[1] - g.min[1], g.max[2] - g.min[2]]);
      setElementPosition(el, [(g.min[0] + g.max[0]) / 2, (g.min[1] + g.max[1]) / 2, (g.min[2] + g.max[2]) / 2]);
      break;
    }
    case 'piv-center': setElementPivot(el, getElementWorldCenter(el), true); break;
    case 'piv-origin': setElementPivot(el, [0, 0, 0], true); break;
    case 'rot-90y': el.rotation[1] = (el.rotation[1] + 90) % 360; break;
    case 'rot-zero': el.rotation = [0, 0, 0]; break;
    case 'rot-bake': bakeElementRotation(el); break;
    case 'mirror-x': mirrorElementAxis(el, 'x'); break;
    case 'mirror-y': mirrorElementAxis(el, 'y'); break;
    case 'mirror-z': mirrorElementAxis(el, 'z'); break;
  }
}
