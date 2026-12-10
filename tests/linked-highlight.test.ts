import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { syncHoverFaceOverlay, syncSelectedFaceOverlay } from '../src/ui/studio/viewport-3d';
import type { StudioContext } from '../src/ui/studio/studio-state-and-shell';

/** Two parts, two faces each: one triangle per face. */
function setup() {
  const positions: number[] = [];
  for (let t = 0; t < 4; t++) positions.push(t, 0, 0, t, 1, 0, t, 0, 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const ctx = {
    meshGroup: new THREE.Group(),
    mainMesh: new THREE.Mesh(geo),
    selFaceMesh: null,
    hoverFaceLines: null,
    hoverFaceKey: '',
    triElementIds: ['a', 'a', 'b', 'b'],
    triFaceNames: ['north', 'up', 'north', 'up'],
    selectedFace: 'up',
    editMode: 'edit',
    store: { selectedPartId: 'b', project: { elements: [{ id: 'a', kind: 'box' }, { id: 'b', kind: 'box' }] } },
  };
  return ctx as unknown as StudioContext;
}

describe('linked highlight on the model', () => {
  it('fills only the selected face of the selected part', () => {
    const ctx = setup();
    syncSelectedFaceOverlay(ctx);
    const mesh = ctx.selFaceMesh!;
    expect(mesh).toBeTruthy();
    expect(ctx.meshGroup.children).toContain(mesh);
    // Triangle 3 (part b, face up) starts at x = 3.
    expect(Array.from(mesh.geometry.getAttribute('position').array)).toEqual([3, 0, 0, 3, 1, 0, 3, 0, 1]);
  });

  it('is removed in Paint mode, with no face, and replaced when the face changes', () => {
    const ctx = setup();
    syncSelectedFaceOverlay(ctx);
    const first = ctx.selFaceMesh!;
    ctx.selectedFace = 'north';
    syncSelectedFaceOverlay(ctx);
    expect(ctx.meshGroup.children).not.toContain(first);
    expect(ctx.meshGroup.children).toHaveLength(1);
    expect(ctx.selFaceMesh!.geometry.getAttribute('position').getX(0)).toBe(2);
    ctx.editMode = 'paint';
    syncSelectedFaceOverlay(ctx);
    expect(ctx.selFaceMesh).toBeNull();
    expect(ctx.meshGroup.children).toHaveLength(0);
    ctx.editMode = 'edit';
    ctx.selectedFace = null;
    syncSelectedFaceOverlay(ctx);
    expect(ctx.selFaceMesh).toBeNull();
  });
});

describe('linked highlight from the texture', () => {
  it('outlines the hovered face on the model, dashed, and rebuilds only when the face changes', () => {
    const ctx = setup();
    syncHoverFaceOverlay(ctx, { elementId: 'a', face: 'up' });
    const lines = ctx.hoverFaceLines!;
    expect(lines).toBeInstanceOf(THREE.LineSegments);
    expect(lines.material).toBeInstanceOf(THREE.LineDashedMaterial);
    expect(ctx.hoverFaceKey).toBe('a:up');
    // Edges of triangle 1 (x = 1) only.
    const xs = new Set(Array.from(lines.geometry.getAttribute('position').array).filter((_, i) => i % 3 === 0));
    expect([...xs]).toEqual([1]);
    syncHoverFaceOverlay(ctx, { elementId: 'a', face: 'up' });
    expect(ctx.hoverFaceLines).toBe(lines);
    syncHoverFaceOverlay(ctx, { elementId: 'b', face: 'north' });
    expect(ctx.hoverFaceLines).not.toBe(lines);
    expect(ctx.meshGroup.children).toHaveLength(1);
    syncHoverFaceOverlay(ctx, null);
    expect(ctx.hoverFaceLines).toBeNull();
    expect(ctx.meshGroup.children).toHaveLength(0);
  });
});
