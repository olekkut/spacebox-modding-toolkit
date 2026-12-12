// Volumetric 3D geometries for Spacebox Default Machines (8) and Devices (5).
// Coordinates: x, z in [-0.5, 0.5], y in [0, 1]. Front-facing blocks point toward +Z.
import { MeshBuilder, type Rot3, type Vec3 } from './mechworks-mesh';
import { TILES } from './mechworks-tex';

function createBuilder(): MeshBuilder {
  const m = new MeshBuilder();
  m.setGlassTile(TILES.GLASS);
  return m;
}

function rotPoint3(p: Vec3, rot: Rot3): Vec3 {
  let [x, y, z] = p;
  const ox = rot.ox ?? 0, oy = rot.oy ?? 0, oz = rot.oz ?? 0;
  x -= ox; y -= oy; z -= oz;
  if (rot.rx) {
    const c = Math.cos(rot.rx), s = Math.sin(rot.rx);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (rot.ry) {
    const c = Math.cos(rot.ry), s = Math.sin(rot.ry);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rot.rz) {
    const c = Math.cos(rot.rz), s = Math.sin(rot.rz);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x + ox, y + oy, z + oz];
}

/** Open exoskeleton gantry with slotted vice bench, articulated weld arm, holo CRT & drawer. */
export function buildCraftingTable(): MeshBuilder {
  const m = createBuilder();
  const legNames = [
    [-1, -1, 'leg_bl'],
    [1, -1, 'leg_br'],
    [-1, 1, 'leg_fl'],
    [1, 1, 'leg_fr'],
  ] as const;
  for (const [sx, sz, name] of legNames) {
    m.part(name).frustum(sx * 0.425, 0, sz * 0.425, 0.055, 0.055, 0.045, 0.045, 0.46, TILES.FRAME, undefined, TILES.FRAME);
  }
  m.part('lower_apron').box(0, 0.09, 0, 0.72, 0.05, 0.72, TILES.DARK);

  // Under-bench sliding tool drawer (+Z) with non-overlapping hazard faceplate & bar handle
  m.part('tool_drawer').box(-0.08, 0.35, 0.03, 0.56, 0.18, 0.66, TILES.CASING);
  m.part('drawer_hazard').box(-0.08, 0.35, 0.37, 0.48, 0.13, 0.025, TILES.HAZARD);
  m.part('drawer_handle').box(-0.08, 0.35, 0.40, 0.20, 0.035, 0.03, TILES.ACCENT);

  // Slotted heavy workbench deck (y = 0.46..0.54)
  m.part('workbench_frame').box(0, 0.50, 0, 0.94, 0.08, 0.94, {
    all: TILES.FRAME,
    top: TILES.ACCENT,
    parts: { top: 'workbench_surface' },
  });

  // Flush-mounted front-right mechanical vise
  m.part('vise_body').box(0.28, 0.58, 0.30, 0.18, 0.08, 0.22, TILES.CASING);
  m.part('vise_jaw_front').box(0.28, 0.64, 0.38, 0.16, 0.06, 0.055, TILES.FRAME);
  m.part('vise_jaw_back').box(0.28, 0.64, 0.22, 0.16, 0.06, 0.055, TILES.FRAME);
  m.part('vise_screw').cylinder(0.28, 0.58, 0.44, 0.02, 0.02, 0.09, 8, TILES.PIPE, TILES.PIPE, 'z');

  // Glowing blueprint grid under clear translucent glass cutting mat
  m.part('blueprint_grid').box(-0.08, 0.548, 0.08, 0.40, 0.014, 0.38, TILES.DISPLAY);
  m.part('cutting_mat_glass').box(-0.08, 0.562, 0.08, 0.44, 0.014, 0.42, TILES.GLASS);

  // Rear C-frame gantry & strut-locked 3-axis robotic welding arm (zero floating joints)
  m.part('gantry_column').box(-0.26, 0.72, -0.34, 0.14, 0.36, 0.14, TILES.FRAME);
  const pShoulder: Vec3 = [-0.26, 0.90, -0.34];
  const pElbow: Vec3 = [-0.15, 0.84, -0.05];
  const pWrist: Vec3 = [-0.06, 0.71, 0.08];
  m.part('arm_shoulder').cylinder(pShoulder[0], pShoulder[1], pShoulder[2], 0.085, 0.085, 0.15, 10, TILES.ACCENT, TILES.ACCENT, 'x');
  m.part('arm_upper').strut(pShoulder, pElbow, 0.075, 0.075, TILES.PIPE);
  m.part('arm_elbow').cylinder(pElbow[0], pElbow[1], pElbow[2], 0.06, 0.06, 0.12, 10, TILES.FRAME, TILES.FRAME, 'x');
  m.part('arm_forearm').strut(pElbow, pWrist, 0.058, 0.058, TILES.CASING);
  m.part('arm_wrist').cylinder(pWrist[0], pWrist[1], pWrist[2], 0.045, 0.045, 0.07, 10, TILES.FRAME, TILES.FRAME, 'y');
  m.part('welder_tip').cylinder(pWrist[0], pWrist[1] - 0.06, pWrist[2], 0.032, 0.015, 0.06, 10, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // Angled holo CRT mounted firmly on a vertical pedestal column
  m.part('monitor_stand').box(0.24, 0.60, -0.24, 0.14, 0.12, 0.12, TILES.FRAME);
  m.part('monitor_housing').box(
    0.24, 0.74, -0.24, 0.28, 0.22, 0.15,
    { all: TILES.CASING, front: TILES.DISPLAY, parts: { front: 'monitor_screen' } },
    { rx: -0.32, ry: -0.22 },
  );
  m.part('cable_conduit').pipePath(
    [[-0.33, 0.54, -0.35], [-0.41, 0.74, -0.35], [-0.28, 0.87, -0.34]],
    0.026, 8, TILES.PIPE,
  );
  return m;
}

/** Modular open exoskeleton frame with strut-anchored drive block & heat-sink vent module. */
export function buildBasicMachine(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.48, 0.02, -0.48, 0.48, 0.98, 0.48, 0.09, TILES.FRAME, TILES.HAZARD, 'corner_collars');
  m.part('floor_subframe').hollowRing(0, 0.055, 0, 0.36, 0.19, 0.05, 4, TILES.DARK, TILES.DARK, TILES.DARK, 'y', undefined, 0.36, 0.19, Math.PI / 4);

  // Central suspended cylindrical drive block + gearbox collar
  m.part('drive_drum').cylinder(0, 0.50, 0, 0.23, 0.23, 0.52, 12, TILES.DRUM, TILES.DRUM, 'y');
  m.part('gearbox_ring').hollowRing(
    0, 0.50, 0, 0.29, 0.21, 0.12, 12,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'gearbox_bore' },
  );

  // 8 exact corner-to-core tension struts locking gearbox squarely to cage corners
  m.part('tension_struts');
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      m.strut([sx * 0.42, 0.09, sz * 0.42], [sx * 0.15, 0.45, sz * 0.15], 0.06, 0.06, TILES.CASING);
      m.strut([sx * 0.42, 0.91, sz * 0.42], [sx * 0.15, 0.55, sz * 0.15], 0.06, 0.06, TILES.CASING);
    }
  }

  // Exposed cross-manifold fluid couplings + grounded side radiator fin box
  m.part('manifold_x').cylinder(0, 0.50, 0, 0.085, 0.085, 0.86, 10, TILES.PIPE, TILES.PIPE, 'x');
  m.part('manifold_z').cylinder(0, 0.50, 0, 0.085, 0.085, 0.86, 10, TILES.PIPE, TILES.PIPE, 'z');
  m.part('radiator_fins').box(0.28, 0.19, 0.25, 0.18, 0.24, 0.16, {
    all: TILES.VENT,
    top: TILES.CASING,
    parts: { top: 'radiator_cap' },
  });
  m.part('coolant_pipe').pipePath([[0.28, 0.31, 0.25], [0.28, 0.44, 0.25], [0.16, 0.48, 0.14]], 0.03, 8, TILES.PIPE);
  return m;
}

/** Smelting foundry: plinth ash tray, open glowing firebox with slim grate, centered hood & stack. */
export function buildFurnace(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.47, 0.02, -0.47, 0.47, 0.96, 0.47, 0.07, TILES.FRAME);

  // Hearth plinth strictly inside cage inner span (0.80) + raised ash drawer clear of front rail
  m.part('hearth_plinth').box(0, 0.095, 0, 0.79, 0.13, 0.79, TILES.DARK);
  m.part('ash_drawer').box(0, 0.125, 0.425, 0.44, 0.06, 0.07, TILES.CASING);

  // Main refractory furnace body centered on cz = -0.06 (z in [-0.37, +0.25], y in [0.16, 0.70])
  m.part('kiln_housing').box(0, 0.43, -0.06, 0.76, 0.54, 0.62, {
    all: TILES.CASING,
    front: TILES.DARK,
    parts: { front: 'firebox_recess' },
  });

  // Open unobstructed roaring firebox cavity (+Z) with non-coplanar arch, grate & forward hatch
  m.part('firebox_embers').box(0, 0.38, 0.265, 0.44, 0.34, 0.025, TILES.DISPLAY);
  m.part('arch_lintel').box(0, 0.585, 0.315, 0.62, 0.07, 0.11, TILES.FRAME);
  m.part('arch_jamb_left').box(-0.27, 0.38, 0.315, 0.08, 0.34, 0.10, TILES.FRAME);
  m.part('arch_jamb_right').box(0.27, 0.38, 0.315, 0.08, 0.34, 0.10, TILES.FRAME);
  m.part('hearth_sill').box(0, 0.185, 0.315, 0.62, 0.05, 0.11, TILES.DARK);

  // Slim front grate fender separated in Z so bars never share coplanar depth faces
  m.part('grate_bars');
  for (const gx of [-0.12, 0.12]) {
    m.box(gx, 0.38, 0.355, 0.022, 0.33, 0.022, TILES.FRAME);
  }
  m.box(0, 0.29, 0.332, 0.45, 0.022, 0.020, TILES.FRAME);

  // Hinged cast-iron firebox hatch swung open forward off left jamb, clear of front-left cage pillar
  m.part('hatch_hinge').cylinder(-0.305, 0.38, 0.375, 0.024, 0.024, 0.32, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('hatch_door').box(-0.245, 0.38, 0.395, 0.11, 0.28, 0.025, TILES.HAZARD, { ry: -1.15, ox: -0.305, oz: 0.38 });

  // Symmetrically centered smoke hood (cz = -0.06) & aligned flue chimney + dark soot baffle
  m.part('smoke_hood').frustum(0, 0.70, -0.06, 0.38, 0.31, 0.20, 0.20, 0.14, TILES.CASING, TILES.CASING);
  m.part('chimney_stack').hollowRing(
    0, 0.91, -0.06, 0.16, 0.10, 0.14, 12,
    TILES.DRUM, TILES.DARK, TILES.DRUM, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'chimney_flue' },
  );
  m.part('soot_baffle').cylinder(0, 0.86, -0.06, 0.105, 0.105, 0.03, 12, TILES.DARK, TILES.DARK, 'y');

  // Side blower intake box & smooth exhaust heat pipe entering hood
  m.part('blower_intake').box(-0.39, 0.36, -0.06, 0.13, 0.28, 0.34, TILES.VENT);
  m.part('exhaust_pipe').pipePath(
    [[0.30, 0.24, -0.20], [0.43, 0.24, -0.20], [0.43, 0.77, -0.14], [0.16, 0.77, -0.06]],
    0.038, 8, TILES.PIPE,
  );
  return m;
}

/** High-temp induction arc smelter with copper coil rings, electrodes & see-through molten core. */
export function buildEnhancedFurnace(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.48, 0.02, -0.48, 0.48, 0.98, 0.48, 0.08, TILES.FRAME, TILES.HAZARD, 'corner_collars');
  m.part('base_plinth').box(0, 0.085, 0, 0.79, 0.11, 0.79, TILES.DARK);

  // Induction crucible + heavy copper coil rings centered at cz = -0.08 with rear busbar spine
  m.part('crucible_core').cylinder(0, 0.48, -0.08, 0.215, 0.215, 0.68, 12, TILES.CASING, TILES.CASING, 'y');
  m.part('busbar_spine').box(0, 0.48, -0.20, 0.50, 0.52, 0.06, TILES.FRAME);
  for (let i = 0; i < 4; i++) {
    const ry = 0.23 + i * 0.16;
    m.part(`coil_${i + 1}`).hollowRing(0, ry, -0.08, 0.295, 0.235, 0.068, 14, TILES.DRUM, TILES.DRUM, TILES.DRUM, 'y');
  }

  // Front molten core inspection bay projecting strictly in front of coil rings (z >= 0.22)
  m.part('viewport_bezel').box(0, 0.52, 0.258, 0.28, 0.34, 0.075, TILES.FRAME);
  m.part('molten_core').box(0, 0.52, 0.305, 0.22, 0.28, 0.018, TILES.DISPLAY);
  m.part('viewport_glass').box(0, 0.52, 0.326, 0.24, 0.30, 0.018, TILES.GLASS);

  // Grounded pyrometer telemetry console on +Z front base with stepped pedestal width
  m.part('console_stand').box(0, 0.165, 0.34, 0.34, 0.09, 0.14, TILES.FRAME);
  m.part('console_housing').box(
    0, 0.255, 0.36, 0.40, 0.16, 0.14,
    { all: TILES.CASING, front: TILES.DISPLAY, parts: { front: 'console_screen' } },
    { rx: -0.35 },
  );

  // Overhead electrode bridge & twin heavy carbon arc electrodes aligned on cz = -0.08
  m.part('electrode_bridge').box(0, 0.88, -0.08, 0.78, 0.09, 0.28, TILES.FRAME);
  m.part('electrode_left').cylinder(-0.12, 0.81, -0.08, 0.048, 0.048, 0.28, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('electrode_right').cylinder(0.12, 0.81, -0.08, 0.048, 0.048, 0.28, 8, TILES.ACCENT, TILES.ACCENT, 'y');

  // Rear heat sink + smooth manifold return pipe
  m.part('rear_heatsink').box(-0.34, 0.48, -0.34, 0.14, 0.56, 0.18, TILES.VENT);
  m.part('coolant_return_pipe').pipePath(
    [[0.31, 0.18, -0.32], [0.38, 0.18, -0.32], [0.38, 0.82, -0.32], [0.16, 0.87, -0.14]],
    0.038, 8, TILES.PIPE,
  );
  return m;
}

/** Jaw/roller crusher: solid-walled top hopper, twin toothed horizontal rollers, spoked flywheel. */
export function buildCrusher(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.47, 0.02, -0.47, 0.47, 0.96, 0.47, 0.07, TILES.FRAME);

  // Base frame & discharge bin mouth
  m.part('base_plinth').box(0, 0.08, 0, 0.82, 0.10, 0.82, TILES.DARK);
  m.part('discharge_hopper').frustum(0, 0.13, 0.04, 0.32, 0.30, 0.24, 0.22, 0.24, TILES.CASING, TILES.CASING);
  m.part('discharge_chute').box(0, 0.24, 0.335, 0.36, 0.18, 0.07, TILES.HAZARD);

  // Cheek housing & counter-rotating toothed horizontal rollers anchored into both cheeks
  m.part('cheek_left').box(-0.30, 0.52, 0, 0.08, 0.34, 0.56, TILES.CASING);
  m.part('cheek_right').box(0.30, 0.52, 0, 0.08, 0.34, 0.56, TILES.CASING);
  m.part('roller_rear').cylinder(0, 0.55, -0.13, 0.11, 0.11, 0.56, 12, TILES.DRUM, TILES.DRUM, 'x');
  m.part('roller_front').cylinder(0, 0.55, 0.13, 0.11, 0.11, 0.56, 12, TILES.DRUM, TILES.DRUM, 'x');

  // Thick solid-walled hollow flared feed hopper (zero paper-thin z-fighting)
  m.part('feed_hopper').hollowFrustum(
    0, 0.69, 0, 0.28, 0.26, 0.43, 0.43, 0.26, 0.045,
    TILES.CASING, TILES.DARK, TILES.CASING,
    { inner: 'hopper_liner' },
  );

  // Spoked flywheel (-X) & cooled drive motor (+X) with non-overlapping radial spokes
  m.part('flywheel_rim').hollowRing(
    -0.40, 0.52, 0, 0.20, 0.14, 0.07, 14,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'x',
    undefined, undefined, undefined, 0,
    { inner: 'flywheel_bore' },
  );
  m.part('flywheel_hub').cylinder(-0.37, 0.52, 0, 0.06, 0.06, 0.13, 10, TILES.FRAME, TILES.FRAME, 'x');
  m.part('flywheel_spokes');
  m.box(-0.40, 0.52, 0, 0.044, 0.29, 0.045, TILES.FRAME);
  m.box(-0.40, 0.52, -0.105, 0.036, 0.045, 0.095, TILES.FRAME);
  m.box(-0.40, 0.52, 0.105, 0.036, 0.045, 0.095, TILES.FRAME);

  m.part('drive_motor').cylinder(0.38, 0.50, -0.06, 0.13, 0.13, 0.16, 12, TILES.VENT, TILES.VENT, 'x');
  m.part('control_box').box(0, 0.43, 0.38, 0.26, 0.15, 0.06, {
    all: TILES.FRAME,
    front: TILES.DISPLAY,
    parts: { front: 'control_screen' },
  });
  return m;
}

/** Heavy hammer-mill pulverizer with hydraulic actuators & grounded conical cyclone dust separator. */
export function buildEnhancedCrusher(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.48, 0.02, -0.48, 0.48, 0.98, 0.48, 0.085, TILES.FRAME, TILES.HAZARD, 'corner_collars');
  m.part('base_plinth').box(0, 0.085, 0, 0.78, 0.11, 0.78, TILES.DARK);

  // Central shrouded hammer drum & front reinforced jaws
  m.part('hammer_drum').cylinder(-0.12, 0.52, 0, 0.25, 0.25, 0.48, 12, TILES.DRUM, TILES.DRUM, 'z');
  m.part('intake_cowling').frustum(
    -0.12, 0.71, 0, 0.25, 0.25, 0.33, 0.33, 0.22,
    TILES.CASING, TILES.DARK, undefined, undefined,
    { top: 'intake_throat' },
  );
  m.part('actuator_left').cylinder(-0.34, 0.78, 0.18, 0.052, 0.052, 0.26, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('actuator_right').cylinder(0.10, 0.78, 0.18, 0.052, 0.052, 0.26, 8, TILES.PIPE, TILES.PIPE, 'y');

  // Grounded cylindrical dust bin plinth + cyclone cone + support bracket + overhead duct
  m.part('dust_bin').cylinder(0.30, 0.14, -0.10, 0.15, 0.15, 0.16, 12, TILES.DARK, TILES.DARK, 'y');
  m.part('cyclone_cone').cylinder(0.30, 0.37, -0.10, 0.045, 0.14, 0.30, 12, TILES.CASING, TILES.CASING, 'y');
  m.part('cyclone_barrel').cylinder(0.30, 0.63, -0.10, 0.14, 0.14, 0.22, 12, TILES.PANEL, TILES.PANEL, 'y');
  m.part('cyclone_brace').strut([0.08, 0.58, -0.10], [0.22, 0.58, -0.10], 0.075, 0.075, TILES.FRAME);
  m.part('transfer_duct').pipePath(
    [[-0.08, 0.74, -0.10], [0.30, 0.82, -0.10], [0.30, 0.73, -0.10]],
    0.05, 8, TILES.PIPE,
  );

  // Dual side flywheels (-X) pinned to axles + front torque monitor
  m.part('axle_rear').cylinder(-0.37, 0.48, -0.14, 0.04, 0.04, 0.12, 8, TILES.FRAME, TILES.FRAME, 'x');
  m.part('axle_front').cylinder(-0.37, 0.48, 0.16, 0.04, 0.04, 0.12, 8, TILES.FRAME, TILES.FRAME, 'x');
  m.part('flywheel_rear').hollowRing(-0.41, 0.48, -0.14, 0.135, 0.075, 0.06, 12, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'x');
  m.part('flywheel_front').hollowRing(-0.41, 0.48, 0.16, 0.135, 0.075, 0.06, 12, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'x');
  m.part('torque_housing').box(-0.10, 0.24, 0.35, 0.34, 0.18, 0.10, {
    all: TILES.CASING,
    front: TILES.DISPLAY,
    parts: { front: 'torque_screen' },
  });
  return m;
}

/** Salvage deconstruction bay: open portal gantry, strut-linked cutter claws & slotted anvil. */
export function buildDisassembler(): MeshBuilder {
  const m = createBuilder();
  m.part('base_frame').box(0, 0.05, 0, 0.88, 0.08, 0.88, TILES.FRAME);
  m.part('pedestal').frustum(0, 0.09, 0, 0.28, 0.28, 0.38, 0.38, 0.20, TILES.CASING, TILES.CASING);
  m.part('salvage_deck').box(0, 0.31, 0, 0.82, 0.06, 0.82, {
    all: TILES.DARK,
    top: TILES.HAZARD,
    parts: { top: 'hazard_platform' },
  });
  m.part('anvil_block').box(0, 0.38, 0, 0.28, 0.10, 0.28, TILES.CASING);

  // Arch portal uprights & overhead beam
  m.part('gantry_left').box(-0.39, 0.61, 0, 0.12, 0.56, 0.22, TILES.FRAME);
  m.part('gantry_right').box(0.39, 0.61, 0, 0.12, 0.56, 0.22, TILES.FRAME);
  m.part('gantry_header').box(0, 0.90, 0, 0.92, 0.12, 0.28, {
    all: TILES.FRAME,
    front: TILES.DISPLAY,
    top: TILES.HAZARD,
    parts: { front: 'header_display', top: 'header_hazard' },
  });

  // Overhead downward plasma cutter + glowing emitter tip
  m.part('plasma_torch').cylinder(0, 0.78, 0, 0.08, 0.12, 0.14, 10, TILES.CASING, TILES.CASING, 'y');
  m.part('plasma_emitter').cylinder(0, 0.66, 0, 0.025, 0.06, 0.10, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // Strut-connected inward cutter arms from portal columns to spinning circular blades
  for (const sx of [-1, 1] as const) {
    const side = sx < 0 ? 'left' : 'right';
    const pMount: Vec3 = [sx * 0.34, 0.72, 0.08];
    const pElbow: Vec3 = [sx * 0.24, 0.57, 0.13];
    const pTip: Vec3 = [sx * 0.14, 0.45, 0.05];
    m.part(`shoulder_${side}`).cylinder(pMount[0], pMount[1], pMount[2], 0.045, 0.045, 0.08, 8, TILES.ACCENT, TILES.ACCENT, 'x');
    m.part(`upper_arm_${side}`).strut(pMount, pElbow, 0.06, 0.06, TILES.PIPE);
    m.part(`elbow_${side}`).cylinder(pElbow[0], pElbow[1], pElbow[2], 0.04, 0.04, 0.08, 8, TILES.FRAME, TILES.FRAME, 'z');
    m.part(`forearm_${side}`).strut(pElbow, pTip, 0.045, 0.045, TILES.ACCENT);
    m.part(`saw_blade_${side}`).cylinder(pTip[0], pTip[1], pTip[2], 0.055, 0.055, 0.022, 10, TILES.HAZARD, TILES.HAZARD, 'z');
  }

  // Rear capacitor pack anchored solidly to anvil deck
  m.part('capacitor_bank').box(0, 0.51, -0.34, 0.46, 0.34, 0.14, TILES.VENT);
  return m;
}

/** Analytical lab bench: specimen chamber visible inside clear bell dome, vial cores & CRT. */
export function buildAnalyzer(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.46, 0.02, -0.46, 0.46, 0.94, 0.46, 0.06, TILES.FRAME);
  m.part('bench_cabinet').box(0, 0.145, 0, 0.79, 0.23, 0.79, {
    all: TILES.CASING,
    front: TILES.VENT,
    parts: { front: 'cabinet_vent' },
  });

  // Grounded front spectrometer CRT cradle (+Z)
  m.part('crt_cradle').box(0, 0.29, 0.28, 0.58, 0.08, 0.20, TILES.DARK);
  m.part('crt_bezel').box(
    0, 0.37, 0.30, 0.62, 0.16, 0.20,
    { all: TILES.FRAME, front: TILES.DISPLAY, parts: { front: 'crt_screen' } },
    { rx: -0.42 },
  );

  // Specimen stage + glowing crystal specimen inside translucent GLASS bell dome
  m.part('specimen_stage').cylinder(-0.10, 0.30, 0.02, 0.18, 0.18, 0.08, 12, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('crystal_sample');
  m.cylinder(-0.10, 0.47, 0.02, 0.055, 0.012, 0.08, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.cylinder(-0.10, 0.39, 0.02, 0.012, 0.055, 0.08, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('bell_dome_glass').hollowRing(-0.10, 0.45, 0.02, 0.165, 0.145, 0.22, 12, TILES.GLASS, TILES.GLASS, TILES.GLASS, 'y');

  // Overhead rotating optical turret & lens head meeting dome collar cleanly
  m.part('optical_turret').cylinder(-0.10, 0.70, 0.02, 0.15, 0.10, 0.10, 10, TILES.CASING, TILES.CASING, 'y');
  m.part('objective_lens').cylinder(-0.10, 0.60, 0.02, 0.04, 0.02, 0.11, 8, TILES.ACCENT, TILES.ACCENT, 'y');

  // 3 rear reagent canisters: glowing inner reagent cores inside clear GLASS sleeves, clamped at top & base
  m.part('vial_rack_base').box(-0.06, 0.28, -0.28, 0.56, 0.06, 0.14, TILES.DARK);
  m.part('vial_rack_top').box(-0.06, 0.69, -0.28, 0.56, 0.05, 0.12, TILES.FRAME);
  for (let i = 0; i < 3; i++) {
    const cx = -0.26 + i * 0.20;
    m.part(`vial_core_${i + 1}`).cylinder(cx, 0.48, -0.28, 0.030, 0.030, 0.33, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');
    m.part(`vial_glass_${i + 1}`).cylinder(cx, 0.48, -0.28, 0.060, 0.060, 0.36, 12, TILES.GLASS, TILES.GLASS, 'y');
  }

  m.part('spectrometer_tower').box(0.28, 0.54, -0.02, 0.18, 0.48, 0.38, {
    all: TILES.CASING,
    front: TILES.DISPLAY,
    parts: { front: 'spectrometer_screen' },
  });
  m.part('sample_conduit').pipePath(
    [[-0.10, 0.75, 0.02], [-0.10, 0.86, 0.02], [0.24, 0.86, -0.02], [0.24, 0.74, -0.02]],
    0.03, 8, TILES.PIPE,
  );
  return m;
}

/** O2 scrubber: twin vertical high-pressure tanks, closed turbine fan shroud & see-through fluid gauge. */
export function buildOxygenGenerator(): MeshBuilder {
  const m = createBuilder();
  m.part('exoskeleton').cage(-0.47, 0.02, -0.47, 0.47, 0.96, 0.47, 0.065, TILES.FRAME);
  m.part('base_plinth').box(0, 0.08, 0, 0.80, 0.10, 0.80, TILES.DARK);

  // Twin vertical pressurized O2 tanks (-Z) with tall overhead crossover stubs (no tight elbows)
  m.part('tank_left').cylinder(-0.24, 0.44, -0.20, 0.17, 0.17, 0.62, 12, TILES.DRUM, TILES.DRUM, 'y');
  m.part('tank_dome_left').cylinder(-0.24, 0.79, -0.20, 0.17, 0.09, 0.08, 12, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('tank_right').cylinder(0.24, 0.44, -0.20, 0.17, 0.17, 0.62, 12, TILES.DRUM, TILES.DRUM, 'y');
  m.part('tank_dome_right').cylinder(0.24, 0.79, -0.20, 0.17, 0.09, 0.08, 12, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('crossover_pipe').pipePath(
    [[-0.24, 0.82, -0.20], [-0.24, 0.94, -0.20], [0.24, 0.94, -0.20], [0.24, 0.82, -0.20]],
    0.032, 8, TILES.PIPE,
  );
  // Valve stem & shutoff handwheel anchored cleanly onto top of blower housing
  m.part('valve_stem').cylinder(0, 0.83, 0.08, 0.02, 0.02, 0.11, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('shutoff_wheel').hollowRing(0, 0.90, 0.08, 0.075, 0.048, 0.03, 10, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'y');

  // Front circular blower shroud (+Z) backed solidly by dark ventilated core & 5 axial blades clear inside
  m.part('blower_housing').box(0, 0.46, 0.08, 0.68, 0.64, 0.18, {
    all: TILES.CASING,
    back: TILES.VENT,
    parts: { back: 'rear_grille' },
  });
  m.part('turbine_cavity').cylinder(0, 0.48, 0.19, 0.25, 0.25, 0.06, 14, TILES.DARK, TILES.DARK, 'z');
  m.part('turbine_shroud').hollowRing(0, 0.48, 0.29, 0.30, 0.23, 0.18, 14, TILES.FRAME, TILES.FRAME, TILES.FRAME, 'z');
  m.part('rotor_hub').cylinder(0, 0.48, 0.27, 0.075, 0.075, 0.12, 10, TILES.DISPLAY, TILES.DISPLAY, 'z');
  m.part('turbine_blades');
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    m.box(Math.cos(a) * 0.145, 0.48 + Math.sin(a) * 0.145, 0.27, 0.12, 0.044, 0.02, TILES.ACCENT, {
      rx: 0.45,
      rz: a,
    });
  }

  // Bracketed glowing hydrolysis sight-tube on +X side
  m.part('gauge_brackets');
  m.box(0.32, 0.24, 0.08, 0.14, 0.05, 0.09, TILES.FRAME);
  m.box(0.32, 0.72, 0.08, 0.14, 0.05, 0.09, TILES.FRAME);
  m.part('gauge_fluid').cylinder(0.35, 0.48, 0.08, 0.024, 0.024, 0.44, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('gauge_glass').cylinder(0.35, 0.48, 0.08, 0.05, 0.05, 0.46, 8, TILES.GLASS, TILES.GLASS, 'y');
  return m;
}

/** Gravimetric core: 4 strut buttresses cradling suspended gimbal rings & hovering emitter orb. */
export function buildGravityGenerator(): MeshBuilder {
  const m = createBuilder();
  m.part('base_plinth').frustum(
    0, 0.0, 0, 0.44, 0.44, 0.34, 0.34, 0.14,
    TILES.CASING, TILES.DARK, TILES.CASING, undefined,
    { top: 'plinth_well' },
  );
  m.part('core_pedestal').cylinder(0, 0.20, 0, 0.26, 0.22, 0.12, 12, TILES.DRUM, TILES.DRUM, 'y');
  m.part('pedestal_emitter').cylinder(0, 0.27, 0, 0.18, 0.16, 0.02, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // 4 exact corner struts linking octagon plinth solidly into overhead crown ring
  m.part('crown_ring').hollowRing(
    0, 0.92, 0, 0.29, 0.18, 0.075, 12,
    TILES.CASING, TILES.DARK, TILES.CASING, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'crown_bore' },
  );
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    m.part(`buttress_${i + 1}`).strut([ca * 0.36, 0.10, sa * 0.36], [ca * 0.24, 0.92, sa * 0.24], 0.075, 0.075, TILES.FRAME);
    m.part('crown_clamps').box(ca * 0.24, 0.92, sa * 0.24, 0.10, 0.095, 0.10, TILES.ACCENT, { ry: -a });
    // Horizontal trunnion pins strictly thinner (0.036) than outer gimbal ring (0.05)
    m.part('trunnion_pins').strut([ca * 0.30, 0.56, sa * 0.30], [ca * 0.27, 0.56, sa * 0.27], 0.036, 0.036, TILES.PIPE);
  }

  // Three concentric tilted hollow gimbal rings
  m.part('gimbal_outer').hollowRing(0, 0.56, 0, 0.32, 0.27, 0.05, 16, TILES.FRAME, TILES.FRAME, TILES.FRAME, 'y');
  m.part('gimbal_middle').hollowRing(0, 0.56, 0, 0.26, 0.21, 0.045, 16, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'x', { rz: 0.45 });
  m.part('gimbal_inner').hollowRing(0, 0.56, 0, 0.20, 0.16, 0.04, 14, TILES.PIPE, TILES.PIPE, TILES.PIPE, 'z', { rx: 0.55, ry: 0.3 });

  // Faceted glowing graviton core octahedron
  m.part('graviton_core');
  m.cylinder(0, 0.62, 0, 0.115, 0.01, 0.11, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.cylinder(0, 0.51, 0, 0.01, 0.115, 0.11, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  return m;
}

/** Bioregeneration chamber: clear stasis cylinder showing glowing helical DNA core, halo & med console. */
export function buildDnaReconstructor(): MeshBuilder {
  const m = createBuilder();
  m.part('base_plinth').frustum(
    0, 0, 0, 0.45, 0.45, 0.38, 0.38, 0.18,
    TILES.CASING, TILES.ACCENT, TILES.CASING, undefined,
    { top: 'plinth_ring' },
  );

  // 4 outer frame struts connecting plinth cleanly into overhead circular scanner halo
  m.part('scanner_halo').hollowRing(
    0, 0.89, 0, 0.36, 0.15, 0.11, 14,
    TILES.CASING, TILES.DISPLAY, TILES.CASING, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'scanner_glow' },
  );
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    m.part(`pillar_${i + 1}`).strut([ca * 0.38, 0.14, sa * 0.38], [ca * 0.31, 0.89, sa * 0.31], 0.075, 0.075, TILES.FRAME);
  }

  // Grounded med bio-monitor console front (+Z)
  m.part('console_stand').box(0, 0.19, 0.35, 0.24, 0.14, 0.12, TILES.DARK);
  m.part('console_housing').box(
    0, 0.29, 0.37, 0.30, 0.18, 0.12,
    { all: TILES.CASING, front: TILES.DISPLAY, parts: { front: 'console_screen' } },
    { rx: -0.28 },
  );

  // Continuous helical DNA double-strand & base-pair rungs inside translucent stasis cryo-cylinder
  const strandA: Vec3[] = [];
  const strandB: Vec3[] = [];
  m.part('dna_rungs');
  for (let k = 0; k < 6; k++) {
    const y = 0.26 + k * 0.104;
    const a = k * 0.68;
    const dx = Math.cos(a) * 0.11, dz = Math.sin(a) * 0.11;
    strandA.push([dx, y, dz]);
    strandB.push([-dx, y, -dz]);
    m.strut([dx, y, dz], [-dx, y, -dz], 0.024, 0.024, TILES.PIPE);
  }
  m.part('dna_strand_alpha').pipePath(strandA, 0.026, 8, TILES.DISPLAY);
  m.part('dna_strand_beta').pipePath(strandB, 0.026, 8, TILES.ACCENT);
  m.part('stasis_chamber_glass').hollowRing(0, 0.52, 0, 0.245, 0.215, 0.58, 14, TILES.GLASS, TILES.GLASS, TILES.GLASS, 'y');

  // Dual rear coolant manifolds routed between corner pillars (-Z) with orthogonal Z stubs
  m.part('coolant_pipe_left').pipePath(
    [[-0.16, 0.18, -0.26], [-0.16, 0.18, -0.39], [-0.16, 0.89, -0.39], [-0.16, 0.89, -0.26]],
    0.028, 8, TILES.PIPE,
  );
  m.part('coolant_pipe_right').pipePath(
    [[0.16, 0.18, -0.26], [0.16, 0.18, -0.39], [0.16, 0.89, -0.39], [0.16, 0.89, -0.26]],
    0.028, 8, TILES.PIPE,
  );
  return m;
}

/** Phased-array sensor turret: plinth, rear elevation gantry, forward parabolic dish & tripod horn. */
export function buildRadar(): MeshBuilder {
  const m = createBuilder();
  m.part('base_housing').box(0, 0.12, 0, 0.80, 0.22, 0.76, {
    all: TILES.CASING,
    top: TILES.FRAME,
    back: TILES.VENT,
    parts: { top: 'turret_deck', back: 'rear_exhaust' },
  });
  m.part('telemetry_bezel').box(
    0, 0.15, 0.36, 0.40, 0.18, 0.07,
    { all: TILES.FRAME, front: TILES.DISPLAY, parts: { front: 'telemetry_screen' } },
    { rx: -0.25 },
  );

  // Turntable & twin rear elevation towers positioned strictly behind the forward parabolic dish
  m.part('azimuth_turntable').cylinder(0, 0.29, -0.14, 0.22, 0.19, 0.12, 12, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('yoke_bridge').box(0, 0.38, -0.18, 0.38, 0.07, 0.15, TILES.FRAME);
  m.part('yoke_arm_left').box(-0.14, 0.525, -0.18, 0.072, 0.22, 0.13, TILES.FRAME);
  m.part('yoke_arm_right').box(0.14, 0.525, -0.18, 0.072, 0.22, 0.13, TILES.FRAME);
  m.part('elevation_axle').cylinder(0, 0.63, -0.18, 0.05, 0.05, 0.40, 10, TILES.ACCENT, TILES.ACCENT, 'x');

  // Parabolic reflector dish mounted forward (cz=+0.07) via rear boom & back hub collar (nothing pierces dish)
  const dishRot: Rot3 = { rx: -0.38, ry: 0.10, ox: 0, oy: 0.64, oz: 0.07 };
  const backHub = rotPoint3([0, 0.64, 0.02], dishRot);
  m.part('dish_boom').strut([0, 0.63, -0.18], backHub, 0.10, 0.08, TILES.FRAME);
  m.part('dish_hub').cylinder(0, 0.64, 0.015, 0.11, 0.14, 0.04, 10, TILES.CASING, TILES.CASING, 'z', 0, dishRot);
  m.part('reflector_dish').parabolicDish(0, 0.64, 0.07, 0.32, 0.11, 14, TILES.PANEL, TILES.CASING, dishRot, 'dish_backing');
  const hornApex = rotPoint3([0, 0.64, 0.28], dishRot);
  m.part('feed_tripod');
  for (let i = 0; i < 3; i++) {
    const a = Math.PI * 0.5 + (i * Math.PI * 2) / 3;
    const rimPt = rotPoint3([Math.cos(a) * 0.26, 0.64 + Math.sin(a) * 0.26, 0.145], dishRot);
    m.strut(rimPt, hornApex, 0.022, 0.022, TILES.PIPE);
  }
  m.part('feed_horn').cylinder(0, 0.64, 0.28, 0.046, 0.030, 0.07, 8, TILES.DISPLAY, TILES.DISPLAY, 'z', 0, dishRot);

  // Rear IFF whip mast with clean support collar
  m.part('iff_antenna').cylinder(0.30, 0.55, -0.28, 0.025, 0.015, 0.66, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('antenna_crossbar').box(0.30, 0.85, -0.28, 0.22, 0.03, 0.04, TILES.HAZARD);
  return m;
}

/** Sector claim spire: strut-anchored tripod plinth, mast, 3 transponder rings & beacon lantern. */
export function buildClaimBeacon(): MeshBuilder {
  const m = createBuilder();
  m.part('tripod_plinth').cylinder(0, 0.08, 0, 0.38, 0.28, 0.14, 8, TILES.CASING, TILES.CASING, 'y', Math.PI / 8);

  // Tapered central spire mast (top 0.775 clear below glass cage) + 3 tiered transponder rings
  m.part('spire_mast').frustum(0, 0.14, 0, 0.14, 0.14, 0.072, 0.072, 0.635, TILES.DRUM, TILES.DRUM);
  m.part('transponder_low').hollowRing(
    0, 0.38, 0, 0.28, 0.16, 0.06, 12,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'transponder_low_core' },
  );
  m.part('transponder_mid').hollowRing(
    0, 0.56, 0, 0.23, 0.13, 0.055, 12,
    TILES.CASING, TILES.DARK, TILES.CASING, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'transponder_mid_core' },
  );
  m.part('transponder_high').hollowRing(
    0, 0.72, 0, 0.18, 0.095, 0.05, 12,
    TILES.HAZARD, TILES.DARK, TILES.HAZARD, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'transponder_high_core' },
  );

  // 4 exact struts bracing base octagon firmly into lower transponder collar
  m.part('base_struts');
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.strut(
      [Math.cos(a) * 0.34, 0.10, Math.sin(a) * 0.34],
      [Math.cos(a) * 0.20, 0.38, Math.sin(a) * 0.20],
      0.06, 0.06, TILES.FRAME,
    );
  }

  // Beacon lantern glowing crystal surrounded by translucent glass cage + 4 anchored vertical rods
  m.part('beacon_crystal').cylinder(0, 0.84, 0, 0.065, 0.065, 0.14, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('lantern_glass').hollowRing(0, 0.84, 0, 0.10, 0.08, 0.12, 10, TILES.GLASS, TILES.GLASS, TILES.GLASS, 'y');
  m.part('crown_hood').hollowRing(
    0, 0.94, 0, 0.165, 0.04, 0.05, 10,
    TILES.FRAME, TILES.DISPLAY, TILES.FRAME, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'crown_emitter' },
  );
  m.part('cage_rods');
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    m.cylinder(Math.cos(a) * 0.13, 0.85, Math.sin(a) * 0.13, 0.016, 0.009, 0.28, 6, TILES.PIPE, TILES.PIPE, 'y');
  }
  return m;
}
