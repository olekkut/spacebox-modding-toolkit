// Volumetric 3D geometries for Logistics (3), Crates (4), Explosives (2), and Ships (4).
// Coordinates: x, z in [-0.5, 0.5], y in [0, 1].
import { MeshBuilder } from './mechworks-mesh';
import { TILES } from './mechworks-tex';

function createBuilder(): MeshBuilder {
  const m = new MeshBuilder();
  m.setGlassTile(TILES.GLASS);
  return m;
}

/** 6-way pneumatic distribution hub: flared Down intake + 5 socket-capped flanged nozzles. */
export function buildItemPipe(): MeshBuilder {
  const m = createBuilder();
  // Central octagonal manifold valve body + non-intersecting waist collar
  m.part('manifold_hub').cylinder(0, 0.50, 0, 0.28, 0.28, 0.44, 8, TILES.CASING, TILES.CASING, 'y', Math.PI / 8);
  m.part('waist_collar').hollowRing(0, 0.50, 0, 0.32, 0.25, 0.14, 8, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y', undefined, undefined, undefined, Math.PI / 8);

  // Continuous 3-axis internal pipe throats capped inside outer hollow flanges (zero void)
  m.part('conduit_y').cylinder(0, 0.50, 0, 0.16, 0.16, 0.84, 10, TILES.PIPE, TILES.PIPE, 'y');
  m.part('conduit_x').cylinder(0, 0.50, 0, 0.14, 0.14, 0.88, 10, TILES.PIPE, TILES.PIPE, 'x');
  m.part('conduit_z').cylinder(0, 0.50, 0, 0.14, 0.14, 0.88, 10, TILES.PIPE, TILES.PIPE, 'z');

  // Flared intake collar at Down (y = 0) & bolted output flange at Up (y = 1)
  m.part('intake_collar_down').hollowRing(
    0, 0.08, 0, 0.34, 0.14, 0.16, 12,
    TILES.HAZARD, TILES.DARK, TILES.HAZARD, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'intake_bore_down' },
  );
  m.part('outlet_flange_up').hollowRing(
    0, 0.94, 0, 0.24, 0.12, 0.12, 12,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'outlet_bore_up' },
  );

  // 4 lateral output flanges (+X, -X, +Z, -Z) with dark inner throats
  for (const [ax, sx, sz, dir] of [
    ['x', 1, 0, 'east'],
    ['x', -1, 0, 'west'],
    ['z', 0, 1, 'south'],
    ['z', 0, -1, 'north'],
  ] as const) {
    m.part(`flange_${dir}`).hollowRing(
      sx * 0.45, 0.50, sz * 0.45, 0.21, 0.10, 0.10, 12,
      TILES.FRAME, TILES.DARK, TILES.FRAME, ax,
      undefined, undefined, undefined, 0,
      { inner: `bore_${dir}` },
    );
  }

  // Directional status indicator beacons on 45-degree shoulders
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.part(`flow_beacon_${i + 1}`).box(
      Math.cos(a) * 0.24, 0.62, Math.sin(a) * 0.24,
      0.12, 0.14, 0.06,
      TILES.DISPLAY,
      { ry: -a + Math.PI / 2 },
    );
  }
  return m;
}

/** Linear vertical booster conduit: socket-capped collars, clear glass sleeve & helical auger. */
export function buildItemPipeStraight(): MeshBuilder {
  const m = createBuilder();
  m.part('bottom_collar').hollowRing(
    0, 0.08, 0, 0.34, 0.16, 0.16, 12,
    TILES.HAZARD, TILES.DARK, TILES.HAZARD, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'bottom_bore' },
  );
  m.part('top_collar').hollowRing(
    0, 0.92, 0, 0.34, 0.16, 0.16, 12,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'top_bore' },
  );
  m.part('lower_seal').cylinder(0, 0.19, 0, 0.23, 0.23, 0.14, 12, TILES.CASING, TILES.CASING, 'y');
  m.part('upper_seal').cylinder(0, 0.81, 0, 0.23, 0.23, 0.14, 12, TILES.CASING, TILES.CASING, 'y');

  // Internal helical auger & central axle visible through translucent GLASS outer sleeve
  m.part('auger_shaft').cylinder(0, 0.50, 0, 0.068, 0.068, 0.54, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('auger_flights');
  for (let i = 0; i < 4; i++) {
    m.hollowRing(0, 0.32 + i * 0.12, 0, 0.155, 0.072, 0.04, 10, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y');
  }
  m.part('conduit_glass').hollowRing(0, 0.50, 0, 0.22, 0.19, 0.50, 12, TILES.GLASS, TILES.GLASS, TILES.GLASS, 'y');

  // 4 external structural tie-rods + grounded front flow booster housing (+Z)
  m.part('tie_rods');
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.cylinder(Math.cos(a) * 0.27, 0.50, Math.sin(a) * 0.27, 0.03, 0.03, 0.72, 6, TILES.FRAME, TILES.FRAME, 'y');
  }
  m.part('booster_housing').box(0, 0.50, 0.28, 0.24, 0.36, 0.16, {
    all: TILES.CASING,
    front: TILES.DISPLAY,
    left: TILES.VENT,
    right: TILES.VENT,
    parts: { front: 'flow_display', left: 'side_louvers', right: 'side_louvers' },
  });
  return m;
}

/** 3-to-1 converging Y-manifold: socket-capped intakes on Down/Left/Right -> Up output. */
export function buildItemPipeMerger(): MeshBuilder {
  const m = createBuilder();
  m.part('merger_body').frustum(0, 0.26, 0, 0.28, 0.24, 0.22, 0.22, 0.44, TILES.CASING, TILES.CASING, TILES.CASING);

  // Down + Left + Right flanged intakes plugged with recessed dark bores (zero void)
  m.part('intake_flange_down').hollowRing(
    0, 0.08, 0, 0.30, 0.14, 0.16, 12,
    TILES.HAZARD, TILES.DARK, TILES.HAZARD, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'intake_bore_down' },
  );
  m.part('throat_down').cylinder(0, 0.19, 0, 0.17, 0.17, 0.16, 10, TILES.PIPE, TILES.PIPE, 'y');
  m.part('cross_throat').cylinder(0, 0.44, 0, 0.15, 0.15, 0.88, 10, TILES.PIPE, TILES.PIPE, 'x');
  for (const [sx, side] of [[-1, 'left'], [1, 'right']] as const) {
    m.part(`intake_flange_${side}`).hollowRing(
      sx * 0.45, 0.44, 0, 0.23, 0.12, 0.10, 12,
      TILES.FRAME, TILES.DARK, TILES.FRAME, 'x',
      undefined, undefined, undefined, 0,
      { inner: `intake_bore_${side}` },
    );
  }

  // Up output flange + recessed dark throat
  m.part('outlet_throat_up').cylinder(0, 0.77, 0, 0.20, 0.20, 0.20, 12, TILES.PIPE, TILES.PIPE, 'y');
  m.part('outlet_flange_up').hollowRing(
    0, 0.92, 0, 0.32, 0.15, 0.16, 12,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'outlet_bore_up' },
  );

  // Front/back inspection hatches + check valve solenoids seated cleanly on housing shoulders
  m.part('hatch_front').box(0, 0.48, 0.25, 0.28, 0.26, 0.08, {
    all: TILES.FRAME,
    front: TILES.DISPLAY,
    parts: { front: 'sensor_front' },
  });
  m.part('hatch_back').box(0, 0.48, -0.25, 0.28, 0.26, 0.08, {
    all: TILES.FRAME,
    back: TILES.DISPLAY,
    parts: { back: 'sensor_back' },
  });
  m.part('solenoid_left').cylinder(-0.18, 0.68, 0.15, 0.045, 0.045, 0.18, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('solenoid_right').cylinder(0.18, 0.68, 0.15, 0.045, 0.045, 0.18, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  return m;
}

/** Riveted aerospace alu crate: open corner cage, non-coplanar corrugated hull, lid clasps. */
export function buildAluminiumCrate(): MeshBuilder {
  const m = createBuilder();
  m.part('corner_cage').cage(-0.49, 0.01, -0.49, 0.49, 0.96, 0.49, 0.08, TILES.FRAME);
  // Inset corrugated cargo hull (0.79 -> +-0.395) & lid strictly inside cage inner opening (0.41)
  m.part('corrugated_walls').box(0, 0.48, 0, 0.79, 0.78, 0.79, {
    all: TILES.VENT,
    top: TILES.CASING,
    bottom: TILES.DARK,
    parts: { top: 'cargo_deck', bottom: 'crate_floor' },
  });
  m.part('lid_bevel').frustum(
    0, 0.87, 0, 0.395, 0.395, 0.34, 0.34, 0.11,
    TILES.CASING, TILES.DRUM, undefined, undefined,
    { top: 'lid_crown' },
  );

  // Flush front/rear clasps seated below top cage rail (y < 0.88) & stepped manifest placard
  m.part('lid_clasps');
  for (const lx of [-0.24, 0.24]) {
    m.box(lx, 0.80, 0.415, 0.08, 0.11, 0.045, TILES.ACCENT);
    m.box(lx, 0.80, -0.415, 0.08, 0.11, 0.045, TILES.ACCENT);
  }
  m.part('side_handles');
  for (const sx of [-0.42, 0.42]) m.box(sx, 0.49, 0, 0.05, 0.08, 0.32, TILES.ACCENT);
  m.part('manifest_plate').box(0, 0.47, 0.42, 0.34, 0.20, 0.05, TILES.CASING);
  m.part('hazard_placard').box(0, 0.65, 0.42, 0.46, 0.07, 0.05, TILES.HAZARD);
  return m;
}

/** Heavy bolted iron strongbox: skid runners, axis-aligned belly girders & proud latch bar. */
export function buildIronCrate(): MeshBuilder {
  const m = createBuilder();
  m.part('skid_left').box(-0.34, 0.04, 0, 0.18, 0.08, 0.94, TILES.DARK);
  m.part('skid_right').box(0.34, 0.04, 0, 0.18, 0.08, 0.94, TILES.DARK);
  m.part('corner_cage').cage(-0.48, 0.085, -0.48, 0.48, 0.985, 0.48, 0.085, TILES.FRAME, TILES.HAZARD, 'hazard_corners');
  // Inset hull strictly clear of cage corner posts (+-0.395) and top rail (y=0.90)
  m.part('strongbox_hull').box(0, 0.535, 0, 0.76, 0.75, 0.76, {
    all: TILES.CASING,
    top: TILES.DRUM,
    parts: { top: 'ribbed_roof' },
  });

  // Clean axis-aligned belly band rails proud of 0.38 hull with stepped side rail height
  m.part('belly_girders');
  m.box(0, 0.535, 0.408, 0.78, 0.11, 0.05, TILES.FRAME);
  m.box(0, 0.535, -0.408, 0.78, 0.11, 0.05, TILES.FRAME);
  m.box(0.408, 0.535, 0, 0.05, 0.092, 0.78, TILES.FRAME);
  m.box(-0.408, 0.535, 0, 0.05, 0.092, 0.78, TILES.FRAME);
  m.part('top_cap').box(0, 0.945, 0, 0.77, 0.065, 0.77, TILES.CASING);

  // Dual front hinge barrels + stepped sliding lock bar clear in front of belly band
  m.part('hinge_left').cylinder(-0.26, 0.535, 0.445, 0.04, 0.04, 0.24, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('hinge_right').cylinder(0.26, 0.535, 0.445, 0.04, 0.04, 0.24, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('latch_bar').box(0, 0.535, 0.47, 0.44, 0.06, 0.04, TILES.ACCENT);
  return m;
}

/** Pressurized mil-spec titanium vault case: chamfered octagon hull, corner bumpers & lid struts. */
export function buildTitaniumCrate(): MeshBuilder {
  const m = createBuilder();
  m.part('base_plate').box(0, 0.05, 0, 0.90, 0.10, 0.90, TILES.DARK);
  m.part('crown_frame').box(0, 0.93, 0, 0.90, 0.10, 0.90, TILES.FRAME);
  m.part('octagon_vault').cylinder(0, 0.49, 0, 0.45, 0.45, 0.78, 8, TILES.CASING, TILES.CASING, 'y', Math.PI / 8);

  for (const sx of [-0.41, 0.41]) {
    for (const sz of [-0.41, 0.41]) {
      m.part('corner_pillars').box(sx, 0.49, sz, 0.11, 0.80, 0.11, TILES.FRAME);
      m.part('corner_bumpers').box(sx, 0.75, sz, 0.13, 0.08, 0.13, TILES.ACCENT);
    }
  }
  m.part('lid_strut_left').cylinder(-0.30, 0.49, 0.425, 0.032, 0.032, 0.76, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('lid_strut_right').cylinder(0.30, 0.49, 0.425, 0.032, 0.032, 0.76, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('lock_dial').hollowRing(
    0, 0.48, 0.45, 0.13, 0.085, 0.05, 10,
    TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'z',
    undefined, undefined, undefined, 0,
    { inner: 'dial_recess' },
  );
  m.part('manifest_bezel').box(0, 0.72, 0.44, 0.34, 0.075, 0.05, {
    all: TILES.FRAME,
    front: TILES.DISPLAY,
    parts: { front: 'manifest_screen' },
  });
  return m;
}

/** High-security vault safe: stepped non-coplanar door leaf, 3-strut crank wheel, hinges & keypad. */
export function buildSafe(): MeshBuilder {
  const m = createBuilder();
  m.part('corner_feet');
  for (const sx of [-0.36, 0.36]) {
    for (const sz of [-0.36, 0.36]) m.box(sx, 0.04, sz, 0.18, 0.08, 0.18, TILES.DARK);
  }
  // Stepped Z layers (>=0.02 separation) eliminating all coplanar face flicker
  m.part('vault_body').box(0, 0.52, -0.05, 0.90, 0.88, 0.80, {
    all: TILES.CASING,
    top: TILES.FRAME,
    parts: { top: 'vault_roof' },
  });
  m.part('door_jamb').box(0, 0.52, 0.38, 0.88, 0.84, 0.06, TILES.FRAME);
  m.part('door_leaf').box(0, 0.52, 0.405, 0.68, 0.68, 0.05, {
    all: TILES.CASING,
    front: TILES.DRUM,
    parts: { front: 'door_armor' },
  });

  // Vault crank wheel stepped strictly in front of door leaf (z = 0.43..0.48) with strut spokes
  const cx = -0.07, cy = 0.50, cz = 0.465;
  m.part('wheel_hub').cylinder(cx, cy, cz - 0.01, 0.052, 0.052, 0.06, 10, TILES.ACCENT, TILES.ACCENT, 'z');
  m.part('handwheel_rim').hollowRing(cx, cy, cz, 0.185, 0.142, 0.035, 14, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'z');
  m.part('wheel_spokes');
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    m.strut(
      [cx + Math.cos(a) * 0.035, cy + Math.sin(a) * 0.035, cz],
      [cx + Math.cos(a) * 0.168, cy + Math.sin(a) * 0.168, cz],
      0.020, 0.020, TILES.ACCENT,
    );
  }

  // Heavy side hinge barrels (-X) & proudly stepped digital keypad (+X)
  m.part('hinge_lower').cylinder(-0.39, 0.28, 0.40, 0.045, 0.045, 0.14, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('hinge_upper').cylinder(-0.39, 0.72, 0.40, 0.045, 0.045, 0.14, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('keypad_bezel').box(0.22, 0.62, 0.45, 0.14, 0.22, 0.04, {
    all: TILES.FRAME,
    front: TILES.DISPLAY,
    parts: { front: 'keypad_screen' },
  });
  return m;
}

/** Tactical Mk-IV cobalt ordnance on strut cradle with ogive fuse & axis-aligned tail box shroud. */
export function buildCobaltBomb(): MeshBuilder {
  const m = createBuilder();
  m.part('base').box(0, 0.05, 0, 0.66, 0.08, 0.84, TILES.DARK);
  for (const cz of [-0.22, 0.22]) {
    m.part('cradle_struts').strut([-0.24, 0.09, cz], [-0.15, 0.36, cz], 0.075, 0.075, TILES.FRAME);
    m.part('cradle_struts').strut([0.24, 0.09, cz], [0.15, 0.36, cz], 0.075, 0.075, TILES.FRAME);
    m.part('cradle_saddles').box(0, 0.19, cz, 0.36, 0.07, 0.062, TILES.CASING);
  }

  m.part('warhead_drum').cylinder(0, 0.48, -0.02, 0.23, 0.23, 0.48, 12, TILES.DRUM, TILES.DRUM, 'z');
  m.part('hazard_collar').hollowRing(0, 0.48, 0.08, 0.255, 0.22, 0.11, 12, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'z');
  m.part('nose_cone').cylinder(0, 0.48, 0.30, 0.23, 0.11, 0.18, 12, TILES.ACCENT, TILES.ACCENT, 'z');
  m.part('fuse_tip').cylinder(0, 0.48, 0.43, 0.11, 0.02, 0.09, 10, TILES.DISPLAY, TILES.DISPLAY, 'z');
  m.part('tail_cone').cylinder(0, 0.48, -0.34, 0.12, 0.22, 0.16, 12, TILES.CASING, TILES.CASING, 'z');

  // Corner-free axis-aligned tail shroud & stepped-depth cruciform fins (-Z)
  m.part('tail_vanes');
  m.box(0, 0.48, -0.38, 0.44, 0.032, 0.148, TILES.FRAME);
  m.box(0, 0.48, -0.38, 0.032, 0.44, 0.158, TILES.FRAME);
  m.part('fin_1').box(0, 0.72, -0.38, 0.52, 0.04, 0.162, TILES.HAZARD);
  m.part('fin_2').box(0, 0.24, -0.38, 0.52, 0.04, 0.162, TILES.HAZARD);
  m.part('fin_3').box(-0.24, 0.48, -0.38, 0.04, 0.44, 0.152, TILES.HAZARD);
  m.part('fin_4').box(0.24, 0.48, -0.38, 0.04, 0.44, 0.152, TILES.HAZARD);

  m.part('arming_housing').box(0, 0.74, 0.04, 0.18, 0.08, 0.18, {
    all: TILES.FRAME,
    front: TILES.DISPLAY,
    top: TILES.DISPLAY,
    parts: { front: 'arming_screen', top: 'arming_screen' },
  });
  return m;
}

/** Bulbous fission fat-core warhead in heavy launch cradle with Cherenkov core sight glass. */
export function buildUraniumBomb(): MeshBuilder {
  const m = createBuilder();
  m.part('base').box(0, 0.05, 0, 0.78, 0.10, 0.88, TILES.FRAME);
  for (const cz of [-0.25, 0.25]) {
    m.part('cradle_chocks').frustum(0, 0.10, cz, 0.36, 0.07, 0.28, 0.07, 0.18, TILES.DARK, TILES.DARK);
    m.part('cradle_struts').strut([-0.30, 0.14, cz], [-0.20, 0.36, cz], 0.07, 0.07, TILES.FRAME);
    m.part('cradle_struts').strut([0.30, 0.14, cz], [0.20, 0.36, cz], 0.07, 0.07, TILES.FRAME);
  }

  m.part('fission_core_drum').cylinder(0, 0.50, 0, 0.31, 0.31, 0.34, 14, TILES.DRUM, TILES.DRUM, 'z');
  m.part('hazard_shroud').cylinder(0, 0.50, 0.25, 0.31, 0.18, 0.18, 14, TILES.HAZARD, TILES.HAZARD, 'z');
  m.part('nose_casing').cylinder(0, 0.50, 0.38, 0.18, 0.06, 0.10, 12, TILES.CASING, TILES.CASING, 'z');
  m.part('detonator_tip').cylinder(0, 0.50, 0.445, 0.06, 0.025, 0.03, 12, TILES.DISPLAY, TILES.DISPLAY, 'z');
  m.part('aft_cone').cylinder(0, 0.50, -0.25, 0.18, 0.31, 0.18, 14, TILES.CASING, TILES.CASING, 'z');

  // Corner-free tail shroud & stepped-depth cruciform fins (-Z)
  m.part('tail_vanes');
  m.box(0, 0.50, -0.38, 0.515, 0.038, 0.148, TILES.ACCENT);
  m.box(0, 0.50, -0.38, 0.038, 0.515, 0.158, TILES.ACCENT);
  m.part('fin_1').box(0, 0.78, -0.38, 0.60, 0.045, 0.162, TILES.HAZARD);
  m.part('fin_2').box(0, 0.22, -0.38, 0.60, 0.045, 0.162, TILES.HAZARD);
  m.part('fin_3').box(-0.28, 0.50, -0.38, 0.045, 0.515, 0.152, TILES.HAZARD);
  m.part('fin_4').box(0.28, 0.50, -0.38, 0.045, 0.515, 0.152, TILES.HAZARD);

  // Lifting lug & through-core Cherenkov sight-glass ports on left/right sides
  m.part('lifting_lug').hollowRing(0, 0.85, 0, 0.09, 0.045, 0.06, 10, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'x');
  m.part('port_bezel').box(0, 0.52, 0, 0.64, 0.18, 0.24, TILES.FRAME);
  m.part('cherenkov_glow').box(0, 0.52, 0, 0.66, 0.12, 0.18, TILES.DISPLAY);
  m.part('sight_glass_left').box(-0.344, 0.52, 0, 0.015, 0.14, 0.20, TILES.GLASS);
  m.part('sight_glass_right').box(0.344, 0.52, 0, 0.015, 0.14, 0.20, TILES.GLASS);
  return m;
}

/** Pilot helm station: anchored bucket seat (-Z), cantilevered MFD boom, holo wings & HOTAS (+Z). */
export function buildShipConsole(): MeshBuilder {
  const m = createBuilder();
  m.part('base').box(0, 0.04, 0, 0.88, 0.08, 0.92, TILES.DARK);

  // Pilot seat pedestal, cushion, spine-supported backrest & welded L-armrests (-Z)
  m.part('seat_pedestal').cylinder(0, 0.16, -0.22, 0.14, 0.10, 0.18, 10, TILES.FRAME, TILES.FRAME, 'y');
  m.part('seat').box(0, 0.28, -0.20, 0.44, 0.10, 0.40, TILES.CASING);
  m.part('seat_spine').strut([0, 0.30, -0.34], [0, 0.62, -0.39], 0.12, 0.08, TILES.FRAME);
  m.part('backrest').box(
    0, 0.58, -0.38, 0.40, 0.50, 0.09,
    { all: TILES.CASING, front: TILES.ACCENT, parts: { front: 'backrest_cushion' } },
    { rx: -0.14 },
  );
  m.part('headrest').box(0, 0.85, -0.40, 0.26, 0.14, 0.11, TILES.FRAME);
  for (const [ax, name] of [[-0.24, 'armrest_left'], [0.24, 'armrest_right']] as const) {
    m.part(name);
    m.frustum(ax, 0.28, -0.335, 0.028, 0.032, 0.035, 0.035, 0.0925, TILES.FRAME);
    m.box(ax, 0.40, -0.20, 0.07, 0.055, 0.34, TILES.FRAME);
  }

  // Console pedestal (+Z), center-grouped HOTAS/keypad & inward-wrapped cockpit MFD trio facing seat (-Z)
  m.part('housing').frustum(0, 0.08, 0.26, 0.34, 0.20, 0.28, 0.12, 0.40, TILES.CASING, TILES.CASING);
  m.part('console_desk').box(0, 0.50, 0.22, 0.72, 0.08, 0.26, TILES.FRAME);
  m.part('throttle_left').cylinder(-0.11, 0.575, 0.145, 0.036, 0.024, 0.075, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('flight_stick_right').cylinder(0.11, 0.58, 0.145, 0.03, 0.038, 0.085, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('keyboard_tray').box(0, 0.55, 0.15, 0.12, 0.022, 0.09, {
    all: TILES.CASING,
    top: TILES.DISPLAY,
    parts: { top: 'keyboard' },
  });

  m.part('monitor_mount').box(0, 0.60, 0.32, 0.56, 0.07, 0.055, TILES.DARK);
  m.part('screen_center_bezel').box(
    0, 0.72, 0.34, 0.34, 0.22, 0.055,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'screen_center' } },
    { rx: 0.24 },
  );
  m.part('screen_left_bezel').box(
    -0.29, 0.71, 0.29, 0.23, 0.20, 0.05,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'screen_left' } },
    { rx: 0.22, ry: -0.44 },
  );
  m.part('screen_right_bezel').box(
    0.29, 0.71, 0.29, 0.23, 0.20, 0.05,
    { all: TILES.FRAME, back: TILES.DISPLAY, parts: { back: 'screen_right' } },
    { rx: 0.22, ry: 0.44 },
  );
  return m;
}

/** Armored fire-control turret seat: non-overlapping blast wings, spine-mounted backrest & visor. */
export function buildCannonConsole(): MeshBuilder {
  const m = createBuilder();
  m.part('base').box(0, 0.05, 0, 0.88, 0.10, 0.90, TILES.DARK);

  // Seat pedestal, cushion, spine-anchored inset backrest & hazard headrest trim
  m.part('seat_pedestal').cylinder(0, 0.20, -0.22, 0.16, 0.12, 0.20, 10, TILES.FRAME, TILES.DARK, 'y', 0, undefined, false, 'pedestal_flange');
  m.part('seat').box(0, 0.32, -0.20, 0.42, 0.10, 0.36, TILES.CASING);
  m.part('seat_spine').strut([0, 0.33, -0.33], [0, 0.64, -0.37], 0.14, 0.09, TILES.FRAME);
  m.part('backrest').box(0, 0.61, -0.36, 0.38, 0.48, 0.11, TILES.CASING, { rx: -0.08 });
  m.part('headrest_trim').box(0, 0.77, -0.31, 0.34, 0.10, 0.03, TILES.HAZARD, { rx: -0.08, oy: 0.61, oz: -0.36 });

  // Center front blast pedestal (x in [-0.32, +0.32]) clear inside outer armored wing shields (x in +-[0.345, 0.415])
  m.part('turret_pedestal').frustum(
    0, 0.10, 0.24, 0.32, 0.19, 0.30, 0.17, 0.48,
    TILES.CASING, TILES.FRAME, undefined, undefined,
    { top: 'pedestal_deck' },
  );
  m.part('blast_shield_left').box(-0.38, 0.42, 0.16, 0.07, 0.64, 0.32, TILES.FRAME);
  m.part('blast_shield_right').box(0.38, 0.42, 0.16, 0.07, 0.64, 0.32, TILES.FRAME);

  // Targeter CRT periscope hood seated cleanly on pedestal top + HUD combiner glass + dual grips
  m.part('targeter_hood').box(0, 0.70, 0.24, 0.44, 0.24, 0.22, {
    all: TILES.CASING,
    back: TILES.DISPLAY,
    parts: { back: 'targeter_screen' },
  });
  m.part('visor_brow').box(0, 0.84, 0.24, 0.36, 0.04, 0.16, TILES.HAZARD);
  m.part('hud_glass').box(0, 0.88, 0.14, 0.26, 0.12, 0.02, TILES.GLASS);
  m.part('grip_left').cylinder(-0.16, 0.53, 0.08, 0.03, 0.03, 0.16, 8, TILES.ACCENT, TILES.DISPLAY, 'x', 0, undefined, false, 'trigger_left');
  m.part('grip_right').cylinder(0.16, 0.53, 0.08, 0.03, 0.03, 0.16, 8, TILES.ACCENT, TILES.DISPLAY, 'x', 0, undefined, false, 'trigger_right');
  return m;
}

/** Gimbaled optical recon camera pod: hull flange (-Y), trunnion yoke & clear objective lens (+Y). */
export function buildShipCamera(): MeshBuilder {
  const m = createBuilder();
  m.part('hull_flange').cylinder(0, 0.06, 0, 0.40, 0.36, 0.12, 12, TILES.FRAME, TILES.FRAME, 'y');
  m.part('azimuth_ring').cylinder(0, 0.17, 0, 0.26, 0.24, 0.10, 12, TILES.ACCENT, TILES.ACCENT, 'y');

  // Pan-tilt U-fork + horizontal trunnion axle through camera pod
  m.part('yoke_base').box(0, 0.26, 0, 0.58, 0.10, 0.20, TILES.FRAME);
  m.part('yoke_arm_left').box(-0.26, 0.48, 0, 0.09, 0.42, 0.18, TILES.FRAME);
  m.part('yoke_arm_right').box(0.26, 0.48, 0, 0.09, 0.42, 0.18, TILES.FRAME);
  m.part('trunnion_axle').cylinder(0, 0.56, 0, 0.05, 0.05, 0.58, 8, TILES.ACCENT, TILES.ACCENT, 'x');

  // Sensor pod pointing +Y
  m.part('sensor_housing').box(0, 0.56, 0, 0.40, 0.34, 0.36, {
    all: TILES.CASING,
    front: TILES.VENT,
    parts: { front: 'cooling_grille' },
  });
  // Objective barrel with recessed glowing optics behind clear GLASS lens (zero void)
  m.part('lens_barrel').hollowRing(
    0, 0.81, -0.04, 0.16, 0.12, 0.22, 14,
    TILES.DRUM, TILES.DARK, TILES.DRUM, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'barrel_baffle' },
  );
  m.part('primary_sensor').cylinder(0, 0.74, -0.04, 0.12, 0.12, 0.04, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('objective_glass').cylinder(0, 0.81, -0.04, 0.115, 0.115, 0.04, 12, TILES.GLASS, TILES.GLASS, 'y');

  // Secondary IR optics & laser diode + smooth armored conduit
  m.part('ir_emitter').cylinder(0.12, 0.74, 0.12, 0.045, 0.045, 0.06, 10, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('ir_shroud').hollowRing(
    0.12, 0.77, 0.12, 0.07, 0.045, 0.12, 10,
    TILES.FRAME, TILES.DARK, TILES.FRAME, 'y',
    undefined, undefined, undefined, 0,
    { inner: 'ir_bore' },
  );
  m.part('laser_rangefinder').cylinder(-0.12, 0.76, 0.12, 0.04, 0.04, 0.10, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('cable_conduit').pipePath(
    [[-0.18, 0.18, 0.14], [-0.36, 0.26, 0.14], [-0.36, 0.56, 0.14], [-0.21, 0.56, 0.14]],
    0.03, 8, TILES.PIPE,
  );
  return m;
}

/** Vernier chemical thruster: non-coplanar stepped lugs, sealed throat & LOX/LH2 feed pipes. */
export function buildThrusterWeak(): MeshBuilder {
  const m = createBuilder();
  // Mounting bulkhead (+Y) & strictly stepped-below/inset corner gussets (zero coplanar flicker)
  m.part('mounting_bulkhead').box(0, 0.94, 0, 0.88, 0.12, 0.88, {
    all: TILES.FRAME,
    top: TILES.DARK,
    bottom: TILES.CASING,
    parts: { top: 'hull_seal', bottom: 'manifold_plate' },
  });
  m.part('corner_gussets');
  for (const sx of [-0.34, 0.34]) {
    for (const sz of [-0.34, 0.34]) {
      m.box(sx, 0.82, sz, 0.12, 0.12, 0.12, TILES.HAZARD);
    }
  }

  // Fuel manifold dome, combustion chamber neck & solid chamber seal plug above hollow bell
  m.part('propellant_dome').cylinder(0, 0.77, 0, 0.28, 0.34, 0.22, 12, TILES.CASING, TILES.CASING, 'y');
  m.part('combustion_throat').cylinder(0, 0.56, 0, 0.17, 0.24, 0.22, 12, TILES.DRUM, TILES.DRUM, 'y');
  m.part('injector_glow').cylinder(0, 0.44, 0, 0.145, 0.145, 0.06, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('nozzle_bell').hollowRing(
    0, 0.24, 0, 0.39, 0.33, 0.42, 14,
    TILES.DRUM, TILES.DISPLAY, TILES.DRUM, 'y',
    undefined, 0.18, 0.13, 0,
    { inner: 'nozzle_liner' },
  );

  // 4 smooth external LOX/LH2 feed pipes from bulkhead lugs into combustion chamber collar
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    m.part(`fuel_pipe_${i + 1}`).pipePath(
      [[ca * 0.32, 0.82, sa * 0.32], [ca * 0.38, 0.64, sa * 0.38], [ca * 0.22, 0.48, sa * 0.22]],
      0.036, 8, TILES.PIPE,
    );
  }
  return m;
}
