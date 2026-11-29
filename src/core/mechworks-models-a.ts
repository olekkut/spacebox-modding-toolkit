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
  // Corner legs + bottom apron rail
  for (const sx of [-0.41, 0.41]) {
    for (const sz of [-0.41, 0.41]) {
      m.box(sx, 0.04, sz, 0.13, 0.08, 0.13, TILES.FRAME);
      m.box(sx, 0.27, sz, 0.09, 0.38, 0.09, TILES.FRAME);
    }
  }
  m.box(0, 0.09, 0, 0.72, 0.05, 0.72, TILES.DARK);

  // Under-bench sliding tool drawer (+Z) with non-overlapping hazard faceplate & bar handle
  m.box(-0.08, 0.35, 0.03, 0.56, 0.18, 0.66, TILES.CASING);
  m.box(-0.08, 0.35, 0.37, 0.48, 0.13, 0.025, TILES.HAZARD);
  m.box(-0.08, 0.35, 0.40, 0.20, 0.035, 0.03, TILES.ACCENT);

  // Slotted heavy workbench deck (y = 0.46..0.54)
  m.box(0, 0.50, 0, 0.94, 0.08, 0.92, { all: TILES.FRAME, top: TILES.ACCENT, bottom: TILES.DARK });

  // Flush-mounted front-right mechanical vise
  m.box(0.28, 0.58, 0.30, 0.18, 0.08, 0.22, TILES.CASING);
  m.box(0.28, 0.64, 0.38, 0.16, 0.06, 0.055, TILES.FRAME);
  m.box(0.28, 0.64, 0.22, 0.16, 0.06, 0.055, TILES.FRAME);
  m.cylinder(0.28, 0.58, 0.44, 0.02, 0.02, 0.09, 8, TILES.PIPE, TILES.ACCENT, 'z');

  // Glowing blueprint grid under clear translucent glass cutting mat
  m.box(-0.08, 0.548, 0.08, 0.40, 0.014, 0.38, { all: TILES.DARK, top: TILES.DISPLAY });
  m.box(-0.08, 0.562, 0.08, 0.44, 0.014, 0.42, TILES.GLASS);

  // Rear C-frame gantry & strut-locked 3-axis robotic welding arm (zero floating joints)
  m.box(-0.26, 0.72, -0.34, 0.14, 0.36, 0.14, TILES.FRAME);
  const pShoulder: Vec3 = [-0.26, 0.90, -0.34];
  const pElbow: Vec3 = [-0.15, 0.84, -0.05];
  const pWrist: Vec3 = [-0.06, 0.71, 0.08];
  m.cylinder(pShoulder[0], pShoulder[1], pShoulder[2], 0.085, 0.085, 0.15, 10, TILES.ACCENT, TILES.DARK, 'x');
  m.strut(pShoulder, pElbow, 0.075, 0.075, TILES.PIPE);
  m.cylinder(pElbow[0], pElbow[1], pElbow[2], 0.06, 0.06, 0.12, 10, TILES.FRAME, TILES.DARK, 'x');
  m.strut(pElbow, pWrist, 0.058, 0.058, TILES.CASING);
  m.cylinder(pWrist[0], pWrist[1], pWrist[2], 0.045, 0.045, 0.07, 10, TILES.FRAME, TILES.DARK, 'y');
  m.cylinder(pWrist[0], pWrist[1] - 0.06, pWrist[2], 0.032, 0.015, 0.06, 10, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // Angled holo CRT mounted firmly on a vertical pedestal column
  m.box(0.24, 0.60, -0.24, 0.14, 0.12, 0.12, TILES.FRAME);
  m.box(0.24, 0.74, -0.24, 0.28, 0.22, 0.15, { all: TILES.CASING, front: TILES.DISPLAY }, { rx: -0.32, ry: -0.22 });
  m.pipePath(
    [[-0.33, 0.54, -0.35], [-0.41, 0.74, -0.35], [-0.28, 0.87, -0.34]],
    0.026, 8, TILES.PIPE, TILES.FRAME,
  );
  return m;
}

/** Modular open exoskeleton frame with strut-anchored drive block & heat-sink vent module. */
export function buildBasicMachine(): MeshBuilder {
  const m = createBuilder();
  m.cage(-0.48, 0.02, -0.48, 0.48, 0.98, 0.48, 0.09, TILES.FRAME, TILES.HAZARD);
  // Inset split floor crossbars clear of cage bottom rail (y=0.02) and each other
  m.box(0, 0.055, 0, 0.78, 0.05, 0.24, TILES.DARK);
  m.box(0, 0.055, -0.255, 0.24, 0.05, 0.27, TILES.DARK);
  m.box(0, 0.055, 0.255, 0.24, 0.05, 0.27, TILES.DARK);

  // Central suspended cylindrical drive block + gearbox collar
  m.cylinder(0, 0.50, 0, 0.23, 0.23, 0.52, 12, TILES.DRUM, TILES.CASING, 'y');
  m.hollowRing(0, 0.50, 0, 0.29, 0.21, 0.12, 12, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'y');

  // 8 exact corner-to-core tension struts locking gearbox squarely to cage corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      m.strut([sx * 0.42, 0.09, sz * 0.42], [sx * 0.15, 0.45, sz * 0.15], 0.06, 0.06, TILES.CASING);
      m.strut([sx * 0.42, 0.91, sz * 0.42], [sx * 0.15, 0.55, sz * 0.15], 0.06, 0.06, TILES.CASING);
    }
  }

  // Exposed cross-manifold fluid couplings + grounded side radiator fin box
  m.cylinder(0, 0.50, 0, 0.085, 0.085, 0.86, 10, TILES.PIPE, TILES.DARK, 'x');
  m.cylinder(0, 0.50, 0, 0.085, 0.085, 0.86, 10, TILES.PIPE, TILES.DARK, 'z');
  m.box(0.28, 0.19, 0.25, 0.18, 0.24, 0.16, { all: TILES.CASING, front: TILES.VENT, right: TILES.VENT });
  m.pipePath([[0.28, 0.31, 0.25], [0.28, 0.44, 0.25], [0.16, 0.48, 0.14]], 0.03, 8, TILES.PIPE, TILES.FRAME);
  return m;
}

/** Smelting foundry: plinth ash tray, open glowing firebox with slim grate, centered hood & stack. */
export function buildFurnace(): MeshBuilder {
  const m = createBuilder();
  m.cage(-0.47, 0.02, -0.47, 0.47, 0.96, 0.47, 0.07, TILES.FRAME);

  // Hearth plinth strictly inside cage inner span (0.80) + raised ash drawer clear of front rail
  m.box(0, 0.095, 0, 0.79, 0.13, 0.79, TILES.DARK);
  m.box(0, 0.125, 0.425, 0.44, 0.06, 0.07, TILES.CASING);

  // Main refractory furnace body centered on cz = -0.06 (z in [-0.37, +0.25], y in [0.16, 0.70])
  m.box(0, 0.43, -0.06, 0.76, 0.54, 0.62, { all: TILES.CASING, front: TILES.DARK });

  // Open unobstructed roaring firebox cavity (+Z) with non-coplanar arch, grate & forward hatch
  m.box(0, 0.38, 0.265, 0.44, 0.34, 0.025, { all: TILES.DISPLAY, fit: true });
  m.box(0, 0.585, 0.315, 0.62, 0.07, 0.11, TILES.FRAME);
  m.box(-0.27, 0.38, 0.315, 0.08, 0.34, 0.10, TILES.FRAME);
  m.box(0.27, 0.38, 0.315, 0.08, 0.34, 0.10, TILES.FRAME);
  m.box(0, 0.185, 0.315, 0.62, 0.05, 0.11, TILES.DARK);

  // Slim front grate fender separated in Z so bars never share coplanar depth faces
  for (const gx of [-0.12, 0.12]) {
    m.box(gx, 0.38, 0.355, 0.022, 0.33, 0.022, TILES.FRAME);
  }
  m.box(0, 0.29, 0.332, 0.45, 0.022, 0.020, TILES.FRAME);

  // Hinged cast-iron firebox hatch swung open forward off left jamb, clear of front-left cage pillar
  m.cylinder(-0.305, 0.38, 0.375, 0.024, 0.024, 0.32, 8, TILES.ACCENT, TILES.DARK, 'y');
  m.box(-0.245, 0.38, 0.395, 0.11, 0.28, 0.025, TILES.HAZARD, { ry: -1.15, ox: -0.305, oz: 0.38 });

  // Symmetrically centered smoke hood (cz = -0.06!) & aligned flue chimney + dark soot baffle
  m.frustum(0, 0.70, -0.06, 0.38, 0.31, 0.20, 0.20, 0.14, TILES.CASING, TILES.FRAME);
  m.hollowRing(0, 0.91, -0.06, 0.16, 0.10, 0.14, 12, TILES.DRUM, TILES.DARK, TILES.FRAME, 'y');
  m.cylinder(0, 0.86, -0.06, 0.105, 0.105, 0.03, 12, TILES.DARK, TILES.DARK, 'y');

  // Side blower intake box & smooth exhaust heat pipe entering hood
  m.box(-0.39, 0.36, -0.06, 0.13, 0.28, 0.34, TILES.VENT);
  m.pipePath(
    [[0.30, 0.24, -0.20], [0.43, 0.24, -0.20], [0.43, 0.77, -0.14], [0.16, 0.77, -0.06]],
    0.038, 8, TILES.PIPE, TILES.FRAME,
  );
  return m;
}

/** High-temp induction arc smelter with copper coil rings, electrodes & see-through molten core. */
export function buildEnhancedFurnace(): MeshBuilder {
  const m = createBuilder();
  m.cage(-0.48, 0.02, -0.48, 0.48, 0.98, 0.48, 0.08, TILES.FRAME, TILES.HAZARD);
  m.box(0, 0.085, 0, 0.79, 0.11, 0.79, TILES.DARK);

  // Induction crucible + coil rings centered at cz = -0.08, clear behind cantilevered viewport bay
  m.cylinder(0, 0.48, -0.08, 0.215, 0.215, 0.68, 12, TILES.CASING, TILES.FRAME, 'y');
  for (const sx of [-0.255, 0.255]) {
    m.box(sx, 0.46, -0.08, 0.065, 0.56, 0.065, TILES.FRAME);
  }
  for (let i = 0; i < 5; i++) {
    const ry = 0.22 + i * 0.12;
    m.hollowRing(0, ry, -0.08, 0.295, 0.235, 0.055, 14, TILES.DRUM, TILES.DARK, TILES.DRUM, 'y');
  }

  // Front molten core inspection bay projecting strictly in front of coil rings (z >= 0.22)
  m.box(0, 0.52, 0.258, 0.28, 0.34, 0.075, TILES.FRAME);
  m.box(0, 0.52, 0.305, 0.22, 0.28, 0.018, { all: TILES.DISPLAY, fit: true });
  m.box(0, 0.52, 0.326, 0.24, 0.30, 0.018, TILES.GLASS);

  // Grounded pyrometer telemetry console on +Z front base with stepped pedestal width
  m.box(0, 0.165, 0.34, 0.34, 0.09, 0.14, TILES.FRAME);
  m.box(0, 0.255, 0.36, 0.40, 0.16, 0.14, { all: TILES.CASING, front: TILES.DISPLAY }, { rx: -0.35 });

  // Overhead electrode bridge & 3 carbon electrodes aligned on cz = -0.08
  m.box(0, 0.88, -0.08, 0.78, 0.09, 0.28, TILES.FRAME);
  for (const ex of [-0.14, 0, 0.14]) {
    m.cylinder(ex, 0.81, -0.08, 0.042, 0.042, 0.28, 8, TILES.ACCENT, TILES.DISPLAY, 'y');
  }

  // Rear heat sink + smooth manifold return pipe
  m.box(-0.34, 0.48, -0.34, 0.14, 0.56, 0.18, TILES.VENT);
  m.pipePath(
    [[0.31, 0.18, -0.32], [0.38, 0.18, -0.32], [0.38, 0.82, -0.32], [0.16, 0.87, -0.14]],
    0.038, 8, TILES.PIPE, TILES.FRAME,
  );
  return m;
}

/** Jaw/roller crusher: solid-walled top hopper, twin toothed horizontal rollers, spoked flywheel. */
export function buildCrusher(): MeshBuilder {
  const m = createBuilder();
  m.cage(-0.47, 0.02, -0.47, 0.47, 0.96, 0.47, 0.07, TILES.FRAME);

  // Base frame & discharge bin mouth
  m.box(0, 0.08, 0, 0.82, 0.10, 0.82, TILES.DARK);
  m.frustum(0, 0.13, 0.04, 0.32, 0.30, 0.24, 0.22, 0.24, TILES.CASING, TILES.DARK);
  m.box(0, 0.24, 0.335, 0.36, 0.18, 0.07, TILES.HAZARD);

  // Cheek housing & counter-rotating toothed horizontal rollers anchored into both cheeks
  m.box(-0.30, 0.52, 0, 0.08, 0.34, 0.56, TILES.CASING);
  m.box(0.30, 0.52, 0, 0.08, 0.34, 0.56, TILES.CASING);
  m.cylinder(0, 0.55, -0.13, 0.11, 0.11, 0.56, 12, TILES.DRUM, TILES.DARK, 'x');
  m.cylinder(0, 0.55, 0.13, 0.11, 0.11, 0.56, 12, TILES.DRUM, TILES.DARK, 'x');

  // Thick solid-walled hollow flared feed hopper (zero paper-thin z-fighting)
  m.hollowFrustum(0, 0.69, 0, 0.28, 0.26, 0.43, 0.43, 0.26, 0.045, TILES.CASING, TILES.DARK, TILES.FRAME);

  // Spoked flywheel (-X) & cooled drive motor (+X) with non-overlapping radial spokes
  m.hollowRing(-0.40, 0.52, 0, 0.20, 0.14, 0.07, 14, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'x');
  m.cylinder(-0.37, 0.52, 0, 0.06, 0.06, 0.13, 10, TILES.FRAME, TILES.ACCENT, 'x');
  m.box(-0.40, 0.52, 0, 0.044, 0.29, 0.045, TILES.FRAME);
  m.box(-0.40, 0.52, -0.105, 0.036, 0.045, 0.095, TILES.FRAME);
  m.box(-0.40, 0.52, 0.105, 0.036, 0.045, 0.095, TILES.FRAME);

  m.cylinder(0.38, 0.50, -0.06, 0.13, 0.13, 0.16, 12, TILES.VENT, TILES.CASING, 'x');
  m.box(0, 0.43, 0.38, 0.26, 0.15, 0.06, { all: TILES.FRAME, front: TILES.DISPLAY });
  return m;
}

/** Heavy hammer-mill pulverizer with hydraulic actuators & grounded conical cyclone dust separator. */
export function buildEnhancedCrusher(): MeshBuilder {
  const m = createBuilder();
  m.cage(-0.48, 0.02, -0.48, 0.48, 0.98, 0.48, 0.085, TILES.FRAME, TILES.HAZARD);
  m.box(0, 0.085, 0, 0.78, 0.11, 0.78, TILES.DARK);

  // Central shrouded hammer drum & front reinforced jaws
  m.cylinder(-0.12, 0.52, 0, 0.25, 0.25, 0.48, 12, TILES.DRUM, TILES.CASING, 'z');
  m.frustum(-0.12, 0.71, 0, 0.25, 0.25, 0.33, 0.33, 0.22, TILES.CASING, TILES.DARK);
  for (const hx of [-0.34, 0.10]) {
    m.cylinder(hx, 0.78, 0.18, 0.052, 0.052, 0.26, 8, TILES.PIPE, TILES.ACCENT, 'y');
  }

  // Grounded cylindrical dust bin plinth + cyclone cone + support bracket + overhead duct
  m.cylinder(0.30, 0.14, -0.10, 0.15, 0.15, 0.16, 12, TILES.DARK, TILES.FRAME, 'y');
  m.cylinder(0.30, 0.37, -0.10, 0.045, 0.14, 0.30, 12, TILES.CASING, TILES.DARK, 'y');
  m.cylinder(0.30, 0.63, -0.10, 0.14, 0.14, 0.22, 12, TILES.PANEL, TILES.FRAME, 'y');
  m.strut([0.08, 0.58, -0.10], [0.22, 0.58, -0.10], 0.075, 0.075, TILES.FRAME);
  m.pipePath(
    [[-0.08, 0.74, -0.10], [0.30, 0.82, -0.10], [0.30, 0.73, -0.10]],
    0.05, 8, TILES.PIPE, TILES.FRAME,
  );

  // Dual side flywheels (-X) pinned to axles + front torque monitor
  m.cylinder(-0.37, 0.48, -0.14, 0.04, 0.04, 0.12, 8, TILES.FRAME, TILES.DARK, 'x');
  m.cylinder(-0.37, 0.48, 0.16, 0.04, 0.04, 0.12, 8, TILES.FRAME, TILES.DARK, 'x');
  m.hollowRing(-0.41, 0.48, -0.14, 0.135, 0.075, 0.06, 12, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'x');
  m.hollowRing(-0.41, 0.48, 0.16, 0.135, 0.075, 0.06, 12, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'x');
  m.box(-0.10, 0.24, 0.35, 0.34, 0.18, 0.10, { all: TILES.CASING, front: TILES.DISPLAY });
  return m;
}

/** Salvage deconstruction bay: open portal gantry, strut-linked cutter claws & slotted anvil. */
export function buildDisassembler(): MeshBuilder {
  const m = createBuilder();
  m.box(0, 0.05, 0, 0.88, 0.08, 0.88, TILES.FRAME);
  m.frustum(0, 0.09, 0, 0.28, 0.28, 0.38, 0.38, 0.20, TILES.CASING, TILES.DARK);
  m.box(0, 0.31, 0, 0.82, 0.06, 0.82, { all: TILES.DARK, top: TILES.HAZARD });
  m.box(0, 0.38, 0, 0.28, 0.10, 0.28, TILES.CASING);

  // Arch portal uprights & overhead beam
  m.box(-0.39, 0.61, 0, 0.12, 0.56, 0.22, TILES.FRAME);
  m.box(0.39, 0.61, 0, 0.12, 0.56, 0.22, TILES.FRAME);
  m.box(0, 0.90, 0, 0.92, 0.12, 0.28, { all: TILES.FRAME, front: TILES.DISPLAY, top: TILES.HAZARD });

  // Overhead downward plasma cutter + glowing emitter tip
  m.cylinder(0, 0.78, 0, 0.08, 0.12, 0.14, 10, TILES.CASING, TILES.DARK, 'y');
  m.cylinder(0, 0.66, 0, 0.025, 0.06, 0.10, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');

  // Strut-connected inward cutter arms from portal columns to spinning circular blades
  for (const sx of [-1, 1]) {
    const pMount: Vec3 = [sx * 0.34, 0.72, 0.08];
    const pElbow: Vec3 = [sx * 0.24, 0.57, 0.13];
    const pTip: Vec3 = [sx * 0.14, 0.45, 0.05];
    m.cylinder(pMount[0], pMount[1], pMount[2], 0.045, 0.045, 0.08, 8, TILES.ACCENT, TILES.DARK, 'x');
    m.strut(pMount, pElbow, 0.06, 0.06, TILES.PIPE);
    m.cylinder(pElbow[0], pElbow[1], pElbow[2], 0.04, 0.04, 0.08, 8, TILES.FRAME, TILES.DARK, 'z');
    m.strut(pElbow, pTip, 0.045, 0.045, TILES.ACCENT);
    m.cylinder(pTip[0], pTip[1], pTip[2], 0.055, 0.055, 0.022, 10, TILES.HAZARD, TILES.DARK, 'z');
  }

  // Rear capacitor pack anchored solidly to anvil deck
  m.box(0, 0.51, -0.34, 0.46, 0.34, 0.14, TILES.VENT);
  return m;
}

/** Analytical lab bench: specimen chamber visible inside clear bell dome, vial cores & CRT. */
export function buildAnalyzer(): MeshBuilder {
  const m = createBuilder();
  m.cage(-0.46, 0.02, -0.46, 0.46, 0.94, 0.46, 0.06, TILES.FRAME);
  m.box(0, 0.145, 0, 0.79, 0.23, 0.79, { all: TILES.CASING, front: TILES.VENT });

  // Grounded front spectrometer CRT cradle (+Z)
  m.box(0, 0.29, 0.28, 0.58, 0.08, 0.20, TILES.DARK);
  m.box(0, 0.37, 0.30, 0.62, 0.16, 0.20, { all: TILES.FRAME, front: TILES.DISPLAY, top: TILES.DARK }, { rx: -0.42 });

  // Specimen stage + glowing crystal specimen inside translucent GLASS bell dome
  m.cylinder(-0.10, 0.30, 0.02, 0.18, 0.18, 0.08, 12, TILES.DARK, TILES.ACCENT, 'y');
  m.cylinder(-0.10, 0.47, 0.02, 0.055, 0.012, 0.08, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.cylinder(-0.10, 0.39, 0.02, 0.012, 0.055, 0.08, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.hollowRing(-0.10, 0.45, 0.02, 0.165, 0.145, 0.22, 12, TILES.GLASS, TILES.GLASS, TILES.FRAME, 'y');

  // Overhead rotating optical turret & lens head meeting dome collar cleanly
  m.cylinder(-0.10, 0.70, 0.02, 0.15, 0.10, 0.10, 10, TILES.CASING, TILES.FRAME, 'y');
  m.cylinder(-0.10, 0.60, 0.02, 0.04, 0.02, 0.11, 8, TILES.ACCENT, TILES.DISPLAY, 'y');

  // 3 rear reagent canisters: glowing inner reagent cores inside clear GLASS sleeves, clamped at top & base
  m.box(-0.06, 0.28, -0.28, 0.56, 0.06, 0.14, TILES.DARK);
  m.box(-0.06, 0.69, -0.28, 0.56, 0.05, 0.12, TILES.FRAME);
  for (let i = 0; i < 3; i++) {
    const cx = -0.26 + i * 0.20;
    m.cylinder(cx, 0.48, -0.28, 0.030, 0.030, 0.33, 12, TILES.DISPLAY, TILES.ACCENT, 'y');
    m.cylinder(cx, 0.48, -0.28, 0.060, 0.060, 0.36, 12, TILES.GLASS, TILES.ACCENT, 'y');
  }

  m.box(0.28, 0.54, -0.02, 0.18, 0.48, 0.38, { all: TILES.CASING, front: TILES.DISPLAY });
  m.pipePath(
    [[-0.10, 0.75, 0.02], [-0.10, 0.86, 0.02], [0.24, 0.86, -0.02], [0.24, 0.74, -0.02]],
    0.03, 8, TILES.PIPE, TILES.FRAME,
  );
  return m;
}

/** O2 scrubber: twin vertical high-pressure tanks, closed turbine fan shroud & see-through fluid gauge. */
export function buildOxygenGenerator(): MeshBuilder {
  const m = createBuilder();
  m.cage(-0.47, 0.02, -0.47, 0.47, 0.96, 0.47, 0.065, TILES.FRAME);
  m.box(0, 0.08, 0, 0.80, 0.10, 0.80, TILES.DARK);

  // Twin vertical pressurized O2 tanks (-Z) with tall overhead crossover stubs (no tight elbows)
  for (const tx of [-0.24, 0.24]) {
    m.cylinder(tx, 0.44, -0.20, 0.17, 0.17, 0.62, 12, TILES.DRUM, TILES.ACCENT, 'y');
    m.cylinder(tx, 0.79, -0.20, 0.17, 0.09, 0.08, 12, TILES.ACCENT, TILES.FRAME, 'y');
  }
  m.pipePath(
    [[-0.24, 0.82, -0.20], [-0.24, 0.94, -0.20], [0.24, 0.94, -0.20], [0.24, 0.82, -0.20]],
    0.032, 8, TILES.PIPE, TILES.FRAME,
  );
  // Valve stem & shutoff handwheel anchored cleanly onto top of blower housing
  m.cylinder(0, 0.83, 0.08, 0.02, 0.02, 0.11, 8, TILES.PIPE, TILES.FRAME, 'y');
  m.hollowRing(0, 0.90, 0.08, 0.075, 0.048, 0.03, 10, TILES.HAZARD, TILES.HAZARD, TILES.ACCENT, 'y');

  // Front circular blower shroud (+Z) backed solidly by dark ventilated core & 6 blades clear inside
  m.box(0, 0.46, 0.08, 0.68, 0.64, 0.18, { all: TILES.CASING, back: TILES.VENT });
  m.cylinder(0, 0.48, 0.19, 0.25, 0.25, 0.06, 14, TILES.DARK, TILES.DARK, 'z');
  m.hollowRing(0, 0.48, 0.29, 0.30, 0.23, 0.18, 14, TILES.FRAME, TILES.DARK, TILES.ACCENT, 'z');
  m.cylinder(0, 0.48, 0.27, 0.075, 0.075, 0.12, 10, TILES.DISPLAY, TILES.DISPLAY, 'z');
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    m.box(Math.cos(a) * 0.145, 0.48 + Math.sin(a) * 0.145, 0.27, 0.12, 0.042, 0.02, TILES.ACCENT, {
      rx: 0.45,
      rz: a,
    });
  }

  // Bracketed glowing hydrolysis sight-tube on +X side
  m.box(0.32, 0.24, 0.08, 0.14, 0.05, 0.09, TILES.FRAME);
  m.box(0.32, 0.72, 0.08, 0.14, 0.05, 0.09, TILES.FRAME);
  m.cylinder(0.35, 0.48, 0.08, 0.024, 0.024, 0.44, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.cylinder(0.35, 0.48, 0.08, 0.05, 0.05, 0.46, 8, TILES.GLASS, TILES.FRAME, 'y');
  return m;
}

/** Gravimetric core: 4 strut buttresses cradling suspended gimbal rings & hovering emitter orb. */
export function buildGravityGenerator(): MeshBuilder {
  const m = createBuilder();
  m.frustum(0, 0.0, 0, 0.44, 0.44, 0.34, 0.34, 0.14, TILES.CASING, TILES.DARK, TILES.FRAME);
  m.cylinder(0, 0.20, 0, 0.26, 0.22, 0.12, 12, TILES.DRUM, TILES.DISPLAY, 'y');

  // 4 exact corner struts linking octagon plinth solidly into overhead crown ring
  m.hollowRing(0, 0.92, 0, 0.29, 0.18, 0.075, 12, TILES.CASING, TILES.DARK, TILES.HAZARD, 'y');
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    m.strut([ca * 0.36, 0.10, sa * 0.36], [ca * 0.24, 0.92, sa * 0.24], 0.075, 0.075, TILES.FRAME);
    m.box(ca * 0.24, 0.92, sa * 0.24, 0.10, 0.095, 0.10, TILES.ACCENT, { ry: -a });
    // Horizontal trunnion pins strictly thinner (0.036) than outer gimbal ring (0.05)
    m.strut([ca * 0.30, 0.56, sa * 0.30], [ca * 0.27, 0.56, sa * 0.27], 0.036, 0.036, TILES.PIPE);
  }

  // Three concentric tilted hollow gimbal rings + inner trunnion axles
  m.hollowRing(0, 0.56, 0, 0.32, 0.27, 0.05, 16, TILES.FRAME, TILES.ACCENT, TILES.CASING, 'y');
  m.hollowRing(0, 0.56, 0, 0.26, 0.21, 0.045, 16, TILES.ACCENT, TILES.FRAME, TILES.DISPLAY, 'x', { rz: 0.45 });
  m.hollowRing(0, 0.56, 0, 0.20, 0.16, 0.04, 14, TILES.PIPE, TILES.DISPLAY, TILES.ACCENT, 'z', { rx: 0.55, ry: 0.3 });

  // Faceted glowing graviton core octahedron
  m.cylinder(0, 0.62, 0, 0.115, 0.01, 0.11, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.cylinder(0, 0.51, 0, 0.01, 0.115, 0.11, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  return m;
}

/** Bioregeneration chamber: clear stasis cylinder showing glowing helical DNA core, halo & med console. */
export function buildDnaReconstructor(): MeshBuilder {
  const m = createBuilder();
  m.frustum(0, 0, 0, 0.45, 0.45, 0.38, 0.38, 0.18, TILES.CASING, TILES.ACCENT, TILES.DARK);

  // 4 outer frame struts connecting plinth cleanly into overhead circular scanner halo
  m.hollowRing(0, 0.89, 0, 0.36, 0.15, 0.11, 14, TILES.CASING, TILES.DISPLAY, TILES.FRAME, 'y');
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    m.strut([ca * 0.38, 0.14, sa * 0.38], [ca * 0.31, 0.89, sa * 0.31], 0.075, 0.075, TILES.FRAME);
  }

  // Grounded med bio-monitor console front (+Z)
  m.box(0, 0.19, 0.35, 0.24, 0.14, 0.12, TILES.DARK);
  m.box(0, 0.29, 0.37, 0.30, 0.18, 0.12, { all: TILES.CASING, front: TILES.DISPLAY }, { rx: -0.28 });

  // Bright helical DNA double-strand inside translucent outer stasis cryo-cylinder (glass emits last!)
  m.cylinder(0, 0.52, 0, 0.045, 0.045, 0.56, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  for (let k = 0; k < 6; k++) {
    const y = 0.27 + k * 0.095;
    const a = k * 0.65;
    const dx = Math.cos(a) * 0.105, dz = Math.sin(a) * 0.105;
    m.strut([dx, y, dz], [-dx, y, -dz], 0.025, 0.025, TILES.PIPE);
    m.cylinder(dx, y, dz, 0.036, 0.036, 0.045, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
    m.cylinder(-dx, y, -dz, 0.036, 0.036, 0.045, 8, TILES.ACCENT, TILES.ACCENT, 'y');
  }
  m.hollowRing(0, 0.52, 0, 0.245, 0.215, 0.58, 14, TILES.GLASS, TILES.GLASS, TILES.ACCENT, 'y');

  // Dual rear coolant manifolds routed between corner pillars (-Z) with orthogonal Z stubs
  m.pipePath(
    [[-0.16, 0.18, -0.26], [-0.16, 0.18, -0.39], [-0.16, 0.89, -0.39], [-0.16, 0.89, -0.26]],
    0.028, 8, TILES.PIPE, TILES.FRAME,
  );
  m.pipePath(
    [[0.16, 0.18, -0.26], [0.16, 0.18, -0.39], [0.16, 0.89, -0.39], [0.16, 0.89, -0.26]],
    0.028, 8, TILES.PIPE, TILES.FRAME,
  );
  return m;
}

/** Phased-array sensor turret: plinth, rear elevation gantry, forward parabolic dish & tripod horn. */
export function buildRadar(): MeshBuilder {
  const m = createBuilder();
  m.box(0, 0.12, 0, 0.80, 0.22, 0.76, { all: TILES.CASING, top: TILES.FRAME, back: TILES.VENT });
  m.box(0, 0.15, 0.36, 0.40, 0.18, 0.07, { all: TILES.FRAME, front: TILES.DISPLAY }, { rx: -0.25 });

  // Turntable & twin rear elevation towers positioned strictly behind the forward parabolic dish
  m.cylinder(0, 0.29, -0.14, 0.22, 0.19, 0.12, 12, TILES.ACCENT, TILES.DARK, 'y');
  m.box(0, 0.38, -0.18, 0.38, 0.07, 0.15, TILES.FRAME);
  m.box(-0.14, 0.525, -0.18, 0.072, 0.22, 0.13, TILES.FRAME);
  m.box(0.14, 0.525, -0.18, 0.072, 0.22, 0.13, TILES.FRAME);
  m.cylinder(0, 0.63, -0.18, 0.05, 0.05, 0.40, 10, TILES.ACCENT, TILES.DARK, 'x');

  // Parabolic reflector dish mounted forward (cz=+0.07) via rear boom & back hub collar (nothing pierces dish!)
  const dishRot: Rot3 = { rx: -0.38, ry: 0.10, ox: 0, oy: 0.64, oz: 0.07 };
  const backHub = rotPoint3([0, 0.64, 0.02], dishRot);
  m.strut([0, 0.63, -0.18], backHub, 0.10, 0.08, TILES.FRAME);
  m.cylinder(0, 0.64, 0.015, 0.11, 0.14, 0.04, 10, TILES.CASING, TILES.DARK, 'z', 0, dishRot);
  m.parabolicDish(0, 0.64, 0.07, 0.32, 0.11, 14, TILES.PANEL, TILES.CASING, dishRot);
  const hornApex = rotPoint3([0, 0.64, 0.28], dishRot);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI * 0.5 + (i * Math.PI * 2) / 3;
    const rimPt = rotPoint3([Math.cos(a) * 0.26, 0.64 + Math.sin(a) * 0.26, 0.145], dishRot);
    m.strut(rimPt, hornApex, 0.022, 0.022, TILES.PIPE);
  }
  m.cylinder(0, 0.64, 0.28, 0.046, 0.030, 0.07, 8, TILES.DISPLAY, TILES.FRAME, 'z', 0, dishRot);

  // Rear IFF whip mast with clean support collar
  m.cylinder(0.30, 0.55, -0.28, 0.025, 0.015, 0.66, 8, TILES.PIPE, TILES.DISPLAY, 'y');
  m.box(0.30, 0.85, -0.28, 0.22, 0.03, 0.04, TILES.HAZARD);
  return m;
}

/** Sector claim spire: strut-anchored tripod plinth, mast, 3 transponder rings & beacon lantern. */
export function buildClaimBeacon(): MeshBuilder {
  const m = createBuilder();
  m.cylinder(0, 0.08, 0, 0.38, 0.28, 0.14, 8, TILES.CASING, TILES.DARK, 'y', Math.PI / 8);

  // Tapered central spire mast (top 0.775 clear below glass cage) + 3 tiered transponder rings
  m.frustum(0, 0.14, 0, 0.14, 0.14, 0.072, 0.072, 0.635, TILES.DRUM, TILES.FRAME);
  m.hollowRing(0, 0.38, 0, 0.28, 0.16, 0.06, 12, TILES.ACCENT, TILES.DARK, TILES.FRAME, 'y');
  m.hollowRing(0, 0.56, 0, 0.23, 0.13, 0.055, 12, TILES.CASING, TILES.DARK, TILES.ACCENT, 'y');
  m.hollowRing(0, 0.72, 0, 0.18, 0.095, 0.05, 12, TILES.HAZARD, TILES.DARK, TILES.FRAME, 'y');

  // 4 exact struts bracing base octagon firmly into lower transponder collar
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    m.strut(
      [Math.cos(a) * 0.34, 0.10, Math.sin(a) * 0.34],
      [Math.cos(a) * 0.20, 0.38, Math.sin(a) * 0.20],
      0.06, 0.06, TILES.FRAME,
    );
  }

  // Beacon lantern glowing crystal surrounded by translucent glass cage + 4 anchored vertical rods
  m.cylinder(0, 0.84, 0, 0.065, 0.065, 0.14, 8, TILES.DISPLAY, TILES.DISPLAY, 'y');
  m.hollowRing(0, 0.84, 0, 0.10, 0.08, 0.12, 10, TILES.GLASS, TILES.GLASS, TILES.ACCENT, 'y');
  m.hollowRing(0, 0.94, 0, 0.165, 0.04, 0.05, 10, TILES.FRAME, TILES.DISPLAY, TILES.ACCENT, 'y');
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    m.cylinder(Math.cos(a) * 0.13, 0.85, Math.sin(a) * 0.13, 0.016, 0.009, 0.28, 6, TILES.PIPE, TILES.ACCENT, 'y');
  }
  return m;
}
