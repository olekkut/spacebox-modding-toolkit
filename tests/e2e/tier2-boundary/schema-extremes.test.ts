import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  validateBlockJson,
  validateProjectileJson,
  validateAsteroidJson,
  validatePlayerSpawnParams,
  validateLootTable,
  validateGameMode,
  simulateLootRoll,
  calculateAsteroidComposition,
  type BlockJSON,
  type ProjectileJSON,
  type AsteroidJSON,
  type PlayerSpawnParameters,
  type LootEntry,
  type GameMode,
} from '../helpers/fixtures';

/**
 * Helper to clamp block numeric parameters according to Spacebox byte boundaries [min, max].
 */
export function clampBlockParameter(
  param: 'Mass' | 'Durability' | 'PowerToDrill',
  value: unknown,
  fallback = param === 'PowerToDrill' ? 0 : 1
): number {
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
    return fallback;
  }
  const min = param === 'PowerToDrill' ? 0 : 1;
  const max = 255;
  const rounded = Math.round(value);
  return Math.max(min, Math.min(max, rounded));
}

/**
 * Helper to validate distance bounds for player spawn settings.
 * In Spacebox, MaxDistanceFromCenter == 0 means unlimited distance.
 * If MaxDistanceFromCenter > 0, MinDistanceFromCenter must be <= MaxDistanceFromCenter.
 */
export function validateSpawnDistanceBounds(min: number, max: number): { valid: boolean; error?: string } {
  if (min < 0) {
    return { valid: false, error: 'MinDistanceFromCenter cannot be negative' };
  }
  if (max < 0) {
    return { valid: false, error: 'MaxDistanceFromCenter cannot be negative' };
  }
  if (max > 0 && min > max) {
    return {
      valid: false,
      error: `MinDistanceFromCenter (${min}) cannot exceed MaxDistanceFromCenter (${max})`,
    };
  }
  return { valid: true };
}

describe('Tier 2: Schema Extremes & Boundary Cases', () => {
  // ==========================================================================
  // Test 1: Block parameter extremes & clamping
  // ==========================================================================
  describe('Test 1: Block parameter extremes & clamping', () => {
    it('accepts exact lower and upper boundaries for Durability (1, 255), Mass (1, 255), and PowerToDrill (0, 255)', () => {
      // Lower boundary: Durability=1, Mass=1, PowerToDrill=0
      const minBlock: BlockJSON = {
        ID: 'fragile_scaffold',
        Durability: 1,
        Mass: 1,
        PowerToDrill: 0,
      };
      const vMin = validateBlockJson(minBlock);
      expect(vMin.valid).toBe(true);
      expect(vMin.errors).toHaveLength(0);

      // Upper boundary: Durability=255, Mass=255, PowerToDrill=255
      const maxBlock: BlockJSON = {
        ID: 'neutronium_plating',
        Durability: 255,
        Mass: 255,
        PowerToDrill: 255,
      };
      const vMax = validateBlockJson(maxBlock);
      expect(vMax.valid).toBe(true);
      expect(vMax.errors).toHaveLength(0);
    });

    it('rejects out-of-bounds, negative, and overflow values for block stats', () => {
      // Durability = 0 (blocks cannot have 0 durability; min is 1)
      const zeroDurability = { ID: 'zero_hp', Durability: 0 };
      const vZeroDur = validateBlockJson(zeroDurability);
      expect(vZeroDur.valid).toBe(false);
      expect(vZeroDur.errors.some((e) => e.includes('Durability must be between 1 and 255'))).toBe(true);

      // Negative Durability
      const negDur = { ID: 'neg_hp', Durability: -15 };
      expect(validateBlockJson(negDur).valid).toBe(false);

      // Durability overflow (> 255)
      const overflowDur = { ID: 'over_hp', Durability: 256 };
      expect(validateBlockJson(overflowDur).valid).toBe(false);

      // Huge integer overflow
      const hugeDur = { ID: 'huge_hp', Durability: 65536 };
      expect(validateBlockJson(hugeDur).valid).toBe(false);

      // Mass = 0 or negative
      expect(validateBlockJson({ ID: 'zero_mass', Mass: 0 }).valid).toBe(false);
      expect(validateBlockJson({ ID: 'neg_mass', Mass: -1 }).valid).toBe(false);
      expect(validateBlockJson({ ID: 'over_mass', Mass: 300 }).valid).toBe(false);

      // PowerToDrill negative or overflow
      expect(validateBlockJson({ ID: 'neg_drill', PowerToDrill: -1 }).valid).toBe(false);
      expect(validateBlockJson({ ID: 'over_drill', PowerToDrill: 256 }).valid).toBe(false);
    });

    it('clamps and repairs out-of-range floats, negatives, and overflows to valid byte boundaries', () => {
      // Durability clamping
      expect(clampBlockParameter('Durability', -50)).toBe(1);
      expect(clampBlockParameter('Durability', 0)).toBe(1);
      expect(clampBlockParameter('Durability', 1)).toBe(1);
      expect(clampBlockParameter('Durability', 128.4)).toBe(128);
      expect(clampBlockParameter('Durability', 128.7)).toBe(129);
      expect(clampBlockParameter('Durability', 255)).toBe(255);
      expect(clampBlockParameter('Durability', 300)).toBe(255);
      expect(clampBlockParameter('Durability', 100000)).toBe(255);
      expect(clampBlockParameter('Durability', NaN)).toBe(1);

      // Mass clamping
      expect(clampBlockParameter('Mass', -10)).toBe(1);
      expect(clampBlockParameter('Mass', 0)).toBe(1);
      expect(clampBlockParameter('Mass', 255)).toBe(255);
      expect(clampBlockParameter('Mass', 999)).toBe(255);

      // PowerToDrill clamping (allows 0)
      expect(clampBlockParameter('PowerToDrill', -5)).toBe(0);
      expect(clampBlockParameter('PowerToDrill', 0)).toBe(0);
      expect(clampBlockParameter('PowerToDrill', 255)).toBe(255);
      expect(clampBlockParameter('PowerToDrill', 512)).toBe(255);
    });
  });

  // ==========================================================================
  // Test 2: Projectile ballistics extremes
  // ==========================================================================
  describe('Test 2: Projectile ballistics extremes', () => {
    it('validates speed boundary requirements (Speed must be strictly positive)', () => {
      // Speed <= 0 is invalid
      expect(validateProjectileJson({ Speed: 0 }).valid).toBe(false);
      expect(validateProjectileJson({ Speed: -1 }).valid).toBe(false);
      expect(validateProjectileJson({ Speed: -50.5 }).valid).toBe(false);

      // Very small positive speed is valid (slow drifting torpedo/mine)
      const vSlow = validateProjectileJson({ Speed: 0.05, MaxTravelDistance: 50 });
      expect(vSlow.valid).toBe(true);

      // Very high speed is valid (hypersonic laser beam)
      const vFast = validateProjectileJson({ Speed: 5000.0, MaxTravelDistance: 500 });
      expect(vFast.valid).toBe(true);
    });

    it('handles extreme travel distances (huge distance 100000 vs invalid distance <= 0)', () => {
      // Distance <= 0 rejected
      expect(validateProjectileJson({ Speed: 10, MaxTravelDistance: 0 }).valid).toBe(false);
      expect(validateProjectileJson({ Speed: 10, MaxTravelDistance: -100 }).valid).toBe(false);

      // Minimum valid distance = 1 (point-blank discharge)
      const vMinDist = validateProjectileJson({ Speed: 10, MaxTravelDistance: 1 });
      expect(vMinDist.valid).toBe(true);

      // Huge extreme distance = 100000 (interplanetary beam)
      const vHugeDist = validateProjectileJson({ Speed: 250, MaxTravelDistance: 100000 });
      expect(vHugeDist.valid).toBe(true);
      expect(vHugeDist.data?.MaxTravelDistance).toBe(100000);
    });

    it('enforces penetration limits (0..255) and rejects negative values', () => {
      // Penetration = 0 valid (shatters on first contact)
      const vZeroPen = validateProjectileJson({ Speed: 10, Penetration: 0 });
      expect(vZeroPen.valid).toBe(true);

      // Penetration = 255 valid (drills through any single block)
      const vMaxPen = validateProjectileJson({ Speed: 10, Penetration: 255 });
      expect(vMaxPen.valid).toBe(true);

      // Negative penetration rejected
      const vNegPen = validateProjectileJson({ Speed: 10, Penetration: -1 });
      expect(vNegPen.valid).toBe(false);
      expect(vNegPen.errors.some((e) => e.includes('Penetration must be between 0 and 255'))).toBe(true);

      // Overflow penetration rejected
      const vOverPen = validateProjectileJson({ Speed: 10, Penetration: 256 });
      expect(vOverPen.valid).toBe(false);
    });

    it('enforces ricochet angle boundaries (0..90 degrees strictly)', () => {
      // 0 degrees valid (head-on collision only)
      expect(validateProjectileJson({ Speed: 10, RicochetAngle: 0 }).valid).toBe(true);

      // 45 degrees valid
      expect(validateProjectileJson({ Speed: 10, RicochetAngle: 45 }).valid).toBe(true);

      // 90 degrees valid (extreme grazing angle limit)
      expect(validateProjectileJson({ Speed: 10, RicochetAngle: 90 }).valid).toBe(true);

      // Negative ricochet angle rejected
      const vNegAngle = validateProjectileJson({ Speed: 10, RicochetAngle: -5 });
      expect(vNegAngle.valid).toBe(false);
      expect(vNegAngle.errors.some((e) => e.includes('RicochetAngle must be between 0 and 90 degrees'))).toBe(true);

      // > 90 degrees ricochet angle rejected
      const vOverAngle = validateProjectileJson({ Speed: 10, RicochetAngle: 91 });
      expect(vOverAngle.valid).toBe(false);

      const vBackwardsAngle = validateProjectileJson({ Speed: 10, RicochetAngle: 180 });
      expect(vBackwardsAngle.valid).toBe(false);
    });
  });

  // ==========================================================================
  // Test 3: Asteroid procedural parameters extremes
  // ==========================================================================
  describe('Test 3: Asteroid procedural parameters extremes', () => {
    const validLayer = {
      Name: 'Solid Rock',
      FillBlockID: 'rock_granite',
      Ratio: 1.0,
    };

    it('enforces radius bounds (MinRadius 2..256, MaxRadius 2..256, MinRadius <= MaxRadius)', () => {
      // Lower radius bounds (MinRadius=2, MaxRadius=2)
      const minAsteroid: AsteroidJSON = {
        Id: 'tiny_boulder',
        Name: 'Tiny Boulder',
        MinRadius: 2,
        MaxRadius: 2,
        Layers: [validLayer],
      };
      expect(validateAsteroidJson(minAsteroid).valid).toBe(true);

      // Upper radius bounds (MinRadius=256, MaxRadius=256)
      const maxAsteroid: AsteroidJSON = {
        Id: 'mega_planetoid',
        Name: 'Mega Planetoid',
        MinRadius: 256,
        MaxRadius: 256,
        Layers: [validLayer],
      };
      expect(validateAsteroidJson(maxAsteroid).valid).toBe(true);

      // Sub-minimum radius (< 2) rejected
      const tooSmall = {
        Id: 'micro',
        Name: 'Micro',
        MinRadius: 1,
        MaxRadius: 10,
        Layers: [validLayer],
      };
      const vTooSmall = validateAsteroidJson(tooSmall);
      expect(vTooSmall.valid).toBe(false);
      expect(vTooSmall.errors.some((e) => e.includes('MinRadius must be between 2 and 256'))).toBe(true);

      // Super-maximum radius (> 256) rejected
      const tooBig = {
        Id: 'colossal',
        Name: 'Colossal',
        MinRadius: 50,
        MaxRadius: 257,
        Layers: [validLayer],
      };
      const vTooBig = validateAsteroidJson(tooBig);
      expect(vTooBig.valid).toBe(false);
      expect(vTooBig.errors.some((e) => e.includes('MaxRadius must be between 2 and 256 and >= MinRadius'))).toBe(true);

      // Inverted radii (MinRadius > MaxRadius) rejected
      const inverted = {
        Id: 'inverted_asteroid',
        Name: 'Inverted Asteroid',
        MinRadius: 120,
        MaxRadius: 30,
        Layers: [validLayer],
      };
      const vInverted = validateAsteroidJson(inverted);
      expect(vInverted.valid).toBe(false);
      expect(vInverted.errors.some((e) => e.includes('MaxRadius must be between 2 and 256 and >= MinRadius'))).toBe(true);
    });

    it('enforces HollowCorePercent boundaries (0..90%) and DensityThreshold (0..255)', () => {
      // HollowCorePercent = 0 valid (completely solid)
      const solidAst = {
        Id: 'solid_ast',
        Name: 'Solid',
        MinRadius: 20,
        MaxRadius: 40,
        HollowCorePercent: 0,
        DensityThreshold: 0,
        Layers: [validLayer],
      };
      expect(validateAsteroidJson(solidAst).valid).toBe(true);

      // HollowCorePercent = 90 valid (maximum allowed thin crust hollow core)
      const maxHollowAst = {
        Id: 'max_hollow',
        Name: 'Max Hollow',
        MinRadius: 50,
        MaxRadius: 100,
        HollowCorePercent: 90,
        DensityThreshold: 255,
        Layers: [validLayer],
      };
      expect(validateAsteroidJson(maxHollowAst).valid).toBe(true);

      // HollowCorePercent negative rejected
      const negHollow = {
        ...solidAst,
        HollowCorePercent: -5,
      };
      expect(validateAsteroidJson(negHollow).valid).toBe(false);

      // HollowCorePercent > 90 rejected (e.g. 91% or 100% void)
      const overHollow = {
        ...solidAst,
        HollowCorePercent: 91,
      };
      const vOverHollow = validateAsteroidJson(overHollow);
      expect(vOverHollow.valid).toBe(false);
      expect(vOverHollow.errors.some((e) => e.includes('HollowCorePercent must be between 0 and 90'))).toBe(true);

      // DensityThreshold negative or > 255 rejected
      expect(validateAsteroidJson({ ...solidAst, DensityThreshold: -1 }).valid).toBe(false);
      expect(validateAsteroidJson({ ...solidAst, DensityThreshold: 256 }).valid).toBe(false);
    });

    it('calculates volumetric composition breakdown under extreme layer ratios (99.9% vs 0.1%)', () => {
      const extremeAsteroid: AsteroidJSON = {
        Id: 'gold_fleck_asteroid',
        Name: 'Gold Fleck Asteroid',
        MinRadius: 30,
        MaxRadius: 60,
        Layers: [
          {
            Name: 'Massive Mantle',
            FillBlockID: 'rock_basalt',
            Ratio: 99.9,
          },
          {
            Name: 'Gold Seed Core',
            FillBlockID: 'ore_gold',
            Ratio: 0.1,
          },
        ],
      };

      const composition = calculateAsteroidComposition(extremeAsteroid);
      expect(composition['rock_basalt']).toBeCloseTo(99.9, 0);
      expect(composition['ore_gold']).toBeCloseTo(0.1, 0);
      const total = (composition['rock_basalt'] ?? 0) + (composition['ore_gold'] ?? 0);
      expect(total).toBeCloseTo(100.0, 1);
    });
  });

  // ==========================================================================
  // Test 4: Player spawn boundaries
  // ==========================================================================
  describe('Test 4: Player spawn boundaries', () => {
    it('validates player stat boundaries (Health 1..100, Power 0..100, Oxygen 0..100)', () => {
      // Lower limits: Health=1, Power=0, Oxygen=0
      const minStats: PlayerSpawnParameters = {
        GiveItemsOnStart: [],
        SpawnSettings: {
          HealthOnSpawn: 1,
          PowerOnSpawn: 0,
          OxygenOnSpawn: 0,
        },
      };
      const vMin = validatePlayerSpawnParams(minStats);
      expect(vMin.valid).toBe(true);

      // Upper limits: Health=100, Power=100, Oxygen=100
      const maxStats: PlayerSpawnParameters = {
        GiveItemsOnStart: [],
        SpawnSettings: {
          HealthOnSpawn: 100,
          PowerOnSpawn: 100,
          OxygenOnSpawn: 100,
        },
      };
      const vMax = validatePlayerSpawnParams(maxStats);
      expect(vMax.valid).toBe(true);

      // Health=0 rejected (player cannot spawn already dead)
      const deadSpawn = {
        GiveItemsOnStart: [],
        SpawnSettings: { HealthOnSpawn: 0 },
      };
      const vDead = validatePlayerSpawnParams(deadSpawn);
      expect(vDead.valid).toBe(false);
      expect(vDead.errors.some((e) => e.includes('HealthOnSpawn must be an integer between 1 and 100'))).toBe(true);

      // Health > 100 rejected
      expect(validatePlayerSpawnParams({ GiveItemsOnStart: [], SpawnSettings: { HealthOnSpawn: 101 } }).valid).toBe(false);

      // Negative Power or Oxygen rejected
      expect(validatePlayerSpawnParams({ GiveItemsOnStart: [], SpawnSettings: { PowerOnSpawn: -1 } }).valid).toBe(false);
      expect(validatePlayerSpawnParams({ GiveItemsOnStart: [], SpawnSettings: { OxygenOnSpawn: -1 } }).valid).toBe(false);

      // Power or Oxygen > 100 rejected
      expect(validatePlayerSpawnParams({ GiveItemsOnStart: [], SpawnSettings: { PowerOnSpawn: 101 } }).valid).toBe(false);
      expect(validatePlayerSpawnParams({ GiveItemsOnStart: [], SpawnSettings: { OxygenOnSpawn: 101 } }).valid).toBe(false);
    });

    it('handles spawn distance limits (MinDistanceFromCenter vs MaxDistanceFromCenter, with 0 = unlimited)', () => {
      // MaxDistanceFromCenter = 0 means unlimited in Spacebox
      expect(validateSpawnDistanceBounds(500, 0).valid).toBe(true);
      expect(validateSpawnDistanceBounds(0, 0).valid).toBe(true);

      // Valid bounded range
      expect(validateSpawnDistanceBounds(100, 2000).valid).toBe(true);
      expect(validateSpawnDistanceBounds(500, 500).valid).toBe(true); // Equal bounds

      // Negative bounds rejected
      expect(validateSpawnDistanceBounds(-10, 100).valid).toBe(false);
      expect(validateSpawnDistanceBounds(100, -5).valid).toBe(false);

      // Inverted bounds (Min > Max when Max > 0) rejected
      const resInverted = validateSpawnDistanceBounds(5000, 1000);
      expect(resInverted.valid).toBe(false);
      expect(resInverted.error).toContain('cannot exceed MaxDistanceFromCenter');
    });

    it('supports empty starting inventory (GiveItemsOnStart: []) and boundary item stacks (1, 255)', () => {
      // Hardcore survival: empty starting inventory
      const emptyInventory: PlayerSpawnParameters = {
        GiveItemsOnStart: [],
        SpawnSettings: { HealthOnSpawn: 100 },
      };
      const vEmpty = validatePlayerSpawnParams(emptyInventory);
      expect(vEmpty.valid).toBe(true);
      expect(vEmpty.data?.GiveItemsOnStart).toHaveLength(0);

      // Boundary item stack counts: Count=1, Count=255
      const boundaryItems: PlayerSpawnParameters = {
        GiveItemsOnStart: [
          { ID: 'scrap_metal', Count: 1, PutIn: 'inventory' },
          { ID: 'iron_plate', Count: 255, PutIn: 'hotbar', SlotId: 0 },
        ],
        SpawnSettings: {},
      };
      const vBounds = validatePlayerSpawnParams(boundaryItems);
      expect(vBounds.valid).toBe(true);

      // Invalid item count 0 or 256 rejected
      const badItems = {
        GiveItemsOnStart: [
          { ID: 'item_zero', Count: 0, PutIn: 'inventory' },
        ],
        SpawnSettings: {},
      };
      expect(validatePlayerSpawnParams(badItems).valid).toBe(false);

      const overflowItem = {
        GiveItemsOnStart: [
          { ID: 'item_overflow', Count: 256, PutIn: 'inventory' },
        ],
        SpawnSettings: {},
      };
      expect(validatePlayerSpawnParams(overflowItem).valid).toBe(false);
    });
  });

  // ==========================================================================
  // Test 5: Loot table probability extremes
  // ==========================================================================
  describe('Test 5: Loot table probability extremes', () => {
    it('handles 0% drop probability (entry is schema-valid but roll NEVER yields drops)', () => {
      const zeroProbTable: LootEntry[] = [
        { ID: 'unobtainable_relic', Probability: 0, MinCount: 5, MaxCount: 10 },
      ];

      const validation = validateLootTable(zeroProbTable);
      expect(validation.valid).toBe(true);

      // Across 50 different seeds, 0% probability must never drop any items
      for (let seed = 1; seed <= 50; seed++) {
        const drops = simulateLootRoll(zeroProbTable, seed);
        expect(drops).toHaveLength(0);
      }
    });

    it('handles 100% drop probability (roll ALWAYS yields drops within [MinCount, MaxCount])', () => {
      const guaranteedTable: LootEntry[] = [
        { ID: 'scrap_iron', Probability: 100, MinCount: 3, MaxCount: 7 },
      ];

      const validation = validateLootTable(guaranteedTable);
      expect(validation.valid).toBe(true);

      // Across 50 different seeds, 100% probability must always drop between 3 and 7 items
      for (let seed = 100; seed < 150; seed++) {
        const drops = simulateLootRoll(guaranteedTable, seed);
        expect(drops).toHaveLength(1);
        expect(drops[0]!.ID).toBe('scrap_iron');
        expect(drops[0]!.Count).toBeGreaterThanOrEqual(3);
        expect(drops[0]!.Count).toBeLessThanOrEqual(7);
      }
    });

    it('rejects MinCount > MaxCount and negative counts in loot table entries', () => {
      const invertedCounts = [
        { ID: 'iron_ore', Probability: 50, MinCount: 10, MaxCount: 2 },
      ];
      const vInverted = validateLootTable(invertedCounts);
      expect(vInverted.valid).toBe(false);
      expect(vInverted.errors.some((e) => e.includes('MaxCount must be an integer >= MinCount'))).toBe(true);

      const negativeMin = [
        { ID: 'iron_ore', Probability: 50, MinCount: -1, MaxCount: 5 },
      ];
      expect(validateLootTable(negativeMin).valid).toBe(false);

      const negativeProb = [
        { ID: 'iron_ore', Probability: -10, MinCount: 1, MaxCount: 5 },
      ];
      expect(validateLootTable(negativeProb).valid).toBe(false);

      const overProb = [
        { ID: 'iron_ore', Probability: 101, MinCount: 1, MaxCount: 5 },
      ];
      expect(validateLootTable(overProb).valid).toBe(false);
    });

    it('safely handles empty drop tables ([]) without errors or unexpected items', () => {
      const emptyTable: LootEntry[] = [];
      const validation = validateLootTable(emptyTable);
      expect(validation.valid).toBe(true);

      const drops = simulateLootRoll(emptyTable, 42);
      expect(drops).toEqual([]);
    });

    it('handles exact deterministic drops when MinCount equals MaxCount', () => {
      const fixedDropTable: LootEntry[] = [
        { ID: 'boss_trophy', Probability: 100, MinCount: 1, MaxCount: 1 },
        { ID: 'credit_chip', Probability: 100, MinCount: 50, MaxCount: 50 },
      ];

      for (let seed = 1; seed <= 20; seed++) {
        const drops = simulateLootRoll(fixedDropTable, seed);
        expect(drops).toHaveLength(2);
        expect(drops[0]).toEqual({ ID: 'boss_trophy', Count: 1 });
        expect(drops[1]).toEqual({ ID: 'credit_chip', Count: 50 });
      }
    });
  });

  // ==========================================================================
  // Test 6: Game Mode parameter boundaries (HotbarSlots 1..20, Rows 1..3, Tag length)
  // ==========================================================================
  describe('Test 6: Game Mode rules & hotbar boundaries', () => {
    it('validates hotbar slot limits (HotbarSlots 1..20) and rows (1..3)', () => {
      const baseMode: GameMode = {
        Id: 4,
        Key: 'custom_builder',
        Name: 'Custom Builder',
        Tag: 'BLD',
        TagColor: '#FFAA00',
        Rules: {
          HotbarSlots: 10,
          HotbarRows: 1,
        },
      };
      expect(validateGameMode(baseMode).valid).toBe(true);

      // Boundaries: Slots=1, Slots=20
      expect(validateGameMode({ ...baseMode, Rules: { HotbarSlots: 1, HotbarRows: 1 } }).valid).toBe(true);
      expect(validateGameMode({ ...baseMode, Rules: { HotbarSlots: 20, HotbarRows: 3 } }).valid).toBe(true);

      // Invalid HotbarSlots (0, 21)
      expect(validateGameMode({ ...baseMode, Rules: { HotbarSlots: 0 } }).valid).toBe(false);
      expect(validateGameMode({ ...baseMode, Rules: { HotbarSlots: 21 } }).valid).toBe(false);

      // Invalid HotbarRows (0, 4)
      expect(validateGameMode({ ...baseMode, Rules: { HotbarRows: 0 } }).valid).toBe(false);
      expect(validateGameMode({ ...baseMode, Rules: { HotbarRows: 4 } }).valid).toBe(false);

      // Tag length <= 3 characters
      expect(validateGameMode({ ...baseMode, Tag: 'A' }).valid).toBe(true);
      expect(validateGameMode({ ...baseMode, Tag: 'SUR' }).valid).toBe(true);
      expect(validateGameMode({ ...baseMode, Tag: 'TOOLONG' }).valid).toBe(false);

      // TagColor 6-digit hex format (#RRGGBB)
      expect(validateGameMode({ ...baseMode, TagColor: '#00FF88' }).valid).toBe(true);
      expect(validateGameMode({ ...baseMode, TagColor: 'green' }).valid).toBe(false);
      expect(validateGameMode({ ...baseMode, TagColor: '#1234' }).valid).toBe(false);
    });
  });
});
