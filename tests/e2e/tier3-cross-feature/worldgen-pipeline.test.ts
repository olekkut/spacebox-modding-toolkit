import { describe, it, expect } from 'vitest';
import {
  validateGeneratorSettings,
  validateBiomeJson,
  validateAsteroidJson,
  validatePlayerSpawnParams,
  resolveBiomeAtCoordinate,
  calculateAsteroidComposition,
  type GeneratorSettingsJSON,
  type BiomeJSON,
  type AsteroidJSON,
  type PlayerSpawnParameters,
} from '../helpers/fixtures';

describe('Tier 3: World Generation & Asteroid Pipeline Cross-Feature Integration', () => {
  it('Test 1: Full worldgen pipeline from sector generator settings to biome resolution, asteroid composition, mob spawns, and player placement', () => {
    // 1. Generator Settings (generator.json)
    const generatorSettings: GeneratorSettingsJSON = {
      MinAsteroidsInSector: 8,
      MaxAsteroidsInSector: 18,
      RejectionSamples: 30,
      MinDistanceBetweenAsteroids: 150,
      BiomesMapNoiseFrequency: 0.002,
      Biomes: ['inner_belt', 'dense_cluster', 'void_reaches'],
      FallbackBiome: 'void_reaches',
    };
    const vGen = validateGeneratorSettings(generatorSettings);
    expect(vGen.valid).toBe(true);

    // 2. Biome Definitions
    const biomes: BiomeJSON[] = [
      {
        Id: 'inner_belt',
        Name: 'Inner Asteroid Belt',
        SpawnChance: 120,
        MinDistanceFromCenter: 0,
        MaxDistanceFromCenter: 2500,
        Density: 1.2,
        MinDistanceBetweenAsteroids: 120,
        DebugColor: '#3388EE',
        Asteroids: { metallic_asteroid: 70, silicate_asteroid: 30 },
      },
      {
        Id: 'dense_cluster',
        Name: 'Dense Mineral Cluster',
        SpawnChance: 180,
        MinDistanceFromCenter: 2501,
        MaxDistanceFromCenter: 6000,
        Density: 2.0,
        MinDistanceBetweenAsteroids: 80,
        DebugColor: '#EE8833',
        Asteroids: { volcanic_asteroid: 80, metallic_asteroid: 20 },
      },
      {
        Id: 'void_reaches',
        Name: 'The Void Reaches',
        SpawnChance: 40,
        MinDistanceFromCenter: 6001,
        MaxDistanceFromCenter: 20000,
        Density: 0.3,
        MinDistanceBetweenAsteroids: 300,
        DebugColor: '#222233',
        Asteroids: { dark_ice_asteroid: 100 },
      },
    ];
    for (const b of biomes) {
      expect(validateBiomeJson(b).valid).toBe(true);
    }

    // 3. Biome Resolution for a coordinate within inner_belt
    const sectorCoord = { x: 1200, y: 300, z: 1400 }; // Distance ~1868m
    const resolvedBiomeId = resolveBiomeAtCoordinate(sectorCoord, biomes, generatorSettings);
    expect(resolvedBiomeId).toBe('inner_belt');

    // 4. Procedural Asteroid Definition (metallic_asteroid)
    const metallicAsteroid: AsteroidJSON = {
      Id: 'metallic_asteroid',
      Name: 'Metallic Core Asteroid',
      MinRadius: 24,
      MaxRadius: 64,
      DensityThreshold: 128,
      NoiseOctaves: 4,
      NoiseScale: 0.05,
      HasOreDeposits: true,
      Layers: [
        {
          Name: 'Crust',
          FillBlockID: 'dense_rock',
          Ratio: 5,
          Veins: [
            {
              BlockId: 'iron_ore_block',
              SpawnChance: 35,
              MinVeinSize: 4,
              MaxVeinSize: 8,
            },
          ],
        },
        {
          Name: 'Mantle',
          FillBlockID: 'basalt_stone',
          Ratio: 3,
          Veins: [
            {
              BlockId: 'titanium_ore_block',
              SpawnChance: 25,
              MinVeinSize: 3,
              MaxVeinSize: 6,
            },
          ],
        },
        {
          Name: 'Core',
          FillBlockID: 'heavy_metal_core',
          Ratio: 2,
        },
      ],
      Mobs: [
        {
          Mob: 'crag_crawler',
          Chance: 40,
          Layers: ['Mantle', 'Core'],
          MaxLightLevel: 4,
          MinDepth: 0.4,
          MaxDepth: 1.0,
        },
      ],
    };
    const vAst = validateAsteroidJson(metallicAsteroid);
    expect(vAst.valid).toBe(true);

    // 5. Calculate Procedural Volumetric Breakdown
    const comp = calculateAsteroidComposition(metallicAsteroid);
    expect(comp['dense_rock']).toBeGreaterThan(40);
    expect(comp['iron_ore_block']).toBeGreaterThan(0);
    expect(comp['basalt_stone']).toBeGreaterThan(20);
    expect(comp['titanium_ore_block']).toBeGreaterThan(0);
    expect(comp['heavy_metal_core']).toBeGreaterThan(15);

    // Sum of percentages must round to 100%
    const totalPercentage = Object.values(comp).reduce((a, b) => a + b, 0);
    expect(Math.round(totalPercentage)).toBe(100);

    // 6. Mob Spawn Rule Validation
    const mobRule = metallicAsteroid.Mobs![0]!;
    expect(mobRule.Mob).toBe('crag_crawler');
    expect(mobRule.Layers).toContain('Mantle');
    expect(mobRule.Layers).toContain('Core');
    expect(mobRule.Layers).not.toContain('Crust');

    // 7. Player Spawn Placement Parameters
    const playerSpawn: PlayerSpawnParameters = {
      GiveItemsOnStart: [{ ID: 'hand_drill', Count: 1, PutIn: 'hand', SlotId: 0 }],
      SpawnSettings: {
        PreferredSpawnBiome: 'inner_belt',
        MinDistanceFromCenter: 500,
        MaxDistanceFromCenter: 2000,
        MinAsteroidRadius: 30,
        HealthOnSpawn: 100,
        PowerOnSpawn: 90,
      },
    };
    const vPlayer = validatePlayerSpawnParams(playerSpawn);
    expect(vPlayer.valid).toBe(true);

    // Verify player spawn position satisfies biome and distance bounds
    const playerSpawnPos = { x: 800, y: 0, z: 900 };
    const playerDist = Math.sqrt(
      playerSpawnPos.x * playerSpawnPos.x +
      playerSpawnPos.y * playerSpawnPos.y +
      playerSpawnPos.z * playerSpawnPos.z
    );
    expect(playerDist).toBeGreaterThanOrEqual(playerSpawn.SpawnSettings.MinDistanceFromCenter!);
    expect(playerDist).toBeLessThanOrEqual(playerSpawn.SpawnSettings.MaxDistanceFromCenter!);

    const playerBiome = resolveBiomeAtCoordinate(playerSpawnPos, biomes, generatorSettings);
    expect(playerBiome).toBe(playerSpawn.SpawnSettings.PreferredSpawnBiome);
  });

  it('Test 2: Deep space boundary handling, fallback biome transition, and generator validation constraints', () => {
    const generatorSettings: GeneratorSettingsJSON = {
      MinAsteroidsInSector: 10,
      MaxAsteroidsInSector: 20,
      Biomes: ['belt_a', 'belt_b'],
      FallbackBiome: 'deep_abyss',
    };

    const biomes: BiomeJSON[] = [
      {
        Id: 'belt_a',
        Name: 'Belt A',
        SpawnChance: 100,
        MinDistanceFromCenter: 100,
        MaxDistanceFromCenter: 2000,
      },
      {
        Id: 'belt_b',
        Name: 'Belt B',
        SpawnChance: 100,
        MinDistanceFromCenter: 2001,
        MaxDistanceFromCenter: 5000,
      },
    ];

    // Coordinate far beyond all defined biomes (> 5000m)
    const deepSpaceCoord = { x: 12000, y: 5000, z: 8000 }; // Distance ~15264m
    const resolvedFallback = resolveBiomeAtCoordinate(deepSpaceCoord, biomes, generatorSettings);
    expect(resolvedFallback).toBe('deep_abyss');

    // Coordinate before minimum distance (< 100m)
    const deadCenterCoord = { x: 20, y: 10, z: 15 }; // Distance ~27m
    const resolvedCenter = resolveBiomeAtCoordinate(deadCenterCoord, biomes, generatorSettings);
    expect(resolvedCenter).toBe('deep_abyss');

    // Generator settings validation errors
    const invalidSettings = {
      MinAsteroidsInSector: 50,
      MaxAsteroidsInSector: 20, // Min > Max!
      Biomes: 'not-an-array',
      FallbackBiome: '',
    };
    const vBad = validateGeneratorSettings(invalidSettings);
    expect(vBad.valid).toBe(false);
    expect(vBad.errors.some((e) => e.includes('MinAsteroidsInSector cannot be greater'))).toBe(true);
    expect(vBad.errors.some((e) => e.includes('FallbackBiome is required'))).toBe(true);
  });

  it('Test 3: Asteroid layer ratio & vein composition mathematical invariance across multi-layer designs', () => {
    // 4-layer asteroid with 4 vein types
    const complexAsteroid: AsteroidJSON = {
      Id: 'exotic_asteroid',
      Name: 'Exotic High-Yield Asteroid',
      MinRadius: 40,
      MaxRadius: 120,
      HollowCorePercent: 20,
      Layers: [
        {
          Name: 'Regolith Shell',
          FillBlockID: 'regolith',
          Ratio: 4,
          Veins: [
            { BlockId: 'copper_vein', SpawnChance: 40, MinVeinSize: 3, MaxVeinSize: 7 },
            { BlockId: 'ice_vein', SpawnChance: 25, MinVeinSize: 5, MaxVeinSize: 10 },
          ],
        },
        {
          Name: 'Upper Crust',
          FillBlockID: 'granite',
          Ratio: 3,
          Veins: [
            { BlockId: 'gold_vein', SpawnChance: 15, MinVeinSize: 2, MaxVeinSize: 5 },
          ],
        },
        {
          Name: 'Lower Mantle',
          FillBlockID: 'peridotite',
          Ratio: 2,
          Veins: [
            { BlockId: 'uranium_vein', SpawnChance: 10, MinVeinSize: 2, MaxVeinSize: 4 },
          ],
        },
        {
          Name: 'Metallic Core',
          FillBlockID: 'nickel_iron',
          Ratio: 1,
        },
      ],
    };

    const vComplex = validateAsteroidJson(complexAsteroid);
    expect(vComplex.valid).toBe(true);

    const composition = calculateAsteroidComposition(complexAsteroid);

    // Invariance 1: Every fill block and vein block has a positive percentage
    const expectedBlocks = [
      'regolith',
      'copper_vein',
      'ice_vein',
      'granite',
      'gold_vein',
      'peridotite',
      'uranium_vein',
      'nickel_iron',
    ];
    for (const blockId of expectedBlocks) {
      expect(composition[blockId]).toBeDefined();
      expect(composition[blockId]).toBeGreaterThan(0);
    }

    // Invariance 2: Sum of percentages is exactly 100% (+/- 0.2% due to rounding)
    const sum = Object.values(composition).reduce((a, b) => a + b, 0);
    expect(sum).toBeGreaterThanOrEqual(99.8);
    expect(sum).toBeLessThanOrEqual(100.2);

    // Invariance 3: Dominant layer has higher percentage than smaller layer
    expect(composition['regolith']!).toBeGreaterThan(composition['granite']!);
    expect(composition['granite']!).toBeGreaterThan(composition['nickel_iron']!);
  });
});
