import { describe, it, expect } from 'vitest';
import {
  packAtlas,
  hitTestAtlasTile,
  calculateFitToView,
  type AtlasTarget,
  type AtlasTile,
  type PackedAtlas,
} from '../helpers/fixtures';

describe('Tier 1: Feature 13 - Atlas Inspector & Texture Packing', () => {
  it('Test 1: 4 distinct atlas targets schema (Blocks, Blocks emission, Items, Items emission)', () => {
    const validTargets: AtlasTarget[] = [
      'Blocks',
      'Blocks emission',
      'Items',
      'Items emission',
    ];

    expect(validTargets).toHaveLength(4);

    for (const target of validTargets) {
      const sampleTextures = [
        { id: `tex_${target}_1`, name: `Texture 1 (${target})`, width: 32, height: 32 },
        { id: `tex_${target}_2`, name: `Texture 2 (${target})`, width: 32, height: 32 },
      ];

      const packed = packAtlas(sampleTextures, target, 512);
      expect(packed.target).toBe(target);
      expect(packed.textureCount).toBe(2);
      expect(packed.tiles).toHaveLength(2);
      expect(packed.tiles[0]!.target).toBe(target);
      expect(packed.tiles[1]!.target).toBe(target);
      expect(packed.width).toBeGreaterThanOrEqual(64);
      expect(packed.height).toBeGreaterThanOrEqual(32);
    }
  });

  it('Test 2: Texture tile coordinate and dimension hit-testing (hover bounding box, tile name, dimensions)', () => {
    const sampleTextures = [
      { id: 'hull_iron', name: 'Iron Hull', width: 32, height: 32 },
      { id: 'door_titanium', name: 'Titanium Door', width: 34, height: 64 },
      { id: 'window_glass', name: 'Glass Window', width: 32, height: 32 },
    ];

    // Pack into atlas with max width 512 so all tiles are placed on row 0
    const atlas = packAtlas(sampleTextures, 'Blocks', 512);

    // Tile 0: (0, 0, 32, 32)
    // Tile 1: (32, 0, 34, 64)
    // Tile 2: (66, 0, 32, 32)
    const t0 = atlas.tiles[0]!;
    const t1 = atlas.tiles[1]!;
    const t2 = atlas.tiles[2]!;

    expect(t0.x).toBe(0);
    expect(t0.y).toBe(0);
    expect(t1.x).toBe(32);
    expect(t1.y).toBe(0);
    expect(t2.x).toBe(66);
    expect(t2.y).toBe(0);

    // Hit-test inside Tile 0
    const hit0 = hitTestAtlasTile(atlas, 16, 16);
    expect(hit0).not.toBeNull();
    expect(hit0?.id).toBe('hull_iron');
    expect(hit0?.width).toBe(32);
    expect(hit0?.height).toBe(32);

    // Hit-test inside Tile 1 (Titanium Door, 34x64 at x=32)
    const hit1 = hitTestAtlasTile(atlas, 50, 40);
    expect(hit1).not.toBeNull();
    expect(hit1?.id).toBe('door_titanium');
    expect(hit1?.name).toBe('Titanium Door');
    expect(hit1?.width).toBe(34);
    expect(hit1?.height).toBe(64);

    // Hit-test boundary: upper-left inclusive (x=32, y=0)
    const hit1Edge = hitTestAtlasTile(atlas, 32, 0);
    expect(hit1Edge?.id).toBe('door_titanium');

    // Bottom-right exclusive: (x = 32 + 34 = 66, y = 64) is outside Tile 1
    const hitOutside = hitTestAtlasTile(atlas, 66, 64);
    expect(hitOutside?.id).not.toBe('door_titanium');

    // Hit-test in empty canvas area
    const hitEmpty = hitTestAtlasTile(atlas, 300, 300);
    expect(hitEmpty).toBeNull();
  });

  it('Test 3: Atlas packing dimension calculation and slot positioning without overlap', () => {
    // 8 tiles of varied dimensions
    const textures = [
      { id: 't1', name: 't1', width: 64, height: 64 },
      { id: 't2', name: 't2', width: 64, height: 64 },
      { id: 't3', name: 't3', width: 32, height: 32 },
      { id: 't4', name: 't4', width: 32, height: 64 },
      { id: 't5', name: 't5', width: 128, height: 64 },
      { id: 't6', name: 't6', width: 16, height: 16 },
      { id: 't7', name: 't7', width: 64, height: 32 },
      { id: 't8', name: 't8', width: 32, height: 32 },
    ];

    const maxRowWidth = 256;
    const packed = packAtlas(textures, 'Blocks', maxRowWidth);

    // Dimensions must be powers of two
    const isPowerOfTwo = (v: number) => (v & (v - 1)) === 0 && v > 0;
    expect(isPowerOfTwo(packed.width)).toBe(true);
    expect(isPowerOfTwo(packed.height)).toBe(true);

    // Verify ZERO overlap between any two packed tiles
    for (let i = 0; i < packed.tiles.length; i++) {
      const a = packed.tiles[i]!;
      // Tile must be within atlas bounds
      expect(a.x + a.width).toBeLessThanOrEqual(packed.width);
      expect(a.y + a.height).toBeLessThanOrEqual(packed.height);

      for (let j = i + 1; j < packed.tiles.length; j++) {
        const b = packed.tiles[j]!;
        const separated =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;

        expect(separated).toBe(true);
      }
    }
  });

  it('Test 4: Zoom scaling and fit-to-view calculation', () => {
    // 4.1 Atlas larger than viewport: scale down to fit
    const largeAtlas = { width: 2048, height: 1024 };
    const viewport = { width: 1024, height: 768 };
    const fit1 = calculateFitToView(largeAtlas.width, largeAtlas.height, viewport.width, viewport.height);
    // scaleX = 1024 / 2048 = 0.5, scaleY = 768 / 1024 = 0.75 -> min is 0.5
    expect(fit1.fitScale).toBe(0.5);
    expect(fit1.scale).toBe(0.5);

    // 4.2 Atlas smaller than viewport: scale up to fit
    const smallAtlas = { width: 256, height: 256 };
    const largeViewport = { width: 1024, height: 1024 };
    const fit2 = calculateFitToView(smallAtlas.width, smallAtlas.height, largeViewport.width, largeViewport.height);
    expect(fit2.fitScale).toBe(4.0);
    expect(fit2.scale).toBe(4.0);

    // 4.3 Extremely huge atlas: clamped to minimum zoom (0.05)
    const giantAtlas = { width: 65536, height: 65536 };
    const tinyViewport = { width: 100, height: 100 };
    const fitClampMin = calculateFitToView(giantAtlas.width, giantAtlas.height, tinyViewport.width, tinyViewport.height);
    expect(fitClampMin.scale).toBe(0.05);

    // 4.4 Extremely tiny atlas: clamped to maximum zoom (10.0)
    const tinyAtlas = { width: 4, height: 4 };
    const hugeViewport = { width: 4000, height: 4000 };
    const fitClampMax = calculateFitToView(tinyAtlas.width, tinyAtlas.height, hugeViewport.width, hugeViewport.height);
    expect(fitClampMax.scale).toBe(10.0);
  });

  it('Test 5: Atlas recompile on GameSet texture changes or reload', () => {
    let textureList = [
      { id: 'hull_iron', name: 'Iron Hull', width: 32, height: 32 },
      { id: 'hull_copper', name: 'Copper Hull', width: 32, height: 32 },
    ];

    // Initial compile
    const atlasInitial = packAtlas(textureList, 'Blocks', 1024);
    expect(atlasInitial.textureCount).toBe(2);
    expect(atlasInitial.tiles).toHaveLength(2);

    // Simulate texture addition (new block texture added)
    textureList = [
      ...textureList,
      { id: 'hull_titanium', name: 'Titanium Hull', width: 64, height: 64 },
    ];
    const atlasAfterAdd = packAtlas(textureList, 'Blocks', 1024);
    expect(atlasAfterAdd.textureCount).toBe(3);
    expect(atlasAfterAdd.tiles.some((t) => t.id === 'hull_titanium')).toBe(true);

    // Simulate texture modification (resolution increased from 32x32 to 64x64)
    textureList = textureList.map((t) =>
      t.id === 'hull_iron' ? { ...t, width: 64, height: 64 } : t
    );
    const atlasAfterResize = packAtlas(textureList, 'Blocks', 1024);
    const ironTile = atlasAfterResize.tiles.find((t) => t.id === 'hull_iron');
    expect(ironTile?.width).toBe(64);
    expect(ironTile?.height).toBe(64);

    // Simulate texture deletion
    textureList = textureList.filter((t) => t.id !== 'hull_copper');
    const atlasAfterDelete = packAtlas(textureList, 'Blocks', 1024);
    expect(atlasAfterDelete.textureCount).toBe(2);
    expect(atlasAfterDelete.tiles.some((t) => t.id === 'hull_copper')).toBe(false);
  });
});
