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
  // Central octagonal manifold valve body + non-intersecting collar
  m.cylinder(0, 0.50, 0, 0.28, 0.28, 0.44, 8, TILES.CASING, TILES.FRAME, 'y', Math.PI / 8);
  m.hollowRing(0, 0.50, 0, 0.32, 0.25, 0.14, 8, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'y', undefined, undefined, undefined, Math.PI / 8);

  // Flared intake collar at Down (y = 0) backed by solid socket cap (zero wallhack void)
  m.hollowRing(0, 0.08, 0, 0.34, 0.14, 0.16, 12, TILES.PIPE, TILES.DARK, TILES.HAZARD, 'y');
  m.cylinder(0, 0.20, 0, 0.20, 0.17, 0.16, 10, TILES.PIPE, TILES.DARK, 'y');

  // Up output nozzle + bolted flange + recessed dark core plug
  m.cylinder(0, 0.80, 0, 0.16, 0.16, 0.24, 10, TILES.PIPE, TILES.DARK, 'y');
  m.hollowRing(0, 0.94, 0, 0.24, 0.12, 0.12, 12, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'y');

  // 4 lateral output nozzles (+X, -X, +Z, -Z) with hollow mouth depth & capped inner throats
  for (const [ax, sx, sz] of [['x', 1, 0], ['x', -1, 0], ['z', 0, 1], ['z', 0, -1]] as const) {
    m.cylinder(sx * 0.33, 0.50, sz * 0.33, 0.14, 0.14, 0.22, 10, TILES.PIPE, TILES.DARK, ax);
    m.hollowRing(sx * 0.45, 0.50, sz * 0.45, 0.21, 0.10, 0.10, 12, TILES.FRAME, TILES.DARK, TILES.ACCENT, ax);
  }

  // Directional status indicator plates on 45-degree shoulders
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.box(
      Math.cos(a) * 0.24, 0.62, Math.sin(a) * 0.24,
      0.13, 0.15, 0.06,
      { all: TILES.FRAME, front: TILES.DISPLAY, back: TILES.DISPLAY },
      { ry: -a + Math.PI / 2 },
    );
  }
  return m;
}

/** Linear vertical booster conduit: socket-capped collars, clear glass sleeve & helical auger. */
export function buildItemPipeStraight(): MeshBuilder {
  const m = createBuilder();
  m.hollowRing(0, 0.08, 0, 0.34, 0.16, 0.16, 12, TILES.FRAME, TILES.DARK, TILES.HAZARD, 'y');
  m.hollowRing(0, 0.92, 0, 0.34, 0.16, 0.16, 12, TILES.FRAME, TILES.DARK, TILES.ACCENT, 'y');
  m.cylinder(0, 0.19, 0, 0.23, 0.23, 0.14, 12, TILES.CASING, TILES.DARK, 'y');
  m.cylinder(0, 0.81, 0, 0.23, 0.23, 0.14, 12, TILES.CASING, TILES.DARK, 'y');

  // Internal helical auger & central axle visible through translucent GLASS outer sleeve
  m.cylinder(0, 0.50, 0, 0.068, 0.068, 0.54, 8, TILES.PIPE, TILES.ACCENT, 'y');
  for (let i = 0; i < 4; i++) {
    m.hollowRing(0, 0.32 + i * 0.12, 0, 0.155, 0.072, 0.04, 10, TILES.ACCENT, TILES.DARK, TILES.DISPLAY, 'y');
  }
  m.hollowRing(0, 0.50, 0, 0.22, 0.19, 0.50, 12, TILES.GLASS, TILES.GLASS, TILES.FRAME, 'y');

  // 4 external structural tie-rods + grounded front flow booster housing (+Z)
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.cylinder(Math.cos(a) * 0.27, 0.50, Math.sin(a) * 0.27, 0.03, 0.03, 0.72, 6, TILES.FRAME, TILES.ACCENT, 'y');
  }
  m.box(0, 0.50, 0.28, 0.24, 0.36, 0.16, { all: TILES.CASING, front: TILES.DISPLAY, left: TILES.VENT, right: TILES.VENT });
  return m;
}

/** 3-to-1 converging Y-manifold: socket-capped intakes on Down/Left/Right -> Up output. */
export function buildItemPipeMerger(): MeshBuilder {
  const m = createBuilder();
  m.frustum(0, 0.26, 0, 0.28, 0.24, 0.22, 0.22, 0.44, TILES.CASING, TILES.FRAME, TILES.DARK);

  // Down + Left + Right flanged intakes plugged with recessed dark bores (zero wallhack)
  m.hollowRing(0, 0.08, 0, 0.30, 0.14, 0.16, 12, TILES.PIPE, TILES.DARK, TILES.HAZARD, 'y');
  m.cylinder(0, 0.19, 0, 0.17, 0.17, 0.16, 10, TILES.PIPE, TILES.DARK, 'y');
  for (const sx of [-1, 1]) {
    m.cylinder(sx * 0.32, 0.44, 0, 0.15, 0.15, 0.24, 10, TILES.PIPE, TILES.DARK, 'x');
    m.hollowRing(sx * 0.45, 0.44, 0, 0.23, 0.12, 0.10, 12, TILES.FRAME, TILES.DARK, TILES.HAZARD, 'x');
  }

  // Up output flange + recessed dark throat
  m.cylinder(0, 0.77, 0, 0.20, 0.20, 0.20, 12, TILES.PIPE, TILES.DARK, 'y');
  m.hollowRing(0, 0.92, 0, 0.32, 0.15, 0.16, 12, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'y');

  // Front/back inspection hatches + check valve solenoids seated cleanly on housing shoulders
  m.box(0, 0.48, 0.25, 0.28, 0.26, 0.08, { all: TILES.FRAME, front: TILES.DISPLAY });
  m.box(0, 0.48, -0.25, 0.28, 0.26, 0.08, { all: TILES.FRAME, back: TILES.DISPLAY });
  for (const sx of [-0.18, 0.18]) {
    m.cylinder(sx, 0.68, 0.15, 0.045, 0.045, 0.18, 8, TILES.ACCENT, TILES.DARK, 'y');
  }
  return m;
}

/** Riveted aerospace alu crate: open corner cage, non-coplanar corrugated hull, lid clasps. */
export function buildAluminiumCrate(): MeshBuilder {
  const m = createBuilder();
  m.cage(-0.49, 0.01, -0.49, 0.49, 0.96, 0.49, 0.08, TILES.FRAME);
  // Inset corrugated cargo hull (0.79 -> +-0.395) & lid strictly inside cage inner opening (0.41)
  m.box(0, 0.48, 0, 0.79, 0.78, 0.79, { all: TILES.VENT, top: TILES.CASING, bottom: TILES.DARK });
  m.frustum(0, 0.87, 0, 0.395, 0.395, 0.34, 0.34, 0.11, TILES.CASING, TILES.DRUM);

  // Flush front/rear clasps seated below top cage rail (y < 0.88) & stepped manifest placard
  for (const lx of [-0.24, 0.24]) {
    m.box(lx, 0.80, 0.415, 0.08, 0.11, 0.045, TILES.ACCENT);
    m.box(lx, 0.80, -0.415, 0.08, 0.11, 0.045, TILES.ACCENT);
  }
  for (const sx of [-0.42, 0.42]) m.box(sx, 0.49, 0, 0.05, 0.08, 0.32, TILES.ACCENT);
  m.box(0, 0.47, 0.42, 0.34, 0.20, 0.05, TILES.CASING);
  m.box(0, 0.65, 0.42, 0.46, 0.07, 0.05, TILES.HAZARD);
  return m;
}

/** Heavy bolted iron strongbox: skid runners, axis-aligned belly girders & proud latch bar. */
export function buildIronCrate(): MeshBuilder {
  const m = createBuilder();
  for (const sx of [-0.34, 0.34]) m.box(sx, 0.04, 0, 0.18, 0.08, 0.94, TILES.DARK);
  m.cage(-0.48, 0.085, -0.48, 0.48, 0.985, 0.48, 0.085, TILES.FRAME, TILES.HAZARD);
  // Inset hull strictly clear of cage corner posts (+-0.395) and top rail (y=0.90)
  m.box(0, 0.535, 0, 0.76, 0.75, 0.76, { all: TILES.CASING, top: TILES.DRUM, bottom: TILES.DARK });

  // Clean axis-aligned belly band rails proud of 0.38 hull with stepped side rail height
  m.box(0, 0.535, 0.408, 0.78, 0.11, 0.05, TILES.FRAME);
  m.box(0, 0.535, -0.408, 0.78, 0.11, 0.05, TILES.FRAME);
  m.box(0.408, 0.535, 0, 0.05, 0.092, 0.78, TILES.FRAME);
  m.box(-0.408, 0.535, 0, 0.05, 0.092, 0.78, TILES.FRAME);
  m.box(0, 0.945, 0, 0.77, 0.065, 0.77, TILES.CASING);

  // Dual front hinge barrels + stepped sliding lock bar clear in front of belly band
  for (const lx of [-0.26, 0.26]) m.cylinder(lx, 0.535, 0.445, 0.04, 0.04, 0.24, 8, TILES.PIPE, TILES.FRAME, 'y');
  m.box(0, 0.535, 0.47, 0.44, 0.06, 0.04, TILES.ACCENT);
  return m;
}

/** Pressurized mil-spec titanium vault case: chamfered octagon hull, corner bumpers & lid struts. */
export function buildTitaniumCrate(): MeshBuilder {
  const m = createBuilder();
  m.box(0, 0.05, 0, 0.90, 0.10, 0.90, TILES.DARK);
  m.box(0, 0.93, 0, 0.90, 0.10, 0.90, TILES.FRAME);
  m.cylinder(0, 0.49, 0, 0.45, 0.45, 0.78, 8, TILES.CASING, TILES.DRUM, 'y', Math.PI / 8);

  for (const sx of [-0.41, 0.41]) {
    for (const sz of [-0.41, 0.41]) {
      m.box(sx, 0.49, sz, 0.11, 0.80, 0.11, TILES.FRAME);
      m.box(sx, 0.75, sz, 0.13, 0.08, 0.13, TILES.ACCENT);
    }
  }
  for (const sx of [-0.30, 0.30]) {
    m.cylinder(sx, 0.49, 0.425, 0.032, 0.032, 0.76, 8, TILES.PIPE, TILES.ACCENT, 'y');
  }
  m.hollowRing(0, 0.48, 0.45, 0.13, 0.085, 0.05, 10, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'z');
  m.box(0, 0.72, 0.44, 0.34, 0.075, 0.05, { all: TILES.FRAME, front: TILES.DISPLAY });
  return m;
}

/** High-security vault safe: stepped non-coplanar door leaf, 3-strut crank wheel, hinges & keypad. */
export function buildSafe(): MeshBuilder {
  const m = createBuilder();
  for (const sx of [-0.36, 0.36]) {
    for (const sz of [-0.36, 0.36]) m.box(sx, 0.04, sz, 0.18, 0.08, 0.18, TILES.DARK);
  }
  // Stepped Z layers (>=0.02 separation) eliminating all coplanar face flicker
  m.box(0, 0.52, -0.05, 0.90, 0.88, 0.80, { all: TILES.CASING, top: TILES.FRAME, bottom: TILES.DARK });
  m.box(0, 0.52, 0.38, 0.88, 0.84, 0.06, TILES.FRAME);
  m.box(0, 0.52, 0.405, 0.68, 0.68, 0.05, { all: TILES.CASING, front: TILES.DRUM });

  // Vault crank wheel stepped strictly in front of door leaf (z = 0.43..0.48) with strut spokes
  const cx = -0.07, cy = 0.50, cz = 0.465;
  m.cylinder(cx, cy, cz - 0.01, 0.052, 0.052, 0.06, 10, TILES.ACCENT, TILES.FRAME, 'z');
  m.hollowRing(cx, cy, cz, 0.185, 0.142, 0.035, 14, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'z');
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    m.strut(
      [cx + Math.cos(a) * 0.035, cy + Math.sin(a) * 0.035, cz],
      [cx + Math.cos(a) * 0.168, cy + Math.sin(a) * 0.168, cz],
      0.020, 0.020, TILES.ACCENT,
    );
  }

  // Heavy side hinge barrels (-X) & proudly stepped digital keypad (+X)
  for (const hy of [0.28, 0.72]) m.cylinder(-0.39, hy, 0.40, 0.045, 0.045, 0.14, 8, TILES.PIPE, TILES.ACCENT, 'y');
  m.box(0.22, 0.62, 0.45, 0.14, 0.22, 0.04, { all: TILES.FRAME, front: TILES.DISPLAY });
  return m;
}

/** Tactical Mk-IV cobalt ordnance on strut cradle with ogive fuse & axis-aligned tail box shroud. */
export function buildCobaltBomb(): MeshBuilder {
  const m = createBuilder();
  m.box(0, 0.05, 0, 0.66, 0.08, 0.84, TILES.DARK);
  for (const cz of [-0.22, 0.22]) {
    m.strut([-0.24, 0.09, cz], [-0.15, 0.36, cz], 0.075, 0.075, TILES.FRAME);
    m.strut([0.24, 0.09, cz], [0.15, 0.36, cz], 0.075, 0.075, TILES.FRAME);
    m.box(0, 0.19, cz, 0.36, 0.07, 0.062, TILES.CASING);
  }

  m.cylinder(0, 0.48, -0.02, 0.23, 0.23, 0.48, 12, TILES.DRUM, TILES.CASING, 'z');
  m.hollowRing(0, 0.48, 0.08, 0.255, 0.22, 0.11, 12, TILES.HAZARD, TILES.DARK, TILES.ACCENT, 'z');
  m.cylinder(0, 0.48, 0.30, 0.23, 0.11, 0.18, 12, TILES.ACCENT, TILES.DARK, 'z');
  m.cylinder(0, 0.48, 0.43, 0.11, 0.02, 0.09, 10, TILES.DISPLAY, TILES.DISPLAY, 'z');
  m.cylinder(0, 0.48, -0.34, 0.12, 0.22, 0.16, 12, TILES.CASING, TILES.DARK, 'z');

  // Corner-free axis-aligned tail shroud & stepped-depth cruciform fins (-Z)
  m.box(0, 0.48, -0.38, 0.44, 0.032, 0.148, TILES.FRAME);
  m.box(0, 0.48, -0.38, 0.032, 0.44, 0.158, TILES.FRAME);
  m.box(0, 0.72, -0.38, 0.52, 0.04, 0.162, TILES.HAZARD);
  m.box(0, 0.24, -0.38, 0.52, 0.04, 0.162, TILES.HAZARD);
  m.box(-0.24, 0.48, -0.38, 0.04, 0.44, 0.152, TILES.HAZARD);
  m.box(0.24, 0.48, -0.38, 0.04, 0.44, 0.152, TILES.HAZARD);

  m.box(0, 0.74, 0.04, 0.18, 0.08, 0.18, { all: TILES.FRAME, front: TILES.DISPLAY, top: TILES.DISPLAY });
  return m;
}

/** Bulbous fission fat-core warhead in heavy launch cradle with Cherenkov core sight glass. */
export function buildUraniumBomb(): MeshBuilder {
  const m = createBuilder();
  m.box(0, 0.05, 0, 0.78, 0.10, 0.88, TILES.FRAME);
  for (const cz of [-0.25, 0.25]) {
    m.frustum(0, 0.10, cz, 0.36, 0.07, 0.28, 0.07, 0.18, TILES.DARK, TILES.CASING);
    m.strut([-0.30, 0.14, cz], [-0.20, 0.36, cz], 0.07, 0.07, TILES.FRAME);
    m.strut([0.30, 0.14, cz], [0.20, 0.36, cz], 0.07, 0.07, TILES.FRAME);
  }

  m.cylinder(0, 0.50, 0, 0.31, 0.31, 0.34, 14, TILES.DRUM, TILES.CASING, 'z');
  m.cylinder(0, 0.50, 0.25, 0.31, 0.18, 0.18, 14, TILES.HAZARD, TILES.ACCENT, 'z');
  m.cylinder(0, 0.50, 0.39, 0.18, 0.04, 0.12, 12, TILES.CASING, TILES.DISPLAY, 'z');
  m.cylinder(0, 0.50, -0.25, 0.18, 0.31, 0.18, 14, TILES.CASING, TILES.DARK, 'z');

  // Corner-free tail shroud & stepped-depth cruciform fins (-Z)
  m.box(0, 0.50, -0.38, 0.515, 0.038, 0.148, TILES.ACCENT);
  m.box(0, 0.50, -0.38, 0.038, 0.515, 0.158, TILES.ACCENT);
  m.box(0, 0.78, -0.38, 0.60, 0.045, 0.162, TILES.HAZARD);
  m.box(0, 0.22, -0.38, 0.60, 0.045, 0.162, TILES.HAZARD);
  m.box(-0.28, 0.50, -0.38, 0.045, 0.515, 0.152, TILES.HAZARD);
  m.box(0.28, 0.50, -0.38, 0.045, 0.515, 0.152, TILES.HAZARD);

  // Lifting lug & see-through Cherenkov core glow ports on left/right sides
  m.hollowRing(0, 0.85, 0, 0.09, 0.045, 0.06, 10, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'x');
  for (const sx of [-1, 1]) {
    m.box(sx * 0.295, 0.52, 0, 0.05, 0.18, 0.24, TILES.FRAME);
    m.box(sx * 0.325, 0.52, 0, 0.025, 0.12, 0.18, { all: TILES.DISPLAY, fit: true });
    m.box(sx * 0.342, 0.52, 0, 0.015, 0.14, 0.20, TILES.GLASS);
  }
  return m;
}

/** Pilot helm station: anchored bucket seat (-Z), cantilevered MFD boom, holo wings & HOTAS (+Z). */
export function buildShipConsole(): MeshBuilder {
  const m = createBuilder();
  m.box(0, 0.04, 0, 0.88, 0.08, 0.92, TILES.DARK);

  // Pilot seat pedestal, cushion, spine-supported backrest & grounded armrests (-Z)
  m.cylinder(0, 0.16, -0.22, 0.14, 0.10, 0.18, 10, TILES.FRAME, TILES.DARK, 'y');
  m.box(0, 0.28, -0.20, 0.44, 0.10, 0.40, TILES.CASING);
  m.strut([0, 0.30, -0.34], [0, 0.62, -0.39], 0.12, 0.08, TILES.FRAME);
  m.box(0, 0.58, -0.38, 0.40, 0.50, 0.09, { all: TILES.CASING, front: TILES.ACCENT }, { rx: -0.14 });
  m.box(0, 0.85, -0.40, 0.26, 0.14, 0.11, TILES.FRAME);
  for (const ax of [-0.24, 0.24]) {
    m.box(ax, 0.34, -0.22, 0.055, 0.10, 0.07, TILES.FRAME);
    m.box(ax, 0.40, -0.20, 0.07, 0.055, 0.34, TILES.FRAME);
  }

  // Console pedestal (+Z), center-grouped HOTAS/keypad & inward-wrapped cockpit MFD trio facing seat (-Z)
  m.frustum(0, 0.08, 0.26, 0.34, 0.20, 0.28, 0.12, 0.40, TILES.CASING, TILES.FRAME);
  m.box(0, 0.50, 0.22, 0.72, 0.08, 0.26, TILES.FRAME);
  m.cylinder(-0.11, 0.575, 0.145, 0.036, 0.024, 0.075, 8, TILES.ACCENT, TILES.HAZARD, 'y');
  m.cylinder(0.11, 0.58, 0.145, 0.03, 0.038, 0.085, 8, TILES.DARK, TILES.ACCENT, 'y');
  m.box(0, 0.55, 0.15, 0.12, 0.022, 0.09, { all: TILES.CASING, top: TILES.DISPLAY });

  m.box(0, 0.60, 0.32, 0.56, 0.07, 0.055, TILES.DARK);
  m.box(0, 0.72, 0.34, 0.34, 0.22, 0.055, { all: TILES.FRAME, back: TILES.DISPLAY }, { rx: 0.24 });
  m.box(-0.29, 0.71, 0.29, 0.23, 0.20, 0.05, { all: TILES.FRAME, back: TILES.DISPLAY }, { rx: 0.22, ry: -0.44 });
  m.box(0.29, 0.71, 0.29, 0.23, 0.20, 0.05, { all: TILES.FRAME, back: TILES.DISPLAY }, { rx: 0.22, ry: 0.44 });
  return m;
}

/** Armored fire-control turret seat: non-overlapping blast wings, spine-mounted backrest & visor. */
export function buildCannonConsole(): MeshBuilder {
  const m = createBuilder();
  m.box(0, 0.05, 0, 0.88, 0.10, 0.90, TILES.DARK);

  // Seat pedestal, cushion, spine-anchored inset backrest & hazard headrest trim
  m.cylinder(0, 0.20, -0.22, 0.16, 0.12, 0.20, 10, TILES.FRAME, TILES.DARK, 'y');
  m.box(0, 0.32, -0.20, 0.42, 0.10, 0.36, TILES.CASING);
  m.strut([0, 0.33, -0.33], [0, 0.64, -0.37], 0.14, 0.09, TILES.FRAME);
  m.box(0, 0.61, -0.36, 0.38, 0.48, 0.11, TILES.CASING, { rx: -0.08 });
  m.box(0, 0.77, -0.31, 0.34, 0.10, 0.03, TILES.HAZARD, { rx: -0.08, oy: 0.61, oz: -0.36 });

  // Center front blast pedestal (x in [-0.32, +0.32]) clear inside outer armored wing shields (x in +-[0.345, 0.415])
  m.frustum(0, 0.10, 0.24, 0.32, 0.19, 0.30, 0.17, 0.48, TILES.CASING, TILES.FRAME);
  for (const sx of [-0.38, 0.38]) {
    m.box(sx, 0.42, 0.16, 0.07, 0.64, 0.32, TILES.FRAME);
  }

  // Targeter CRT periscope hood seated cleanly on pedestal top + HUD combiner glass + dual grips
  m.box(0, 0.70, 0.24, 0.44, 0.24, 0.22, { all: TILES.CASING, back: TILES.DISPLAY });
  m.box(0, 0.84, 0.24, 0.36, 0.04, 0.16, TILES.HAZARD);
  m.box(0, 0.88, 0.14, 0.26, 0.12, 0.02, TILES.GLASS);
  m.cylinder(-0.16, 0.53, 0.08, 0.03, 0.03, 0.16, 8, TILES.ACCENT, TILES.DISPLAY, 'x');
  m.cylinder(0.16, 0.53, 0.08, 0.03, 0.03, 0.16, 8, TILES.ACCENT, TILES.DISPLAY, 'x');
  return m;
}

/** Gimbaled optical recon camera pod: hull flange (-Y), trunnion yoke & clear objective lens (+Y). */
export function buildShipCamera(): MeshBuilder {
  const m = createBuilder();
  m.cylinder(0, 0.06, 0, 0.40, 0.36, 0.12, 12, TILES.FRAME, TILES.DARK, 'y');
  m.cylinder(0, 0.17, 0, 0.26, 0.24, 0.10, 12, TILES.ACCENT, TILES.CASING, 'y');

  // Pan-tilt U-fork + horizontal trunnion axle through camera pod
  m.box(0, 0.26, 0, 0.58, 0.10, 0.20, TILES.FRAME);
  m.box(-0.26, 0.48, 0, 0.09, 0.42, 0.18, TILES.FRAME);
  m.box(0.26, 0.48, 0, 0.09, 0.42, 0.18, TILES.FRAME);
  m.cylinder(0, 0.56, 0, 0.05, 0.05, 0.58, 8, TILES.ACCENT, TILES.FRAME, 'x');

  // Sensor pod pointing +Y
  m.box(0, 0.56, 0, 0.40, 0.34, 0.36, { all: TILES.CASING, top: TILES.DARK, front: TILES.VENT });
  // Objective barrel with recessed glowing optics behind clear GLASS lens (zero wallhack!)
  m.hollowRing(0, 0.81, -0.04, 0.16, 0.12, 0.22, 14, TILES.DRUM, TILES.DARK, TILES.ACCENT, 'y');
  m.cylinder(0, 0.74, -0.04, 0.12, 0.12, 0.04, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.cylinder(0, 0.81, -0.04, 0.115, 0.115, 0.04, 12, TILES.GLASS, TILES.GLASS, 'y');

  // Secondary IR optics & laser diode + smooth armored conduit
  m.cylinder(0.12, 0.74, 0.12, 0.045, 0.045, 0.06, 10, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.hollowRing(0.12, 0.77, 0.12, 0.07, 0.045, 0.12, 10, TILES.FRAME, TILES.DARK, TILES.ACCENT, 'y');
  m.cylinder(-0.12, 0.76, 0.12, 0.04, 0.04, 0.10, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.pipePath(
    [[-0.18, 0.18, 0.14], [-0.36, 0.26, 0.14], [-0.36, 0.56, 0.14], [-0.21, 0.56, 0.14]],
    0.03, 8, TILES.PIPE, TILES.FRAME,
  );
  return m;
}

/** Vernier chemical thruster: non-coplanar stepped lugs, sealed throat & LOX/LH2 feed pipes. */
export function buildThrusterWeak(): MeshBuilder {
  const m = createBuilder();
  // Mounting bulkhead (+Y) & strictly stepped-below/inset corner gussets (zero coplanar flicker!)
  m.box(0, 0.94, 0, 0.88, 0.12, 0.88, { all: TILES.FRAME, top: TILES.DARK, bottom: TILES.CASING });
  for (const sx of [-0.34, 0.34]) {
    for (const sz of [-0.34, 0.34]) {
      m.box(sx, 0.82, sz, 0.12, 0.12, 0.12, TILES.HAZARD);
    }
  }

  // Fuel manifold dome, combustion chamber neck & solid chamber seal plug above hollow bell
  m.cylinder(0, 0.77, 0, 0.28, 0.34, 0.22, 12, TILES.CASING, TILES.FRAME, 'y');
  m.cylinder(0, 0.56, 0, 0.17, 0.24, 0.22, 12, TILES.DRUM, TILES.DARK, 'y');
  m.cylinder(0, 0.44, 0, 0.145, 0.145, 0.06, 12, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.hollowRing(0, 0.24, 0, 0.39, 0.33, 0.42, 14, TILES.DRUM, TILES.DISPLAY, TILES.ACCENT, 'y', undefined, 0.18, 0.13);

  // 4 smooth external LOX/LH2 feed pipes from bulkhead lugs into combustion chamber collar
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    m.pipePath(
      [[ca * 0.32, 0.82, sa * 0.32], [ca * 0.38, 0.64, sa * 0.38], [ca * 0.22, 0.48, sa * 0.22]],
      0.036, 8, TILES.PIPE, TILES.FRAME,
    );
  }
  return m;
}
