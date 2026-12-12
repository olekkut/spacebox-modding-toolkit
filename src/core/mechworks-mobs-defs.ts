// Shared blueprint interfaces and Security-Guard-tier articulated part builders for MechWorks 0.1.6 mobs.
// Builds chunky multi-segment legs, weapon/tool arms, armored wings/fins, hanging winches, and serrated jaws
// with layered chamfered housings, telescoping hydraulic pistons, servo drums, and multi-toe claw foot pads.
// Pure TypeScript: zero DOM / Three.js dependencies.

import type { LootEntry } from './loot';
import type {
  MobBeamJSON,
  MobBehaviour,
  MobCombatJSON,
  MobDeathParticlesJSON,
  MobGlowJSON,
  MobGunJSON,
  MobHomingJSON,
  MobLauncherJSON,
  MobPartJSON,
  MobSoundsJSON,
  MobSpawnJSON,
  MobVectorJSON,
} from './mobs';
import { MobMeshBuilder, type UVRect, type Vec3 } from './mechworks-mobs-mesh';
import { MOB_TILES, type MobTexTheme } from './mechworks-mobs-tex';

export interface BuiltMobPart {
  /** Short snake_case part slug, emitted to Mobs/Models/mw_<mobId>_<slug>.obj. */
  slug: string;
  mesh: MobMeshBuilder;
  spec: Omit<MobPartJSON, 'Model'>;
}

export interface MechMobConfig {
  Behaviour: MobBehaviour;
  Animation: 'mechanical' | 'organic' | 'pulse';
  Scale: number;
  Radius: number;
  Health: number;
  MinDamage: number;
  MaxDamage: number;
  AttackRange?: number;
  AttackCooldown?: number;
  Speed: number;
  ChaseSpeed: number;
  FleeSpeed: number;
  TurnSpeed: number;
  SightRange: number;
  FieldOfView: number;
  HearingRange: number;
  ForgetTime: number;
  FleeChance?: number;
  DarkSightRange?: number;
  SneakNoticeRange?: number;
  WatchChance?: number;
  ReturnDistance?: number;
  EatTime?: number;
  FoodSearchRadius?: number;
  EdibleBlocks?: string[];
  BaitBlocks?: string[];
  BaitRadius?: number;
  HostileMobs?: string[];
  Electronic?: boolean;
  IgnoresGravity?: boolean;
  Anchored?: boolean;
  Solid?: boolean;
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
}

export interface MechMobBlueprint {
  id: string;
  name: string;
  theme: MobTexTheme;
  bodyMesh: MobMeshBuilder;
  variantBodyMesh: MobMeshBuilder;
  variantWeightBase?: number;
  variantWeightMk2?: number;
  eyeGlowMesh?: MobMeshBuilder;
  thrusterGlowMesh?: MobMeshBuilder;
  parts: readonly BuiltMobPart[];
  loot: readonly LootEntry[];
  mob: MechMobConfig;
}

export const v3 = (X: number, Y: number, Z: number): MobVectorJSON => ({ X, Y, Z });

export const modelPath = (mobId: string, suffix = ''): string =>
  `Mobs/Models/mw_${mobId}${suffix ? `_${suffix}` : ''}.obj`;

export const texPath = (mobId: string): string => `Mobs/Textures/mw_${mobId}.png`;

export const lootIdOf = (mobId: string): string => `mw_${mobId}`;

/**
 * Builds a chunky Security-Guard-tier multi-segment jointed leg around hip hinge (0, 0, 0):
 * - Chamfered hip turret housing + rotary servo drum,
 * - Thick structural femur + overlapping bevelled outer thigh armor plate + hydraulic thigh piston,
 * - Octagonal knee servo knuckle + projecting chamfered knee guard shield,
 * - Stepped shin frame + flared shin armor cowl + lower ankle piston,
 * - Broad chamfered foot pad with 2 splayed forward claw toes + 1 heavy rear stabilizer spur.
 */
export function buildJointedMechLeg(opts: {
  side: 1 | -1;
  femurOut: number;
  femurUp: number;
  femurFwd: number;
  tibiaOut: number;
  tibiaDown: number;
  tibiaFwd: number;
  footFwd: number;
  footDown: number;
  thick?: number;
  upperTile?: UVRect;
  lowerTile?: UVRect;
  clawTile?: UVRect;
  trimTile?: UVRect;
}): MobMeshBuilder {
  const s = opts.side;
  const t = opts.thick ?? 0.095;
  const tUpper = opts.upperTile ?? MOB_TILES.ARMOR;
  const tLower = opts.lowerTile ?? MOB_TILES.RIVET_PLATE;
  const tClaw = opts.clawTile ?? MOB_TILES.ACTUATOR;
  const tTrim = opts.trimTile ?? MOB_TILES.HAZARD;

  const p0: Vec3 = [0, 0, 0];
  const pKnee: Vec3 = [s * opts.femurOut, opts.femurUp, opts.femurFwd];
  const pAnkle: Vec3 = [
    s * (opts.femurOut + opts.tibiaOut),
    opts.femurUp - opts.tibiaDown,
    opts.femurFwd + opts.tibiaFwd,
  ];
  const fwdSign = opts.footFwd >= 0 ? 1 : -1;
  const toeLen = Math.max(0.08, Math.abs(opts.footFwd));

  const m = new MobMeshBuilder();

  // 1. Hip housing + rotary servo drum at (0,0,0)
  m.chamferBox('hip_housing', -t * 0.62, -t * 0.58, -t * 0.65, t * 0.62, t * 0.62, t * 0.65, 0.012, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
  m.frustum('hip_servo', [-t * 0.72, 0, 0], [t * 0.72, 0, 0], t * 0.44, t * 0.44, 8, MOB_TILES.JOINT);

  // 2. Structural femur core + overlapping outer bevelled thigh armor plate + hydraulic thigh piston
  m.chamferBeam('femur_frame', p0, pKnee, t * 0.88, t * 0.92, t * 0.78, t * 0.82, MOB_TILES.CHASSIS);
  const thighA: Vec3 = [s * opts.femurOut * 0.16 + s * t * 0.22, opts.femurUp * 0.16 + t * 0.16, opts.femurFwd * 0.16];
  const thighB: Vec3 = [s * opts.femurOut * 0.90 + s * t * 0.22, opts.femurUp * 0.90 + t * 0.14, opts.femurFwd * 0.90];
  m.chamferBeam('thigh_armor', thighA, thighB, t * 0.95, t * 0.78, t * 0.84, t * 0.68, tUpper);
  m.piston(
    'thigh_piston',
    [s * t * 0.15, -t * 0.42, -fwdSign * t * 0.24],
    [pKnee[0] - s * t * 0.12, pKnee[1] - t * 0.36, pKnee[2] - fwdSign * t * 0.18],
    t * 0.22,
    MOB_TILES.DARK,
    MOB_TILES.ACTUATOR,
    MOB_TILES.JOINT,
  );

  // 3. Knee octagonal servo knuckle + projecting chamfered knee cowl
  m.frustum(
    'knee_servo',
    [pKnee[0] - t * 0.56, pKnee[1], pKnee[2]],
    [pKnee[0] + t * 0.56, pKnee[1], pKnee[2]],
    t * 0.46,
    t * 0.46,
    8,
    MOB_TILES.JOINT,
  );
  m.chamferBox(
    'knee_guard',
    pKnee[0] - t * 0.46,
    pKnee[1] - t * 0.28,
    pKnee[2] - t * 0.48,
    pKnee[0] + t * 0.52,
    pKnee[1] + t * 0.54,
    pKnee[2] + t * 0.52,
    0.011,
    tTrim,
  );

  // 4. Stepped tibia frame + overlapping flared shin-guard armor plate + lower ankle piston
  m.chamferBeam('tibia_frame', pKnee, pAnkle, t * 0.82, t * 0.84, t * 0.66, t * 0.68, MOB_TILES.CHASSIS);
  const shinA: Vec3 = [
    pKnee[0] + (pAnkle[0] - pKnee[0]) * 0.14 + s * t * 0.2,
    pKnee[1] + (pAnkle[1] - pKnee[1]) * 0.14,
    pKnee[2] + (pAnkle[2] - pKnee[2]) * 0.14 + fwdSign * t * 0.16,
  ];
  const shinB: Vec3 = [
    pKnee[0] + (pAnkle[0] - pKnee[0]) * 0.84 + s * t * 0.16,
    pKnee[1] + (pAnkle[1] - pKnee[1]) * 0.84,
    pKnee[2] + (pAnkle[2] - pKnee[2]) * 0.84 + fwdSign * t * 0.14,
  ];
  m.chamferBeam('shin_armor', shinA, shinB, t * 0.92, t * 0.86, t * 0.76, t * 0.7, tLower);
  m.piston(
    'shin_piston',
    [pKnee[0] - s * t * 0.16, pKnee[1] - t * 0.22, pKnee[2] - fwdSign * t * 0.28],
    [pAnkle[0] - s * t * 0.1, pAnkle[1] + t * 0.26, pAnkle[2] - fwdSign * t * 0.24],
    t * 0.19,
    MOB_TILES.DARK,
    MOB_TILES.ACTUATOR,
    MOB_TILES.JOINT,
  );

  // 5. Broad chamfered ankle foot pad + 2 splayed forward claw toes + 1 rear stabilizer heel claw
  const footY = pAnkle[1] - opts.footDown * 0.45;
  const soleY = pAnkle[1] - opts.footDown;
  m.chamferBox(
    'ankle_pad',
    pAnkle[0] - t * 0.62,
    soleY + opts.footDown * 0.22,
    pAnkle[2] - t * 0.58,
    pAnkle[0] + t * 0.62,
    pAnkle[1] + t * 0.25,
    pAnkle[2] + t * 0.58,
    0.01,
    MOB_TILES.TRIM,
  );
  // Outer & inner splayed forward claw toes
  m.chamferBeam(
    'claw_toe_outer',
    [pAnkle[0] + s * t * 0.28, footY, pAnkle[2] + fwdSign * t * 0.3],
    [pAnkle[0] + s * t * 0.46, soleY, pAnkle[2] + fwdSign * (toeLen + t * 0.32)],
    t * 0.42,
    t * 0.4,
    t * 0.2,
    t * 0.18,
    tClaw,
  );
  m.chamferBeam(
    'claw_toe_inner',
    [pAnkle[0] - s * t * 0.26, footY, pAnkle[2] + fwdSign * t * 0.3],
    [pAnkle[0] - s * t * 0.36, soleY, pAnkle[2] + fwdSign * (toeLen + t * 0.28)],
    t * 0.42,
    t * 0.4,
    t * 0.2,
    t * 0.18,
    tClaw,
  );
  // Rear stabilizer heel toe
  m.chamferBeam(
    'claw_heel',
    [pAnkle[0], footY, pAnkle[2] - fwdSign * t * 0.3],
    [pAnkle[0], soleY, pAnkle[2] - fwdSign * (toeLen * 0.68 + t * 0.25)],
    t * 0.46,
    t * 0.38,
    t * 0.22,
    t * 0.16,
    MOB_TILES.DARK,
  );

  return m;
}

/**
 * Builds a chunky Security-Guard-tier weapon or industrial tool arm around shoulder hinge (0, 0, 0):
 * - Octagonal shoulder drum + layered chamfered pauldron shield,
 * - Upper arm linkage + underslung recoil hydraulic piston,
 * - Wide chamfered forearm weapon receiver with recessed side cooling vent, capacitor magazine, and status optic,
 * - Shrouded twin/heavy barrels with cooling collars & chamfered muzzle brake.
 */
export function buildToolArmMesh(opts: {
  side: 1 | -1;
  reachZ: number;
  dropY?: number;
  width?: number;
  dualBarrel?: boolean;
  shieldTile?: UVRect;
  barrelTile?: UVRect;
}): MobMeshBuilder {
  const s = opts.side;
  const w = opts.width ?? 0.135;
  const drop = opts.dropY ?? -0.025;
  const reach = opts.reachZ;
  const sTile = opts.shieldTile ?? MOB_TILES.ARMOR;
  const bTile = opts.barrelTile ?? MOB_TILES.ACTUATOR;
  const m = new MobMeshBuilder();

  // 1. Shoulder drum + layered upper pauldron around (0, 0, 0)
  m.frustum('shoulder_drum', [-w * 0.56, 0, 0], [w * 0.56, 0, 0], w * 0.46, w * 0.46, 8, MOB_TILES.JOINT);
  m.chamferBox(
    'shoulder_pauldron',
    s > 0 ? -w * 0.36 : -w * 0.78,
    w * 0.14,
    -w * 0.58,
    s > 0 ? w * 0.78 : w * 0.36,
    w * 0.74,
    reach * 0.28,
    0.014,
    sTile,
    MOB_TILES.TRIM,
  );

  // 2. Upper arm frame + underslung recoil hydraulic piston
  m.chamferBox(
    'forearm_frame',
    -w * 0.52,
    drop - w * 0.52,
    -0.06,
    w * 0.52,
    drop + w * 0.48,
    reach * 0.62,
    0.014,
    MOB_TILES.CHASSIS,
  );
  m.piston(
    'recoil_piston',
    [0, drop - w * 0.62, -0.04],
    [0, drop - w * 0.56, reach * 0.56],
    w * 0.17,
    MOB_TILES.DARK,
    MOB_TILES.ACTUATOR,
    MOB_TILES.JOINT,
  );

  // 3. Outer overlapping armor shroud + recessed side cooling vent + power magazine + status light
  const outFace = s > 0 ? '+x' : '-x';
  const outX = s > 0 ? w * 0.66 : -w * 0.66;
  m.chamferBox(
    'forearm_shroud',
    s > 0 ? w * 0.28 : -w * 0.66,
    drop - w * 0.38,
    0.0,
    s > 0 ? w * 0.66 : -w * 0.28,
    drop + w * 0.44,
    reach * 0.54,
    0.011,
    sTile,
  );
  m.insetPanel(
    'arm_vent',
    outFace,
    0.05,
    drop - w * 0.26,
    reach * 0.44,
    drop + w * 0.3,
    outX,
    MOB_TILES.TRIM,
    MOB_TILES.VENT,
    0.012,
    0.012,
  );
  m.chamferBox(
    'ammo_magazine',
    s > 0 ? -w * 0.62 : w * 0.22,
    drop - w * 0.44,
    0.04,
    s > 0 ? -w * 0.22 : w * 0.62,
    drop + w * 0.28,
    reach * 0.36,
    0.01,
    MOB_TILES.HAZARD,
  );
  m.box(
    'arm_status_led',
    -w * 0.22,
    drop + w * 0.48,
    reach * 0.32,
    w * 0.22,
    drop + w * 0.56,
    reach * 0.48,
    MOB_TILES.OPTIC,
  );

  // 4. Shrouded barrels + cooling collar + chamfered muzzle brake
  m.chamferBox(
    'barrel_jacket',
    -w * 0.4,
    drop - w * 0.36,
    reach * 0.54,
    w * 0.4,
    drop + w * 0.36,
    reach * 0.78,
    0.01,
    MOB_TILES.VENT,
  );
  if (opts.dualBarrel) {
    m.frustum('barrel_upper', [0, drop + w * 0.2, reach * 0.56], [0, drop + w * 0.2, reach], w * 0.19, w * 0.16, 8, bTile, MOB_TILES.DARK);
    m.frustum('barrel_lower', [0, drop - w * 0.2, reach * 0.56], [0, drop - w * 0.2, reach], w * 0.19, w * 0.16, 8, bTile, MOB_TILES.DARK);
  } else {
    m.frustum('barrel_main', [0, drop, reach * 0.56], [0, drop, reach], w * 0.28, w * 0.22, 8, bTile, MOB_TILES.DARK);
    m.chamferBox(
      'muzzle_brake',
      -w * 0.34,
      drop - w * 0.34,
      reach * 0.84,
      w * 0.34,
      drop + w * 0.34,
      reach * 0.96,
      0.009,
      MOB_TILES.HAZARD,
    );
  }
  return m;
}

/**
 * Builds a chunky armored wing / radiator vane / shoulder shield assembly around hinge (0, 0, 0)
 * with root servo pod, chamfered spar, layered armor panel, recessed louver/light strip, and tip pylon.
 */
export function buildArmoredVanePart(opts: {
  side: 1 | -1;
  spanX: number;
  chordZ: number;
  riseY: number;
  sweepZ?: number;
  plateTile?: UVRect;
  insetTile?: UVRect;
}): MobMeshBuilder {
  const s = opts.side;
  const span = opts.spanX;
  const chord = opts.chordZ;
  const rise = opts.riseY;
  const sweep = opts.sweepZ ?? -chord * 0.28;
  const pTile = opts.plateTile ?? MOB_TILES.ARMOR;
  const iTile = opts.insetTile ?? MOB_TILES.VENT;
  const m = new MobMeshBuilder();

  m.chamferBox('vane_root_pod', -0.04, -0.036, -chord * 0.36, 0.04, 0.038, chord * 0.36, 0.009, MOB_TILES.JOINT);
  m.chamferBeam('vane_main_spar', [0, 0, 0], [s * span, rise, sweep], chord, 0.056, chord * 0.62, 0.036, pTile);
  m.chamferBeam(
    'vane_upper_overlay',
    [s * span * 0.12, rise * 0.12 + 0.018, sweep * 0.12 + 0.01],
    [s * span * 0.78, rise * 0.78 + 0.016, sweep * 0.78],
    chord * 0.72,
    0.034,
    chord * 0.46,
    0.024,
    iTile,
  );
  m.piston(
    'vane_actuator',
    [0, -0.03, -chord * 0.18],
    [s * span * 0.56, rise * 0.56 - 0.018, sweep * 0.56 - chord * 0.08],
    0.018,
    MOB_TILES.DARK,
    MOB_TILES.ACTUATOR,
    MOB_TILES.JOINT,
  );
  m.chamferBox(
    'vane_tip_pylon',
    s > 0 ? span * 0.86 : -span * 1.06,
    rise - 0.026,
    sweep - chord * 0.38,
    s > 0 ? span * 1.06 : -span * 0.86,
    rise + 0.028,
    sweep + chord * 0.28,
    0.008,
    MOB_TILES.HAZARD,
  );
  return m;
}

/**
 * Builds a chunky segmented hanging cable / umbilical / grapple winch from (0, 0, 0) downward along -Y
 * with armored belly winch drum, 5 ribbed octagonal conduit segments, coupler collars, and 3-claw head.
 */
export function buildHangingTetherMesh(opts: {
  length: number;
  driftX?: number;
  driftZ?: number;
  radius?: number;
  tipStyle?: 'claw' | 'nozzle' | 'hook';
}): MobMeshBuilder {
  const len = opts.length;
  const dx = opts.driftX ?? 0.035;
  const dz = opts.driftZ ?? -0.10;
  const r = opts.radius ?? 0.048;
  const steps = 5;
  const m = new MobMeshBuilder();

  m.chamferBox('winch_housing', -r * 1.45, -0.035, -r * 1.45, r * 1.45, 0.03, r * 1.45, 0.009, MOB_TILES.CHASSIS);
  m.frustum('winch_collar', [0, 0.01, 0], [0, -0.045, 0], r * 1.25, r * 1.1, 8, MOB_TILES.JOINT);

  let prev: Vec3 = [0, -0.03, 0];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const curve = t * t;
    const next: Vec3 = [dx * curve, -len * t, dz * curve];
    const w0 = r * 2.1 * (1 - 0.09 * (i - 1));
    const w1 = r * 2.1 * (1 - 0.09 * i);
    m.chamferBeam(`cable_link_${i}`, prev, next, w0, w0, w1, w1, MOB_TILES.CABLE_RIB, [0, 0, 1]);
    if (i < steps) {
      m.frustum(
        `cable_coupler_${i}`,
        [next[0], next[1] + 0.016, next[2]],
        [next[0], next[1] - 0.018, next[2]],
        w1 * 0.66,
        w1 * 0.66,
        8,
        MOB_TILES.JOINT,
      );
    }
    prev = next;
  }

  m.chamferBox(
    'head_manifold',
    prev[0] - r * 1.15,
    prev[1] - 0.035,
    prev[2] - r * 1.15,
    prev[0] + r * 1.15,
    prev[1] + 0.02,
    prev[2] + r * 1.15,
    0.008,
    MOB_TILES.HAZARD,
  );
  if (opts.tipStyle === 'hook' || opts.tipStyle === 'claw') {
    for (const [ox, oz] of [[0.048, 0.035], [-0.048, 0.035], [0, -0.052]] as const) {
      m.chamferBeam(
        'grapple_prong',
        [prev[0] + ox * 0.45, prev[1] - 0.025, prev[2] + oz * 0.45],
        [prev[0] + ox, prev[1] - 0.105, prev[2] + oz * 0.65],
        r * 0.95,
        r * 0.95,
        0.022,
        0.022,
        MOB_TILES.ACTUATOR,
        [0, 0, 1],
      );
    }
  } else {
    m.frustum('diffuser_nozzle', [prev[0], prev[1] - 0.02, prev[2]], [prev[0], prev[1] - 0.105, prev[2] - 0.02], r * 1.25, r * 0.82, 8, MOB_TILES.ACCENT, MOB_TILES.THRUSTER);
  }
  return m;
}

/**
 * Builds a chunky multi-plate curved biomechanical or mechanical claw / mandible around hinge (0, 0, 0)
 * with armored knuckle drum, overlapping outer carapace sheath, hydraulic/sinew actuator, and 3 inner cutting teeth.
 */
export function buildCurvedMandibleMesh(opts: {
  length: number;
  arcUp?: number;
  arcIn?: number;
  baseW?: number;
  tile?: UVRect;
  tipTile?: UVRect;
}): MobMeshBuilder {
  const L = opts.length;
  const up = opts.arcUp ?? 0.065;
  const inward = opts.arcIn ?? 0;
  const w = opts.baseW ?? 0.105;
  const mainTile = opts.tile ?? MOB_TILES.CARAPACE;
  const tipTile = opts.tipTile ?? MOB_TILES.ACCENT;
  const m = new MobMeshBuilder();

  const p0: Vec3 = [0, 0, 0];
  const p1: Vec3 = [inward * 0.42, up, L * 0.5];
  const p2: Vec3 = [inward * 0.85, up * 0.25, L * 0.82];
  const p3: Vec3 = [inward * 1.05, -up * 0.42, L];

  m.chamferBox('jaw_socket', -w * 0.58, -w * 0.56, -w * 0.48, w * 0.58, w * 0.58, w * 0.44, 0.01, MOB_TILES.JOINT);
  m.chamferBeam('mandible_root', p0, p1, w, w * 1.08, w * 0.84, w * 0.92, mainTile);
  m.chamferBeam(
    'mandible_sheath',
    [inward * 0.1, up * 0.35 + w * 0.16, L * 0.08],
    [inward * 0.55, up * 0.95 + w * 0.12, L * 0.58],
    w * 0.86,
    w * 0.52,
    w * 0.64,
    w * 0.38,
    MOB_TILES.ARMOR,
  );
  m.chamferBeam('mandible_mid', p1, p2, w * 0.8, w * 0.86, w * 0.48, w * 0.54, mainTile);
  m.chamferBeam('mandible_fang', p2, p3, w * 0.46, w * 0.5, 0.024, 0.028, tipTile);

  // Inner row of serrated cutting teeth + muscle/piston tendon
  for (const frac of [0.34, 0.54, 0.72]) {
    const bx = inward * frac;
    const by = up * (1 - Math.abs(frac - 0.5) * 1.4);
    const bz = L * frac;
    m.chamferBeam(
      'serration_tooth',
      [bx, by - w * 0.18, bz],
      [bx + (inward >= 0 ? 0.018 : -0.018), by - w * 0.56, bz + 0.032],
      w * 0.34,
      w * 0.34,
      0.016,
      0.016,
      MOB_TILES.ACTUATOR,
    );
  }
  m.piston('jaw_tendon', [0, -w * 0.38, 0.01], [inward * 0.4, up * 0.3 - w * 0.28, L * 0.46], w * 0.17, MOB_TILES.DARK, MOB_TILES.BIO_VEIN, MOB_TILES.JOINT);
  return m;
}
