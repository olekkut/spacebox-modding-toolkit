import type { FileSource } from '../../../src/core/gameset';
import { parseLooseJson } from '../../../src/core/gameset';
import { encode as encodePng } from 'fast-png';

// ============================================================================
// 1. In-Memory MockFileSource (implements FileSource)
// ============================================================================

export class MockFileSource implements FileSource {
  public files = new Map<string, Uint8Array>();

  constructor(initialFiles?: Record<string, string | Uint8Array> | Map<string, Uint8Array>) {
    if (initialFiles) {
      if (initialFiles instanceof Map) {
        for (const [k, v] of initialFiles) {
          this.write(k, v);
        }
      } else {
        for (const [k, v] of Object.entries(initialFiles)) {
          this.write(k, v);
        }
      }
    }
  }

  private normalize(path: string): string {
    return path.replace(/\\/g, '/').replace(/^\/+/, '');
  }

  list(): string[] {
    return Array.from(this.files.keys()).sort();
  }

  read(path: string): Uint8Array {
    const key = this.normalize(path);
    const data = this.files.get(key);
    if (!data) {
      throw new Error(`File not found: ${path}`);
    }
    return data;
  }

  readText(path: string): string {
    return new TextDecoder().decode(this.read(path));
  }

  readJson<T = unknown>(path: string): T {
    return parseLooseJson(this.readText(path)) as T;
  }

  write(path: string, content: string | Uint8Array): void {
    const key = this.normalize(path);
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    this.files.set(key, bytes);
  }

  writeJson(path: string, value: unknown): void {
    this.write(path, JSON.stringify(value, null, 2) + '\n');
  }

  exists(path: string): boolean {
    return this.files.has(this.normalize(path));
  }

  delete(path: string): boolean {
    return this.files.delete(this.normalize(path));
  }

  clone(): MockFileSource {
    const copy = new MockFileSource();
    for (const [k, v] of this.files) {
      copy.files.set(k, new Uint8Array(v));
    }
    return copy;
  }
}

// ============================================================================
// 2. Synthetic PNG Generator (In-Memory, strictly R3 Compliant)
// ============================================================================

export function createDummyPng(
  width = 16,
  height = 16,
  rgba: [number, number, number, number] = [200, 100, 50, 255]
): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return encodePng({ width, height, data, channels: 4, depth: 8 });
}

// ============================================================================
// 3. Schema Definitions
// ============================================================================

export interface ModConfig {
  ModId: string;
  ModName: string;
  Description?: string;
  Author?: string;
  Version?: string;
  Extends?: string | string[];
  MinBaseVersion?: string;
  MaxBaseVersion?: string;
  Includes?: string[];
  OxygenConsumeInterval?: number;
  ItemsOnStart?: unknown[];
  [key: string]: unknown;
}

export type PutInSlot = 'auto' | 'hand' | 'hotbar' | 'inventory' | 'equipment';

export interface StartingItem {
  ID: string;
  Count: number;
  PutIn: PutInSlot;
  SlotId?: number;
  [key: string]: unknown;
}

export interface SpawnSettings {
  PreferredSpawnBiome?: string;
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  MinAsteroidRadius?: number;
  ExcludedAsteroids?: string[];
  HealthOnSpawn?: number;
  PowerOnSpawn?: number;
  OxygenOnSpawn?: number;
  [key: string]: unknown;
}

export interface PlayerSpawnParameters {
  GiveItemsOnStart: StartingItem[];
  SpawnSettings: SpawnSettings;
  [key: string]: unknown;
}

export interface GameModeRules {
  BreakBlocks?: boolean;
  PlaceBlocks?: boolean;
  UseWeapons?: boolean;
  TakeDamage?: boolean;
  NeedOxygen?: boolean;
  Collide?: boolean;
  UseGravity?: boolean;
  MobsAttack?: boolean;
  ConsumeItems?: boolean;
  DropItemsOnDeath?: boolean;
  UseItems?: boolean;
  CreativeInventory?: boolean;
  InstantBreak?: boolean;
  BreakUnbreakable?: boolean;
  AreaTools?: boolean;
  ShipLibrary?: boolean;
  FreeFlashlight?: boolean;
  FullRadar?: boolean;
  CountStatistics?: boolean;
  StartItems?: boolean;
  HotbarSlots?: number;
  HotbarRows?: number;
  [key: string]: unknown;
}

export interface GameMode {
  Id: number;
  Key: string;
  Name: string;
  Base?: 'survival' | 'creative' | 'spectator';
  Tag: string;
  TagColor: string;
  Rules: GameModeRules;
  [key: string]: unknown;
}

export interface BlockTextures {
  Active?: {
    All?: string;
    Up?: string;
    Down?: string;
    Left?: string;
    Right?: string;
    Forward?: string;
    Back?: string;
    [key: string]: string | undefined;
  };
  Inactive?: {
    All?: string;
    Up?: string;
    Down?: string;
    Left?: string;
    Right?: string;
    Forward?: string;
    Back?: string;
    [key: string]: string | undefined;
  };
}

export interface CannonSettings {
  Projectile: string;
  ReloadTime?: number;
  ShotSound?: string;
  BarrelLength?: number;
  AimCone?: number;
  TurnSpeed?: number;
  Power?: number;
  [key: string]: unknown;
}

export interface DisassemblerSettings {
  Power?: number;
  [key: string]: unknown;
}

export interface ExplosiveSettings {
  Radius: number;
  Penetration?: number;
  Damage?: number;
  DamageFalloff?: number;
  PushStrength?: number;
  PushRadiusMultiplier?: number;
  ChainDelay?: number;
  DropBlocks?: boolean;
  DestroyStorageItems?: boolean;
  [key: string]: unknown;
}

export interface GeneratorSettings {
  Power: number;
  [key: string]: unknown;
}

export interface StorageSizeSettings {
  x: number;
  y: number;
  [key: string]: unknown;
}

export interface BlockJSON {
  ID: string;
  Name?: string;
  Description?: string;
  Category?: string;
  Type?: string;
  Components?: string[];
  Mass?: number;
  Durability?: number;
  PowerToDrill?: number;
  Unbreakable?: boolean;
  Drop?: string;
  DropQuantity?: number;
  Size?: { X?: number; Y?: number; Z?: number; x?: number; y?: number; z?: number };
  Model?: string;
  FrontDirection?: { x: number; y: number; z: number };
  Textures?: BlockTextures;
  TextureFit?: boolean;
  CellPixels?: number;
  Sounds?: Record<string, unknown>;
  Cannon?: CannonSettings;
  Disassembler?: DisassemblerSettings;
  Explosive?: ExplosiveSettings;
  Generator?: GeneratorSettings;
  StorageSize?: StorageSizeSettings;
  [key: string]: unknown;
}

export type ItemType =
  | 'item'
  | 'drill'
  | 'weapon'
  | 'consumable'
  | 'equipment'
  | 'repair_tool'
  | 'mob_spawner'
  | 'picture';

export type EquipmentSlot =
  | 'Helmet'
  | 'Shoulders'
  | 'Chest'
  | 'Arms'
  | 'Legs'
  | 'Boots'
  | 'PowerGenerator'
  | 'Flashlight'
  | 'Scanner';

export interface ItemJSON {
  ID: string;
  Name: string;
  Description?: string;
  Type: ItemType;
  Category?: string;
  Sprite?: string;
  MaxStack?: number;
  ModelDepth?: number;
  GlowColor?: { r: number; g: number; b: number };

  // Drill
  Tier?: number;
  PowerUsage?: number;
  Range?: number;
  Damage?: number;
  DrillColor?: { r: number; g: number; b: number };
  Sound?: string;

  // Weapon
  Projectile?: string;
  ReloadTime?: number;
  Ammo?: string;
  Spread?: number;
  Recoil?: number;
  AnimationPushback?: number;
  AnimationSpeed?: number;
  ShotSound?: string;

  // Consumable
  HealAmount?: number;
  PowerAmount?: number;
  OxygenAmount?: number;
  UseCooldown?: number;

  // Equipment
  Slot?: EquipmentSlot;
  Health?: number;
  Power?: number;
  ExplosionProtection?: number;
  ArmorModel?: string;
  ArmorTexture?: string;
  EquipSound?: string;
  Flashlight?: {
    Intensity?: number;
    Range?: number;
    InnerAngle?: number;
    OuterAngle?: number;
  };
  Radar?: {
    Range?: number;
    ShowMass?: boolean;
  };

  // Repair tool
  RepairTime?: number;
  PowerPerSecond?: number;

  // Mob spawner
  Mob?: string;

  // Picture
  Picture?: string;
  Width?: number;
  Height?: number;

  [key: string]: unknown;
}

export interface ProjectileJSON {
  Speed?: number;
  MaxTravelDistance?: number;
  Length?: number;
  Thickness?: number;
  Color?: { r: number; g: number; b: number };
  Damage?: number;
  DamageBlocks?: number;
  Penetration?: number;
  MaximumBlocksCanDestroy?: number;
  DropBlock?: boolean;
  RicochetAngle?: number;
  PossibleRicochets?: number;
  ImpactSphere?: boolean;
  ImpactExplosionRadius?: number;
  [key: string]: unknown;
}

export interface PackConfig {
  Id: string;
  Name: string;
  Description?: string;
  Author?: string;
  Version?: string;
  [key: string]: unknown;
}

// ============================================================================
// 4. Schema Validators & Helpers
// ============================================================================

export interface ValidationResult<T> {
  valid: boolean;
  errors: string[];
  data?: T;
}

export function validateModConfig(raw: unknown): ValidationResult<ModConfig> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;
  const modId = obj.ModId;
  const modName = obj.ModName;

  if (typeof modId !== 'string' || modId.trim() === '') {
    errors.push('ModId is required and must be a non-empty string');
  }
  if (typeof modName !== 'string' || modName.trim() === '') {
    errors.push('ModName is required and must be a non-empty string');
  }
  if (obj.Version !== undefined && typeof obj.Version !== 'string') {
    errors.push('Version must be a string if provided');
  }
  if (obj.Extends !== undefined) {
    if (typeof obj.Extends !== 'string' && !Array.isArray(obj.Extends)) {
      errors.push('Extends must be a string or string[]');
    }
  }
  if (obj.OxygenConsumeInterval !== undefined && typeof obj.OxygenConsumeInterval !== 'number') {
    errors.push('OxygenConsumeInterval must be a number if provided');
  }
  if (obj.ItemsOnStart !== undefined && !Array.isArray(obj.ItemsOnStart)) {
    errors.push('ItemsOnStart must be an array if provided');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as ModConfig) : undefined,
  };
}

export function validatePlayerSpawnParams(raw: unknown): ValidationResult<PlayerSpawnParameters> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.GiveItemsOnStart)) {
    errors.push('GiveItemsOnStart must be an array');
  } else {
    const validPutIns = new Set(['auto', 'hand', 'hotbar', 'inventory', 'equipment']);
    obj.GiveItemsOnStart.forEach((item, idx) => {
      if (!item || typeof item !== 'object') {
        errors.push(`GiveItemsOnStart[${idx}] must be an object`);
        return;
      }
      const it = item as Record<string, unknown>;
      if (typeof it.ID !== 'string' || it.ID.trim() === '') {
        errors.push(`GiveItemsOnStart[${idx}].ID must be a non-empty string`);
      }
      if (typeof it.Count !== 'number' || it.Count < 1 || it.Count > 255) {
        errors.push(`GiveItemsOnStart[${idx}].Count must be an integer between 1 and 255`);
      }
      if (typeof it.PutIn !== 'string' || !validPutIns.has(it.PutIn)) {
        errors.push(`GiveItemsOnStart[${idx}].PutIn must be one of: auto, hand, hotbar, inventory, equipment`);
      }
      if (it.SlotId !== undefined && typeof it.SlotId !== 'number') {
        errors.push(`GiveItemsOnStart[${idx}].SlotId must be a number`);
      }
    });
  }

  if (obj.SpawnSettings && typeof obj.SpawnSettings === 'object' && !Array.isArray(obj.SpawnSettings)) {
    const s = obj.SpawnSettings as Record<string, unknown>;
    if (s.HealthOnSpawn !== undefined && (typeof s.HealthOnSpawn !== 'number' || s.HealthOnSpawn < 1 || s.HealthOnSpawn > 100)) {
      errors.push('SpawnSettings.HealthOnSpawn must be an integer between 1 and 100');
    }
    if (s.PowerOnSpawn !== undefined && (typeof s.PowerOnSpawn !== 'number' || s.PowerOnSpawn < 0 || s.PowerOnSpawn > 100)) {
      errors.push('SpawnSettings.PowerOnSpawn must be an integer between 0 and 100');
    }
    if (s.OxygenOnSpawn !== undefined && (typeof s.OxygenOnSpawn !== 'number' || s.OxygenOnSpawn < 0 || s.OxygenOnSpawn > 100)) {
      errors.push('SpawnSettings.OxygenOnSpawn must be an integer between 0 and 100');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as PlayerSpawnParameters) : undefined,
  };
}

export function validateGameMode(raw: unknown): ValidationResult<GameMode> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.Id !== 'number' || obj.Id < 0 || obj.Id > 31) {
    errors.push('Id must be an integer between 0 and 31');
  }
  if (typeof obj.Key !== 'string' || obj.Key.trim() === '') {
    errors.push('Key is required and must be a non-empty string');
  }
  if (typeof obj.Name !== 'string' || obj.Name.trim() === '') {
    errors.push('Name is required and must be a non-empty string');
  }
  if (typeof obj.Tag !== 'string' || obj.Tag.length > 3) {
    errors.push('Tag must be a string up to 3 characters');
  }
  if (typeof obj.TagColor !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(obj.TagColor)) {
    errors.push('TagColor must be a 6-digit hex color string (e.g. #4E9A4A)');
  }
  if (!obj.Rules || typeof obj.Rules !== 'object' || Array.isArray(obj.Rules)) {
    errors.push('Rules must be an object');
  } else {
    const rules = obj.Rules as Record<string, unknown>;
    if (rules.HotbarSlots !== undefined && (typeof rules.HotbarSlots !== 'number' || rules.HotbarSlots < 1 || rules.HotbarSlots > 20)) {
      errors.push('Rules.HotbarSlots must be an integer between 1 and 20');
    }
    if (rules.HotbarRows !== undefined && (typeof rules.HotbarRows !== 'number' || rules.HotbarRows < 1 || rules.HotbarRows > 3)) {
      errors.push('Rules.HotbarRows must be an integer between 1 and 3');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as GameMode) : undefined,
  };
}

export function validateBlockJson(raw: unknown): ValidationResult<BlockJSON> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.ID !== 'string' || obj.ID.trim() === '') {
    errors.push('ID is required and must be a non-empty string');
  }
  if (obj.Mass !== undefined && (typeof obj.Mass !== 'number' || obj.Mass < 1 || obj.Mass > 255)) {
    errors.push('Mass must be between 1 and 255');
  }
  if (obj.Durability !== undefined && (typeof obj.Durability !== 'number' || obj.Durability < 1 || obj.Durability > 255)) {
    errors.push('Durability must be between 1 and 255');
  }
  if (obj.PowerToDrill !== undefined && (typeof obj.PowerToDrill !== 'number' || obj.PowerToDrill < 0 || obj.PowerToDrill > 255)) {
    errors.push('PowerToDrill must be between 0 and 255');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as BlockJSON) : undefined,
  };
}

export type CubeFace = 'Up' | 'Down' | 'Left' | 'Right' | 'Forward' | 'Back';

/**
 * Resolves 7-face texture for a block face according to official Spacebox precedence:
 * Inactive face -> Inactive.All -> Active.All -> Active face.
 */
export function resolveFaceTexture(
  textures: BlockTextures | undefined,
  face: CubeFace,
  state: 'Active' | 'Inactive' = 'Active'
): string | undefined {
  if (!textures) return undefined;
  if (state === 'Inactive') {
    return textures.Inactive?.[face]
      ?? textures.Inactive?.All
      ?? textures.Active?.All
      ?? textures.Active?.[face];
  }
  return textures.Active?.[face] ?? textures.Active?.All;
}

export function validateItemJson(raw: unknown): ValidationResult<ItemJSON> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.ID !== 'string' || obj.ID.trim() === '') {
    errors.push('ID is required and must be a non-empty string');
  }
  if (typeof obj.Name !== 'string' || obj.Name.trim() === '') {
    errors.push('Name is required and must be a non-empty string');
  }
  const validTypes = new Set([
    'item', 'drill', 'weapon', 'consumable', 'equipment', 'repair_tool', 'mob_spawner', 'picture'
  ]);
  if (typeof obj.Type !== 'string' || !validTypes.has(obj.Type)) {
    errors.push(`Type must be one of: ${Array.from(validTypes).join(', ')}`);
  }
  if (obj.MaxStack !== undefined && (typeof obj.MaxStack !== 'number' || obj.MaxStack < 1 || obj.MaxStack > 255)) {
    errors.push('MaxStack must be between 1 and 255');
  }

  // Type specific validations
  if (obj.Type === 'weapon') {
    if (obj.ReloadTime !== undefined && (typeof obj.ReloadTime !== 'number' || obj.ReloadTime < 0.05)) {
      errors.push('Weapon ReloadTime must be >= 0.05');
    }
  } else if (obj.Type === 'drill') {
    if (obj.Tier !== undefined && (typeof obj.Tier !== 'number' || obj.Tier < 0 || obj.Tier > 255)) {
      errors.push('Drill Tier must be between 0 and 255');
    }
  } else if (obj.Type === 'equipment') {
    const validSlots = new Set(['Helmet', 'Shoulders', 'Chest', 'Arms', 'Legs', 'Boots', 'PowerGenerator', 'Flashlight', 'Scanner']);
    if (obj.Slot !== undefined && (typeof obj.Slot !== 'string' || !validSlots.has(obj.Slot))) {
      errors.push(`Equipment Slot must be one of: ${Array.from(validSlots).join(', ')}`);
    }
  } else if (obj.Type === 'picture') {
    if (obj.Width !== undefined && (typeof obj.Width !== 'number' || obj.Width < 1 || obj.Width > 4)) {
      errors.push('Picture Width must be between 1 and 4');
    }
    if (obj.Height !== undefined && (typeof obj.Height !== 'number' || obj.Height < 1 || obj.Height > 4)) {
      errors.push('Picture Height must be between 1 and 4');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as ItemJSON) : undefined,
  };
}

export function validateProjectileJson(raw: unknown): ValidationResult<ProjectileJSON> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.Speed !== undefined && (typeof obj.Speed !== 'number' || obj.Speed <= 0)) {
    errors.push('Speed must be a positive number');
  }
  if (obj.MaxTravelDistance !== undefined && (typeof obj.MaxTravelDistance !== 'number' || obj.MaxTravelDistance < 1)) {
    errors.push('MaxTravelDistance must be >= 1');
  }
  if (obj.Color !== undefined) {
    if (!obj.Color || typeof obj.Color !== 'object') {
      errors.push('Color must be an object with r, g, b');
    } else {
      const c = obj.Color as Record<string, unknown>;
      if (typeof c.r !== 'number' || typeof c.g !== 'number' || typeof c.b !== 'number') {
        errors.push('Color r, g, b must all be numbers');
      }
    }
  }
  if (obj.Damage !== undefined && (typeof obj.Damage !== 'number' || obj.Damage < 0 || obj.Damage > 255)) {
    errors.push('Damage must be between 0 and 255');
  }
  if (obj.Penetration !== undefined && (typeof obj.Penetration !== 'number' || obj.Penetration < 0 || obj.Penetration > 255)) {
    errors.push('Penetration must be between 0 and 255');
  }
  if (obj.RicochetAngle !== undefined && (typeof obj.RicochetAngle !== 'number' || obj.RicochetAngle < 0 || obj.RicochetAngle > 90)) {
    errors.push('RicochetAngle must be between 0 and 90 degrees');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as ProjectileJSON) : undefined,
  };
}

export function validatePackConfig(raw: unknown): ValidationResult<PackConfig> {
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

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as PackConfig) : undefined,
  };
}

// ============================================================================
// 5. Asset & Entity Count Calculator
// ============================================================================

export interface GameSetCounts {
  blocks: number;
  items: number;
  projectiles: number;
  blueprints: number;
  recipes: number;
  mobs: number;
  sounds: number;
  blockTextures: number;
  itemSprites: number;
}

export async function calculateGameSetCounts(source: FileSource): Promise<GameSetCounts> {
  const rawList = await source.list();
  const files = rawList.map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''));

  let blocks = 0;
  let items = 0;
  let projectiles = 0;
  let blueprints = 0;
  let recipes = 0;
  let mobs = 0;
  let sounds = 0;
  let blockTextures = 0;
  let itemSprites = 0;

  for (const f of files) {
    const parts = f.split('/');
    const fileName = parts[parts.length - 1]!;

    if (f.startsWith('Blocks/')) {
      if (/\.(png|jpe?g)$/i.test(fileName)) {
        blockTextures++;
      } else if (fileName.endsWith('.json')) {
        if (fileName.toLowerCase() === 'blueprint.json') {
          blueprints++;
        } else if (fileName.toLowerCase() !== 'order.json' && fileName.toLowerCase() !== 'recipes.json' && !fileName.startsWith('_')) {
          blocks++;
        }
      }
    } else if (f.startsWith('Items/')) {
      if (/\.(png|jpe?g)$/i.test(fileName)) {
        itemSprites++;
      } else if (fileName.endsWith('.json')) {
        if (fileName.toLowerCase() === 'blueprint.json') {
          blueprints++;
        } else if (fileName.toLowerCase() !== 'order.json' && !fileName.startsWith('_')) {
          items++;
        }
      }
    } else if (f.startsWith('Projectiles/') && fileName.endsWith('.json')) {
      projectiles++;
    } else if (f.startsWith('Mobs/') && fileName.endsWith('.json')) {
      mobs++;
    } else if (f.startsWith('Recipes/') && fileName.endsWith('.json')) {
      recipes++;
    } else if (f.startsWith('Sounds/') && /\.(ogg|wav|mp3)$/i.test(fileName)) {
      sounds++;
    } else if (fileName.toLowerCase() === 'blueprint.json' || f.startsWith('Crafting/')) {
      if (fileName.endsWith('.json')) {
        blueprints++;
      }
    }
  }

  return {
    blocks,
    items,
    projectiles,
    blueprints,
    recipes,
    mobs,
    sounds,
    blockTextures,
    itemSprites,
  };
}

// ============================================================================
// 6. Synthetic GameSet & TexturePack Builders
// ============================================================================

export interface SyntheticGameSetOptions {
  config?: Partial<ModConfig>;
  extraFiles?: Record<string, string | Uint8Array>;
  blockId?: string;
  block?: Partial<BlockJSON>;
  itemId?: string;
  item?: Partial<ItemJSON>;
  projectileId?: string;
  projectile?: Partial<ProjectileJSON>;
}

export function createSyntheticGameSet(options: SyntheticGameSetOptions = {}): MockFileSource {
  const source = new MockFileSource();

  const cfg: ModConfig = {
    ModId: 'synthetic_gameset',
    ModName: 'Synthetic GameSet',
    Description: 'Synthetic test GameSet environment',
    Author: 'Spacebox Studio Tests',
    Version: '1.0.0',
    Extends: 'empty',
    OxygenConsumeInterval: 10,
    ...options.config,
  };
  source.writeJson('config.json', cfg);
  source.write('icon.png', createDummyPng(32, 32, [80, 140, 220, 255]));

  // Player & GameModes
  const playerSpawn: PlayerSpawnParameters = {
    GiveItemsOnStart: [
      { ID: 'hand_drill', Count: 1, PutIn: 'hand', SlotId: 0 },
      { ID: 'oxygen_tank', Count: 2, PutIn: 'inventory', SlotId: -1 },
    ],
    SpawnSettings: {
      PreferredSpawnBiome: 'asteroid_belt',
      MinDistanceFromCenter: 100,
      MaxDistanceFromCenter: 2000,
      MinAsteroidRadius: 20,
      ExcludedAsteroids: [],
      HealthOnSpawn: 100,
      PowerOnSpawn: 80,
      OxygenOnSpawn: 100,
    },
  };
  source.writeJson('Player/spawn_parameters.json', playerSpawn);

  const survivalMode: GameMode = {
    Id: 0,
    Key: 'survival',
    Name: 'Survival',
    Tag: 'S',
    TagColor: '#4E9A4A',
    Rules: {
      BreakBlocks: true,
      PlaceBlocks: true,
      UseWeapons: true,
      TakeDamage: true,
      NeedOxygen: true,
      Collide: true,
      UseGravity: true,
      MobsAttack: true,
      ConsumeItems: true,
      DropItemsOnDeath: true,
      UseItems: true,
      CreativeInventory: false,
      InstantBreak: false,
      BreakUnbreakable: false,
      HotbarSlots: 10,
      HotbarRows: 1,
    },
  };
  source.writeJson('GameModes/survival.json', survivalMode);

  const creativeMode: GameMode = {
    Id: 1,
    Key: 'creative',
    Name: 'Creative',
    Tag: 'C',
    TagColor: '#3F7CC4',
    Rules: {
      BreakBlocks: true,
      PlaceBlocks: true,
      UseWeapons: true,
      TakeDamage: false,
      NeedOxygen: false,
      Collide: true,
      UseGravity: false,
      MobsAttack: false,
      ConsumeItems: false,
      DropItemsOnDeath: false,
      UseItems: true,
      CreativeInventory: true,
      InstantBreak: true,
      BreakUnbreakable: true,
      HotbarSlots: 10,
      HotbarRows: 1,
    },
  };
  source.writeJson('GameModes/creative.json', creativeMode);

  // Blocks
  const bId = options.blockId ?? (options.block?.ID ?? 'hull_iron');
  const cat = options.block?.Category ?? 'Building';
  const block: BlockJSON = {
    ID: bId,
    Name: options.block?.Name ?? (bId === 'hull_iron' ? 'Iron Hull' : bId),
    Category: cat,
    Type: 'block',
    Mass: 8,
    Durability: 120,
    PowerToDrill: 3,
    Size: { X: 1, Y: 1, Z: 1 },
    Textures: {
      Active: { All: `${bId}_tex` },
      Inactive: { All: `${bId}_off` },
    },
    Drop: '$self',
    DropQuantity: 1,
    ...options.block,
  };
  source.writeJson(`Blocks/${cat}/${bId}/${bId}.json`, block);
  source.write(`Blocks/${cat}/${bId}/${bId}_tex.png`, createDummyPng(32, 32, [180, 180, 190, 255]));
  source.write(`Blocks/${cat}/${bId}/${bId}_off.png`, createDummyPng(32, 32, [90, 90, 95, 255]));
  source.writeJson(`Blocks/${cat}/${bId}/blueprint.json`, {
    Product: { Item: bId, Quantity: 1 },
    Ingredients: [{ Item: 'iron_plate', Quantity: 2 }],
  });
  source.writeJson('Blocks/order.json', [bId]);

  // Items
  const iId = options.itemId ?? 'iron_plate';
  const item: ItemJSON = {
    ID: iId,
    Name: 'Iron Plate',
    Description: 'Sturdy structural metal plate',
    Type: 'item',
    Category: 'Materials',
    Sprite: `${iId}_sprite`,
    MaxStack: 64,
    ModelDepth: 0.5,
  };
  source.writeJson(`Items/Materials/${iId}/${iId}.json`, item);
  source.write(`Items/Materials/${iId}/${iId}_sprite.png`, createDummyPng(16, 16, [160, 160, 160, 255]));
  source.writeJson('Items/order.json', [iId]);

  // Projectiles
  const pId = options.projectileId ?? 'plasma_bolt';
  const projectile: ProjectileJSON = {
    Speed: 25.0,
    MaxTravelDistance: 150,
    Length: 1.5,
    Thickness: 0.3,
    Color: { r: 0, g: 200, b: 255 },
    Damage: 45,
    DamageBlocks: 80,
    Penetration: 50,
    MaximumBlocksCanDestroy: 2,
    DropBlock: false,
    RicochetAngle: 15,
    PossibleRicochets: 1,
    ImpactSphere: true,
    ImpactExplosionRadius: 1.5,
  };
  source.writeJson(`Projectiles/${pId}.json`, projectile);

  // Mobs
  source.writeJson('Mobs/crawler.json', {
    Id: 'crawler',
    Name: 'Cave Crawler',
    Behaviour: 'parasite',
    Health: 40,
    MinDamage: 8,
    MaxDamage: 16,
    Speed: 4.0,
  });

  // Recipes & Crafting
  source.writeJson('Recipes/furnace.json', {
    Type: 'furnace',
    Recipes: [
      {
        DurationSec: 5,
        Ingredient: { Item: 'iron_ore', Quantity: 1 },
        Product: { Item: iId, Quantity: 1 },
      },
    ],
  });

  // Sounds
  source.write('Sounds/Weapons/laser_shot.ogg', new Uint8Array([79, 103, 103, 83, 0, 2, 0, 0]));

  // Disassembly
  source.writeJson('disassembly.json', {
    DefaultReturnPercent: 50,
    DefaultDurationSec: 10,
    Items: [
      {
        Item: bId,
        ReturnPercent: 60,
      },
    ],
  });

  // Extra files injected by caller
  if (options.extraFiles) {
    for (const [p, c] of Object.entries(options.extraFiles)) {
      source.write(p, c);
    }
  }

  return source;
}

// ============================================================================
// 7. Tutorial Schemas, Validators & Helpers (Feature 11)
// ============================================================================

export const ALL_TUTORIAL_TASK_TYPES = [
  'press',
  'hold',
  'wait',
  'look',
  'move',
  'ship_travel',
  'stat',
  'place_block',
  'destroy_block',
  'pickup',
  'craft',
  'process',
  'use_item',
  'use_block',
  'bind_ship_part',
  'create_waypoint',
  'have_item',
  'equip',
  'open_ui',
  'select_hotbar',
  'toggle',
  'pilot',
  'ship_camera',
  'enter_gravity',
  'all_of',
  'any_of',
] as const;

export type TutorialTaskType = (typeof ALL_TUTORIAL_TASK_TYPES)[number];

export interface TutorialRewardItem {
  ID?: string;
  Item?: string;
  Count?: number;
  Quantity?: number;
  [key: string]: unknown;
}

export interface TutorialTask {
  Type: TutorialTaskType | string;
  Label?: string;
  Icon?: string;
  Optional?: boolean;
  Key?: string;
  Item?: string;
  Block?: string;
  Target?: string;
  Window?: string;
  Tasks?: TutorialTask[];
  [key: string]: unknown;
}

export interface TutorialStep {
  Id: string;
  Title: string;
  Text?: string;
  Hint?: string;
  Icon?: string;
  Skippable?: boolean;
  RequiresGameMode?: string;
  Delay?: number;
  ReadSeconds?: number;
  CompleteSound?: string;
  Reward?: TutorialRewardItem[];
  Tasks: TutorialTask[];
  [key: string]: unknown;
}

export interface TutorialChapter {
  Id: string;
  Title: string;
  Icon?: string;
  Optional?: boolean;
  Reward?: TutorialRewardItem[];
  Steps: TutorialStep[];
  [key: string]: unknown;
}

export interface TutorialJSON {
  Id: string;
  Name: string;
  Description?: string;
  GameModes?: string[];
  Order?: number;
  Chapters: TutorialChapter[];
  [key: string]: unknown;
}

export function validateTutorialJson(raw: unknown): ValidationResult<TutorialJSON> {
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
  if (obj.GameModes !== undefined && !Array.isArray(obj.GameModes)) {
    errors.push('GameModes must be an array of strings if provided');
  }
  if (!Array.isArray(obj.Chapters)) {
    errors.push('Chapters must be an array');
  } else {
    const validTaskTypes = new Set<string>(ALL_TUTORIAL_TASK_TYPES);
    obj.Chapters.forEach((ch, chIdx) => {
      if (!ch || typeof ch !== 'object') {
        errors.push(`Chapters[${chIdx}] must be an object`);
        return;
      }
      const c = ch as Record<string, unknown>;
      if (typeof c.Id !== 'string' || c.Id.trim() === '') {
        errors.push(`Chapters[${chIdx}].Id is required`);
      }
      if (typeof c.Title !== 'string' || c.Title.trim() === '') {
        errors.push(`Chapters[${chIdx}].Title is required`);
      }
      if (!Array.isArray(c.Steps)) {
        errors.push(`Chapters[${chIdx}].Steps must be an array`);
      } else {
        c.Steps.forEach((st, stIdx) => {
          if (!st || typeof st !== 'object') {
            errors.push(`Chapters[${chIdx}].Steps[${stIdx}] must be an object`);
            return;
          }
          const s = st as Record<string, unknown>;
          if (typeof s.Id !== 'string' || s.Id.trim() === '') {
            errors.push(`Chapters[${chIdx}].Steps[${stIdx}].Id is required`);
          }
          if (typeof s.Title !== 'string' || s.Title.trim() === '') {
            errors.push(`Chapters[${chIdx}].Steps[${stIdx}].Title is required`);
          }
          if (!Array.isArray(s.Tasks)) {
            errors.push(`Chapters[${chIdx}].Steps[${stIdx}].Tasks must be an array`);
          } else {
            s.Tasks.forEach((tk, tkIdx) => {
              if (!tk || typeof tk !== 'object') {
                errors.push(`Chapters[${chIdx}].Steps[${stIdx}].Tasks[${tkIdx}] must be an object`);
                return;
              }
              const t = tk as Record<string, unknown>;
              if (typeof t.Type !== 'string' || !validTaskTypes.has(t.Type)) {
                errors.push(
                  `Chapters[${chIdx}].Steps[${stIdx}].Tasks[${tkIdx}].Type '${t.Type}' is not a valid task type`
                );
              }
            });
          }
          if (s.Reward !== undefined) {
            if (!Array.isArray(s.Reward)) {
              errors.push(`Chapters[${chIdx}].Steps[${stIdx}].Reward must be an array`);
            } else {
              s.Reward.forEach((rw, rwIdx) => {
                if (!rw || typeof rw !== 'object') {
                  errors.push(`Reward[${rwIdx}] must be an object`);
                  return;
                }
                const r = rw as Record<string, unknown>;
                const id = r.ID ?? r.Item;
                const count = r.Count ?? r.Quantity;
                if (typeof id !== 'string' || id.trim() === '') {
                  errors.push(`Reward[${rwIdx}] requires ID/Item non-empty string`);
                }
                if (typeof count !== 'number' || count < 1 || count > 255) {
                  errors.push(`Reward[${rwIdx}] Count must be between 1 and 255`);
                }
              });
            }
          }
        });
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as TutorialJSON) : undefined,
  };
}

export function substituteTutorialTokens(
  text: string,
  keyBindings: Record<string, string> = {
    jump: 'Space',
    forward: 'W',
    backward: 'S',
    left: 'A',
    right: 'D',
    use: 'E',
    inventory: 'Tab',
  },
  itemNames: Record<string, string> = {},
  blockNames: Record<string, string> = {},
  targets: Record<string, string> = {}
): string {
  return text.replace(/\{(\w+)(?::([^}]+))?\}/g, (match, type, arg) => {
    switch (type) {
      case 'key':
        return `[${keyBindings[arg] ?? arg ?? 'Key'}]`;
      case 'item':
        return itemNames[arg] ?? arg ?? 'Item';
      case 'block':
        return blockNames[arg] ?? arg ?? 'Block';
      case 'target':
        return arg ? (targets[arg] ?? arg) : 'Objective';
      default:
        return match;
    }
  });
}

export function reorderTutorialSteps(chapter: TutorialChapter, fromIdx: number, toIdx: number): TutorialChapter {
  if (fromIdx < 0 || fromIdx >= chapter.Steps.length || toIdx < 0 || toIdx >= chapter.Steps.length) {
    throw new Error(`Invalid step reorder indices: from ${fromIdx} to ${toIdx}`);
  }
  const newSteps = [...chapter.Steps];
  const [removed] = newSteps.splice(fromIdx, 1);
  newSteps.splice(toIdx, 0, removed!);
  return {
    ...chapter,
    Steps: newSteps,
  };
}

// ============================================================================
// 8. Sound Categorization & Cross-Reference Scanner (Feature 12)
// ============================================================================

export interface SoundMetadata {
  path: string;
  name: string;
  category: string;
  format: 'ogg' | 'wav' | 'mp3';
  is3DPositional: boolean;
  volume: number;
}

export function categorizeSoundPath(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const parts = normalized.split('/');
  const soundsIdx = parts.findIndex((p) => p.toLowerCase() === 'sounds');
  if (soundsIdx !== -1 && soundsIdx + 2 < parts.length) {
    const raw = parts[soundsIdx + 1]!;
    const known = ['Blocks', 'Consumables', 'Doors', 'Drills', 'Mobs', 'Weapons', 'UI', 'Mood', 'General'];
    const matched = known.find((k) => k.toLowerCase() === raw.toLowerCase());
    return matched ?? raw;
  }
  if (soundsIdx !== -1 && soundsIdx + 1 < parts.length) {
    return '(root)';
  }
  for (const part of parts) {
    const p = part.toLowerCase();
    if (p === 'blocks') return 'Blocks';
    if (p === 'consumables') return 'Consumables';
    if (p === 'doors') return 'Doors';
    if (p === 'drills') return 'Drills';
    if (p === 'mobs') return 'Mobs';
    if (p === 'weapons') return 'Weapons';
    if (p === 'ui') return 'UI';
    if (p === 'mood') return 'Mood';
  }
  return 'General';
}

export function normalizeSoundKey(refOrPath: string): string {
  let s = refOrPath.replace(/\\/g, '/').trim();
  s = s.replace(/\.(ogg|wav|mp3)$/i, '');
  if (s.toLowerCase().startsWith('sounds/')) {
    s = s.substring(7);
  }
  return s;
}

export function detectAudioExtension(filePath: string): 'ogg' | 'wav' | 'mp3' | null {
  const m = filePath.match(/\.(ogg|wav|mp3)$/i);
  return m ? (m[1]!.toLowerCase() as 'ogg' | 'wav' | 'mp3') : null;
}

export async function scanSoundCrossReferences(source: FileSource): Promise<Map<string, string[]>> {
  const rawList = await source.list();
  const jsonFiles = rawList
    .map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''))
    .filter((f) => f.endsWith('.json') && !f.endsWith('order.json'));

  const references = new Map<string, Set<string>>();

  function addRef(key: string, file: string) {
    const norm = normalizeSoundKey(key).toLowerCase();
    if (!references.has(norm)) {
      references.set(norm, new Set());
    }
    references.get(norm)!.add(file);
  }

  function walk(node: unknown, currentFile: string, inSoundsSection = false) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (inSoundsSection && typeof item === 'string' && item.trim() !== '') {
          addRef(item, currentFile);
        } else {
          walk(item, currentFile, inSoundsSection);
        }
      }
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const lk = k.toLowerCase();
      const isSoundContainer = inSoundsSection || lk === 'sounds';
      if (typeof v === 'string' && v.trim() !== '') {
        if (isSoundContainer || lk.includes('sound') || lk === 'idle' || lk === 'alert' || lk === 'bite' || lk === 'hurt' || lk === 'death' || lk === 'eat') {
          addRef(v, currentFile);
        }
      } else if (Array.isArray(v)) {
        if (isSoundContainer || lk.includes('sound') || lk === 'footsteps') {
          for (const item of v) {
            if (typeof item === 'string' && item.trim() !== '') {
              addRef(item, currentFile);
            }
          }
        } else {
          walk(v, currentFile, false);
        }
      } else {
        walk(v, currentFile, isSoundContainer);
      }
    }
  }

  for (const f of jsonFiles) {
    try {
      const data = await source.read(f);
      const text = new TextDecoder().decode(data);
      const parsed = parseLooseJson(text);
      walk(parsed, f);
    } catch {
      // Ignore unparseable files in scanner
    }
  }

  const result = new Map<string, string[]>();
  for (const [k, s] of references) {
    result.set(k, Array.from(s).sort());
  }
  return result;
}

export async function findMissingAudioReferences(
  source: FileSource
): Promise<{ soundKey: string; referencedBy: string }[]> {
  const refs = await scanSoundCrossReferences(source);
  const rawList = await source.list();
  const availableSounds = new Set<string>();

  for (const f of rawList) {
    const norm = f.replace(/\\/g, '/').replace(/^\/+/, '');
    if (/\.(ogg|wav|mp3)$/i.test(norm)) {
      const key = normalizeSoundKey(norm).toLowerCase();
      availableSounds.add(key);
      const baseName = key.split('/').pop()!;
      availableSounds.add(baseName);
    }
  }

  const missing: { soundKey: string; referencedBy: string }[] = [];
  for (const [key, files] of refs) {
    const baseName = key.split('/').pop()!;
    if (!availableSounds.has(key) && !availableSounds.has(baseName)) {
      for (const file of files) {
        missing.push({ soundKey: key, referencedBy: file });
      }
    }
  }
  return missing;
}

// ============================================================================
// 9. Atlas Targets, Hit-Testing & Packing (Feature 13)
// ============================================================================

export type AtlasTarget = 'Blocks' | 'Blocks emission' | 'Items' | 'Items emission';

export interface AtlasTile {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  target: AtlasTarget;
}

export interface PackedAtlas {
  target: AtlasTarget;
  width: number;
  height: number;
  tiles: AtlasTile[];
  textureCount: number;
}

export function packAtlas(
  textures: { id: string; name: string; width: number; height: number }[],
  target: AtlasTarget,
  maxAtlasWidth = 1024
): PackedAtlas {
  let currentX = 0;
  let currentY = 0;
  let rowHeight = 0;
  let requiredWidth = 0;
  const tiles: AtlasTile[] = [];

  for (const tex of textures) {
    if (currentX + tex.width > maxAtlasWidth && currentX > 0) {
      currentX = 0;
      currentY += rowHeight;
      rowHeight = 0;
    }

    tiles.push({
      id: tex.id,
      name: tex.name,
      x: currentX,
      y: currentY,
      width: tex.width,
      height: tex.height,
      target,
    });

    currentX += tex.width;
    if (currentX > requiredWidth) requiredWidth = currentX;
    if (tex.height > rowHeight) rowHeight = tex.height;
  }

  const totalHeight = currentY + rowHeight;
  const pot = (v: number) => Math.max(32, Math.pow(2, Math.ceil(Math.log2(v || 1))));
  const atlasWidth = pot(requiredWidth);
  const atlasHeight = pot(totalHeight);

  return {
    target,
    width: atlasWidth,
    height: atlasHeight,
    tiles,
    textureCount: tiles.length,
  };
}

export function hitTestAtlasTile(atlas: PackedAtlas, px: number, py: number): AtlasTile | null {
  for (const tile of atlas.tiles) {
    if (px >= tile.x && px < tile.x + tile.width && py >= tile.y && py < tile.y + tile.height) {
      return tile;
    }
  }
  return null;
}

export function calculateFitToView(
  atlasWidth: number,
  atlasHeight: number,
  viewWidth: number,
  viewHeight: number
): { scale: number; fitScale: number } {
  const scaleX = viewWidth / atlasWidth;
  const scaleY = viewHeight / atlasHeight;
  const fitScale = Math.min(scaleX, scaleY);
  const scale = Math.max(0.05, Math.min(10.0, fitScale));
  return { scale, fitScale };
}

// ============================================================================
// 10. File System Tree, Validation & Classification (Feature 14)
// ============================================================================

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: FileTreeNode[];
  isBinary?: boolean;
}

export function classifyFileType(filePath: string): { isBinary: boolean; isText: boolean; extension: string } {
  const match = filePath.match(/\.([a-zA-Z0-9_-]+)$/);
  const ext = match ? match[1]!.toLowerCase() : '';
  const binaryExtensions = new Set(['png', 'jpg', 'jpeg', 'ogg', 'wav', 'mp3', 'obj', 'sbs', 'bin', 'zip']);
  const isBinary = binaryExtensions.has(ext);
  return {
    isBinary,
    isText: !isBinary,
    extension: ext,
  };
}

export function buildFileTree(paths: string[]): FileTreeNode {
  const root: FileTreeNode = { name: '', path: '', type: 'directory', children: [] };

  for (const rawPath of paths) {
    const clean = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const segments = clean.split('/');
    let current = root;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      const isLast = i === segments.length - 1;
      const currentPath = segments.slice(0, i + 1).join('/');

      if (isLast) {
        const { isBinary } = classifyFileType(clean);
        current.children = current.children ?? [];
        current.children.push({
          name: seg,
          path: currentPath,
          type: 'file',
          isBinary,
        });
      } else {
        current.children = current.children ?? [];
        let dir = current.children.find((c) => c.name === seg && c.type === 'directory');
        if (!dir) {
          dir = {
            name: seg,
            path: currentPath,
            type: 'directory',
            children: [],
          };
          current.children.push(dir);
        }
        current = dir;
      }
    }
  }

  function sortNode(n: FileTreeNode) {
    if (n.children) {
      n.children.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      for (const c of n.children) sortNode(c);
    }
  }
  sortNode(root);

  return root;
}

export function validateFilePath(filePath: string): { valid: boolean; error?: string } {
  if (!filePath || filePath.trim() === '') {
    return { valid: false, error: 'File path cannot be empty' };
  }
  const clean = filePath.replace(/\\/g, '/');
  if (clean.startsWith('/') || clean.endsWith('/')) {
    return { valid: false, error: 'Path cannot have leading or trailing slashes' };
  }
  if (clean.includes('//')) {
    return { valid: false, error: 'Path cannot contain consecutive slashes' };
  }
  const segments = clean.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.' || seg.startsWith('.'))) {
    return { valid: false, error: 'Path cannot contain directory traversal segments (.. or .)' };
  }
  if (/[*?"<>|]/.test(clean)) {
    return { valid: false, error: 'Path contains illegal characters (* ? " < > |)' };
  }
  return { valid: true };
}

export function isProtectedGameSetFile(filePath: string): boolean {
  const norm = filePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return norm === 'config.json';
}

// ============================================================================
// 11. Texture Pack Overrides & Composite Atlas (Feature 15)
// ============================================================================

export interface TextureOverride {
  category: 'Blocks' | 'Items' | 'Emissions';
  id: string;
  basePath: string;
  overridePath: string | null;
  isOverridden: boolean;
}

export async function compareTextureOverrides(gameSet: FileSource, pack: FileSource): Promise<TextureOverride[]> {
  const baseFiles = (await gameSet.list()).map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''));
  const packFiles = new Set((await pack.list()).map((f) => f.replace(/\\/g, '/').replace(/^\/+/, '')));

  const overrides: TextureOverride[] = [];

  for (const f of baseFiles) {
    let cat: 'Blocks' | 'Items' | 'Emissions' | null = null;
    if (f.startsWith('Blocks/') && /\.(png|jpe?g)$/i.test(f)) {
      cat = 'Blocks';
    } else if (f.startsWith('Items/') && /\.(png|jpe?g)$/i.test(f)) {
      cat = 'Items';
    } else if (f.startsWith('Emissions/') && /\.(png|jpe?g)$/i.test(f)) {
      cat = 'Emissions';
    }

    if (!cat) continue;

    const fileName = f.split('/').pop()!;
    const id = fileName.replace(/\.(png|jpe?g)$/i, '');

    let overridePath: string | null = null;
    const directCandidate = `${cat}/${fileName}`;
    if (packFiles.has(directCandidate)) {
      overridePath = directCandidate;
    } else if (packFiles.has(f)) {
      overridePath = f;
    }

    overrides.push({
      category: cat,
      id,
      basePath: f,
      overridePath,
      isOverridden: overridePath !== null,
    });
  }

  return overrides;
}

export async function copyTextureIntoPack(
  gameSet: FileSource,
  pack: MockFileSource,
  relativePath: string
): Promise<void> {
  const clean = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const data = await gameSet.read(clean);
  const fileName = clean.split('/').pop()!;
  const cat = clean.startsWith('Items/') ? 'Items' : clean.startsWith('Emissions/') ? 'Emissions' : 'Blocks';
  const packPath = `${cat}/${fileName}`;
  pack.write(packPath, data);
}

export async function removeTextureFromPack(pack: MockFileSource, relativePath: string): Promise<boolean> {
  const clean = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  return pack.delete(clean);
}

export async function generateCompositeAtlas(
  gameSet: FileSource,
  pack: FileSource,
  category: 'Blocks' | 'Items'
): Promise<{ tiles: { id: string; source: 'pack' | 'gameset'; data: Uint8Array }[] }> {
  const overrides = await compareTextureOverrides(gameSet, pack);
  const relevant = overrides.filter((o) => o.category === category);
  const tiles: { id: string; source: 'pack' | 'gameset'; data: Uint8Array }[] = [];

  for (const o of relevant) {
    if (o.isOverridden && o.overridePath) {
      const data = await pack.read(o.overridePath);
      tiles.push({ id: o.id, source: 'pack', data });
    } else {
      const data = await gameSet.read(o.basePath);
      tiles.push({ id: o.id, source: 'gameset', data });
    }
  }

  return { tiles };
}


// ============================================================================
// 7. Tier 1 (Part 2) Schemas, Validators & Simulation Engines
// ============================================================================

// --- Feature 6: Recipes Schemas & Validators ---

export interface BlueprintItem {
  Item: string;
  Quantity: number;
  [key: string]: unknown;
}

export interface BlueprintJSON {
  Product?: BlueprintItem;
  Ingredients: BlueprintItem[];
  [key: string]: unknown;
}

export function isVirtualItem(itemId: string): boolean {
  return itemId === '$health' || itemId === '$power' || itemId.startsWith('$');
}

export function validateBlueprintJson(
  raw: unknown,
  defaultProductId?: string
): ValidationResult<BlueprintJSON> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;

  let product = obj.Product as BlueprintItem | undefined;
  if (!product) {
    if (defaultProductId) {
      product = { Item: defaultProductId, Quantity: 1 };
    } else {
      errors.push('Product is required in blueprint');
    }
  } else {
    if (typeof product !== 'object' || Array.isArray(product)) {
      errors.push('Product must be an object');
    } else {
      if (typeof product.Item !== 'string' || product.Item.trim() === '') {
        errors.push('Product.Item must be a non-empty string');
      }
      if (
        typeof product.Quantity !== 'number' ||
        product.Quantity < 1 ||
        product.Quantity > 255
      ) {
        errors.push('Product.Quantity must be an integer between 1 and 255');
      }
    }
  }

  if (!Array.isArray(obj.Ingredients)) {
    errors.push('Ingredients must be an array');
  } else {
    for (let i = 0; i < obj.Ingredients.length; i++) {
      const ing = obj.Ingredients[i];
      if (!ing || typeof ing !== 'object' || Array.isArray(ing)) {
        errors.push(`Ingredients[${i}] must be an object`);
        continue;
      }
      if (typeof ing.Item !== 'string' || ing.Item.trim() === '') {
        errors.push(`Ingredients[${i}].Item must be a non-empty string`);
      }
      if (
        typeof ing.Quantity !== 'number' ||
        ing.Quantity < 1 ||
        ing.Quantity > 255
      ) {
        errors.push(`Ingredients[${i}].Quantity must be between 1 and 255`);
      }
      if (product && ing.Item === product.Item) {
        errors.push(
          `Self-referential recipe loop detected: Product '${product.Item}' cannot be an ingredient in its own recipe`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? ({ ...obj, Product: product } as BlueprintJSON) : undefined,
  };
}

export interface MachineRecipeEntry {
  DurationSec: number;
  Ingredient: BlueprintItem;
  Product: BlueprintItem;
  [key: string]: unknown;
}

export interface MachineRecipeFile {
  Type: string;
  Recipes: MachineRecipeEntry[];
  [key: string]: unknown;
}

export function validateMachineRecipeFile(raw: unknown): ValidationResult<MachineRecipeFile> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.Type !== 'string' || obj.Type.trim() === '') {
    errors.push('Type is required and must be a non-empty string');
  }

  if (!Array.isArray(obj.Recipes)) {
    errors.push('Recipes must be an array');
  } else {
    obj.Recipes.forEach((rec, idx) => {
      if (!rec || typeof rec !== 'object') {
        errors.push(`Recipes[${idx}] must be an object`);
        return;
      }
      if (typeof rec.DurationSec !== 'number' || rec.DurationSec <= 0) {
        errors.push(`Recipes[${idx}].DurationSec must be a positive number`);
      }
      if (!rec.Ingredient || typeof rec.Ingredient !== 'object' || !rec.Ingredient.Item || rec.Ingredient.Quantity < 1) {
        errors.push(`Recipes[${idx}].Ingredient must have non-empty Item and Quantity >= 1`);
      }
      if (!rec.Product || typeof rec.Product !== 'object' || !rec.Product.Item || rec.Product.Quantity < 1) {
        errors.push(`Recipes[${idx}].Product must have non-empty Item and Quantity >= 1`);
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as MachineRecipeFile) : undefined,
  };
}

export interface CraftingCategory {
  Id: string;
  Name: string;
  Icon: string;
  Row: 1 | 2;
  Group: string;
  [key: string]: unknown;
}

export interface CraftingCategoriesJSON {
  Categories: CraftingCategory[];
  [key: string]: unknown;
}

export function validateCraftingCategories(raw: unknown): ValidationResult<CraftingCategoriesJSON> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.Categories)) {
    errors.push('Categories must be an array');
  } else {
    obj.Categories.forEach((cat, idx) => {
      if (!cat || typeof cat !== 'object') {
        errors.push(`Categories[${idx}] must be an object`);
        return;
      }
      if (typeof cat.Id !== 'string' || cat.Id.trim() === '') {
        errors.push(`Categories[${idx}].Id must be a non-empty string`);
      }
      if (typeof cat.Name !== 'string' || cat.Name.trim() === '') {
        errors.push(`Categories[${idx}].Name must be a non-empty string`);
      }
      if (cat.Row !== 1 && cat.Row !== 2) {
        errors.push(`Categories[${idx}].Row must be either 1 or 2`);
      }
      if (typeof cat.Group !== 'string' || cat.Group.trim() === '') {
        errors.push(`Categories[${idx}].Group must be a non-empty string`);
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as CraftingCategoriesJSON) : undefined,
  };
}

// --- Feature 7: Disassembly Schemas & Calculation Engine ---

export interface DisassemblyItemRule {
  Item: string;
  Disabled?: boolean;
  ReturnPercent?: number;
  DurationSec?: number;
  InputQuantity?: number;
  Products?: BlueprintItem[];
  [key: string]: unknown;
}

export interface DisassemblyConfig {
  DefaultReturnPercent: number;
  DefaultDurationSec: number;
  Items?: DisassemblyItemRule[];
  [key: string]: unknown;
}

export function validateDisassemblyConfig(raw: unknown): ValidationResult<DisassemblyConfig> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;

  if (
    typeof obj.DefaultReturnPercent !== 'number' ||
    obj.DefaultReturnPercent < 0 ||
    obj.DefaultReturnPercent > 100
  ) {
    errors.push('DefaultReturnPercent must be an integer between 0 and 100');
  }

  if (
    typeof obj.DefaultDurationSec !== 'number' ||
    obj.DefaultDurationSec <= 0
  ) {
    errors.push('DefaultDurationSec must be a positive number');
  }

  if (obj.Items !== undefined) {
    if (!Array.isArray(obj.Items)) {
      errors.push('Items must be an array if provided');
    } else {
      obj.Items.forEach((it, idx) => {
        if (!it || typeof it !== 'object') {
          errors.push(`Items[${idx}] must be an object`);
          return;
        }
        if (typeof it.Item !== 'string' || it.Item.trim() === '') {
          errors.push(`Items[${idx}].Item must be a non-empty string`);
        }
        if (
          it.ReturnPercent !== undefined &&
          (typeof it.ReturnPercent !== 'number' || it.ReturnPercent < 0 || it.ReturnPercent > 100)
        ) {
          errors.push(`Items[${idx}].ReturnPercent must be between 0 and 100`);
        }
        if (
          it.DurationSec !== undefined &&
          (typeof it.DurationSec !== 'number' || it.DurationSec <= 0)
        ) {
          errors.push(`Items[${idx}].DurationSec must be a positive number`);
        }
        if (
          it.InputQuantity !== undefined &&
          (typeof it.InputQuantity !== 'number' || it.InputQuantity < 1 || it.InputQuantity > 255)
        ) {
          errors.push(`Items[${idx}].InputQuantity must be between 1 and 255`);
        }
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as DisassemblyConfig) : undefined,
  };
}

export interface DisassemblyReturnResult {
  disabled: boolean;
  durationSec: number;
  inputQuantity: number;
  products: BlueprintItem[];
}

export function calculateDisassemblyReturn(
  rule: DisassemblyItemRule | undefined,
  defaultReturnPercent: number,
  defaultDurationSec: number,
  blueprintIngredients?: BlueprintItem[]
): DisassemblyReturnResult {
  if (rule?.Disabled) {
    return {
      disabled: true,
      durationSec: rule.DurationSec ?? defaultDurationSec,
      inputQuantity: rule.InputQuantity ?? 1,
      products: [],
    };
  }

  const durationSec = rule?.DurationSec ?? defaultDurationSec;
  const inputQuantity = rule?.InputQuantity ?? 1;

  // Custom products override
  if (rule?.Products && rule.Products.length > 0) {
    return {
      disabled: false,
      durationSec,
      inputQuantity,
      products: rule.Products.map((p) => ({ ...p })),
    };
  }

  // Fallback to blueprint ingredients
  if (!blueprintIngredients || blueprintIngredients.length === 0) {
    return {
      disabled: false,
      durationSec,
      inputQuantity,
      products: [],
    };
  }

  const returnPercent = rule?.ReturnPercent ?? defaultReturnPercent;
  const products: BlueprintItem[] = [];

  for (const ing of blueprintIngredients) {
    // Exclude virtual items ($health, $power, etc.)
    if (isVirtualItem(ing.Item)) {
      continue;
    }
    const returnedQty = Math.floor((ing.Quantity * returnPercent) / 100);
    if (returnedQty > 0) {
      products.push({
        Item: ing.Item,
        Quantity: returnedQty,
      });
    }
  }

  return {
    disabled: false,
    durationSec,
    inputQuantity,
    products,
  };
}

export function moveItemInArray<T>(list: T[], index: number, direction: 'up' | 'down'): T[] {
  const result = [...list];
  if (direction === 'up' && index > 0) {
    const temp = result[index - 1]!;
    result[index - 1] = result[index]!;
    result[index] = temp;
  } else if (direction === 'down' && index < result.length - 1) {
    const temp = result[index + 1]!;
    result[index + 1] = result[index]!;
    result[index] = temp;
  }
  return result;
}

// --- Feature 8: Loot Drop Tables & Roll Simulator ---

export interface LootEntry {
  ID: string;
  Probability: number;
  MinCount: number;
  MaxCount: number;
  [key: string]: unknown;
}

export function validateLootTable(raw: unknown): ValidationResult<LootEntry[]> {
  const errors: string[] = [];
  if (!Array.isArray(raw)) {
    return { valid: false, errors: ['Loot table must be a JSON array of entries'] };
  }

  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`LootEntry[${idx}] must be an object`);
      return;
    }
    const e = entry as Record<string, unknown>;
    if (typeof e.ID !== 'string' || e.ID.trim() === '') {
      errors.push(`LootEntry[${idx}].ID must be a non-empty string`);
    }
    if (
      typeof e.Probability !== 'number' ||
      e.Probability < 0 ||
      e.Probability > 100
    ) {
      errors.push(`LootEntry[${idx}].Probability must be between 0 and 100`);
    }
    if (typeof e.MinCount !== 'number' || e.MinCount < 0) {
      errors.push(`LootEntry[${idx}].MinCount must be an integer >= 0`);
    }
    if (typeof e.MaxCount !== 'number' || (typeof e.MinCount === 'number' && e.MaxCount < e.MinCount)) {
      errors.push(`LootEntry[${idx}].MaxCount must be an integer >= MinCount`);
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as LootEntry[]) : undefined,
  };
}

export class SeededPRNG {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) || 1;
  }

  /**
   * Generates pseudo-random float in [0, 1) using Mulberry32.
   */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Generates pseudo-random integer in [min, max] inclusive.
   */
  rangeInt(min: number, max: number): number {
    if (max <= min) return min;
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
}

export function simulateLootRoll(
  table: LootEntry[],
  seed: number
): Array<{ ID: string; Count: number }> {
  const prng = new SeededPRNG(seed);
  const dropped: Array<{ ID: string; Count: number }> = [];

  for (const entry of table) {
    const roll = prng.next() * 100; // 0..100
    if (roll < entry.Probability) {
      const count = prng.rangeInt(entry.MinCount, entry.MaxCount);
      if (count > 0) {
        dropped.push({
          ID: entry.ID,
          Count: count,
        });
      }
    }
  }

  return dropped;
}

// --- Feature 9: Mobs Schemas & Simulation ---

export interface MobSounds {
  Idle?: string;
  Alert?: string;
  Bite?: string;
  Hurt?: string;
  Death?: string;
  Eat?: string;
  IdleIntervalMin?: number;
  IdleIntervalMax?: number;
  Volume?: number;
  [key: string]: unknown;
}

export interface DeathParticles {
  Color?: { r: number; g: number; b: number };
  Count?: number;
  Speed?: number;
  Size?: number;
  Life?: number;
  Radius?: number;
  [key: string]: unknown;
}

export interface MobSpawnSettings {
  Enabled?: boolean;
  Interval?: number;
  Chance?: number;
  MaxTotal?: number;
  MaxPerChunk?: number;
  MaxLightLevel?: number;
  RequiresNaturalBlocks?: boolean;
  MinPlayerDistance?: number;
  MaxPlayerDistance?: number;
  DespawnDistance?: number;
  [key: string]: unknown;
}

export interface MobJSON {
  Id: string;
  Name: string;
  Behaviour?: string;
  Model?: string;
  Texture?: string;
  Scale?: number;
  Radius?: number;

  // Combat
  Health?: number;
  MinDamage?: number;
  MaxDamage?: number;
  AttackRange?: number;
  AttackCooldown?: number;

  // Movement
  Speed?: number;
  ChaseSpeed?: number;
  FleeSpeed?: number;
  TurnSpeed?: number;
  ReturnDistance?: number;

  // Senses
  SightRange?: number;
  FieldOfView?: number;
  HearingRange?: number;
  DarkSightRange?: number;
  FleeChance?: number;
  WatchChance?: number;

  // Feeding
  EatTime?: number;
  FoodSearchRadius?: number;
  MealIntervalMin?: number;
  MealIntervalMax?: number;
  MealNearDistance?: number;
  MealFarDistance?: number;
  EdibleBlocks?: string[];

  // Loot & Audio
  Loot?: string;
  Sounds?: MobSounds;
  DeathParticles?: DeathParticles;
  Spawn?: MobSpawnSettings;

  [key: string]: unknown;
}

export function validateMobJson(raw: unknown): ValidationResult<MobJSON> {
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

  if (obj.Scale !== undefined && (typeof obj.Scale !== 'number' || obj.Scale < 0.05)) {
    errors.push('Scale must be a number >= 0.05');
  }
  if (obj.Radius !== undefined && (typeof obj.Radius !== 'number' || obj.Radius < 0.1 || obj.Radius > 0.49)) {
    errors.push('Radius must be between 0.1 and 0.49');
  }

  // Combat
  if (obj.Health !== undefined && (typeof obj.Health !== 'number' || obj.Health <= 0)) {
    errors.push('Health must be a positive number');
  }
  if (obj.MinDamage !== undefined && (typeof obj.MinDamage !== 'number' || obj.MinDamage < 0)) {
    errors.push('MinDamage must be >= 0');
  }
  if (obj.MaxDamage !== undefined && typeof obj.MinDamage === 'number' && (typeof obj.MaxDamage !== 'number' || obj.MaxDamage < obj.MinDamage)) {
    errors.push('MaxDamage must be >= MinDamage');
  }
  if (obj.AttackRange !== undefined && (typeof obj.AttackRange !== 'number' || obj.AttackRange < 0.5)) {
    errors.push('AttackRange must be >= 0.5');
  }
  if (obj.AttackCooldown !== undefined && (typeof obj.AttackCooldown !== 'number' || obj.AttackCooldown < 0.1)) {
    errors.push('AttackCooldown must be >= 0.1');
  }

  // Senses
  if (obj.FieldOfView !== undefined && (typeof obj.FieldOfView !== 'number' || obj.FieldOfView < 0 || obj.FieldOfView > 360)) {
    errors.push('FieldOfView must be between 0 and 360 degrees');
  }
  if (obj.EdibleBlocks !== undefined && !Array.isArray(obj.EdibleBlocks)) {
    errors.push('EdibleBlocks must be an array of strings');
  }

  // Spawn
  if (obj.Spawn !== undefined) {
    if (typeof obj.Spawn !== 'object' || Array.isArray(obj.Spawn)) {
      errors.push('Spawn must be an object');
    } else {
      const sp = obj.Spawn as Record<string, unknown>;
      if (sp.Chance !== undefined && (typeof sp.Chance !== 'number' || sp.Chance < 0 || sp.Chance > 100)) {
        errors.push('Spawn.Chance must be between 0 and 100');
      }
      if (sp.MaxLightLevel !== undefined && (typeof sp.MaxLightLevel !== 'number' || sp.MaxLightLevel < 0 || sp.MaxLightLevel > 15)) {
        errors.push('Spawn.MaxLightLevel must be between 0 and 15');
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as MobJSON) : undefined,
  };
}

export function canMobEatBlock(mob: MobJSON, blockId: string): boolean {
  if (!mob.EdibleBlocks || !Array.isArray(mob.EdibleBlocks)) return false;
  return mob.EdibleBlocks.includes(blockId);
}

// --- Feature 10: Generation Schemas & Procedural Resolution ---

export interface VeinJSON {
  BlockId: string;
  SpawnChance: number;
  MinVeinSize: number;
  MaxVeinSize: number;
  CanSpawnNearVoid?: boolean;
  MinDepth?: number;
  MaxDepth?: number;
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  NearCavesOnly?: boolean;
  BiomeMultipliers?: Record<string, number>;
  [key: string]: unknown;
}

export interface AsteroidLayer {
  Name: string;
  FillBlockID: string;
  Ratio: number;
  Veins?: VeinJSON[];
  [key: string]: unknown;
}

export interface AsteroidCavities {
  MinCount?: number;
  MaxCount?: number;
  MinRadius?: number;
  MaxRadius?: number;
  [key: string]: unknown;
}

export interface AsteroidWormSettings {
  MinCount?: number;
  MaxCount?: number;
  DiameterInBlocks?: number;
  MaxTunnelLength?: number;
  PathDeviation?: number;
  StepSize?: number;
  [key: string]: unknown;
}

export interface AsteroidShape {
  Chance?: number;
  Stretch?: unknown;
  Warp?: unknown;
  Roughness?: unknown;
  RemoveFloatingBlocks?: boolean;
  Lobes?: unknown;
  Double?: unknown;
  Torus?: unknown;
  Bite?: unknown;
  Craters?: unknown;
  [key: string]: unknown;
}

export interface AsteroidMobSpawn {
  Mob: string;
  Chance: number;
  MaxPerChunk?: number;
  MaxPerEntity?: number;
  Layers?: string[];
  MinDepth?: number;
  MaxDepth?: number;
  MaxLightLevel?: number;
  Biomes?: string[];
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  [key: string]: unknown;
}

export interface AsteroidJSON {
  Id: string;
  Name: string;
  MinRadius: number;
  MaxRadius: number;
  DensityThreshold?: number;
  NoiseOctaves?: number;
  NoiseScale?: number;
  HasCavities?: boolean;
  HasOreDeposits?: boolean;
  UsePerlinWorms?: boolean;
  HollowCorePercent?: number;
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  Cavities?: AsteroidCavities;
  WormSettings?: AsteroidWormSettings;
  Shape?: AsteroidShape;
  Layers: AsteroidLayer[];
  Mobs?: AsteroidMobSpawn[];
  [key: string]: unknown;
}

export interface BiomeJSON {
  Id: string;
  Name: string;
  Description?: string;
  SpawnChance?: number;
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number;
  Density?: number;
  MinDistanceBetweenAsteroids?: number;
  RadiusMultiplier?: number;
  OreMultiplier?: number;
  DebugColor?: string;
  Asteroids?: Record<string, number>;
  WormSettings?: AsteroidWormSettings;
  [key: string]: unknown;
}

export interface GeneratorSettingsJSON {
  MinAsteroidsInSector?: number;
  MaxAsteroidsInSector?: number;
  RejectionSamples?: number;
  MinDistanceBetweenAsteroids?: number;
  BiomesMapNoiseFrequency?: number;
  Biomes: string[];
  FallbackBiome: string;
  [key: string]: unknown;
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
  if (typeof obj.MinRadius !== 'number' || obj.MinRadius < 2 || obj.MinRadius > 256) {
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
  const totalRatio = asteroid.Layers.reduce((sum, l) => sum + l.Ratio, 0);
  if (totalRatio <= 0) return {};

  const composition: Record<string, number> = {};

  for (const layer of asteroid.Layers) {
    const layerVolumeFraction = layer.Ratio / totalRatio;
    let veinFractionTotal = 0;

    if (layer.Veins && layer.Veins.length > 0) {
      for (const vein of layer.Veins) {
        // Effective vein volume density factor: normalized SpawnChance * avgSize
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

  // Normalize percentages to sum exactly to 100%
  const totalWeight = Object.values(composition).reduce((a, b) => a + b, 0);
  const result: Record<string, number> = {};
  for (const [blockId, weight] of Object.entries(composition)) {
    result[blockId] = Math.round((weight / totalWeight) * 1000) / 10; // 1 decimal place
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

  // Find candidate biomes whose distance bounds contain the coordinate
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
    // Sort by highest spawn chance or priority
    matching.sort((a, b) => (b.SpawnChance ?? 100) - (a.SpawnChance ?? 100));
    return matching[0]!.Id;
  }

  return generatorSettings.FallbackBiome;
}


export interface SyntheticTexturePackOptions {
  config?: Partial<PackConfig>;
  extraFiles?: Record<string, string | Uint8Array>;
}

export function createSyntheticTexturePack(options: SyntheticTexturePackOptions = {}): MockFileSource {
  const source = new MockFileSource();

  const cfg: PackConfig = {
    Id: 'synthetic_pack',
    Name: 'Synthetic High-Res Pack',
    Description: 'High resolution override pack',
    Author: 'Texture Artist',
    Version: '1.0',
    ...options.config,
  };
  source.writeJson('pack.json', cfg);
  source.write('icon.png', createDummyPng(32, 32, [255, 120, 0, 255]));

  source.write('Blocks/hull_iron_tex.png', createDummyPng(64, 64, [200, 200, 220, 255]));
  source.write('Items/iron_plate_sprite.png', createDummyPng(32, 32, [180, 180, 180, 255]));
  source.write('Emissions/hull_iron_tex.png', createDummyPng(64, 64, [0, 255, 128, 255]));

  if (options.extraFiles) {
    for (const [p, c] of Object.entries(options.extraFiles)) {
      source.write(p, c);
    }
  }

  return source;
}
