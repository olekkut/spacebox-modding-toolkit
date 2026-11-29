import { describe, it, expect } from 'vitest';
import { encode } from 'fast-png';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { isGlassBlock } from '../src/core/block-shapes';
import {
  autoUnwrapProject, findTextureSlot, flattenTextureSlots, getElementBounds, isProjectGlass, packFaceRects, readPixel,
  compileProjectMeshData, type StudioBox, type StudioProject,
} from '../src/core/model-studio';

/** Pixel of a face (u, v in pixels from the face's top-left) after baking slots and repeats into one atlas. */
const facePixel = (p: StudioProject, face: keyof StudioBox['faces'], u: number, v: number) => {
  const flat = flattenTextureSlots(p);
  const uv = (flat.elements[0] as StudioBox).faces[face].uv;
  return readPixel(flat.texture, 'on', Math.min(uv[0], uv[2]) + u, Math.min(uv[1], uv[3]) + v);
};

const enc = (s: string) => new TextEncoder().encode(s);
/** Solid PNG whose pixel (x,y) encodes its own coordinates so tiling can be checked. */
const coordPng = (w: number, h: number, tag: number) => {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    d[i] = x; d[i + 1] = y; d[i + 2] = tag; d[i + 3] = 255;
  }
  return encode({ width: w, height: h, data: d, channels: 4, depth: 8 });
};

const doorFiles = (fit?: boolean) => ({
  'config.json': enc('{"ModId":"t"}'),
  'Blocks/Doors/titanium_door/titanium_door.json': enc(JSON.stringify({
    ID: 'titanium_door', Type: 'door', Category: 'doors', Size: { x: 2, y: 2, z: 1 },
    ...(fit === undefined ? {} : { TextureFit: fit }),
    Textures: { Active: { All: 'titMedium', Forward: 'doorTitanium', Back: 'doorTitanium' } },
  })),
  'Blocks/Doors/titanium_door/doorTitanium.png': coordPng(64, 64, 1),
  'Blocks/MetalBlocks/titMedium.png': coordPng(32, 32, 2),
});

describe('IsTransparent on model blocks is not glass', () => {
  it('keeps windows/barriers glass but not .obj or multi-part models', () => {
    expect(isGlassBlock({ blockId: 'window', category: 'windows' })).toBe(true);
    expect(isGlassBlock({ blockId: 'x', isTransparent: true })).toBe(true);
    expect(isGlassBlock({ blockId: 'basic_machine', isTransparent: true, modelObj: 'v 0 0 0' })).toBe(false);
    expect(isGlassBlock({ blockId: 'basic_machine', isTransparent: true, model: 'basic_machine' })).toBe(false);
  });
});

describe('multi-texture slots and per-cell repeat (no TextureFit)', () => {
  it('Titanium Door keeps doorTitanium (64px) and titMedium (32px) as native slots; the 2x1 top repeats twice', () => {
    const ws = importWorkspaceFromFiles(doorFiles());
    const p = ws.projects.find((q) => q.meta.blockId === 'titanium_door')!;
    expect(isProjectGlass(p)).toBe(false);
    expect(p.textures?.map((t) => [t.name, t.width, t.height]).sort()).toEqual([['doorTitanium.png', 64, 64], ['titMedium.png', 32, 32]]);
    expect(p.texture).toBe(p.textures![0]); // project.texture is the active slot
    const box = p.elements[0] as StudioBox;
    expect(getElementBounds(box).size).toEqual([2, 2, 1]);
    const front = findTextureSlot(p, box.faces.south.textureId);
    const top = findTextureSlot(p, box.faces.up.textureId);
    expect(front.name).toBe('doorTitanium.png');
    expect(top.name).toBe('titMedium.png');
    expect(box.faces.south.uv).toEqual([0, 0, 64, 64]);
    expect(box.faces.up.uv).toEqual([0, 0, 32, 32]);
    expect(box.faces.south.repeat).toBeUndefined();
    expect(box.faces.up.repeat).toEqual([2, 1]);
    expect(box.faces.east.repeat).toEqual([1, 2]);
    // Baked: the top shows titMedium x=5 at u=5 and again at u=37 (repeated, not stretched).
    expect(facePixel(p, 'up', 5, 3)).toEqual([5, 3, 2, 255]);
    expect(facePixel(p, 'up', 37, 3)).toEqual([5, 3, 2, 255]);
    expect(facePixel(p, 'south', 40, 50)).toEqual([40, 50, 1, 255]);
    expect(facePixel(p, 'east', 7, 40)).toEqual([7, 8, 2, 255]);
    // The mesh tags each triangle with its slot.
    const mesh = compileProjectMeshData(p);
    expect(new Set(mesh.triTextureIds)).toEqual(new Set(p.textures!.map((t) => t.id)));
  });

  it('TextureFit: true does not repeat (the texture stretches over the face)', () => {
    const p = importWorkspaceFromFiles(doorFiles(true)).projects[0]!;
    const box = p.elements[0] as StudioBox;
    expect(box.faces.up.repeat).toBeUndefined();
    expect(facePixel(p, 'up', 5, 3)).toEqual([5, 3, 2, 255]);
  });

  it('a 1x1 crate with front/side/top textures keeps three slots', () => {
    const ws = importWorkspaceFromFiles({
      'config.json': enc('{"ModId":"t"}'),
      'Blocks/Storage/basic_iron_crate/basic_iron_crate.json': enc(JSON.stringify({
        ID: 'basic_iron_crate', Textures: { Active: { All: 'ironChestSide', Forward: 'ironChestFront', Up: 'ironChestTop', Down: 'ironChestTop' } },
      })),
      'Blocks/Storage/basic_iron_crate/ironChestSide.png': coordPng(32, 32, 3),
      'Blocks/Storage/basic_iron_crate/ironChestFront.png': coordPng(32, 32, 4),
      'Blocks/Storage/basic_iron_crate/ironChestTop.png': coordPng(32, 32, 5),
    });
    const p = ws.projects[0]!;
    expect(p.textures?.map((t) => t.name).sort()).toEqual(['ironChestFront.png', 'ironChestSide.png', 'ironChestTop.png']);
    const box = p.elements[0] as StudioBox;
    expect(findTextureSlot(p, box.faces.south.textureId).name).toBe('ironChestFront.png');
    expect(findTextureSlot(p, box.faces.up.textureId).name).toBe('ironChestTop.png');
    expect(findTextureSlot(p, box.faces.east.textureId).name).toBe('ironChestSide.png');
    expect(facePixel(p, 'south', 9, 9)).toEqual([9, 9, 4, 255]);
  });

  it('packs the six door faces into one 128x128 texture without overlap', () => {
    const r = packFaceRects([
      { face: 'north', w: 64, h: 64 }, { face: 'south', w: 64, h: 64 },
      { face: 'east', w: 32, h: 64 }, { face: 'west', w: 32, h: 64 },
      { face: 'up', w: 64, h: 32 }, { face: 'down', w: 64, h: 32 },
    ])!;
    expect(r.size).toBe(128);
    const rects = Object.values(r.rects);
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]!, c = rects[j]!;
      expect(a[0] < c[2] && c[0] < a[2] && a[1] < c[3] && c[1] < a[3]).toBe(false);
    }
  });
});

describe('Auto-UV', () => {
  it('keeps every face of a multi-texture door on its whole slot (no 38x38 shrinking)', () => {
    const p = importWorkspaceFromFiles(doorFiles()).projects[0]!;
    const box = p.elements[0] as StudioBox;
    box.faces.south.uv = [3, 3, 20, 20];
    autoUnwrapProject(p, { preservePixels: true });
    expect(box.faces.south.uv).toEqual([0, 0, 64, 64]);
    expect(box.faces.up.uv).toEqual([0, 0, 32, 32]);
    expect(box.faces.up.repeat).toEqual([2, 1]);
  });

  it('packs multi-part models at 16 px per block and grows the texture instead of shrinking faces', async () => {
    const { createPresetProject, createBoxElement } = await import('../src/core/model-studio');
    const p = createPresetProject();
    p.texture = { width: 32, height: 32, on: new Uint8Array(32 * 32 * 4), off: new Uint8Array(32 * 32 * 4), em: new Uint8Array(32 * 32 * 4) };
    p.elements = [
      createBoxElement({ name: 'a', from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] }),
      createBoxElement({ name: 'b', from: [-0.5, -0.5, -0.5], to: [0.5, 0, 0.5] }),
    ];
    autoUnwrapProject(p, { preservePixels: true });
    expect(p.texture.width).toBeGreaterThanOrEqual(64);
    const a = (p.elements[0] as StudioBox).faces.north.uv;
    expect([a[2] - a[0], a[3] - a[1]]).toEqual([16, 16]);
    const b = (p.elements[1] as StudioBox).faces.north.uv;
    expect([b[2] - b[0], b[3] - b[1]]).toEqual([16, 8]);
    expect(p.texture.on.length).toBe(p.texture.width * p.texture.height * 4);
  });
});

describe('frames and signs import as thin panels', () => {
  it('Wide Iron Picture Frame is 2 x 1 x 0.08 on the floor with the canvas on the front face', () => {
    const ws = importWorkspaceFromFiles({
      'config.json': enc('{"ModId":"t"}'),
      'Blocks/Decor/picture_frame_iron_2x1/picture_frame_iron_2x1.json': enc(JSON.stringify({
        ID: 'picture_frame_iron_2x1', Type: 'frame', CellPixels: 32,
        Textures: { Active: { All: 'frameIronEdge', Up: 'frameIron2x1', Down: 'frameIronEdge' } },
        Frame: { Width: 2, Height: 1, Pictures: [] },
      })),
      'Blocks/Decor/picture_frame_iron_2x1/frameIron2x1.png': coordPng(64, 32, 7),
      'Blocks/Decor/frameIronEdge.png': coordPng(32, 32, 9),
    });
    const p = ws.projects[0]!;
    const box = p.elements[0] as StudioBox;
    const b = getElementBounds(box);
    expect(b.size[0]).toBeCloseTo(2);
    expect(b.size[1]).toBeCloseTo(1);
    expect(b.size[2]).toBeCloseTo(0.08);
    expect(b.min[1]).toBeCloseTo(-0.5);
    expect(findTextureSlot(p, box.faces.south.textureId).name).toBe('frameIron2x1.png');
    expect(findTextureSlot(p, box.faces.north.textureId).name).toBe('frameIronEdge.png');
    expect(facePixel(p, 'south', 10, 5)).toEqual([10, 5, 7, 255]);
    expect(box.faces.north.repeat).toEqual([2, 1]);
    expect(facePixel(p, 'north', 40, 5)[2]).toBe(9);
  });
});

describe('.bbmodel round trip with several textures', () => {
  it('keeps slots (native sizes, names, layers), face slot + repeat, groups and Box UV', async () => {
    const { exportBbmodel, importBbmodel, applyBoxUv } = await import('../src/core/model-studio');
    const p = importWorkspaceFromFiles(doorFiles()).projects[0]!;
    p.textures![1]!.em[3] = 255; // an emission pixel on the second slot
    p.groups = [{ id: 'g1', name: 'door', children: [p.elements[0]!.id] }];
    const back = importBbmodel(exportBbmodel(p));
    expect(back.textures?.map((t) => [t.name, t.width, t.height])).toEqual(p.textures!.map((t) => [t.name, t.width, t.height]));
    expect(back.textures![1]!.em[3]).toBe(255);
    const a = p.elements[0] as StudioBox, b = back.elements[0] as StudioBox;
    for (const f of ['north', 'south', 'east', 'west', 'up', 'down'] as const) {
      expect(findTextureSlot(back, b.faces[f].textureId).name, f).toBe(findTextureSlot(p, a.faces[f].textureId).name);
      expect(b.faces[f].uv, f).toEqual(a.faces[f].uv);
      expect(b.faces[f].repeat, f).toEqual(a.faces[f].repeat);
    }
    expect(back.groups?.[0]?.name).toBe('door');
    expect(back.groups?.[0]?.children).toEqual([a.id]);

    // Box UV: offset moves the whole net
    b.uvMode = 'box';
    b.boxUvOffset = [4, 8];
    applyBoxUv(b, 16);
    expect(b.faces.north.uv).toEqual([4 + 16, 8 + 16, 4 + 16 + 32, 8 + 16 + 32]);
    const again = importBbmodel(exportBbmodel(back)).elements[0] as StudioBox;
    expect(again.uvMode).toBe('box');
    expect(again.boxUvOffset).toEqual([4, 8]);
  });
});
