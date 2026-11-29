// Pure TypeScript models and algorithms for Loot drop tables and deterministic PRNG rolls.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

export interface LootEntry {
  ID: string;
  Probability: number; // 0-100
  MinCount: number;
  MaxCount: number;
  [key: string]: unknown;
}

export type LootTable = LootEntry[];

export interface RolledLoot {
  id: string;
  item: string;
  count: number;
}

/**
 * Creates a deterministic 32-bit Mulberry32 pseudo-random number generator.
 * Produces floats in the range [0, 1).
 */
export function createMulberry32(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const createSeededRng = createMulberry32;

/**
 * Evaluates loot drop table deterministically using a seed number or custom RNG function.
 * Clamps counts and optionally caps max slots returned.
 */
export function rollLootTable(
  table: LootTable,
  seedOrRng: number | (() => number) = Math.random,
  maxSlots?: number
): RolledLoot[] {
  const rng = typeof seedOrRng === 'function' ? seedOrRng : createMulberry32(seedOrRng);
  const drops: RolledLoot[] = [];

  for (const entry of table) {
    if (maxSlots !== undefined && drops.length >= maxSlots) {
      break;
    }

    if (entry.Probability <= 0) {
      continue;
    }

    const roll = rng() * 100;
    if (roll < entry.Probability) {
      let min = entry.MinCount;
      let max = entry.MaxCount;

      // Handle inverted bounds where MaxCount < MinCount
      if (min > max) {
        min = Math.min(entry.MinCount, entry.MaxCount);
        max = Math.max(entry.MinCount, entry.MaxCount);
      }

      const count = Math.floor(rng() * (max - min + 1)) + min;
      if (count > 0) {
        drops.push({
          id: entry.ID,
          item: entry.ID,
          count,
        });
      }
    }
  }

  return drops;
}

export const rollLoot = rollLootTable;

export interface MultiTrialEntryResult {
  id: string;
  expectedProbability: number;
  dropCount: number;
  dropRate: number;
  totalCount: number;
  averageCount: number;
  minObserved: number;
  maxObserved: number;
}

export interface MultiTrialSimulationResult {
  trials: number;
  entries: MultiTrialEntryResult[];
}

/**
 * Executes a multi-trial Monte Carlo simulation on a loot table to inspect
 * frequency distributions, empirical probabilities, and count statistics.
 */
export function simulateMultiTrialLoot(
  table: LootTable,
  trials: number,
  startSeed = 1
): MultiTrialSimulationResult {
  const trialCount = Math.max(1, Math.floor(trials));
  const statsMap = new Map<
    string,
    {
      expectedProbability: number;
      dropCount: number;
      totalCount: number;
      minObserved: number;
      maxObserved: number;
    }
  >();

  for (const entry of table) {
    if (!statsMap.has(entry.ID)) {
      statsMap.set(entry.ID, {
        expectedProbability: entry.Probability,
        dropCount: 0,
        totalCount: 0,
        minObserved: Infinity,
        maxObserved: 0,
      });
    }
  }

  const rng = createMulberry32(startSeed);

  for (let t = 0; t < trialCount; t++) {
    const drops = rollLootTable(table, rng);
    const seenInTrial = new Set<string>();

    for (const d of drops) {
      let stat = statsMap.get(d.id);
      if (!stat) {
        stat = {
          expectedProbability: 0,
          dropCount: 0,
          totalCount: 0,
          minObserved: Infinity,
          maxObserved: 0,
        };
        statsMap.set(d.id, stat);
      }
      seenInTrial.add(d.id);
      stat.totalCount += d.count;
      if (d.count < stat.minObserved) stat.minObserved = d.count;
      if (d.count > stat.maxObserved) stat.maxObserved = d.count;
    }

    for (const id of seenInTrial) {
      const stat = statsMap.get(id);
      if (stat) stat.dropCount++;
    }
  }

  const entries: MultiTrialEntryResult[] = [];
  for (const [id, stat] of statsMap.entries()) {
    entries.push({
      id,
      expectedProbability: stat.expectedProbability,
      dropCount: stat.dropCount,
      dropRate: (stat.dropCount / trialCount) * 100,
      totalCount: stat.totalCount,
      averageCount: stat.totalCount / trialCount,
      minObserved: stat.minObserved === Infinity ? 0 : stat.minObserved,
      maxObserved: stat.maxObserved,
    });
  }

  return {
    trials: trialCount,
    entries,
  };
}
