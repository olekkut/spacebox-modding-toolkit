import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { encode } from 'fast-png';
import { importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { StudioStore } from '../src/ui/studio-store';
import { blockCellSize, flatPanelSize, isGlassBlock, makeGlassTranslucent } from '../src/core/block-shapes';
import { trackPreview, untrackPreview, releaseHiddenPreviews, livePreviewCount, createFadingBlockGrid } from '../src/ui/preview/preview-utils';
import { TILES } from '../src/core/mechworks-tex';
import { buildBlockTexturesRgba } from '../src/core/mechworks-tex';
import { autoUnwrapProject, createPresetProject, cloneStudioProjectForTest } from './helpers/studio-fixtures';
import { local } from './local-paths';

const enc = (s: string) => new TextEncoder().encode(s);
const png = (w = 2, h = 2) => encode({ width: w, height: h, data: new Uint8Array(w * h * 4).fill(200), channels: 4, depth: 8 });

function readTree(root: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const walk = (rel: string) => {
    for (const n of readdirSync(join(root, rel))) {
      const r = rel ? `${rel}/${n}` : n;
      if (statSync(join(root, r)).isDirectory()) walk(r);
      else out[r] = new Uint8Array(readFileSync(join(root, r)));
    }
  };
  walk('');
  return out;
}

describe('item sprite resolution', () => {
  const files: Record<string, Uint8Array> = {
    'config.json': enc('{"ModId":"t"}'),
    'Blocks/A/a/a.json': enc('{"ID":"a"}'),
    'Items/Drills/cobalt_drill/cobalt_drill.json': enc('{"ID":"cobalt_drill","Name":"Cobalt Drill","Type":"drill","Sprite":"drill2"}'),
    'Items/Drills/cobalt_drill/drill2.png': png(),
    'Items/Weapons/assault_rifle/assault_rifle.json': enc('{"ID":"assault_rifle","Name":"AR","Type":"weapon","Sprite":"AR"}'),
    'Items/Weapons/assault_rifle/ar.png': png(),
    'Items/Weapons/assault_rifle/Emissions/ar.png': png(),
    'Items/Ingots/cobalt_ingot/cobalt_ingot.json': enc('{"ID":"cobalt_ingot","Name":"Cobalt Ingot","Sprite":"nothing_matches"}'),
    'Items/Ingots/cobalt_ingot/cobaltIngot.png': png(),
  };

  it('resolves Sprite names (case-insensitive) and the PNG next to the JSON, and keeps emissions apart', () => {
    const store = new StudioStore();
    store.replaceWorkspace(importWorkspaceFromFiles(files), null);
    expect(store.getItemSpriteBytes('cobalt_drill')?.byteLength).toBeGreaterThan(0); // Sprite: drill2
    expect(store.getItemSpriteBytes('assault_rifle')?.byteLength).toBeGreaterThan(0); // Sprite: AR -> ar.png
    expect(store.getItemSpriteBytes('cobalt_ingot')?.byteLength).toBeGreaterThan(0); // beside its JSON
    expect(store.getItemSpriteBytes('does_not_exist')).toBeUndefined();
    expect(store.entities.itemSprites.has('ar')).toBe(true);
    expect(store.entities.emissionTextures.has('ar')).toBe(true);
    expect(store.getItemEmissionBytes('assault_rifle')).toBeDefined();
  });

  it.skipIf(!local.gameSet)('resolves all 113 real Default items', () => {
    const store = new StudioStore();
    store.replaceWorkspace(importWorkspaceFromFiles(readTree(local.gameSet!)), null);
    const missing = Array.from(store.entities.items.keys()).filter((id) => !store.getItemSpriteBytes(id));
    expect(store.entities.items.size).toBe(113);
    expect(missing).toEqual([]);
  });
});

describe('store.getFileBytes', () => {
  it('returns real, non-empty bytes for generated block files and raw files', () => {
    const store = new StudioStore();
    store.replaceWorkspace(importWorkspaceFromFiles({
      'config.json': enc('{"ModId":"t"}'),
      'Blocks/Machines/crate/crate.json': enc('{"ID":"crate","Textures":{"Active":{"All":"crateTex"}}}'),
      'Blocks/Machines/crate/crateTex.png': png(4, 4),
    }), null);
    const gen = store.getGeneratedFiles();
    const pngPath = Object.keys(gen).find((k) => k.endsWith('.png'));
    expect(pngPath).toBeDefined();
    expect(store.getFileBytes(pngPath!)!.byteLength).toBeGreaterThan(8);
    expect(store.getFileBytes('Blocks/Machines/crate/crateTex.png')!.byteLength).toBeGreaterThan(8); // by stem/base name
    store.entities.rawFiles.set('notes.txt', enc('hello'));
    expect(store.getFileBytes('notes.txt')!.byteLength).toBe(5);
    expect(store.getFileBytes('missing/file.bin')).toBeUndefined();
  });
});

describe('block JSON properties and shapes', () => {
  const door = enc(JSON.stringify({ ID: 'iron_door', Type: 'door', Category: 'doors', Size: { x: 2, y: 2, z: 1 }, Door: { Speed: 1.6 }, Sounds: { Place: 'p', Footsteps: ['a', 'b'] }, TextureFit: true }));
  const frame = enc(JSON.stringify({ ID: 'picture_frame_plastic_1x1', Type: 'frame', CellPixels: 32, Frame: { Width: 1, Height: 1, Pictures: ['x'] }, Textures: { Active: { All: 'edge', Up: 'canvas' } } }));
  const glass = enc(JSON.stringify({ ID: 'big_window', Category: 'windows', IsTransparent: true, Size: { x: 2, y: 2, z: 1 } }));

  it('keeps Size, Frame, Door, Sounds and the full raw JSON', () => {
    const ws = importWorkspaceFromFiles({
      'config.json': enc('{"ModId":"t"}'),
      'Blocks/Doors/iron_door/iron_door.json': door,
      'Blocks/Frames/picture_frame_plastic_1x1/picture_frame_plastic_1x1.json': frame,
      'Blocks/Windows/big_window/big_window.json': glass,
    });
    const byId = (id: string) => ws.projects.find((p) => p.meta.blockId === id)!;
    expect(blockCellSize(byId('iron_door').meta)).toEqual({ x: 2, y: 2, z: 1 });
    expect(blockCellSize(byId('big_window').meta)).toEqual({ x: 2, y: 2, z: 1 });
    expect(byId('iron_door').meta.sounds?.Footsteps).toEqual(['a', 'b']);
    expect(byId('iron_door').meta.textureFit).toBe(true);
    expect(byId('iron_door').meta.door).toEqual({ Speed: 1.6 });
    expect(byId('picture_frame_plastic_1x1').meta.cellPixels).toBe(32);
    expect(byId('picture_frame_plastic_1x1').meta.rawBlockJson?.Type).toBe('frame');
    expect(byId('picture_frame_plastic_1x1').meta.rawType).toBe('frame');
  });

  it('builds a thin slab for frames and signs, a real box for doors, and flags glass', () => {
    const f = flatPanelSize({ blockId: 'picture_frame_plastic_1x1', rawType: 'frame', frame: { Width: 1, Height: 1 } })!;
    expect(f).toEqual({ width: 1, height: 1, depth: 0.08 });
    expect(flatPanelSize({ blockId: 'picture_frame_iron_2x1', rawType: 'frame', frame: { Width: 2, Height: 1 } })!.width).toBe(2);
    expect(flatPanelSize({ blockId: 'sign_panel_wide' })).not.toBeNull();
    expect(flatPanelSize({ blockId: 'iron_door', rawType: 'door', size: { x: 2, y: 2, z: 1 } })).toBeNull();
    expect(isGlassBlock({ blockId: 'window', category: 'windows' })).toBe(true);
    expect(isGlassBlock({ blockId: 'barrier' })).toBe(true);
    expect(isGlassBlock({ blockId: 'iron_block' })).toBe(false);
  });

  it('makes the interior pane of an opaque window translucent and keeps the frame border opaque', () => {
    const w = 16, h = 16;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) { rgba[i * 4] = 30; rgba[i * 4 + 1] = 40; rgba[i * 4 + 2] = 50; rgba[i * 4 + 3] = 255; }
    const out = makeGlassTranslucent(rgba, w, h);
    expect(out[3]).toBe(255); // corner = border
    expect(out[((8 * w) + 8) * 4 + 3]).toBeLessThan(255); // centre pane
    const already = rgba.slice(); already[3] = 100;
    expect(makeGlassTranslucent(already, w, h)[((8 * w) + 8) * 4 + 3]).toBe(255); // textures that carry alpha are left alone
  });
});

describe('WebGL preview lifecycle', () => {
  it('releases previews whose host is hidden and keeps visible ones', () => {
    const disposed: string[] = [];
    const make = (name: string, hidden: boolean) => {
      const p = { dispose() { disposed.push(name); untrackPreview(p); } };
      const host = { isConnected: true, offsetParent: hidden ? null : {} } as unknown as HTMLElement;
      trackPreview(p, () => host);
      return p;
    };
    const before = livePreviewCount();
    const a = make('hidden', true);
    const b = make('visible', false);
    expect(releaseHiddenPreviews()).toBe(1);
    expect(disposed).toEqual(['hidden']);
    expect(livePreviewCount()).toBe(before + 1);
    untrackPreview(b);
    void a;
  });

  it('creates a fading 1:1 grid and updates the footprint offset for odd and even sizes', () => {
    const grid = createFadingBlockGrid({ radius: 6 });
    const u = (grid.mesh.material as unknown as { uniforms: { uOffset: { value: { x: number; y: number } } } }).uniforms.uOffset.value;
    grid.setFootprint(1, 1);
    expect([u.x, u.y]).toEqual([0.5, 0.5]);
    grid.setFootprint(2, 3);
    expect([u.x, u.y]).toEqual([0, 0.5]);
  });
});

describe('MechWorks atlas and Auto-UV', () => {
  it('fills the fourth row of the 128x128 atlas with detail tiles (no blank rows)', () => {
    expect(TILES.BOLTED_PLATE[1]).toBe(96);
    expect(TILES.CONDUIT_RIBS[3]).toBe(128);
    const tex = buildBlockTexturesRgba({
      seed: 1, frame: [120, 124, 130], casing: [140, 140, 146], dark: [40, 42, 48], pipe: [110, 112, 118], drum: [100, 104, 110],
      accent: [180, 140, 60], hazard: [[226, 178, 28], [30, 30, 33]], glow: [60, 214, 96], drumStyle: 'tank', displayStyle: 'terminal',
      glassStyle: 'clear', hasInactive: false, hasEmission: false,
    } as never);
    for (const rect of [TILES.BOLTED_PLATE, TILES.CAUTION_STRIPE, TILES.STATUS_LEDS, TILES.CONDUIT_RIBS]) {
      const [x0, y0] = rect;
      const i = ((y0 + 16) * 128 + (x0 + 16)) * 4;
      expect(tex.active[i + 3]).toBe(255);
      expect(tex.active[i]! + tex.active[i + 1]! + tex.active[i + 2]!).toBeGreaterThan(0);
    }
  });

  it('Auto-UV with preservePixels gives each mesh part its own island and carries the colours over', () => {
    const p = cloneStudioProjectForTest(createPresetProject());
    const W = p.texture.width;
    // two mesh parts sharing one tile region (overlapping UVs)
    const quad = (id: string) => ({ id, kind: 'mesh' as const, name: id, pivot: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number],
      positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uvs: [0, 1, 0.25, 1, 0.25, 0.75, 0, 0.75], indices: [0, 1, 2, 0, 2, 3] });
    p.elements = [quad('m1'), quad('m2')];
    for (let y = 0; y < W * 0.25; y++) for (let x = 0; x < W * 0.25; x++) { const i = (y * W + x) * 4; p.texture.on[i] = 200; p.texture.on[i + 1] = 10; p.texture.on[i + 2] = 10; p.texture.on[i + 3] = 255; }
    autoUnwrapProject(p, { preservePixels: true });
    const box = (el: (typeof p.elements)[number]) => {
      const m = el as { uvs: number[] };
      const xs = m.uvs.filter((_, i) => i % 2 === 0).map((u) => u * W);
      const ys = m.uvs.filter((_, i) => i % 2 === 1).map((v) => (1 - v) * W);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    };
    const [a, b] = [box(p.elements[0]!), box(p.elements[1]!)];
    const overlap = a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!;
    expect(overlap).toBe(false);
    const px = (r: number[]) => { const i = (Math.floor((r[1]! + r[3]!) / 2) * W + Math.floor((r[0]! + r[2]!) / 2)) * 4; return p.texture.on[i]!; };
    expect(px(a)).toBe(200);
    expect(px(b)).toBe(200);
  });
});
