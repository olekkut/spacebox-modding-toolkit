// Volumetric 3D geometries for Spacebox 0.1.6 Decor, Furniture, Wall Chargers,
// Station Terminals, Teleporter Pad, Vending Machine, and Hydroponic Bio-Jars (20 blocks).
// Coordinates: x, z in [-0.5, 0.5], y in [0, 1].
import { MeshBuilder, type Vec3 } from './mechworks-mesh';
import { TILES } from './mechworks-tex';

function createBuilder(scale: Vec3 = [1, 1, 1]): MeshBuilder {
  const m = new MeshBuilder(scale);
  m.setGlassTile(TILES.GLASS);
  return m;
}

/** Sleek brushed aerospace aluminium work table with chamfered corner legs & cross-stretchers. */
export function buildAluminiumTable(): MeshBuilder {
  const m = createBuilder();
  for (const [sx, sz, tag] of [
    [-1, -1, 'bl'],
    [1, -1, 'br'],
    [-1, 1, 'fl'],
    [1, 1, 'fr'],
  ] as const) {
    m.part(`foot_${tag}`).box(sx * 0.42, 0.025, sz * 0.42, 0.12, 0.05, 0.12, TILES.DARK);
    m.part(`leg_${tag}`).frustum(sx * 0.42, 0.05, sz * 0.42, 0.046, 0.046, 0.052, 0.052, 0.86, TILES.FRAME);
  }
  m.part('stretcher_a').strut([-0.40, 0.205, -0.40], [0.40, 0.205, 0.40], 0.04, 0.04, TILES.PIPE);
  m.part('stretcher_b').strut([0.40, 0.248, -0.40], [-0.40, 0.248, 0.40], 0.04, 0.04, TILES.PIPE);

  m.part('apron_frame').hollowRing(0, 0.88, 0, 0.44, 0.35, 0.06, 4, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y', undefined, 0.44, 0.35, Math.PI / 4);
  m.part('tabletop_bezel').box(0, 0.955, 0, 0.98, 0.09, 0.98, {
    all: TILES.FRAME,
    top: TILES.PANEL,
    parts: { top: 'tabletop_surface' },
  });
  return m;
}

/** Heavy bolted cast-iron workshop table with flanged legs, H-stretcher & thick iron plate top. */
export function buildIronTable(): MeshBuilder {
  const m = createBuilder();
  for (const [sx, sz, tag] of [
    [-1, -1, 'bl'],
    [1, -1, 'br'],
    [-1, 1, 'fl'],
    [1, 1, 'fr'],
  ] as const) {
    m.part(`flange_${tag}`).box(sx * 0.41, 0.03, sz * 0.41, 0.14, 0.06, 0.14, TILES.DARK);
    m.part(`post_${tag}`).box(sx * 0.41, 0.48, sz * 0.41, 0.095, 0.84, 0.095, TILES.FRAME);
  }
  m.part('footrail_left').box(-0.41, 0.18, 0, 0.06, 0.06, 0.71, TILES.CASING);
  m.part('footrail_right').box(0.41, 0.18, 0, 0.06, 0.06, 0.71, TILES.CASING);
  m.part('footrail_center').box(0, 0.18, 0, 0.71, 0.06, 0.07, TILES.PIPE);

  m.part('riveted_apron').box(0, 0.86, 0, 0.72, 0.08, 0.72, TILES.CASING);
  m.part('iron_top').box(0, 0.95, 0, 0.98, 0.10, 0.98, {
    all: TILES.FRAME,
    top: TILES.BOLTED_PLATE,
    parts: { top: 'work_plate' },
  });
  return m;
}

/** Precision titanium wardroom/lab table with A-frame end stanchions & beveled deck. */
export function buildTitaniumTable(): MeshBuilder {
  const m = createBuilder();
  for (const [sx, side] of [[-0.38, 'left'], [0.38, 'right']] as const) {
    m.part(`runner_${side}`).box(sx, 0.035, 0, 0.11, 0.07, 0.86, TILES.DARK);
    m.part(`stanchion_${side}`);
    m.strut([sx, 0.07, -0.36], [sx, 0.90, -0.18], 0.075, 0.075, TILES.FRAME);
    m.strut([sx, 0.07, 0.36], [sx, 0.90, 0.18], 0.075, 0.075, TILES.FRAME);
  }
  m.part('spine_beam').box(0, 0.78, 0, 0.68, 0.09, 0.16, TILES.ACCENT);
  m.part('under_tray').box(0, 0.88, 0, 0.84, 0.06, 0.74, TILES.CASING);
  m.part('tabletop_deck').box(0, 0.955, 0, 0.98, 0.09, 0.96, {
    all: TILES.CASING,
    top: TILES.PANEL,
    parts: { top: 'titanium_surface' },
  });
  return m;
}

/** Brushed aluminium crew chair (Seat.Height 0.48, backrest at -Z opening toward +Z). */
export function buildChair(): MeshBuilder {
  const m = createBuilder();
  for (const [sx, sz, tag] of [
    [-1, -1, 'bl'],
    [1, -1, 'br'],
    [-1, 1, 'fl'],
    [1, 1, 'fr'],
  ] as const) {
    m.part(`leg_${tag}`).strut([sx * 0.22, 0.02, sz * 0.22], [sx * 0.19, 0.43, sz * 0.19], 0.048, 0.048, TILES.PIPE);
    m.part('foot_caps').cylinder(sx * 0.22, 0.02, sz * 0.22, 0.034, 0.034, 0.04, 8, TILES.DARK, TILES.DARK, 'y');
  }
  m.part('seat_frame').box(0, 0.445, 0.01, 0.48, 0.05, 0.48, TILES.FRAME);
  m.part('seat_pan').box(0, 0.468, 0.01, 0.44, 0.024, 0.44, TILES.ACCENT);

  // Twin rear uprights & curved ergonomic backrest (-Z)
  m.part('back_stiles');
  m.strut([-0.16, 0.47, -0.22], [-0.17, 0.88, -0.27], 0.042, 0.042, TILES.FRAME);
  m.strut([0.16, 0.47, -0.22], [0.17, 0.88, -0.27], 0.042, 0.042, TILES.FRAME);
  m.part('backrest_panel').box(
    0, 0.78, -0.23, 0.46, 0.24, 0.05,
    { all: TILES.CASING, front: TILES.ACCENT, parts: { front: 'backrest_pad' } },
    { rx: -0.08 },
  );
  return m;
}

/** Riveted iron industrial chair (Seat.Height 0.48, slatted iron backrest at -Z). */
export function buildIronChair(): MeshBuilder {
  const m = createBuilder();
  for (const [sx, sz, tag] of [
    [-1, -1, 'bl'],
    [1, -1, 'br'],
    [-1, 1, 'fl'],
    [1, 1, 'fr'],
  ] as const) {
    m.part(`leg_${tag}`).box(sx * 0.20, 0.22, sz * 0.20, 0.065, 0.44, 0.065, TILES.FRAME);
  }
  m.part('tie_bars');
  m.box(0, 0.14, -0.20, 0.33, 0.045, 0.045, TILES.DARK);
  m.box(0, 0.14, 0.20, 0.33, 0.045, 0.045, TILES.DARK);
  m.box(-0.20, 0.18, 0, 0.045, 0.045, 0.33, TILES.DARK);
  m.box(0.20, 0.18, 0, 0.045, 0.045, 0.33, TILES.DARK);

  m.part('seat_deck').box(0, 0.455, 0.01, 0.50, 0.05, 0.50, {
    all: TILES.CASING,
    top: TILES.BOLTED_PLATE,
    parts: { top: 'seat_plate' },
  });
  m.part('back_posts');
  m.box(-0.20, 0.71, -0.21, 0.06, 0.46, 0.06, TILES.FRAME);
  m.box(0.20, 0.71, -0.21, 0.06, 0.46, 0.06, TILES.FRAME);
  m.part('back_slat_lower').box(0, 0.66, -0.21, 0.33, 0.08, 0.04, TILES.CASING);
  m.part('back_slat_upper').box(0, 0.82, -0.21, 0.33, 0.10, 0.04, TILES.ACCENT);
  m.part('crest_rail').box(0, 0.94, -0.21, 0.48, 0.045, 0.065, TILES.HAZARD);
  return m;
}

/** Armored titanium command chair (Seat.Height 0.48, sled base, armrests & bolster at -Z). */
export function buildTitaniumChair(): MeshBuilder {
  const m = createBuilder();
  for (const [sx, side] of [[-0.21, 'left'], [0.21, 'right']] as const) {
    m.part(`sled_${side}`).box(sx, 0.03, 0, 0.07, 0.06, 0.52, TILES.DARK);
    m.part(`cantilever_${side}`).strut([sx, 0.06, 0.20], [sx, 0.43, -0.14], 0.05, 0.06, TILES.FRAME);
    m.part(`armrest_${side}`).box(sx, 0.60, -0.02, 0.06, 0.045, 0.34, TILES.ACCENT);
    m.part(`arm_post_${side}`).box(sx, 0.52, -0.14, 0.05, 0.11, 0.06, TILES.FRAME);
  }
  m.part('cross_beam').box(0, 0.36, -0.08, 0.35, 0.06, 0.10, TILES.FRAME);
  m.part('seat_shell').box(0, 0.45, 0.02, 0.46, 0.06, 0.48, {
    all: TILES.CASING,
    top: TILES.ACCENT,
    parts: { top: 'seat_cushion' },
  });
  m.part('back_spine').strut([0, 0.44, -0.19], [0, 0.86, -0.24], 0.11, 0.06, TILES.FRAME);
  m.part('backrest_shell').box(
    0, 0.72, -0.21, 0.44, 0.42, 0.07,
    { all: TILES.CASING, front: TILES.ACCENT, parts: { front: 'lumbar_pad' } },
    { rx: -0.10 },
  );
  m.part('head_bolster').box(0, 0.955, -0.23, 0.28, 0.07, 0.09, TILES.DARK);
  return m;
}

/** 1x1x2 crew cabin industrial bunk frame (headboard & pillow at -Z, footboard at +Z). */
export function buildBed(): MeshBuilder {
  const m = createBuilder([1, 1, 2]);
  for (const [sx, sz, tag] of [
    [-1, -1, 'hl'],
    [1, -1, 'hr'],
    [-1, 1, 'fl'],
    [1, 1, 'fr'],
  ] as const) {
    const postH = sz < 0 ? 0.78 : 0.54;
    m.part(`post_${tag}`).box(sx * 0.44, postH * 0.5, sz * 0.45, 0.09, postH, 0.07, TILES.FRAME);
  }

  // Headboard (-Z), footboard (+Z), bed rails & under-bunk stowage drawers
  m.part('headboard_panel').box(0, 0.52, -0.45, 0.78, 0.44, 0.05, {
    all: TILES.CASING,
    front: TILES.PANEL,
    parts: { front: 'headboard_pad' },
  });
  m.part('footboard_panel').box(0, 0.36, 0.45, 0.78, 0.24, 0.05, TILES.CASING);
  m.part('bunk_deck').box(0, 0.31, 0, 0.88, 0.08, 0.84, TILES.DARK);
  m.part('stowage_drawer_front').box(0, 0.15, -0.19, 0.78, 0.22, 0.36, {
    all: TILES.CASING,
    left: TILES.VENT,
    right: TILES.VENT,
    parts: { left: 'drawer_vents_a', right: 'drawer_vents_a' },
  });
  m.part('stowage_drawer_aft').box(0, 0.15, 0.19, 0.78, 0.22, 0.36, {
    all: TILES.CASING,
    left: TILES.VENT,
    right: TILES.VENT,
    parts: { left: 'drawer_vents_b', right: 'drawer_vents_b' },
  });

  // Mattress, blanket & pillow at -Z head end
  m.part('mattress').box(0, 0.41, 0.02, 0.82, 0.12, 0.80, TILES.PANEL);
  m.part('blanket').box(0, 0.425, 0.13, 0.84, 0.11, 0.56, TILES.ACCENT);
  m.part('pillow').box(0, 0.50, -0.28, 0.56, 0.07, 0.17, TILES.CASING, { rx: 0.14 });
  return m;
}

/** Wall-mounted med-gel station (+Y front!): backplate at y=0, bio-gel canisters & med screen facing +Y. */
export function buildHealthCharger(): MeshBuilder {
  const m = createBuilder();
  m.part('wall_backplate').box(0, 0.04, 0, 0.86, 0.08, 0.86, TILES.DARK);
  m.part('charger_chassis').box(0, 0.17, 0, 0.76, 0.18, 0.78, {
    all: TILES.CASING,
    top: TILES.PANEL,
    parts: { top: 'faceplate' },
  });

  // Twin side bio-gel canisters along Z, central glowing med-bay display & injector handle facing +Y
  for (const [sx, side] of [[-0.27, 'left'], [0.27, 'right']] as const) {
    m.part(`canister_${side}`).cylinder(sx, 0.28, -0.06, 0.085, 0.085, 0.44, 10, TILES.ACCENT, TILES.ACCENT, 'z');
    m.part(`sight_tube_${side}`).cylinder(sx, 0.355, -0.06, 0.04, 0.04, 0.32, 8, TILES.GLASS, TILES.GLASS, 'z');
  }
  m.part('med_screen_bezel').box(0, 0.29, -0.10, 0.32, 0.07, 0.36, {
    all: TILES.FRAME,
    top: TILES.DISPLAY,
    parts: { top: 'med_display' },
  });
  m.part('applicator_dock').hollowRing(0, 0.30, 0.22, 0.14, 0.08, 0.08, 10, TILES.HAZARD, TILES.DARK, TILES.HAZARD, 'y', undefined, undefined, undefined, 0, {
    inner: 'dock_well',
  });
  m.part('injector_nozzle').cylinder(0, 0.36, 0.22, 0.055, 0.035, 0.09, 10, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('supply_hose').pipePath([[-0.27, 0.28, 0.18], [-0.20, 0.33, 0.28], [-0.08, 0.33, 0.24]], 0.025, 8, TILES.PIPE);
  return m;
}

/** Wall-mounted O2 life-support charger (+Y front!): twin O2 flasks, regulator & suit coupling facing +Y. */
export function buildOxygenCharger(): MeshBuilder {
  const m = createBuilder();
  m.part('wall_backplate').box(0, 0.04, 0, 0.86, 0.08, 0.86, TILES.DARK);
  m.part('manifold_body').box(0, 0.16, 0.04, 0.76, 0.16, 0.72, TILES.CASING);

  // Twin upper O2 pressure flasks + regulator + glowing flow gauge + +Y suit nozzle
  for (const [sx, side] of [[-0.22, 'left'], [0.22, 'right']] as const) {
    m.part(`o2_flask_${side}`).cylinder(sx, 0.26, -0.12, 0.11, 0.11, 0.42, 12, TILES.DRUM, TILES.DRUM, 'z');
    m.part(`flask_valve_${side}`).cylinder(sx, 0.26, 0.12, 0.05, 0.035, 0.07, 8, TILES.ACCENT, TILES.ACCENT, 'z');
  }
  m.part('flow_readout').box(0, 0.27, -0.14, 0.18, 0.07, 0.34, {
    all: TILES.FRAME,
    top: TILES.DISPLAY,
    parts: { top: 'pressure_bar' },
  });
  m.part('coupler_collar').hollowRing(0, 0.29, 0.22, 0.15, 0.09, 0.10, 12, TILES.ACCENT, TILES.DARK, TILES.ACCENT, 'y', undefined, undefined, undefined, 0, {
    inner: 'coupler_bore',
  });
  m.part('o2_nozzle').cylinder(0, 0.37, 0.22, 0.06, 0.045, 0.08, 10, TILES.PIPE, TILES.PIPE, 'y');
  m.part('crossover_tube').pipePath([[-0.22, 0.26, 0.16], [0, 0.30, 0.22], [0.22, 0.26, 0.16]], 0.025, 8, TILES.PIPE);
  return m;
}

/** Wall-mounted suit capacitor supercharger (+Y front!): heatsink chassis, coils & inductive prongs. */
export function buildPowerCharger(): MeshBuilder {
  const m = createBuilder();
  m.part('heatsink_backplate').box(0, 0.05, 0, 0.86, 0.10, 0.86, {
    all: TILES.DARK,
    left: TILES.VENT,
    right: TILES.VENT,
    parts: { left: 'cooling_fins', right: 'cooling_fins' },
  });
  m.part('inverter_housing').box(0, 0.18, 0, 0.74, 0.16, 0.74, TILES.CASING);
  m.part('hazard_trim').box(0, 0.27, 0.27, 0.68, 0.04, 0.12, TILES.HAZARD);

  // Twin copper transformer coils + central glowing charge meter + twin inductive prongs facing +Y
  for (const [sx, side] of [[-0.24, 'left'], [0.24, 'right']] as const) {
    m.part(`transformer_${side}`).cylinder(sx, 0.30, -0.12, 0.10, 0.10, 0.12, 12, TILES.DRUM, TILES.DRUM, 'y');
    m.part(`inductive_prong_${side}`).cylinder(sx * 0.55, 0.35, 0.14, 0.055, 0.04, 0.14, 10, TILES.ACCENT, TILES.ACCENT, 'y');
    m.part(`prong_tip_${side}`).cylinder(sx * 0.55, 0.435, 0.14, 0.036, 0.036, 0.03, 10, TILES.DISPLAY, TILES.DISPLAY, 'y');
  }
  m.part('charge_bezel').box(0, 0.285, -0.12, 0.22, 0.06, 0.32, {
    all: TILES.FRAME,
    top: TILES.DISPLAY,
    parts: { top: 'charge_meter' },
  });
  m.part('shield_glass').box(0, 0.335, -0.12, 0.24, 0.018, 0.34, TILES.GLASS);
  return m;
}

/** Station operations terminal desk (+Z front) with sloped cabinet, button bank & dual monitors. */
export function buildStationControlConsole(): MeshBuilder {
  const m = createBuilder();
  m.part('base_plinth').box(0, 0.05, 0, 0.88, 0.10, 0.82, TILES.DARK);
  m.part('cabinet_body').frustum(0, 0.10, -0.02, 0.40, 0.35, 0.38, 0.30, 0.42, TILES.CASING, TILES.CASING);
  m.part('front_grille').box(0, 0.28, 0.34, 0.58, 0.22, 0.04, TILES.VENT);

  // Sloped operator control deck facing +Z & dual upper status monitors
  m.part('control_desk').box(0, 0.55, 0.04, 0.86, 0.07, 0.72, TILES.FRAME);
  m.part('button_panel').box(
    0, 0.61, 0.18, 0.72, 0.04, 0.28,
    { all: TILES.DARK, top: TILES.STATUS_LEDS, parts: { top: 'switch_bank' } },
    { rx: 0.24 },
  );
  for (const [sx, side] of [[-0.21, 'left'], [0.21, 'right']] as const) {
    m.part(`monitor_stand_${side}`).box(sx, 0.65, -0.18, 0.10, 0.14, 0.10, TILES.FRAME);
    m.part(`monitor_bezel_${side}`).box(
      sx, 0.80, -0.16, 0.36, 0.24, 0.08,
      { all: TILES.CASING, front: TILES.DISPLAY, parts: { front: `monitor_screen_${side}` } },
      { rx: -0.16, ry: sx < 0 ? 0.14 : -0.14 },
    );
  }
  return m;
}

/** Tactical holographic targeting terminal (+Z front) with armored pedestal & reticle visor. */
export function buildTargetingDisplay(): MeshBuilder {
  const m = createBuilder();
  m.part('base_pedestal').frustum(0, 0, 0, 0.42, 0.38, 0.30, 0.24, 0.22, TILES.DARK, TILES.DARK, TILES.DARK);
  m.part('projector_column').box(0, 0.38, -0.08, 0.44, 0.34, 0.26, {
    all: TILES.CASING,
    back: TILES.VENT,
    parts: { back: 'rear_vent' },
  });
  m.part('keypad_ledge').box(
    0, 0.46, 0.16, 0.52, 0.06, 0.22,
    { all: TILES.FRAME, top: TILES.DISPLAY, parts: { top: 'tactical_keypad' } },
    { rx: 0.32 },
  );

  // Wide armored targeting screen & suspended translucent holographic reticle pane (+Z)
  m.part('display_frame').box(0, 0.74, -0.04, 0.82, 0.38, 0.12, {
    all: TILES.FRAME,
    front: TILES.DISPLAY,
    parts: { front: 'targeting_screen' },
  });
  m.part('sun_hood').box(0, 0.945, 0.04, 0.84, 0.04, 0.22, TILES.ACCENT);
  m.part('holo_emitter_left').cylinder(-0.37, 0.74, 0.08, 0.036, 0.036, 0.26, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('holo_emitter_right').cylinder(0.37, 0.74, 0.08, 0.036, 0.036, 0.26, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('reticle_visor_glass').box(0, 0.74, 0.11, 0.66, 0.30, 0.02, TILES.GLASS);
  return m;
}

/** Ordnance fire-control station panel (+Z front) with guarded launch switch, dials & status hood. */
export function buildWeaponsStationPanel(): MeshBuilder {
  const m = createBuilder();
  m.part('armor_base').box(0, 0.06, 0, 0.86, 0.12, 0.80, TILES.DARK);
  m.part('lower_hull').box(0, 0.30, -0.04, 0.80, 0.36, 0.66, {
    all: TILES.CASING,
    front: TILES.BOLTED_PLATE,
    parts: { front: 'access_hatch' },
  });

  // Angled ordnance control board with guarded red fire button & dial clusters (+Z)
  m.part('control_deck').box(0, 0.53, 0.02, 0.84, 0.10, 0.72, TILES.FRAME, { rx: 0.22 });
  m.part('launch_guard').hollowRing(0, 0.61, 0.16, 0.11, 0.075, 0.07, 8, TILES.HAZARD, TILES.HAZARD, TILES.HAZARD, 'y', { rx: 0.22 }, 0.11, 0.075, Math.PI / 8);
  m.part('launch_button').cylinder(0, 0.62, 0.16, 0.06, 0.055, 0.06, 10, TILES.DISPLAY, TILES.DISPLAY, 'y', 0, { rx: 0.22 });
  m.part('dial_clusters');
  for (const sx of [-0.24, 0.24]) {
    m.cylinder(sx, 0.60, 0.14, 0.065, 0.065, 0.05, 10, TILES.ACCENT, TILES.ACCENT, 'y', 0, { rx: 0.22 });
  }

  // Upper armored telemetry hood facing +Z
  m.part('telemetry_hood').box(0, 0.79, -0.14, 0.78, 0.32, 0.28, {
    all: TILES.CASING,
    front: TILES.DISPLAY,
    parts: { front: 'ordnance_display' },
  });
  m.part('hazard_brow').box(0, 0.965, -0.06, 0.80, 0.04, 0.16, TILES.HAZARD);
  return m;
}

/** Low-profile flickering quantum teleporter pad with corner capacitor pods & glowing portal ring. */
export function buildTeleporterPad(): MeshBuilder {
  const m = createBuilder();
  m.part('pad_plinth').cylinder(0, 0.045, 0, 0.48, 0.45, 0.09, 8, TILES.DARK, TILES.DARK, 'y', Math.PI / 8);
  m.part('outer_bezel').hollowRing(
    0, 0.11, 0, 0.43, 0.31, 0.07, 12,
    TILES.CASING, TILES.FRAME, TILES.HAZARD, 'y',
    undefined, 0.40, 0.31, 0,
    { inner: 'emitter_well', cap: 'hazard_ring' },
  );

  // 4 corner quantum capacitor pods & radial power conduits
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const cx = Math.cos(a) * 0.38, cz = Math.sin(a) * 0.38;
    m.part(`capacitor_pod_${i + 1}`).box(cx, 0.145, cz, 0.13, 0.12, 0.13, TILES.ACCENT, { ry: -a });
    m.part('power_leads').strut([cx, 0.12, cz], [Math.cos(a) * 0.26, 0.12, Math.sin(a) * 0.26], 0.05, 0.04, TILES.PIPE);
  }

  // Recessed glowing emitter ring + central portal core under flush armored glass plate
  m.part('quantum_ring').hollowRing(0, 0.115, 0, 0.29, 0.19, 0.04, 14, TILES.DISPLAY, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('portal_core').cylinder(0, 0.11, 0, 0.14, 0.14, 0.035, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.part('aperture_glass').cylinder(0, 0.155, 0, 0.30, 0.30, 0.02, 14, TILES.GLASS, TILES.GLASS, 'y');
  return m;
}

/** Tall 1x2x1 illuminated ration vending machine (+Z front) with stocked shelves & glass showcase. */
export function buildVendingMachine(): MeshBuilder {
  const m = createBuilder([1, 2, 1]);
  m.part('base_feet').box(0, 0.03, 0, 0.90, 0.06, 0.84, TILES.DARK);
  m.part('main_cabinet').box(0, 0.51, -0.04, 0.90, 0.90, 0.74, {
    all: TILES.CASING,
    back: TILES.VENT,
    top: TILES.FRAME,
    parts: { back: 'condenser_grille', top: 'roof_cap' },
  });

  // Upper showcase bay (-X) with 3 stocked ration shelves behind clear front glass (+Z)
  m.part('showcase_backing').box(-0.12, 0.62, 0.335, 0.54, 0.52, 0.02, TILES.DARK);
  m.part('product_shelves');
  for (const sy of [0.44, 0.60, 0.76]) {
    m.box(-0.12, sy, 0.355, 0.50, 0.022, 0.05, TILES.FRAME);
  }
  m.part('ration_canisters');
  for (const sy of [0.49, 0.65, 0.81]) {
    for (const sx of [-0.28, -0.12, 0.04]) {
      m.cylinder(sx, sy, 0.355, 0.038, 0.038, 0.07, 8, TILES.ACCENT, TILES.ACCENT, 'y');
    }
  }
  m.part('showcase_bezel_left').box(-0.415, 0.60, 0.36, 0.05, 0.58, 0.06, TILES.FRAME);
  m.part('showcase_bezel_top').box(-0.10, 0.915, 0.36, 0.57, 0.05, 0.06, TILES.FRAME);
  m.part('showcase_glass').box(-0.12, 0.62, 0.388, 0.52, 0.52, 0.016, TILES.GLASS);

  // Side illuminated marquee & keypad column (+X) + lower dispense hopper (+Z)
  m.part('control_column').box(0.31, 0.56, 0.36, 0.24, 0.76, 0.06, TILES.FRAME);
  m.part('marquee_display').box(0.31, 0.74, 0.398, 0.17, 0.24, 0.016, TILES.DISPLAY);
  m.part('coin_keypad').box(0.31, 0.50, 0.398, 0.15, 0.14, 0.016, TILES.STATUS_LEDS);

  m.part('dispense_hopper').box(-0.12, 0.21, 0.36, 0.56, 0.20, 0.06, {
    all: TILES.FRAME,
    front: TILES.DARK,
    parts: { front: 'dispense_pocket' },
  });
  m.part('dispense_flap').box(-0.12, 0.22, 0.398, 0.46, 0.11, 0.018, TILES.ACCENT, { rx: -0.22 });
  return m;
}

/** Shared pressurized hydroponic specimen jar base, soil bed, breather cap & clear glass bio-dome. */
function addBioJarEnclosure(m: MeshBuilder, withDome = true): void {
  m.part('jar_plinth').cylinder(0, 0.07, 0, 0.30, 0.27, 0.14, 8, TILES.CASING, TILES.CASING, 'y', Math.PI / 8);
  m.part('collar_ring').hollowRing(0, 0.155, 0, 0.285, 0.22, 0.04, 10, TILES.FRAME, TILES.FRAME, TILES.FRAME, 'y');
  m.part('soil_bed').cylinder(0, 0.16, 0, 0.215, 0.215, 0.06, 10, TILES.DARK, TILES.DARK, 'y');
  if (withDome) {
    m.part('breather_cap').cylinder(0, 0.83, 0, 0.23, 0.15, 0.07, 10, TILES.FRAME, TILES.FRAME, 'y');
    m.part('vent_knob').cylinder(0, 0.885, 0, 0.07, 0.05, 0.04, 8, TILES.CASING, TILES.CASING, 'y');
    m.part('bio_dome_glass').hollowRing(0, 0.485, 0, 0.25, 0.228, 0.62, 12, TILES.GLASS, TILES.GLASS, TILES.GLASS, 'y');
  }
}

/** Pressurized hydroponic glass bio-dome containing a ribbed columnar saguaro cactus specimen. */
export function buildCactusJar(): MeshBuilder {
  const m = createBuilder();
  addBioJarEnclosure(m, true);
  m.part('cactus_trunk').cylinder(0, 0.44, 0, 0.075, 0.062, 0.50, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  m.part('cactus_arm_left').pipePath([[-0.06, 0.38, 0], [-0.14, 0.40, 0], [-0.14, 0.56, 0]], 0.038, 8, TILES.ACCENT);
  m.part('cactus_arm_right').pipePath([[0.06, 0.46, 0.02], [0.13, 0.48, 0.02], [0.13, 0.62, 0.02]], 0.034, 8, TILES.ACCENT);
  m.part('crown_bud').cylinder(0, 0.71, 0, 0.04, 0.02, 0.05, 8, TILES.DRUM, TILES.DRUM, 'y');
  return m;
}

/** Pressurized hydroponic glass bio-dome containing a crimson tulip specimen. */
export function buildFlowerJar(): MeshBuilder {
  const m = createBuilder();
  addBioJarEnclosure(m, true);
  m.part('flower_stem').pipePath([[0, 0.19, 0], [0.02, 0.38, 0.01], [0, 0.56, 0]], 0.022, 8, TILES.PIPE);
  m.part('foliage_leaves');
  m.box(-0.08, 0.30, 0.02, 0.12, 0.025, 0.06, TILES.PIPE, { rz: 0.45 });
  m.box(0.09, 0.36, -0.02, 0.12, 0.025, 0.06, TILES.PIPE, { rz: -0.42 });
  m.part('tulip_calyx').cylinder(0, 0.57, 0, 0.035, 0.065, 0.06, 8, TILES.PIPE, TILES.PIPE, 'y');
  m.part('tulip_blossom').hollowRing(0, 0.65, 0, 0.085, 0.035, 0.11, 8, TILES.ACCENT, TILES.DRUM, TILES.ACCENT, 'y', undefined, 0.065, 0.025, 0, {
    inner: 'tulip_stamen',
  });
  return m;
}

/** Pressurized hydroponic glass bio-dome containing a multi-bloom violet aster cluster. */
export function buildFlowerJarVariant(): MeshBuilder {
  const m = createBuilder();
  addBioJarEnclosure(m, true);
  m.part('branch_stems');
  m.strut([0, 0.19, 0], [0, 0.58, 0], 0.032, 0.032, TILES.PIPE);
  m.strut([0, 0.32, 0], [-0.10, 0.50, 0.05], 0.026, 0.026, TILES.PIPE);
  m.strut([0, 0.35, 0], [0.10, 0.52, -0.04], 0.026, 0.026, TILES.PIPE);

  const blooms = [
    [0, 0.61, 0, 0.085, 'top'],
    [-0.10, 0.52, 0.05, 0.065, 'left'],
    [0.10, 0.54, -0.04, 0.065, 'right'],
  ] as const;
  for (const [bx, by, bz, br, tag] of blooms) {
    m.part(`aster_petals_${tag}`).cylinder(bx, by, bz, br, br * 0.75, 0.045, 8, TILES.ACCENT, TILES.ACCENT, 'y');
    m.part(`aster_center_${tag}`).cylinder(bx, by + 0.035, bz, br * 0.38, br * 0.32, 0.025, 8, TILES.DRUM, TILES.DRUM, 'y');
  }
  return m;
}

/** Pressurized hydroponic glass bio-dome containing a bright golden-yellow daisy specimen. */
export function buildFlowerJarYellow(): MeshBuilder {
  const m = createBuilder();
  addBioJarEnclosure(m, true);
  m.part('daisy_stem').pipePath([[0, 0.19, 0], [-0.02, 0.39, 0], [0, 0.58, 0.02]], 0.024, 8, TILES.PIPE);
  m.part('basal_leaves');
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    m.box(Math.cos(a) * 0.08, 0.27, Math.sin(a) * 0.08, 0.11, 0.022, 0.055, TILES.PIPE, { ry: -a, rz: 0.35 });
  }
  m.part('daisy_corolla').hollowRing(0, 0.61, 0.03, 0.125, 0.048, 0.035, 10, TILES.ACCENT, TILES.ACCENT, TILES.ACCENT, 'y', { rx: 0.35 });
  m.part('daisy_disc').cylinder(0, 0.62, 0.035, 0.052, 0.048, 0.04, 10, TILES.DRUM, TILES.DRUM, 'y', 0, { rx: 0.35 });
  return m;
}

/** Open industrial hydroponic planter pot with cracked dry soil & withered woody branches. */
export function buildDeadPlant(): MeshBuilder {
  const m = createBuilder();
  m.part('planter_pot').frustum(0, 0, 0, 0.24, 0.24, 0.31, 0.31, 0.28, TILES.CASING, TILES.CASING, TILES.CASING);
  m.part('pot_rim').hollowRing(0, 0.29, 0, 0.33, 0.25, 0.05, 8, TILES.FRAME, TILES.DARK, TILES.FRAME, 'y', undefined, 0.33, 0.25, Math.PI / 8, {
    inner: 'pot_lip_bore',
  });
  m.part('dry_soil').cylinder(0, 0.265, 0, 0.24, 0.24, 0.04, 8, TILES.DARK, TILES.DARK, 'y', Math.PI / 8);

  // Twisted bare woody trunk & 3 dry twigs
  m.part('withered_trunk').pipePath([[0, 0.28, 0], [0.04, 0.46, -0.02], [-0.03, 0.66, 0.03], [0.02, 0.80, 0]], 0.028, 8, TILES.ACCENT);
  m.part('dry_branch_left').strut([0.04, 0.46, -0.02], [-0.16, 0.64, 0.13], 0.024, 0.024, TILES.PIPE);
  m.part('dry_branch_right').strut([0.01, 0.54, 0.01], [0.18, 0.72, -0.07], 0.026, 0.026, TILES.PIPE);
  m.part('dry_twig_back').strut([-0.02, 0.64, 0.02], [-0.10, 0.78, -0.13], 0.022, 0.022, TILES.PIPE);
  return m;
}
