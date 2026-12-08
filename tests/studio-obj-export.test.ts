import { describe, expect, it } from 'vitest';
import {
  buildObjPngExport,
  createBoxElement,
  createPresetProject,
  type StudioFaceName,
  type StudioProject,
  type StudioTextureSlot,
} from '../src/core/model-studio';
import { decode } from 'fast-png';

function decodePng(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const img = decode(png);
  const ch = img.channels;
  const src = img.data as Uint8Array;
  const rgba = new Uint8Array(img.width * img.height * 4);
  for (let i = 0, j = 0; i < img.width * img.height; i++, j += ch) {
    rgba[i * 4] = src[j]!; rgba[i * 4 + 1] = src[j + 1]!; rgba[i * 4 + 2] = src[j + 2]!; rgba[i * 4 + 3] = ch === 4 ? src[j + 3]! : 255;
  }
  return { width: img.width, height: img.height, rgba };
}

function solidSlot(id: string, w: number, h: number, rgb: [number, number, number]): StudioTextureSlot {
  const n = w * h * 4;
  const on = new Uint8Array(n);
  for (let i = 0; i < n; i += 4) { on[i] = rgb[0]; on[i + 1] = rgb[1]; on[i + 2] = rgb[2]; on[i + 3] = 255; }
  return { id, name: `${id}.png`, width: w, height: h, on, off: new Uint8Array(n), em: new Uint8Array(n) };
}

/** A 6-Face cube: red front, green sides and back, blue top and bottom, each in its own texture. */
function sixFaceCube(): StudioProject {
  const p = createPresetProject('furnace_core');
  const box = createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] });
  const front = solidSlot('front', 32, 32, [220, 0, 0]);
  const side = solidSlot('side', 32, 32, [0, 220, 0]);
  const top = solidSlot('top', 16, 16, [0, 0, 220]);
  p.textures = [front, side, top];
  p.texture = side;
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

/** Colour under the centre of every triangle of the .obj, keyed by the triangle's normal axis. */
function sampleObj(obj: string, png: Uint8Array): Map<string, Set<string>> {
  const img = decodePng(png);
  const vt: [number, number][] = [];
  const vn: [number, number, number][] = [];
  const out = new Map<string, Set<string>>();
  for (const line of obj.split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'vt') vt.push([Number(p[1]), Number(p[2])]);
    else if (p[0] === 'vn') vn.push([Number(p[1]), Number(p[2]), Number(p[3])]);
    else if (p[0] === 'f') {
      const refs = p.slice(1).map((t) => t.split('/').map(Number));
      const u = refs.reduce((s, r) => s + vt[r[1]! - 1]![0], 0) / refs.length;
      const v = refs.reduce((s, r) => s + vt[r[1]! - 1]![1], 0) / refs.length;
      const n = vn[refs[0]![2]! - 1]!;
      const axis = n[0] > 0.5 ? '+x' : n[0] < -0.5 ? '-x' : n[1] > 0.5 ? '+y' : n[1] < -0.5 ? '-y' : n[2] > 0.5 ? '+z' : '-z';
      const x = Math.min(img.width - 1, Math.floor(u * img.width));
      const y = Math.min(img.height - 1, Math.floor((1 - v) * img.height));
      const i = (y * img.width + x) * 4;
      const key = `${img.rgba[i]},${img.rgba[i + 1]},${img.rgba[i + 2]}`;
      if (!out.has(axis)) out.set(axis, new Set());
      out.get(axis)!.add(key);
    }
  }
  return out;
}

describe('.obj + .png export', () => {
  it('bakes every face texture into the one .png, so each face samples its own colour', () => {
    const { obj, png } = buildObjPngExport(sixFaceCube());
    const seen = sampleObj(obj, png);
    expect([...seen.get('+z')!]).toEqual(['220,0,0']);
    for (const axis of ['-z', '+x', '-x']) expect([...seen.get(axis)!]).toEqual(['0,220,0']);
    for (const axis of ['+y', '-y']) expect([...seen.get(axis)!]).toEqual(['0,0,220']);
  });

  it('keeps a single-texture block as it is', () => {
    const p = createPresetProject('furnace_core');
    const { obj, png } = buildObjPngExport(p);
    const img = decodePng(png);
    expect([img.width, img.height]).toEqual([p.texture.width, p.texture.height]);
    expect(obj).toContain(`o ${p.meta.blockId}`);
  });
});
