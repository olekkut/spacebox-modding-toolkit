// Volumetric 3D geometries for Spacebox 0.1.6 Ship Consoles (3), Gyroscopes (3),
// Fuel Systems (4), and Spotlights (2).
// Coordinates: x, z in [-0.5, 0.5], y in [0, 1].
import { MeshBuilder, type Vec3 } from './mechworks-mesh';
import { TILES } from './mechworks-tex';

function createBuilder(scale: Vec3 = [1, 1, 1]): MeshBuilder {
  const m = new MeshBuilder(scale);
  m.setGlassTile(TILES.GLASS);
  return m;
}

/** Wide 2x1x1 dual-station flight helm with captain bucket seat (-Z) & 5-screen MFD wrap (+Z). */
export function buildShipConsoleLarge(): MeshBuilder {
  const m = createBuilder([2, 1, 1]);
  m.part('base').box(0, 0.04, 0, 0.94, 0.08, 0.92, TILES.DARK);

  // Central pilot helm seat (-Z) proportioned cleanly for 2x X-stretch (sx = 0.24 -> 0.48 world width)
  m.part('seat_pedestal').cylinder(0, 0.16, -0.22, 0.08, 0.06, 0.18, 10, TILES.FRAME, TILES.FRAME, 'y');
  m.part('seat').box(0, 0.28, -0.20, 0.24, 0.10, 0.40, TILES.CASING);
  m.part('seat_spine').strut([0, 0.30, -0.34], [0, 0.62, -0.39], 0.07, 0.08, TILES.FRAME);
  m.part('backrest').box(
    0, 0.58, -0.38, 0.22, 0.50, 0.09,
    { all: TILES.CASING, front: TILES.ACCENT, parts: { front: 'backrest_cushion' } },
    { rx: -0.14 },
  );
  m.part('headrest').box(0, 0.85, -0.40, 0.15, 0.13, 0.10, TILES.FRAME);
  for (const [ax, side] of [[-0.14, 'left'], [0.14, 'right']] as const) {
    m.part(`armrest_${side}`).box(ax, 0.39, -0.20, 0.04, 0.06, 0.34, TILES.FRAME);
  }

  // Wide wraparound flight desk (+Z) with side wing consoles, HOTAS & dual keypads
  m.part('desk_pedestal').frustum(0, 0.08, 0.24, 0.42, 0.18, 0.38, 0.14, 0.40, TILES.CASING, TILES.CASING);
  m.part('console_desk').box(0, 0.51, 0.20, 0.88, 0.07, 0.30, TILES.FRAME);
  for (const [sx, side] of [[-1, 'left'], [1, 'right']] as const) {
    m.part(`wing_cabinet_${side}`).box(sx * 0.35, 0.275, 0.04, 0.14, 0.39, 0.38, TILES.CASING);
    m.part(`aux_keypad_${side}`).box(sx * 0.26, 0.56, 0.16, 0.14, 0.025, 0.14, {
      all: TILES.DARK,
      top: TILES.DISPLAY,
      parts: { top: `aux_keys_${side}` },
    });
  }
  m.part('throttle_quadrant').cylinder(-0.08, 0.58, 0.13, 0.022, 0.016, 0.08, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('flight_stick').cylinder(0.08, 0.585, 0.13, 0.018, 0.024, 0.09, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('primary_keyboard').box(0, 0.558, 0.14, 0.11, 0.022, 0.10, {
    all: TILES.CASING,
    top: TILES.DISPLAY,
    parts: { top: 'keyboard_matrix' },
  });

  // Panoramic 3-panel MFD bridge array facing pilot seat (-Z)
  m.part('monitor_boom').box(0, 0.60, 0.31, 0.72, 0.07, 0.055, TILES.DARK);
  m.part('screen_center_bezel').box(
    0, 0.74, 0.33, 0.28, 0.24, 0.05,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'screen_center' } },
    { rx: 0.22 },
  );
  m.part('screen_left_bezel').box(
    -0.27, 0.73, 0.26, 0.22, 0.22, 0.05,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'screen_left' } },
    { rx: 0.20, ry: -0.42 },
  );
  m.part('screen_right_bezel').box(
    0.27, 0.73, 0.26, 0.22, 0.22, 0.05,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'screen_right' } },
    { rx: 0.20, ry: 0.42 },
  );
  return m;
}

/** Wide 2x1x1 armored gunnery director with blast wing shields, tactical visor & twin yokes. */
export function buildCannonConsoleLarge(): MeshBuilder {
  const m = createBuilder([2, 1, 1]);
  m.part('base').box(0, 0.05, 0, 0.94, 0.10, 0.90, TILES.DARK);

  // Armored gunner seat (-Z)
  m.part('seat_pedestal').cylinder(0, 0.20, -0.22, 0.09, 0.07, 0.20, 10, TILES.FRAME, TILES.FRAME, 'y');
  m.part('seat').box(0, 0.32, -0.20, 0.24, 0.10, 0.36, TILES.CASING);
  m.part('seat_spine').strut([0, 0.33, -0.36], [0, 0.64, -0.41], 0.08, 0.06, TILES.FRAME);
  m.part('backrest').box(0, 0.61, -0.36, 0.22, 0.48, 0.10, TILES.CASING, { rx: -0.08 });
  m.part('headrest_hazard').box(0, 0.77, -0.31, 0.19, 0.10, 0.03, TILES.HAZARD, { rx: -0.08, oy: 0.61, oz: -0.36 });

  // Outer armored blast bulkheads & wide fire-control director desk (+Z)
  m.part('blast_wing_left').box(-0.42, 0.44, 0.12, 0.06, 0.68, 0.52, TILES.FRAME);
  m.part('blast_wing_right').box(0.42, 0.44, 0.12, 0.06, 0.68, 0.52, TILES.FRAME);
  m.part('director_pedestal').frustum(0, 0.10, 0.24, 0.36, 0.19, 0.34, 0.17, 0.46, TILES.CASING, TILES.CASING);
  m.part('ordnance_locker_left').box(-0.26, 0.33, 0.22, 0.16, 0.38, 0.32, {
    all: TILES.DARK,
    back: TILES.HAZARD,
    parts: { back: 'ammo_placard_left' },
  });
  m.part('ordnance_locker_right').box(0.26, 0.33, 0.22, 0.16, 0.38, 0.32, {
    all: TILES.DARK,
    back: TILES.HAZARD,
    parts: { back: 'ammo_placard_right' },
  });

  // Wide targeter hood, auxiliary tactical screens, HUD combiner glass & fire grips
  m.part('targeter_hood').box(0, 0.69, 0.24, 0.36, 0.24, 0.22, {
    all: TILES.CASING,
    back: TILES.DISPLAY,
    parts: { back: 'targeter_reticle' },
  });
  m.part('aux_scope_left').box(
    -0.28, 0.68, 0.22, 0.15, 0.18, 0.08,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'radar_scope_left' } },
    { ry: -0.32 },
  );
  m.part('aux_scope_right').box(
    0.28, 0.68, 0.22, 0.15, 0.18, 0.08,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'status_scope_right' } },
    { ry: 0.32 },
  );
  m.part('visor_brow').box(0, 0.83, 0.24, 0.32, 0.04, 0.18, TILES.HAZARD);
  m.part('hud_combiner_glass').box(0, 0.88, 0.14, 0.24, 0.13, 0.02, TILES.GLASS);
  m.part('yoke_grip_left').cylinder(-0.09, 0.56, 0.08, 0.022, 0.022, 0.14, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('yoke_grip_right').cylinder(0.09, 0.56, 0.08, 0.022, 0.022, 0.14, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  return m;
}

/** Flagship 3x1x1 bridge command desk with twin operator seats & central glowing holo-table. */
export function buildWideControlConsole(): MeshBuilder {
  const m = createBuilder([3, 1, 1]);
  m.part('bridge_deck').box(0, 0.04, 0, 0.96, 0.08, 0.92, TILES.DARK);

  // Twin bridge officer chairs (-Z) at x = +-0.24 (+-0.72 world blocks)
  for (const [sx, role] of [[-0.24, 'helm'], [0.24, 'ops']] as const) {
    m.part(`pedestal_${role}`).cylinder(sx, 0.16, -0.22, 0.05, 0.04, 0.18, 8, TILES.FRAME, TILES.FRAME, 'y');
    m.part(`seat_${role}`).box(sx, 0.28, -0.20, 0.15, 0.09, 0.38, TILES.CASING);
    m.part(`backrest_${role}`).box(
      sx, 0.56, -0.37, 0.14, 0.46, 0.08,
      { all: TILES.CASING, front: TILES.ACCENT, parts: { front: `cushion_${role}` } },
      { rx: -0.12 },
    );
  }

  // Sweeping 3-bay command desk (+Z)
  m.part('center_pedestal').frustum(0, 0.08, 0.20, 0.42, 0.14, 0.38, 0.12, 0.395, TILES.CASING, TILES.CASING);
  m.part('command_desk').box(0, 0.51, 0.20, 0.92, 0.07, 0.32, TILES.FRAME);

  // Central glowing tactical holo-projector table + translucent holo dome
  m.part('holo_well').cylinder(0, 0.57, 0.18, 0.09, 0.08, 0.06, 12, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('holo_map').cylinder(0, 0.62, 0.18, 0.07, 0.07, 0.04, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('holo_canopy_glass').box(0, 0.66, 0.18, 0.18, 0.03, 0.22, TILES.GLASS);

  // Left & right officer keypad stations + 4 angled bridge MFD screens facing -Z
  for (const [sx, role] of [[-0.24, 'helm'], [0.24, 'ops']] as const) {
    m.part(`keypad_${role}`).box(sx, 0.56, 0.13, 0.13, 0.025, 0.12, {
      all: TILES.DARK,
      top: TILES.DISPLAY,
      parts: { top: `keys_${role}` },
    });
    m.part(`main_bezel_${role}`).box(
      sx, 0.73, 0.32, 0.17, 0.22, 0.05,
      { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: `main_screen_${role}` } },
      { rx: 0.22 },
    );
  }
  m.part('wing_bezel_left').box(
    -0.40, 0.72, 0.24, 0.11, 0.20, 0.045,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'wing_screen_left' } },
    { rx: 0.18, ry: -0.45 },
  );
  m.part('wing_bezel_right').box(
    0.40, 0.72, 0.24, 0.11, 0.20, 0.045,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'wing_screen_right' } },
    { rx: 0.18, ry: 0.45 },
  );
  return m;
}

/** Lightweight open-frame reaction-wheel CMG with single high-speed flywheel & servo motor. */
export function buildGyroscopeLight(): MeshBuilder {
  const m = createBuilder();
  m.part('mount_cage').cage(-0.45, 0.02, -0.45, 0.45, 0.98, 0.45, 0.06, TILES.FRAME);
  m.part('base_plate').cylinder(0, 0.07, 0, 0.32, 0.28, 0.08, 10, TILES.DARK, TILES.DARK, 'y');

  // Trunnion yoke & tilted high-speed momentum flywheel
  m.part('yoke_ring').hollowRing(0, 0.50, 0, 0.36, 0.31, 0.06, 14, TILES.CASING, TILES.CASING, TILES.CASING, 'x');
  m.part('spin_axle').cylinder(0, 0.50, 0, 0.042, 0.042, 0.64, 8, TILES.PIPE, TILES.PIPE, 'y', 0, { rz: 0.28 });
  m.part('reaction_wheel').hollowRing(0, 0.50, 0, 0.28, 0.16, 0.09, 14, TILES.ACCENT, TILES.DRUM, TILES.ACCENT, 'y', { rz: 0.28 }, undefined, undefined, 0, {
    inner: 'wheel_web',
  });
  m.part('rotor_telemetry').cylinder(0, 0.50, 0, 0.11, 0.11, 0.14, 10, TILES.DISPLAY, TILES.DISPLAY, 'y', 0, { rz: 0.28 });
  m.part('servo_motor').box(0, 0.87, 0, 0.24, 0.12, 0.24, {
    all: TILES.CASING,
    front: TILES.DISPLAY,
    parts: { front: 'servo_led' },
  });
  return m;
}

/** Standard twin-gimbal ship attitude gyroscope with corner dampers & glowing rotor drum. */
export function buildGyroscopeStandard(): MeshBuilder {
  const m = createBuilder();
  m.part('base_flange').frustum(0, 0, 0, 0.45, 0.45, 0.36, 0.36, 0.12, TILES.DARK, TILES.DARK, TILES.DARK);
  m.part('crown_flange').frustum(0, 0.88, 0, 0.36, 0.36, 0.45, 0.45, 0.12, TILES.FRAME, TILES.FRAME, TILES.FRAME);

  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    m.part(`damper_strut_${i + 1}`).strut([ca * 0.36, 0.10, sa * 0.36], [ca * 0.36, 0.90, sa * 0.36], 0.068, 0.068, TILES.FRAME);
  }

  // Orthogonal nested gimbal rings & glowing spinning momentum drum
  m.part('gimbal_outer').hollowRing(0, 0.50, 0, 0.37, 0.31, 0.075, 16, TILES.CASING, TILES.CASING, TILES.CASING, 'y');
  m.part('gimbal_inner').hollowRing(0, 0.50, 0, 0.29, 0.23, 0.068, 16, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'x', { rz: 0.38 });
  m.part('rotor_drum').cylinder(0, 0.50, 0, 0.17, 0.17, 0.24, 12, TILES.DRUM, TILES.DRUM, 'z', 0, { rx: 0.38, ry: 0.24 });
  m.part('flux_band').hollowRing(0, 0.50, 0, 0.19, 0.15, 0.07, 12, TILES.DISPLAY, TILES.DISPLAY, TILES.DISPLAY, 'z', { rx: 0.38, ry: 0.24 });
  m.part('control_module').box(0, 0.19, 0.36, 0.34, 0.13, 0.10, {
    all: TILES.CASING,
    front: TILES.DISPLAY,
    parts: { front: 'control_readout' },
  });
  return m;
}

/** Heavy capital-ship high-torque gyroscope core with armored cradle & dual glowing flux coils. */
export function buildGyroscopeHeavy(): MeshBuilder {
  const m = createBuilder();
  m.part('armor_cage').cage(-0.48, 0.02, -0.48, 0.48, 0.98, 0.48, 0.085, TILES.FRAME, TILES.HAZARD, 'shock_mounts');
  m.part('lower_cradle').frustum(0, 0.04, 0, 0.39, 0.39, 0.30, 0.30, 0.14, TILES.DARK, TILES.DARK);
  m.part('upper_cradle').frustum(0, 0.82, 0, 0.30, 0.30, 0.39, 0.39, 0.14, TILES.CASING, TILES.CASING);

  // Heavy triple-gimbal momentum sphere assembly
  m.part('stator_shroud').hollowRing(0, 0.50, 0, 0.38, 0.31, 0.14, 16, TILES.CASING, TILES.DARK, TILES.CASING, 'y', undefined, undefined, undefined, 0, {
    inner: 'stator_liner',
  });
  m.part('gimbal_ring').hollowRing(0, 0.50, 0, 0.295, 0.235, 0.085, 16, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'x', { rz: -0.42 });
  m.part('heavy_flywheel').cylinder(0, 0.50, 0, 0.21, 0.21, 0.28, 14, TILES.DRUM, TILES.DRUM, 'y', 0, { rx: 0.32, rz: -0.42 });
  m.part('flux_coil_upper').hollowRing(0, 0.57, 0, 0.225, 0.18, 0.05, 14, TILES.DISPLAY, TILES.DISPLAY, TILES.DISPLAY, 'y', { rx: 0.32, rz: -0.42 });
  m.part('flux_coil_lower').hollowRing(0, 0.43, 0, 0.225, 0.18, 0.05, 14, TILES.DISPLAY, TILES.DISPLAY, TILES.DISPLAY, 'y', { rx: 0.32, rz: -0.42 });
  m.part('cooling_vents');
  m.box(-0.38, 0.50, 0, 0.08, 0.36, 0.36, TILES.VENT);
  m.box(0.38, 0.50, 0, 0.08, 0.36, 0.36, TILES.VENT);
  return m;
}

/** Hull LH2 refueling port (+Y front!): recessed hull bulkhead & quick-disconnect coupler facing +Y. */
export function buildFuelPort(): MeshBuilder {
  const m = createBuilder();
  // Base hull manifold (-Y, y = 0..0.34) & octagonal flush deck coaming facing +Y
  m.part('manifold_plenum').box(0, 0.17, 0, 0.82, 0.34, 0.82, {
    all: TILES.CASING,
    bottom: TILES.DARK,
    parts: { bottom: 'hull_backing' },
  });
  m.part('hull_coaming').hollowRing(
    0, 0.54, 0, 0.44, 0.30, 0.40, 8,
    TILES.FRAME, TILES.DARK, TILES.HAZARD, 'y',
    undefined, undefined, undefined, Math.PI / 8,
    { inner: 'recess_well', cap: 'hazard_bezel' },
  );

  // Central quick-disconnect LH2 cryogenic coupler nozzle & glowing alignment ring facing +Y
  m.part('cryo_neck').cylinder(0, 0.54, 0, 0.20, 0.18, 0.38, 12, TILES.PIPE, TILES.PIPE, 'y');
  m.part('camlock_collar').hollowRing(
    0, 0.84, 0, 0.24, 0.13, 0.16, 12,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'coupler_throat' },
  );
  m.part('status_halo').hollowRing(0, 0.73, 0, 0.26, 0.21, 0.05, 12, TILES.DISPLAY, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // Hinged protective blast cover swung open to -Z & dual side pressure relief valves
  m.part('cover_hinge').cylinder(0, 0.78, -0.34, 0.032, 0.032, 0.22, 8, TILES.PIPE, TILES.PIPE, 'x');
  m.part('dust_cover').cylinder(0, 0.90, -0.39, 0.17, 0.15, 0.05, 10, TILES.CASING, TILES.CASING, 'y', 0, { rx: -1.12, oy: 0.78, oz: -0.34 });
  m.part('transfer_pipes');
  for (const sx of [-0.34, 0.34]) {
    m.pipePath([[sx, 0.31, 0.28], [sx, 0.62, 0.28], [sx * 0.55, 0.62, 0.14]], 0.032, 8, TILES.PIPE);
  }
  return m;
}

/** 1x1x1 pressurized cryogenic LH2 tank in corner frame with illuminated level sight-gauge. */
export function buildFuelTankSmall(): MeshBuilder {
  const m = createBuilder();
  m.part('tank_cage').cage(-0.47, 0.02, -0.47, 0.47, 0.98, 0.47, 0.068, TILES.FRAME);
  m.part('lower_manifold').cylinder(0, 0.08, 0, 0.30, 0.26, 0.12, 12, TILES.DARK, TILES.DARK, 'y');
  m.part('upper_manifold').cylinder(0, 0.92, 0, 0.26, 0.30, 0.12, 12, TILES.DARK, TILES.DARK, 'y');

  // Cryogenic LH2 pressure vessel & insulation ribs
  m.part('cryo_vessel').cylinder(0, 0.50, 0, 0.34, 0.34, 0.72, 14, TILES.DRUM, TILES.DRUM, 'y');
  m.part('insulation_band_low').hollowRing(0, 0.31, 0, 0.365, 0.32, 0.065, 14, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('insulation_band_high').hollowRing(0, 0.69, 0, 0.365, 0.32, 0.065, 14, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('hazard_waist').hollowRing(0, 0.50, 0, 0.358, 0.32, 0.075, 14, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'y');

  // Front illuminated LH2 level sight-gauge (+Z) & side transfer pipe
  m.part('gauge_housing').box(0, 0.50, 0.36, 0.14, 0.54, 0.06, TILES.CASING);
  m.part('level_column').box(0, 0.50, 0.398, 0.07, 0.46, 0.016, TILES.DISPLAY);
  m.part('gauge_glass').box(0, 0.50, 0.415, 0.09, 0.48, 0.016, TILES.GLASS);
  m.part('feed_pipe').pipePath([[0.28, 0.14, -0.26], [0.37, 0.26, -0.26], [0.37, 0.74, -0.26], [0.28, 0.86, -0.26]], 0.032, 8, TILES.PIPE);
  return m;
}

/** Tall 1x2x1 pressurized cryogenic LH2 cylinder in exoskeleton frame with anti-slosh collar. */
export function buildFuelTankMedium(): MeshBuilder {
  const m = createBuilder([1, 2, 1]);
  m.part('tank_cage').cage(-0.47, 0.015, -0.47, 0.47, 0.985, 0.47, 0.068, TILES.FRAME, TILES.HAZARD, 'corner_collars');
  m.part('bottom_cap').cylinder(0, 0.06, 0, 0.32, 0.28, 0.09, 12, TILES.DARK, TILES.DARK, 'y');
  m.part('top_cap').cylinder(0, 0.94, 0, 0.28, 0.32, 0.09, 12, TILES.DARK, TILES.DARK, 'y');

  // Tall LH2 pressure cylinder + 3 stiffening rings
  m.part('cryo_cylinder').cylinder(0, 0.50, 0, 0.34, 0.34, 0.80, 14, TILES.DRUM, TILES.DRUM, 'y');
  for (const [ry, label] of [
    [0.24, 'ring_lower'],
    [0.50, 'ring_mid'],
    [0.76, 'ring_upper'],
  ] as const) {
    m.part(label).hollowRing(0, ry, 0, 0.368, 0.32, 0.045, 14, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y');
  }

  // Tall front & back glowing LH2 sight-gauges + twin side manifolds
  for (const [sz, dir] of [[1, 'front'], [-1, 'back']] as const) {
    m.part(`gauge_bezel_${dir}`).box(0, 0.50, sz * 0.36, 0.14, 0.64, 0.055, TILES.CASING);
    m.part(`fuel_bar_${dir}`).box(0, 0.50, sz * 0.395, 0.075, 0.56, 0.014, TILES.DISPLAY);
    m.part(`sight_glass_${dir}`).box(0, 0.50, sz * 0.412, 0.095, 0.58, 0.014, TILES.GLASS);
  }
  m.part('manifold_pipes');
  for (const sx of [-1, 1]) {
    m.pipePath([[sx * 0.28, 0.12, 0], [sx * 0.39, 0.20, 0], [sx * 0.39, 0.80, 0], [sx * 0.28, 0.88, 0]], 0.03, 8, TILES.PIPE);
  }
  return m;
}

/** Massive 2x2x2 quad-cylinder cryogenic LH2 tank cluster in heavy girder cage. */
export function buildFuelTankLarge(): MeshBuilder {
  const m = createBuilder([2, 2, 2]);
  m.part('girder_cage').cage(-0.48, 0.015, -0.48, 0.48, 0.985, 0.48, 0.055, TILES.FRAME, TILES.HAZARD, 'corner_collars');
  m.part('base_header').box(0, 0.06, 0, 0.82, 0.08, 0.82, TILES.DARK);
  m.part('top_header').box(0, 0.94, 0, 0.82, 0.08, 0.82, TILES.CASING);
  m.part('mid_catwalk_band').hollowRing(0, 0.50, 0, 0.45, 0.36, 0.05, 8, TILES.FRAME, TILES.FRAME, TILES.FRAME, 'y', undefined, 0.45, 0.36, Math.PI / 8);

  // 4 clustered vertical cryogenic LH2 spheres/drums + dome caps
  const quads = [
    [-0.21, -0.21, 'nw'],
    [0.21, -0.21, 'ne'],
    [-0.21, 0.21, 'sw'],
    [0.21, 0.21, 'se'],
  ] as const;
  for (const [qx, qz, tag] of quads) {
    m.part(`vessel_${tag}`).cylinder(qx, 0.50, qz, 0.185, 0.185, 0.80, 12, TILES.DRUM, TILES.DRUM, 'y');
    m.part(`collar_${tag}`).hollowRing(qx, 0.50, qz, 0.20, 0.17, 0.06, 12, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y');
  }

  // Central cross-manifold core + front & rear illuminated level sight-gauges
  m.part('central_column').cylinder(0, 0.50, 0, 0.08, 0.08, 0.82, 10, TILES.PIPE, TILES.PIPE, 'y');
  for (const [sz, dir] of [[1, 'front'], [-1, 'back']] as const) {
    m.part(`gauge_housing_${dir}`).box(0, 0.50, sz * 0.405, 0.13, 0.62, 0.05, TILES.CASING);
    m.part(`level_bar_${dir}`).box(0, 0.50, sz * 0.436, 0.07, 0.54, 0.012, TILES.DISPLAY);
    m.part(`gauge_glass_${dir}`).box(0, 0.50, sz * 0.45, 0.09, 0.56, 0.012, TILES.GLASS);
  }
  return m;
}

/** Gimbaled 1x1x1 ship hull searchlight (+Y front!): hull base (-Y), U-yoke & +Y parabolic beam. */
export function buildSpotlightSmall(): MeshBuilder {
  const m = createBuilder();
  m.part('hull_base').cylinder(0, 0.06, 0, 0.40, 0.35, 0.12, 12, TILES.DARK, TILES.DARK, 'y');
  m.part('swivel_ring').cylinder(0, 0.16, 0, 0.26, 0.24, 0.08, 12, TILES.ACCENT, TILES.ACCENT, 'y');

  // Pan-tilt U-yoke cradling finned searchlight drum aimed along +Y
  m.part('yoke_bridge').box(0, 0.24, 0, 0.46, 0.08, 0.18, TILES.FRAME);
  m.part('yoke_arm_left').box(-0.27, 0.45, 0, 0.08, 0.44, 0.16, TILES.FRAME);
  m.part('yoke_arm_right').box(0.27, 0.45, 0, 0.08, 0.44, 0.16, TILES.FRAME);
  m.part('trunnion_pins').cylinder(0, 0.54, 0, 0.045, 0.045, 0.64, 8, TILES.PIPE, TILES.PIPE, 'x');

  // Finned searchlight barrel, reflector bezel, glowing arc emitter & clear armored lens (+Y)
  m.part('lamp_housing').cylinder(0, 0.52, 0, 0.20, 0.24, 0.34, 14, TILES.CASING, TILES.CASING, 'y');
  m.part('cooling_collar').hollowRing(0, 0.44, 0, 0.255, 0.19, 0.12, 14, TILES.VENT, TILES.VENT, TILES.VENT, 'y');
  m.part('reflector_hood').hollowRing(
    0, 0.80, 0, 0.28, 0.21, 0.24, 14,
    TILES.FRAME, TILES.ACCENT, TILES.HAZARD, 'y',
    undefined, 0.31, 0.24, 0,
    { inner: 'reflector_cone', cap: 'hood_rim' },
  );
  m.part('arc_emitter').cylinder(0, 0.72, 0, 0.20, 0.20, 0.05, 14, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('lens_glass').cylinder(0, 0.86, 0, 0.23, 0.23, 0.035, 14, TILES.GLASS, TILES.GLASS, 'y');
  return m;
}

/** Heavy 2x1x2 quad-beam capital-ship floodlight battery (+Y front!) with radiator banks. */
export function buildSpotlightLarge(): MeshBuilder {
  const m = createBuilder([2, 1, 2]);
  m.part('hull_mount').frustum(0, 0, 0, 0.46, 0.46, 0.40, 0.40, 0.16, TILES.DARK, TILES.DARK, TILES.DARK);
  m.part('turret_ring').cylinder(0, 0.21, 0, 0.34, 0.32, 0.10, 14, TILES.ACCENT, TILES.ACCENT, 'y');

  // Heavy trunnion cradle & finned quad-projector chassis aiming +Y
  m.part('trunnion_left').box(-0.39, 0.43, 0, 0.06, 0.44, 0.26, TILES.FRAME);
  m.part('trunnion_right').box(0.39, 0.43, 0, 0.06, 0.44, 0.26, TILES.FRAME);
  m.part('array_chassis').box(0, 0.47, 0, 0.64, 0.36, 0.64, {
    all: TILES.CASING,
    left: TILES.VENT,
    right: TILES.VENT,
    parts: { left: 'heatsink_left', right: 'heatsink_right' },
  });
  m.part('hazard_bumper').hollowRing(0, 0.67, 0, 0.44, 0.36, 0.036, 8, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'y', undefined, 0.44, 0.36, Math.PI / 8);

  // 4 independent high-output projector barrels facing +Y
  const pods = [
    [-0.17, -0.17, '1'],
    [0.17, -0.17, '2'],
    [-0.17, 0.17, '3'],
    [0.17, 0.17, '4'],
  ] as const;
  for (const [px, pz, idx] of pods) {
    m.part(`bezel_${idx}`).hollowRing(px, 0.81, pz, 0.135, 0.095, 0.24, 12, TILES.FRAME, TILES.ACCENT, TILES.FRAME, 'y', undefined, undefined, undefined, 0, {
      inner: `reflector_${idx}`,
    });
    m.part(`emitter_${idx}`).cylinder(px, 0.74, pz, 0.092, 0.092, 0.04, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');
    m.part(`lens_glass_${idx}`).cylinder(px, 0.88, pz, 0.092, 0.092, 0.03, 12, TILES.GLASS, TILES.GLASS, 'y');
  }
  return m;
}
