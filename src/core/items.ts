// Pure TypeScript models and schemas for Items in Spacebox.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

export type ItemType =
  | 'item'
  | 'weapon'
  | 'drill'
  | 'consumable'
  | 'mob_spawner'
  | 'equipment'
  | 'repair_tool'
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

export interface RGBColor {
  r: number;
  g: number;
  b: number;
}

export interface FlashlightConfig {
  Intensity?: number;  // default 1
  Range?: number;      // default 50
  InnerAngle?: number; // default 15
  OuterAngle?: number; // default 25
  [key: string]: unknown;
}

export interface RadarConfig {
  Range?: number;    // default 1000
  ShowMass?: boolean;
  [key: string]: unknown;
}

export interface BaseItemJSON {
  ID: string;
  Name: string;
  Description?: string;
  Type?: ItemType; // default 'item'
  Category?: string;
  Sprite?: string;
  MaxStack?: number; // 1-255, default 1
  ModelDepth?: number; // default 1
  GlowColor?: RGBColor;
  [key: string]: unknown;
}

export interface PlainItemJSON extends BaseItemJSON {
  Type?: 'item';
}

export interface WeaponItemJSON extends BaseItemJSON {
  Type: 'weapon';
  ReloadTime: number; // min 0.05
  Spread?: number;    // 0-255, default 0
  PowerUsage?: number;// default 0
  AnimationPushback?: number; // 0-255, default 0
  Recoil?: number;    // 0-255, default 0
  AnimationSpeed?: number; // default 1
  Projectile: string; // projectile ID
  ShotSound?: string; // sound key
  Ammo?: string;      // item ID or empty
}

export interface DrillItemJSON extends BaseItemJSON {
  Type: 'drill';
  Tier: number;       // default 0
  PowerUsage?: number;// default 0
  Range?: number;     // default 6
  Damage?: number;    // default 1
  DrillColor?: RGBColor;
  Sound?: string;
}

export interface ConsumableItemJSON extends BaseItemJSON {
  Type: 'consumable';
  HealAmount?: number;   // 0-255, default 0
  PowerAmount?: number;  // 0-255, default 0
  OxygenAmount?: number; // 0-255, default 0
  UseCooldown?: number;  // default 0
  Sound?: string;
}

export interface MobSpawnerItemJSON extends BaseItemJSON {
  Type: 'mob_spawner';
  Mob: string;
  UseCooldown?: number; // default 0.5
}

export interface EquipmentItemJSON extends BaseItemJSON {
  Type: 'equipment';
  Slot: EquipmentSlot;
  Health?: number;
  Power?: number;
  ExplosionProtection?: number; // 0-100, max total 75
  Flashlight?: FlashlightConfig;
  Radar?: RadarConfig;
  ArmorModel?: string;
  ArmorTexture?: string;
  EquipSound?: string;
}

export interface RepairToolItemJSON extends BaseItemJSON {
  Type: 'repair_tool';
  RepairTime?: number;
  PowerPerSecond?: number;
  Range?: number;
}

export interface PictureItemJSON extends BaseItemJSON {
  Type: 'picture';
  Picture?: string; // relative path
  Width?: number;   // 1-4
  Height?: number;  // 1-4
}

export type ItemJSON =
  | PlainItemJSON
  | WeaponItemJSON
  | DrillItemJSON
  | ConsumableItemJSON
  | MobSpawnerItemJSON
  | EquipmentItemJSON
  | RepairToolItemJSON
  | PictureItemJSON;

export type ItemCatalog = ItemJSON[];
export type OrderJSON = string[];
