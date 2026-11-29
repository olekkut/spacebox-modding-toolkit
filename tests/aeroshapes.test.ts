import { describe, expect, it } from 'vitest';
import { decode } from 'fast-png';
import {
  AERO_KINDS, AERO_MOD_ID, DEFAULT_OBJ_SPEC, aeroBlocks, aeroKindOf, buildAeroShapesFiles, buildShapeObj, detectObjSpec, faceNormal, shapeFaces, shapeMesh, withAeroShapes,
} from '../src/core/aeroshapes';
import { fallbackGameSet } from '../src/core/fallback';

const dec = new TextDecoder();
const files = buildAeroShapesFiles();
const read = (p: string) => JSON.parse(dec.decode(files[p]!));
const blocks = aeroBlocks();

describe('AeroShapes extension', () => {
  it('has the extension config and only printable ASCII in every JSON string', () => {
    expect(read('config.json')).toMatchObject({ ModId: AERO_MOD_ID, Extends: 'default', ModName: "olekkut's AeroShapes", Author: 'olekkut' });
    const strings: string[] = [];
    const walk = (v: unknown) => { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    for (const [p, bytes] of Object.entries(files)) if (p.endsWith('.json')) walk(JSON.parse(dec.decode(bytes)));
    expect(strings.length).toBeGreaterThan(100);
    for (const s of strings) expect(s).toMatch(/^[\x20-\x7E]*$/);
    for (const b of blocks) expect(b.name.length).toBeLessThanOrEqual(18);
  });

  it('writes six valid .obj files', () => {
    for (const kind of AERO_KINDS) {
      const text = dec.decode(files[`Models/Blocks/aero_${kind}.obj`]!);
      const lines = text.split('\n');
      const v = lines.filter((l) => l.startsWith('v ')), vt = lines.filter((l) => l.startsWith('vt ')), vn = lines.filter((l) => l.startsWith('vn ')), f = lines.filter((l) => l.startsWith('f '));
      expect(v.length && vt.length && vn.length && f.length, kind).toBeTruthy();
      for (const line of f) for (const tri of line.slice(2).split(' ')) {
        const [a, b, c] = tri.split('/').map(Number) as [number, number, number];
        expect(a >= 1 && a <= v.length && b >= 1 && b <= vt.length && c >= 1 && c <= vn.length, `${kind}: ${line}`).toBe(true);
      }
      // Spacebox's torch.obj has y from 0 and x/z centred: a block spans x,z in [-0.5, 0.5] and y in [0, 1].
      for (const line of v) {
        const [x, y, z] = line.split(' ').slice(1).map(Number) as [number, number, number];
        expect(x >= -0.5 && x <= 0.5 && z >= -0.5 && z <= 0.5 && y >= 0 && y <= 1, `${kind}: ${line}`).toBe(true);
      }
    }
  });

  it('has outward-facing normals on the convex shapes and a closed surface', () => {
    for (const kind of ['slope', 'corner_slope', 'inner_slope', 'slab'] as const) {
      const faces = shapeFaces(kind);
      const all = faces.flatMap((f) => f.verts);
      const c = [0, 1, 2].map((a) => all.reduce((s, v) => s + v[a]!, 0) / all.length);
      const edges = new Map<string, number>();
      for (const face of faces) {
        const fc = [0, 1, 2].map((a) => face.verts.reduce((s, v) => s + v[a]!, 0) / face.verts.length);
        const n = faceNormal(face);
        expect(n[0] * (fc[0]! - c[0]!) + n[1] * (fc[1]! - c[1]!) + n[2] * (fc[2]! - c[2]!), `${kind} normal`).toBeGreaterThan(0);
        face.verts.forEach((a, i) => {
          const b = face.verts[(i + 1) % face.verts.length]!;
          const key = [a.join(), b.join()].sort().join('|');
          edges.set(key, (edges.get(key) ?? 0) + 1);
        });
      }
      for (const n of edges.values()) expect(n, `${kind} edge shared by two faces`).toBe(2);
    }
  });

  it('builds viewer meshes and knows its model names', () => {
    for (const kind of AERO_KINDS) {
      const m = shapeMesh(kind);
      expect(m.positions.length % 9).toBe(0);
      expect(m.normals.length).toBe(m.positions.length);
      expect(m.uvs.length / 2).toBe(m.positions.length / 3);
      expect(aeroKindOf(`aero_${kind}`)).toBe(kind);
    }
    expect(aeroKindOf('torch')).toBeUndefined();
  });

  it('defines 21 transparent, front-facing blocks with 32x32 textures and blueprints', () => {
    expect(blocks).toHaveLength(21);
    for (const b of blocks) {
      const json = read(`Blocks/AeroShapes/${b.localId}/${b.localId}.json`);
      expect(json.IsTransparent).toBe(true);
      expect(json.FrontDirection).toEqual({ x: 0, y: 0, z: 1 });
      expect(json).not.toHaveProperty('Type');
      expect(json.Model).toBe(`aero_${b.shape}`);
      const tex = decode(files[`Blocks/AeroShapes/${b.texName}.png`]!);
      expect([tex.width, tex.height]).toEqual([32, 32]);
      expect(read(`Blocks/AeroShapes/${b.localId}/blueprint.json`).Product.Item).toBe(b.localId);
    }
    expect(read('Blocks/order.json')).toHaveLength(21);
    expect(decode(files['icon.png']!).width).toBe(128);
  });

  it('detects the cell origin from a vanilla-style model', () => {
    const torch = 'v -0.2 0.0 -0.2\nv 0.2 0.0 -0.2\nv 0.2 0.8 0.2\nv -0.2 0.8 0.2\n';
    expect(detectObjSpec(torch, '{"Model": "torch"}')).toEqual(DEFAULT_OBJ_SPEC);
    expect(detectObjSpec('v 0 0 0\nv 1 1 1\n', '{"Model": "x.obj"}')).toEqual({ min: [0, 0, 0], modelSuffix: '.obj' });
  });

  it('adds the 21 aeroshapes blocks only when enabled', () => {
    const base = fallbackGameSet();
    const withAero = withAeroShapes(base);
    expect(base.blocks.some((b) => b.id.startsWith('aeroshapes:'))).toBe(false);
    expect(withAero.blocks.filter((b) => b.id.startsWith('aeroshapes:'))).toHaveLength(21);
    expect(withAero.byId.get('aeroshapes:alu_slope')?.model).toBe('aero_slope');
  });
});
