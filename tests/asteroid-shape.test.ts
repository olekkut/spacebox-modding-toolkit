import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DotNetRandom, rollAsteroidShape } from '../src/core/asteroid-shape';
import { parseLooseJson } from '../src/core/json';
import { local } from './local-paths';

describe('DotNetRandom', () => {
  it('is deterministic per seed and stays inside its ranges', () => {
    const a = new DotNetRandom(12345);
    const b = new DotNetRandom(12345);
    for (let i = 0; i < 50; i++) expect(a.next(100)).toBe(b.next(100));
    const r = new DotNetRandom(-7);
    for (let i = 0; i < 200; i++) {
      const v = r.next(3, 6);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThan(6);
      const d = r.nextDouble();
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThan(1);
    }
    expect(new DotNetRandom(1).next(1000)).not.toBe(new DotNetRandom(2).next(1000));
  });
});

describe('asteroid shape roll', () => {
  it('reports classic when there is no Shape block', () => {
    expect(rollAsteroidShape(undefined, 12345).description).toBe('Shape: classic (sphere noise)');
  });

  it('forces torus/double kinds by chance and counts craters in range', () => {
    expect(rollAsteroidShape({ Chance: 100, Torus: { Chance: 100 } }, 5).kind).toBe('Torus');
    expect(rollAsteroidShape({ Chance: 100, Double: { Chance: 100 }, Craters: { MinCount: 2, MaxCount: 2 } }, 5)).toMatchObject({ kind: 'Double', craters: 2, lobes: 0 });
    expect(rollAsteroidShape({ Chance: 100, Lobes: { Chance: 100, MinCount: 3, MaxCount: 3 } }, 9).lobes).toBe(3);
  });

  // Reference results of the game's own editor preview for Seed 12345.
  describe.skipIf(!local.gameSet)('matches the native Seed 12345 summaries', () => {
    const read = (id: string) => parseLooseJson(readFileSync(join(local.gameSet!, 'Generation', 'Asteroids', `${id}.json`), 'utf8')) as { Shape?: never };
    it('asteroid_icy -> Blob, 2 lobes, 1 craters', () => {
      expect(rollAsteroidShape(read('asteroid_icy').Shape, 12345).description).toBe('Shape: Blob, 2 lobes, 1 craters');
    });
    it('cheese -> classic (sphere noise)', () => {
      expect(rollAsteroidShape(read('cheese').Shape, 12345).description).toBe('Shape: classic (sphere noise)');
    });
    it('light -> Blob, 2 lobes, 4 craters', () => {
      expect(rollAsteroidShape(read('light').Shape, 12345).description).toBe('Shape: Blob, 2 lobes, 4 craters');
    });
  });
});

import { compareAsteroidWithSbs, type ProceduralAsteroidResult } from '../src/core/asteroid-gen';
import { createGrid } from '../src/core/grid';
import { writeSbs } from '../src/core/sbs';

describe('compareAsteroidWithSbs', () => {
  const sbsOf = (blocks: Record<string, number>): Uint8Array => {
    const total = Object.values(blocks).reduce((a, b) => a + b, 0);
    const g = createGrid([0, 0, 0], [total, 1, 1]);
    g.palette = ['default:void', ...Object.keys(blocks).map((b) => `default:${b}`)];
    let x = 0;
    Object.values(blocks).forEach((n, i) => { for (let k = 0; k < n; k++) g.data[x++] = i + 1; });
    return writeSbs(g, { id: 'a', name: 'a', author: 't', gameVersion: '0.1.5.1', gamesets: ['default'] });
  };
  const genOf = (blocks: Record<string, number>): ProceduralAsteroidResult => {
    const voxels = new Map<string, { x: number; y: number; z: number; blockId: string; layerIndex: number }>();
    let i = 0;
    for (const [id, n] of Object.entries(blocks)) for (let k = 0; k < n; k++) voxels.set(String(i), { x: i++, y: 0, z: 0, blockId: id, layerIndex: 0 });
    return { voxels, composition: {}, bounds: { min: [0, 0, 0], max: [i, 0, 0] }, radius: 1, totalVoxels: i } as ProceduralAsteroidResult;
  };

  it('matches identical compositions and reports differences, ignoring the namespace and air', () => {
    const same = compareAsteroidWithSbs(genOf({ light_rock: 80, ice_rock: 20 }), sbsOf({ light_rock: 80, ice_rock: 20 }));
    expect(same.maxDeltaPct).toBe(0);
    expect(same.matches()).toBe(true);
    const diff = compareAsteroidWithSbs(genOf({ light_rock: 70, ice_rock: 30 }), sbsOf({ light_rock: 80, ice_rock: 20 }));
    expect(diff.maxDeltaPct).toBeCloseTo(10, 5);
    expect(diff.matches(1)).toBe(false);
    expect(diff.matches(11)).toBe(true);
    const kinds = compareAsteroidWithSbs(genOf({ light_rock: 10, iron_ore: 5 }), sbsOf({ light_rock: 10, ice_rock: 5 }));
    expect(kinds.onlyGenerated).toEqual(['iron_ore']);
    expect(kinds.onlySbs).toEqual(['ice_rock']);
  });
});

import { asteroidChunkRange, asteroidChunkSeed, asteroidSeedFromEntityId, generateAsteroidBlocks } from '../src/core/asteroid-voxels';
import { openSimplex2D, openSimplex3D } from '../src/core/fast-noise-simplex';
import { readSbs } from '../src/core/sbs';

describe('asteroid voxel generation', () => {
  const sample = {
    DensityThreshold: 35, NoiseOctaves: 3, NoiseScale: 1, HasCavities: true, HasOreDeposits: true, UsePerlinWorms: true,
    WormSettings: { MinCount: 1, MaxCount: 2, DiameterInBlocks: 3, MaxTunnelLength: 16, PathDeviation: 0.5, StepSize: 1 },
    Shape: { Chance: 100, Lobes: { Chance: 100, MinCount: 1, MaxCount: 2 } },
    Layers: [
      { FillBlockID: 'light_rock', Ratio: 60, Veins: [{ BlockId: 'iron_ore', SpawnChance: 20000, MinVeinSize: 1, MaxVeinSize: 4 }] },
      { FillBlockID: 'heavy_rock', Ratio: 40 },
    ],
  };

  it('is deterministic and only uses the configured blocks', () => {
    const a = generateAsteroidBlocks(sample, 12, 777);
    const b = generateAsteroidBlocks(sample, 12, 777);
    expect(a.total).toBeGreaterThan(500);
    expect([...a.counts]).toEqual([...b.counts]);
    expect(a.volume.data).toEqual(b.volume.data);
    for (const id of a.counts.keys()) expect(['default:light_rock', 'default:heavy_rock', 'default:iron_ore']).toContain(id);
    expect(generateAsteroidBlocks(sample, 12, 778).volume.data).not.toEqual(a.volume.data);
    expect(a.shapeDescription).toMatch(/^Shape: (Blob|Double|Torus)/);
  });

  it('builds the classic sphere-noise asteroid when there is no Shape block', () => {
    const r = generateAsteroidBlocks({ ...sample, Shape: null, UsePerlinWorms: false, HasCavities: false }, 10, 5);
    expect(r.shapeDescription).toBe('Shape: classic (sphere noise)');
    expect(r.total).toBeGreaterThan(300);
    expect(r.bounds!.max[0]).toBeLessThanOrEqual(10);
  });

  it('uses the editor chunk range, 64-bit chunk seeds and bounded simplex noise', () => {
    expect(asteroidChunkRange(62)).toEqual([-1, 0]);
    expect(asteroidChunkRange(64)).toEqual([-1, 1]);
    expect(asteroidSeedFromEntityId(1571506914355138329n)).toBe(1614106393);
    expect(asteroidChunkSeed(12345, 0, 0, 0)).toBe(asteroidChunkSeed(12345n, 0, 0, 0));
    expect(asteroidChunkSeed(12345, -1, 0, 0)).not.toBe(asteroidChunkSeed(12345, 0, 0, 0));
    for (let i = 0; i < 200; i++) {
      expect(Math.abs(openSimplex3D(42, 1, i * 0.37, i * -0.21, i * 0.13))).toBeLessThanOrEqual(1.01);
      expect(Math.abs(openSimplex2D(42, 0.01, i * 3.7, i * -2.1))).toBeLessThanOrEqual(1.01);
    }
  });

  // An asteroid captured from a world created with Seed 12345: entity 1571506914355138329, type `medium`,
  // radius 31. The generator reproduces it block for block (same counts and same cell positions).
  describe.skipIf(!local.gameSet || !local.structures)('matches the game on local files', () => {
    const readAsteroid = (id: string) => parseLooseJson(readFileSync(join(local.gameSet!, 'Generation', 'Asteroids', `${id}.json`), 'utf8')) as Record<string, unknown>;
    const readStructure = (file: string) => readSbs(new Uint8Array(readFileSync(join(local.structures!, file))));
    const isAirName = (n: string) => !n || n.endsWith(':void') || n.endsWith(':air');

    it('reproduces asteroid_seed12345.sbs exactly', () => {
      const entityId = 1571506914355138329n;
      const gen = generateAsteroidBlocks(readAsteroid('medium'), 31, asteroidSeedFromEntityId(entityId), { entityId });
      const { grid } = readStructure('asteroid_seed12345.sbs');

      const real = new Map<string, number>();
      const v = gen.volume;
      let mismatched = 0;
      for (let y = 0; y < grid.size[1]; y++) for (let z = 0; z < grid.size[2]; z++) for (let x = 0; x < grid.size[0]; x++) {
        const name = grid.palette[grid.data[(y * grid.size[2] + z) * grid.size[0] + x]!] ?? '';
        if (isAirName(name)) continue;
        real.set(name, (real.get(name) ?? 0) + 1);
        const gx = x + grid.min[0] - v.min, gy = y + grid.min[1] - v.min, gz = z + grid.min[2] - v.min;
        const inside = gx >= 0 && gy >= 0 && gz >= 0 && gx < v.size && gy < v.size && gz < v.size;
        if (!inside || v.palette[v.data[gx + gy * v.size + gz * v.size * v.size]!] !== name) mismatched++;
      }

      expect(gen.shapeDescription).toBe('Shape: Blob, 3 lobes, 2 craters');
      expect(gen.total).toBe(14851);
      expect(Object.fromEntries(gen.counts)).toEqual(Object.fromEntries(real));
      expect(mismatched).toBe(0);
      expect(gen.bounds).toEqual({ min: [-19, -21, -18], max: [18, 23, 29] });
    });

    it('reads the other captured asteroids with only asteroid blocks', () => {
      const known = new Set<string>();
      for (const id of ['asteroid_icy', 'cheese', 'heavy', 'light', 'medium']) {
        for (const layer of (readAsteroid(id).Layers as Array<{ FillBlockID: string; Veins?: Array<{ BlockId: string }> }>)) {
          known.add(`default:${layer.FillBlockID}`);
          for (const vein of layer.Veins ?? []) known.add(`default:${vein.BlockId}`);
        }
      }
      for (const letter of 'abcdefgh') {
        const { grid, meta } = readStructure(`asteroid${letter}.sbs`);
        let blocks = 0;
        for (let i = 0; i < grid.data.length; i++) {
          const name = grid.palette[grid.data[i]!] ?? '';
          if (isAirName(name)) continue;
          blocks++;
          expect(known.has(name), `asteroid${letter}.sbs: ${name}`).toBe(true);
        }
        expect(blocks).toBe(meta.blocks);
        expect(blocks).toBeGreaterThan(1000);
      }
    });
  });
});
