// Six original Spacebox 0.1.6 "guard" (mechanical hover/patrol) mobs for olekkut's MechWorks,
// built at Security-Guard-tier geometric and surface detail:
// layered chamfered armor plates over dark exposed sub-frames, physical radiator fin banks,
// recessed vents & indicator lights, proud hazard emblem badges, hydraulic pistons, and chunky multi-segment limbs.
// 1. welding_drone, 2. sentry_walker, 3. cargo_hauler_mech, 4. cryo_warden, 5. mining_borer, 6. arc_interceptor.
// Pure TypeScript: zero DOM / Three.js dependencies.

import type { RGB } from './gameset';
import {
  buildArmoredVanePart,
  buildHangingTetherMesh,
  buildJointedMechLeg,
  buildToolArmMesh,
  v3,
  type BuiltMobPart,
  type MechMobBlueprint,
} from './mechworks-mobs-defs';
import { MobMeshBuilder } from './mechworks-mobs-mesh';
import { MOB_TILES } from './mechworks-mobs-tex';

const BLK: RGB = [26, 28, 34];
const YEL: RGB = [238, 186, 36];
const ORG: RGB = [236, 118, 32];
const WHT: RGB = [226, 234, 242];
const CYN: RGB = [66, 206, 245];

/** Builds a detailed multi-element sensor / radar antenna mast around hinge (0, 0, 0). */
function buildSensorMastPart(height: number, tiltZ = -0.05): MobMeshBuilder {
  const m = new MobMeshBuilder();
  m.chamferBox('mast_turret_base', -0.048, -0.025, -0.048, 0.048, 0.036, 0.048, 0.009, MOB_TILES.JOINT);
  m.chamferBeam('mast_lower_spar', [0, 0.02, 0], [0, height * 0.58, tiltZ * 0.5], 0.056, 0.056, 0.038, 0.038, MOB_TILES.CHASSIS, [0, 0, 1]);
  m.piston('mast_brace', [0, 0.015, -0.036], [0, height * 0.52, tiltZ * 0.45 - 0.022], 0.014, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
  m.chamferBox('mast_mid_collar', -0.038, height * 0.52, tiltZ * 0.5 - 0.038, 0.038, height * 0.64, tiltZ * 0.5 + 0.038, 0.007, MOB_TILES.HAZARD);
  m.chamferBeam('mast_upper_whip', [0, height * 0.6, tiltZ * 0.5], [0, height, tiltZ], 0.03, 0.03, 0.018, 0.018, MOB_TILES.ACTUATOR, [0, 0, 1]);
  m.chamferBox('mast_transponder_head', -0.055, height - 0.036, tiltZ - 0.026, 0.055, height + 0.024, tiltZ + 0.032, 0.008, MOB_TILES.ACCENT);
  m.box('mast_strobe_lens', -0.032, height - 0.022, tiltZ + 0.028, 0.032, height + 0.012, tiltZ + 0.036, MOB_TILES.OPTIC);
  return m;
}

// ---------------------------------------------------------------------------
// 1. Welding Drone (welding_drone)
// ---------------------------------------------------------------------------
function makeWeldingDrone(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Recessed dark mechanical sub-frame & exposed neck/waist truss
    m.box('subframe_spine', -0.18, -0.15, -0.30, 0.18, 0.14, 0.24, MOB_TILES.DARK);
    m.chamferBox('mid_girder_belt', -0.23, -0.08, -0.24, 0.23, 0.06, 0.18, 0.016, MOB_TILES.CHASSIS);
    m.radiatorBank('rear_radiator', -0.15, 0.04, -0.35, 0.15, 0.16, -0.22, 5, 'z', MOB_TILES.VENT, MOB_TILES.DARK);

    // Layered overlapping chamfered upper carapace plates (split front/aft + side cheek cowls)
    m.chamferBox('dorsal_plate_fore', -0.20, 0.12, -0.02, 0.20, 0.22, 0.21, 0.018, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('dorsal_plate_aft', -0.18, 0.13, -0.27, 0.18, 0.23, -0.03, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.TRIM);
    m.chamferBox('flank_armor_l', 0.18, -0.12, -0.22, 0.26, 0.11, 0.16, 0.015, MOB_TILES.ARMOR);
    m.chamferBox('flank_armor_r', -0.26, -0.12, -0.22, -0.18, 0.11, 0.16, 0.015, MOB_TILES.ARMOR);
    m.insetPanel('flank_vent_l', '+x', -0.17, -0.06, 0.11, 0.06, 0.26, MOB_TILES.TRIM, MOB_TILES.VENT, 0.014, 0.014);
    m.insetPanel('flank_vent_r', '-x', -0.17, -0.06, 0.11, 0.06, -0.26, MOB_TILES.TRIM, MOB_TILES.VENT, 0.014, 0.014);

    // Articulated neck pistons + bevelled sensor head + overhanging brow hood + hazard emblem badge
    m.piston('neck_piston_l', [0.11, 0.04, 0.16], [0.10, 0.06, 0.28], 0.022, MOB_TILES.CHASSIS, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.piston('neck_piston_r', [-0.11, 0.04, 0.16], [-0.10, 0.06, 0.28], 0.022, MOB_TILES.CHASSIS, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.chamferBox('sensor_head', -0.18, -0.11, 0.22, 0.18, 0.14, 0.43, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.CHASSIS);
    m.chamferBox('visor_brow_hood', -0.19, 0.08, 0.26, 0.19, 0.16, 0.455, 0.014, MOB_TILES.ARMOR);
    m.box('visor_bezel', -0.145, -0.01, 0.43, 0.145, 0.09, 0.445, MOB_TILES.DARK);
    m.box('visor_lens', -0.13, 0.005, 0.442, 0.13, 0.075, 0.446, MOB_TILES.OPTIC);
    m.insetPanel('chest_hazard_emblem', '+z', -0.15, -0.155, 0.15, -0.045, 0.425, MOB_TILES.CHASSIS, MOB_TILES.CAUTION, 0.014, 0.016);

    // Recessed side status LEDs + rear/belly thruster shrouds
    m.insetPanel('side_led_l', '+x', 0.25, 0.0, 0.38, 0.07, 0.18, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.01, 0.012);
    m.insetPanel('side_led_r', '-x', 0.25, 0.0, 0.38, 0.07, -0.18, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.01, 0.012);
    m.chamferBox('rear_shroud_l', 0.04, -0.10, -0.43, 0.19, 0.08, -0.29, 0.014, MOB_TILES.CHASSIS);
    m.chamferBox('rear_shroud_r', -0.19, -0.10, -0.43, -0.04, 0.08, -0.29, 0.014, MOB_TILES.CHASSIS);
    m.box('rear_throat_l', 0.06, -0.07, -0.431, 0.16, 0.05, -0.41, MOB_TILES.THRUSTER);
    m.box('rear_throat_r', -0.16, -0.07, -0.431, -0.06, 0.05, -0.41, MOB_TILES.THRUSTER);
    m.chamferBox('belly_plenum', -0.18, -0.21, -0.18, 0.18, -0.14, 0.08, 0.014, MOB_TILES.CHASSIS);

    if (mk2) {
      // Mk2 Heavy Cage Refit: bevelled roll-cage pillars, overhead hazard crash bars & twin flux drum
      m.chamferBeam('cage_pillar_fl', [0.19, 0.16, 0.16], [0.18, 0.31, 0.13], 0.046, 0.046, 0.04, 0.04, MOB_TILES.HAZARD);
      m.chamferBeam('cage_pillar_fr', [-0.19, 0.16, 0.16], [-0.18, 0.31, 0.13], 0.046, 0.046, 0.04, 0.04, MOB_TILES.HAZARD);
      m.chamferBeam('cage_pillar_rl', [0.17, 0.16, -0.24], [0.17, 0.31, -0.22], 0.046, 0.046, 0.04, 0.04, MOB_TILES.HAZARD);
      m.chamferBeam('cage_pillar_rr', [-0.17, 0.16, -0.24], [-0.17, 0.31, -0.22], 0.046, 0.046, 0.04, 0.04, MOB_TILES.HAZARD);
      m.chamferBox('cage_rail_l', 0.155, 0.29, -0.24, 0.195, 0.33, 0.16, 0.008, MOB_TILES.ACTUATOR);
      m.chamferBox('cage_rail_r', -0.195, 0.29, -0.24, -0.155, 0.33, 0.16, 0.008, MOB_TILES.ACTUATOR);
      m.chamferBox('cage_header_f', -0.19, 0.29, 0.11, 0.19, 0.33, 0.16, 0.008, MOB_TILES.CAUTION);
      m.frustum('aux_flux_drum', [-0.15, 0.24, -0.27], [0.15, 0.24, -0.27], 0.072, 0.072, 8, MOB_TILES.ACCENT, MOB_TILES.JOINT);
    } else {
      m.chamferBox('dorsal_grab_arch', -0.09, 0.22, -0.18, 0.09, 0.27, 0.10, 0.012, MOB_TILES.ACCENT);
      m.insetPanel('dorsal_status_strip', '+y', -0.06, -0.14, 0.06, 0.06, 0.27, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.01, 0.01);
    }
    return m;
  };

  const makeTorchArm = (side: 1 | -1): MobMeshBuilder => {
    const m = buildToolArmMesh({ side, reachZ: 0.50, width: 0.135, dualBarrel: true, shieldTile: MOB_TILES.HAZARD });
    // Add twin copper welding electrode tips & spark guard hood at muzzle
    m.chamferBox('spark_cowl', -0.056, -0.01, 0.38, 0.056, 0.048, 0.49, 0.009, MOB_TILES.ACCENT);
    return m;
  };

  const makeGasPod = (side: 1 | -1): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    m.chamferBox('pod_mount_arm', -0.042, -0.042, -0.07, 0.042, 0.042, 0.07, 0.009, MOB_TILES.JOINT);
    m.frustum('argon_tank_upper', [side * 0.065, 0.032, -0.18], [side * 0.065, 0.032, 0.17], 0.054, 0.054, 8, MOB_TILES.ACCENT, MOB_TILES.TRIM);
    m.frustum('argon_tank_lower', [side * 0.055, -0.048, -0.16], [side * 0.055, -0.048, 0.14], 0.044, 0.044, 8, MOB_TILES.TRIM, MOB_TILES.JOINT);
    m.chamferBox('pod_clamp_band_f', side > 0 ? 0.005 : -0.125, -0.095, 0.05, side > 0 ? 0.125 : -0.005, 0.09, 0.10, 0.008, MOB_TILES.HAZARD);
    m.chamferBox('pod_clamp_band_r', side > 0 ? 0.005 : -0.125, -0.095, -0.11, side > 0 ? 0.125 : -0.005, 0.09, -0.06, 0.008, MOB_TILES.HAZARD);
    return m;
  };

  const visorShutter = new MobMeshBuilder()
    .chamferBox('shutter_hinge_bar', -0.15, -0.025, -0.025, 0.15, 0.025, 0.025, 0.007, MOB_TILES.JOINT)
    .chamferBox('shutter_blast_shield', -0.16, -0.065, 0.01, 0.16, 0.02, 0.075, 0.011, MOB_TILES.CAUTION, MOB_TILES.CHASSIS)
    .insetPanel('shutter_slit', '+z', -0.11, -0.045, 0.11, -0.005, 0.075, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.008, 0.008);

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('eye_arc_bar', 'z', 1, 0.446, -0.125, 0.125, 0.012, 0.068, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('thruster_rl', 'z', -1, -0.431, 0.062, 0.158, -0.068, 0.048, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('thruster_rr', 'z', -1, -0.431, -0.158, -0.062, -0.068, 0.048, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('thruster_bl', 'y', -1, -0.211, 0.052, 0.148, -0.145, 0.035, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('thruster_br', 'y', -1, -0.211, -0.148, -0.052, -0.145, 0.035, MOB_TILES.THRUSTER, 0.006);

  const parts: BuiltMobPart[] = [
    {
      slug: 'torch_arm_l',
      mesh: makeTorchArm(1),
      spec: { Pivot: v3(0.28, -0.02, 0.06), FoldedOffset: v3(-0.03, -0.02, -0.12), FoldedRotation: v3(26, -10, 0), Sway: 3 },
    },
    {
      slug: 'torch_arm_r',
      mesh: makeTorchArm(-1),
      spec: { Pivot: v3(-0.28, -0.02, 0.06), FoldedOffset: v3(0.03, -0.02, -0.12), FoldedRotation: v3(26, 10, 0), Sway: 3 },
    },
    {
      slug: 'spark_shield_l',
      mesh: buildArmoredVanePart({ side: 1, spanX: 0.18, chordZ: 0.21, riseY: 0.07, plateTile: MOB_TILES.ARMOR, insetTile: MOB_TILES.CAUTION }),
      spec: { Pivot: v3(0.17, 0.19, 0.14), FoldedOffset: v3(-0.02, -0.02, 0), FoldedRotation: v3(0, 0, -34), Sway: 2 },
    },
    {
      slug: 'spark_shield_r',
      mesh: buildArmoredVanePart({ side: -1, spanX: 0.18, chordZ: 0.21, riseY: 0.07, plateTile: MOB_TILES.ARMOR, insetTile: MOB_TILES.CAUTION }),
      spec: { Pivot: v3(-0.17, 0.19, 0.14), FoldedOffset: v3(0.02, -0.02, 0), FoldedRotation: v3(0, 0, 34), Sway: 2 },
    },
    {
      slug: 'gas_pod_l',
      mesh: makeGasPod(1),
      spec: { Pivot: v3(0.24, 0.09, -0.10), FoldedOffset: v3(-0.03, -0.02, 0), FoldedRotation: v3(14, 0, -18), Sway: 1.5 },
    },
    {
      slug: 'gas_pod_r',
      mesh: makeGasPod(-1),
      spec: { Pivot: v3(-0.24, 0.09, -0.10), FoldedOffset: v3(0.03, -0.02, 0), FoldedRotation: v3(14, 0, 18), Sway: 1.5 },
    },
    {
      slug: 'telemetry_mast',
      mesh: buildSensorMastPart(0.26, -0.06),
      spec: { Pivot: v3(0.08, 0.22, -0.20), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(72, 0, 0), Sway: 4 },
    },
    {
      slug: 'visor_shutter',
      mesh: visorShutter,
      spec: { Pivot: v3(0, -0.04, 0.41), FoldedOffset: v3(0, 0.04, 0), FoldedRotation: v3(-38, 0, 0), Sway: 1 },
    },
    {
      slug: 'slag_hose_l',
      mesh: buildHangingTetherMesh({ length: 0.46, driftX: 0.04, driftZ: -0.09, radius: 0.046, tipStyle: 'nozzle' }),
      spec: { Pivot: v3(0.11, -0.19, 0.08), FoldedOffset: v3(0, 0.11, 0), FoldedRotation: v3(85, 0, 0), Trigger: 'hang', Sway: 9 },
    },
    {
      slug: 'slag_hose_r',
      mesh: buildHangingTetherMesh({ length: 0.46, driftX: -0.04, driftZ: -0.09, radius: 0.046, tipStyle: 'nozzle' }),
      spec: { Pivot: v3(-0.11, -0.19, 0.08), FoldedOffset: v3(0, 0.11, 0), FoldedRotation: v3(85, 0, 0), Trigger: 'hang', Sway: 9 },
    },
  ];

  return {
    id: 'welding_drone',
    name: 'Welding Drone',
    theme: {
      seed: 1101,
      style: 'mech',
      chassis: [82, 88, 96],
      armor: [204, 146, 38],
      trim: [128, 134, 142],
      dark: [34, 36, 42],
      joint: [146, 112, 72],
      accent: [226, 98, 36],
      hazard: [YEL, BLK],
      optic: [255, 176, 48],
      thruster: [84, 186, 255],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'scrap_alloy', Probability: 90, MinCount: 1, MaxCount: 3 },
      { ID: 'burnt_wiring_bundle', Probability: 55, MinCount: 1, MaxCount: 2 },
      { ID: 'energy_cell', Probability: 40, MinCount: 1, MaxCount: 2 },
      { ID: 'iron_panels', Probability: 45, MinCount: 1, MaxCount: 2 },
      { ID: 'iron_lens', Probability: 20, MinCount: 1, MaxCount: 1 },
    ],
    mob: {
      Behaviour: 'guard',
      Animation: 'mechanical',
      Scale: 0.95,
      Radius: 0.38,
      Health: 65,
      MinDamage: 0,
      MaxDamage: 0,
      AttackRange: 1.6,
      AttackCooldown: 1.1,
      Speed: 3.2,
      ChaseSpeed: 5.4,
      FleeSpeed: 4.2,
      TurnSpeed: 10,
      SightRange: 24,
      FieldOfView: 165,
      HearingRange: 6,
      ForgetTime: 7,
      FleeChance: 0,
      DarkSightRange: 4,
      ReturnDistance: 1.5,
      Electronic: true,
      IgnoresGravity: true,
      HostileMobs: ['mineral_parasite', 'swarm_needle', 'swarm_egg'],
      Gun: {
        Projectile: 'p_laser',
        BurstCount: 3,
        ShotInterval: 0.1,
        BurstCooldown: 1.0,
        HeatPerShot: 0.08,
        CoolRate: 0.18,
        OverheatTime: 2.5,
        Spread: 2.5,
        Lead: 0.75,
        Range: 22,
        AimCone: 14,
        MuzzleOffset: 0.55,
      },
      Combat: {
        MinRange: 3.5,
        PreferredRange: 7,
        MaxRange: 13,
        StrafeSpeed: 4.0,
        RepositionInterval: 1.2,
        ThreatRadius: 2.5,
        DodgeChance: 40,
        DodgeCooldown: 2.4,
        DodgeSpeed: 8.2,
        DodgeTime: 0.28,
        SearchTime: 12,
        StunDrift: 0.4,
        StunDamping: 0.35,
        WakeTime: 1.7,
        OpensDoors: true,
        AlertAlliesRange: 24,
        HearShotsRange: 26,
        HearBlocksRange: 5,
      },
      Beam: { Range: 12, Angle: 26, Intensity: 1.5, Offset: 0.45, DarkLevel: 0.25, Color: { r: 255, g: 228, b: 184 } },
      Glow: {
        DormantColor: { r: 88, g: 38, b: 10 },
        SearchColor: { r: 255, g: 168, b: 42 },
        AlertColor: { r: 255, g: 64, b: 20 },
        ThrusterColor: { r: 84, g: 186, b: 255 },
      },
      Sounds: {
        Idle: 'guardIdle', Alert: 'guardAlert', Hurt: 'guardHurt', Death: 'guardDeath',
        Shoot: 'guardShot', Stunned: 'guardStunned', Wake: 'guardWake', Recover: 'guardRecover',
        IdleIntervalMin: 5, IdleIntervalMax: 10, Volume: 0.95,
      },
      DeathParticles: { Color: { r: 255, g: 176, b: 56 }, Count: 50, Speed: 3.8, Size: 0.08, Life: 0.8, Radius: 0.32 },
      StunParticles: { Color: { r: 130, g: 218, b: 255 }, Count: 15, Speed: 2.5, Size: 0.07, Life: 0.45, Radius: 0.3 },
      Spawn: {
        Enabled: true,
        Structures: ['derelict_station', 'abandoned_outpost'],
        MinPerStructure: 3, MaxPerStructure: 6, Patrols: 1, PatrolSpeed: 0.75,
        StructureRange: 24, MinPlayerDistance: 8, DespawnDistance: 110,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Sentry Walker (sentry_walker)
// ---------------------------------------------------------------------------
function makeSentryWalker(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Exposed octagonal sub-frame core & hip suspension cross-girders
    m.frustum('subframe_core', [0, -0.15, -0.05], [0, 0.14, -0.05], 0.24, 0.22, 8, MOB_TILES.DARK);
    m.chamferBox('hip_truss_fore', -0.28, -0.15, 0.07, 0.28, -0.04, 0.21, 0.015, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
    m.chamferBox('hip_truss_aft', -0.28, -0.15, -0.26, 0.28, -0.04, -0.12, 0.015, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
    m.piston('susp_shock_fl', [0.16, 0.09, 0.06], [0.24, -0.06, 0.14], 0.02, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.piston('susp_shock_fr', [-0.16, 0.09, 0.06], [-0.24, -0.06, 0.14], 0.02, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.piston('susp_shock_rl', [0.16, 0.09, -0.15], [0.24, -0.06, -0.18], 0.02, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.piston('susp_shock_rr', [-0.16, 0.09, -0.15], [-0.24, -0.06, -0.18], 0.02, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);

    // Layered overlapping dorsal & cheek carapace shields (crimson tactical plates over slate frame)
    m.chamferBox('dorsal_shield_fore', -0.21, 0.12, -0.06, 0.21, 0.22, 0.18, 0.018, MOB_TILES.ACCENT, MOB_TILES.TRIM);
    m.chamferBox('dorsal_shield_aft', -0.19, 0.13, -0.32, 0.19, 0.22, -0.07, 0.018, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('side_sponson_l', 0.20, -0.03, -0.14, 0.28, 0.12, 0.14, 0.014, MOB_TILES.RIVET_PLATE);
    m.chamferBox('side_sponson_r', -0.28, -0.03, -0.14, -0.20, 0.12, 0.14, 0.014, MOB_TILES.RIVET_PLATE);

    // Forward armored sensor head + overhanging visor brow + angled cheek armor + yellow-black hazard chest emblem
    m.chamferBox('sensor_head_core', -0.18, -0.10, 0.16, 0.18, 0.15, 0.46, 0.018, MOB_TILES.ARMOR, MOB_TILES.CHASSIS);
    m.chamferBox('head_brow_cowl', -0.20, 0.09, 0.22, 0.20, 0.18, 0.475, 0.015, MOB_TILES.ACCENT);
    m.chamferBox('head_cheek_l', 0.16, -0.09, 0.20, 0.23, 0.10, 0.44, 0.013, MOB_TILES.TRIM);
    m.chamferBox('head_cheek_r', -0.23, -0.09, 0.20, -0.16, 0.10, 0.44, 0.013, MOB_TILES.TRIM);
    m.box('visor_frame', -0.16, 0.0, 0.46, 0.16, 0.09, 0.476, MOB_TILES.DARK);
    m.box('visor_strip', -0.145, 0.012, 0.473, 0.145, 0.078, 0.477, MOB_TILES.OPTIC);
    m.insetPanel('prow_hazard_badge', '+z', -0.15, -0.155, 0.15, -0.035, 0.445, MOB_TILES.CHASSIS, MOB_TILES.CAUTION, 0.015, 0.016);

    // Rear power pack with physical cooling fin bank, recessed status lamps & thruster cowls
    m.chamferBox('rear_reactor_box', -0.22, -0.12, -0.45, 0.22, 0.15, -0.19, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.CHASSIS);
    m.radiatorBank('reactor_heatsink', -0.15, 0.02, -0.46, 0.15, 0.14, -0.32, 5, 'y', MOB_TILES.VENT, MOB_TILES.DARK);
    m.insetPanel('aft_led_l', '+x', -0.42, 0.02, -0.24, 0.10, 0.22, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.01, 0.012);
    m.insetPanel('aft_led_r', '-x', -0.42, 0.02, -0.24, 0.10, -0.22, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.01, 0.012);
    m.chamferBox('thruster_cowl_l', 0.05, -0.10, -0.49, 0.19, 0.06, -0.43, 0.012, MOB_TILES.CHASSIS);
    m.chamferBox('thruster_cowl_r', -0.19, -0.10, -0.49, -0.05, 0.06, -0.43, 0.012, MOB_TILES.CHASSIS);
    m.chamferBox('belly_hover_pod', -0.14, -0.19, -0.15, 0.14, -0.13, 0.09, 0.012, MOB_TILES.DARK);

    if (mk2) {
      // Mk2 Command Refit: elevated bevelled C3 citadel crest, reactive hazard pauldrons & twin sensor pods
      m.chamferBox('command_citadel', -0.16, 0.21, -0.28, 0.16, 0.31, 0.16, 0.016, MOB_TILES.ACCENT, MOB_TILES.TRIM);
      m.insetPanel('citadel_optic', '+z', -0.11, 0.23, 0.11, 0.29, 0.16, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.01, 0.014);
      m.chamferBox('reactive_era_l', 0.22, -0.06, 0.18, 0.28, 0.14, 0.42, 0.012, MOB_TILES.HAZARD);
      m.chamferBox('reactive_era_r', -0.28, -0.06, 0.18, -0.22, 0.14, 0.42, 0.012, MOB_TILES.HAZARD);
    } else {
      m.chamferBox('turret_cupola', -0.13, 0.21, -0.18, 0.13, 0.26, 0.10, 0.014, MOB_TILES.TRIM);
    }
    return m;
  };

  const chinRangefinder = new MobMeshBuilder()
    .chamferBox('rf_gimbal', -0.075, -0.03, -0.04, 0.075, 0.025, 0.04, 0.008, MOB_TILES.JOINT)
    .chamferBox('rf_housing', -0.10, -0.075, 0.0, 0.10, 0.015, 0.14, 0.011, MOB_TILES.CHASSIS, MOB_TILES.TRIM)
    .frustum('rf_lens_l', [0.048, -0.03, 0.12], [0.048, -0.03, 0.16], 0.028, 0.024, 8, MOB_TILES.OPTIC)
    .frustum('rf_lens_r', [-0.048, -0.03, 0.12], [-0.048, -0.03, 0.16], 0.028, 0.024, 8, MOB_TILES.OPTIC);

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('eye_slit', 'z', 1, 0.477, -0.138, 0.138, 0.02, 0.07, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('rear_jet_l', 'z', -1, -0.491, 0.072, 0.168, -0.068, 0.038, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('rear_jet_r', 'z', -1, -0.491, -0.168, -0.072, -0.068, 0.038, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('belly_jet', 'y', -1, -0.191, -0.095, 0.095, -0.115, 0.055, MOB_TILES.THRUSTER, 0.006);

  const walkerLeg = (side: 1 | -1, fwd: number) =>
    buildJointedMechLeg({
      side,
      femurOut: 0.17,
      femurUp: 0.07,
      femurFwd: fwd * 0.11,
      tibiaOut: 0.08,
      tibiaDown: 0.29,
      tibiaFwd: fwd * 0.11,
      footFwd: fwd * 0.11,
      footDown: 0.075,
      thick: 0.098,
      upperTile: MOB_TILES.ARMOR,
      lowerTile: MOB_TILES.CHASSIS,
      clawTile: MOB_TILES.ACTUATOR,
      trimTile: MOB_TILES.ACCENT,
    });

  const parts: BuiltMobPart[] = [
    {
      slug: 'leg_fl',
      mesh: walkerLeg(1, 1),
      spec: { Pivot: v3(0.25, -0.10, 0.14), FoldedOffset: v3(-0.03, 0.06, -0.04), FoldedRotation: v3(28, 0, -32), Sway: 3 },
    },
    {
      slug: 'leg_fr',
      mesh: walkerLeg(-1, 1),
      spec: { Pivot: v3(-0.25, -0.10, 0.14), FoldedOffset: v3(0.03, 0.06, -0.04), FoldedRotation: v3(28, 0, 32), Sway: 3 },
    },
    {
      slug: 'leg_rl',
      mesh: walkerLeg(1, -1),
      spec: { Pivot: v3(0.25, -0.10, -0.18), FoldedOffset: v3(-0.03, 0.06, 0.04), FoldedRotation: v3(-28, 0, -32), Sway: 3 },
    },
    {
      slug: 'leg_rr',
      mesh: walkerLeg(-1, -1),
      spec: { Pivot: v3(-0.25, -0.10, -0.18), FoldedOffset: v3(0.03, 0.06, 0.04), FoldedRotation: v3(-28, 0, 32), Sway: 3 },
    },
    {
      slug: 'gun_pod_l',
      mesh: buildToolArmMesh({ side: 1, reachZ: 0.54, width: 0.145, dualBarrel: true, shieldTile: MOB_TILES.ACCENT }),
      spec: { Pivot: v3(0.28, 0.04, 0.02), FoldedOffset: v3(-0.02, -0.02, -0.14), FoldedRotation: v3(22, 0, 0), Sway: 2 },
    },
    {
      slug: 'gun_pod_r',
      mesh: buildToolArmMesh({ side: -1, reachZ: 0.54, width: 0.145, dualBarrel: true, shieldTile: MOB_TILES.ACCENT }),
      spec: { Pivot: v3(-0.28, 0.04, 0.02), FoldedOffset: v3(0.02, -0.02, -0.14), FoldedRotation: v3(22, 0, 0), Sway: 2 },
    },
    {
      slug: 'radiator_fin_l',
      mesh: buildArmoredVanePart({ side: 1, spanX: 0.17, chordZ: 0.24, riseY: 0.11, plateTile: MOB_TILES.ARMOR, insetTile: MOB_TILES.VENT }),
      spec: { Pivot: v3(0.18, 0.16, -0.26), FoldedOffset: v3(-0.02, -0.02, 0), FoldedRotation: v3(0, 0, -40), Sway: 2.5 },
    },
    {
      slug: 'radiator_fin_r',
      mesh: buildArmoredVanePart({ side: -1, spanX: 0.17, chordZ: 0.24, riseY: 0.11, plateTile: MOB_TILES.ARMOR, insetTile: MOB_TILES.VENT }),
      spec: { Pivot: v3(-0.18, 0.16, -0.26), FoldedOffset: v3(0.02, -0.02, 0), FoldedRotation: v3(0, 0, 40), Sway: 2.5 },
    },
    {
      slug: 'radar_mast',
      mesh: buildSensorMastPart(0.29, -0.07),
      spec: { Pivot: v3(-0.08, 0.21, -0.34), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(75, 0, 0), Sway: 3.5 },
    },
    {
      slug: 'chin_rangefinder',
      mesh: chinRangefinder,
      spec: { Pivot: v3(0, -0.11, 0.34), FoldedOffset: v3(0, 0.03, -0.06), FoldedRotation: v3(30, 0, 0), Sway: 1.5 },
    },
  ];

  return {
    id: 'sentry_walker',
    name: 'Sentry Walker',
    theme: {
      seed: 1102,
      style: 'mech',
      chassis: [74, 80, 90],
      armor: [98, 106, 120],
      trim: [136, 144, 156],
      dark: [30, 32, 38],
      joint: [112, 118, 128],
      accent: [204, 52, 46],
      hazard: [YEL, BLK],
      optic: [255, 42, 32],
      thruster: [90, 174, 255],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'iron_panels', Probability: 95, MinCount: 1, MaxCount: 3 },
      { ID: 'titanium_panels', Probability: 35, MinCount: 1, MaxCount: 2 },
      { ID: 'microchip', Probability: 45, MinCount: 1, MaxCount: 2 },
      { ID: 'sensor_module', Probability: 35, MinCount: 1, MaxCount: 1 },
      { ID: 'energy_cell', Probability: 50, MinCount: 1, MaxCount: 2 },
    ],
    mob: {
      Behaviour: 'guard',
      Animation: 'mechanical',
      Scale: 1.0,
      Radius: 0.42,
      Health: 90,
      MinDamage: 0,
      MaxDamage: 0,
      AttackRange: 1.6,
      AttackCooldown: 1.2,
      Speed: 3.0,
      ChaseSpeed: 5.1,
      FleeSpeed: 4.0,
      TurnSpeed: 9,
      SightRange: 28,
      FieldOfView: 160,
      HearingRange: 6,
      ForgetTime: 8,
      FleeChance: 0,
      DarkSightRange: 5,
      ReturnDistance: 1.5,
      Electronic: true,
      IgnoresGravity: true,
      HostileMobs: ['mineral_parasite', 'swarm_needle', 'swarm_egg'],
      Gun: {
        Projectile: 'p_guard_bolt',
        BurstCount: 4,
        ShotInterval: 0.12,
        BurstCooldown: 1.15,
        HeatPerShot: 0.07,
        CoolRate: 0.16,
        OverheatTime: 3.0,
        Spread: 2.8,
        Lead: 0.82,
        Range: 26,
        AimCone: 12,
        MuzzleOffset: 0.6,
      },
      Combat: {
        MinRange: 4, PreferredRange: 8.5, MaxRange: 15, StrafeSpeed: 3.7, RepositionInterval: 1.3,
        ThreatRadius: 2.5, DodgeChance: 42, DodgeCooldown: 2.5, DodgeSpeed: 8.0, DodgeTime: 0.3,
        SearchTime: 14, StunDrift: 0.2, StunDamping: 0.35, WakeTime: 1.9, OpensDoors: true,
        AlertAlliesRange: 28, HearShotsRange: 30, HearBlocksRange: 5, RushHealth: 35, RushRange: 3.5,
      },
      Beam: { Range: 14, Angle: 23, Intensity: 1.6, Offset: 0.48, DarkLevel: 0.2, Color: { r: 255, g: 232, b: 204 } },
      Glow: {
        DormantColor: { r: 92, g: 14, b: 12 },
        SearchColor: { r: 255, g: 146, b: 38 },
        AlertColor: { r: 255, g: 28, b: 18 },
        ThrusterColor: { r: 90, g: 174, b: 255 },
      },
      Sounds: {
        Idle: 'guardIdle', Alert: 'guardAlert', Hurt: 'guardHurt', Death: 'guardDeath',
        Shoot: 'guardShot', Stunned: 'guardStunned', Wake: 'guardWake', Recover: 'guardRecover',
        IdleIntervalMin: 4, IdleIntervalMax: 9, Volume: 1.0,
      },
      DeathParticles: { Color: { r: 255, g: 168, b: 64 }, Count: 65, Speed: 4.1, Size: 0.09, Life: 0.85, Radius: 0.35 },
      StunParticles: { Color: { r: 140, g: 222, b: 255 }, Count: 18, Speed: 2.6, Size: 0.08, Life: 0.45, Radius: 0.35 },
      Spawn: {
        Enabled: true,
        Structures: ['derelict_station'],
        MinPerStructure: 4, MaxPerStructure: 8, Patrols: 1, PatrolSpeed: 0.7,
        StructureRange: 24, MinPlayerDistance: 8, DespawnDistance: 110,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Cargo Hauler Mech (cargo_hauler_mech)
// ---------------------------------------------------------------------------
function makeCargoHaulerMech(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Heavy dark sub-frame keel & exposed hydraulic mast spine
    m.box('keel_subframe', -0.23, -0.22, -0.36, 0.23, 0.14, 0.22, MOB_TILES.DARK);
    m.chamferBox('lower_ballast_keel', -0.24, -0.24, -0.28, 0.24, -0.15, 0.25, 0.016, MOB_TILES.CHASSIS);

    // Split stepped shoulder gantry bridge + side hydraulic pistons + recessed radiator banks
    m.chamferBox('gantry_shoulder_l', 0.12, 0.02, -0.20, 0.35, 0.22, 0.19, 0.02, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('gantry_shoulder_r', -0.35, 0.02, -0.20, -0.12, 0.22, 0.19, 0.02, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('gantry_center_arch', -0.14, 0.08, -0.16, 0.14, 0.23, 0.16, 0.016, MOB_TILES.RIVET_PLATE);
    m.piston('gantry_ram_l', [0.26, -0.18, 0.04], [0.31, 0.04, 0.04], 0.028, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.piston('gantry_ram_r', [-0.26, -0.18, 0.04], [-0.31, 0.04, 0.04], 0.028, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.insetPanel('shoulder_vent_l', '+x', -0.15, 0.05, 0.14, 0.18, 0.35, MOB_TILES.TRIM, MOB_TILES.VENT, 0.016, 0.014);
    m.insetPanel('shoulder_vent_r', '-x', -0.15, 0.05, 0.14, 0.18, -0.35, MOB_TILES.TRIM, MOB_TILES.VENT, 0.016, 0.014);

    // Forward armored operator/sensor cab with overhanging sun-visor, dual optics & hazard chest plaque
    m.chamferBox('cab_housing', -0.21, -0.15, 0.20, 0.21, 0.15, 0.44, 0.02, MOB_TILES.RIVET_PLATE, MOB_TILES.CHASSIS);
    m.chamferBox('cab_roof_visor', -0.22, 0.09, 0.22, 0.22, 0.17, 0.46, 0.014, MOB_TILES.ACCENT);
    m.box('cab_visor_frame', -0.17, -0.02, 0.44, 0.17, 0.09, 0.456, MOB_TILES.DARK);
    m.box('cab_optic_l', 0.03, 0.0, 0.453, 0.15, 0.072, 0.457, MOB_TILES.OPTIC);
    m.box('cab_optic_r', -0.15, 0.0, 0.453, -0.03, 0.072, 0.457, MOB_TILES.OPTIC);
    m.insetPanel('cab_hazard_emblem', '+z', -0.16, -0.14, 0.16, -0.035, 0.44, MOB_TILES.CHASSIS, MOB_TILES.CAUTION, 0.014, 0.016);

    // Rear twin heavy engine nacelles with cooling fin stacks
    m.chamferBox('rear_nacelle_l', 0.06, -0.14, -0.49, 0.26, 0.10, -0.32, 0.016, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
    m.chamferBox('rear_nacelle_r', -0.26, -0.14, -0.49, -0.06, 0.10, -0.32, 0.016, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
    m.radiatorBank('aft_cooler', -0.06, -0.08, -0.45, 0.06, 0.12, -0.30, 5, 'y', MOB_TILES.VENT, MOB_TILES.DARK);

    if (mk2) {
      // Mk2 Dual Salvage Containers + overhead locking clamp beam
      m.chamferBox('salvage_pod_l', 0.03, 0.15, -0.42, 0.27, 0.35, -0.08, 0.018, MOB_TILES.CAUTION, MOB_TILES.CHASSIS);
      m.chamferBox('salvage_pod_r', -0.27, 0.15, -0.42, -0.03, 0.35, -0.08, 0.018, MOB_TILES.ACCENT, MOB_TILES.CHASSIS);
      m.chamferBox('container_lock_bar', -0.28, 0.33, -0.30, 0.28, 0.38, -0.20, 0.01, MOB_TILES.ACTUATOR);
    } else {
      m.chamferBox('flatbed_deck_l', 0.02, 0.15, -0.40, 0.25, 0.23, -0.10, 0.014, MOB_TILES.HAZARD);
      m.chamferBox('flatbed_deck_r', -0.25, 0.15, -0.40, -0.02, 0.23, -0.10, 0.014, MOB_TILES.HAZARD);
    }
    return m;
  };

  // Chunky hydraulic industrial loader clamp arm with elbow servo, dual pistons & opposing serrated jaws
  const makeClampArm = (side: 1 | -1): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    m.frustum('shoulder_drum', [-0.075, 0, 0], [0.075, 0, 0], 0.068, 0.068, 8, MOB_TILES.JOINT);
    m.chamferBox('shoulder_cowl', side > 0 ? -0.05 : -0.10, -0.06, -0.07, side > 0 ? 0.10 : 0.05, 0.08, 0.11, 0.012, MOB_TILES.ARMOR);
    m.chamferBeam('upper_boom', [0, 0, 0.02], [side * 0.04, -0.05, 0.28], 0.135, 0.135, 0.115, 0.115, MOB_TILES.CHASSIS);
    m.piston('boom_hydraulic', [side * 0.02, 0.08, 0.02], [side * 0.04, 0.04, 0.27], 0.026, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.frustum('wrist_servo', [side * 0.04, -0.11, 0.28], [side * 0.04, 0.02, 0.28], 0.062, 0.062, 8, MOB_TILES.JOINT);
    m.chamferBeam('outer_clamp_jaw', [side * 0.08, -0.05, 0.28], [side * 0.03, -0.05, 0.56], 0.072, 0.11, 0.046, 0.088, MOB_TILES.HAZARD);
    m.chamferBeam('inner_clamp_jaw', [-side * 0.01, -0.07, 0.28], [-side * 0.03, -0.07, 0.52], 0.062, 0.085, 0.04, 0.068, MOB_TILES.ACTUATOR);
    return m;
  };

  const ramBumper = new MobMeshBuilder()
    .chamferBox('bumper_mounts', -0.19, -0.03, -0.04, 0.19, 0.03, 0.03, 0.008, MOB_TILES.JOINT)
    .chamferBox('bumper_beam', -0.26, -0.07, 0.02, 0.26, 0.04, 0.11, 0.014, MOB_TILES.HAZARD, MOB_TILES.CHASSIS)
    .box('tow_shackle_l', 0.14, -0.04, 0.11, 0.19, 0.02, 0.15, MOB_TILES.ACTUATOR)
    .box('tow_shackle_r', -0.19, -0.04, 0.11, -0.14, 0.02, 0.15, MOB_TILES.ACTUATOR);

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('eye_l', 'z', 1, 0.457, 0.038, 0.142, 0.008, 0.064, MOB_TILES.OPTIC, 0.006)
    .glowSlab('eye_r', 'z', 1, 0.457, -0.142, -0.038, 0.008, 0.064, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('engine_l', 'z', -1, -0.491, 0.084, 0.226, -0.105, 0.065, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('engine_r', 'z', -1, -0.491, -0.226, -0.084, -0.105, 0.065, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('keel_lift', 'y', -1, -0.241, -0.16, 0.16, -0.18, 0.14, MOB_TILES.THRUSTER, 0.006);

  const parts: BuiltMobPart[] = [
    {
      slug: 'clamp_arm_l',
      mesh: makeClampArm(1),
      spec: { Pivot: v3(0.35, 0.02, 0.06), FoldedOffset: v3(-0.03, -0.03, -0.14), FoldedRotation: v3(28, -16, 0), Sway: 2.5 },
    },
    {
      slug: 'clamp_arm_r',
      mesh: makeClampArm(-1),
      spec: { Pivot: v3(-0.35, 0.02, 0.06), FoldedOffset: v3(0.03, -0.03, -0.14), FoldedRotation: v3(28, 16, 0), Sway: 2.5 },
    },
    {
      slug: 'pauldron_l',
      mesh: buildArmoredVanePart({ side: 1, spanX: 0.18, chordZ: 0.26, riseY: 0.06, plateTile: MOB_TILES.CAUTION, insetTile: MOB_TILES.ARMOR }),
      spec: { Pivot: v3(0.31, 0.21, 0.02), FoldedOffset: v3(-0.02, -0.02, 0), FoldedRotation: v3(0, 0, -28), Sway: 1.5 },
    },
    {
      slug: 'pauldron_r',
      mesh: buildArmoredVanePart({ side: -1, spanX: 0.18, chordZ: 0.26, riseY: 0.06, plateTile: MOB_TILES.CAUTION, insetTile: MOB_TILES.ARMOR }),
      spec: { Pivot: v3(-0.31, 0.21, 0.02), FoldedOffset: v3(0.02, -0.02, 0), FoldedRotation: v3(0, 0, 28), Sway: 1.5 },
    },
    {
      slug: 'gantry_strut_l',
      mesh: buildArmoredVanePart({ side: 1, spanX: 0.14, chordZ: 0.20, riseY: 0.14, plateTile: MOB_TILES.CHASSIS, insetTile: MOB_TILES.HAZARD }),
      spec: { Pivot: v3(0.24, 0.16, -0.28), FoldedOffset: v3(0, -0.03, 0), FoldedRotation: v3(-22, 0, -24), Sway: 2 },
    },
    {
      slug: 'gantry_strut_r',
      mesh: buildArmoredVanePart({ side: -1, spanX: 0.14, chordZ: 0.20, riseY: 0.14, plateTile: MOB_TILES.CHASSIS, insetTile: MOB_TILES.HAZARD }),
      spec: { Pivot: v3(-0.24, 0.16, -0.28), FoldedOffset: v3(0, -0.03, 0), FoldedRotation: v3(-22, 0, 24), Sway: 2 },
    },
    {
      slug: 'beacon_tower',
      mesh: buildSensorMastPart(0.25, -0.03),
      spec: { Pivot: v3(0, 0.23, 0.04), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(65, 0, 0), Sway: 3 },
    },
    {
      slug: 'ram_bumper',
      mesh: ramBumper,
      spec: { Pivot: v3(0, -0.15, 0.42), FoldedOffset: v3(0, 0.03, -0.05), FoldedRotation: v3(25, 0, 0), Sway: 1 },
    },
    {
      slug: 'winch_cable_l',
      mesh: buildHangingTetherMesh({ length: 0.50, driftX: 0.035, driftZ: -0.07, radius: 0.052, tipStyle: 'hook' }),
      spec: { Pivot: v3(0.16, -0.23, -0.02), FoldedOffset: v3(0, 0.13, 0), FoldedRotation: v3(88, 0, 0), Trigger: 'hang', Sway: 8 },
    },
    {
      slug: 'winch_cable_r',
      mesh: buildHangingTetherMesh({ length: 0.50, driftX: -0.035, driftZ: -0.07, radius: 0.052, tipStyle: 'hook' }),
      spec: { Pivot: v3(-0.16, -0.23, -0.02), FoldedOffset: v3(0, 0.13, 0), FoldedRotation: v3(88, 0, 0), Trigger: 'hang', Sway: 8 },
    },
  ];

  return {
    id: 'cargo_hauler_mech',
    name: 'Cargo Hauler Mech',
    theme: {
      seed: 1103,
      style: 'mech',
      chassis: [86, 92, 78],
      armor: [122, 130, 100],
      trim: [148, 152, 138],
      dark: [36, 38, 34],
      joint: [132, 118, 86],
      accent: [232, 124, 38],
      hazard: [ORG, BLK],
      optic: [255, 192, 52],
      thruster: [96, 192, 255],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'aluminium_panels', Probability: 90, MinCount: 1, MaxCount: 3 },
      { ID: 'iron_panels', Probability: 75, MinCount: 1, MaxCount: 3 },
      { ID: 'broken_servo', Probability: 55, MinCount: 1, MaxCount: 2 },
      { ID: 'bent_hull_plate', Probability: 50, MinCount: 1, MaxCount: 2 },
      { ID: 'cracked_power_cell', Probability: 35, MinCount: 1, MaxCount: 1 },
    ],
    mob: {
      Behaviour: 'guard',
      Animation: 'mechanical',
      Scale: 1.15,
      Radius: 0.46,
      Health: 125,
      MinDamage: 0,
      MaxDamage: 0,
      AttackRange: 1.8,
      AttackCooldown: 1.4,
      Speed: 2.4,
      ChaseSpeed: 4.1,
      FleeSpeed: 3.4,
      TurnSpeed: 7,
      SightRange: 25,
      FieldOfView: 150,
      HearingRange: 6,
      ForgetTime: 8,
      FleeChance: 0,
      DarkSightRange: 4,
      ReturnDistance: 1.5,
      Electronic: true,
      IgnoresGravity: true,
      HostileMobs: ['mineral_parasite', 'swarm_needle', 'swarm_egg'],
      Gun: {
        Projectile: 'p_cannon_light',
        BurstCount: 2, ShotInterval: 0.22, BurstCooldown: 1.6, HeatPerShot: 0.14,
        CoolRate: 0.16, OverheatTime: 3.2, Spread: 3.2, Lead: 0.7, Range: 24, AimCone: 14, MuzzleOffset: 0.65,
      },
      Combat: {
        MinRange: 4.5, PreferredRange: 9, MaxRange: 15, StrafeSpeed: 2.8, RepositionInterval: 1.6,
        ThreatRadius: 2.8, DodgeChance: 20, DodgeCooldown: 3.2, DodgeSpeed: 6.2, DodgeTime: 0.28,
        SearchTime: 12, StunDrift: 0.2, StunDamping: 0.4, WakeTime: 2.2, OpensDoors: true,
        AlertAlliesRange: 26, HearShotsRange: 28, HearBlocksRange: 5,
      },
      Beam: { Range: 15, Angle: 28, Intensity: 1.7, Offset: 0.5, DarkLevel: 0.22, Color: { r: 255, g: 224, b: 172 } },
      Glow: {
        DormantColor: { r: 84, g: 46, b: 12 },
        SearchColor: { r: 255, g: 174, b: 44 },
        AlertColor: { r: 255, g: 52, b: 18 },
        ThrusterColor: { r: 96, g: 192, b: 255 },
      },
      Sounds: {
        Idle: 'guardIdle', Alert: 'guardAlert', Hurt: 'guardHurt', Death: 'guardDeath',
        Shoot: 'guardShot', Stunned: 'guardStunned', Wake: 'guardWake', Recover: 'guardRecover',
        IdleIntervalMin: 5, IdleIntervalMax: 11, Volume: 1.0,
      },
      DeathParticles: { Color: { r: 255, g: 164, b: 54 }, Count: 80, Speed: 4.2, Size: 0.1, Life: 0.95, Radius: 0.4 },
      StunParticles: { Color: { r: 140, g: 220, b: 255 }, Count: 22, Speed: 2.6, Size: 0.09, Life: 0.5, Radius: 0.38 },
      Spawn: {
        Enabled: true,
        Structures: ['abandoned_outpost', 'derelict_station'],
        MinPerStructure: 2, MaxPerStructure: 4, Patrols: 1, PatrolSpeed: 0.65,
        StructureRange: 24, MinPlayerDistance: 8, DespawnDistance: 115,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Cryo Warden (cryo_warden)
// ---------------------------------------------------------------------------
function makeCryoWarden(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Inner dark cryogenic core column + stepped armored upper/lower carapaces + equatorial turret belt
    m.frustum('cryo_core_shaft', [0, -0.27, -0.04], [0, 0.27, -0.04], 0.18, 0.18, 8, MOB_TILES.DARK);
    m.chamferBox('equator_girdle', -0.25, -0.08, -0.22, 0.25, 0.08, 0.20, 0.018, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
    m.chamferBox('upper_crown_armor', -0.20, 0.09, -0.19, 0.20, 0.26, 0.16, 0.02, MOB_TILES.ARMOR, MOB_TILES.ACCENT);
    m.chamferBox('lower_skirt_armor', -0.20, -0.26, -0.19, 0.20, -0.09, 0.16, 0.02, MOB_TILES.ARMOR, MOB_TILES.ACCENT);

    // Stepped bevelled sensor prow + armored cheek fins + vertical tri-optic cavity + cyan hazard badge
    m.chamferBox('sensor_prow', -0.16, -0.16, 0.16, 0.16, 0.18, 0.42, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.TRIM);
    m.chamferBox('prow_crest', -0.12, 0.14, 0.20, 0.12, 0.23, 0.43, 0.014, MOB_TILES.ACCENT);
    m.box('visor_slot_frame', -0.075, -0.10, 0.42, 0.075, 0.12, 0.436, MOB_TILES.DARK);
    m.box('visor_slot_lens', -0.052, -0.082, 0.433, 0.052, 0.102, 0.437, MOB_TILES.OPTIC);
    m.insetPanel('prow_cryo_badge_l', '+x', 0.21, -0.10, 0.37, 0.10, 0.16, MOB_TILES.TRIM, MOB_TILES.CAUTION, 0.012, 0.014);
    m.insetPanel('prow_cryo_badge_r', '-x', 0.21, -0.10, 0.37, 0.10, -0.16, MOB_TILES.TRIM, MOB_TILES.CAUTION, 0.012, 0.014);

    // Rear condenser stack with physical 3D radiator fins & dual ion cowls
    m.chamferBox('aft_condenser_frame', -0.18, -0.18, -0.44, 0.18, 0.18, -0.20, 0.016, MOB_TILES.CHASSIS);
    m.radiatorBank('condenser_fins_l', 0.08, -0.14, -0.42, 0.20, 0.14, -0.23, 6, 'y', MOB_TILES.VENT, MOB_TILES.DARK);
    m.radiatorBank('condenser_fins_r', -0.20, -0.14, -0.42, -0.08, 0.14, -0.23, 6, 'y', MOB_TILES.VENT, MOB_TILES.DARK);
    m.chamferBox('ion_cowl_u', -0.095, 0.025, -0.48, 0.095, 0.145, -0.42, 0.011, MOB_TILES.DARK);
    m.chamferBox('ion_cowl_d', -0.095, -0.145, -0.48, 0.095, -0.025, -0.42, 0.011, MOB_TILES.DARK);

    if (mk2) {
      // Mk2 Armored Dewar Pressure Vessels + frost transfer pistons
      m.frustum('dewar_flask_l', [0.22, -0.20, -0.18], [0.22, 0.20, -0.18], 0.085, 0.085, 8, MOB_TILES.ACCENT, MOB_TILES.JOINT);
      m.frustum('dewar_flask_r', [-0.22, -0.20, -0.18], [-0.22, 0.20, -0.18], 0.085, 0.085, 8, MOB_TILES.ACCENT, MOB_TILES.JOINT);
      m.chamferBox('dewar_strap_l', 0.14, -0.04, -0.275, 0.31, 0.04, -0.095, 0.009, MOB_TILES.HAZARD);
      m.chamferBox('dewar_strap_r', -0.31, -0.04, -0.275, -0.14, 0.04, -0.095, 0.009, MOB_TILES.HAZARD);
    } else {
      m.chamferBox('cryo_collar_u', -0.23, 0.13, -0.17, 0.23, 0.18, 0.13, 0.012, MOB_TILES.ACCENT);
      m.chamferBox('cryo_collar_d', -0.23, -0.18, -0.17, 0.23, -0.13, 0.13, 0.012, MOB_TILES.ACCENT);
    }
    return m;
  };

  const makeCryoVane = (sx: 1 | -1, sy: 1 | -1): MobMeshBuilder =>
    buildArmoredVanePart({
      side: sx,
      spanX: 0.22,
      chordZ: 0.18,
      riseY: sy * 0.17,
      plateTile: MOB_TILES.ARMOR,
      insetTile: MOB_TILES.ACCENT,
    });

  const frostBaffle = new MobMeshBuilder()
    .chamferBox('baffle_hinge', -0.11, -0.025, -0.025, 0.11, 0.025, 0.025, 0.007, MOB_TILES.JOINT)
    .chamferBox('baffle_plow', -0.15, -0.13, 0.01, 0.15, 0.01, 0.09, 0.014, MOB_TILES.ARMOR, MOB_TILES.ACCENT)
    .insetPanel('baffle_hazard', '+z', -0.11, -0.10, 0.11, -0.02, 0.09, MOB_TILES.TRIM, MOB_TILES.CAUTION, 0.01, 0.01);

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('eye_vertical', 'z', 1, 0.437, -0.044, 0.044, -0.074, 0.094, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('ion_u', 'z', -1, -0.481, -0.068, 0.068, 0.042, 0.118, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('ion_d', 'z', -1, -0.481, -0.068, 0.068, -0.118, -0.042, MOB_TILES.THRUSTER, 0.006);

  const parts: BuiltMobPart[] = [
    {
      slug: 'cryo_lance_l',
      mesh: buildToolArmMesh({ side: 1, reachZ: 0.52, width: 0.135, shieldTile: MOB_TILES.ACCENT }),
      spec: { Pivot: v3(0.25, 0.0, 0.06), FoldedOffset: v3(-0.02, 0, -0.12), FoldedRotation: v3(20, -8, 0), Sway: 2.5 },
    },
    {
      slug: 'cryo_lance_r',
      mesh: buildToolArmMesh({ side: -1, reachZ: 0.52, width: 0.135, shieldTile: MOB_TILES.ACCENT }),
      spec: { Pivot: v3(-0.25, 0.0, 0.06), FoldedOffset: v3(0.02, 0, -0.12), FoldedRotation: v3(20, 8, 0), Sway: 2.5 },
    },
    {
      slug: 'louver_ul',
      mesh: makeCryoVane(1, 1),
      spec: { Pivot: v3(0.18, 0.14, -0.08), FoldedOffset: v3(-0.02, -0.02, 0), FoldedRotation: v3(0, 0, -35), Sway: 4 },
    },
    {
      slug: 'louver_ur',
      mesh: makeCryoVane(-1, 1),
      spec: { Pivot: v3(-0.18, 0.14, -0.08), FoldedOffset: v3(0.02, -0.02, 0), FoldedRotation: v3(0, 0, 35), Sway: 4 },
    },
    {
      slug: 'louver_ll',
      mesh: makeCryoVane(1, -1),
      spec: { Pivot: v3(0.18, -0.14, -0.08), FoldedOffset: v3(-0.02, 0.02, 0), FoldedRotation: v3(0, 0, 35), Sway: 4 },
    },
    {
      slug: 'louver_lr',
      mesh: makeCryoVane(-1, -1),
      spec: { Pivot: v3(-0.18, -0.14, -0.08), FoldedOffset: v3(0.02, 0.02, 0), FoldedRotation: v3(0, 0, -35), Sway: 4 },
    },
    {
      slug: 'condenser_spire',
      mesh: buildSensorMastPart(0.26, -0.02),
      spec: { Pivot: v3(0, 0.25, -0.04), FoldedOffset: v3(0, -0.03, 0), FoldedRotation: v3(68, 0, 0), Sway: 3 },
    },
    {
      slug: 'frost_baffle',
      mesh: frostBaffle,
      spec: { Pivot: v3(0, -0.15, 0.34), FoldedOffset: v3(0, 0.03, -0.04), FoldedRotation: v3(36, 0, 0), Sway: 2 },
    },
    {
      slug: 'coolant_umbilical_l',
      mesh: buildHangingTetherMesh({ length: 0.48, driftX: 0.04, driftZ: -0.08, radius: 0.048, tipStyle: 'nozzle' }),
      spec: { Pivot: v3(0.10, -0.25, -0.04), FoldedOffset: v3(0, 0.12, 0), FoldedRotation: v3(86, 0, 0), Trigger: 'hang', Sway: 11 },
    },
    {
      slug: 'coolant_umbilical_r',
      mesh: buildHangingTetherMesh({ length: 0.48, driftX: -0.04, driftZ: -0.08, radius: 0.048, tipStyle: 'nozzle' }),
      spec: { Pivot: v3(-0.10, -0.25, -0.04), FoldedOffset: v3(0, 0.12, 0), FoldedRotation: v3(86, 0, 0), Trigger: 'hang', Sway: 11 },
    },
  ];

  return {
    id: 'cryo_warden',
    name: 'Cryo Warden',
    theme: {
      seed: 1104,
      style: 'mech',
      chassis: [92, 114, 136],
      armor: [192, 212, 228],
      trim: [144, 174, 198],
      dark: [28, 38, 52],
      joint: [110, 138, 164],
      accent: [56, 198, 242],
      hazard: [CYN, WHT],
      optic: [84, 236, 255],
      thruster: [110, 224, 255],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'coolant_canister', Probability: 85, MinCount: 1, MaxCount: 2 },
      { ID: 'cobalt_lens', Probability: 35, MinCount: 1, MaxCount: 1 },
      { ID: 'aluminium_panels', Probability: 70, MinCount: 1, MaxCount: 2 },
      { ID: 'liquid_hydrogen', Probability: 40, MinCount: 1, MaxCount: 2 },
      { ID: 'ice_shard', Probability: 65, MinCount: 1, MaxCount: 3 },
    ],
    mob: {
      Behaviour: 'guard',
      Animation: 'mechanical',
      Scale: 1.0,
      Radius: 0.4,
      Health: 85,
      MinDamage: 0,
      MaxDamage: 0,
      AttackRange: 1.6,
      AttackCooldown: 1.2,
      Speed: 3.1,
      ChaseSpeed: 5.3,
      FleeSpeed: 4.2,
      TurnSpeed: 9.5,
      SightRange: 27,
      FieldOfView: 165,
      HearingRange: 6,
      ForgetTime: 8,
      FleeChance: 0,
      DarkSightRange: 5,
      ReturnDistance: 1.5,
      Electronic: true,
      IgnoresGravity: true,
      HostileMobs: ['mineral_parasite', 'swarm_needle', 'swarm_egg'],
      Gun: {
        Projectile: 'p_emp',
        BurstCount: 2, ShotInterval: 0.18, BurstCooldown: 1.45, HeatPerShot: 0.12,
        CoolRate: 0.16, OverheatTime: 2.8, Spread: 2.2, Lead: 0.85, Range: 25, AimCone: 12, MuzzleOffset: 0.58,
      },
      Combat: {
        MinRange: 4.5, PreferredRange: 9, MaxRange: 15, StrafeSpeed: 3.9, RepositionInterval: 1.25,
        ThreatRadius: 2.5, DodgeChance: 48, DodgeCooldown: 2.3, DodgeSpeed: 8.4, DodgeTime: 0.3,
        SearchTime: 14, StunDrift: 0.3, StunDamping: 0.35, WakeTime: 1.8, OpensDoors: true,
        AlertAlliesRange: 26, HearShotsRange: 28, HearBlocksRange: 5,
      },
      Beam: { Range: 14, Angle: 22, Intensity: 1.6, Offset: 0.46, DarkLevel: 0.25, Color: { r: 168, g: 238, b: 255 } },
      Glow: {
        DormantColor: { r: 18, g: 64, b: 86 },
        SearchColor: { r: 72, g: 214, b: 255 },
        AlertColor: { r: 255, g: 58, b: 48 },
        ThrusterColor: { r: 110, g: 224, b: 255 },
      },
      Sounds: {
        Idle: 'guardIdle', Alert: 'guardAlert', Hurt: 'guardHurt', Death: 'guardDeath',
        Shoot: 'guardShot', Stunned: 'guardStunned', Wake: 'guardWake', Recover: 'guardRecover',
        IdleIntervalMin: 5, IdleIntervalMax: 10, Volume: 0.95,
      },
      DeathParticles: { Color: { r: 120, g: 228, b: 255 }, Count: 60, Speed: 3.9, Size: 0.09, Life: 0.85, Radius: 0.34 },
      StunParticles: { Color: { r: 180, g: 242, b: 255 }, Count: 18, Speed: 2.5, Size: 0.08, Life: 0.45, Radius: 0.34 },
      Spawn: {
        Enabled: true,
        Structures: ['derelict_station'],
        MinPerStructure: 2, MaxPerStructure: 5, Patrols: 1, PatrolSpeed: 0.72,
        StructureRange: 24, MinPlayerDistance: 8, DespawnDistance: 110,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 5. Mining Borer (mining_borer)
// ---------------------------------------------------------------------------
function makeMiningBorer(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Recessed octagonal tunnel-drum core + segmented bevelled armor saddle shells + exposed cooling manifolds
    m.frustum('inner_borer_core', [0, 0, -0.38], [0, 0, 0.26], 0.23, 0.22, 8, MOB_TILES.DARK);
    m.chamferBox('upper_armor_saddle_f', -0.22, 0.12, -0.02, 0.22, 0.26, 0.24, 0.018, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('upper_armor_saddle_r', -0.22, 0.12, -0.34, 0.22, 0.26, -0.04, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.TRIM);
    m.chamferBox('lower_skid_hull', -0.21, -0.25, -0.34, 0.21, -0.12, 0.22, 0.018, MOB_TILES.CHASSIS);
    m.chamferBox('side_sponson_l', 0.19, -0.12, -0.28, 0.30, 0.12, 0.18, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.CHASSIS);
    m.chamferBox('side_sponson_r', -0.30, -0.12, -0.28, -0.19, 0.12, 0.18, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.CHASSIS);
    m.insetPanel('sponson_vent_l', '+x', -0.22, -0.07, 0.12, 0.07, 0.30, MOB_TILES.TRIM, MOB_TILES.VENT, 0.014, 0.014);
    m.insetPanel('sponson_vent_r', '-x', -0.22, -0.07, 0.12, 0.07, -0.30, MOB_TILES.TRIM, MOB_TILES.VENT, 0.014, 0.014);

    // Stepped rotary bore head collar + hazard warning ring + recessed laser bore-sight lens
    m.frustum('bore_gear_ring', [0, 0, 0.22], [0, 0, 0.33], 0.25, 0.23, 8, MOB_TILES.JOINT);
    m.frustum('bore_hazard_cone', [0, 0, 0.32], [0, 0, 0.42], 0.23, 0.16, 8, MOB_TILES.HAZARD, MOB_TILES.DARK);
    m.box('bore_optic_bezel', -0.09, -0.09, 0.42, 0.09, 0.09, 0.436, MOB_TILES.DARK);
    m.box('bore_optic_core', -0.072, -0.072, 0.433, 0.072, 0.072, 0.437, MOB_TILES.OPTIC);

    // Rear drive bulkhead + radiator fin bank + twin armored exhaust cones
    m.radiatorBank('aft_exhaust_fins', -0.16, 0.06, -0.44, 0.16, 0.20, -0.32, 5, 'z', MOB_TILES.VENT, MOB_TILES.DARK);
    m.chamferBox('drive_cone_l', 0.05, -0.10, -0.47, 0.21, 0.09, -0.36, 0.014, MOB_TILES.CHASSIS);
    m.chamferBox('drive_cone_r', -0.21, -0.10, -0.47, -0.05, 0.09, -0.36, 0.014, MOB_TILES.CHASSIS);

    if (mk2) {
      // Mk2 Deep-Core Shield Arches: 3 heavy bevelled tunnel-support ribs + dorsal crusher spine
      m.chamferBox('shield_rib_1', -0.31, 0.12, 0.05, 0.31, 0.31, 0.14, 0.014, MOB_TILES.CAUTION);
      m.chamferBox('shield_rib_2', -0.31, 0.12, -0.13, 0.31, 0.31, -0.04, 0.014, MOB_TILES.CAUTION);
      m.chamferBox('shield_rib_3', -0.31, 0.12, -0.31, 0.31, 0.31, -0.22, 0.014, MOB_TILES.CAUTION);
      m.chamferBox('crusher_spine', -0.09, 0.28, -0.34, 0.09, 0.35, 0.16, 0.012, MOB_TILES.ACCENT);
    } else {
      m.chamferBox('hopper_crest', -0.16, 0.24, -0.28, 0.16, 0.31, 0.12, 0.014, MOB_TILES.ACCENT);
      m.insetPanel('crest_hazard', '+y', -0.11, -0.22, 0.11, 0.06, 0.31, MOB_TILES.CHASSIS, MOB_TILES.CAUTION, 0.012, 0.012);
    }
    return m;
  };

  // Chunky hydraulic carbide rock-cutter jaw with ram piston, armored outer plate & 3 rotary carbide teeth
  const makeCutterJaw = (dx: number, dy: number): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    const upHint: [number, number, number] = Math.abs(dy) > 0.5 ? [1, 0, 0] : [0, 1, 0];
    m.chamferBox('jaw_knuckle', -0.06, -0.06, -0.045, 0.06, 0.06, 0.045, 0.01, MOB_TILES.JOINT);
    m.chamferBeam('jaw_carrier', [0, 0, 0], [-dx * 0.08, -dy * 0.08, 0.30], 0.125, 0.115, 0.068, 0.064, MOB_TILES.ARMOR, upHint);
    m.piston(
      'jaw_ram',
      [dx * 0.045, dy * 0.045, -0.02],
      [-dx * 0.01, -dy * 0.01, 0.20],
      0.022,
      MOB_TILES.DARK,
      MOB_TILES.ACTUATOR,
      MOB_TILES.JOINT,
    );
    for (const zt of [0.11, 0.19, 0.26]) {
      const f = zt / 0.30;
      m.chamferBeam(
        'carbide_tooth',
        [-dx * 0.08 * f, -dy * 0.08 * f, zt],
        [-dx * (0.08 * f + 0.055), -dy * (0.08 * f + 0.055), zt + 0.035],
        0.056,
        0.056,
        0.022,
        0.022,
        MOB_TILES.ACTUATOR,
        upHint,
      );
    }
    m.chamferBox(
      'jaw_hazard_cap',
      -dx * 0.03 - 0.048,
      -dy * 0.03 - 0.048,
      0.06,
      -dx * 0.03 + 0.048,
      -dy * 0.03 + 0.048,
      0.16,
      0.008,
      MOB_TILES.HAZARD,
    );
    return m;
  };

  // Chunky outrigger thruster pod with hydraulic deployment strut & armored nacelle
  const makeOutrigger = (side: 1 | -1): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    m.chamferBox('boom_hinge', -0.045, -0.05, -0.065, 0.045, 0.05, 0.065, 0.01, MOB_TILES.JOINT);
    m.chamferBeam('boom_arm', [0, 0, 0], [side * 0.15, -0.02, -0.03], 0.13, 0.09, 0.11, 0.08, MOB_TILES.CHASSIS);
    m.piston('boom_piston', [0, 0.055, -0.02], [side * 0.13, 0.04, -0.02], 0.02, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.chamferBox(
      'outrigger_nacelle',
      side > 0 ? 0.09 : -0.23,
      -0.085,
      -0.23,
      side > 0 ? 0.23 : -0.09,
      0.065,
      0.16,
      0.015,
      MOB_TILES.ARMOR,
      MOB_TILES.TRIM,
    );
    m.frustum('nacelle_nozzle', [side * 0.16, -0.01, -0.26], [side * 0.16, -0.01, -0.21], 0.048, 0.055, 8, MOB_TILES.THRUSTER);
    return m;
  };

  const slagPlow = new MobMeshBuilder()
    .chamferBox('plow_hinge', -0.15, -0.03, -0.03, 0.15, 0.03, 0.03, 0.008, MOB_TILES.JOINT)
    .chamferBeam('plow_dozer_blade', [0, 0, 0], [0, -0.10, 0.20], 0.30, 0.065, 0.24, 0.036, MOB_TILES.HAZARD)
    .chamferBox('plow_side_cheek_l', 0.11, -0.11, 0.04, 0.16, 0.0, 0.19, 0.008, MOB_TILES.ARMOR)
    .chamferBox('plow_side_cheek_r', -0.16, -0.11, 0.04, -0.11, 0.0, 0.19, 0.008, MOB_TILES.ARMOR);

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('bore_reticle', 'z', 1, 0.437, -0.062, 0.062, -0.062, 0.062, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('drive_l', 'z', -1, -0.471, 0.074, 0.186, -0.066, 0.066, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('drive_r', 'z', -1, -0.471, -0.186, -0.074, -0.066, 0.066, MOB_TILES.THRUSTER, 0.006);

  const parts: BuiltMobPart[] = [
    {
      slug: 'cutter_jaw_top',
      mesh: makeCutterJaw(0, 1),
      spec: { Pivot: v3(0, 0.18, 0.34), FoldedOffset: v3(0, -0.02, -0.06), FoldedRotation: v3(25, 0, 0), Sway: 5 },
    },
    {
      slug: 'cutter_jaw_bot',
      mesh: makeCutterJaw(0, -1),
      spec: { Pivot: v3(0, -0.18, 0.34), FoldedOffset: v3(0, 0.02, -0.06), FoldedRotation: v3(-25, 0, 0), Sway: 5 },
    },
    {
      slug: 'cutter_jaw_l',
      mesh: makeCutterJaw(1, 0),
      spec: { Pivot: v3(0.18, 0, 0.34), FoldedOffset: v3(-0.02, 0, -0.06), FoldedRotation: v3(0, -25, 0), Sway: 5 },
    },
    {
      slug: 'cutter_jaw_r',
      mesh: makeCutterJaw(-1, 0),
      spec: { Pivot: v3(-0.18, 0, 0.34), FoldedOffset: v3(0.02, 0, -0.06), FoldedRotation: v3(0, 25, 0), Sway: 5 },
    },
    {
      slug: 'outrigger_l',
      mesh: makeOutrigger(1),
      spec: { Pivot: v3(0.29, 0, -0.04), FoldedOffset: v3(-0.04, 0, 0), FoldedRotation: v3(0, 0, -24), Sway: 2 },
    },
    {
      slug: 'outrigger_r',
      mesh: makeOutrigger(-1),
      spec: { Pivot: v3(-0.29, 0, -0.04), FoldedOffset: v3(0.04, 0, 0), FoldedRotation: v3(0, 0, 24), Sway: 2 },
    },
    {
      slug: 'chute_flap_l',
      mesh: buildArmoredVanePart({ side: 1, spanX: 0.15, chordZ: 0.24, riseY: 0.08, plateTile: MOB_TILES.RIVET_PLATE, insetTile: MOB_TILES.CAUTION }),
      spec: { Pivot: v3(0.17, 0.24, -0.10), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(0, 0, -32), Sway: 2 },
    },
    {
      slug: 'chute_flap_r',
      mesh: buildArmoredVanePart({ side: -1, spanX: 0.15, chordZ: 0.24, riseY: 0.08, plateTile: MOB_TILES.RIVET_PLATE, insetTile: MOB_TILES.CAUTION }),
      spec: { Pivot: v3(-0.17, 0.24, -0.10), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(0, 0, 32), Sway: 2 },
    },
    {
      slug: 'survey_laser_mast',
      mesh: buildSensorMastPart(0.26, -0.05),
      spec: { Pivot: v3(0, 0.26, -0.28), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(70, 0, 0), Sway: 3 },
    },
    {
      slug: 'slag_plow',
      mesh: slagPlow,
      spec: { Pivot: v3(0, -0.23, 0.23), FoldedOffset: v3(0, 0.04, -0.06), FoldedRotation: v3(34, 0, 0), Sway: 2 },
    },
  ];

  return {
    id: 'mining_borer',
    name: 'Mining Borer',
    theme: {
      seed: 1105,
      style: 'mech',
      chassis: [72, 74, 78],
      armor: [116, 110, 96],
      trim: [146, 142, 130],
      dark: [32, 30, 30],
      joint: [152, 132, 82],
      accent: [236, 174, 34],
      hazard: [YEL, BLK],
      optic: [255, 132, 36],
      thruster: [98, 188, 255],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'titanium_panels', Probability: 65, MinCount: 1, MaxCount: 2 },
      { ID: 'broken_servo', Probability: 70, MinCount: 1, MaxCount: 2 },
      { ID: 'cobaltite_rock', Probability: 60, MinCount: 1, MaxCount: 3 },
      { ID: 'heavy_rock', Probability: 50, MinCount: 1, MaxCount: 2 },
      { ID: 'thulium_energy_cell', Probability: 15, MinCount: 1, MaxCount: 1 },
    ],
    mob: {
      Behaviour: 'guard',
      Animation: 'mechanical',
      Scale: 1.1,
      Radius: 0.45,
      Health: 115,
      MinDamage: 0,
      MaxDamage: 0,
      AttackRange: 1.8,
      AttackCooldown: 1.3,
      Speed: 2.5,
      ChaseSpeed: 4.3,
      FleeSpeed: 3.5,
      TurnSpeed: 7.5,
      SightRange: 26,
      FieldOfView: 150,
      HearingRange: 6,
      ForgetTime: 8,
      FleeChance: 0,
      DarkSightRange: 6,
      ReturnDistance: 1.5,
      Electronic: true,
      IgnoresGravity: true,
      HostileMobs: ['mineral_parasite', 'swarm_needle', 'swarm_egg'],
      Gun: {
        Projectile: 'p_railgun',
        BurstCount: 1, ShotInterval: 0.2, BurstCooldown: 2.2, HeatPerShot: 0.22,
        CoolRate: 0.14, OverheatTime: 3.2, Spread: 1.4, Lead: 0.9, Range: 28, AimCone: 10, MuzzleOffset: 0.62,
      },
      Combat: {
        MinRange: 5, PreferredRange: 10, MaxRange: 16, StrafeSpeed: 3.0, RepositionInterval: 1.5,
        ThreatRadius: 2.6, DodgeChance: 25, DodgeCooldown: 3.0, DodgeSpeed: 6.8, DodgeTime: 0.28,
        SearchTime: 13, StunDrift: 0.2, StunDamping: 0.4, WakeTime: 2.1, OpensDoors: true,
        AlertAlliesRange: 26, HearShotsRange: 28, HearBlocksRange: 7,
      },
      Beam: { Range: 16, Angle: 20, Intensity: 1.8, Offset: 0.5, DarkLevel: 0.3, Color: { r: 255, g: 214, b: 156 } },
      Glow: {
        DormantColor: { r: 90, g: 34, b: 10 },
        SearchColor: { r: 255, g: 164, b: 42 },
        AlertColor: { r: 255, g: 44, b: 16 },
        ThrusterColor: { r: 98, g: 188, b: 255 },
      },
      Sounds: {
        Idle: 'guardIdle', Alert: 'guardAlert', Hurt: 'guardHurt', Death: 'guardDeath',
        Shoot: 'guardShot', Stunned: 'guardStunned', Wake: 'guardWake', Recover: 'guardRecover',
        IdleIntervalMin: 5, IdleIntervalMax: 11, Volume: 1.0,
      },
      DeathParticles: { Color: { r: 255, g: 182, b: 58 }, Count: 75, Speed: 4.3, Size: 0.1, Life: 0.9, Radius: 0.38 },
      StunParticles: { Color: { r: 140, g: 220, b: 255 }, Count: 20, Speed: 2.6, Size: 0.08, Life: 0.48, Radius: 0.36 },
      Spawn: {
        Enabled: true,
        Structures: ['abandoned_outpost'],
        MinPerStructure: 2, MaxPerStructure: 5, Patrols: 1, PatrolSpeed: 0.68,
        StructureRange: 24, MinPlayerDistance: 8, DespawnDistance: 115,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 6. Arc Interceptor (arc_interceptor)
// ---------------------------------------------------------------------------
function makeArcInterceptor(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Recessed dark airframe spine + stepped chamfered stealth fuselage plates + intake scoops
    m.box('stealth_keel_frame', -0.15, -0.09, -0.43, 0.15, 0.08, 0.28, MOB_TILES.DARK);
    m.chamferBox('fuselage_aft_deck', -0.19, -0.07, -0.42, 0.19, 0.12, -0.06, 0.016, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
    m.chamferBox('fuselage_fore_deck', -0.17, -0.08, -0.05, 0.17, 0.11, 0.27, 0.016, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('intake_scoop_l', 0.14, -0.07, -0.24, 0.26, 0.07, 0.18, 0.014, MOB_TILES.RIVET_PLATE);
    m.chamferBox('intake_scoop_r', -0.26, -0.07, -0.24, -0.14, 0.07, 0.18, 0.014, MOB_TILES.RIVET_PLATE);
    m.insetPanel('intake_grille_l', '+z', 0.15, -0.05, 0.25, 0.05, 0.18, MOB_TILES.TRIM, MOB_TILES.VENT, 0.01, 0.014);
    m.insetPanel('intake_grille_r', '+z', -0.25, -0.05, -0.15, 0.05, 0.18, MOB_TILES.TRIM, MOB_TILES.VENT, 0.01, 0.014);

    // Bevelled angular nosecone + overhanging stealth brow + recessed chevron visor + tactical hazard badge
    m.chamferBeam('nose_prow', [0, -0.01, 0.25], [0, -0.01, 0.50], 0.28, 0.17, 0.17, 0.11, MOB_TILES.ARMOR);
    m.chamferBox('nose_brow_shield', -0.13, 0.03, 0.30, 0.13, 0.09, 0.512, 0.011, MOB_TILES.ACCENT);
    m.box('visor_chevron_frame', -0.11, -0.04, 0.50, 0.11, 0.04, 0.514, MOB_TILES.DARK);
    m.box('visor_chevron_lens', -0.095, -0.025, 0.511, 0.095, 0.025, 0.515, MOB_TILES.OPTIC);
    m.insetPanel('nose_caution_badge', '+y', -0.09, 0.28, 0.09, 0.44, 0.09, MOB_TILES.CHASSIS, MOB_TILES.CAUTION, 0.01, 0.01);

    // Dorsal radiator bank + twin chamfered afterburner shrouds
    m.radiatorBank('dorsal_cooler', -0.10, 0.08, -0.40, 0.10, 0.15, -0.22, 5, 'z', MOB_TILES.VENT, MOB_TILES.DARK);
    m.chamferBox('afterburner_cowl_l', 0.03, -0.07, -0.49, 0.17, 0.06, -0.41, 0.011, MOB_TILES.CHASSIS);
    m.chamferBox('afterburner_cowl_r', -0.17, -0.07, -0.49, -0.03, 0.06, -0.41, 0.011, MOB_TILES.CHASSIS);

    if (mk2) {
      // Mk2 EW Recon Refit: elevated octagonal AWACS rotodome on twin struts + twin extended tail booms
      m.chamferBeam('radome_pylon_l', [0.06, 0.11, -0.12], [0.05, 0.19, -0.14], 0.036, 0.05, 0.03, 0.04, MOB_TILES.CHASSIS);
      m.chamferBeam('radome_pylon_r', [-0.06, 0.11, -0.12], [-0.05, 0.19, -0.14], 0.036, 0.05, 0.03, 0.04, MOB_TILES.CHASSIS);
      m.frustum('ew_radome_disc', [0, 0.18, -0.14], [0, 0.24, -0.14], 0.20, 0.15, 8, MOB_TILES.ACCENT, MOB_TILES.TRIM);
      m.chamferBox('tail_boom_l', 0.17, -0.05, -0.49, 0.25, 0.08, -0.18, 0.012, MOB_TILES.ARMOR);
      m.chamferBox('tail_boom_r', -0.25, -0.05, -0.49, -0.17, 0.08, -0.18, 0.012, MOB_TILES.ARMOR);
    } else {
      m.chamferBox('spine_fairing', -0.08, 0.11, -0.22, 0.08, 0.16, 0.18, 0.012, MOB_TILES.ACCENT);
    }
    return m;
  };

  // Chunky variable-geometry swept interceptor wing with hydraulic sweep piston, layered panels & wingtip missile pylon
  const makeSweptWing = (side: 1 | -1): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    m.chamferBox('wing_glove_hinge', -0.045, -0.038, -0.09, 0.045, 0.04, 0.09, 0.01, MOB_TILES.JOINT);
    m.chamferBeam('wing_primary_spar', [0, 0, 0.04], [side * 0.35, 0.03, -0.20], 0.25, 0.058, 0.12, 0.034, MOB_TILES.ARMOR);
    m.chamferBeam('wing_leading_slat', [side * 0.04, 0.01, 0.12], [side * 0.33, 0.035, -0.12], 0.075, 0.045, 0.045, 0.028, MOB_TILES.ACCENT);
    m.piston('wing_sweep_ram', [0, -0.035, -0.06], [side * 0.20, 0.0, -0.14], 0.018, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.frustum('wingtip_pod', [side * 0.35, 0.025, -0.31], [side * 0.35, 0.025, -0.05], 0.034, 0.028, 6, MOB_TILES.CHASSIS, MOB_TILES.OPTIC);
    return m;
  };

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('chevron_visor', 'z', 1, 0.515, -0.085, 0.085, -0.018, 0.018, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('burner_l', 'z', -1, -0.491, 0.052, 0.138, -0.048, 0.038, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('burner_r', 'z', -1, -0.491, -0.138, -0.052, -0.048, 0.038, MOB_TILES.THRUSTER, 0.006);

  const parts: BuiltMobPart[] = [
    {
      slug: 'wing_blade_l',
      mesh: makeSweptWing(1),
      spec: { Pivot: v3(0.25, 0.02, -0.02), FoldedOffset: v3(-0.02, -0.02, 0), FoldedRotation: v3(0, 0, -55), Sway: 3 },
    },
    {
      slug: 'wing_blade_r',
      mesh: makeSweptWing(-1),
      spec: { Pivot: v3(-0.25, 0.02, -0.02), FoldedOffset: v3(0.02, -0.02, 0), FoldedRotation: v3(0, 0, 55), Sway: 3 },
    },
    {
      slug: 'canard_l',
      mesh: buildArmoredVanePart({ side: 1, spanX: 0.16, chordZ: 0.15, riseY: 0.03, plateTile: MOB_TILES.ACCENT, insetTile: MOB_TILES.TRIM }),
      spec: { Pivot: v3(0.16, 0.0, 0.25), FoldedOffset: v3(-0.02, 0, -0.03), FoldedRotation: v3(0, -35, -25), Sway: 2.5 },
    },
    {
      slug: 'canard_r',
      mesh: buildArmoredVanePart({ side: -1, spanX: 0.16, chordZ: 0.15, riseY: 0.03, plateTile: MOB_TILES.ACCENT, insetTile: MOB_TILES.TRIM }),
      spec: { Pivot: v3(-0.16, 0.0, 0.25), FoldedOffset: v3(0.02, 0, -0.03), FoldedRotation: v3(0, 35, 25), Sway: 2.5 },
    },
    {
      slug: 'pulse_gun_l',
      mesh: buildToolArmMesh({ side: 1, reachZ: 0.46, width: 0.12, dualBarrel: true, shieldTile: MOB_TILES.TRIM }),
      spec: { Pivot: v3(0.19, -0.08, 0.04), FoldedOffset: v3(-0.02, 0.02, -0.10), FoldedRotation: v3(18, 0, 0), Sway: 1.5 },
    },
    {
      slug: 'pulse_gun_r',
      mesh: buildToolArmMesh({ side: -1, reachZ: 0.46, width: 0.12, dualBarrel: true, shieldTile: MOB_TILES.TRIM }),
      spec: { Pivot: v3(-0.19, -0.08, 0.04), FoldedOffset: v3(0.02, 0.02, -0.10), FoldedRotation: v3(18, 0, 0), Sway: 1.5 },
    },
    {
      slug: 'vector_fin_l',
      mesh: buildArmoredVanePart({ side: 1, spanX: 0.14, chordZ: 0.18, riseY: 0.15, plateTile: MOB_TILES.ARMOR, insetTile: MOB_TILES.ACCENT }),
      spec: { Pivot: v3(0.13, 0.09, -0.36), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(0, 0, -42), Sway: 3 },
    },
    {
      slug: 'vector_fin_r',
      mesh: buildArmoredVanePart({ side: -1, spanX: 0.14, chordZ: 0.18, riseY: 0.15, plateTile: MOB_TILES.ARMOR, insetTile: MOB_TILES.ACCENT }),
      spec: { Pivot: v3(-0.13, 0.09, -0.36), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(0, 0, 42), Sway: 3 },
    },
    {
      slug: 'dorsal_transponder',
      mesh: buildSensorMastPart(0.22, -0.08),
      spec: { Pivot: v3(0, 0.13, -0.28), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(74, 0, 0), Sway: 3.5 },
    },
    {
      slug: 'docking_claw',
      mesh: buildHangingTetherMesh({ length: 0.40, driftX: 0, driftZ: -0.07, radius: 0.044, tipStyle: 'claw' }),
      spec: { Pivot: v3(0, -0.10, -0.04), FoldedOffset: v3(0, 0.07, 0), FoldedRotation: v3(85, 0, 0), Trigger: 'hang', Sway: 7 },
    },
  ];

  return {
    id: 'arc_interceptor',
    name: 'Arc Interceptor',
    theme: {
      seed: 1106,
      style: 'mech',
      chassis: [54, 60, 72],
      armor: [80, 92, 112],
      trim: [122, 136, 160],
      dark: [24, 26, 34],
      joint: [98, 112, 136],
      accent: [56, 152, 246],
      hazard: [[74, 168, 255], BLK],
      optic: [96, 212, 255],
      thruster: [112, 196, 255],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'aluminium_panels', Probability: 85, MinCount: 1, MaxCount: 2 },
      { ID: 'microchip', Probability: 55, MinCount: 1, MaxCount: 2 },
      { ID: 'damaged_circuit_board', Probability: 50, MinCount: 1, MaxCount: 2 },
      { ID: 'sensor_module', Probability: 40, MinCount: 1, MaxCount: 1 },
      { ID: 'old_data_drive', Probability: 25, MinCount: 1, MaxCount: 1 },
    ],
    mob: {
      Behaviour: 'guard',
      Animation: 'mechanical',
      Scale: 0.9,
      Radius: 0.36,
      Health: 60,
      MinDamage: 0,
      MaxDamage: 0,
      AttackRange: 1.5,
      AttackCooldown: 1.0,
      Speed: 3.8,
      ChaseSpeed: 6.4,
      FleeSpeed: 5.0,
      TurnSpeed: 12,
      SightRange: 30,
      FieldOfView: 170,
      HearingRange: 7,
      ForgetTime: 9,
      FleeChance: 0,
      DarkSightRange: 6,
      ReturnDistance: 1.5,
      Electronic: true,
      IgnoresGravity: true,
      HostileMobs: ['mineral_parasite', 'swarm_needle', 'swarm_egg'],
      Gun: {
        Projectile: 'p_smg',
        BurstCount: 5, ShotInterval: 0.08, BurstCooldown: 0.95, HeatPerShot: 0.06,
        CoolRate: 0.2, OverheatTime: 2.4, Spread: 3.4, Lead: 0.88, Range: 27, AimCone: 14, MuzzleOffset: 0.56,
      },
      Combat: {
        MinRange: 4, PreferredRange: 8, MaxRange: 14, StrafeSpeed: 4.8, RepositionInterval: 1.0,
        ThreatRadius: 2.6, DodgeChance: 60, DodgeCooldown: 1.9, DodgeSpeed: 9.4, DodgeTime: 0.3,
        SearchTime: 15, StunDrift: 0.5, StunDamping: 0.32, WakeTime: 1.5, OpensDoors: true,
        AlertAlliesRange: 30, HearShotsRange: 32, HearBlocksRange: 5,
      },
      Beam: { Range: 15, Angle: 20, Intensity: 1.6, Offset: 0.52, DarkLevel: 0.2, Color: { r: 196, g: 232, b: 255 } },
      Glow: {
        DormantColor: { r: 22, g: 44, b: 92 },
        SearchColor: { r: 84, g: 196, b: 255 },
        AlertColor: { r: 255, g: 36, b: 28 },
        ThrusterColor: { r: 112, g: 196, b: 255 },
      },
      Sounds: {
        Idle: 'guardIdle', Alert: 'guardAlert', Hurt: 'guardHurt', Death: 'guardDeath',
        Shoot: 'guardShot', Stunned: 'guardStunned', Wake: 'guardWake', Recover: 'guardRecover',
        IdleIntervalMin: 4, IdleIntervalMax: 8, Volume: 0.95,
      },
      DeathParticles: { Color: { r: 96, g: 196, b: 255 }, Count: 55, Speed: 4.4, Size: 0.08, Life: 0.8, Radius: 0.3 },
      StunParticles: { Color: { r: 156, g: 228, b: 255 }, Count: 16, Speed: 2.8, Size: 0.07, Life: 0.45, Radius: 0.3 },
      Spawn: {
        Enabled: true,
        Structures: ['derelict_station', 'abandoned_outpost'],
        MinPerStructure: 2, MaxPerStructure: 5, Patrols: 2, PatrolSpeed: 0.85,
        StructureRange: 24, MinPlayerDistance: 8, DespawnDistance: 115,
      },
    },
  };
}

export const GUARD_MOB_BLUEPRINTS: readonly MechMobBlueprint[] = [
  makeWeldingDrone(),
  makeSentryWalker(),
  makeCargoHaulerMech(),
  makeCryoWarden(),
  makeMiningBorer(),
  makeArcInterceptor(),
];
