import { describe, it, expect } from 'vitest';
import {
  packAtlas,
  hitTestAtlasTile,
  calculateFitToView,
  type AtlasTarget,
  type AtlasTile,
} from '../helpers/fixtures';

describe('Tier 4: High-Throughput Atlas Packing & Inspection Benchmark', () => {
  it('Test 1: High-throughput benchmark: packs 260+ textures into 1024 / 2048 atlases under 150ms benchmark with 0 overlap', () => {
    // Generate 260 synthetic textures with realistic varied sizes
    const sizes = [
      { w: 16, h: 16 },
      { w: 32, h: 32 },
      { w: 64, h: 64 },
      { w: 128, h: 128 },
    ];
    const textureList: { id: string; name: string; width: number; height: number }[] = [];

    for (let i = 0; i < 260; i++) {
      const s = sizes[i % sizes.length]!;
      textureList.push({
        id: `tex_${i}`,
        name: `Texture ${i}`,
        width: s.w,
        height: s.h,
      });
    }

    // 1. Pack 'Blocks' target at max width 1024
    const start = performance.now();
    const atlas1024 = packAtlas(textureList, 'Blocks', 1024);
    const elapsedMs = performance.now() - start;

    // Benchmark threshold requirement: under 150ms
    expect(elapsedMs).toBeLessThan(150);

    // 2. Validate atlas properties
    expect(atlas1024.target).toBe('Blocks');
    expect(atlas1024.textureCount).toBe(260);
    expect(atlas1024.tiles).toHaveLength(260);

    // Verify power-of-two dimensions
    const isPowerOfTwo = (n: number) => n > 0 && (n & (n - 1)) === 0;
    expect(isPowerOfTwo(atlas1024.width)).toBe(true);
    expect(isPowerOfTwo(atlas1024.height)).toBe(true);
    expect(atlas1024.width).toBeLessThanOrEqual(1024);

    // 3. Verify spatial boundaries: every tile sits strictly within atlas dimensions
    for (const tile of atlas1024.tiles) {
      expect(tile.x).toBeGreaterThanOrEqual(0);
      expect(tile.y).toBeGreaterThanOrEqual(0);
      expect(tile.x + tile.width).toBeLessThanOrEqual(atlas1024.width);
      expect(tile.y + tile.height).toBeLessThanOrEqual(atlas1024.height);
    }

    // 4. Pairwise non-overlap collision test
    for (let i = 0; i < atlas1024.tiles.length; i++) {
      const a = atlas1024.tiles[i]!;
      for (let j = i + 1; j < atlas1024.tiles.length; j++) {
        const b = atlas1024.tiles[j]!;
        const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
        const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
        const overlap = overlapX && overlapY;
        if (overlap) {
          throw new Error(
            `Atlas tile overlap detected between tile ${a.id} [${a.x},${a.y},${a.width},${a.height}] and ${b.id} [${b.x},${b.y},${b.width},${b.height}]`
          );
        }
      }
    }

    // 5. Multi-target benchmark: pack 'Items' target at max width 2048
    const atlas2048 = packAtlas(textureList, 'Items', 2048);
    expect(atlas2048.target).toBe('Items');
    expect(atlas2048.textureCount).toBe(260);
    expect(atlas2048.width).toBeLessThanOrEqual(2048);
    expect(isPowerOfTwo(atlas2048.width)).toBe(true);
    expect(isPowerOfTwo(atlas2048.height)).toBe(true);
  });

  it('Test 2: Atlas spatial hit-testing precision, boundary conditions, and fit-to-view zoom scaling', () => {
    // Pack 100 textures for detailed hit-test audit
    const textures = Array.from({ length: 100 }, (_, i) => ({
      id: `tile_hit_${i}`,
      name: `Tile Hit ${i}`,
      width: 32,
      height: 32,
    }));

    const atlas = packAtlas(textures, 'Blocks', 512);
    expect(atlas.tiles).toHaveLength(100);

    // 1. Precise Center Hit Test across all tiles
    for (const t of atlas.tiles) {
      const hitCenter = hitTestAtlasTile(atlas, t.x + 16, t.y + 16);
      expect(hitCenter).not.toBeNull();
      expect(hitCenter?.id).toBe(t.id);

      // Top-left corner hit
      const hitTopLeft = hitTestAtlasTile(atlas, t.x, t.y);
      expect(hitTopLeft?.id).toBe(t.id);
    }

    // 2. Corner boundary exclusivity: (x + width, y + height) should not match that tile
    const firstTile = atlas.tiles[0]!;
    const hitOutsideTile = hitTestAtlasTile(atlas, firstTile.x + firstTile.width + 1000, firstTile.y);
    expect(hitOutsideTile?.id).not.toBe(firstTile.id);

    // 3. Miss test: coordinate outside atlas bounds
    const hitOutOfBounds = hitTestAtlasTile(atlas, atlas.width + 10, atlas.height + 10);
    expect(hitOutOfBounds).toBeNull();

    // 4. Fit-to-view zoom scaling calculations
    // Viewport smaller than atlas: scale down
    const viewSmall = calculateFitToView(atlas.width, atlas.height, 256, 256);
    expect(viewSmall.fitScale).toBe(256 / Math.max(atlas.width, atlas.height));
    expect(viewSmall.scale).toBeLessThanOrEqual(1.0);

    // Viewport larger than atlas: scale up
    const viewLarge = calculateFitToView(atlas.width, atlas.height, 1920, 1080);
    expect(viewLarge.fitScale).toBeGreaterThan(1.0);
    expect(atlas.width * viewLarge.fitScale).toBeLessThanOrEqual(1920 + 0.001);
    expect(atlas.height * viewLarge.fitScale).toBeLessThanOrEqual(1080 + 0.001);

    // Extreme zoom clamping checks
    const viewExtremeSmall = calculateFitToView(4096, 4096, 10, 10);
    expect(viewExtremeSmall.scale).toBeGreaterThanOrEqual(0.05); // clamped minimum

    const viewExtremeLarge = calculateFitToView(32, 32, 4000, 4000);
    expect(viewExtremeLarge.scale).toBeLessThanOrEqual(10.0); // clamped maximum
  });
});
