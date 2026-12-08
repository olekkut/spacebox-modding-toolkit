import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRID_STEPS,
  GRID_STEP_OPTIONS,
  ROTATION_SNAP_DEG,
  createBoxElement,
  getElementWorldMin,
  gridStepLabel,
  isGridSteps,
  isSnapActive,
  snapAngleDeg,
  snapBoundsToGrid,
  snapResizedBounds,
  snapToGrid,
  snapTranslationDelta,
  translateElementBy,
  type V3,
} from '../src/core/model-studio';

const px = (n: number) => n / 16;

describe('grid snap settings', () => {
  it('defaults to one texel and offers 1/16 to 1 block', () => {
    expect(DEFAULT_GRID_STEPS).toBe(16);
    expect([...GRID_STEP_OPTIONS]).toEqual([16, 8, 4, 2, 1]);
    expect(isGridSteps(4)).toBe(true);
    expect(isGridSteps(32)).toBe(false);
    expect(isGridSteps('16')).toBe(false);
    expect(gridStepLabel(16)).toBe('1/16');
    expect(gridStepLabel(1)).toBe('1');
  });

  it('Ctrl inverts the toggle', () => {
    expect(isSnapActive(true, false)).toBe(true);
    expect(isSnapActive(true, true)).toBe(false);
    expect(isSnapActive(false, false)).toBe(false);
    expect(isSnapActive(false, true)).toBe(true);
  });

  it('snapToGrid rounds to the step, or only to 4 decimals when free', () => {
    expect(snapToGrid(px(2.4), 16)).toBe(px(2));
    expect(snapToGrid(px(2.6), 16)).toBe(px(3));
    expect(snapToGrid(0.3, 4)).toBe(0.25);
    expect(snapToGrid(0.123456, null)).toBe(0.1235);
  });
});

describe('snapTranslationDelta', () => {
  it('lands an off-grid part on the grid instead of keeping its offset', () => {
    // Min corner at 0.3 px; dragging +1.6 px puts it at 1.9 px, which snaps to 2 px.
    const anchor: V3 = [px(0.3), 0, 0];
    const d = snapTranslationDelta(anchor, [px(1.6), 0, 0], 16);
    expect(anchor[0] + d[0]).toBeCloseTo(px(2), 6);
  });

  it('lands exactly on the grid when applied to stored (4-decimal) coordinates', () => {
    const b = createBoxElement({ from: [0.0188, 0, 0], to: [0.1438, 0.5, 0.5] });
    translateElementBy(b, snapTranslationDelta(getElementWorldMin(b), [px(1.6), 0, 0], 16));
    expect(b.from[0]).toBe(0.125);
    expect(b.to[0]).toBe(0.25);
  });

  it('leaves axes the drag did not touch alone, even when they are off-grid', () => {
    const d = snapTranslationDelta([px(0.3), px(0.7), px(-1.2)], [px(3.2), 0, 0], 16);
    expect(d[1]).toBe(0);
    expect(d[2]).toBe(0);
  });

  it('uses the chosen grid step', () => {
    const d = snapTranslationDelta([0, 0, 0], [0.3, -0.2, 0.6], 4);
    expect(d).toEqual([0.25, -0.25, 0.5]);
  });

  it('can snap back to where the part started on a small drag', () => {
    expect(snapTranslationDelta([0, 0, 0], [px(0.3), 0, 0], 16)).toEqual([0, 0, 0]);
  });

  it('passes the raw delta through when snapping is off', () => {
    expect(snapTranslationDelta([px(0.3), 0, 0], [0.01234, 0, 0], null)).toEqual([0.0123, 0, 0]);
  });
});

describe('snapResizedBounds', () => {
  it('puts both moved edges on the grid', () => {
    // 3 px wide box centered at 0 (edges at -1.5 / +1.5 px), scaled x2 -> edges at +-3 px.
    const r = snapResizedBounds([px(-1.5), 0, 0], [px(1.5), px(4), px(4)], [2, 1, 1], 16);
    expect(r.min[0]).toBeCloseTo(px(-3), 6);
    expect(r.max[0]).toBeCloseTo(px(3), 6);
    // Untouched axes stay exactly as they were.
    expect(r.min[1]).toBe(0);
    expect(r.max[1]).toBe(px(4));
  });

  it('rounds odd sizes so edges, not the size, are on the grid', () => {
    // 8 px box scaled to ~9 px: edges would be at +-4.5 px; each edge rounds onto a texel line.
    const r = snapResizedBounds([px(-4), px(-4), px(-4)], [px(4), px(4), px(4)], [9 / 8, 1, 1], 16);
    for (const v of [r.min[0], r.max[0]]) expect(Number.isInteger(Math.round(v * 16 * 1e6) / 1e6)).toBe(true);
    expect(r.max[0] - r.min[0]).toBeGreaterThanOrEqual(px(8));
  });

  it('never collapses below one grid step', () => {
    const r = snapResizedBounds([0, 0, 0], [px(4), px(4), px(4)], [0.05, 1, 1], 16);
    expect(r.max[0] - r.min[0]).toBeCloseTo(px(1), 6);
    const coarse = snapResizedBounds([0, 0, 0], [0.25, 0.25, 0.25], [0.1, 1, 1], 4);
    expect(coarse.max[0] - coarse.min[0]).toBeCloseTo(0.25, 6);
  });

  it('scales freely when snapping is off', () => {
    const r = snapResizedBounds([-0.1, 0, 0], [0.1, 1, 1], [1.5, 1, 1], null);
    expect(r.min[0]).toBeCloseTo(-0.15, 6);
    expect(r.max[0]).toBeCloseTo(0.15, 6);
  });
});

describe('snapBoundsToGrid (inspector "To Grid")', () => {
  it('moves each edge onto the grid', () => {
    const r = snapBoundsToGrid([px(-1.5), px(0.2), 0], [px(1.5), px(3.9), px(0.2)], 16);
    expect(r.min).toEqual([px(-1), 0, 0]);
    expect(r.max).toEqual([px(2), px(4), px(1)]);
  });
});

describe('snapAngleDeg', () => {
  it('rounds to the rotation increment while snapping', () => {
    expect(ROTATION_SNAP_DEG).toBe(15);
    expect(snapAngleDeg(22, 15)).toBe(15);
    expect(snapAngleDeg(23, 15)).toBe(30);
    expect(snapAngleDeg(-8, 15)).toBe(-15);
  });

  it('keeps a tenth of a degree when free', () => {
    expect(snapAngleDeg(22.34, null)).toBe(22.3);
  });
});

describe('getElementWorldMin', () => {
  it('is the box min corner for an unrotated box', () => {
    const b = createBoxElement({ from: [px(-2), px(-8), px(1)], to: [px(3), px(-4), px(5)] });
    expect(getElementWorldMin(b)).toEqual([px(-2), px(-8), px(1)]);
  });

  it('accounts for rotation around the pivot', () => {
    // 4 x 2 px box rotated 90 deg around Y about its center: x and z extents swap.
    const b = createBoxElement({ from: [px(-2), 0, px(-1)], to: [px(2), px(2), px(1)], rotation: [0, 90, 0] });
    const m = getElementWorldMin(b);
    expect(m[0]).toBeCloseTo(px(-1), 4);
    expect(m[2]).toBeCloseTo(px(-2), 4);
  });
});
