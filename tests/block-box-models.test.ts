import { describe, it, expect } from 'vitest';
import { encode } from 'fast-png';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { buildWorkspaceFiles } from '../src/core/workspace/workspace-export';
import { flatPanelSize, objSingleBox, CHARGER_DEPTH, FLAT_PANEL_DEPTH } from '../src/core/block-shapes';
import { findTextureSlot, getElementBounds, type StudioBox } from '../src/core/model-studio';

const enc = (s: string) => new TextEncoder().encode(s);
const png = (w: number, h: number, tag: number) => {
  const d = new Uint8Array(w * h * 4);
  for (let i = 0; i < d.length; i += 4) { d[i] = tag; d[i + 3] = 255; }
  return encode({ width: w, height: h, data: d, channels: 4, depth: 8 });
};

/** One box from (x0, y0, z0) to (x1, y1, z1); side faces sample v 0..sideV, top and bottom the whole texture. */
const boxObj = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, sideU: [number, number] = [0, 1], sideV = 1) => {
  const v = (x: number, y: number, z: number) => `v ${x} ${y} ${z}`;
  const lines = [
    '# box',
    v(x0, y1, z1), v(x1, y1, z1), v(x1, y1, z0), v(x0, y1, z0), // up
    v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1), // down
    v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1), // +z
    v(x1, y0, z0), v(x0, y0, z0), v(x0, y1, z0), v(x1, y1, z0), // -z
    v(x1, y0, z1), v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1), // +x
    v(x0, y0, z0), v(x0, y0, z1), v(x0, y1, z1), v(x0, y1, z0), // -x
    'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1',
    `vt ${sideU[0]} 0`, `vt ${sideU[1]} 0`, `vt ${sideU[1]} ${sideV}`, `vt ${sideU[0]} ${sideV}`,
  ];
  const f = (a: number, t: number) => `f ${a}/${t} ${a + 1}/${t + 1} ${a + 2}/${t + 2} ${a + 3}/${t + 3}`;
  lines.push(f(1, 1), f(5, 1), f(9, 5), f(13, 5), f(17, 5), f(21, 5));
  return lines.join('\n');
};

const bedFiles = () => ({
  'config.json': enc('{"ModId":"t"}'),
  'Blocks/Decor/bed/bed.json': enc(JSON.stringify({
    ID: 'bed', Category: 'decor', Model: 'bed', Size: { x: 1, y: 1, z: 2 },
    Textures: { Active: { Up: 'bedTop', Down: 'bedBottom', Left: 'bedSideA', Right: 'bedSideB', Forward: 'bedFoot', Back: 'bedHead' } },
  })),
  'Blocks/Decor/bed/bedTop.png': png(32, 64, 1),
  'Blocks/Decor/bed/bedBottom.png': png(32, 64, 2),
  'Blocks/Decor/bed/bedSideA.png': png(64, 32, 3),
  'Blocks/Decor/bed/bedSideB.png': png(64, 32, 4),
  'Blocks/Decor/bed/bedFoot.png': png(32, 32, 5),
  'Blocks/Decor/bed/bedHead.png': png(32, 32, 6),
  'Models/Blocks/bed.obj': enc(boxObj(-0.5, 0, -0.5, 0.5, 0.5, 0.5, [0, 1], 0.5)),
});

describe('single-box .obj models are textured per face like the game', () => {
  it('reads the bounds and per-face UVs of a box model, and rejects other shapes', () => {
    const box = objSingleBox(boxObj(-0.2, 0, -0.2, 0.2, 0.8, 0.2, [0.25, 0.75]))!;
    expect(box.min).toEqual([-0.2, 0, -0.2]);
    expect(box.max).toEqual([0.2, 0.8, 0.2]);
    expect(box.uv.south).toEqual([0.25, 0, 0.75, 1]);
    expect(box.uv.up).toEqual([0, 0, 1, 1]);
    expect(objSingleBox('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3')).toBeNull();
    // Two boxes side by side (a vertex off the outer corners) are not one box.
    expect(objSingleBox(boxObj(0, 0, 0, 1, 1, 1) + '\nv 0.5 0.5 0.5')).toBeNull();
  });

  it('the bed is one half-height box stretched over its 1x1x2 size, each face with its own texture', () => {
    const ws = importWorkspaceFromFiles(bedFiles());
    const p = ws.projects.find((q) => q.meta.blockId === 'bed')!;
    expect(p.elements).toHaveLength(1);
    const box = p.elements[0] as StudioBox;
    expect(box.kind).toBe('box');
    expect(getElementBounds(box).size).toEqual([1, 0.5, 2]);
    expect(box.from[1]).toBe(-0.5);
    expect(p.meta.sizeBaked).toBe(true);
    expect(findTextureSlot(p, box.faces.up.textureId).name).toBe('bedTop.png');
    expect(findTextureSlot(p, box.faces.south.textureId).name).toBe('bedFoot.png');
    expect(findTextureSlot(p, box.faces.north.textureId).name).toBe('bedHead.png');
    expect(findTextureSlot(p, box.faces.west.textureId).name).toBe('bedSideA.png');
    // Sides sample the lower half of their texture (v 0..0.5), as the model's UVs say, and never repeat.
    expect(box.faces.west.uv).toEqual([0, 16, 64, 32]);
    expect(box.faces.west.repeat).toBeUndefined();
  });

  it('an edited bed exports a model at one cell; the game stretches it over Size again', () => {
    const ws = importWorkspaceFromFiles(bedFiles());
    const p = ws.projects.find((q) => q.meta.blockId === 'bed')!;
    p.meta.mass = 3;
    const files = buildWorkspaceFiles(ws);
    const objPath = Object.keys(files).find((k) => /Models\/Blocks\/bed\.obj$/.test(k))!;
    const objText = new TextDecoder().decode(files[objPath]);
    expect(objText.startsWith('# box')).toBe(false); // compiled from the edited box, not the original file
    const zs = objText.split('\n').filter((l) => l.startsWith('v ')).map((l) => Number(l.split(/\s+/)[3]));
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(1, 5);
  });
});

describe('wall shapes the game builds in', () => {
  it('the sign_plate model (ladder) is a thin plate', () => {
    expect(flatPanelSize({ blockId: 'ladder', modelName: 'sign_plate' })).toEqual({ width: 1, height: 1, depth: FLAT_PANEL_DEPTH });
    expect(flatPanelSize({ blockId: 'ladder', model: 'sign_plate' })).not.toBeNull();
  });

  it('chargers are deeper wall units and neon signs are always one block wide', () => {
    expect(flatPanelSize({ blockId: 'health_charger', rawType: 'charger' })!.depth).toBe(CHARGER_DEPTH);
    expect(flatPanelSize({ blockId: 'neon_sign', rawType: 'neonsign', sign: { Width: 3 } })!.width).toBe(1);
  });

  it('a charger imports as a wall unit with its screen in front and the back plate against the wall', () => {
    const ws = importWorkspaceFromFiles({
      'config.json': enc('{"ModId":"t"}'),
      'Blocks/Decor/health_charger/health_charger.json': enc(JSON.stringify({
        ID: 'health_charger', Type: 'charger', Category: 'decor',
        Textures: { Active: { All: 'chargerSide', Up: 'healthChargerOn', Down: 'chargerBack' } },
      })),
      'Blocks/Decor/health_charger/chargerSide.png': png(32, 32, 1),
      'Blocks/Decor/health_charger/healthChargerOn.png': png(32, 32, 2),
      'Blocks/Decor/health_charger/chargerBack.png': png(32, 32, 3),
    });
    const p = ws.projects.find((q) => q.meta.blockId === 'health_charger')!;
    const box = p.elements[0] as StudioBox;
    expect(getElementBounds(box).size).toEqual([1, 1, CHARGER_DEPTH]);
    expect(findTextureSlot(p, box.faces.south.textureId).name).toBe('healthChargerOn.png');
    expect(findTextureSlot(p, box.faces.north.textureId).name).toBe('chargerBack.png');
    expect(findTextureSlot(p, box.faces.east.textureId).name).toBe('chargerSide.png');
  });
});
