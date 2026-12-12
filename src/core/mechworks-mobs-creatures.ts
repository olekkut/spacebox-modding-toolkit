// Six original Spacebox 0.1.6 creature, nest, and homing mobs for olekkut's MechWorks,
// built at Security-Guard-tier geometric and surface detail:
// layered chamfered carapace & salvage armor plates over ribbed sub-frames, recessed vents & bioluminescent nodes,
// hazard badges, hydraulic/sinew pistons, and chunky multi-segment clawed legs & serrated jaws.
// 7. maintenance_crawler (parasite / mechanical)
// 8. reactor_leech       (parasite / organic)
// 9. salvage_spider      (parasite / organic)
// 10. plasma_hound       (parasite / organic)
// 11. flux_brood_pod     (egg / pulse, anchored launcher)
// 12. hull_mite          (homing / mechanical, launched micro-cutter)
// Pure TypeScript: zero DOM / Three.js dependencies.

import type { RGB } from './gameset';
import {
  buildArmoredVanePart,
  buildCurvedMandibleMesh,
  buildJointedMechLeg,
  v3,
  type BuiltMobPart,
  type MechMobBlueprint,
} from './mechworks-mobs-defs';
import { MobMeshBuilder, type Vec3 } from './mechworks-mobs-mesh';
import { MOB_TILES } from './mechworks-mobs-tex';

const BLK: RGB = [24, 26, 30];
const YEL: RGB = [234, 184, 38];
const ORG: RGB = [242, 112, 28];
const GRN: RGB = [118, 248, 66];

// ---------------------------------------------------------------------------
// 7. Maintenance Crawler (maintenance_crawler) - parasite / mechanical
// ---------------------------------------------------------------------------
function makeMaintenanceCrawler(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Recessed dark crawler chassis frame + 3 segmented chamfered dorsal carapace shells + side leg-socket rails
    m.box('crawler_underframe', -0.19, -0.10, -0.34, 0.19, 0.06, 0.25, MOB_TILES.DARK);
    m.chamferBox('socket_rail_l', 0.18, -0.08, -0.30, 0.26, 0.05, 0.23, 0.013, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
    m.chamferBox('socket_rail_r', -0.26, -0.08, -0.30, -0.18, 0.05, 0.23, 0.013, MOB_TILES.CHASSIS, MOB_TILES.TRIM);
    m.chamferBox('dorsal_shell_fore', -0.20, 0.05, 0.03, 0.20, 0.15, 0.22, 0.016, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('dorsal_shell_mid', -0.21, 0.06, -0.16, 0.21, 0.16, 0.02, 0.016, MOB_TILES.RIVET_PLATE, MOB_TILES.TRIM);
    m.chamferBox('dorsal_shell_aft', -0.19, 0.05, -0.33, 0.19, 0.14, -0.17, 0.016, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.radiatorBank('aft_heatsink', -0.12, 0.04, -0.36, 0.12, 0.13, -0.24, 4, 'z', MOB_TILES.VENT, MOB_TILES.DARK);

    // Bevelled sensor head + armored brow hood + dual binocular optic bezels + hazard bumper plaque
    m.piston('head_neck_l', [0.10, 0.02, 0.19], [0.09, 0.03, 0.28], 0.018, MOB_TILES.CHASSIS, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.piston('head_neck_r', [-0.10, 0.02, 0.19], [-0.09, 0.03, 0.28], 0.018, MOB_TILES.CHASSIS, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.chamferBox('sensor_snout', -0.16, -0.08, 0.24, 0.16, 0.11, 0.40, 0.015, MOB_TILES.RIVET_PLATE, MOB_TILES.CHASSIS);
    m.chamferBox('snout_brow_hood', -0.17, 0.06, 0.26, 0.17, 0.13, 0.415, 0.012, MOB_TILES.ACCENT);
    m.box('optic_bezel', -0.12, -0.01, 0.40, 0.12, 0.07, 0.415, MOB_TILES.DARK);
    m.box('optic_lens_l', 0.02, 0.005, 0.412, 0.10, 0.055, 0.416, MOB_TILES.OPTIC);
    m.box('optic_lens_r', -0.10, 0.005, 0.412, -0.02, 0.055, 0.416, MOB_TILES.OPTIC);
    m.insetPanel('snout_hazard_badge', '+z', -0.13, -0.08, 0.13, -0.015, 0.40, MOB_TILES.CHASSIS, MOB_TILES.CAUTION, 0.01, 0.012);

    // Rear exhaust cowls
    m.chamferBox('rear_exhaust_l', 0.04, -0.07, -0.40, 0.16, 0.05, -0.32, 0.011, MOB_TILES.CHASSIS);
    m.chamferBox('rear_exhaust_r', -0.16, -0.07, -0.40, -0.04, 0.05, -0.32, 0.011, MOB_TILES.CHASSIS);

    if (mk2) {
      // Mk2 Diagnostic Pack: elevated octagonal telemetry turret + hazard side tool boxes
      m.frustum('diag_turret_ring', [0, 0.15, -0.06], [0, 0.26, -0.06], 0.16, 0.11, 8, MOB_TILES.ACCENT, MOB_TILES.TRIM);
      m.insetPanel('diag_optic_f', '+z', -0.07, 0.17, 0.07, 0.24, 0.06, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.01, 0.012);
      m.chamferBox('toolbox_l', 0.13, 0.13, -0.26, 0.23, 0.21, 0.04, 0.011, MOB_TILES.CAUTION);
      m.chamferBox('toolbox_r', -0.23, 0.13, -0.26, -0.13, 0.21, 0.04, 0.011, MOB_TILES.CAUTION);
    } else {
      m.chamferBox('utility_rack', -0.14, 0.15, -0.22, 0.14, 0.20, 0.10, 0.012, MOB_TILES.HAZARD);
    }
    return m;
  };

  // Chunky hydraulic wire-shear cutter claw with upper/lower opposing blades & actuator cylinder
  const makeShearClaw = (side: 1 | -1): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    m.chamferBox('shear_servo', -0.045, -0.045, -0.04, 0.045, 0.045, 0.04, 0.009, MOB_TILES.JOINT);
    m.chamferBeam('shear_housing', [0, 0, 0], [-side * 0.02, 0, 0.13], 0.095, 0.085, 0.08, 0.075, MOB_TILES.CHASSIS);
    m.piston('shear_ram', [side * 0.03, 0.035, -0.01], [0, 0.025, 0.14], 0.018, MOB_TILES.DARK, MOB_TILES.ACTUATOR, MOB_TILES.JOINT);
    m.chamferBeam('shear_blade_upper', [-side * 0.01, 0.02, 0.11], [-side * 0.06, 0.015, 0.29], 0.075, 0.045, 0.026, 0.022, MOB_TILES.ACTUATOR);
    m.chamferBeam('shear_blade_lower', [-side * 0.01, -0.025, 0.11], [-side * 0.04, -0.02, 0.26], 0.068, 0.042, 0.024, 0.02, MOB_TILES.HAZARD);
    return m;
  };

  const whipAntenna = new MobMeshBuilder()
    .chamferBox('whip_base', -0.04, -0.022, -0.04, 0.04, 0.03, 0.04, 0.008, MOB_TILES.JOINT)
    .chamferBeam('whip_lower', [0, 0.02, 0], [0, 0.14, -0.04], 0.048, 0.048, 0.032, 0.032, MOB_TILES.CHASSIS, [0, 0, 1])
    .chamferBeam('whip_upper', [0, 0.13, -0.04], [0, 0.24, -0.09], 0.028, 0.028, 0.016, 0.016, MOB_TILES.ACTUATOR, [0, 0, 1])
    .chamferBox('whip_beacon', -0.036, 0.22, -0.11, 0.036, 0.26, -0.07, 0.007, MOB_TILES.OPTIC);

  const cableReel = new MobMeshBuilder()
    .chamferBox('reel_yoke_l', 0.08, -0.055, -0.11, 0.115, 0.045, 0.02, 0.008, MOB_TILES.CHASSIS)
    .chamferBox('reel_yoke_r', -0.115, -0.055, -0.11, -0.08, 0.045, 0.02, 0.008, MOB_TILES.CHASSIS)
    .frustum('reel_spool', [-0.085, -0.01, -0.08], [0.085, -0.01, -0.08], 0.078, 0.078, 8, MOB_TILES.CABLE_RIB, MOB_TILES.JOINT)
    .chamferBox('reel_guard', -0.10, 0.04, -0.13, 0.10, 0.075, -0.02, 0.008, MOB_TILES.HAZARD);

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('lens_l', 'z', 1, 0.416, 0.028, 0.092, 0.012, 0.048, MOB_TILES.OPTIC, 0.006)
    .glowSlab('lens_r', 'z', 1, 0.416, -0.092, -0.028, 0.012, 0.048, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('vent_l', 'z', -1, -0.401, 0.062, 0.138, -0.048, 0.028, MOB_TILES.THRUSTER, 0.006)
    .glowSlab('vent_r', 'z', -1, -0.401, -0.138, -0.062, -0.048, 0.028, MOB_TILES.THRUSTER, 0.006);

  const legMesh = (side: 1 | -1, fwdBias: number) =>
    buildJointedMechLeg({
      side,
      femurOut: 0.15,
      femurUp: 0.06,
      femurFwd: fwdBias * 0.07,
      tibiaOut: 0.08,
      tibiaDown: 0.22,
      tibiaFwd: fwdBias * 0.06,
      footFwd: 0.075,
      footDown: 0.06,
      thick: 0.082,
      upperTile: MOB_TILES.ARMOR,
      lowerTile: MOB_TILES.RIVET_PLATE,
      clawTile: MOB_TILES.ACTUATOR,
      trimTile: MOB_TILES.HAZARD,
    });

  const parts: BuiltMobPart[] = [
    { slug: 'leg_fl', mesh: legMesh(1, 1), spec: { Pivot: v3(0.24, -0.04, 0.18), FoldedOffset: v3(-0.02, 0.04, 0), FoldedRotation: v3(0, 0, -42), Sway: 6 } },
    { slug: 'leg_fr', mesh: legMesh(-1, 1), spec: { Pivot: v3(-0.24, -0.04, 0.18), FoldedOffset: v3(0.02, 0.04, 0), FoldedRotation: v3(0, 0, 42), Sway: 6 } },
    { slug: 'leg_ml', mesh: legMesh(1, 0), spec: { Pivot: v3(0.24, -0.04, -0.03), FoldedOffset: v3(-0.02, 0.04, 0), FoldedRotation: v3(0, 0, -42), Sway: 6 } },
    { slug: 'leg_mr', mesh: legMesh(-1, 0), spec: { Pivot: v3(-0.24, -0.04, -0.03), FoldedOffset: v3(0.02, 0.04, 0), FoldedRotation: v3(0, 0, 42), Sway: 6 } },
    { slug: 'leg_rl', mesh: legMesh(1, -1), spec: { Pivot: v3(0.24, -0.04, -0.24), FoldedOffset: v3(-0.02, 0.04, 0), FoldedRotation: v3(0, 0, -42), Sway: 6 } },
    { slug: 'leg_rr', mesh: legMesh(-1, -1), spec: { Pivot: v3(-0.24, -0.04, -0.24), FoldedOffset: v3(0.02, 0.04, 0), FoldedRotation: v3(0, 0, 42), Sway: 6 } },
    { slug: 'shear_claw_l', mesh: makeShearClaw(1), spec: { Pivot: v3(0.11, -0.05, 0.38), FoldedOffset: v3(-0.02, 0, -0.06), FoldedRotation: v3(12, -24, 0), Sway: 4 } },
    { slug: 'shear_claw_r', mesh: makeShearClaw(-1), spec: { Pivot: v3(-0.11, -0.05, 0.38), FoldedOffset: v3(0.02, 0, -0.06), FoldedRotation: v3(12, 24, 0), Sway: 4 } },
    { slug: 'folding_whip_antenna', mesh: whipAntenna, spec: { Pivot: v3(0.08, 0.14, -0.20), FoldedOffset: v3(0, -0.02, 0), FoldedRotation: v3(74, 0, 0), Sway: 5 } },
    { slug: 'cable_reel_tail', mesh: cableReel, spec: { Pivot: v3(0, 0.02, -0.34), FoldedOffset: v3(0, 0.03, 0.04), FoldedRotation: v3(-35, 0, 0), Sway: 3 } },
  ];

  return {
    id: 'maintenance_crawler',
    name: 'Maintenance Crawler',
    theme: {
      seed: 1201,
      style: 'mech',
      chassis: [74, 96, 102],
      armor: [106, 138, 142],
      trim: [146, 166, 168],
      dark: [30, 38, 40],
      joint: [168, 136, 78],
      accent: [232, 164, 42],
      hazard: [YEL, BLK],
      optic: [92, 238, 212],
      thruster: [84, 196, 238],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'scrap_alloy', Probability: 95, MinCount: 1, MaxCount: 3 },
      { ID: 'broken_servo', Probability: 60, MinCount: 1, MaxCount: 2 },
      { ID: 'burnt_wiring_bundle', Probability: 50, MinCount: 1, MaxCount: 2 },
      { ID: 'damaged_circuit_board', Probability: 40, MinCount: 1, MaxCount: 1 },
      { ID: 'microchip', Probability: 25, MinCount: 1, MaxCount: 1 },
    ],
    mob: {
      Behaviour: 'parasite',
      Animation: 'mechanical',
      Scale: 0.85,
      Radius: 0.36,
      Health: 45,
      MinDamage: 8,
      MaxDamage: 18,
      AttackRange: 1.5,
      AttackCooldown: 1.0,
      Speed: 2.9,
      ChaseSpeed: 4.8,
      FleeSpeed: 5.2,
      TurnSpeed: 8,
      SightRange: 16,
      FieldOfView: 150,
      HearingRange: 5,
      ForgetTime: 5,
      FleeChance: 10,
      DarkSightRange: 4,
      WatchChance: 10,
      ReturnDistance: 6,
      EatTime: 8,
      FoodSearchRadius: 12,
      EdibleBlocks: [],
      BaitBlocks: ['ore_bait'],
      BaitRadius: 32,
      Electronic: true,
      IgnoresGravity: false,
      Glow: {
        DormantColor: { r: 24, g: 76, b: 68 },
        SearchColor: { r: 92, g: 238, b: 212 },
        AlertColor: { r: 255, g: 78, b: 28 },
        ThrusterColor: { r: 84, g: 196, b: 238 },
      },
      Sounds: {
        Idle: 'guardIdle', Alert: 'guardAlert', Bite: 'parasiteBite', Hurt: 'guardHurt',
        Death: 'guardDeath', Eat: 'parasiteEat', Stunned: 'guardStunned', Recover: 'guardRecover',
        IdleIntervalMin: 6, IdleIntervalMax: 14, Volume: 0.9,
      },
      DeathParticles: { Color: { r: 238, g: 176, b: 58 }, Count: 42, Speed: 3.2, Size: 0.08, Life: 0.8, Radius: 0.28 },
      StunParticles: { Color: { r: 124, g: 224, b: 255 }, Count: 14, Speed: 2.4, Size: 0.07, Life: 0.45, Radius: 0.28 },
      Spawn: {
        Enabled: true, MaxPerChunk: 1, MaxTotal: 18, MaxLightLevel: 2, RequiresNaturalBlocks: true,
        Interval: 5, Chance: 30, MinPlayerDistance: 16, MaxPlayerDistance: 48, DespawnDistance: 120,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 8. Reactor Leech (reactor_leech) - parasite / organic
// ---------------------------------------------------------------------------
function makeReactorLeech(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Bioluminescent ribbed inner body core + 4 overlapping bevelled segmented chitin-alloy dorsal & lateral plates
    m.frustum('inner_sinew_tube', [0, -0.02, -0.44], [0, 0, 0.27], 0.19, 0.21, 8, MOB_TILES.BIO_VEIN);
    m.frustum('oral_armored_hood', [0, 0, 0.14], [0, 0, 0.28], 0.26, 0.22, 8, MOB_TILES.CARAPACE, MOB_TILES.DARK);
    m.chamferBox('carapace_seg_1', -0.24, 0.04, 0.01, 0.24, 0.26, 0.17, 0.02, MOB_TILES.CARAPACE, MOB_TILES.ARMOR);
    m.chamferBox('carapace_seg_2', -0.26, 0.02, -0.15, 0.26, 0.27, 0.0, 0.02, MOB_TILES.CARAPACE, MOB_TILES.ARMOR);
    m.chamferBox('carapace_seg_3', -0.22, 0.0, -0.31, 0.22, 0.24, -0.16, 0.018, MOB_TILES.CARAPACE, MOB_TILES.ARMOR);
    m.chamferBox('tail_shield_4', -0.15, -0.05, -0.46, 0.15, 0.17, -0.32, 0.016, MOB_TILES.ARMOR);

    // Ventral suction-crawler plates + lateral reactor gill chambers + ocelli bezels
    m.chamferBox('ventral_foot_a', -0.18, -0.22, -0.06, 0.18, -0.10, 0.16, 0.014, MOB_TILES.CHASSIS);
    m.chamferBox('ventral_foot_b', -0.16, -0.21, -0.30, 0.16, -0.10, -0.08, 0.014, MOB_TILES.CHASSIS);
    m.radiatorBank('lateral_gills_l', 0.18, -0.08, -0.26, 0.28, 0.06, -0.04, 5, 'z', MOB_TILES.VENT, MOB_TILES.BIO_VEIN);
    m.radiatorBank('lateral_gills_r', -0.28, -0.08, -0.26, -0.18, 0.06, -0.04, 5, 'z', MOB_TILES.VENT, MOB_TILES.BIO_VEIN);
    m.box('ocelli_ring_top', -0.09, 0.18, 0.25, 0.09, 0.23, 0.282, MOB_TILES.OPTIC);
    m.box('ocelli_ring_l', 0.17, -0.06, 0.25, 0.22, 0.06, 0.282, MOB_TILES.OPTIC);
    m.box('ocelli_ring_r', -0.22, -0.06, 0.25, -0.17, 0.06, 0.282, MOB_TILES.OPTIC);

    if (mk2) {
      // Mk2 Uranium Crystal Outgrowths + salvaged fuel-rod collar
      m.chamferBeam('uranium_shard_a', [0.08, 0.24, 0.06], [0.18, 0.40, -0.04], 0.095, 0.095, 0.032, 0.032, MOB_TILES.OPTIC);
      m.chamferBeam('uranium_shard_b', [-0.08, 0.24, 0.0], [-0.17, 0.39, -0.10], 0.095, 0.095, 0.032, 0.032, MOB_TILES.OPTIC);
      m.chamferBeam('uranium_shard_c', [0, 0.25, -0.18], [0, 0.42, -0.28], 0.11, 0.11, 0.036, 0.036, MOB_TILES.ACCENT);
      m.chamferBox('salvage_collar', -0.26, -0.14, 0.06, 0.26, 0.12, 0.14, 0.012, MOB_TILES.HAZARD);
    } else {
      m.chamferBox('dorsal_ridge_a', -0.10, 0.25, 0.02, 0.10, 0.30, 0.15, 0.012, MOB_TILES.ACCENT);
      m.chamferBox('dorsal_ridge_b', -0.10, 0.26, -0.14, 0.10, 0.31, -0.01, 0.012, MOB_TILES.ACCENT);
    }
    return m;
  };

  const gillVane = (side: 1 | -1): MobMeshBuilder =>
    buildArmoredVanePart({
      side,
      spanX: 0.18,
      chordZ: 0.17,
      riseY: 0.04,
      plateTile: MOB_TILES.CARAPACE,
      insetTile: MOB_TILES.BIO_VEIN,
    });

  const dorsalSpine = (): MobMeshBuilder =>
    new MobMeshBuilder()
      .chamferBox('spine_socket', -0.055, -0.03, -0.055, 0.055, 0.03, 0.055, 0.009, MOB_TILES.JOINT)
      .chamferBeam('spine_carapace', [0, 0, 0], [0, 0.14, -0.08], 0.10, 0.11, 0.06, 0.07, MOB_TILES.CARAPACE, [0, 0, 1])
      .chamferBeam('spine_tip', [0, 0.13, -0.07], [0, 0.24, -0.16], 0.058, 0.065, 0.02, 0.022, MOB_TILES.ACCENT, [0, 0, 1])
      .piston('spine_sinew', [0, 0.01, -0.05], [0, 0.14, -0.11], 0.016, MOB_TILES.DARK, MOB_TILES.BIO_VEIN, MOB_TILES.JOINT);

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('ocelli_top', 'z', 1, 0.282, -0.076, 0.076, 0.188, 0.222, MOB_TILES.OPTIC, 0.006)
    .glowSlab('ocelli_l', 'z', 1, 0.282, 0.178, 0.212, -0.048, 0.048, MOB_TILES.OPTIC, 0.006)
    .glowSlab('ocelli_r', 'z', 1, 0.282, -0.212, -0.178, -0.048, 0.048, MOB_TILES.OPTIC, 0.006);

  const mandibleSlugs = ['mandible_top', 'mandible_ur', 'mandible_lr', 'mandible_bot', 'mandible_ll', 'mandible_ul'] as const;
  const ringR = 0.205;
  const mandibleParts: BuiltMobPart[] = mandibleSlugs.map((slug, idx) => {
    const degZ = idx * 60;
    const rad = (degZ * Math.PI) / 180;
    const px = Math.round(-Math.sin(rad) * ringR * 10000) / 10000;
    const py = Math.round(Math.cos(rad) * ringR * 10000) / 10000;
    const isLong = idx % 2 === 0;
    return {
      slug,
      mesh: buildCurvedMandibleMesh({
        length: isLong ? 0.36 : 0.30,
        arcUp: 0.068,
        baseW: 0.098,
        tile: MOB_TILES.CARAPACE,
        tipTile: MOB_TILES.ACCENT,
      }),
      spec: {
        Pivot: v3(px, py, 0.26),
        Rotation: v3(0, 0, degZ),
        Trigger: 'grip',
        OpenRotation: v3(-38, 0, 0),
        ClosedRotation: v3(20, 0, 0),
        Sway: 7,
      },
    };
  });

  const parts: BuiltMobPart[] = [
    ...mandibleParts,
    { slug: 'gill_vane_l', mesh: gillVane(1), spec: { Pivot: v3(0.26, 0.0, 0.02), Trigger: 'grip', OpenRotation: v3(0, 24, 0), ClosedRotation: v3(0, -10, 0), Sway: 8 } },
    { slug: 'gill_vane_r', mesh: gillVane(-1), spec: { Pivot: v3(-0.26, 0.0, 0.02), Trigger: 'grip', OpenRotation: v3(0, -24, 0), ClosedRotation: v3(0, 10, 0), Sway: 8 } },
    { slug: 'dorsal_spine_front', mesh: dorsalSpine(), spec: { Pivot: v3(0, 0.25, 0.04), Trigger: 'grip', OpenRotation: v3(-20, 0, 0), ClosedRotation: v3(12, 0, 0), Sway: 5 } },
    { slug: 'dorsal_spine_rear', mesh: dorsalSpine(), spec: { Pivot: v3(0, 0.22, -0.18), Trigger: 'grip', OpenRotation: v3(-22, 0, 0), ClosedRotation: v3(14, 0, 0), Sway: 5 } },
  ];

  return {
    id: 'reactor_leech',
    name: 'Reactor Leech',
    theme: {
      seed: 1202,
      style: 'organic',
      chassis: [42, 48, 44],
      armor: [66, 80, 62],
      trim: [92, 112, 86],
      dark: [22, 26, 22],
      joint: [76, 96, 68],
      accent: [144, 236, 62],
      hazard: [GRN, BLK],
      optic: [132, 255, 68],
      thruster: [110, 244, 86],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    parts,
    loot: [
      { ID: 'glowing_gland', Probability: 70, MinCount: 1, MaxCount: 2 },
      { ID: 'digestive_sac', Probability: 55, MinCount: 1, MaxCount: 2 },
      { ID: 'uranium_rods', Probability: 20, MinCount: 1, MaxCount: 1 },
      { ID: 'cobaltite_rock', Probability: 45, MinCount: 1, MaxCount: 2 },
      { ID: 'cracked_power_cell', Probability: 35, MinCount: 1, MaxCount: 1 },
    ],
    mob: {
      Behaviour: 'parasite',
      Animation: 'organic',
      Scale: 0.95,
      Radius: 0.38,
      Health: 55,
      MinDamage: 12,
      MaxDamage: 26,
      AttackRange: 1.6,
      AttackCooldown: 1.15,
      Speed: 2.6,
      ChaseSpeed: 4.6,
      FleeSpeed: 5.2,
      TurnSpeed: 6.5,
      SightRange: 15,
      FieldOfView: 150,
      HearingRange: 5,
      ForgetTime: 5,
      FleeChance: 8,
      DarkSightRange: 5,
      WatchChance: 12,
      ReturnDistance: 6,
      EatTime: 9,
      FoodSearchRadius: 14,
      EdibleBlocks: [],
      BaitBlocks: ['ore_bait'],
      BaitRadius: 36,
      IgnoresGravity: false,
      Glow: {
        DormantColor: { r: 28, g: 76, b: 18 },
        SearchColor: { r: 120, g: 242, b: 56 },
        AlertColor: { r: 186, g: 255, b: 48 },
      },
      Sounds: {
        Idle: 'parasiteIdle', Alert: 'parasiteAlert', Bite: 'parasiteBite',
        Hurt: 'parasiteHurt', Death: 'parasiteDeath', Eat: 'parasiteEat',
        IdleIntervalMin: 6, IdleIntervalMax: 15, Volume: 1.0,
      },
      DeathParticles: { Color: { r: 128, g: 245, b: 64 }, Count: 50, Speed: 3.0, Size: 0.11, Life: 0.9, Radius: 0.3 },
      Spawn: {
        Enabled: true, MaxPerChunk: 1, MaxTotal: 20, MaxLightLevel: 3, RequiresNaturalBlocks: true,
        Interval: 5, Chance: 32, MinPlayerDistance: 16, MaxPlayerDistance: 48, DespawnDistance: 128,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 9. Salvage Spider (salvage_spider) - parasite / organic
// ---------------------------------------------------------------------------
function makeSalvageSpider(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Chitin cephalothorax core + overlapping bolted scrap-armor plates + leg-coxae manifold
    m.chamferBox('thorax_subframe', -0.20, -0.11, -0.08, 0.20, 0.11, 0.27, 0.016, MOB_TILES.DARK);
    m.chamferBox('coxae_manifold_l', 0.16, -0.09, -0.12, 0.24, 0.05, 0.22, 0.013, MOB_TILES.CHASSIS);
    m.chamferBox('coxae_manifold_r', -0.24, -0.09, -0.12, -0.16, 0.05, 0.22, 0.013, MOB_TILES.CHASSIS);
    m.chamferBox('thorax_scrap_hood', -0.19, 0.07, -0.04, 0.19, 0.18, 0.27, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.ARMOR);

    // Armored head brow + 8-lens asymmetrical eye plate + front salvage caution shield
    m.chamferBox('head_skull', -0.17, -0.07, 0.25, 0.17, 0.12, 0.39, 0.016, MOB_TILES.CARAPACE, MOB_TILES.TRIM);
    m.chamferBox('head_visor_brow', -0.18, 0.08, 0.27, 0.18, 0.15, 0.41, 0.012, MOB_TILES.HAZARD);
    m.box('eye_cluster_plate', -0.13, -0.01, 0.39, 0.13, 0.08, 0.405, MOB_TILES.DARK);
    m.box('eye_cluster_optics', -0.11, 0.005, 0.402, 0.11, 0.065, 0.406, MOB_TILES.OPTIC);

    // Bulbous biomechanical abdomen armored with layered salvaged hull plates & vents
    m.frustum('abdomen_sac', [0, 0.02, -0.45], [0, 0.0, -0.06], 0.21, 0.26, 8, MOB_TILES.BIO_VEIN, MOB_TILES.CARAPACE);
    m.chamferBox('hull_plate_ul', 0.03, 0.11, -0.40, 0.25, 0.24, -0.09, 0.018, MOB_TILES.RIVET_PLATE, MOB_TILES.TRIM);
    m.chamferBox('hull_plate_ur', -0.25, 0.10, -0.39, -0.03, 0.23, -0.10, 0.018, MOB_TILES.HAZARD, MOB_TILES.CHASSIS);
    m.insetPanel('abdomen_vent_l', '+x', -0.36, -0.04, -0.14, 0.09, 0.25, MOB_TILES.CHASSIS, MOB_TILES.VENT, 0.012, 0.014);
    m.insetPanel('abdomen_vent_r', '-x', -0.36, -0.04, -0.14, 0.09, -0.25, MOB_TILES.CHASSIS, MOB_TILES.VENT, 0.012, 0.014);

    if (mk2) {
      // Mk2 Cracked Emergency Beacon Core fused into dorsal scrap cradle
      m.chamferBox('beacon_cradle', -0.26, 0.18, -0.30, 0.26, 0.25, -0.16, 0.012, MOB_TILES.CAUTION);
      m.frustum('beacon_core_drum', [0, 0.22, -0.28], [0, 0.36, -0.20], 0.14, 0.09, 8, MOB_TILES.ACCENT, MOB_TILES.OPTIC);
    } else {
      m.chamferBox('dorsal_scrap_keel', -0.09, 0.22, -0.42, 0.09, 0.29, -0.11, 0.014, MOB_TILES.ARMOR);
    }
    return m;
  };

  const makeArachnidLeg = (side: 1 | -1, fwdBias: number): MobMeshBuilder =>
    buildJointedMechLeg({
      side,
      femurOut: 0.19,
      femurUp: 0.14,
      femurFwd: fwdBias * 0.09,
      tibiaOut: 0.10,
      tibiaDown: 0.32,
      tibiaFwd: fwdBias * 0.08,
      footFwd: 0.075,
      footDown: 0.075,
      thick: 0.09,
      upperTile: MOB_TILES.CARAPACE,
      lowerTile: MOB_TILES.RIVET_PLATE,
      clawTile: MOB_TILES.ACCENT,
      trimTile: MOB_TILES.HAZARD,
    });

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('spider_eyes_u', 'z', 1, 0.406, -0.095, 0.095, 0.038, 0.058, MOB_TILES.OPTIC, 0.006)
    .glowSlab('spider_eyes_l', 'z', 1, 0.406, 0.035, 0.085, 0.01, 0.028, MOB_TILES.OPTIC, 0.006)
    .glowSlab('spider_eyes_r', 'z', 1, 0.406, -0.085, -0.035, 0.01, 0.028, MOB_TILES.OPTIC, 0.006);

  const parts: BuiltMobPart[] = [
    { slug: 'leg_fl', mesh: makeArachnidLeg(1, 1), spec: { Pivot: v3(0.21, -0.04, 0.18), Trigger: 'grip', OpenRotation: v3(0, 0, 18), ClosedRotation: v3(0, 0, -14), Sway: 8 } },
    { slug: 'leg_fr', mesh: makeArachnidLeg(-1, 1), spec: { Pivot: v3(-0.21, -0.04, 0.18), Trigger: 'grip', OpenRotation: v3(0, 0, -18), ClosedRotation: v3(0, 0, 14), Sway: 8 } },
    { slug: 'leg_ml', mesh: makeArachnidLeg(1, 0), spec: { Pivot: v3(0.22, -0.04, 0.04), Trigger: 'grip', OpenRotation: v3(0, 0, 18), ClosedRotation: v3(0, 0, -14), Sway: 8 } },
    { slug: 'leg_mr', mesh: makeArachnidLeg(-1, 0), spec: { Pivot: v3(-0.22, -0.04, 0.04), Trigger: 'grip', OpenRotation: v3(0, 0, -18), ClosedRotation: v3(0, 0, 14), Sway: 8 } },
    { slug: 'leg_rl', mesh: makeArachnidLeg(1, -1), spec: { Pivot: v3(0.21, -0.04, -0.10), Trigger: 'grip', OpenRotation: v3(0, 0, 18), ClosedRotation: v3(0, 0, -14), Sway: 8 } },
    { slug: 'leg_rr', mesh: makeArachnidLeg(-1, -1), spec: { Pivot: v3(-0.21, -0.04, -0.10), Trigger: 'grip', OpenRotation: v3(0, 0, -18), ClosedRotation: v3(0, 0, 14), Sway: 8 } },
    {
      slug: 'fang_l',
      mesh: buildCurvedMandibleMesh({ length: 0.30, arcUp: 0.025, arcIn: -0.065, baseW: 0.102, tile: MOB_TILES.RIVET_PLATE, tipTile: MOB_TILES.ACCENT }),
      spec: { Pivot: v3(0.09, -0.04, 0.37), Trigger: 'grip', OpenRotation: v3(0, 32, 0), ClosedRotation: v3(0, -16, 0), Sway: 5 },
    },
    {
      slug: 'fang_r',
      mesh: buildCurvedMandibleMesh({ length: 0.30, arcUp: 0.025, arcIn: 0.065, baseW: 0.102, tile: MOB_TILES.RIVET_PLATE, tipTile: MOB_TILES.ACCENT }),
      spec: { Pivot: v3(-0.09, -0.04, 0.37), Trigger: 'grip', OpenRotation: v3(0, -32, 0), ClosedRotation: v3(0, 16, 0), Sway: 5 },
    },
    {
      slug: 'pedipalp_l',
      mesh: buildCurvedMandibleMesh({ length: 0.26, arcUp: 0.08, arcIn: -0.02, baseW: 0.078, tile: MOB_TILES.CARAPACE, tipTile: MOB_TILES.OPTIC }),
      spec: { Pivot: v3(0.15, 0.01, 0.34), Trigger: 'grip', OpenRotation: v3(-28, 12, 0), ClosedRotation: v3(15, -8, 0), Sway: 9 },
    },
    {
      slug: 'pedipalp_r',
      mesh: buildCurvedMandibleMesh({ length: 0.26, arcUp: 0.08, arcIn: 0.02, baseW: 0.078, tile: MOB_TILES.CARAPACE, tipTile: MOB_TILES.OPTIC }),
      spec: { Pivot: v3(-0.15, 0.01, 0.34), Trigger: 'grip', OpenRotation: v3(-28, -12, 0), ClosedRotation: v3(15, 8, 0), Sway: 9 },
    },
  ];

  return {
    id: 'salvage_spider',
    name: 'Salvage Spider',
    theme: {
      seed: 1203,
      style: 'hybrid',
      chassis: [88, 72, 60],
      armor: [138, 98, 70],
      trim: [126, 122, 118],
      dark: [32, 26, 24],
      joint: [108, 86, 70],
      accent: [236, 134, 42],
      hazard: [ORG, BLK],
      optic: [255, 92, 38],
      thruster: [255, 138, 48],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    parts,
    loot: [
      { ID: 'scrap_alloy', Probability: 90, MinCount: 1, MaxCount: 3 },
      { ID: 'bent_hull_plate', Probability: 60, MinCount: 1, MaxCount: 2 },
      { ID: 'parasite_claw', Probability: 45, MinCount: 1, MaxCount: 2 },
      { ID: 'polymer_fiber', Probability: 40, MinCount: 1, MaxCount: 2 },
      { ID: 'damaged_circuit_board', Probability: 30, MinCount: 1, MaxCount: 1 },
    ],
    mob: {
      Behaviour: 'parasite',
      Animation: 'organic',
      Scale: 1.0,
      Radius: 0.4,
      Health: 65,
      MinDamage: 12,
      MaxDamage: 24,
      AttackRange: 1.65,
      AttackCooldown: 1.1,
      Speed: 3.1,
      ChaseSpeed: 5.0,
      FleeSpeed: 5.6,
      TurnSpeed: 7.5,
      SightRange: 16,
      FieldOfView: 160,
      HearingRange: 5,
      ForgetTime: 5,
      FleeChance: 8,
      DarkSightRange: 5,
      WatchChance: 15,
      ReturnDistance: 7,
      EatTime: 8,
      FoodSearchRadius: 14,
      EdibleBlocks: [],
      BaitBlocks: ['ore_bait'],
      BaitRadius: 32,
      IgnoresGravity: false,
      Glow: {
        DormantColor: { r: 78, g: 24, b: 12 },
        SearchColor: { r: 255, g: 128, b: 36 },
        AlertColor: { r: 255, g: 36, b: 18 },
      },
      Sounds: {
        Idle: 'parasiteIdle', Alert: 'parasiteAlert', Bite: 'parasiteBite',
        Hurt: 'parasiteHurt', Death: 'parasiteDeath', Eat: 'parasiteEat',
        IdleIntervalMin: 6, IdleIntervalMax: 15, Volume: 1.0,
      },
      DeathParticles: { Color: { r: 214, g: 118, b: 54 }, Count: 52, Speed: 3.2, Size: 0.11, Life: 0.9, Radius: 0.32 },
      Spawn: {
        Enabled: true, MaxPerChunk: 1, MaxTotal: 20, MaxLightLevel: 4, RequiresNaturalBlocks: true,
        Interval: 5, Chance: 32, MinPlayerDistance: 16, MaxPlayerDistance: 48, DespawnDistance: 128,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 10. Plasma Hound (plasma_hound) - parasite / organic
// ---------------------------------------------------------------------------
function makePlasmaHound(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Glowing plasma rib-cage core + layered chamfered pectoral, shoulder, spine & haunch armor plates
    m.chamferBeam('plasma_spine_core', [0, -0.02, -0.40], [0, 0.02, 0.24], 0.24, 0.22, 0.30, 0.26, MOB_TILES.BIO_VEIN);
    m.chamferBox('pectoral_armor', -0.22, -0.11, 0.02, 0.22, 0.18, 0.26, 0.02, MOB_TILES.CARAPACE, MOB_TILES.ARMOR);
    m.chamferBox('shoulder_blade_l', 0.17, -0.04, 0.04, 0.26, 0.20, 0.25, 0.015, MOB_TILES.ARMOR);
    m.chamferBox('shoulder_blade_r', -0.26, -0.04, 0.04, -0.17, 0.20, 0.25, 0.015, MOB_TILES.ARMOR);
    m.radiatorBank('rib_vents_l', 0.14, -0.10, -0.18, 0.22, 0.10, 0.02, 4, 'z', MOB_TILES.VENT, MOB_TILES.BIO_VEIN);
    m.radiatorBank('rib_vents_r', -0.22, -0.10, -0.18, -0.14, 0.10, 0.02, 4, 'z', MOB_TILES.VENT, MOB_TILES.BIO_VEIN);
    m.chamferBox('pelvis_saddle', -0.19, -0.09, -0.40, 0.19, 0.15, -0.17, 0.018, MOB_TILES.CARAPACE, MOB_TILES.CHASSIS);
    m.chamferBeam('tail_seg_1', [0, 0.08, -0.38], [0, 0.16, -0.48], 0.13, 0.12, 0.09, 0.09, MOB_TILES.ARMOR);
    m.chamferBeam('tail_stinger', [0, 0.15, -0.47], [0, 0.22, -0.56], 0.085, 0.085, 0.032, 0.032, MOB_TILES.ACCENT);

    // Armored predator skull + overhanging crest + fierce twin visor slits + belly plasma core
    m.chamferBox('skull_crown', -0.17, 0.02, 0.23, 0.17, 0.19, 0.43, 0.018, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('skull_crest', -0.10, 0.16, 0.24, 0.10, 0.23, 0.44, 0.012, MOB_TILES.ACCENT);
    m.box('visor_brow', -0.14, 0.06, 0.43, 0.14, 0.14, 0.445, MOB_TILES.DARK);
    m.box('visor_slit_l', 0.02, 0.08, 0.442, 0.125, 0.12, 0.446, MOB_TILES.OPTIC);
    m.box('visor_slit_r', -0.125, 0.08, 0.442, -0.02, 0.12, 0.446, MOB_TILES.OPTIC);
    m.chamferBox('belly_plasma_core', -0.13, -0.16, -0.11, 0.13, -0.11, 0.15, 0.012, MOB_TILES.BIO_VEIN);

    if (mk2) {
      // Mk2 Triple Dorsal Capacitor Coils + hazard collar harness
      m.frustum('dorsal_coil_1', [0, 0.18, 0.12], [0, 0.32, 0.08], 0.10, 0.068, 8, MOB_TILES.OPTIC, MOB_TILES.JOINT);
      m.frustum('dorsal_coil_2', [0, 0.17, -0.06], [0, 0.30, -0.10], 0.092, 0.062, 8, MOB_TILES.OPTIC, MOB_TILES.JOINT);
      m.frustum('dorsal_coil_3', [0, 0.15, -0.24], [0, 0.27, -0.28], 0.082, 0.056, 8, MOB_TILES.ACCENT, MOB_TILES.JOINT);
      m.chamferBox('collar_harness', -0.24, -0.08, 0.16, 0.24, 0.21, 0.24, 0.012, MOB_TILES.HAZARD);
    } else {
      m.chamferBox('spine_blade_a', -0.07, 0.18, 0.02, 0.07, 0.25, 0.20, 0.012, MOB_TILES.ACCENT);
      m.chamferBox('spine_blade_b', -0.07, 0.15, -0.34, 0.07, 0.22, -0.02, 0.012, MOB_TILES.ACCENT);
    }
    return m;
  };

  const makeStalkerLimb = (side: 1 | -1, front: boolean): MobMeshBuilder =>
    buildJointedMechLeg({
      side,
      femurOut: 0.13,
      femurUp: 0.05,
      femurFwd: front ? 0.08 : -0.10,
      tibiaOut: 0.05,
      tibiaDown: 0.29,
      tibiaFwd: front ? 0.09 : -0.05,
      footFwd: 0.115,
      footDown: 0.07,
      thick: 0.096,
      upperTile: MOB_TILES.CARAPACE,
      lowerTile: MOB_TILES.ARMOR,
      clawTile: MOB_TILES.ACCENT,
      trimTile: MOB_TILES.HAZARD,
    });

  // Chunky armored thermal maw jaw with overlapping snout armor, plasma palate & 4 fangs
  const makeSplitJaw = (upper: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    const sy = upper ? 1 : -1;
    m.chamferBox('jaw_hinge', -0.11, -0.032, -0.035, 0.11, 0.032, 0.035, 0.009, MOB_TILES.JOINT);
    m.chamferBeam('jaw_plate', [0, sy * 0.015, 0], [0, sy * 0.025, 0.25], 0.24, 0.085, 0.16, 0.058, MOB_TILES.ARMOR);
    m.box('jaw_plasma_palate', -0.07, -sy * 0.018, 0.04, 0.07, sy * 0.008, 0.20, MOB_TILES.OPTIC);
    for (const [fx, fz] of [[0.06, 0.14], [-0.06, 0.14], [0.045, 0.21], [-0.045, 0.21]] as const) {
      m.chamferBeam('jaw_fang', [fx, 0, fz], [fx * 0.9, -sy * 0.062, fz + 0.028], 0.038, 0.038, 0.016, 0.016, MOB_TILES.ACCENT);
    }
    return m;
  };

  const makeVentFrill = (side: 1 | -1): MobMeshBuilder =>
    buildArmoredVanePart({
      side,
      spanX: 0.18,
      chordZ: 0.18,
      riseY: 0.11,
      plateTile: MOB_TILES.CARAPACE,
      insetTile: MOB_TILES.BIO_VEIN,
    });

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('hound_eye_l', 'z', 1, 0.446, 0.028, 0.118, 0.086, 0.114, MOB_TILES.OPTIC, 0.006)
    .glowSlab('hound_eye_r', 'z', 1, 0.446, -0.118, -0.028, 0.086, 0.114, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('rib_core_glow', 'y', -1, -0.161, -0.095, 0.095, -0.075, 0.115, MOB_TILES.THRUSTER, 0.006);

  const parts: BuiltMobPart[] = [
    { slug: 'limb_fl', mesh: makeStalkerLimb(1, true), spec: { Pivot: v3(0.21, -0.06, 0.16), Trigger: 'grip', OpenRotation: v3(-24, 0, 0), ClosedRotation: v3(18, 0, 0), Sway: 6 } },
    { slug: 'limb_fr', mesh: makeStalkerLimb(-1, true), spec: { Pivot: v3(-0.21, -0.06, 0.16), Trigger: 'grip', OpenRotation: v3(-24, 0, 0), ClosedRotation: v3(18, 0, 0), Sway: 6 } },
    { slug: 'limb_rl', mesh: makeStalkerLimb(1, false), spec: { Pivot: v3(0.19, -0.06, -0.26), Trigger: 'grip', OpenRotation: v3(22, 0, 0), ClosedRotation: v3(-16, 0, 0), Sway: 6 } },
    { slug: 'limb_rr', mesh: makeStalkerLimb(-1, false), spec: { Pivot: v3(-0.19, -0.06, -0.26), Trigger: 'grip', OpenRotation: v3(22, 0, 0), ClosedRotation: v3(-16, 0, 0), Sway: 6 } },
    { slug: 'upper_jaw', mesh: makeSplitJaw(true), spec: { Pivot: v3(0, 0.03, 0.36), Trigger: 'grip', OpenRotation: v3(-32, 0, 0), ClosedRotation: v3(10, 0, 0), Sway: 4 } },
    { slug: 'lower_jaw', mesh: makeSplitJaw(false), spec: { Pivot: v3(0, -0.04, 0.34), Trigger: 'grip', OpenRotation: v3(36, 0, 0), ClosedRotation: v3(-12, 0, 0), Sway: 4 } },
    {
      slug: 'cheek_mandible_l',
      mesh: buildCurvedMandibleMesh({ length: 0.27, arcUp: 0.02, arcIn: -0.055, baseW: 0.086, tile: MOB_TILES.CARAPACE, tipTile: MOB_TILES.OPTIC }),
      spec: { Pivot: v3(0.15, -0.01, 0.34), Trigger: 'grip', OpenRotation: v3(0, 28, 0), ClosedRotation: v3(0, -12, 0), Sway: 6 },
    },
    {
      slug: 'cheek_mandible_r',
      mesh: buildCurvedMandibleMesh({ length: 0.27, arcUp: 0.02, arcIn: 0.055, baseW: 0.086, tile: MOB_TILES.CARAPACE, tipTile: MOB_TILES.OPTIC }),
      spec: { Pivot: v3(-0.15, -0.01, 0.34), Trigger: 'grip', OpenRotation: v3(0, -28, 0), ClosedRotation: v3(0, 12, 0), Sway: 6 },
    },
    { slug: 'vent_frill_l', mesh: makeVentFrill(1), spec: { Pivot: v3(0.21, 0.13, 0.12), Trigger: 'grip', OpenRotation: v3(0, 22, 16), ClosedRotation: v3(0, -8, -10), Sway: 7 } },
    { slug: 'vent_frill_r', mesh: makeVentFrill(-1), spec: { Pivot: v3(-0.21, 0.13, 0.12), Trigger: 'grip', OpenRotation: v3(0, -22, -16), ClosedRotation: v3(0, 8, 10), Sway: 7 } },
  ];

  return {
    id: 'plasma_hound',
    name: 'Plasma Hound',
    theme: {
      seed: 1204,
      style: 'hybrid',
      chassis: [48, 38, 62],
      armor: [78, 58, 102],
      trim: [116, 96, 142],
      dark: [24, 18, 32],
      joint: [96, 74, 118],
      accent: [250, 126, 38],
      hazard: [ORG, [32, 22, 44]],
      optic: [255, 112, 34],
      thruster: [255, 148, 42],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'parasite_claw', Probability: 75, MinCount: 1, MaxCount: 2 },
      { ID: 'glowing_gland', Probability: 60, MinCount: 1, MaxCount: 2 },
      { ID: 'energy_cell', Probability: 45, MinCount: 1, MaxCount: 2 },
      { ID: 'titanium_panels', Probability: 35, MinCount: 1, MaxCount: 2 },
      { ID: 'emergency_beacon_core', Probability: 18, MinCount: 1, MaxCount: 1 },
    ],
    mob: {
      Behaviour: 'parasite',
      Animation: 'organic',
      Scale: 1.05,
      Radius: 0.42,
      Health: 75,
      MinDamage: 14,
      MaxDamage: 28,
      AttackRange: 1.75,
      AttackCooldown: 1.05,
      Speed: 3.3,
      ChaseSpeed: 5.4,
      FleeSpeed: 5.8,
      TurnSpeed: 8,
      SightRange: 18,
      FieldOfView: 160,
      HearingRange: 6,
      ForgetTime: 6,
      FleeChance: 5,
      DarkSightRange: 6,
      WatchChance: 8,
      ReturnDistance: 8,
      EatTime: 8,
      FoodSearchRadius: 14,
      EdibleBlocks: [],
      BaitBlocks: ['ore_bait'],
      BaitRadius: 34,
      IgnoresGravity: false,
      Glow: {
        DormantColor: { r: 84, g: 28, b: 14 },
        SearchColor: { r: 255, g: 136, b: 36 },
        AlertColor: { r: 255, g: 44, b: 16 },
        ThrusterColor: { r: 255, g: 148, b: 42 },
      },
      Sounds: {
        Idle: 'parasiteIdle', Alert: 'parasiteAlert', Bite: 'parasiteBite',
        Hurt: 'parasiteHurt', Death: 'parasiteDeath', Eat: 'parasiteEat',
        IdleIntervalMin: 5, IdleIntervalMax: 13, Volume: 1.0,
      },
      DeathParticles: { Color: { r: 255, g: 124, b: 42 }, Count: 60, Speed: 3.6, Size: 0.12, Life: 0.95, Radius: 0.34 },
      Spawn: {
        Enabled: true, MaxPerChunk: 1, MaxTotal: 14, MaxLightLevel: 2, RequiresNaturalBlocks: true,
        Interval: 6, Chance: 26, MinPlayerDistance: 18, MaxPlayerDistance: 52, DespawnDistance: 128,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 11. Flux Brood Pod (flux_brood_pod) - egg / pulse (anchored launcher)
// All 10 petals/electrodes keep Pivot (0,0,0) and Rotation (0,0,0) per PulseMobAnimator.
// ---------------------------------------------------------------------------
function makeFluxBroodPod(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Bolted rear wall-anchor flange + compact rear hazard clamps + dark bio-sac + copper busbars + recessed glowing aperture
    m.frustum('anchor_flange', [0, 0, -0.50], [0, 0, -0.36], 0.36, 0.34, 8, MOB_TILES.RIVET_PLATE, MOB_TILES.DARK);
    m.chamferBox('collar_clamp_n', -0.075, 0.28, -0.47, 0.075, 0.38, -0.33, 0.012, MOB_TILES.HAZARD, MOB_TILES.CHASSIS);
    m.chamferBox('collar_clamp_s', -0.075, -0.38, -0.47, 0.075, -0.28, -0.33, 0.012, MOB_TILES.HAZARD, MOB_TILES.CHASSIS);
    m.chamferBox('collar_clamp_e', 0.28, -0.075, -0.47, 0.38, 0.075, -0.33, 0.012, MOB_TILES.HAZARD, MOB_TILES.CHASSIS);
    m.chamferBox('collar_clamp_w', -0.38, -0.075, -0.47, -0.28, 0.075, -0.33, 0.012, MOB_TILES.HAZARD, MOB_TILES.CHASSIS);

    m.frustum('capacitor_core_sac', [0, 0, -0.36], [0, 0, 0.04], 0.31, 0.27, 8, MOB_TILES.BIO_VEIN, MOB_TILES.DARK);

    m.chamferBox('busbar_n', -0.062, 0.23, -0.34, 0.062, 0.34, 0.12, 0.014, MOB_TILES.TRIM, MOB_TILES.CHASSIS);
    m.chamferBox('busbar_s', -0.062, -0.34, -0.34, 0.062, -0.23, 0.12, 0.014, MOB_TILES.TRIM, MOB_TILES.CHASSIS);
    m.chamferBox('busbar_e', 0.23, -0.062, -0.34, 0.34, 0.062, 0.12, 0.014, MOB_TILES.TRIM, MOB_TILES.CHASSIS);
    m.chamferBox('busbar_w', -0.34, -0.062, -0.34, -0.23, 0.062, 0.12, 0.014, MOB_TILES.TRIM, MOB_TILES.CHASSIS);

    m.radiatorBank('sac_vent_ne', 0.15, 0.15, -0.34, 0.26, 0.26, -0.10, 4, 'z', MOB_TILES.VENT, MOB_TILES.DARK);
    m.radiatorBank('sac_vent_nw', -0.26, 0.15, -0.34, -0.15, 0.26, -0.10, 4, 'z', MOB_TILES.VENT, MOB_TILES.DARK);
    m.radiatorBank('sac_vent_se', 0.15, -0.26, -0.34, 0.26, -0.15, -0.10, 4, 'z', MOB_TILES.VENT, MOB_TILES.DARK);
    m.radiatorBank('sac_vent_sw', -0.26, -0.26, -0.34, -0.15, -0.15, -0.10, 4, 'z', MOB_TILES.VENT, MOB_TILES.DARK);

    // Recessed armored containment throat framing the glowing central arc-capacitor crystal
    m.chamferBox('aperture_wall_n', -0.20, 0.13, 0.03, 0.20, 0.24, 0.17, 0.014, MOB_TILES.CHASSIS, MOB_TILES.ARMOR);
    m.chamferBox('aperture_wall_s', -0.20, -0.24, 0.03, 0.20, -0.13, 0.17, 0.014, MOB_TILES.CHASSIS, MOB_TILES.ARMOR);
    m.chamferBox('aperture_wall_e', 0.13, -0.13, 0.03, 0.24, 0.13, 0.17, 0.014, MOB_TILES.CHASSIS, MOB_TILES.ARMOR);
    m.chamferBox('aperture_wall_w', -0.24, -0.13, 0.03, -0.13, 0.13, 0.17, 0.014, MOB_TILES.CHASSIS, MOB_TILES.ARMOR);
    m.insetPanel('aperture_core', '+z', -0.13, -0.13, 0.13, 0.13, 0.05, MOB_TILES.DARK, MOB_TILES.OPTIC, 0.022, 0.03);
    m.frustum('arc_capacitor_node', [0, 0, 0.07], [0, 0, 0.17], 0.095, 0.068, 8, MOB_TILES.OPTIC);

    if (mk2) {
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
        m.chamferBeam('capacitor_pylon', [sx * 0.21, sy * 0.21, -0.32], [sx * 0.35, sy * 0.35, -0.03], 0.105, 0.105, 0.054, 0.054, MOB_TILES.ACCENT);
        m.chamferBeam('pylon_arc_tip', [sx * 0.34, sy * 0.34, -0.04], [sx * 0.39, sy * 0.39, 0.05], 0.048, 0.048, 0.026, 0.026, MOB_TILES.OPTIC);
      }
    }
    return m;
  };

  const makeOriginPetal = (angleDeg: number, outer: boolean): BuiltMobPart => {
    const rad = (angleDeg * Math.PI) / 180;
    const cx = Math.cos(rad);
    const cy = Math.sin(rad);
    const rBase = outer ? 0.27 : 0.165;
    const rMid = outer ? 0.245 : 0.155;
    const rTip = outer ? 0.185 : 0.125;
    const zBase = outer ? 0.02 : 0.10;
    const zMid = outer ? 0.18 : 0.22;
    const zTip = outer ? 0.33 : 0.34;
    const p0: Vec3 = [cx * rBase, cy * rBase, zBase];
    const pMid: Vec3 = [cx * rMid, cy * rMid, zMid];
    const p1: Vec3 = [cx * rTip, cy * rTip, zTip];
    const upHint: Vec3 = [-cy, cx, 0];

    const m = new MobMeshBuilder();
    m.chamferBeam(
      outer ? 'petal_armor_shell' : 'electrode_housing',
      p0,
      pMid,
      outer ? 0.132 : 0.078,
      outer ? 0.068 : 0.062,
      outer ? 0.102 : 0.062,
      outer ? 0.056 : 0.052,
      outer ? MOB_TILES.CARAPACE : MOB_TILES.CHASSIS,
      upHint,
    );
    m.chamferBeam(
      outer ? 'petal_claw_tip' : 'electrode_arc_tip',
      pMid,
      p1,
      outer ? 0.096 : 0.058,
      outer ? 0.052 : 0.048,
      0.032,
      0.028,
      outer ? MOB_TILES.ARMOR : MOB_TILES.OPTIC,
      upHint,
    );
    // Copper dorsal busbar rib along each outer containment petal / copper coil collar on inner electrodes
    m.chamferBeam(
      outer ? 'petal_busbar_rib' : 'electrode_coil_rib',
      [cx * (rBase + 0.034), cy * (rBase + 0.034), zBase + 0.02],
      [cx * (rMid + 0.024), cy * (rMid + 0.024), zMid + 0.05],
      outer ? 0.044 : 0.034,
      outer ? 0.034 : 0.028,
      outer ? 0.028 : 0.024,
      outer ? 0.024 : 0.020,
      outer ? MOB_TILES.TRIM : MOB_TILES.ACCENT,
      upHint,
    );
    m.piston(
      outer ? 'petal_piston' : 'electrode_brace',
      [cx * (rBase + 0.045), cy * (rBase + 0.045), zBase - 0.05],
      [cx * (rMid * 0.92), cy * (rMid * 0.92), zMid],
      0.018,
      MOB_TILES.DARK,
      MOB_TILES.ACTUATOR,
      MOB_TILES.JOINT,
    );

    const openDeg = outer ? 26 : 32;
    const closedDeg = outer ? 20 : 22;
    return {
      slug: 'petal',
      mesh: m,
      spec: {
        Pivot: v3(0, 0, 0),
        Rotation: v3(0, 0, 0),
        Trigger: 'grip',
        OpenRotation: v3(Math.round(-cy * openDeg), Math.round(cx * openDeg), 0),
        ClosedRotation: v3(Math.round(cy * closedDeg), Math.round(-cx * closedDeg), 0),
        Sway: 4,
      },
    };
  };

  const petalDefs: Array<[string, number, boolean]> = [
    ['petal_n', 90, true],
    ['petal_ne', 30, true],
    ['petal_se', 330, true],
    ['petal_s', 270, true],
    ['petal_sw', 210, true],
    ['petal_nw', 150, true],
    ['electrode_ur', 45, false],
    ['electrode_lr', 315, false],
    ['electrode_ll', 225, false],
    ['electrode_ul', 135, false],
  ];

  const parts: BuiltMobPart[] = petalDefs.map(([slug, deg, outer]) => ({
    ...makeOriginPetal(deg, outer),
    slug,
  }));

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('core_aperture_h', 'z', 1, 0.171, -0.09, 0.09, -0.026, 0.026, MOB_TILES.OPTIC, 0.006)
    .glowSlab('core_aperture_v', 'z', 1, 0.171, -0.026, 0.026, -0.09, 0.09, MOB_TILES.OPTIC, 0.006);

  return {
    id: 'flux_brood_pod',
    name: 'Flux Brood Pod',
    theme: {
      seed: 1205,
      style: 'mech',
      chassis: [42, 48, 44],
      armor: [58, 68, 60],
      trim: [168, 112, 56],
      dark: [20, 24, 22],
      joint: [148, 98, 52],
      accent: [182, 120, 54],
      hazard: [YEL, BLK],
      optic: [164, 255, 68],
      thruster: [142, 246, 82],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    parts,
    loot: [
      { ID: 'swarm_shell_fragment', Probability: 100, MinCount: 2, MaxCount: 5 },
      { ID: 'swarm_gland', Probability: 55, MinCount: 1, MaxCount: 2 },
      { ID: 'cracked_power_cell', Probability: 50, MinCount: 1, MaxCount: 2 },
      { ID: 'damaged_circuit_board', Probability: 65, MinCount: 1, MaxCount: 2 },
      { ID: 'burnt_wiring_bundle', Probability: 45, MinCount: 1, MaxCount: 2 },
    ],
    mob: {
      Behaviour: 'egg',
      Animation: 'pulse',
      Scale: 1.0,
      Radius: 0.36,
      Health: 55,
      MinDamage: 0,
      MaxDamage: 0,
      Speed: 0,
      ChaseSpeed: 0,
      FleeSpeed: 0,
      TurnSpeed: 20,
      SightRange: 15,
      FieldOfView: 360,
      HearingRange: 6,
      ForgetTime: 4,
      DarkSightRange: 7,
      SneakNoticeRange: 2,
      IgnoresGravity: true,
      Anchored: true,
      HostileMobs: ['security_guard'],
      Launcher: {
        Mob: 'hull_mite',
        Count: 5, FirstDelay: 1.1, Interval: 1.7, BurstDelay: 1.2, Offset: 0.55,
        BurstRange: 2.5, BurstRadius: 3, BurstDamage: 26, BurstKnockback: 6, UnfiredDrop: 'damaged_circuit_board',
      },
      Glow: {
        DormantColor: { r: 54, g: 72, b: 18 },
        SearchColor: { r: 176, g: 238, b: 52 },
        AlertColor: { r: 236, g: 255, b: 64 },
      },
      Sounds: {
        Idle: 'swarmEggIdle', Alert: 'swarmEggAlert', Hurt: 'swarmEggHurt',
        Death: 'swarmEggDeath', Shoot: 'swarmEggShoot', Wake: 'swarmEggWake',
        IdleIntervalMin: 10, IdleIntervalMax: 22, Volume: 0.85,
      },
      AlertParticles: { Color: { r: 186, g: 224, b: 58 }, Count: 26, Speed: 1.7, Size: 0.07, Life: 0.9, Radius: 0.35 },
      LaunchParticles: { Color: { r: 168, g: 236, b: 64 }, Count: 20, Speed: 2.3, Size: 0.06, Life: 0.6, Radius: 0.14 },
      DeathParticles: { Color: { r: 162, g: 212, b: 52 }, Count: 85, Speed: 4.2, Size: 0.11, Life: 1.1, Radius: 0.36 },
      Spawn: {
        Enabled: true, MaxPerChunk: 1, MaxTotal: 8, MaxLightLevel: 6,
        RequiresNaturalBlocks: true, RequiresCave: true, CaveRadius: 10,
        Interval: 6, Chance: 45, MinPlayerDistance: 12, MaxPlayerDistance: 34, DespawnDistance: 68,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 12. Hull Mite (hull_mite) - homing / mechanical (launched micro-cutter)
// ---------------------------------------------------------------------------
function makeHullMite(): MechMobBlueprint {
  const buildChassis = (mk2: boolean): MobMeshBuilder => {
    const m = new MobMeshBuilder();
    // Recessed octagonal torpedo core + 4 bevelled cruciform armor strakes + hazard warhead collar + seeker nose
    m.frustum('torpedo_core', [0, 0, -0.29], [0, 0, 0.17], 0.12, 0.11, 8, MOB_TILES.DARK);
    m.chamferBox('armor_shell_top', -0.09, 0.07, -0.25, 0.09, 0.15, 0.14, 0.012, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('armor_shell_bot', -0.09, -0.15, -0.25, 0.09, -0.07, 0.14, 0.012, MOB_TILES.ARMOR, MOB_TILES.TRIM);
    m.chamferBox('armor_shell_l', 0.07, -0.08, -0.25, 0.15, 0.08, 0.14, 0.012, MOB_TILES.CHASSIS);
    m.chamferBox('armor_shell_r', -0.15, -0.08, -0.25, -0.07, 0.08, 0.14, 0.012, MOB_TILES.CHASSIS);
    m.frustum('nose_hazard_collar', [0, 0, 0.15], [0, 0, 0.28], 0.13, 0.075, 8, MOB_TILES.HAZARD, MOB_TILES.DARK);
    m.box('laser_eye_bezel', -0.044, -0.044, 0.28, 0.044, 0.044, 0.292, MOB_TILES.DARK);
    m.box('laser_eye_lens', -0.03, -0.03, 0.29, 0.03, 0.03, 0.293, MOB_TILES.OPTIC);
    m.chamferBox('tail_nozzle_shroud', -0.08, -0.08, -0.34, 0.08, 0.08, -0.27, 0.01, MOB_TILES.CHASSIS);

    if (mk2) {
      m.chamferBox('capacitor_collar_h', -0.17, -0.06, -0.07, 0.17, 0.06, 0.09, 0.01, MOB_TILES.CAUTION);
      m.chamferBox('capacitor_collar_v', -0.06, -0.17, -0.07, 0.06, 0.17, 0.09, 0.01, MOB_TILES.ACCENT);
    } else {
      m.chamferBox('seeker_girdle', -0.14, -0.14, -0.08, 0.14, 0.14, 0.02, 0.012, MOB_TILES.RIVET_PLATE);
    }
    return m;
  };

  const makeNoseBlade = (dx: number, dy: number): MobMeshBuilder => {
    const upHint: Vec3 = Math.abs(dy) > 0.5 ? [1, 0, 0] : [0, 1, 0];
    return new MobMeshBuilder()
      .chamferBox('blade_servo', -0.03, -0.03, -0.025, 0.03, 0.03, 0.025, 0.006, MOB_TILES.JOINT)
      .chamferBeam('cutter_arm', [0, 0, 0], [-dx * 0.035, -dy * 0.035, 0.18], 0.068, 0.058, 0.024, 0.022, MOB_TILES.ACTUATOR, upHint)
      .chamferBox('cutter_guard', -0.028, -0.028, 0.02, 0.028, 0.028, 0.10, 0.005, MOB_TILES.HAZARD);
  };

  const makeGuidanceFin = (sx: 1 | -1, sy: 1 | -1): MobMeshBuilder =>
    buildArmoredVanePart({
      side: sx,
      spanX: 0.14,
      chordZ: 0.13,
      riseY: sy * 0.13,
      plateTile: MOB_TILES.ARMOR,
      insetTile: MOB_TILES.ACCENT,
    });

  const makeMicroBooster = (side: 1 | -1): MobMeshBuilder =>
    new MobMeshBuilder()
      .chamferBox('booster_pylon', -0.03, -0.03, -0.05, 0.03, 0.03, 0.05, 0.006, MOB_TILES.JOINT)
      .frustum('booster_casing', [side * 0.04, 0, -0.15], [side * 0.04, 0, 0.10], 0.046, 0.036, 8, MOB_TILES.ACCENT, MOB_TILES.THRUSTER)
      .chamferBox('booster_band', side > 0 ? 0.0 : -0.088, -0.048, -0.06, side > 0 ? 0.088 : 0.0, 0.048, 0.01, 0.006, MOB_TILES.HAZARD);

  const eyeGlow = new MobMeshBuilder()
    .glowSlab('mite_eye', 'z', 1, 0.293, -0.022, 0.022, -0.022, 0.022, MOB_TILES.OPTIC, 0.006);

  const thrusterGlow = new MobMeshBuilder()
    .glowSlab('mite_plume', 'z', -1, -0.341, -0.052, 0.052, -0.052, 0.052, MOB_TILES.THRUSTER, 0.006);

  const parts: BuiltMobPart[] = [
    { slug: 'blade_top', mesh: makeNoseBlade(0, 1), spec: { Pivot: v3(0, 0.09, 0.22), FoldedOffset: v3(0, -0.01, -0.04), FoldedRotation: v3(24, 0, 0), Sway: 4 } },
    { slug: 'blade_bot', mesh: makeNoseBlade(0, -1), spec: { Pivot: v3(0, -0.09, 0.22), FoldedOffset: v3(0, 0.01, -0.04), FoldedRotation: v3(-24, 0, 0), Sway: 4 } },
    { slug: 'blade_l', mesh: makeNoseBlade(1, 0), spec: { Pivot: v3(0.09, 0, 0.22), FoldedOffset: v3(-0.01, 0, -0.04), FoldedRotation: v3(0, -24, 0), Sway: 4 } },
    { slug: 'blade_r', mesh: makeNoseBlade(-1, 0), spec: { Pivot: v3(-0.09, 0, 0.22), FoldedOffset: v3(0.01, 0, -0.04), FoldedRotation: v3(0, 24, 0), Sway: 4 } },
    { slug: 'fin_ul', mesh: makeGuidanceFin(1, 1), spec: { Pivot: v3(0.10, 0.10, -0.18), FoldedOffset: v3(-0.01, -0.01, -0.04), FoldedRotation: v3(0, 0, -45), Sway: 5 } },
    { slug: 'fin_ur', mesh: makeGuidanceFin(-1, 1), spec: { Pivot: v3(-0.10, 0.10, -0.18), FoldedOffset: v3(0.01, -0.01, -0.04), FoldedRotation: v3(0, 0, 45), Sway: 5 } },
    { slug: 'fin_ll', mesh: makeGuidanceFin(1, -1), spec: { Pivot: v3(0.10, -0.10, -0.18), FoldedOffset: v3(-0.01, 0.01, -0.04), FoldedRotation: v3(0, 0, 45), Sway: 5 } },
    { slug: 'fin_lr', mesh: makeGuidanceFin(-1, -1), spec: { Pivot: v3(-0.10, -0.10, -0.18), FoldedOffset: v3(0.01, 0.01, -0.04), FoldedRotation: v3(0, 0, -45), Sway: 5 } },
    { slug: 'micro_booster_l', mesh: makeMicroBooster(1), spec: { Pivot: v3(0.14, 0, -0.04), FoldedOffset: v3(-0.02, 0, -0.04), FoldedRotation: v3(0, -18, 0), Sway: 2 } },
    { slug: 'micro_booster_r', mesh: makeMicroBooster(-1), spec: { Pivot: v3(-0.14, 0, -0.04), FoldedOffset: v3(0.02, 0, -0.04), FoldedRotation: v3(0, 18, 0), Sway: 2 } },
  ];

  return {
    id: 'hull_mite',
    name: 'Hull Mite',
    theme: {
      seed: 1206,
      style: 'mech',
      chassis: [68, 72, 80],
      armor: [118, 124, 132],
      trim: [152, 160, 166],
      dark: [26, 28, 32],
      joint: [142, 128, 78],
      accent: [212, 238, 56],
      hazard: [YEL, BLK],
      optic: [236, 255, 68],
      thruster: [148, 242, 84],
    },
    bodyMesh: buildChassis(false),
    variantBodyMesh: buildChassis(true),
    eyeGlowMesh: eyeGlow,
    thrusterGlowMesh: thrusterGlow,
    parts,
    loot: [
      { ID: 'scrap_alloy', Probability: 85, MinCount: 1, MaxCount: 2 },
      { ID: 'broken_servo', Probability: 45, MinCount: 1, MaxCount: 1 },
      { ID: 'swarm_needle_spine', Probability: 60, MinCount: 1, MaxCount: 2 },
    ],
    mob: {
      Behaviour: 'homing',
      Animation: 'mechanical',
      Scale: 0.8,
      Radius: 0.15,
      Health: 8,
      MinDamage: 9,
      MaxDamage: 15,
      Speed: 8.2,
      ChaseSpeed: 8.5,
      FleeSpeed: 0,
      TurnSpeed: 20,
      SightRange: 0,
      FieldOfView: 0,
      HearingRange: 0,
      ForgetTime: 0,
      Electronic: true,
      IgnoresGravity: true,
      Solid: false,
      Homing: {
        LaunchSpeed: 3.2, Acceleration: 9, TurnRate: 110, TurnAcceleration: 170,
        HitDistance: 0.8, LifeTime: 8, ArmTime: 0.3, Knockback: 3, Spread: 1.1,
      },
      Glow: {
        DormantColor: { r: 64, g: 76, b: 18 },
        SearchColor: { r: 196, g: 248, b: 58 },
        AlertColor: { r: 255, g: 82, b: 28 },
        ThrusterColor: { r: 148, g: 242, b: 84 },
      },
      Sounds: {
        Alert: 'swarmNeedleLaunch', Hurt: 'swarmNeedleHurt', Death: 'swarmNeedleDeath',
        Stunned: 'guardStunned', Volume: 0.65,
      },
      AlertParticles: { Color: { r: 186, g: 236, b: 64 }, Count: 12, Speed: 1.3, Size: 0.05, Life: 0.4, Radius: 0.15 },
      DeathParticles: { Color: { r: 212, g: 245, b: 78 }, Count: 26, Speed: 2.8, Size: 0.06, Life: 0.5, Radius: 0.16 },
      StunParticles: { Color: { r: 132, g: 222, b: 255 }, Count: 10, Speed: 2.0, Size: 0.05, Life: 0.4, Radius: 0.15 },
      Spawn: { Enabled: false, DespawnDistance: 128 },
    },
  };
}

export const CREATURE_MOB_BLUEPRINTS: readonly MechMobBlueprint[] = [
  makeMaintenanceCrawler(),
  makeReactorLeech(),
  makeSalvageSpider(),
  makePlasmaHound(),
  makeFluxBroodPod(),
  makeHullMite(),
];
