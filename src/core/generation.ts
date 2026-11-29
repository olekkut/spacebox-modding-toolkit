// Pure TypeScript models and schemas for World & Asteroid Generation.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

import type { RGBColor } from './items';
import type { PlayerSpawnSettings } from './player';

export interface WormSettingsJSON {
  MinCount: number;
  MaxCount: number;
  DiameterInBlocks: number;
  MaxTunnelLength: number;
  PathDeviation: number;
  StepSize: number;
  [key: string]: unknown;
}

export interface AsteroidCavitiesJSON {
  MinCount: number;
  MaxCount: number;
  MinRadius: number;
  MaxRadius: number;
  [key: string]: unknown;
}

export interface AsteroidShapeJSON {
  Chance: number; // 0-100
  Stretch?: number; // 0-0.5
  Warp?: number;    // 0-0.6
  Roughness?: number; // 0-1
  Lobes?: { Chance: number; MinCount: number; MaxCount: number; MinSize: number; MaxSize: number };
  Double?: { Chance: number; MinSize: number; MaxSize: number; Neck: number };
  Torus?: { Chance: number; MinTube: number; MaxTube: number };
  Bite?: { Chance: number; MinSize: number; MaxSize: number };
  Craters?: { MinCount: number; MaxCount: number; MinSize: number; MaxSize: number };
  RemoveFloatingBlocks?: boolean;
  [key: string]: unknown;
}

export interface AsteroidVeinJSON {
  BlockId: string;
  SpawnChance: number; // out of 1 000 000
  MinVeinSize: number;
  MaxVeinSize: number;
  CanSpawnNearVoid?: boolean;
  MinDepth?: number; // 0 surface - 1 core
  MaxDepth?: number;
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  NearCavesOnly?: boolean;
  BiomeMultipliers?: Record<string, number>;
  [key: string]: unknown;
}

export interface AsteroidLayerJSON {
  Name?: string;
  FillBlockID: string;
  Ratio: number;
  Veins?: AsteroidVeinJSON[];
  [key: string]: unknown;
}

export interface AsteroidMobJSON {
  Mob: string;
  Chance: number; // 0-100
  MaxPerChunk?: number;
  MaxPerEntity?: number;
  Layers?: number[];
  MinDepth?: number;
  MaxDepth?: number;
  MaxLightLevel?: number;
  Biomes?: string[];
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  [key: string]: unknown;
}

export interface AsteroidConfig {
  Id: string;
  Name: string;
  MinRadius: number;
  MaxRadius: number;
  DensityThreshold: number; // 0-255, default 33-45
  NoiseOctaves: number;
  NoiseScale: number;
  HasCavities?: boolean;
  HasOreDeposits?: boolean;
  UsePerlinWorms?: boolean;
  WormSettings?: WormSettingsJSON;
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  HollowCorePercent?: number; // 0-90
  Cavities?: AsteroidCavitiesJSON;
  Shape?: AsteroidShapeJSON;
  Layers: AsteroidLayerJSON[];
  Mobs?: AsteroidMobJSON[];
  [key: string]: unknown;
}

export interface BiomeConfig {
  Id: string;
  Name: string;
  Description?: string;
  SpawnChance: number;
  DebugColor?: RGBColor | string;
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  Density?: number; // default 100
  MinDistanceBetweenAsteroids?: number;
  RadiusMultiplier?: number; // default 1
  OreMultiplier?: number;    // default 1
  WormSettings?: WormSettingsJSON;
  Asteroids: Record<string, number>; // asteroidId -> weight
  [key: string]: unknown;
}

export interface GeneratorSettings {
  MinAsteroidsInSector: number;
  MaxAsteroidsInSector: number;
  RejectionSamples: number;
  MinDistanceBetweenAsteroids: number;
  BiomesMapNoiseFrequency: number;
  Biomes: string[];
  FallbackBiome: string;
  PlayerSpawn?: PlayerSpawnSettings;
  [key: string]: unknown;
}

export type AsteroidJSON = AsteroidConfig;
export type AsteroidLayer = AsteroidLayerJSON;
export type VeinJSON = AsteroidVeinJSON;
export type BiomeJSON = BiomeConfig;
export type GeneratorSettingsJSON = GeneratorSettings;

export interface ValidationResult<T> {
  valid: boolean;
  errors: string[];
  data?: T;
}

export function validateAsteroidJson(raw: unknown): ValidationResult<AsteroidJSON> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.Id !== 'string' || obj.Id.trim() === '') {
    errors.push('Id is required and must be a non-empty string');
  }
  if (typeof obj.Name !== 'string' || obj.Name.trim() === '') {
    errors.push('Name is required and must be a non-empty string');
  }
  if (
    typeof obj.MinRadius !== 'number' ||
    obj.MinRadius < 2 ||
    obj.MinRadius > 256
  ) {
    errors.push('MinRadius must be between 2 and 256');
  }
  if (
    typeof obj.MaxRadius !== 'number' ||
    obj.MaxRadius < 2 ||
    obj.MaxRadius > 256 ||
    (typeof obj.MinRadius === 'number' && obj.MaxRadius < obj.MinRadius)
  ) {
    errors.push('MaxRadius must be between 2 and 256 and >= MinRadius');
  }
  if (
    obj.DensityThreshold !== undefined &&
    (typeof obj.DensityThreshold !== 'number' || obj.DensityThreshold < 0 || obj.DensityThreshold > 255)
  ) {
    errors.push('DensityThreshold must be between 0 and 255');
  }
  if (
    obj.HollowCorePercent !== undefined &&
    (typeof obj.HollowCorePercent !== 'number' || obj.HollowCorePercent < 0 || obj.HollowCorePercent > 90)
  ) {
    errors.push('HollowCorePercent must be between 0 and 90');
  }

  if (!Array.isArray(obj.Layers) || obj.Layers.length === 0) {
    errors.push('Layers must be a non-empty array');
  } else {
    obj.Layers.forEach((layer, idx) => {
      if (!layer || typeof layer !== 'object') {
        errors.push(`Layers[${idx}] must be an object`);
        return;
      }
      if (typeof layer.Name !== 'string' || layer.Name.trim() === '') {
        errors.push(`Layers[${idx}].Name must be a non-empty string`);
      }
      if (typeof layer.FillBlockID !== 'string' || layer.FillBlockID.trim() === '') {
        errors.push(`Layers[${idx}].FillBlockID must be a non-empty string`);
      }
      if (typeof layer.Ratio !== 'number' || layer.Ratio <= 0) {
        errors.push(`Layers[${idx}].Ratio must be a positive number`);
      }
      if (layer.Veins !== undefined) {
        if (!Array.isArray(layer.Veins)) {
          errors.push(`Layers[${idx}].Veins must be an array`);
        } else {
          layer.Veins.forEach((vein: Record<string, unknown>, vIdx: number) => {
            if (!vein || typeof vein !== 'object') {
              errors.push(`Layers[${idx}].Veins[${vIdx}] must be an object`);
              return;
            }
            if (typeof vein.BlockId !== 'string' || vein.BlockId.trim() === '') {
              errors.push(`Layers[${idx}].Veins[${vIdx}].BlockId must be non-empty`);
            }
            if (typeof vein.MinVeinSize !== 'number' || vein.MinVeinSize < 1) {
              errors.push(`Layers[${idx}].Veins[${vIdx}].MinVeinSize must be >= 1`);
            }
            if (
              typeof vein.MaxVeinSize !== 'number' ||
              (typeof vein.MinVeinSize === 'number' && vein.MaxVeinSize < vein.MinVeinSize)
            ) {
              errors.push(`Layers[${idx}].Veins[${vIdx}].MaxVeinSize must be >= MinVeinSize`);
            }
          });
        }
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as AsteroidJSON) : undefined,
  };
}

export function validateBiomeJson(raw: unknown): ValidationResult<BiomeJSON> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.Id !== 'string' || obj.Id.trim() === '') {
    errors.push('Id is required and must be a non-empty string');
  }
  if (typeof obj.Name !== 'string' || obj.Name.trim() === '') {
    errors.push('Name is required and must be a non-empty string');
  }
  if (
    obj.SpawnChance !== undefined &&
    (typeof obj.SpawnChance !== 'number' || obj.SpawnChance < 0 || obj.SpawnChance > 255)
  ) {
    errors.push('SpawnChance must be between 0 and 255');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as BiomeJSON) : undefined,
  };
}

export function validateGeneratorSettings(raw: unknown): ValidationResult<GeneratorSettingsJSON> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;

  if (
    obj.MinAsteroidsInSector !== undefined &&
    obj.MaxAsteroidsInSector !== undefined &&
    typeof obj.MinAsteroidsInSector === 'number' &&
    typeof obj.MaxAsteroidsInSector === 'number' &&
    obj.MinAsteroidsInSector > obj.MaxAsteroidsInSector
  ) {
    errors.push('MinAsteroidsInSector cannot be greater than MaxAsteroidsInSector');
  }

  if (!Array.isArray(obj.Biomes)) {
    errors.push('Biomes must be an array of biome IDs');
  }

  if (typeof obj.FallbackBiome !== 'string' || obj.FallbackBiome.trim() === '') {
    errors.push('FallbackBiome is required and must be a non-empty string');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as GeneratorSettingsJSON) : undefined,
  };
}

/**
 * Calculates theoretical volumetric block composition breakdown % for an asteroid
 * based on layer ratios and vein densities.
 */
export function calculateAsteroidComposition(asteroid: AsteroidJSON): Record<string, number> {
  if (!asteroid.Layers || !Array.isArray(asteroid.Layers)) return {};
  const totalRatio = asteroid.Layers.reduce((sum, l) => sum + (l.Ratio || 0), 0);
  if (totalRatio <= 0) return {};

  const composition: Record<string, number> = {};

  for (const layer of asteroid.Layers) {
    const layerVolumeFraction = (layer.Ratio || 0) / totalRatio;
    let veinFractionTotal = 0;

    if (layer.Veins && layer.Veins.length > 0) {
      for (const vein of layer.Veins) {
        const avgSize = (vein.MinVeinSize + vein.MaxVeinSize) / 2;
        const normalizedChance = vein.SpawnChance > 1 ? vein.SpawnChance / 100 : vein.SpawnChance;
        const veinDensity = Math.min(0.25, normalizedChance * (avgSize / 100));

        const veinBlockFraction = layerVolumeFraction * veinDensity;
        composition[vein.BlockId] = (composition[vein.BlockId] ?? 0) + veinBlockFraction;
        veinFractionTotal += veinDensity;
      }
    }

    const fillFraction = layerVolumeFraction * Math.max(0, 1 - veinFractionTotal);
    composition[layer.FillBlockID] = (composition[layer.FillBlockID] ?? 0) + fillFraction;
  }

  const totalWeight = Object.values(composition).reduce((a, b) => a + b, 0);
  if (totalWeight <= 0) return {};
  const result: Record<string, number> = {};
  for (const [blockId, weight] of Object.entries(composition)) {
    result[blockId] = Math.round((weight / totalWeight) * 1000) / 10;
  }

  return result;
}

/**
 * Resolves which biome applies to a coordinate based on distance from center and fallback.
 */
export function resolveBiomeAtCoordinate(
  coords: { x: number; y: number; z: number },
  biomes: BiomeJSON[],
  generatorSettings: GeneratorSettingsJSON
): string {
  const distance = Math.sqrt(coords.x * coords.x + coords.y * coords.y + coords.z * coords.z);

  const matching = biomes.filter((b) => {
    const minD = b.MinDistanceFromCenter ?? 0;
    const maxD = b.MaxDistanceFromCenter ?? Infinity;
    const effectiveMax = maxD === 0 ? Infinity : maxD;
    return distance >= minD && distance <= effectiveMax;
  });

  if (matching.length === 1) {
    return matching[0]!.Id;
  }

  if (matching.length > 1) {
    matching.sort((a, b) => (b.SpawnChance ?? 100) - (a.SpawnChance ?? 100));
    return matching[0]!.Id;
  }

  return generatorSettings.FallbackBiome;
}

