// Pure TypeScript models and schemas for Projectiles in Spacebox.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

import type { RGBColor } from './items';

export interface ProjectileJSON {
  Speed: number; // default 5
  MaxTravelDistance: number; // default 100
  Length?: number; // default 1
  Thickness?: number; // default 0.2
  Color?: RGBColor; // default { r: 0, g: 0, b: 255 }
  Damage: number; // 0-255
  DamageBlocks?: number; // 0-255, >=50 triggers explosion sound
  Penetration?: number; // 0-255, default 255
  RicochetAngle?: number; // 0-90 degrees
  PossibleRicochets?: number; // 0-5
  MaximumBlocksCanDestroy?: number; // default 1
  DropBlock?: boolean; // default false
  ImpactSphere?: boolean; // default false
  ImpactExplosionRadius?: number; // default 0
  [key: string]: unknown;
}
