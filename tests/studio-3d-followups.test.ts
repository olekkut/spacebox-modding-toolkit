import { describe, it, expect } from 'vitest';
import { createBoxElement, getElementBounds } from '../src/core/model-studio';
import { setElementSizeAnchored } from '../src/ui/studio/size-anchor';
import { formatTexelPoint } from '../src/ui/studio/texel-readout';

const box = () => createBoxElement({ name: 'b', from: [-0.25, -0.5, -0.25], to: [0.25, 0, 0.25] });

describe('size anchor', () => {
  it('keeps the centre by default', () => {
    const el = box();
    setElementSizeAnchored(el, 0, 1, 'center');
    const b = getElementBounds(el);
    expect(b.min[0]).toBeCloseTo(-0.5);
    expect(b.max[0]).toBeCloseTo(0.5);
  });

  it('keeps the min or max edge fixed', () => {
    const lo = box();
    setElementSizeAnchored(lo, 1, 1, 'min');
    expect(getElementBounds(lo).min[1]).toBeCloseTo(-0.5);
    expect(getElementBounds(lo).max[1]).toBeCloseTo(0.5);

    const hi = box();
    setElementSizeAnchored(hi, 2, 0.25, 'max');
    expect(getElementBounds(hi).max[2]).toBeCloseTo(0.25);
    expect(getElementBounds(hi).min[2]).toBeCloseTo(0);
  });
});

describe('texel readout', () => {
  it('formats world points in texels', () => {
    expect(formatTexelPoint(0.25, -0.5, 0.15625)).toBe('x 4, y -8, z 2.5');
    expect(formatTexelPoint(-0.001, null, 0.5)).toBe('x 0, z 8');
  });
});
