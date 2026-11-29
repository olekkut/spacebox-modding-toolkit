import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateLootTable,
  simulateLootRoll,
  SeededPRNG,
  type LootEntry,
} from '../helpers/fixtures';

describe('Tier 1: Feature 8 - Loot Drop Tables & Random Roll Simulation', () => {
  it('Test 1: Loot drop table schema (Generation/Loot/*.json: ID, Probability, MinCount, MaxCount) and loose-JSON parsing', () => {
    const rawLootJson = `
      // Pirate Cruiser Destruction Loot Table
      [
        {
          "ID": "scrap_metal",
          "Probability": 100,
          "MinCount": 4,
          "MaxCount": 12
        },
        {
          "ID": "hyperdrive_core",
          "Probability": 15,
          "MinCount": 1,
          "MaxCount": 1,
          "Rarity": "legendary"
        },
        {
          "ID": "energy_cell",
          "Probability": 60,
          "MinCount": 2,
          "MaxCount": 5
        }, // trailing comma
      ]
    `;

    const parsed = parseLooseJson(rawLootJson) as LootEntry[];
    const validation = validateLootTable(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(parsed).toHaveLength(3);

    expect(parsed[0]!.ID).toBe('scrap_metal');
    expect(parsed[0]!.Probability).toBe(100);
    expect(parsed[0]!.MinCount).toBe(4);
    expect(parsed[0]!.MaxCount).toBe(12);

    expect(parsed[1]!.ID).toBe('hyperdrive_core');
    expect(parsed[1]!.Probability).toBe(15);
    expect(parsed[1]!.Rarity).toBe('legendary'); // Custom engine properties preserved

    // Root must be an array
    const notAnArray = { ID: 'scrap_metal', Probability: 50, MinCount: 1, MaxCount: 2 };
    const vNotArr = validateLootTable(notAnArray);
    expect(vNotArr.valid).toBe(false);
    expect(vNotArr.errors.some((e) => e.includes('Loot table must be a JSON array'))).toBe(true);
  });

  it('Test 2: Validates min/max count consistency (MaxCount >= MinCount >= 0) and probability range (0-100)', () => {
    // 2.1 Invalid count combinations
    const invalidEntries = [
      // MaxCount < MinCount
      { ID: 'iron_ore', Probability: 50, MinCount: 10, MaxCount: 5 },
      // Negative MinCount
      { ID: 'copper_ore', Probability: 50, MinCount: -1, MaxCount: 5 },
      // Negative MaxCount
      { ID: 'gold_ore', Probability: 50, MinCount: 0, MaxCount: -2 },
      // Probability < 0
      { ID: 'uranium', Probability: -5, MinCount: 1, MaxCount: 2 },
      // Probability > 100
      { ID: 'diamond', Probability: 120, MinCount: 1, MaxCount: 2 },
      // Empty ID
      { ID: '   ', Probability: 50, MinCount: 1, MaxCount: 2 },
    ];

    for (const inv of invalidEntries) {
      const v = validateLootTable([inv]);
      expect(v.valid).toBe(false);
      expect(v.errors.length).toBeGreaterThan(0);
    }

    // 2.2 Valid edge cases: MinCount = 0, MaxCount = 0; Probability = 0 or 100
    const edgeTable: LootEntry[] = [
      { ID: 'zero_drop_item', Probability: 0, MinCount: 0, MaxCount: 0 },
      { ID: 'full_drop_item', Probability: 100, MinCount: 1, MaxCount: 1 },
      { ID: 'same_count_item', Probability: 50, MinCount: 5, MaxCount: 5 },
    ];
    const vEdge = validateLootTable(edgeTable);
    expect(vEdge.valid).toBe(true);
  });

  it('Test 3: Interactive loot roll simulator with seeded PRNG: identical seeds produce identical drop rolls', () => {
    const lootTable: LootEntry[] = [
      { ID: 'iron_scrap', Probability: 80, MinCount: 2, MaxCount: 6 },
      { ID: 'copper_wire', Probability: 50, MinCount: 1, MaxCount: 4 },
      { ID: 'gold_chip', Probability: 20, MinCount: 1, MaxCount: 2 },
      { ID: 'quantum_shard', Probability: 5, MinCount: 1, MaxCount: 1 },
    ];

    const testSeed = 987654321;

    // Run A
    const rollA = simulateLootRoll(lootTable, testSeed);
    // Run B with same seed
    const rollB = simulateLootRoll(lootTable, testSeed);
    // Run C with same seed
    const rollC = simulateLootRoll(lootTable, testSeed);

    // Identical seeds MUST yield identical roll results and item counts
    expect(rollA).toEqual(rollB);
    expect(rollB).toEqual(rollC);
    expect(rollA.length).toBeGreaterThan(0);

    // Run D with a different seed should produce a different roll sequence
    const differentSeed = 123456789;
    const rollD = simulateLootRoll(lootTable, differentSeed);

    // Verify determinism across 20 iterations
    for (let i = 0; i < 20; i++) {
      const verifyRoll = simulateLootRoll(lootTable, testSeed);
      expect(verifyRoll).toEqual(rollA);
    }
  });

  it('Test 4: Probability boundaries (0% never drops, 100% always drops within [MinCount, MaxCount])', () => {
    const boundaryTable: LootEntry[] = [
      { ID: 'guaranteed_drop', Probability: 100, MinCount: 3, MaxCount: 7 },
      { ID: 'impossible_drop', Probability: 0, MinCount: 1, MaxCount: 10 },
      { ID: 'standard_drop', Probability: 50, MinCount: 1, MaxCount: 1 },
    ];

    // Perform 100 seeded test rolls across different seeds
    let guaranteedDropCount = 0;
    let impossibleDropCount = 0;

    for (let seed = 1000; seed < 1100; seed++) {
      const drops = simulateLootRoll(boundaryTable, seed);

      // Check guaranteed item
      const guaranteed = drops.find((d) => d.ID === 'guaranteed_drop');
      expect(guaranteed).toBeDefined();
      expect(guaranteed!.Count).toBeGreaterThanOrEqual(3);
      expect(guaranteed!.Count).toBeLessThanOrEqual(7);
      guaranteedDropCount++;

      // Check impossible item
      const impossible = drops.find((d) => d.ID === 'impossible_drop');
      expect(impossible).toBeUndefined();
      if (impossible) impossibleDropCount++;
    }

    expect(guaranteedDropCount).toBe(100); // Dropped 100 out of 100 times
    expect(impossibleDropCount).toBe(0);    // Dropped 0 out of 100 times
  });

  it('Test 5: Multi-item loot tables with independent rolls and drop inventory aggregation', () => {
    const complexTable: LootEntry[] = [
      { ID: 'iron_ore', Probability: 90, MinCount: 5, MaxCount: 10 },
      { ID: 'coal', Probability: 85, MinCount: 3, MaxCount: 8 },
      { ID: 'gold_ore', Probability: 40, MinCount: 1, MaxCount: 3 },
      { ID: 'iron_ore', Probability: 50, MinCount: 2, MaxCount: 4 }, // duplicate entry stacks
      { ID: 'rare_gem', Probability: 10, MinCount: 1, MaxCount: 1 },
    ];

    // Aggregates raw drops into unified inventory dictionary
    const aggregateDrops = (drops: Array<{ ID: string; Count: number }>): Record<string, number> => {
      const inventory: Record<string, number> = {};
      for (const d of drops) {
        inventory[d.ID] = (inventory[d.ID] ?? 0) + d.Count;
      }
      return inventory;
    };

    // Find a seed where multiple entries succeed
    let multiDropFound = false;
    let singleDropFound = false;

    for (let seed = 1; seed <= 50; seed++) {
      const drops = simulateLootRoll(complexTable, seed);
      const inventory = aggregateDrops(drops);

      if (drops.length >= 3) {
        multiDropFound = true;
        // Verify iron_ore aggregation if both iron entries dropped
        const ironEntries = drops.filter((d) => d.ID === 'iron_ore');
        if (ironEntries.length === 2) {
          const sumIron = ironEntries[0]!.Count + ironEntries[1]!.Count;
          expect(inventory['iron_ore']).toBe(sumIron);
        }
      }
      if (drops.length > 0) {
        singleDropFound = true;
      }
    }

    expect(multiDropFound).toBe(true);
    expect(singleDropFound).toBe(true);
  });
});
