// What a structure is and where the game uses it, for the World Generation Structures tab (no DOM, no Three.js):
// its generator rules (generator.json Structures), block counts, loot crates, the pools it attaches and the pools,
// rules and mob spawns that use it.

import { decodeStructureBlocksRle, isAirBlockId, type ParsedStructureEntry, type StructurePieceData } from './structures';

/** One generator.json `Structures` rule, read loosely. */
export interface StructureRule {
  structure: string;
  placement: 'Asteroid' | 'Space';
  chance: number;
  minPerSector: number;
  maxPerSector: number;
  minDistance: number;
  maxDistance: number;
  asteroids: string[];
  biomes: string[];
  minAsteroidRadius: number;
  minDepth: number;
  maxDepth: number;
  clearance: number;
  fog: boolean;
}

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The `Structures` rules of generator.json, with the game's defaults filled in. */
export function readStructureRules(generator: unknown): StructureRule[] {
  const list = generator && typeof generator === 'object' ? (generator as Record<string, unknown>).Structures : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const r = raw as Record<string, unknown>;
    if (typeof r.Structure !== 'string' || !r.Structure.trim()) return [];
    return [{
      structure: r.Structure.trim(),
      placement: String(r.Placement ?? '').toLowerCase() === 'space' ? 'Space' : 'Asteroid',
      chance: num(r.Chance, 100),
      minPerSector: num(r.MinPerSector, 0),
      maxPerSector: Math.min(32, num(r.MaxPerSector, 0)),
      minDistance: num(r.MinDistanceFromCenter, 0),
      maxDistance: num(r.MaxDistanceFromCenter, 0),
      asteroids: strs(r.Asteroids),
      biomes: strs(r.Biomes),
      minAsteroidRadius: num(r.MinAsteroidRadius, 0),
      minDepth: num(r.MinDepth, 0),
      maxDepth: num(r.MaxDepth, 1),
      clearance: num(r.Clearance, 48),
      fog: Boolean(r.Fog && typeof r.Fog === 'object'),
    } satisfies StructureRule];
  });
}

/** One line describing where and how often a rule places its structure. */
export function describeStructureRule(r: StructureRule): string {
  const count = r.minPerSector === r.maxPerSector ? `${r.maxPerSector}` : `${r.minPerSector} to ${r.maxPerSector}`;
  const where = r.placement === 'Space'
    ? `floating in space, ${r.clearance} blocks clear of rock and other structures`
    : `inside ${r.asteroids.length ? r.asteroids.join(', ') : 'any'} asteroids of radius ${r.minAsteroidRadius}+, ` +
      `${Math.round(r.minDepth * 100)}-${Math.round(r.maxDepth * 100)}% deep`;
  const dist = r.maxDistance > 0
    ? `${r.minDistance}-${r.maxDistance} blocks from the world centre`
    : r.minDistance > 0 ? `at least ${r.minDistance} blocks from the world centre` : 'at any distance';
  const biomes = r.biomes.length ? `, biomes ${r.biomes.join(', ')}` : '';
  return `${count} per sector (${r.chance}% of sectors), ${where}, ${dist}${biomes}${r.fog ? ', with fog' : ''}`;
}

export interface StructureInfo {
  rules: StructureRule[];
  /** Cells that place a block (not air, not keep). */
  solidCells: number;
  /** Air cells: rooms carved into rock. */
  airCells: number;
  /** Cells left as they are (keep). */
  keepCells: number;
  /** Cells holding a container with a Loot table. */
  lootCrates: number;
  /** Loot tables used, with how many crates use each. */
  lootTables: Array<{ table: string; crates: number }>;
  /** Mobs placed by the palette. */
  mobs: string[];
  /** Pools this piece attaches pieces from (its slots). */
  pools: string[];
  /** Pools that can pick this structure. */
  usedInPools: string[];
  /** Pieces whose slots pick from this pool (pools only). */
  attachedBy: string[];
  /** Mob ids that spawn inside this structure (MobSpawnJSON Structures). */
  spawnedMobs: string[];
}

const isKeep = (b: string | undefined) => (b ?? '').trim().toLowerCase() === 'keep';

/** Block counts of a piece by kind of palette entry. */
function countCells(piece: StructurePieceData) {
  const [sx, sy, sz] = piece.size;
  let cells: ArrayLike<number> = [];
  try {
    cells = decodeStructureBlocksRle(piece.blocksRle, sx * sy * sz);
  } catch {
    cells = [];
  }
  const out = { solidCells: 0, airCells: 0, keepCells: 0, lootCrates: 0 };
  const loot = new Map<string, number>();
  const mobs = new Set<string>();
  for (let i = 0; i < cells.length; i++) {
    const p = piece.palette[cells[i]!];
    if (!p) { out.keepCells++; continue; }
    if (isKeep(p.Block)) out.keepCells++;
    else if (isAirBlockId(p.Block)) out.airCells++;
    else out.solidCells++;
    if (typeof p.Loot === 'string' && p.Loot.trim()) {
      out.lootCrates++;
      loot.set(p.Loot, (loot.get(p.Loot) ?? 0) + 1);
    }
    if (typeof p.Mob === 'string' && p.Mob.trim()) mobs.add(p.Mob.trim());
  }
  return { ...out, lootTables: [...loot].map(([table, crates]) => ({ table, crates })), mobs: [...mobs] };
}

/**
 * Summary of `entry` among `all` structures and pools. `rules` come from readStructureRules; `mobSpawns` maps a mob
 * id to the structure ids its Spawn.Structures lists.
 */
export function structureInfo(
  entry: ParsedStructureEntry,
  all: readonly ParsedStructureEntry[],
  rules: readonly StructureRule[],
  mobSpawns: ReadonlyMap<string, readonly string[]> = new Map(),
): StructureInfo {
  const id = entry.id;
  const usedInPools = all
    .filter((e) => e.kind === 'pool' && (e.pieces.some((p) => p.Structure === id) || e.fallback === id))
    .map((e) => e.id);
  const spawnedMobs = [...mobSpawns].filter(([, ids]) => ids.includes(id)).map(([mob]) => mob);
  const attachedBy = entry.kind === 'pool'
    ? all.filter((e) => e.kind === 'piece' && e.slots.some((s) => s.Pool === id)).map((e) => e.id)
    : [];
  const base = { rules: rules.filter((r) => r.structure === id), usedInPools, attachedBy, spawnedMobs };
  if (entry.kind === 'pool') {
    return { ...base, solidCells: 0, airCells: 0, keepCells: 0, lootCrates: 0, lootTables: [], mobs: [], pools: [] };
  }
  const pools = [...new Set(entry.slots.map((s) => s.Pool).filter((p) => typeof p === 'string' && p))];
  return { ...base, ...countCells(entry), pools };
}

/** The parts of a planned asteroid a structure rule looks at (biome-map.ts PlannedAsteroid). */
export interface RuleAsteroid {
  asteroid: { id: string } | null;
  biome: { id: string };
  radius: number;
  distance: number;
}

const inDistance = (r: StructureRule, d: number) => d >= r.minDistance && (r.maxDistance === 0 || d <= r.maxDistance);

/** Whether an Asteroid-placement rule may build its structure into `a` (type, radius, distance and biome fit). */
export function asteroidFitsRule(r: StructureRule, a: RuleAsteroid): boolean {
  if (r.placement !== 'Asteroid' || !a.asteroid) return false;
  if (r.asteroids.length && !r.asteroids.includes(a.asteroid.id)) return false;
  if (r.biomes.length && !r.biomes.includes(a.biome.id)) return false;
  return a.radius >= r.minAsteroidRadius && inDistance(r, a.distance);
}

/** Whether a rule can place anything in a sector whose nearest and farthest points lie `near`..`far` blocks out. */
export function ruleReachesSector(r: StructureRule, near: number, far: number): boolean {
  return r.maxPerSector > 0 && r.chance > 0 && far >= r.minDistance && (r.maxDistance === 0 || near <= r.maxDistance);
}
