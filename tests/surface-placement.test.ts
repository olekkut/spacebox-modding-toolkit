import { describe, it, expect } from 'vitest';
import { normalAxis, surfacePlacementCenter } from '../src/ui/studio/surface-placement';

describe('stick to surface', () => {
  it('picks the dominant axis of a face normal', () => {
    expect(normalAxis({ x: 0, y: 1, z: 0 })).toEqual({ axis: 1, sign: 1 });
    expect(normalAxis({ x: -0.9, y: 0.1, z: 0.2 })).toEqual({ axis: 0, sign: -1 });
    expect(normalAxis({ x: 0, y: 0, z: -1 })).toEqual({ axis: 2, sign: -1 });
  });

  it('rests the part on the face, centred on the click', () => {
    // Half-block cube on top of the face y = 0.25, clicked at x 0.1, z -0.05, no snap.
    const c = surfacePlacementCenter([0.1, 0.25, -0.05], 1, 1, [0.5, 0.5, 0.5], null);
    expect(c[1]).toBeCloseTo(0.5);
    expect(c[0]).toBeCloseTo(0.1);
    expect(c[2]).toBeCloseTo(-0.05);
  });

  it('puts the edges on the grid along the face when snap is on', () => {
    // 1/16 grid: a 4-texel part clicked at x = 0.1 gets its min edge on a texel line.
    const c = surfacePlacementCenter([0.1, 0.25, 0], 1, 1, [0.25, 0.25, 0.25], 16);
    const minX = c[0] - 0.125;
    expect(Math.abs(minX * 16 - Math.round(minX * 16))).toBeLessThan(1e-9);
    // Against a -X face the part sits on the negative side.
    const w = surfacePlacementCenter([-0.5, 0, 0], 0, -1, [0.25, 0.25, 0.25], 16);
    expect(w[0]).toBeCloseTo(-0.625);
  });
});
