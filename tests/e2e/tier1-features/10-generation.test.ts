import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateAsteroidJson,
  validateBiomeJson,
  validateGeneratorSettings,
  calculateAsteroidComposition,
  resolveBiomeAtCoordinate,
  type AsteroidJSON,
  type AsteroidLayer,
  type VeinJSON,
  type BiomeJSON,
  type GeneratorSettingsJSON,
} from '../helpers/fixtures';

describe('Tier 1: Feature 10 - World Generation & Procedural Asteroids', () => {
  it('Test 1: Asteroid definition schema (Generation/Asteroids/*.json: Id, Name, MinRadius, MaxRadius, DensityThreshold, Layers) and loose JSON parsing', () => {
    const rawAsteroidJson = `
      // Dense Metallic Asteroid Definition
      {
        "Id": "asteroid_metallic_dense",
        "Name": "Metallic Asteroid",
        "MinRadius": 16,
        "MaxRadius": 64,
        "DensityThreshold": 128,
        "NoiseOctaves": 4,
        "NoiseScale": 0.05,
        "HasCavities": true,
        "HasOreDeposits": true,
        "HollowCorePercent": 15,
        "Layers": [
          {
            "Name": "Crust",
            "FillBlockID": "rock_basalt",
            "Ratio": 0.4,
            "Veins": [
              { "BlockId": "ore_iron", "SpawnChance": 25, "MinVeinSize": 2, "MaxVeinSize": 6 }
            ]
          },
          {
            "Name": "Core",
            "FillBlockID": "rock_dense",
            "Ratio": 0.6,
            "Veins": [
              { "BlockId": "ore_nickel", "SpawnChance": 35, "MinVeinSize": 3, "MaxVeinSize": 8 }
            ]
          }
        ]
      }
    `;

    const parsed = parseLooseJson(rawAsteroidJson) as AsteroidJSON;
    const validation = validateAsteroidJson(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    expect(parsed.Id).toBe('asteroid_metallic_dense');
    expect(parsed.Name).toBe('Metallic Asteroid');
    expect(parsed.MinRadius).toBe(16);
    expect(parsed.MaxRadius).toBe(64);
    expect(parsed.DensityThreshold).toBe(128);
    expect(parsed.HollowCorePercent).toBe(15);
    expect(parsed.Layers).toHaveLength(2);

    // 1.1 Validation rejections for invalid radius bounds (Min < 2, Max > 256, Max < Min)
    const invalidRadii = [
      { Id: 'ast1', Name: 'Tiny', MinRadius: 1, MaxRadius: 30, Layers: [{ Name: 'L', FillBlockID: 'b', Ratio: 1 }] },
      { Id: 'ast2', Name: 'Huge', MinRadius: 10, MaxRadius: 300, Layers: [{ Name: 'L', FillBlockID: 'b', Ratio: 1 }] },
      { Id: 'ast3', Name: 'Inverted', MinRadius: 50, MaxRadius: 20, Layers: [{ Name: 'L', FillBlockID: 'b', Ratio: 1 }] },
      { Id: 'ast4', Name: 'BadDensity', MinRadius: 10, MaxRadius: 20, DensityThreshold: 300, Layers: [{ Name: 'L', FillBlockID: 'b', Ratio: 1 }] },
      { Id: 'ast5', Name: 'NoLayers', MinRadius: 10, MaxRadius: 20, Layers: [] },
    ];

    for (const inv of invalidRadii) {
      const v = validateAsteroidJson(inv);
      expect(v.valid).toBe(false);
      expect(v.errors.length).toBeGreaterThan(0);
    }
  });

  it('Test 2: Layer and vein composition: layers shell-to-core, vein spawn chance and depth limits', () => {
    const tieredLayers: AsteroidLayer[] = [
      {
        Name: 'Outer Shell',
        FillBlockID: 'rock_surface',
        Ratio: 0.25,
        Veins: [
          {
            BlockId: 'ore_copper',
            SpawnChance: 20,
            MinVeinSize: 2,
            MaxVeinSize: 5,
            MinDepth: 0,
            MaxDepth: 8,
            CanSpawnNearVoid: true,
          },
        ],
      },
      {
        Name: 'Mantle',
        FillBlockID: 'rock_granite',
        Ratio: 0.50,
        Veins: [
          {
            BlockId: 'ore_iron',
            SpawnChance: 30,
            MinVeinSize: 3,
            MaxVeinSize: 7,
            MinDepth: 8,
            MaxDepth: 30,
          },
          {
            BlockId: 'ore_cobalt',
            SpawnChance: 10,
            MinVeinSize: 1,
            MaxVeinSize: 3,
            MinDepth: 15,
            MaxDepth: 30,
          },
        ],
      },
      {
        Name: 'Deep Core',
        FillBlockID: 'rock_heavy',
        Ratio: 0.25,
        Veins: [
          {
            BlockId: 'ore_uranium',
            SpawnChance: 15,
            MinVeinSize: 2,
            MaxVeinSize: 4,
            MinDepth: 30,
            MaxDepth: 80,
            NearCavesOnly: true,
          },
        ],
      },
    ];

    const asteroid: AsteroidJSON = {
      Id: 'layered_asteroid',
      Name: 'Layered Asteroid',
      MinRadius: 32,
      MaxRadius: 64,
      Layers: tieredLayers,
    };

    const validation = validateAsteroidJson(asteroid);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    // Depth filtering simulator: checks if a vein can spawn at a given depth from asteroid surface
    const canVeinSpawnAtDepth = (vein: VeinJSON, depth: number): boolean => {
      const minD = vein.MinDepth ?? 0;
      const maxD = vein.MaxDepth ?? Infinity;
      return depth >= minD && depth <= maxD;
    };

    const copperVein = tieredLayers[0]!.Veins![0]!;
    const ironVein = tieredLayers[1]!.Veins![0]!;
    const uraniumVein = tieredLayers[2]!.Veins![0]!;

    // Surface depth 3: copper is valid, iron/uranium are not
    expect(canVeinSpawnAtDepth(copperVein, 3)).toBe(true);
    expect(canVeinSpawnAtDepth(ironVein, 3)).toBe(false);
    expect(canVeinSpawnAtDepth(uraniumVein, 3)).toBe(false);

    // Mantle depth 20: iron is valid, copper/uranium are not
    expect(canVeinSpawnAtDepth(copperVein, 20)).toBe(false);
    expect(canVeinSpawnAtDepth(ironVein, 20)).toBe(true);
    expect(canVeinSpawnAtDepth(uraniumVein, 20)).toBe(false);

    // Deep core depth 45: uranium is valid
    expect(canVeinSpawnAtDepth(uraniumVein, 45)).toBe(true);
  });

  it('Test 3: Procedural asteroid block composition calculation (% breakdown of rock vs ores based on layer ratios and vein densities)', () => {
    // 3.1 Single Layer Asteroid: Rock Fill + Single Iron Vein
    const singleLayerAsteroid: AsteroidJSON = {
      Id: 'simple_rock',
      Name: 'Simple Rock Asteroid',
      MinRadius: 20,
      MaxRadius: 20,
      Layers: [
        {
          Name: 'Solid',
          FillBlockID: 'rock_basic',
          Ratio: 1.0,
          Veins: [
            {
              BlockId: 'iron_ore',
              SpawnChance: 40,
              MinVeinSize: 4,
              MaxVeinSize: 6, // avg size = 5.0
            },
          ],
        },
      ],
    };

    const compSingle = calculateAsteroidComposition(singleLayerAsteroid);
    const rockBasic = compSingle['rock_basic'] ?? 0;
    const ironOre = compSingle['iron_ore'] ?? 0;
    expect(compSingle['rock_basic']).toBeDefined();
    expect(compSingle['iron_ore']).toBeDefined();
    // Sum of percentages must equal 100.0%
    const sumSingle = Math.round((rockBasic + ironOre) * 10) / 10;
    expect(sumSingle).toBe(100.0);
    expect(rockBasic).toBeGreaterThan(ironOre);

    // 3.2 Complex Multi-Layer Asteroid
    const multiLayerAsteroid: AsteroidJSON = {
      Id: 'ore_rich_cluster',
      Name: 'Ore Rich Cluster',
      MinRadius: 40,
      MaxRadius: 80,
      Layers: [
        {
          Name: 'Crust',
          FillBlockID: 'rock_crust',
          Ratio: 0.3,
          Veins: [
            { BlockId: 'copper_ore', SpawnChance: 30, MinVeinSize: 3, MaxVeinSize: 5 },
          ],
        },
        {
          Name: 'Mantle',
          FillBlockID: 'rock_mantle',
          Ratio: 0.5,
          Veins: [
            { BlockId: 'iron_ore', SpawnChance: 50, MinVeinSize: 4, MaxVeinSize: 8 },
            { BlockId: 'gold_ore', SpawnChance: 15, MinVeinSize: 2, MaxVeinSize: 4 },
          ],
        },
        {
          Name: 'Core',
          FillBlockID: 'rock_core',
          Ratio: 0.2,
          Veins: [
            { BlockId: 'platinum_ore', SpawnChance: 20, MinVeinSize: 2, MaxVeinSize: 4 },
          ],
        },
      ],
    };

    const compMulti = calculateAsteroidComposition(multiLayerAsteroid);
    const totalPercentage = Object.values(compMulti).reduce((a, b) => a + b, 0);
    expect(Math.round(totalPercentage * 10) / 10).toBe(100.0);

    // Verify all fill and vein blocks are represented
    expect(compMulti['rock_crust']!).toBeGreaterThan(0);
    expect(compMulti['rock_mantle']!).toBeGreaterThan(0);
    expect(compMulti['rock_core']!).toBeGreaterThan(0);
    expect(compMulti['copper_ore']!).toBeGreaterThan(0);
    expect(compMulti['iron_ore']!).toBeGreaterThan(0);
    expect(compMulti['gold_ore']!).toBeGreaterThan(0);
    expect(compMulti['platinum_ore']!).toBeGreaterThan(0);

    // Mantle has highest ratio (0.5), so rock_mantle is the dominant rock type
    const rockMantle = compMulti['rock_mantle'] ?? 0;
    const rockCrust = compMulti['rock_crust'] ?? 0;
    const rockCore = compMulti['rock_core'] ?? 0;
    expect(rockMantle).toBeGreaterThan(rockCrust);
    expect(rockMantle).toBeGreaterThan(rockCore);
  });

  it('Test 4: Biomes and generator settings (Generation/Biomes/*.json, Generation/generator.json: sector densities, fallback biome)', () => {
    // 4.1 Biome definition schema
    const rawBiomeJson = `
      // Outer Rim Crystalline Belt Biome
      {
        "Id": "crystalline_belt",
        "Name": "Crystalline Belt",
        "Description": "High density crystal and mineral belt.",
        "SpawnChance": 120,
        "MinDistanceFromCenter": 2000,
        "MaxDistanceFromCenter": 8000,
        "Density": 0.75,
        "MinDistanceBetweenAsteroids": 120,
        "RadiusMultiplier": 1.25,
        "OreMultiplier": 1.5,
        "DebugColor": "#33FFAA",
        "Asteroids": {
          "asteroid_crystal": 60,
          "asteroid_metallic_dense": 40
        }
      }
    `;

    const parsedBiome = parseLooseJson(rawBiomeJson) as BiomeJSON;
    const vBiome = validateBiomeJson(parsedBiome);
    expect(vBiome.valid).toBe(true);
    expect(parsedBiome.Id).toBe('crystalline_belt');
    expect(parsedBiome.SpawnChance).toBe(120);
    expect(parsedBiome.MinDistanceFromCenter).toBe(2000);
    expect(parsedBiome.MaxDistanceFromCenter).toBe(8000);
    expect(parsedBiome.Asteroids?.['asteroid_crystal']).toBe(60);

    // 4.2 Generator settings schema (Generation/generator.json)
    const rawGeneratorJson = `
      {
        "MinAsteroidsInSector": 15,
        "MaxAsteroidsInSector": 45,
        "RejectionSamples": 30,
        "MinDistanceBetweenAsteroids": 90,
        "BiomesMapNoiseFrequency": 0.0015,
        "Biomes": ["starter_orbit", "crystalline_belt", "deep_void"],
        "FallbackBiome": "deep_void"
      }
    `;

    const parsedGen = parseLooseJson(rawGeneratorJson) as GeneratorSettingsJSON;
    const vGen = validateGeneratorSettings(parsedGen);
    expect(vGen.valid).toBe(true);
    expect(parsedGen.MinAsteroidsInSector).toBe(15);
    expect(parsedGen.MaxAsteroidsInSector).toBe(45);
    expect(parsedGen.FallbackBiome).toBe('deep_void');

    // Rejection when MinAsteroids > MaxAsteroids or missing FallbackBiome
    const badGen = {
      MinAsteroidsInSector: 50,
      MaxAsteroidsInSector: 20,
      Biomes: ['starter_orbit'],
      FallbackBiome: '',
    };
    const vBadGen = validateGeneratorSettings(badGen);
    expect(vBadGen.valid).toBe(false);
    expect(vBadGen.errors.some((e) => e.includes('MinAsteroidsInSector cannot be greater'))).toBe(true);
    expect(vBadGen.errors.some((e) => e.includes('FallbackBiome is required'))).toBe(true);
  });

  it('Test 5: Biome map coordinate to biome resolution logic and fallback handling', () => {
    const biomes: BiomeJSON[] = [
      {
        Id: 'starter_orbit',
        Name: 'Starter Orbit',
        MinDistanceFromCenter: 0,
        MaxDistanceFromCenter: 1500,
        SpawnChance: 100,
      },
      {
        Id: 'asteroid_belt',
        Name: 'Asteroid Belt',
        MinDistanceFromCenter: 1500,
        MaxDistanceFromCenter: 5000,
        SpawnChance: 150,
      },
      {
        Id: 'deep_space',
        Name: 'Deep Space',
        MinDistanceFromCenter: 5000,
        MaxDistanceFromCenter: 12000,
        SpawnChance: 80,
      },
    ];

    const generatorSettings: GeneratorSettingsJSON = {
      MinAsteroidsInSector: 10,
      MaxAsteroidsInSector: 30,
      Biomes: ['starter_orbit', 'asteroid_belt', 'deep_space'],
      FallbackBiome: 'empty_void',
    };

    // 5.1 Center coordinates (distance ~500m) -> starter_orbit
    const centerBiome = resolveBiomeAtCoordinate(
      { x: 300, y: 400, z: 0 }, // sqrt(300^2 + 400^2) = 500
      biomes,
      generatorSettings
    );
    expect(centerBiome).toBe('starter_orbit');

    // 5.2 Mid-range coordinates (distance ~2500m) -> asteroid_belt
    const midBiome = resolveBiomeAtCoordinate(
      { x: 1500, y: 2000, z: 0 }, // sqrt(1500^2 + 2000^2) = 2500
      biomes,
      generatorSettings
    );
    expect(midBiome).toBe('asteroid_belt');

    // 5.3 Long-range coordinates (distance ~7000m) -> deep_space
    const longBiome = resolveBiomeAtCoordinate(
      { x: 4200, y: 5600, z: 0 }, // sqrt(4200^2 + 5600^2) = 7000
      biomes,
      generatorSettings
    );
    expect(longBiome).toBe('deep_space');

    // 5.4 Beyond configured range (distance 20000m > 12000m) -> fallback to FallbackBiome 'empty_void'
    const outerVoidBiome = resolveBiomeAtCoordinate(
      { x: 12000, y: 16000, z: 0 }, // sqrt(12000^2 + 16000^2) = 20000
      biomes,
      generatorSettings
    );
    expect(outerVoidBiome).toBe('empty_void');
  });
});
