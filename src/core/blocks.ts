// Pure TypeScript Block domain models, 7-face texture resolution, and schema validation.
// Strictly pure TypeScript (0 DOM, 0 Three.js).

export type CubeFace = 'Up' | 'Down' | 'Left' | 'Right' | 'Forward' | 'Back' | 'All';

export const SPACEBOX_016_BLOCK_TYPES = [
  'airlock',
  'assembler',
  'bait',
  'block',
  'charger',
  'fuelport',
  'gyroscope',
  'modular',
  'neonsign',
  'repairbench',
  'repellent',
  'sorter',
  'spotlight',
  'tank',
  'vent',
  'waypointbeacon',
] as const;

export type Spacebox016BlockType = (typeof SPACEBOX_016_BLOCK_TYPES)[number];

export const BLOCK_COMPONENT_IDS = [
  'processing',
  'storage',
  'generator',
  'consumer',
  'light',
  'assembler',
  'dispenser',
] as const;

export type BlockComponentId = (typeof BLOCK_COMPONENT_IDS)[number];

export interface BlockRGBColor {
  r: number;
  g: number;
  b: number;
}

export interface FaceTextures {
  All?: string;
  Up?: string;
  Down?: string;
  Left?: string;
  Right?: string;
  Forward?: string;
  Back?: string;
  [key: string]: string | undefined;
}

export interface BlockTextures {
  Active?: FaceTextures;
  Inactive?: FaceTextures;
  Empty?: FaceTextures;
  Full?: FaceTextures;
  EmptyInactive?: FaceTextures;
  [key: string]: unknown;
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
  Radius?: number;
  Penetration?: number;
  Damage?: number;
  DamageFalloff?: number;
  PushStrength?: number;
  PushRadiusMultiplier?: number;
  ChainDelay?: number;
  DropBlocks?: boolean;
  DestroyStorageItems?: boolean;
  OreDropChance?: number;
  RockDropChance?: number;
  [key: string]: unknown;
}

export interface BlockGeneratorSettings {
  Power?: number;
  [key: string]: unknown;
}

export interface ConsumerSettings {
  Power?: number;
  [key: string]: unknown;
}

export interface StorageSizeSettings {
  x: number;
  y: number;
  [key: string]: unknown;
}

export interface ThrusterSettings {
  Force?: number;
  Power?: number;
  NozzleLength?: number;
  CustomThrustNewtons?: number;
  MaxSpeed?: number;
  FuelEfficiency?: number;
  Sound?: string;
  StartSound?: string;
  StopSound?: string;
  [key: string]: unknown;
}

export interface DoorSettings {
  MoveDirection?: string;
  Speed?: number;
  OpenTime?: number;
  AutoClose?: boolean;
  AutoCloseMode?: 'powered' | 'never' | 'always' | string;
  OpenSound?: string;
  CloseSound?: string;
  PowerUsage?: number;
  SlideDirections?: string[];
  OpenInPlace?: boolean;
  Key?: string;
  NeedsPower?: boolean;
  Split?: boolean;
  [key: string]: unknown;
}

export interface PictureFrameSettings {
  Width?: number;
  Height?: number;
  Pictures?: string[];
  [key: string]: unknown;
}

export interface SignSettings {
  Width?: number;
  Height?: number;
  MaxLines?: number;
  MaxLineLength?: number;
  TextColor?: string;
  [key: string]: unknown;
}

export interface SeatSettings {
  Height?: number;
  Offset?: number | { x?: number; y?: number; z?: number; X?: number; Y?: number; Z?: number };
  [key: string]: unknown;
}

export interface AirlockSettings {
  Range?: number;
  PullSeconds?: number;
  PowerShare?: number | boolean;
  [key: string]: unknown;
}

export interface AssemblerSettings {
  CraftTime?: number;
  Power?: number;
  InputSlots?: number;
  OutputSlots?: number;
  [key: string]: unknown;
}

export interface ChargerSettings {
  Resource?: 'power' | 'health' | 'oxygen' | string;
  Capacity?: number;
  Rate?: number;
  StartSound?: string;
  ChargeSound?: string;
  EmptySound?: string;
  [key: string]: unknown;
}

export interface DispenserSettings {
  Cooldown?: number;
  DropSpeed?: number;
  Sound?: string;
  EmptySound?: string;
  [key: string]: unknown;
}

export interface FuelPortSettings {
  FuelItem?: string;
  UnitsPerItem?: number;
  [key: string]: unknown;
}

export interface GyroscopeSettings {
  Torque?: number;
  Power?: number;
  [key: string]: unknown;
}

export interface NeonSignSettings {
  DefaultColor?: string;
  [key: string]: unknown;
}

export interface RepairBenchSettings {
  Power?: number;
  [key: string]: unknown;
}

export interface RepellentSettings {
  Radius?: number;
  Mobs?: string[];
  [key: string]: unknown;
}

export interface SorterSettings {
  TransferInterval?: number;
  Power?: number;
  FilterSlots?: number;
  InputSides?: string[];
  [key: string]: unknown;
}

export interface SpotlightSettings {
  Power?: number;
  Range?: number;
  BeamLength?: number;
  Angle?: number;
  Intensity?: number;
  Color?: BlockRGBColor | string;
  [key: string]: unknown;
}

export interface TankSettings {
  Capacity?: number;
  FuelItem?: string;
  UnitsPerItem?: number;
  GaugeTop?: number;
  GaugeBottom?: number;
  [key: string]: unknown;
}

export interface FallDamageSettings {
  SafeHeight?: number;
  DamagePerBlock?: number;
  [key: string]: unknown;
}

export interface GravityPresetSettings {
  Name: string;
  Strength: number;
  FallDamage?: FallDamageSettings;
  [key: string]: unknown;
}

export interface GravityBlackHoleSettings {
  Power?: number;
  Delay?: number;
  CollapseSound?: string;
  ImplodeSound?: string;
  Explosion?: ExplosiveSettings;
  [key: string]: unknown;
}

export interface GravitySettings {
  Radius?: number;
  MinRadius?: number;
  MaxRadius?: number;
  Strength?: number;
  MinStrength?: number;
  MaxStrength?: number;
  Power?: number;
  StrengthPowerFactor?: number;
  MaxRoomCells?: number;
  PlayerGravityScale?: number;
  EnabledOnPlace?: boolean;
  InsideOnly?: boolean;
  EnableSound?: string;
  DisableSound?: string;
  FallDamage?: FallDamageSettings;
  Presets?: GravityPresetSettings[];
  BlackHole?: GravityBlackHoleSettings;
  [key: string]: unknown;
}

export interface OxygenGeneratorSettings {
  WaterItem?: string;
  TankCapacity?: number;
  WaterConsumeInterval?: number;
  WaterFillInterval?: number;
  Power?: number;
  Volume?: number;
  GaugeTop?: number;
  GaugeBottom?: number;
  [key: string]: unknown;
}

export interface PipeSettings {
  FilterSlots?: number;
  TransferInterval?: number;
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
  IsTransparent?: boolean;
  Rotatable?: boolean;
  Upright?: boolean;
  FacesPlayer?: boolean;
  Steps?: boolean;
  Climbable?: boolean;
  GlowsWhenDropped?: boolean;
  SenseColor?: BlockRGBColor;
  LightColor?: BlockRGBColor | string;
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
  Generator?: BlockGeneratorSettings;
  Consumer?: ConsumerSettings;
  StorageSize?: StorageSizeSettings;
  Thruster?: ThrusterSettings;
  Door?: DoorSettings;
  Frame?: PictureFrameSettings;
  Sign?: SignSettings;
  Seat?: SeatSettings;
  Airlock?: AirlockSettings;
  Assembler?: AssemblerSettings;
  Charger?: ChargerSettings;
  Dispenser?: DispenserSettings;
  FuelPort?: FuelPortSettings;
  Gyroscope?: GyroscopeSettings;
  Neon?: NeonSignSettings;
  NeonSign?: NeonSignSettings;
  RepairBench?: RepairBenchSettings;
  Repellent?: RepellentSettings;
  Sorter?: SorterSettings;
  Spotlight?: SpotlightSettings;
  Tank?: TankSettings;
  Gravity?: GravitySettings;
  OxygenGenerator?: OxygenGeneratorSettings;
  Pipe?: PipeSettings;
  Vent?: Record<string, unknown>;
  WaypointBeacon?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ValidationResult<T> {
  valid: boolean;
  errors: string[];
  data?: T;
}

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
