import { describe, it, expect } from 'vitest';
import { createBoxElement, createCylinderElement, type StudioBox, type StudioMesh } from '../src/core/model-studio';
import {
  applyCylinderUvDrag,
  applyMeshUvDrag,
  applyUvDrag,
  dragUv,
  flipFaceUv,
  getMeshUvBoundsPx,
  hitTestCylinderUv,
  hitTestMeshUv,
  hitTestUv,
  remapMeshUvToRect,
  rotateFaceUv,
  setBoxUvMode,
  UV_FACES,
} from '../src/core/uv-edit';

const box = (): StudioBox => {
  const b = createBoxElement({ name: 'b', from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] }) as StudioBox;
  b.faces.north.uv = [10, 10, 26, 26];
  return b;
};

describe('UV editing (Edit mode)', () => {
  it('hit-tests inside (move), edges and corners', () => {
    const b = box();
    expect(hitTestUv(b, ['north'], 18, 18)).toEqual({ face: 'north', handle: 'move' });
    expect(hitTestUv(b, ['north'], 26, 18)).toEqual({ face: 'north', handle: 'e' });
    expect(hitTestUv(b, ['north'], 10, 10)).toEqual({ face: 'north', handle: 'nw' });
    expect(hitTestUv(b, ['north'], 40, 40)).toBeNull();
  });

  it('moves with 1 px snapping, clamps to the texture and resizes edges', () => {
    expect(dragUv([10, 10, 26, 26], 'move', 3.4, -2.6, 64, 64)).toEqual([13, 7, 29, 23]);
    expect(dragUv([10, 10, 26, 26], 'move', 100, 100, 64, 64)).toEqual([48, 48, 64, 64]);
    expect(dragUv([10, 10, 26, 26], 'se', 4, 6, 64, 64)).toEqual([10, 10, 30, 32]);
    expect(dragUv([10, 10, 26, 26], 'w', 30, 0, 64, 64)).toEqual([25, 10, 26, 26]); // keeps 1 px
    expect(dragUv([26, 10, 10, 26], 'move', 2, 0, 64, 64)).toEqual([28, 10, 12, 26]); // flipped stays flipped
  });

  it('rotates by 90 degrees and flips U / V', () => {
    const b = box();
    rotateFaceUv(b, 'north');
    rotateFaceUv(b, 'north');
    expect(b.faces.north.rotation).toBe(180);
    flipFaceUv(b, 'north', 'u');
    expect(b.faces.north.uv).toEqual([26, 10, 10, 26]);
    flipFaceUv(b, 'north', 'v');
    expect(b.faces.north.uv).toEqual([26, 26, 10, 10]);
  });

  it('Box UV: dragging any face moves the whole net', () => {
    const b = box();
    setBoxUvMode(b, 'box');
    const start = JSON.parse(JSON.stringify(b)) as StudioBox;
    applyUvDrag(b, start, 'up', 'move', 5, 2, 128, 128);
    for (const f of UV_FACES) {
      expect(b.faces[f].uv[0] - start.faces[f].uv[0], f).toBe(5);
      expect(b.faces[f].uv[1] - start.faces[f].uv[1], f).toBe(2);
    }
  });

  it('hit-tests and drags Cylinder side/top/bottom UV rects', () => {
    const cyl = createCylinderElement({ name: 'pipe' });
    cyl.uv = { side: [0, 0, 16, 16], top: [16, 0, 32, 16], bottom: [0, 16, 16, 32] };
    expect(hitTestCylinderUv(cyl, ['side', 'top', 'bottom'], 24, 8)).toEqual({ surface: 'top', handle: 'move' });
    const start = JSON.parse(JSON.stringify(cyl));
    applyCylinderUvDrag(cyl, start, 'top', 'se', 8, 4, 64, 64);
    expect(cyl.uv.top).toEqual([16, 0, 40, 20]);
  });

  it('computes, hit-tests, remaps, and drags Mesh UV islands cleanly', () => {
    const mesh: StudioMesh = {
      id: 'm1',
      kind: 'mesh',
      name: 'Wedge',
      pivot: [0, 0, 0],
      rotation: [0, 0, 0],
      visible: true,
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
      uvs: [0.25, 0.75, 0.5, 0.75, 0.25, 0.5], // 16..32 in 64x64 top-down
      indices: [0, 1, 2],
    };
    expect(getMeshUvBoundsPx(mesh, 64, 64)).toEqual([16, 16, 32, 32]);
    expect(hitTestMeshUv(mesh, 24, 24, 64, 64)).toBe('move');
    expect(hitTestMeshUv(mesh, 32, 32, 64, 64)).toBe('se');

    const start = JSON.parse(JSON.stringify(mesh)) as StudioMesh;
    applyMeshUvDrag(mesh, start, 'move', 16, 8, 64, 64);
    expect(getMeshUvBoundsPx(mesh, 64, 64)).toEqual([32, 24, 48, 40]);

    remapMeshUvToRect(mesh, start, [0, 0, 64, 64], 64, 64);
    expect(getMeshUvBoundsPx(mesh, 64, 64)).toEqual([0, 0, 64, 64]);
  });
});
