import { describe, expect, it } from 'vitest';
import {
  applyCrossBufferToSlots,
  buildCustomBlockModFiles,
  composeCubeCross,
  createBoxElement,
  createPresetProject,
  cubeCrossCellAt,
  cubeCrossTexelAt,
  cubeFaceTargets,
  detectCubeMapping,
  facesDifferingFromForward,
  findTextureSlot,
  paintPixel,
  planCubeCross,
  readPixel,
  scaleCubeFaceTextures,
  switchCubeMapping,
  type StudioBox,
  type StudioFaceName,
  type StudioProject,
  type StudioTexture,
  type StudioTextureSlot,
} from '../src/core/model-studio';
import { containFov } from '../src/ui/studio/viewport-fit';

const FACES: StudioFaceName[] = ['north', 'south', 'east', 'west', 'up', 'down'];

function tex(w: number, h: number): StudioTexture {
  const n = w * h * 4;
  return { width: w, height: h, on: new Uint8Array(n), off: new Uint8Array(n), em: new Uint8Array(n) };
}

function slot(id: string, w: number, h: number, rgb: [number, number, number]): StudioTextureSlot {
  const t = tex(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) paintPixel(t, x, y, [rgb[0], (x * 7) & 255, (y * 5) & 255, 255], 'on', 'on');
  return { ...t, id, name: `${id}.png` };
}

/** A 1x2x1 block like the vending machine: 32x64 front, 32x64 side shared by three faces, 32x32 top/bottom. */
function vendingLike(): StudioProject {
  const p = createPresetProject('furnace_core');
  const box = createBoxElement({ from: [-0.5, -1, -0.5], to: [0.5, 1, 0.5] });
  const front = slot('front', 32, 64, [200, 0, 0]);
  const side = slot('side', 32, 64, [0, 200, 0]);
  const top = slot('top', 32, 32, [0, 0, 200]);
  p.textures = [front, side, top];
  p.texture = front;
  const use = (f: StudioFaceName, s: StudioTextureSlot) => {
    box.faces[f].textureId = s.id;
    box.faces[f].uv = [0, 0, s.width, s.height];
  };
  use('south', front);
  use('north', side); use('east', side); use('west', side);
  use('up', top); use('down', top);
  p.elements = [box];
  p.meta.cubeMapping = 'six_face';
  return p;
}

describe('6-Face Cross layout', () => {
  it('keeps the block proportions instead of squaring every face', () => {
    const p = vendingLike();
    const layout = planCubeCross(p);
    expect(layout.density).toBe(32);
    expect([layout.width, layout.height]).toEqual([128, 128]);
    const fwd = layout.cells.find((c) => c.studioFace === 'south')!;
    expect([fwd.rect[2] - fwd.rect[0], fwd.rect[3] - fwd.rect[1]]).toEqual([32, 64]);
    const up = layout.cells.find((c) => c.studioFace === 'up')!;
    expect([up.rect[2] - up.rect[0], up.rect[3] - up.rect[1]]).toEqual([32, 32]);
  });

  it('shows each face 1:1 with its own texture pixels', () => {
    const p = vendingLike();
    const cross = composeCubeCross(p, 'on');
    const fwd = cross.layout.cells.find((c) => c.studioFace === 'south')!;
    const front = findTextureSlot(p, 'front');
    for (const [x, y] of [[0, 0], [31, 63], [10, 40]] as const) {
      const i = ((fwd.rect[1] + y) * cross.width + fwd.rect[0] + x) * 4;
      expect(Array.from(cross.rgba.slice(i, i + 4))).toEqual(readPixel(front, 'on', x, y));
    }
  });

  it('marks faces that share one texture', () => {
    const layout = planCubeCross(vendingLike());
    const left = layout.cells.find((c) => c.studioFace === 'west')!;
    expect(left.sharedWith.sort()).toEqual(['east', 'north']);
    expect(layout.cells.find((c) => c.studioFace === 'south')!.sharedWith).toEqual([]);
  });

  it('writes edits back at native size, without resizing any texture', () => {
    const p = vendingLike();
    const cross = composeCubeCross(p, 'on');
    const base = cross.rgba.slice();
    const fwd = cross.layout.cells.find((c) => c.studioFace === 'south')!;
    const i = ((fwd.rect[1] + 50) * cross.width + fwd.rect[0] + 3) * 4;
    cross.rgba.set([1, 2, 3, 255], i);
    applyCrossBufferToSlots(p, 'on', cross.rgba, cross.layout, base);
    const front = findTextureSlot(p, 'front');
    expect([front.width, front.height]).toEqual([32, 64]);
    expect(readPixel(front, 'on', 3, 50)).toEqual([1, 2, 3, 255]);
    expect(findTextureSlot(p, 'side').height).toBe(64);
  });

  it('only writes changed pixels, so faces sharing a texture keep each other\'s edits', () => {
    const p = vendingLike();
    const cross = composeCubeCross(p, 'on');
    const base = cross.rgba.slice();
    const left = cross.layout.cells.find((c) => c.studioFace === 'west')!;
    const i = ((left.rect[1] + 5) * cross.width + left.rect[0] + 5) * 4;
    cross.rgba.set([9, 9, 9, 255], i);
    // Right and Back show the same side pixel unchanged; without the base they would overwrite the edit.
    applyCrossBufferToSlots(p, 'on', cross.rgba, cross.layout, base);
    expect(readPixel(findTextureSlot(p, 'side'), 'on', 5, 5)).toEqual([9, 9, 9, 255]);
  });

  it('reads out the face texture pixel under the cursor', () => {
    const p = vendingLike();
    const layout = planCubeCross(p);
    expect(cubeCrossTexelAt(p, layout, 40, 40)).toMatchObject({ spaceboxFace: 'Forward', texture: 'front.png', x: 8, y: 8 });
    expect(cubeCrossTexelAt(p, layout, 1, 1)).toBeNull();
  });

  it('exports faces that show a whole texture under that texture file name', () => {
    const p = vendingLike();
    p.meta.blockId = 'vend_test';
    p.meta.modelObj = undefined;
    // As an opened vending machine is held: the box is baked to the block's 1x2x1 Size.
    p.meta.size = { x: 1, y: 2, z: 1 };
    p.meta.sizeBaked = true;
    const files = buildCustomBlockModFiles(p);
    const keys = Object.keys(files);
    for (const n of ['front', 'side', 'top']) expect(keys.some((k) => k.endsWith(`/${n}.png`))).toBe(true);
    const json = JSON.parse(new TextDecoder().decode(files[keys.find((k) => k.endsWith('vend_test.json'))!]!));
    expect(json.Textures.Active).toMatchObject({ Forward: 'front', Left: 'side', Right: 'side', Back: 'side', Up: 'top', Down: 'top' });
  });

  it('finds the face under a cross pixel and nothing in the margins', () => {
    const layout = planCubeCross(vendingLike());
    expect(cubeCrossCellAt(40, 40, layout)?.spaceboxFace).toBe('Forward');
    expect(cubeCrossCellAt(40, 100, layout)?.spaceboxFace).toBe('Down');
    expect(cubeCrossCellAt(2, 2, layout)).toBeNull();
  });
});

describe('switching between 1-Face (All) and 6-Face Cross', () => {
  function singleTall(): StudioProject {
    const p = createPresetProject('furnace_core');
    const box = createBoxElement({ from: [-0.5, -1, -0.5], to: [0.5, 1, 0.5] });
    const t = slot('main', 32, 64, [120, 0, 0]);
    p.textures = undefined;
    p.texture = t;
    for (const f of FACES) box.faces[f].uv = [0, 0, 32, 64];
    p.elements = [box];
    p.meta.cubeMapping = 'single';
    return p;
  }

  it('1 -> 6 copies every face at its native size', () => {
    const p = singleTall();
    expect(switchCubeMapping(p, 'six_face')).toBe(true);
    expect(detectCubeMapping(p)).toBe('six_face');
    expect(p.textures!.map((s) => `${s.width}x${s.height}`)).toEqual(Array(6).fill('32x64'));
  });

  it('1 -> 6 -> 1 without edits gives back the same texture', () => {
    const p = singleTall();
    const before = p.texture.on.slice();
    switchCubeMapping(p, 'six_face');
    expect(facesDifferingFromForward(p)).toEqual([]);
    switchCubeMapping(p, 'single');
    expect([p.texture.width, p.texture.height]).toEqual([32, 64]);
    expect(Array.from(p.texture.on)).toEqual(Array.from(before));
  });

  it('reports which faces 1-Face would replace', () => {
    const p = singleTall();
    switchCubeMapping(p, 'six_face');
    const box = p.elements[0] as StudioBox;
    paintPixel(findTextureSlot(p, box.faces.up.textureId), 0, 0, [0, 255, 0, 255], 'on', 'on');
    expect(facesDifferingFromForward(p)).toEqual(['up']);
  });

  it('scales all face textures alike when the resolution changes', () => {
    const p = vendingLike();
    expect(scaleCubeFaceTextures(p, 0.5)).toBe(16);
    expect(findTextureSlot(p, 'front').height).toBe(32);
    expect(findTextureSlot(p, 'top').width).toBe(16);
    const box = p.elements[0] as StudioBox;
    expect(box.faces.south.uv).toEqual([0, 0, 16, 32]);
    expect(box.faces.up.uv).toEqual([0, 0, 16, 16]);
  });
});

describe('viewport fit', () => {
  it('keeps the base FOV for wide viewports and widens it for tall ones', () => {
    expect(containFov(1.6)).toBe(45);
    expect(containFov(1)).toBe(45);
    // Half as wide as tall: the horizontal view stays at 45 degrees, so the vertical one grows.
    const fov = containFov(0.5);
    const hFov = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * 0.5) * 180) / Math.PI;
    expect(hFov).toBeCloseTo(45, 5);
    expect(containFov(0.05)).toBe(110);
  });
});

describe('Whole-face tools on a 6-Face cube', () => {
  it('targets only the selected face texture, and names every face that shares it', () => {
    const p = vendingLike();
    const side = cubeFaceTargets(p, 'east');
    expect(side.slots.map((s) => s.id)).toEqual(['side']);
    expect(side.faces.sort()).toEqual(['east', 'north', 'west']);
    const front = cubeFaceTargets(p, 'south');
    expect(front.slots.map((s) => s.id)).toEqual(['front']);
    expect(front.faces).toEqual(['south']);
  });

  it('targets every visible face texture once when no face is selected', () => {
    const p = vendingLike();
    (p.elements[0] as StudioBox).faces.down.hidden = true;
    const all = cubeFaceTargets(p, null);
    expect(all.slots.map((s) => s.id).sort()).toEqual(['front', 'side', 'top']);
    expect(all.faces).toHaveLength(5);
  });
});
