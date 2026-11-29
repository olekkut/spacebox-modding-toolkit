// Sector biome map and asteroid placement, matching the game's GameSet editor "Biome map" tab:
// world seed text -> seed, sector index -> sector id, 128^3 biome cells (64 blocks each) from cellular noise,
// and the per-sector asteroid plan (Poisson disc points filtered by biome density). Pure logic: no DOM, no Three.js.

import { DotNetRandom } from './asteroid-shape';
import { cellularValue3D } from './fast-noise-cellular';

const f = Math.fround;

export const SECTOR_SIZE = 8192;
export const BIOME_MAP_RESOLUTION = 128;
export const BIOME_CELL_BLOCKS = 64;
/** Rule-based worlds (distance rules, density); 1 = old worlds. */
export const GENERATOR_VERSION_RULES = 2;
export const GENERATOR_VERSION_LEGACY = 1;

// ---------------------------------------------------------------------------------------------------------------
// Seeds and ids
// ---------------------------------------------------------------------------------------------------------------

/**
 * World seed from the seed text: an integer string is used as-is, any other text is hashed (23, *31 + char code,
 * 32-bit wrap). Empty text means a random seed in the game; here it returns `fallback`.
 */
export function computeWorldSeed(text: string, fallback = 0): number {
  if (!text || !text.trim()) return fallback | 0;
  const t = text.trim();
  if (/^[+-]?\d+$/.test(t)) {
    const n = Number(t);
    if (n >= -2147483648 && n <= 2147483647) return n | 0;
  }
  let h = 23;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return h;
}

const U64 = (1n << 64n) - 1n;
const mix = (x: bigint): bigint => {
  x &= U64;
  x ^= x >> 30n;
  x = (x * 13787848793156543929n) & U64;
  x ^= x >> 27n;
  x = (x * 10723151780598845931n) & U64;
  x ^= x >> 31n;
  return x;
};
const u32 = (n: number): bigint => BigInt(n >>> 0);
const toSigned64 = (x: bigint): bigint => (x >= 1n << 63n ? x - (1n << 64n) : x);

export function sectorId(worldSeed: number, sx: number, sy: number, sz: number): bigint {
  let n = u32(worldSeed);
  n = mix(n ^ u32(sx));
  n = mix(n ^ u32(sy));
  n = mix(n ^ u32(sz));
  return toSigned64(mix(n));
}

/** .NET `MathF.Round` (banker's rounding) for the asteroid id. */
export function roundHalfEven(v: number): number {
  const r = Math.round(v);
  return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

export function asteroidId(sectorIdValue: bigint, x: number, y: number, z: number): bigint {
  let n = sectorIdValue & U64;
  n = mix(n ^ u32(roundHalfEven(x)));
  n = mix(n ^ u32(roundHalfEven(y)));
  n = mix(n ^ u32(roundHalfEven(z)));
  return mix(n) & 0x7fffffffffffffffn;
}

/** Low 32 bits of an id as a signed int (the seed handed to `System.Random`). */
export const toIntSeed = (id: bigint): number => Number(BigInt.asIntN(32, id));

// ---------------------------------------------------------------------------------------------------------------
// Generator / biome / asteroid settings (only what the map and planner read)
// ---------------------------------------------------------------------------------------------------------------

export interface DistanceRange { min: number; max: number }

export function distanceRange(min: unknown, max: unknown): DistanceRange {
  const mn = Math.max(0, Math.trunc(Number(min) || 0));
  const mxRaw = Math.trunc(Number(max) || 0);
  return { min: mn, max: mxRaw > 0 && mxRaw !== 2147483647 ? Math.max(mn, mxRaw) : 0 };
}

export const rangeContains = (r: DistanceRange, d: number): boolean => !(d < r.min) && (r.max === 0 || d <= r.max);

export interface PlanAsteroid {
  id: string;
  name: string;
  minRadius: number;
  maxRadius: number;
  distance: DistanceRange;
}

export interface PlanBiome {
  id: string;
  name: string;
  spawnChance: number;
  distance: DistanceRange;
  density: number;
  minDistanceBetweenAsteroids: number;
  radiusMultiplier: number;
  color: [number, number, number];
  /** Asteroids in JSON key order with their weight (only ones that exist). */
  asteroids: Array<{ asteroid: PlanAsteroid; chance: number }>;
}

export interface PlanGenerator {
  minAsteroidsInSector: number;
  maxAsteroidsInSector: number;
  rejectionSamples: number;
  minDistanceBetweenAsteroids: number;
  biomesMapNoiseFrequency: number;
  biomes: PlanBiome[];
  fallback: PlanBiome | null;
}

type Json = Record<string, unknown>;
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clampRadius = (r: number) => Math.min(256, Math.max(2, Math.trunc(r)));

/** Builds the planner inputs from the GameSet's generator.json, Biomes/*.json and Asteroids/*.json objects. */
export function buildPlanGenerator(
  generatorJson: Json | null | undefined,
  biomeJsons: Iterable<Json>,
  asteroidJsons: Iterable<Json>,
): PlanGenerator {
  const asteroids = new Map<string, PlanAsteroid>();
  for (const a of asteroidJsons) {
    const id = String(a.Id ?? a.ID ?? '');
    if (!id) continue;
    const mn = clampRadius(num(a.MinRadius, 32));
    asteroids.set(id, {
      id, name: String(a.Name ?? id),
      minRadius: mn,
      maxRadius: Math.max(mn, clampRadius(num(a.MaxRadius, 32))),
      distance: distanceRange(a.MinDistanceFromCenter, a.MaxDistanceFromCenter),
    });
  }
  const biomes = new Map<string, PlanBiome>();
  for (const b of biomeJsons) {
    const id = String(b.Id ?? 'default_biome');
    const c = (b.DebugColor ?? {}) as Json;
    const chances = (b.Asteroids ?? {}) as Record<string, unknown>;
    const list: PlanBiome['asteroids'] = [];
    for (const [k, v] of Object.entries(chances)) {
      const a = asteroids.get(k);
      if (a) list.push({ asteroid: a, chance: Math.max(0, Math.min(255, Math.trunc(num(v, 0)))) });
    }
    const rm = num(b.RadiusMultiplier, 1);
    biomes.set(id, {
      id, name: String(b.Name ?? 'Default Biome'),
      spawnChance: Math.max(0, Math.min(255, Math.trunc(num(b.SpawnChance, 100)))),
      distance: distanceRange(b.MinDistanceFromCenter, b.MaxDistanceFromCenter),
      density: Math.max(0, Math.trunc(num(b.Density, 100))),
      minDistanceBetweenAsteroids: Math.max(0, Math.trunc(num(b.MinDistanceBetweenAsteroids, 0))),
      radiusMultiplier: rm > 0 ? rm : 1,
      color: [num(c.r ?? c.R, 255), num(c.g ?? c.G, 0), num(c.b ?? c.B, 255)],
      asteroids: list,
    });
  }
  const g = generatorJson ?? {};
  const mn = Math.trunc(num(g.MinAsteroidsInSector, 50));
  const mx = Math.trunc(num(g.MaxAsteroidsInSector, 200));
  const ids = Array.isArray(g.Biomes) ? (g.Biomes as unknown[]).map(String) : [];
  const fb = typeof g.FallbackBiome === 'string' && g.FallbackBiome.trim() ? biomes.get(g.FallbackBiome) ?? null : null;
  return {
    minAsteroidsInSector: Math.min(mn, mx),
    maxAsteroidsInSector: Math.max(mn, mx),
    rejectionSamples: Math.trunc(num(g.RejectionSamples, 5)),
    minDistanceBetweenAsteroids: Math.trunc(num(g.MinDistanceBetweenAsteroids, 128)),
    biomesMapNoiseFrequency: num(g.BiomesMapNoiseFrequency, 0.02),
    biomes: ids.map((id) => biomes.get(id)).filter((b): b is PlanBiome => Boolean(b)),
    fallback: fb,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Biome map
// ---------------------------------------------------------------------------------------------------------------

const floatToByte = (v: number): number => Math.trunc(f(f(Math.min(1, Math.max(-1, v)) + 1) * 127.5)) & 0xff;

/** Rule-based pick: weights of biomes whose distance range contains the cell; noise byte selects one. */
export function selectBiome(biomes: readonly PlanBiome[], noiseByte: number, distance: number, fallback: PlanBiome | null): PlanBiome | null {
  let total = 0;
  for (const b of biomes) if (rangeContains(b.distance, distance)) total += b.spawnChance;
  if (total === 0) return fallback;
  const pick = Math.trunc((noiseByte * total) / 256);
  let acc = 0;
  let last: PlanBiome | null = null;
  for (const b of biomes) {
    if (b.spawnChance === 0 || !rangeContains(b.distance, distance)) continue;
    acc += b.spawnChance;
    last = b;
    if (pick < acc) return b;
  }
  return last ?? fallback;
}

/** Old worlds: cumulative byte ranges from SpawnChance (last biome takes the rest). */
export function legacyBiomeRanges(biomes: readonly PlanBiome[]): number[] {
  const total = biomes.reduce((s, b) => s + b.spawnChance, 0);
  if (biomes.length === 0 || total === 0) return [];
  const out: number[] = [];
  let acc = 0;
  biomes.forEach((b, i) => {
    let part = Math.trunc(f(f(b.spawnChance / total) * 255)) & 0xff;
    if (i === biomes.length - 1) part = (255 - acc) & 0xff;
    acc = (acc + part) & 0xff;
    out.push(acc);
  });
  return out;
}

/** 128^3 biome cells of one sector, evaluated lazily (a slice or a lookup only computes what it touches). */
export class SectorBiomeMap {
  private readonly cells = new Int16Array(BIOME_MAP_RESOLUTION ** 3).fill(-2);
  private readonly legacyRanges: number[];
  private readonly rules: boolean;

  constructor(
    readonly gen: PlanGenerator,
    readonly worldSeed: number,
    readonly sector: [number, number, number],
    readonly generatorVersion = GENERATOR_VERSION_RULES,
  ) {
    this.rules = generatorVersion >= GENERATOR_VERSION_RULES;
    this.legacyRanges = legacyBiomeRanges(gen.biomes);
  }

  private biomeIndex(b: PlanBiome | null): number {
    if (!b) return -1;
    const i = this.gen.biomes.indexOf(b);
    return i >= 0 ? i : b === this.gen.fallback ? this.gen.biomes.length : -1;
  }

  private biomeFromIndex(i: number): PlanBiome | null {
    if (i < 0) return null;
    return i < this.gen.biomes.length ? this.gen.biomes[i]! : this.gen.fallback;
  }

  /** Biome of map cell (x, y, z), each 0..127; y is the height slice. */
  get(x: number, y: number, z: number): PlanBiome | null {
    const R = BIOME_MAP_RESOLUTION;
    const k = (x * R + y) * R + z;
    let v = this.cells[k]!;
    if (v === -2) {
      const [sx, sy, sz] = this.sector;
      const wx = f(sx * SECTOR_SIZE + x * BIOME_CELL_BLOCKS);
      const wy = f(sy * SECTOR_SIZE + y * BIOME_CELL_BLOCKS);
      const wz = f(sz * SECTOR_SIZE + z * BIOME_CELL_BLOCKS);
      const b = floatToByte(cellularValue3D(this.worldSeed, this.gen.biomesMapNoiseFrequency, wx, wy, wz));
      let biome: PlanBiome | null;
      if (this.rules) {
        const cx = f(wx + 32), cy = f(wy + 32), cz = f(wz + 32);
        const len = f(Math.sqrt(f(f(f(cx * cx) + f(cy * cy)) + f(cz * cz))));
        biome = selectBiome(this.gen.biomes, b, len, this.gen.fallback);
      } else {
        const r = this.legacyRanges;
        biome = this.gen.biomes.length ? this.gen.biomes[this.gen.biomes.length - 1]! : null;
        for (let i = 0; i < r.length; i++) if (b < r[i]!) { biome = this.gen.biomes[i]!; break; }
      }
      v = this.biomeIndex(biome);
      this.cells[k] = v;
    }
    return this.biomeFromIndex(v);
  }

  /** Biome at a sector-local block position (x, y, z in 0..8192). */
  atLocal(x: number, y: number, z: number): PlanBiome | null {
    const c = (v: number) => Math.min(127, Math.max(0, Math.trunc(f(v / 64))));
    return this.get(c(x), c(y), c(z));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Asteroid plan
// ---------------------------------------------------------------------------------------------------------------

export type V3 = [number, number, number];

/** Poisson disc points inside one 8192^3 sector, sector-local and rounded (banker's rounding). */
export function poissonDiscLocal(seed: number, count: number, rejectionSamples: number, radius: number): V3[] {
  const out: V3[] = [];
  if (count <= 0) return out;
  const rng = new DotNetRandom(seed);
  const r2 = f(radius * radius);
  const point = (): V3 => [0, 0, 0].map(() => roundHalfEven(f(f(rng.nextDouble()) * SECTOR_SIZE))) as V3;
  out.push(point());
  while (out.length < count) {
    let added = false;
    for (let i = 0; i < rejectionSamples; i++) {
      const p = point();
      let ok = true;
      for (let j = 0; j < out.length; j++) {
        const q = out[j]!;
        const dx = f(q[0] - p[0]), dy = f(q[1] - p[1]), dz = f(q[2] - p[2]);
        if (f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz)) < r2) { ok = false; break; }
      }
      if (ok) { out.push(p); added = true; break; }
    }
    if (!added) break;
  }
  return out;
}

/**
 * Old-world points: like {@link poissonDiscLocal} but the stored points are world positions while new candidates
 * are compared sector-local (kept as the game does it), so spacing is only enforced in sector 0,0,0.
 */
export function poissonDiscLegacy(seed: number, count: number, rejectionSamples: number, radius: number, origin: V3): V3[] {
  const out: V3[] = [];
  const rng = new DotNetRandom(seed);
  const r2 = f(radius * radius);
  const point = (): V3 => [0, 0, 0].map(() => roundHalfEven(f(f(rng.nextDouble()) * SECTOR_SIZE))) as V3;
  const add = (p: V3) => out.push([f(origin[0] + p[0]), f(origin[1] + p[1]), f(origin[2] + p[2])]);
  add(point());
  while (out.length < count) {
    let added = false;
    for (let i = 0; i < rejectionSamples; i++) {
      const p = point();
      let ok = true;
      for (const q of out) {
        const dx = f(q[0] - p[0]), dy = f(q[1] - p[1]), dz = f(q[2] - p[2]);
        if (f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz)) < r2) { ok = false; break; }
      }
      if (ok) { add(p); added = true; break; }
    }
    if (!added) break;
  }
  return out;
}

export interface PlannedAsteroid {
  id: bigint;
  /** Sector-local position (0..8192). */
  local: V3;
  world: V3;
  biome: PlanBiome;
  asteroid: PlanAsteroid | null;
  radius: number;
  /** Distance of the world position from the world centre. */
  distance: number;
}

export interface SectorPlan {
  worldSeed: number;
  sectorId: bigint;
  origin: V3;
  map: SectorBiomeMap;
  asteroids: PlannedAsteroid[];
}

const maxDensity = (g: PlanGenerator): number =>
  g.biomes.reduce((m, b) => Math.max(m, b.density), g.fallback?.density ?? 0);

function selectAsteroid(biome: PlanBiome, distance: number, rng: DotNetRandom): PlanAsteroid | null {
  let total = 0;
  for (const c of biome.asteroids) if (rangeContains(c.asteroid.distance, distance)) total += c.chance;
  if (total === 0) return null;
  const pick = rng.next(total);
  let acc = 0;
  for (const c of biome.asteroids) {
    if (!rangeContains(c.asteroid.distance, distance)) continue;
    acc += c.chance;
    if (pick < acc) return c.asteroid;
  }
  return null;
}

/** Builds the biome map of a sector and the asteroids the game would place in it (the editor's Biome map tab). */
export function planSector(
  gen: PlanGenerator,
  seedText: string,
  sector: V3,
  generatorVersion = GENERATOR_VERSION_RULES,
): SectorPlan {
  const worldSeed = computeWorldSeed(seedText);
  const sid = sectorId(worldSeed, sector[0], sector[1], sector[2]);
  const origin: V3 = [sector[0] * SECTOR_SIZE, sector[1] * SECTOR_SIZE, sector[2] * SECTOR_SIZE];
  const map = new SectorBiomeMap(gen, worldSeed, sector, generatorVersion);
  const seed = toIntSeed(sid);
  const asteroids: PlannedAsteroid[] = [];

  if (generatorVersion >= GENERATOR_VERSION_RULES) {
    const dmax = maxDensity(gen);
    if (dmax === 0) return { worldSeed, sectorId: sid, origin, map, asteroids };
    const rng = new DotNetRandom(seed);
    const n = rng.next(gen.minAsteroidsInSector, gen.maxAsteroidsInSector);
    const count = Math.min(2147483647, Math.trunc((n * dmax) / 100));
    for (const local of poissonDiscLocal(seed, count, gen.rejectionSamples, gen.minDistanceBetweenAsteroids)) {
      const world: V3 = [f(origin[0] + local[0]), f(origin[1] + local[1]), f(origin[2] + local[2])];
      const id = asteroidId(sid, world[0], world[1], world[2]);
      const biome = map.atLocal(local[0], local[1], local[2]);
      if (!biome || biome.asteroids.length === 0) continue;
      const r2 = new DotNetRandom(toIntSeed(id));
      if (!(r2.next(dmax) < biome.density)) continue;
      if (biome.minDistanceBetweenAsteroids > gen.minDistanceBetweenAsteroids) {
        const lim = f(biome.minDistanceBetweenAsteroids * biome.minDistanceBetweenAsteroids);
        if (asteroids.some((a) => {
          const dx = f(a.local[0] - local[0]), dy = f(a.local[1] - local[1]), dz = f(a.local[2] - local[2]);
          return f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz)) < lim;
        })) continue;
      }
      const dist = f(Math.sqrt(f(f(f(world[0] * world[0]) + f(world[1] * world[1])) + f(world[2] * world[2]))));
      const ast = selectAsteroid(biome, dist, r2);
      if (!ast) continue;
      const raw = r2.next(ast.minRadius, ast.maxRadius + 1);
      asteroids.push({
        id, local, world, biome, asteroid: ast, distance: dist,
        radius: clampRadius(roundHalfEven(f(raw * f(biome.radiusMultiplier)))),
      });
    }
  } else {
    const rng = new DotNetRandom(seed);
    const n = rng.next(gen.minAsteroidsInSector, gen.maxAsteroidsInSector);
    for (const world of poissonDiscLegacy(seed, n, gen.rejectionSamples, gen.minDistanceBetweenAsteroids, origin)) {
      const local: V3 = [f(world[0] - origin[0]), f(world[1] - origin[1]), f(world[2] - origin[2])];
      const biome = map.atLocal(local[0], local[1], local[2]);
      if (!biome || biome.asteroids.length === 0) continue;
      const dist = f(Math.sqrt(f(f(f(world[0] * world[0]) + f(world[1] * world[1])) + f(world[2] * world[2]))));
      asteroids.push({ id: asteroidId(sid, world[0], world[1], world[2]), local, world, biome, asteroid: null, radius: 0, distance: dist });
    }
  }
  return { worldSeed, sectorId: sid, origin, map, asteroids };
}
