import { describe, it, expect } from 'vitest';
import { createBoxElement, type StudioBox, type StudioProject } from '../src/core/model-studio';
import { boxFaceDensities, referenceDensity } from '../src/core/model-studio';
import { texelDensityWarning } from '../src/ui/studio/texel-density';

/** A box `sizeTexels` wide (16 per block) with every face mapped to a `px`-square UV rect. */
const box = (sizeTexels: number, px: number): StudioBox => {
  const s = sizeTexels / 32;
  const el = createBoxElement({ name: 'b', from: [-s, -s, -s], to: [s, s, s] }) as StudioBox;
  for (const f of Object.values(el.faces)) f.uv = [0, 0, px, px];
  el.uvMode = 'face';
  return el;
};

describe('texel density', () => {
  it('measures pixels per block on each face', () => {
    const d = boxFaceDensities(box(16, 32));
    expect(d).toHaveLength(6);
    for (const f of d) {
      expect(f.u).toBeCloseTo(32);
      expect(f.v).toBeCloseTo(32);
    }
  });

  it('flags faces that differ from the model or are stretched', () => {
    const a = box(16, 32);
    const b = box(8, 16);
    const odd = box(8, 4);
    odd.faces.north.uv = [0, 0, 16, 8];
    const project = { elements: [a, b, odd] } as unknown as StudioProject;
    const ref = referenceDensity(project.elements);
    expect(ref).toBeCloseTo(32);
    expect(texelDensityWarning(a, ref)).toBe('');
    expect(texelDensityWarning(b, ref)).toBe('');
    const w = texelDensityWarning(odd, ref);
    expect(w).toMatch(/south 8, .*px\/block \(model: 32\)/);
    expect(w).toMatch(/stretched: north 32×16/);
  });

  it('skips box-UV parts', () => {
    const el = box(16, 8);
    el.uvMode = 'box';
    expect(boxFaceDensities(el)).toEqual([]);
  });
});
