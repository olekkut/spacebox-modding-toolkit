// Pure TypeScript models and schemas for Player configuration and Game Modes.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

export type PutInLocation = 'auto' | 'hand' | 'hotbar' | 'inventory' | 'equipment';
export type PutInSlot = PutInLocation;

export interface GiveItemOnStart {
  ID: string;
  Count: number; // 1-255
  PutIn: PutInLocation;
  SlotId?: number; // 0..19, -1 = auto
  [key: string]: unknown;
}

export type StartingItem = GiveItemOnStart;

export interface PlayerSpawnSettings {
  PreferredSpawnBiome?: string;
  MinDistanceFromCenter?: number;
  MaxDistanceFromCenter?: number; // 0 = no limit
  MinAsteroidRadius?: number;
  ExcludedAsteroids?: string[];
  HealthOnSpawn?: number; // 1-100 (%)
  PowerOnSpawn?: number;  // 0-100 (%)
  OxygenOnSpawn?: number; // 0-100 (%)
  [key: string]: unknown;
}

export type SpawnSettings = PlayerSpawnSettings;

export interface PlayerSpawnParameters {
  GiveItemsOnStart: GiveItemOnStart[];
  SpawnSettings: PlayerSpawnSettings;
  [key: string]: unknown;
}

export interface GameModeRules {
  // All 20 boolean rule flags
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

  // Hotbar rules
  HotbarSlots?: number; // 1-20, default 10
  HotbarRows?: number;  // 1-3, default 1

  [key: string]: unknown;
}

export type GameModeBase = 'survival' | 'creative' | 'spectator';

export interface GameMode {
  Id: number; // 0: Survival, 1: Creative, 2: Spectator, 3-31: custom
  Key: string;
  Name: string;
  Base?: GameModeBase;
  Tag: string; // up to 3 chars
  TagColor: string; // #RRGGBB
  Rules: GameModeRules;
  [key: string]: unknown;
}

export type GameModeJSON = GameMode;

/**
 * Creates default Survival game mode rules.
 */
export function createDefaultSurvivalRules(): GameModeRules {
  return {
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
    AreaTools: false,
    ShipLibrary: false,
    FreeFlashlight: false,
    FullRadar: false,
    CountStatistics: true,
    StartItems: true,
    HotbarSlots: 10,
    HotbarRows: 1,
  };
}

/**
 * Creates default Creative game mode rules.
 */
export function createDefaultCreativeRules(): GameModeRules {
  return {
    BreakBlocks: true,
    PlaceBlocks: true,
    UseWeapons: true,
    TakeDamage: false,
    NeedOxygen: false,
    Collide: true,
    UseGravity: true,
    MobsAttack: false,
    ConsumeItems: false,
    DropItemsOnDeath: false,
    UseItems: true,
    CreativeInventory: true,
    InstantBreak: true,
    BreakUnbreakable: true,
    AreaTools: true,
    ShipLibrary: true,
    FreeFlashlight: true,
    FullRadar: true,
    CountStatistics: false,
    StartItems: false,
    HotbarSlots: 10,
    HotbarRows: 1,
  };
}
