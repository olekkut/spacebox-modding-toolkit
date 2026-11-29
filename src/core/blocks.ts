// Pure TypeScript Block domain models, 7-face texture resolution, and schema validation.
// Milestone 4 — Feature 3 / 15. Strictly pure TypeScript (0 DOM, 0 Three.js).

export type CubeFace = 'Up' | 'Down' | 'Left' | 'Right' | 'Forward' | 'Back' | 'All';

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
  [key: string]: unknown;
}

export interface BlockGeneratorSettings {
  Power?: number;
  [key: string]: unknown;
}

export interface StorageSizeSettings {
  x: number;
  y: number;
  [key: string]: unknown;
}

export interface ThrusterSettings {
  CustomThrustNewtons?: number;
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
  Generator?: BlockGeneratorSettings;
  StorageSize?: StorageSizeSettings;
  Thruster?: ThrusterSettings;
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
