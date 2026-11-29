import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateMobJson,
  canMobEatBlock,
  simulateLootRoll,
  type MobJSON,
  type LootEntry,
} from '../helpers/fixtures';

describe('Tier 1: Feature 9 - Mobs Configuration & AI Behaviors', () => {
  it('Test 1: Mob definition schema (Mobs/*.json: Id, Name, Behaviour, Model, Scale, Radius) and loose-JSON parsing', () => {
    const rawMobJson = `
      // Parasitic Cave Crawler Definition
      {
        "Id": "parasite_crawler",
        "Name": "Cave Crawler",
        "Behaviour": "parasite",
        "Model": "Models/Mobs/crawler.obj",
        "Texture": "Textures/Mobs/crawler.png",
        "Scale": 0.85,
        "Radius": 0.35,
        "Health": 65,
        "Speed": 4.5
      }
    `;

    const parsed = parseLooseJson(rawMobJson) as MobJSON;
    const validation = validateMobJson(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    expect(parsed.Id).toBe('parasite_crawler');
    expect(parsed.Name).toBe('Cave Crawler');
    expect(parsed.Behaviour).toBe('parasite');
    expect(parsed.Scale).toBe(0.85);
    expect(parsed.Radius).toBe(0.35);

    // Validation rejections for scale and radius bounds
    const invalidPhysicals = [
      { Id: 'm1', Name: 'Tiny', Scale: 0.01 }, // Scale < 0.05
      { Id: 'm2', Name: 'Thin', Radius: 0.05 }, // Radius < 0.1
      { Id: 'm3', Name: 'Huge', Radius: 0.60 }, // Radius > 0.49
      { Id: '', Name: 'Missing ID' },           // Missing Id
      { Id: 'm4', Name: '' },                   // Missing Name
    ];

    for (const inv of invalidPhysicals) {
      const v = validateMobJson(inv);
      expect(v.valid).toBe(false);
      expect(v.errors.length).toBeGreaterThan(0);
    }
  });

  it('Test 2: Combat and movement attributes (Health, MinDamage, MaxDamage, AttackRange, AttackCooldown, Speed, ChaseSpeed)', () => {
    const warriorMob: MobJSON = {
      Id: 'void_stalker',
      Name: 'Void Stalker',
      Health: 120,
      MinDamage: 15,
      MaxDamage: 30,
      AttackRange: 2.2,
      AttackCooldown: 1.5,
      Speed: 3.5,
      ChaseSpeed: 6.0,
      FleeSpeed: 7.0,
      TurnSpeed: 180,
      ReturnDistance: 45.0,
    };

    const validation = validateMobJson(warriorMob);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    // Combat constraints: MaxDamage >= MinDamage >= 0, AttackRange >= 0.5, AttackCooldown >= 0.1
    const badCombatMob: MobJSON = {
      Id: 'broken_mob',
      Name: 'Broken Combat Mob',
      Health: -10, // Health <= 0
      MinDamage: 20,
      MaxDamage: 10, // MaxDamage < MinDamage
      AttackRange: 0.2, // AttackRange < 0.5
      AttackCooldown: 0.05, // AttackCooldown < 0.1
    };
    const vBadCombat = validateMobJson(badCombatMob);
    expect(vBadCombat.valid).toBe(false);
    expect(vBadCombat.errors.some((e) => e.includes('Health must be a positive number'))).toBe(true);
    expect(vBadCombat.errors.some((e) => e.includes('MaxDamage must be >= MinDamage'))).toBe(true);
    expect(vBadCombat.errors.some((e) => e.includes('AttackRange must be >= 0.5'))).toBe(true);
    expect(vBadCombat.errors.some((e) => e.includes('AttackCooldown must be >= 0.1'))).toBe(true);

    // Combat attack simulator: rolls damage between MinDamage and MaxDamage
    const rollDamage = (mob: MobJSON, randomRatio: number): number => {
      const min = mob.MinDamage ?? 0;
      const max = mob.MaxDamage ?? min;
      return min + (max - min) * Math.max(0, Math.min(1, randomRatio));
    };

    expect(rollDamage(warriorMob, 0.0)).toBe(15);
    expect(rollDamage(warriorMob, 1.0)).toBe(30);
    expect(rollDamage(warriorMob, 0.5)).toBe(22.5);
  });

  it('Test 3: Senses and feeding parameters (SightRange, FieldOfView, EdibleBlocks array)', () => {
    const herbivoreParasite: MobJSON = {
      Id: 'rock_muncher',
      Name: 'Rock Muncher',
      SightRange: 24.0,
      FieldOfView: 120, // 120 degrees cone
      HearingRange: 16.0,
      DarkSightRange: 8.0,
      FleeChance: 40,
      WatchChance: 70,
      EatTime: 3.0,
      FoodSearchRadius: 15,
      EdibleBlocks: ['stone', 'rock_basalt', 'iron_ore', 'ice_dense'],
    };

    const validation = validateMobJson(herbivoreParasite);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    // 3.1 FieldOfView out of bounds (> 360)
    const badFovMob: MobJSON = {
      Id: 'all_seeing',
      Name: 'All Seeing Mob',
      FieldOfView: 450,
    };
    const vBadFov = validateMobJson(badFovMob);
    expect(vBadFov.valid).toBe(false);
    expect(vBadFov.errors.some((e) => e.includes('FieldOfView must be between 0 and 360'))).toBe(true);

    // 3.2 Edible blocks predicate testing
    expect(canMobEatBlock(herbivoreParasite, 'stone')).toBe(true);
    expect(canMobEatBlock(herbivoreParasite, 'iron_ore')).toBe(true);
    expect(canMobEatBlock(herbivoreParasite, 'titanium_hull')).toBe(false);
    expect(canMobEatBlock(herbivoreParasite, 'glass')).toBe(false);

    // 3.3 Target detection cone (Field of View logic simulation)
    const isInFieldOfView = (
      mobFacingAngleDeg: number,
      targetAngleDeg: number,
      fovDeg: number
    ): boolean => {
      let diff = Math.abs(mobFacingAngleDeg - targetAngleDeg) % 360;
      if (diff > 180) diff = 360 - diff;
      return diff <= fovDeg / 2;
    };

    // Facing North (0 deg), FOV 120 deg -> can see [-60, +60]
    expect(isInFieldOfView(0, 30, 120)).toBe(true);
    expect(isInFieldOfView(0, 60, 120)).toBe(true);
    expect(isInFieldOfView(0, 90, 120)).toBe(false); // 90 deg is outside 120 deg cone
    expect(isInFieldOfView(0, 180, 120)).toBe(false); // Behind mob
  });

  it('Test 4: Loot table linking (Loot), sound mappings (Idle, Alert, Bite, Hurt, Death), and death particles', () => {
    const bossMob: MobJSON = {
      Id: 'abyssal_queen',
      Name: 'Abyssal Queen',
      Loot: 'loot_queen_drops',
      Sounds: {
        Idle: 'Sounds/Mobs/queen_idle',
        Alert: 'Sounds/Mobs/queen_screech',
        Bite: 'Sounds/Mobs/queen_bite',
        Hurt: 'Sounds/Mobs/queen_pain',
        Death: 'Sounds/Mobs/queen_death',
        IdleIntervalMin: 5.0,
        IdleIntervalMax: 15.0,
        Volume: 0.95,
      },
      DeathParticles: {
        Color: { r: 180, g: 20, b: 240 },
        Count: 80,
        Speed: 6.5,
        Size: 0.4,
        Life: 2.0,
        Radius: 1.8,
      },
    };

    const validation = validateMobJson(bossMob);
    expect(validation.valid).toBe(true);
    expect(bossMob.Loot).toBe('loot_queen_drops');
    expect(bossMob.Sounds?.Death).toBe('Sounds/Mobs/queen_death');
    expect(bossMob.DeathParticles?.Count).toBe(80);
    expect(bossMob.DeathParticles?.Color).toEqual({ r: 180, g: 20, b: 240 });

    // Simulate mob death event triggering linked loot drop
    const mockQueenLootTable: LootEntry[] = [
      { ID: 'queen_carapace', Probability: 100, MinCount: 1, MaxCount: 2 },
      { ID: 'royal_jelly', Probability: 100, MinCount: 3, MaxCount: 5 },
      { ID: 'void_egg', Probability: 25, MinCount: 1, MaxCount: 1 },
    ];

    const dropsOnDeath = simulateLootRoll(mockQueenLootTable, 1337);
    expect(dropsOnDeath.some((d) => d.ID === 'queen_carapace')).toBe(true);
    expect(dropsOnDeath.some((d) => d.ID === 'royal_jelly')).toBe(true);
  });

  it('Test 5: Natural spawn parameters (Spawn: Enabled, Interval, Chance, MaxTotal, MaxLightLevel) and spawn evaluation', () => {
    const mobWithSpawn: MobJSON = {
      Id: 'shadow_skitter',
      Name: 'Shadow Skitter',
      Spawn: {
        Enabled: true,
        Interval: 30.0,
        Chance: 65,
        MaxTotal: 12,
        MaxPerChunk: 3,
        MaxLightLevel: 4, // Dark areas only (0-4 light)
        RequiresNaturalBlocks: true,
        MinPlayerDistance: 16.0,
        MaxPlayerDistance: 64.0,
        DespawnDistance: 96.0,
      },
    };

    const validation = validateMobJson(mobWithSpawn);
    expect(validation.valid).toBe(true);
    expect(mobWithSpawn.Spawn?.MaxLightLevel).toBe(4);

    // 5.1 Validation bounds: Chance 0-100, MaxLightLevel 0-15
    const badSpawnMob: MobJSON = {
      Id: 'sun_dweller',
      Name: 'Sun Dweller',
      Spawn: {
        Chance: 125, // Chance > 100
        MaxLightLevel: 25, // Light level > 15
      },
    };
    const vBadSpawn = validateMobJson(badSpawnMob);
    expect(vBadSpawn.valid).toBe(false);
    expect(vBadSpawn.errors.some((e) => e.includes('Spawn.Chance must be between 0 and 100'))).toBe(true);
    expect(vBadSpawn.errors.some((e) => e.includes('Spawn.MaxLightLevel must be between 0 and 15'))).toBe(true);

    // 5.2 Spawn eligibility evaluator
    const canSpawnAtLocation = (
      mob: MobJSON,
      ctx: {
        currentTotal: number;
        lightLevel: number;
        playerDistance: number;
      }
    ): boolean => {
      const sp = mob.Spawn;
      if (!sp || !sp.Enabled) return false;
      if (sp.MaxTotal !== undefined && ctx.currentTotal >= sp.MaxTotal) return false;
      if (sp.MaxLightLevel !== undefined && ctx.lightLevel > sp.MaxLightLevel) return false;
      if (sp.MinPlayerDistance !== undefined && ctx.playerDistance < sp.MinPlayerDistance) return false;
      if (sp.MaxPlayerDistance !== undefined && ctx.playerDistance > sp.MaxPlayerDistance) return false;
      return true;
    };

    // Valid spawn conditions: dark (light 2), player at 30m, current count 5 (< 12)
    expect(
      canSpawnAtLocation(mobWithSpawn, { currentTotal: 5, lightLevel: 2, playerDistance: 30 })
    ).toBe(true);

    // Rejected: too bright (light 10 > MaxLightLevel 4)
    expect(
      canSpawnAtLocation(mobWithSpawn, { currentTotal: 5, lightLevel: 10, playerDistance: 30 })
    ).toBe(false);

    // Rejected: player too close (8m < MinPlayerDistance 16m)
    expect(
      canSpawnAtLocation(mobWithSpawn, { currentTotal: 5, lightLevel: 1, playerDistance: 8 })
    ).toBe(false);

    // Rejected: max population reached (12 >= MaxTotal 12)
    expect(
      canSpawnAtLocation(mobWithSpawn, { currentTotal: 12, lightLevel: 1, playerDistance: 30 })
    ).toBe(false);
  });
});
