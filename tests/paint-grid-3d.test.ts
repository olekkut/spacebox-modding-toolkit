import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { placeTexelCursor } from '../src/ui/studio/viewport-3d';
import { createPaintGridMaterial, paintGridVisible } from '../src/ui/studio/paint-grid-3d';

/** A 1x1 quad facing +Z with UVs 0..1, as two triangles (non-indexed, like the compiled model). */
function quad(): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  const m = new THREE.Mesh(geo);
  m.updateMatrixWorld(true);
  return m;
}

describe('3D paint: pixel grid and texel-snapped brush outline', () => {
  it('centres the outline on the texels the brush paints, one texel per brush pixel', () => {
    const mainMesh = quad();
    const cursor = new THREE.Object3D();
    const hit = { faceIndex: 0, uv: new THREE.Vector2(0.2, 0.7) } as unknown as THREE.Intersection;
    const normal = new THREE.Vector3(0, 0, 1);
    // 16x16 texture, texel (3, 4) counted from the top-left, brush 1 px.
    expect(placeTexelCursor({ mainMesh, brushSize: 1 }, cursor, hit, 16, 16, 3, 4, normal)).toBe(true);
    expect(cursor.position.x).toBeCloseTo(-0.5 + 3.5 / 16, 5);
    expect(cursor.position.y).toBeCloseTo(0.5 - 4.5 / 16, 5);
    expect(cursor.scale.x).toBeCloseTo(1 / 16, 5);
    expect(cursor.scale.y).toBeCloseTo(1 / 16, 5);
    // A 2 px brush paints texels 3..4 and 4..5 (it starts on the hovered texel): the outline covers that square.
    placeTexelCursor({ mainMesh, brushSize: 2 }, cursor, hit, 16, 16, 3, 4, normal);
    expect(cursor.position.x).toBeCloseTo(-0.5 + 4 / 16, 5);
    expect(cursor.position.y).toBeCloseTo(0.5 - 5 / 16, 5);
    expect(cursor.scale.x).toBeCloseTo(2 / 16, 5);
  });

  it('shows the grid only with the Paint 3D tool and the toggle on', () => {
    expect(paintGridVisible({ vpTool: 'paint3d', showPaintGrid3d: true })).toBe(true);
    expect(paintGridVisible({ vpTool: 'paint3d', showPaintGrid3d: false })).toBe(false);
    expect(paintGridVisible({ vpTool: 'translate', showPaintGrid3d: true })).toBe(false);
    const mat = createPaintGridMaterial(32, 64);
    expect(mat.uniforms.texSize!.value.toArray()).toEqual([32, 64]);
    expect(mat.depthWrite).toBe(false);
    expect(mat.transparent).toBe(true);
  });
});
