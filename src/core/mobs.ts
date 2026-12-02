// Pure TypeScript models and schemas for Mobs in Spacebox (0.1.5.1 + 0.1.6).
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

import type { RGBColor } from './items';

export const SPACEBOX_MOB_BEHAVIOURS = ['parasite', 'guard', 'egg', 'homing'] as const;

export type MobBehaviour = (typeof SPACEBOX_MOB_BEHAVIOURS)[number] | (string & {});

export interface MobVectorJSON {
  X?: number;
  Y?: number;
  Z?: number;
  x?: number;
  y?: number;
  z?: number;
  [key: string]: unknown;
}

export interface MobPartJSON {
  Model: string;
  Pivot?: MobVectorJSON;
  Rotation?: MobVectorJSON;
  Trigger?: string;
  OpenRotation?: MobVectorJSON;
  ClosedRotation?: MobVectorJSON;
  FoldedOffset?: MobVectorJSON;
  FoldedRotation?: MobVectorJSON;
  Sway?: number;
  [key: string]: unknown;
}

export interface MobVariantJSON {
  Model?: string;
  Texture?: string;
  Weight?: number;
  Parts?: MobPartJSON[];
  [key: string]: unknown;
}

export interface MobGunJSON {
  Projectile?: string;
  BurstCount?: number;
  ShotInterval?: number;
  BurstCooldown?: number;
  Cooldown?: number;
  HeatPerShot?: number;
  CoolRate?: number;
  OverheatTime?: number;
  Spread?: number;
  Lead?: number;
  Range?: number;
  AimCone?: number;
  MuzzleOffset?: number | MobVectorJSON;
  [key: string]: unknown;
}

export interface MobCombatJSON {
  MinRange?: number;
  PreferredRange?: number;
  MaxRange?: number;
  StrafeSpeed?: number;
  RepositionInterval?: number;
  ThreatRadius?: number;
  DodgeChance?: number;
  DodgeCooldown?: number;
  DodgeSpeed?: number;
  DodgeTime?: number;
  SearchTime?: number;
  StunDrift?: number;
  StunDamping?: number;
  WakeTime?: number;
  OpensDoors?: boolean;
  AlertAlliesRange?: number;
  HearShotsRange?: number;
  HearBlocksRange?: number;
  RushHealth?: number;
  RushRange?: number;
  RetreatDamage?: number;
  RetreatTime?: number;
  InterceptRange?: number;
  NeedleInterceptRange?: number;
  NeedleReactionTime?: number;
  NeedleInterceptChance?: number;
  NeedleSpread?: number;
  [key: string]: unknown;
}

export interface MobBeamJSON {
  Range?: number;
  Angle?: number;
  Intensity?: number;
  Offset?: number;
  DarkLevel?: number;
  Color?: RGBColor;
  [key: string]: unknown;
}

export interface MobGlowJSON {
  EyeModel?: string;
  ThrusterModel?: string;
  Color?: RGBColor;
  DormantColor?: RGBColor;
  SearchColor?: RGBColor;
  AlertColor?: RGBColor;
  ThrusterColor?: RGBColor;
  Intensity?: number;
  Range?: number;
  [key: string]: unknown;
}

export interface MobLauncherJSON {
  Mob?: string;
  Count?: number;
  FirstDelay?: number;
  Interval?: number;
  BurstDelay?: number;
  Offset?: number;
  BurstRange?: number;
  BurstRadius?: number;
  BurstDamage?: number;
  BurstKnockback?: number;
  UnfiredDrop?: string;
  [key: string]: unknown;
}

export interface MobHomingJSON {
  LaunchSpeed?: number;
  Acceleration?: number;
  TurnRate?: number;
  TurnAcceleration?: number;
  HitDistance?: number;
  LifeTime?: number;
  ArmTime?: number;
  Knockback?: number;
  Spread?: number;
  [key: string]: unknown;
}

export interface MobSoundsJSON {
  Idle?: string;
  Alert?: string;
  Bite?: string;
  Hurt?: string;
  Death?: string;
  Eat?: string;
  Shoot?: string;
  Stunned?: string;
  Wake?: string;
  Recover?: string;
  IdleIntervalMin?: number; // default 6
  IdleIntervalMax?: number; // default 16
  Volume?: number;          // default 1.0
  [key: string]: unknown;
}

export interface MobDeathParticlesJSON {
  Color?: RGBColor;
  Count?: number;  // 0-200, default 0
  Speed?: number;  // 0-20, default 2.5
  Size?: number;   // 0.01-2, default 0.12
  Life?: number;   // 0.1-5, default 0.9
  Radius?: number; // 0-4, default 0.3
  [key: string]: unknown;
}

export interface MobSpawnJSON {
  Enabled: boolean;
  MaxPerChunk?: number; // default 1
  MaxTotal?: number;    // default 16
  MaxLightLevel?: number; // 0-15, default 0
  RequiresNaturalBlocks?: boolean; // default true
  RequiresCave?: boolean;
  CaveRadius?: number;
  Interval?: number;    // default 5
  Chance?: number;      // 0-100, default 30
  MinPlayerDistance?: number; // default 16
  MaxPlayerDistance?: number; // default 48
  DespawnDistance?: number;   // default 128
  Structures?: string[];
  StructureRange?: number;
  MinPerStructure?: number;
  MaxPerStructure?: number;
  Patrols?: number | boolean;
  PatrolSpeed?: number;
  [key: string]: unknown;
}

export interface MobJSON {
  Id: string;
  Name?: string;
  Behaviour: MobBehaviour;
  Model: string;
  Texture: string;
  Animation?: string;
  Scale?: number;  // default 1.0
  Radius?: number; // 0.1-0.49, default 0.4
  Health: number;  // default 20
  MinDamage?: number; // default 5
  MaxDamage?: number; // default 10
  AttackRange?: number; // default 1.6
  AttackCooldown?: number; // default 1.2
  Speed?: number;      // default 2.5
  ChaseSpeed?: number; // default 4.0
  FleeSpeed?: number;  // default 5.0
  TurnSpeed?: number;  // default 6.0
  SightRange?: number; // default 14
  FieldOfView?: number;// 0-360, default 140
  HearingRange?: number; // default 4
  ForgetTime?: number; // default 4
  FleeChance?: number; // 0-100, default 0
  DarkSightRange?: number; // default 0
  SneakNoticeRange?: number;
  WatchChance?: number;// 0-100, default 0
  ReturnDistance?: number; // default 0
  EatTime?: number;    // default 3
  FoodSearchRadius?: number; // 1-32, default 8
  MealIntervalMin?: number;  // default 60
  MealIntervalMax?: number;  // default 600
  MealNearDistance?: number; // default 24
  MealFarDistance?: number;  // default 96
  EdibleBlocks?: string[];
  BaitBlocks?: string[];
  BaitRadius?: number;
  HostileMobs?: string[];
  Electronic?: boolean;
  IgnoresGravity?: boolean;
  Anchored?: boolean;
  Solid?: boolean;
  Loot?: string; // loot table name in Generation/Loot without .json
  Parts?: MobPartJSON[];
  Variants?: MobVariantJSON[];
  Combat?: MobCombatJSON;
  Gun?: MobGunJSON;
  Beam?: MobBeamJSON;
  Glow?: MobGlowJSON;
  Launcher?: MobLauncherJSON;
  Homing?: MobHomingJSON;
  Sounds?: MobSoundsJSON;
  DeathParticles?: MobDeathParticlesJSON;
  StunParticles?: MobDeathParticlesJSON;
  AlertParticles?: MobDeathParticlesJSON;
  LaunchParticles?: MobDeathParticlesJSON;
  Spawn?: MobSpawnJSON;
  [key: string]: unknown;
}

/**
 * Finds a mob asset (model or texture) by the reference written in the mob JSON, e.g.
 * `Resources/Models/Mobs/mineral_parasite.obj`. Matches the full path, then a path suffix, then the file name.
 */
export function resolveMobAsset(assets: Map<string, Uint8Array>, ref: string | undefined): Uint8Array | undefined {
  if (!ref) return undefined;
  const norm = (v: string) => v.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const stripExt = (v: string) => v.replace(/\.(obj|png|jpe?g)$/i, '');
  const extFamily = (v: string): 'mesh' | 'image' | '' => {
    if (/\.obj$/i.test(v)) return 'mesh';
    if (/\.(png|jpe?g)$/i.test(v)) return 'image';
    return '';
  };
  const want = norm(ref);
  if (!want || want.endsWith('/')) return undefined;
  const wantBase = want.split('/').pop()!;
  const wantStem = stripExt(wantBase);
  if (!wantStem) return undefined;
  const wantFam = extFamily(wantBase);
  let byBase: Uint8Array | undefined;
  let byStem: Uint8Array | undefined;
  for (const [k, v] of assets) {
    const key = norm(k);
    if (!key || key.endsWith('/')) continue;
    if (key === want || key.endsWith(`/${want}`) || want.endsWith(`/${key}`)) return v;
    const keyBase = key.split('/').pop()!;
    if (!byBase && keyBase === wantBase) byBase = v;
    if (!byStem && stripExt(keyBase) === wantStem) {
      const keyFam = extFamily(keyBase);
      if (!wantFam || !keyFam || wantFam === keyFam) byStem = v;
    }
  }
  return byBase ?? byStem;
}
