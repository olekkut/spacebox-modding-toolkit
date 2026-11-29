import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseLooseJson } from '../src/core/gameset';
import { buildPlanGenerator, computeWorldSeed, planSector, sectorId, selectBiome } from '../src/core/biome-map';
import { local } from './local-paths';

const genDir = local.gameSet ? join(local.gameSet, 'Generation') : '';
const readDir = (d: string) => (existsSync(d) ? readdirSync(d).filter((n) => n.endsWith('.json')).map((n) => parseLooseJson(readFileSync(join(d, n), 'utf8')) as Record<string, unknown>) : []);

describe('biome map seeds', () => {
  it('hashes seed text like the game and keeps integer seeds', () => {
    expect(computeWorldSeed('12345')).toBe(12345);
    expect(computeWorldSeed('-7')).toBe(-7);
    let h = 23;
    for (const c of 'spacebox') h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
    expect(computeWorldSeed('spacebox')).toBe(h);
    expect(typeof sectorId(1, 0, 0, 0)).toBe('bigint');
  });

  it('weights rule biomes by SpawnChance within their distance range', () => {
    const a: any = { id: 'a', spawnChance: 60, distance: { min: 0, max: 0 } };
    const b: any = { id: 'b', spawnChance: 30, distance: { min: 3000, max: 0 } };
    expect(selectBiome([a, b], 255, 100, null)).toBe(a); // b out of range
    expect(selectBiome([a, b], 0, 5000, null)).toBe(a);
    expect(selectBiome([a, b], 255, 5000, null)).toBe(b);
  });
});

describe.skipIf(!local.gameSet)('Default GameSet biome map (seed "spacebox", sector 0,0,0)', () => {
  let cachedPlan: ReturnType<typeof planSector> | null = null;
  const getPlan = () => {
    if (!cachedPlan) {
      const gen = buildPlanGenerator(
        parseLooseJson(readFileSync(join(genDir, 'generator.json'), 'utf8')) as Record<string, unknown>,
        readDir(join(genDir, 'Biomes')),
        readDir(join(genDir, 'Asteroids')),
      );
      cachedPlan = planSector(gen, 'spacebox', [0, 0, 0], 2);
    }
    return cachedPlan;
  };

  it('places the same number of asteroids as the in-game editor (2146)', () => {
    expect(getPlan().asteroids.length).toBe(2146);
  });

  it('shows Dense Cluster at blocks x 1152, z 2688 on height slice 64', () => {
    const b = getPlan().map.get(1152 / 64, 64, 2688 / 64);
    expect(b?.id).toBe('dense_cluster');
  });
});
