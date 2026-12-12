// Volumetric 3D geometries for Spacebox 0.1.6 Machines (4), Devices (1), Logistics (1),
// Armored Crates & Lockers (4), and Explosives (2).
// Coordinates: x, z in [-0.5, 0.5], y in [0, 1].
import { MeshBuilder, type Vec3 } from './mechworks-mesh';
import { TILES } from './mechworks-tex';

function createBuilder(scale: Vec3 = [1, 1, 1]): MeshBuilder {
  const m = new MeshBuilder(scale);
  m.setGlassTile(TILES.GLASS);
  return m;
}

/** Dual-rail automated component assembly gantry with conveyor bed, X-Y pick bridge & front terminal. */
export function buildAssembler(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.47, 0.02, -0.47, 0.47, 0.96, 0.47, 0.068, TILES.FRAME);
  m.part('base_cabinet').box(0, 0.16, -0.02, 0.78, 0.24, 0.76, {
    all: TILES.CASING,
    back: TILES.VENT,
    parts: { back: 'exhaust_grille' },
  });

  // Slotted linear conveyor bed + workpieces
  m.part('conveyor_bed').box(0, 0.31, -0.02, 0.74, 0.05, 0.46, TILES.DARK);
  m.part('conveyor_rollers');
  for (const rx of [-0.26, -0.08, 0.10, 0.28]) {
    m.cylinder(rx, 0.345, -0.02, 0.026, 0.026, 0.42, 8, TILES.PIPE, TILES.PIPE, 'z');
  }
  m.part('workpiece_carrier').box(-0.04, 0.39, -0.02, 0.24, 0.04, 0.24, {
    all: TILES.ACCENT,
    top: TILES.DISPLAY,
    parts: { top: 'circuit_substrate' },
  });

  // Overhead X-Y gantry rails & dual pick-and-place servo heads
  m.part('gantry_rails');
  m.box(-0.35, 0.64, -0.02, 0.06, 0.62, 0.08, TILES.FRAME);
  m.box(0.35, 0.64, -0.02, 0.06, 0.62, 0.08, TILES.FRAME);
  m.part('gantry_bridge').box(0, 0.84, -0.02, 0.64, 0.08, 0.14, TILES.CASING);
  m.part('servo_carriage').box(-0.04, 0.74, -0.02, 0.26, 0.12, 0.18, TILES.ACCENT);
  m.part('spindle_left').cylinder(-0.10, 0.60, -0.02, 0.032, 0.022, 0.16, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('spindle_right').cylinder(0.02, 0.60, -0.02, 0.032, 0.022, 0.16, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('laser_nozzle').cylinder(-0.10, 0.49, -0.02, 0.02, 0.008, 0.06, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // Front operator status terminal (+Z) & protective clear acrylic hood
  m.part('terminal_bezel').box(
    0, 0.27, 0.39, 0.46, 0.16, 0.07,
    { all: TILES.FRAME, front: TILES.DISPLAY, parts: { front: 'terminal_screen' } },
    { rx: -0.32 },
  );
  m.part('safety_shield_glass').box(0, 0.62, 0.36, 0.68, 0.44, 0.02, TILES.GLASS);
  m.part('feed_conduit').pipePath([[-0.28, 0.28, -0.32], [-0.28, 0.84, -0.32], [-0.14, 0.84, -0.09]], 0.028, 8, TILES.PIPE);
  return m;
}

/** High-speed dual-arm precision nanofabricator with rotary index table & cleanroom viewport. */
export function buildEnhancedAssembler(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.48, 0.02, -0.48, 0.48, 0.98, 0.48, 0.075, TILES.FRAME, TILES.HAZARD, 'corner_collars');
  m.part('base_plinth').box(0, 0.11, 0, 0.80, 0.16, 0.80, TILES.DARK);

  // Rotary index turntable & glowing wafer chuck
  m.part('index_turntable').cylinder(0, 0.23, -0.03, 0.26, 0.28, 0.08, 12, TILES.DRUM, TILES.DRUM, 'y');
  m.part('wafer_chuck').cylinder(0, 0.29, -0.03, 0.17, 0.17, 0.04, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // Twin articulated robotic assembly arms flanking turntable
  for (const [sx, side] of [[-1, 'left'], [1, 'right']] as const) {
    const basePt: Vec3 = [sx * 0.30, 0.32, -0.18];
    const elbowPt: Vec3 = [sx * 0.24, 0.62, -0.10];
    const wristPt: Vec3 = [sx * 0.11, 0.46, -0.02];
    m.part(`turret_${side}`).cylinder(basePt[0], 0.26, basePt[2], 0.065, 0.075, 0.12, 8, TILES.CASING, TILES.CASING, 'y');
    m.part(`boom_${side}`).strut(basePt, elbowPt, 0.056, 0.056, TILES.ACCENT);
    m.part(`knuckle_${side}`).cylinder(elbowPt[0], elbowPt[1], elbowPt[2], 0.046, 0.046, 0.09, 8, TILES.FRAME, TILES.FRAME, 'x');
    m.part(`forearm_${side}`).strut(elbowPt, wristPt, 0.042, 0.042, TILES.PIPE);
    m.part(`effector_${side}`).cylinder(wristPt[0], wristPt[1] - 0.04, wristPt[2], 0.026, 0.012, 0.07, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  }

  // Overhead lithography turret + rear cleanroom filter unit + front glass bay
  m.part('litho_bridge').box(0, 0.87, -0.04, 0.74, 0.09, 0.24, TILES.CASING);
  m.part('litho_projector').hollowRing(
    0, 0.76, -0.03, 0.14, 0.07, 0.12, 12,
    TILES.ACCENT, TILES.DISPLAY, TILES.ACCENT, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'litho_beam' },
  );
  m.part('hepa_filter').box(0, 0.56, -0.34, 0.58, 0.52, 0.12, TILES.VENT);
  m.part('console_housing').box(
    0, 0.24, 0.37, 0.52, 0.15, 0.10,
    { all: TILES.CASING, front: TILES.DISPLAY, parts: { front: 'console_screen' } },
    { rx: -0.34 },
  );
  m.part('cleanroom_glass').box(0, 0.60, 0.37, 0.68, 0.46, 0.02, TILES.GLASS);
  return m;
}

/** Heavy tool & armor maintenance bench with clamping cradle, grinder wheel & overhead tool rack. */
export function buildRepairBench(): MeshBuilder {
  const m = createBuilder();
  for (const [sx, sz, name] of [
    [-1, -1, 'leg_bl'],
    [1, -1, 'leg_br'],
    [-1, 1, 'leg_fl'],
    [1, 1, 'leg_fr'],
  ] as const) {
    m.part(name).box(sx * 0.41, 0.235, sz * 0.37, 0.10, 0.47, 0.10, TILES.FRAME);
  }
  m.part('parts_chest').box(-0.10, 0.22, -0.02, 0.52, 0.26, 0.62, {
    all: TILES.CASING,
    front: TILES.HAZARD,
    parts: { front: 'chest_drawer' },
  });
  m.part('bench_deck').box(0, 0.51, 0, 0.94, 0.07, 0.88, {
    all: TILES.FRAME,
    top: TILES.PANEL,
    parts: { top: 'anvil_plate' },
  });

  // Hydraulic armor clamping cradle (+X) & motorized bench grinder (-X)
  m.part('clamp_base').box(0.24, 0.59, 0.10, 0.24, 0.09, 0.28, TILES.DARK);
  m.part('clamp_jaws');
  m.box(0.16, 0.67, 0.10, 0.05, 0.10, 0.22, TILES.ACCENT);
  m.box(0.32, 0.67, 0.10, 0.05, 0.10, 0.22, TILES.ACCENT);

  m.part('grinder_motor').cylinder(-0.26, 0.63, 0.12, 0.075, 0.075, 0.18, 10, TILES.CASING, TILES.CASING, 'x');
  m.part('grinder_wheel').cylinder(-0.14, 0.63, 0.12, 0.11, 0.11, 0.04, 12, TILES.DRUM, TILES.DRUM, 'x');

  // Rear pegboard upright gantry & hanging torque tools
  m.part('rack_uprights');
  m.box(-0.38, 0.76, -0.34, 0.07, 0.44, 0.07, TILES.FRAME);
  m.box(0.38, 0.76, -0.34, 0.07, 0.44, 0.07, TILES.FRAME);
  m.part('rack_backboard').box(0, 0.77, -0.34, 0.68, 0.32, 0.04, TILES.VENT);
  m.part('overhead_shelf').box(0, 0.95, -0.28, 0.84, 0.05, 0.18, TILES.CASING);
  m.part('air_hose').pipePath([[0.32, 0.22, -0.28], [0.40, 0.56, -0.28], [0.28, 0.62, 0.10]], 0.025, 8, TILES.PIPE);
  return m;
}

/** Ultrasonic parasite deterrent emitter spire with stacked transducer rings & glowing pulse core. */
export function buildParasiteRepellent(): MeshBuilder {
  const m = createBuilder();
  m.part('base_oct').cylinder(0, 0.07, 0, 0.42, 0.34, 0.14, 8, TILES.CASING, TILES.CASING, 'y', Math.PI / 8);
  m.part('hazard_skirt').hollowRing(0, 0.16, 0, 0.36, 0.24, 0.05, 8, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'y', undefined, 0.36, 0.24, Math.PI / 8);

  // Glowing ultrasonic bio-frequency core visible between stacked acoustic transducer baffles
  m.part('pulse_core').cylinder(0, 0.54, 0, 0.11, 0.09, 0.64, 10, TILES.DISPLAY, TILES.DISPLAY, 'y');
  for (let i = 0; i < 3; i++) {
    const ry = 0.32 + i * 0.18;
    const rOut = 0.30 - i * 0.035;
    m.part(`transducer_ring_${i + 1}`).hollowRing(
      0, ry, 0, rOut, 0.13, 0.065, 12,
      TILES.DRUM, TILES.DARK, TILES.DRUM, 'y',
      undefined, rOut * 0.9, 0.13, 0,
      { inner: `transducer_bore_${i + 1}` },
    );
  }

  // 4 external structural wave-guide struts & top resonator dome
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.part(`waveguide_strut_${i + 1}`).strut(
      [Math.cos(a) * 0.33, 0.14, Math.sin(a) * 0.33],
      [Math.cos(a) * 0.19, 0.86, Math.sin(a) * 0.19],
      0.052, 0.052, TILES.FRAME,
    );
  }
  m.part('resonator_crown').cylinder(0, 0.90, 0, 0.22, 0.12, 0.10, 12, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('beacon_cap').cylinder(0, 0.975, 0, 0.07, 0.05, 0.05, 10, TILES.DISPLAY, TILES.DISPLAY, 'y');
  return m;
}

/** Navigation waypoint transponder mast with battery pods, lattice struts & holo beacon lantern. */
export function buildWaypointBeacon(): MeshBuilder {
  const m = createBuilder();
  m.part('anchor_pad').frustum(0, 0, 0, 0.44, 0.44, 0.34, 0.34, 0.12, TILES.FRAME, TILES.FRAME, TILES.FRAME);
  m.part('telemetry_hub').box(0, 0.22, 0, 0.52, 0.20, 0.52, {
    all: TILES.CASING,
    front: TILES.DISPLAY,
    back: TILES.DISPLAY,
    parts: { front: 'hub_readout', back: 'hub_readout' },
  });
  m.part('battery_pods');
  for (const sx of [-0.33, 0.33]) {
    m.cylinder(sx, 0.24, 0, 0.075, 0.075, 0.20, 8, TILES.DRUM, TILES.DRUM, 'y');
  }

  // Tapered lattice mast + omni-directional transponder collars
  m.part('mast_core').cylinder(0, 0.54, 0, 0.075, 0.055, 0.46, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('lattice_legs');
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.strut(
      [Math.cos(a) * 0.22, 0.32, Math.sin(a) * 0.22],
      [Math.cos(a) * 0.12, 0.74, Math.sin(a) * 0.12],
      0.042, 0.042, TILES.FRAME,
    );
  }
  m.part('signal_collar').hollowRing(0, 0.56, 0, 0.22, 0.14, 0.055, 12, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y');

  // Glowing waypoint prism inside clear glass lantern + top whip aerial
  m.part('lantern_base').cylinder(0, 0.76, 0, 0.16, 0.16, 0.04, 12, TILES.CASING, TILES.CASING, 'y');
  m.part('waypoint_prism').cylinder(0, 0.85, 0, 0.085, 0.085, 0.14, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('lantern_glass').hollowRing(0, 0.85, 0, 0.145, 0.12, 0.14, 12, TILES.GLASS, TILES.GLASS, TILES.GLASS, 'y');
  m.part('lantern_cap').cylinder(0, 0.945, 0, 0.16, 0.06, 0.05, 12, TILES.HAZARD, TILES.HAZARD, 'y');
  return m;
}

/** 6-way programmable optical item sorter manifold with scanner chamber & color-coded ports. */
export function buildItemSorter(): MeshBuilder {
  const m = createBuilder();
  m.part('scanner_chamber').box(0, 0.50, 0, 0.52, 0.52, 0.52, TILES.CASING);
  m.part('optical_ring').hollowRing(0, 0.50, 0, 0.33, 0.26, 0.12, 12, TILES.DISPLAY, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // Continuous 3-axis internal throats + 6 flanged sorting nozzles
  m.part('throat_y').cylinder(0, 0.50, 0, 0.15, 0.15, 0.86, 10, TILES.PIPE, TILES.PIPE, 'y');
  m.part('throat_x').cylinder(0, 0.50, 0, 0.14, 0.14, 0.88, 10, TILES.PIPE, TILES.PIPE, 'x');
  m.part('throat_z').cylinder(0, 0.50, 0, 0.14, 0.14, 0.88, 10, TILES.PIPE, TILES.PIPE, 'z');

  m.part('intake_down').hollowRing(
    0, 0.07, 0, 0.32, 0.14, 0.14, 12,
    TILES.HAZARD, TILES.DARK, TILES.HAZARD, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'bore_down' },
  );
  m.part('pass_up').hollowRing(
    0, 0.93, 0, 0.28, 0.14, 0.14, 12,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'bore_up' },
  );
  for (const [ax, sx, sz, dir] of [
    ['x', 1, 0, 'east'],
    ['x', -1, 0, 'west'],
    ['z', 0, 1, 'south'],
    ['z', 0, -1, 'north'],
  ] as const) {
    m.part(`divert_${dir}`).hollowRing(
      sx * 0.44, 0.50, sz * 0.44, 0.23, 0.12, 0.12, 12,
      TILES.FRAME, TILES.DARK, TILES.FRAME, ax,
      undefined, undefined, undefined, 0,
      { inner: `bore_${dir}` },
    );
  }

  // Corner logic processor modules
  m.part('logic_pods');
  for (const sx of [-0.23, 0.23]) {
    for (const sz of [-0.23, 0.23]) {
      m.box(sx, 0.73, sz, 0.11, 0.11, 0.11, TILES.FRAME);
    }
  }
  return m;
}

/** Blast-reinforced aerospace aluminium crate with heavy corner armor & dual-cam locking bar. */
export function buildArmoredAluminiumCrate(): MeshBuilder {
  const m = createBuilder();
  m.part('armor_cage').cage(-0.49, 0.01, -0.49, 0.49, 0.97, 0.49, 0.095, TILES.FRAME, TILES.ACCENT, 'corner_plates');
  m.part('cargo_hull').box(0, 0.49, 0, 0.77, 0.78, 0.77, {
    all: TILES.VENT,
    top: TILES.CASING,
    bottom: TILES.DARK,
    parts: { top: 'lid_deck', bottom: 'crate_base' },
  });
  m.part('lid_armor').frustum(0, 0.88, 0, 0.38, 0.38, 0.31, 0.31, 0.11, TILES.CASING, TILES.DRUM, undefined, undefined, {
    top: 'lid_cap',
  });

  // Heavy blast ribs & front cam-lock bar (+Z)
  m.part('blast_ribs');
  for (const side of [-0.405, 0.405]) {
    m.box(side, 0.49, -0.18, 0.045, 0.68, 0.09, TILES.CASING);
    m.box(side, 0.49, 0.18, 0.045, 0.68, 0.09, TILES.CASING);
  }
  m.part('cam_rod_left').cylinder(-0.20, 0.49, 0.425, 0.03, 0.03, 0.68, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('cam_rod_right').cylinder(0.20, 0.49, 0.425, 0.03, 0.03, 0.68, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('latch_plate').box(0, 0.49, 0.435, 0.52, 0.14, 0.045, TILES.HAZARD);
  return m;
}

/** Bunker-grade riveted iron blast crate with corner buttresses, cross-bands & deadbolt latch. */
export function buildArmoredIronCrate(): MeshBuilder {
  const m = createBuilder();
  m.part('skid_base').box(0, 0.04, 0, 0.92, 0.08, 0.92, TILES.DARK);
  m.part('armor_cage').cage(-0.48, 0.08, -0.48, 0.48, 0.98, 0.48, 0.095, TILES.FRAME, TILES.HAZARD, 'hazard_bumpers');
  m.part('vault_hull').box(0, 0.53, 0, 0.75, 0.74, 0.75, {
    all: TILES.CASING,
    top: TILES.DRUM,
    parts: { top: 'armor_roof' },
  });

  // Cross-bolted blast bands on sides & rear + reinforced front deadbolt assembly (+Z)
  m.part('belly_armor');
  m.box(0, 0.36, -0.405, 0.76, 0.09, 0.05, TILES.FRAME);
  m.box(0, 0.70, -0.405, 0.76, 0.09, 0.05, TILES.FRAME);
  m.box(-0.405, 0.53, 0, 0.05, 0.12, 0.76, TILES.FRAME);
  m.box(0.405, 0.53, 0, 0.05, 0.12, 0.76, TILES.FRAME);

  m.part('front_escort_plate').box(0, 0.53, 0.405, 0.58, 0.48, 0.05, TILES.DRUM);
  m.part('deadbolt_bar').cylinder(0, 0.53, 0.45, 0.038, 0.038, 0.54, 8, TILES.PIPE, TILES.PIPE, 'x');
  m.part('lock_housing').box(0, 0.53, 0.46, 0.18, 0.20, 0.05, TILES.ACCENT);
  return m;
}

/** Mil-spec titanium blast vault with shock-absorber ribs & front rotary locking wheel. */
export function buildArmoredTitaniumCrate(): MeshBuilder {
  const m = createBuilder();
  m.part('shock_plinth').box(0, 0.055, 0, 0.92, 0.11, 0.92, TILES.DARK);
  m.part('crown_armor').box(0, 0.935, 0, 0.92, 0.11, 0.92, TILES.FRAME);
  m.part('octagon_shell').cylinder(0, 0.495, 0, 0.455, 0.455, 0.77, 8, TILES.CASING, TILES.CASING, 'y', Math.PI / 8);

  // Heavy external corner shock-absorber pillars & mid-height damper clamps
  m.part('corner_buttresses');
  for (const sx of [-0.415, 0.415]) {
    for (const sz of [-0.415, 0.415]) {
      m.box(sx, 0.495, sz, 0.12, 0.78, 0.12, TILES.FRAME);
    }
  }
  m.part('shock_collars');
  for (const sx of [-0.415, 0.415]) {
    for (const sz of [-0.415, 0.415]) {
      m.box(sx, 0.30, sz, 0.145, 0.08, 0.145, TILES.ACCENT);
      m.box(sx, 0.69, sz, 0.145, 0.08, 0.145, TILES.ACCENT);
    }
  }

  // Front armored hatch, locking dogs & rotary vault handwheel (+Z)
  m.part('vault_hatch').box(0, 0.495, 0.425, 0.54, 0.58, 0.05, TILES.DRUM);
  m.part('wheel_hub').cylinder(0, 0.495, 0.46, 0.055, 0.055, 0.05, 10, TILES.PIPE, TILES.PIPE, 'z');
  m.part('vault_wheel').hollowRing(0, 0.495, 0.475, 0.17, 0.125, 0.035, 12, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'z');
  m.part('hazard_seal').box(0, 0.81, 0.435, 0.44, 0.055, 0.04, TILES.HAZARD);
  return m;
}

/** Tall 1x2x1 crew gear locker with louvered upper/lower doors, recessed handle & sloped canopy. */
export function buildPersonnelLocker(): MeshBuilder {
  const m = createBuilder([1, 2, 1]);
  m.part('kick_plinth').box(0, 0.035, 0, 0.88, 0.07, 0.82, TILES.DARK);
  m.part('locker_cabinet').box(0, 0.49, -0.03, 0.86, 0.84, 0.76, {
    all: TILES.CASING,
    top: TILES.FRAME,
    parts: { top: 'cabinet_top' },
  });
  m.part('sloped_canopy').frustum(0, 0.91, -0.03, 0.43, 0.38, 0.38, 0.32, 0.07, TILES.FRAME, TILES.FRAME);

  // Corner vertical frame stiles & twin upper/lower ventilated locker doors (+Z)
  m.part('frame_stiles');
  for (const sx of [-0.415, 0.415]) {
    m.box(sx, 0.49, 0.375, 0.05, 0.82, 0.04, TILES.FRAME);
  }
  m.part('upper_door').box(0, 0.70, 0.365, 0.74, 0.37, 0.035, {
    all: TILES.PANEL,
    front: TILES.VENT,
    parts: { front: 'upper_louvers' },
  });
  m.part('lower_door').box(0, 0.28, 0.365, 0.74, 0.39, 0.035, {
    all: TILES.PANEL,
    front: TILES.VENT,
    parts: { front: 'lower_louvers' },
  });

  // Latch escutcheon, vertical grab handle & name card holder
  m.part('latch_escutcheon').box(0.26, 0.50, 0.392, 0.10, 0.14, 0.025, TILES.DARK);
  m.part('door_handle').cylinder(0.26, 0.50, 0.42, 0.018, 0.018, 0.11, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('nameplate').box(0, 0.83, 0.392, 0.26, 0.045, 0.02, TILES.ACCENT);
  m.part('side_stiffeners');
  for (const sx of [-0.445, 0.445]) {
    m.box(sx, 0.49, -0.03, 0.03, 0.74, 0.54, TILES.FRAME);
  }
  return m;
}

/** Shaped-charge mining demolition canister on anchored drill cradle with downward blast cone. */
export function buildCobaltMiningBomb(): MeshBuilder {
  const m = createBuilder();
  // Open ring blast skid allowing shaped charge to fire downward (-Y)
  m.part('blast_ring_base').hollowRing(0, 0.05, 0, 0.43, 0.24, 0.10, 8, TILES.DARK, TILES.DARK, TILES.DARK, 'y', undefined, 0.43, 0.24, Math.PI / 8);
  m.part('anchor_legs');
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.strut(
      [Math.cos(a) * 0.37, 0.09, Math.sin(a) * 0.37],
      [Math.cos(a) * 0.25, 0.44, Math.sin(a) * 0.25],
      0.065, 0.065, TILES.FRAME,
    );
  }

  // Downward conical shaped-charge liner + vertical ribbed cobalt charge drum
  m.part('shaped_charge_cone').cylinder(0, 0.21, 0, 0.13, 0.27, 0.20, 12, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('charge_drum').cylinder(0, 0.53, 0, 0.27, 0.27, 0.44, 12, TILES.DRUM, TILES.DRUM, 'y');
  m.part('hazard_belt').hollowRing(0, 0.53, 0, 0.295, 0.25, 0.12, 12, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'y');
  m.part('top_dome').cylinder(0, 0.80, 0, 0.27, 0.18, 0.10, 12, TILES.CASING, TILES.CASING, 'y');

  // Roll-cage carry handles & mechanical detonator timer box (+Z)
  m.part('carry_handles').pipePath([[-0.18, 0.84, 0], [-0.18, 0.96, 0], [0.18, 0.96, 0], [0.18, 0.84, 0]], 0.028, 8, TILES.PIPE);
  m.part('detonator_box').box(0, 0.54, 0.31, 0.22, 0.20, 0.08, {
    all: TILES.CASING,
    front: TILES.HAZARD,
    parts: { front: 'detonator_dial' },
  });
  return m;
}

/** High-yield thulium ordnance warhead on reinforced twin-cradle skid with swept tail shroud. */
export function buildThuliumBomb(): MeshBuilder {
  const m = createBuilder();
  m.part('skid_deck').box(0, 0.05, 0, 0.72, 0.09, 0.88, TILES.DARK);
  for (const cz of [-0.24, 0.24]) {
    m.part('cradle_saddles').frustum(0, 0.095, cz, 0.32, 0.065, 0.24, 0.065, 0.16, TILES.CASING, TILES.CASING);
    m.part('cradle_struts').strut([-0.26, 0.13, cz], [-0.18, 0.38, cz], 0.068, 0.068, TILES.FRAME);
    m.part('cradle_struts').strut([0.26, 0.13, cz], [0.18, 0.38, cz], 0.068, 0.068, TILES.FRAME);
  }

  // Heavy multi-stage thulium warhead core + twin hazard rings + armored percussion fuse
  m.part('warhead_drum').cylinder(0, 0.50, -0.02, 0.26, 0.26, 0.44, 14, TILES.DRUM, TILES.DRUM, 'z');
  m.part('hazard_band_front').hollowRing(0, 0.50, 0.11, 0.282, 0.24, 0.075, 14, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'z');
  m.part('hazard_band_rear').hollowRing(0, 0.50, -0.15, 0.282, 0.24, 0.075, 14, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'z');
  m.part('nose_cone').cylinder(0, 0.50, 0.29, 0.26, 0.12, 0.18, 14, TILES.ACCENT, TILES.ACCENT, 'z');
  m.part('fuse_cap').cylinder(0, 0.50, 0.425, 0.12, 0.035, 0.09, 10, TILES.PIPE, TILES.PIPE, 'z');
  m.part('tail_taper').cylinder(0, 0.50, -0.32, 0.14, 0.26, 0.16, 14, TILES.CASING, TILES.CASING, 'z');

  // Cruciform tail vanes & box-shroud stabilizer fins (-Z)
  m.part('tail_vanes');
  m.box(0, 0.50, -0.38, 0.46, 0.034, 0.13, TILES.FRAME);
  m.box(0, 0.50, -0.38, 0.034, 0.46, 0.138, TILES.FRAME);
  m.part('fin_1').box(0, 0.76, -0.38, 0.476, 0.042, 0.172, TILES.HAZARD);
  m.part('fin_2').box(0, 0.24, -0.38, 0.476, 0.042, 0.172, TILES.HAZARD);
  m.part('fin_3').box(-0.26, 0.50, -0.38, 0.042, 0.562, 0.158, TILES.HAZARD);
  m.part('fin_4').box(0.26, 0.50, -0.38, 0.042, 0.562, 0.158, TILES.HAZARD);

  m.part('hoist_spine').box(0, 0.79, 0, 0.12, 0.07, 0.32, TILES.ACCENT);
  return m;
}
