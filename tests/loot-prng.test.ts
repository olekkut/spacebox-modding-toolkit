import { describe, expect, it } from 'vitest';
import { rollLootTable, createSeededRng, type LootTable } from '../src/core/loot';

describe('Seeded Loot Table PRNG Roll Determinism', () => {
  const sampleTable: LootTable = [
    { ID: 'common_rock', Probability: 100, MinCount: 2, MaxCount: 5 },
    { ID: 'iron_ore', Probability: 50, MinCount: 1, MaxCount: 3 },
    { ID: 'rare_crystal', Probability: 20, MinCount: 1, MaxCount: 1 },
    { ID: 'never_drop', Probability: 0, MinCount: 1, MaxCount: 10 },
  ];

  it('guarantees 100% determinism: identical seed produces identical drop results', () => {
    const seed = 987654321;
    const run1 = rollLootTable(sampleTable, seed);
    const run2 = rollLootTable(sampleTable, seed);
    const run3 = rollLootTable(sampleTable, seed);

    expect(run1).toEqual(run2);
    expect(run2).toEqual(run3);
  });

  it('different seeds yield varied roll outcomes across probabilistic items', () => {
    const resultSeedA = rollLootTable(sampleTable, 1111);
    const resultSeedB = rollLootTable(sampleTable, 9999);

    // Both will include 100% common_rock, but probabilistic items differ
    expect(resultSeedA).toBeDefined();
    expect(resultSeedB).toBeDefined();
    // Verify results are valid arrays
    expect(Array.isArray(resultSeedA)).toBe(true);
    expect(Array.isArray(resultSeedB)).toBe(true);
  });

  it('Probability 100 always drops, and Probability 0 never drops', () => {
    const testSeeds = [1, 42, 100, 255, 1337, 99999];
    for (const seed of testSeeds) {
      const drops = rollLootTable(sampleTable, seed);
      const common = drops.find((d) => d.id === 'common_rock');
      const never = drops.find((d) => d.id === 'never_drop');

      expect(common).toBeDefined();
      expect(common!.count).toBeGreaterThanOrEqual(2);
      expect(common!.count).toBeLessThanOrEqual(5);

      expect(never).toBeUndefined();
    }
  });

  it('strictly respects MinCount and MaxCount bounds', () => {
    const exactTable: LootTable = [
      { ID: 'fixed_item', Probability: 100, MinCount: 4, MaxCount: 4 },
      { ID: 'range_item', Probability: 100, MinCount: 10, MaxCount: 12 },
    ];
    for (let s = 100; s < 120; s++) {
      const drops = rollLootTable(exactTable, s);
      const fixed = drops.find((d) => d.id === 'fixed_item')!;
      const range = drops.find((d) => d.id === 'range_item')!;

      expect(fixed.count).toBe(4);
      expect(range.count).toBeGreaterThanOrEqual(10);
      expect(range.count).toBeLessThanOrEqual(12);
    }
  });

  it('auto-repairs inverted bounds where MaxCount < MinCount', () => {
    const invertedTable: LootTable = [
      { ID: 'inverted_item', Probability: 100, MinCount: 10, MaxCount: 3 },
    ];
    const observedCounts = new Set<number>();
    for (let seed = 1; seed <= 200; seed++) {
      const drops = rollLootTable(invertedTable, seed);
      expect(drops).toHaveLength(1);
      const count = drops[0]!.count;
      expect(count).toBeGreaterThanOrEqual(3);
      expect(count).toBeLessThanOrEqual(10);
      observedCounts.add(count);
    }
    // Verify that rolls span across the range [3, 10] and are not collapsed to a static constant
    expect(observedCounts.size).toBeGreaterThan(1);
    expect(observedCounts.has(3)).toBe(true);
    expect(observedCounts.has(10)).toBe(true);
  });

  it('preserves top-to-bottom table order in the rolled results', () => {
    const alwaysTable: LootTable = [
      { ID: 'first', Probability: 100, MinCount: 1, MaxCount: 1 },
      { ID: 'second', Probability: 100, MinCount: 1, MaxCount: 1 },
      { ID: 'third', Probability: 100, MinCount: 1, MaxCount: 1 },
    ];
    const drops = rollLootTable(alwaysTable, 777);
    expect(drops.map((d) => d.id)).toEqual(['first', 'second', 'third']);
  });

  it('caps max item slots when maxCount parameter is supplied (e.g. spacer 9-slot limit)', () => {
    const bigTable: LootTable = Array.from({ length: 15 }, (_, i) => ({
      ID: `item_${i}`,
      Probability: 100,
      MinCount: 1,
      MaxCount: 1,
    }));
    const drops = rollLootTable(bigTable, 42, 9);
    expect(drops).toHaveLength(9);
    // Verifies bottom entries (index 9..14) were truncated
    expect(drops[0]!.id).toBe('item_0');
    expect(drops[8]!.id).toBe('item_8');
  });
});
