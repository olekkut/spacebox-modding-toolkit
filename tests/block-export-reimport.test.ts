// Exporting a mod and opening it again must give back the same blocks: geometry, which texture each face shows,
// the pixels on every layer, and the texture names.
import { describe, expect, it } from 'vitest';
import {
  createBoxElement,
  createPresetProject,
  detectCubeMapping,
  findTextureSlot,
  getElementBounds,
  paintPixel,
  readPixel,
  type StudioFaceName,
  type StudioProject,
  type StudioTexture,
  type StudioTextureSlot,
} from '../src/core/model-studio';
import { buildWorkspaceFiles, importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { createBlankWorkspace } from '../src/core/workspace/workspace-atlas';

const FACES: StudioFaceName[] = ['north', 'south', 'east', 'west', 'up', 'down'];

function slot(id: string, name: string, w: number, h: number, seed: number): StudioTextureSlot {
  const n = w * h * 4;
  const t: StudioTexture = { width: w, height: h, on: new Uint8Array(n), off: new Uint8Array(n), em: new Uint8Array(n) };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      paintPixel(t, x, y, [(seed * 40 + x * 7) & 255, (y * 5 + seed) & 255, (x ^ y) & 255, 255], 'on', 'on');
      paintPixel(t, x, y, [(seed * 40 + x * 7) & 127, (y * 5 + seed) & 127, (x ^ y) & 127, 255], 'off', 'off');
      if ((x + y) % 5 === 0) paintPixel(t, x, y, [255, 200, 0, 255], 'em', 'em');
    }
  }
  return { ...t, id, name };
}

function cube(blockId: string, from: [number, number, number], to: [number, number, number],
  faces: Partial<Record<StudioFaceName, StudioTextureSlot>>, slots: StudioTextureSlot[]): StudioProject {
  const p = createPresetProject('furnace_core');
  p.meta.blockId = blockId;
  p.meta.name = blockId;
  p.meta.texName = slots[0]!.name.replace(/\.png$/i, '');
  const box = createBoxElement({ from, to });
  for (const f of FACES) {
    const s = faces[f] ?? slots[0]!;
    box.faces[f].textureId = s.id;
    box.faces[f].uv = [0, 0, s.width, s.height];
  }
  p.elements = [box];
  p.textures = slots;
  p.texture = slots[0]!;
  return p;
}

/** Every texel each face shows, on all three layers, read through the face's own texture and UV rectangle. */
function faceTexels(p: StudioProject): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  p.elements.forEach((el, ei) => {
    if (el.kind !== 'box') return;
    for (const f of FACES) {
      const face = el.faces[f];
      const s = findTextureSlot(p, face.textureId);
      const [u0, v0, u1, v1] = face.uv;
      const px: number[] = [];
      for (let y = Math.min(v0, v1); y < Math.max(v0, v1); y++) {
        for (let x = Math.min(u0, u1); x < Math.max(u0, u1); x++) {
          for (const layer of ['on', 'off', 'em'] as const) px.push(...readPixel(s, layer, x, y));
        }
      }
      out[`${ei}:${f}`] = px;
    }
  });
  return out;
}

describe('export a mod and open it again', () => {
  const single = slot('s1', 'crateAll.png', 32, 32, 1);
  const front = slot('f', 'chestFront.png', 32, 32, 2);
  const side = slot('d', 'chestSide.png', 32, 32, 3);
  const top = slot('t', 'chestTop.png', 16, 16, 4);
  const tallFront = slot('vf', 'vendFront.png', 32, 64, 5);
  const tallSide = slot('vs', 'vendSide.png', 32, 64, 6);
  const tallTop = slot('vt', 'vendTop.png', 32, 32, 7);

  function workspace() {
    const ws = createBlankWorkspace('Round Trip');
    // The mode is left to detection on these two, as after "Use for all" or "Use for face" re-detect it.
    const oneFace = cube('rt_one', [-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], {}, [single]);
    const sixFace = cube('rt_six', [-0.5, -0.5, -0.5], [0.5, 0.5, 0.5],
      { south: front, north: side, east: side, west: side, up: top, down: top }, [front, side, top]);
    // A 1x2x1 block the way an opened vending machine is held: its box baked to the block's Size.
    const tall = cube('rt_tall', [-0.5, -1, -0.5], [0.5, 1, 0.5],
      { south: tallFront, north: tallSide, east: tallSide, west: tallSide, up: tallTop, down: tallTop }, [tallFront, tallSide, tallTop]);
    tall.meta.size = { x: 1, y: 2, z: 1 };
    tall.meta.sizeBaked = true;
    // Made as a 1-Face cube, then resized into a slab.
    const slab = cube('rt_slab', [-0.5, -0.5, -0.5], [0.5, 0, 0.5], {}, [single]);
    slab.meta.cubeMapping = 'single';
    const multi = createPresetProject('furnace_core');
    multi.meta.blockId = 'rt_multi';
    ws.projects = [oneFace, sixFace, tall, slab, multi];
    return ws;
  }

  const before = workspace();
  const files = buildWorkspaceFiles(workspace());
  const after = importWorkspaceFromFiles(files);
  const pick = (id: string) => after.projects.find((p) => p.meta.blockId === id)!;

  it('keeps every block', () => {
    expect(after.projects.map((p) => p.meta.blockId).sort()).toEqual(['rt_multi', 'rt_one', 'rt_six', 'rt_slab', 'rt_tall']);
  });

  it('writes 1-Face and 6-Face blocks as plain blocks, with a taller block\'s Size', () => {
    for (const id of ['rt_one', 'rt_six', 'rt_tall']) expect(files[`Models/Blocks/${id}.obj`], id).toBeUndefined();
    const json = JSON.parse(new TextDecoder().decode(files['Blocks/Custom/rt_tall/rt_tall.json']!)) as Record<string, unknown>;
    expect(json.Size).toEqual({ x: 1, y: 2, z: 1 });
    expect(json.Model).toBeUndefined();
  });

  it('keeps what every face of a cube block shows, on all three layers', () => {
    for (const id of ['rt_one', 'rt_six', 'rt_tall']) {
      const a = faceTexels(before.projects.find((p) => p.meta.blockId === id)!);
      const b = faceTexels(pick(id));
      for (const k of Object.keys(a)) expect(b[k], `${id} ${k}`).toEqual(a[k]);
    }
  });

  it('keeps the cube mapping mode and the texture names', () => {
    expect(detectCubeMapping(pick('rt_one'))).toBe('single');
    expect(detectCubeMapping(pick('rt_six'))).toBe('six_face');
    const names = (p: StudioProject) => (p.textures ?? []).map((s) => s.name).sort();
    expect(names(pick('rt_six'))).toEqual(['chestFront.png', 'chestSide.png', 'chestTop.png']);
    expect(names(pick('rt_tall'))).toEqual(['vendFront.png', 'vendSide.png', 'vendTop.png']);
  });

  it('keeps the height of a block taller than one cell', () => {
    const el = pick('rt_tall').elements[0]!;
    expect(el.kind).toBe('box');
    expect(getElementBounds(el).size[1]).toBeCloseTo(2);
  });

  it('keeps a slab a slab instead of writing it as a full cube', () => {
    expect(files['Models/Blocks/rt_slab.obj']).toBeDefined();
    expect(getElementBounds(pick('rt_slab').elements[0]!).size[1]).toBeCloseTo(0.5);
  });

  it('keeps a multi-part block\'s part count', () => {
    expect(pick('rt_multi').elements.length).toBe(before.projects[4]!.elements.length);
  });
});
