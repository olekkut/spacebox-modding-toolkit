// 5 editable 3D Industrial starter presets for the Model & Texture Studio.
// Zero DOM / Three.js imports.
import { createBoxElement, createCylinderElement, type RGBA, type StudioBox, type StudioCylinder, type StudioElement, type StudioProject, type StudioTexture, type UVRectPx } from "./types";
import { createStudioTexture, dimGlowColor, paintPixel, stampBevel, stampHazardStripes, stampRivets } from "./texture-io";
import { autoUnwrapProject } from "./uv-packing";

export type StudioPresetKey =
  | 'furnace_core'
  | 'cockpit_console'
  | 'bell_thruster'
  | 'hazard_drum'
  | 'hull_wedge';

export interface StudioPresetInfo {
  key: StudioPresetKey;
  label: string;
  summary: string;
}

export const STUDIO_PRESETS: readonly StudioPresetInfo[] = [
  { key: 'furnace_core', label: 'Caged Furnace Core', summary: 'Industrial reactor cage with glowing core' },
  { key: 'cockpit_console', label: 'Cockpit Pilot Console', summary: 'Pilot desk with CRT screen & thruster sticks' },
  { key: 'bell_thruster', label: 'Bell Rocket Thruster', summary: 'Mounting collar with flared exhaust bell' },
  { key: 'hazard_drum', label: 'Radioactive Hazard Drum', summary: 'Striped storage barrel with top valve' },
  { key: 'hull_wedge', label: 'Hull Slope Wedge', summary: 'Armored diagonal armor hull wedge' },
];

const clamp = (n: number, lo: number, hi: number) => (n < lo ? lo : n > hi ? hi : Math.round(n));
const hash = (x: number, y: number, s: number) => {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function paintMetalRect(tex: StudioTexture, rect: UVRectPx, base: RGBA, seed: number, withRivets = true): void {
  const [x0, y0, x1, y1] = rect;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const n = Math.round((hash(x, y, seed) - 0.5) * 14);
      const col: RGBA = [clamp(base[0] + n, 0, 255), clamp(base[1] + n, 0, 255), clamp(base[2] + n, 0, 255), 255];
      paintPixel(tex, x, y, col, 'on');
      paintPixel(tex, x, y, [clamp(col[0] * 0.85, 0, 255), clamp(col[1] * 0.85, 0, 255), clamp(col[2] * 0.85, 0, 255), 255], 'off');
    }
  }
  stampBevel(tex, rect, 'on', 28);
  stampBevel(tex, rect, 'off', 22);
  if (withRivets) {
    stampRivets(tex, rect, [190, 200, 212, 255], 'on');
    stampRivets(tex, rect, [145, 152, 162, 255], 'off');
  }
}

function paintGlowRect(tex: StudioTexture, rect: UVRectPx, col: RGBA, pattern: 'solid' | 'ember' | 'crt' = 'solid'): void {
  const [x0, y0, x1, y1] = rect;
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const border = x === x0 || y === y0 || x === x1 - 1 || y === y1 - 1;
      if (border && w >= 5 && h >= 5) {
        const frame: RGBA = [44, 48, 56, 255];
        paintPixel(tex, x, y, frame, 'on');
        paintPixel(tex, x, y, frame, 'off');
        continue;
      }
      let pxCol = col;
      if (pattern === 'ember') {
        const hot = hash(x, y, 71) > 0.35 ? 1 : 0.7;
        pxCol = [clamp(col[0] * hot, 0, 255), clamp(col[1] * (hot * 0.85), 0, 255), clamp(col[2] * 0.6, 0, 255), 255];
      } else if (pattern === 'crt') {
        const scan = (y - y0) % 2 === 0 ? 1 : 0.72;
        pxCol = [clamp(col[0] * scan, 0, 255), clamp(col[1] * scan, 0, 255), clamp(col[2] * scan, 0, 255), 255];
      }
      paintPixel(tex, x, y, pxCol, 'glow');
    }
  }
}

function paintHazardPair(tex: StudioTexture, rect: UVRectPx, a: RGBA, b: RGBA): void {
  stampHazardStripes(tex, rect, a, b, 'on', 2);
  stampHazardStripes(tex, rect, dimGlowColor(a), b, 'off', 2);
}

function box(name: string, from: [number, number, number], to: [number, number, number], rot: [number, number, number] = [0, 0, 0]): StudioBox {
  return createBoxElement({ name, from, to, rotation: rot });
}

function cyl(
  name: string,
  center: [number, number, number],
  rTop: number,
  rBot: number,
  height: number,
  axis: 'x' | 'y' | 'z' = 'y',
  segments = 12,
  rot: [number, number, number] = [0, 0, 0],
): StudioCylinder {
  return createCylinderElement({ name, center, radiusTop: rTop, radiusBottom: rBot, height, axis, segments, rotation: rot });
}

function paintAllBoxFaces(tex: StudioTexture, b: StudioBox, col: RGBA, seed: number, rivets = true): void {
  for (const face of ['north', 'south', 'east', 'west', 'up', 'down'] as const) {
    paintMetalRect(tex, b.faces[face].uv, col, seed + face.length * 7, rivets);
  }
}

export function createPresetProject(key: StudioPresetKey = 'furnace_core'): StudioProject {
  const texture = createStudioTexture(64);
  const baseMeta = {
    modId: 'studio_pack',
    modName: 'Spacebox Studio Pack',
    author: 'Spacebox Studio',
    version: '0.1.0',
    category: 'building',
    powerToDrill: 2,
    isTransparent: true,
    frontDirection: { x: 0, y: 0, z: 1 },
    sound: 'placeMetal',
    makes: 1,
    ingredients: [{ item: 'iron_panels', qty: 4 }, { item: 'electronic_circuit', qty: 1 }],
  };

  if (key === 'furnace_core') {
    const basePlate = box('Base Hearth', [-0.46, -0.5, -0.46], [0.46, -0.34, 0.46]);
    const topCap = box('Top Hood', [-0.42, 0.24, -0.42], [0.42, 0.38, 0.42]);
    const chimney = cyl('Exhaust Flue', [0, 0.44, -0.14], 0.14, 0.17, 0.12, 'y', 12);
    const core = box('Ember Core', [-0.26, -0.34, -0.26], [0.26, 0.24, 0.26]);
    const postFL = box('Strut FL', [-0.44, -0.34, 0.34], [-0.34, 0.24, 0.44]);
    const postFR = box('Strut FR', [0.34, -0.34, 0.34], [0.44, 0.24, 0.44]);
    const postBL = box('Strut BL', [-0.44, -0.34, -0.44], [-0.34, 0.24, -0.34]);
    const postBR = box('Strut BR', [0.34, -0.34, -0.44], [0.44, 0.24, -0.34]);
    const grateMid = box('Front Grate', [-0.34, -0.08, 0.36], [0.34, 0.0, 0.42]);
    const pipeR = cyl('Fuel Feed', [0.36, -0.05, 0], 0.06, 0.06, 0.56, 'y', 8);

    const elements: StudioElement[] = [basePlate, topCap, chimney, core, postFL, postFR, postBL, postBR, grateMid, pipeR];
    const project: StudioProject = {
      meta: {
        ...baseMeta,
        blockId: 'caged_furnace',
        name: 'Caged Furnace Core',
        description: 'Industrial furnace with glowing ember chamber.',
        category: 'machines',
        type: 'furnace',
        mass: 8,
        durability: 75,
      },
      elements,
      texture,
    };
    autoUnwrapProject(project);
    [basePlate, topCap, postFL, postFR, postBL, postBR, grateMid].forEach((b, i) => paintAllBoxFaces(texture, b, [78, 84, 94, 255], i * 17));
    paintMetalRect(texture, chimney.uv.side, [62, 66, 74, 255], 31, false);
    paintMetalRect(texture, chimney.uv.top, [32, 34, 38, 255], 32, false);
    paintMetalRect(texture, chimney.uv.bottom, [42, 44, 48, 255], 33, false);
    paintMetalRect(texture, pipeR.uv.side, [175, 108, 42, 255], 41, false);
    paintMetalRect(texture, pipeR.uv.top, [128, 76, 30, 255], 42, false);
    paintMetalRect(texture, pipeR.uv.bottom, [128, 76, 30, 255], 43, false);
    for (const f of ['north', 'south', 'east', 'west', 'up', 'down'] as const) {
      paintGlowRect(texture, core.faces[f].uv, [255, 138, 32, 255], 'ember');
    }
    return project;
  }

  if (key === 'cockpit_console') {
    const deck = box('Deck Plate', [-0.48, -0.5, -0.48], [0.48, -0.38, 0.48]);
    const seatBase = box('Seat Pedestal', [-0.18, -0.38, -0.34], [0.18, -0.22, -0.02]);
    const seatBack = box('Seat Back', [-0.18, -0.22, -0.42], [0.18, 0.24, -0.3], [-10, 0, 0]);
    const desk = box('Control Desk', [-0.42, -0.38, 0.08], [0.42, 0.04, 0.36]);
    const monitorL = box('Left CRT', [-0.36, 0.04, 0.16], [-0.04, 0.34, 0.28], [14, -18, 0]);
    const monitorR = box('Right CRT', [0.04, 0.04, 0.16], [0.36, 0.34, 0.28], [14, 18, 0]);
    const stick = cyl('Throttle', [0.0, 0.08, 0.04], 0.035, 0.045, 0.16, 'y', 8, [-15, 0, 0]);

    const project: StudioProject = {
      meta: {
        ...baseMeta,
        blockId: 'cockpit_console',
        name: 'Cockpit Console',
        description: 'Armored flight deck with angled twin screens.',
        category: 'ships',
        type: 'shipconsole',
        mass: 5,
        durability: 60,
      },
      elements: [deck, seatBase, seatBack, desk, monitorL, monitorR, stick],
      texture,
    };
    autoUnwrapProject(project);
    paintAllBoxFaces(texture, deck, [74, 82, 96, 255], 5);
    paintAllBoxFaces(texture, seatBase, [56, 62, 74, 255], 11);
    paintAllBoxFaces(texture, seatBack, [46, 52, 62, 255], 15);
    paintAllBoxFaces(texture, desk, [82, 92, 108, 255], 21);
    paintAllBoxFaces(texture, monitorL, [64, 70, 82, 255], 31, false);
    paintAllBoxFaces(texture, monitorR, [64, 70, 82, 255], 35, false);
    paintGlowRect(texture, monitorL.faces.north.uv, [48, 224, 255, 255], 'crt');
    paintGlowRect(texture, monitorR.faces.north.uv, [68, 244, 160, 255], 'crt');
    paintGlowRect(texture, desk.faces.up.uv, [242, 164, 48, 255], 'solid');
    paintMetalRect(texture, stick.uv.side, [196, 72, 54, 255], 51, false);
    paintMetalRect(texture, stick.uv.top, [232, 180, 62, 255], 52, false);
    paintMetalRect(texture, stick.uv.bottom, [90, 96, 106, 255], 53, false);
    return project;
  }

  if (key === 'bell_thruster') {
    const mount = box('Bulkhead Flange', [-0.46, -0.46, -0.48], [0.46, 0.46, -0.28]);
    const chamber = cyl('Combustion Core', [0, 0, -0.14], 0.24, 0.28, 0.28, 'z', 14);
    const collar = cyl('Throttle Ring', [0, 0, 0.04], 0.16, 0.2, 0.1, 'z', 14);
    const bell = cyl('Exhaust Bell', [0, 0, 0.28], 0.36, 0.16, 0.38, 'z', 16);
    const braceTop = box('Strut Top', [-0.07, 0.2, -0.28], [0.07, 0.36, 0.12], [-18, 0, 0]);
    const braceBot = box('Strut Bottom', [-0.07, -0.36, -0.28], [0.07, -0.2, 0.12], [18, 0, 0]);

    const project: StudioProject = {
      meta: {
        ...baseMeta,
        blockId: 'bell_thruster',
        name: 'Bell Rocket Thruster',
        description: 'High-thrust propulsion nozzle with plasma core.',
        category: 'ships',
        type: 'thruster',
        mass: 7,
        durability: 70,
      },
      elements: [mount, chamber, collar, bell, braceTop, braceBot],
      texture,
    };
    autoUnwrapProject(project);
    paintAllBoxFaces(texture, mount, [86, 92, 104, 255], 9);
    paintAllBoxFaces(texture, braceTop, [198, 126, 46, 255], 19, false);
    paintAllBoxFaces(texture, braceBot, [198, 126, 46, 255], 23, false);
    paintMetalRect(texture, chamber.uv.side, [104, 112, 126, 255], 31, true);
    paintMetalRect(texture, chamber.uv.top, [68, 74, 84, 255], 32, false);
    paintMetalRect(texture, chamber.uv.bottom, [68, 74, 84, 255], 33, false);
    paintMetalRect(texture, collar.uv.side, [224, 144, 42, 255], 41, false);
    paintMetalRect(texture, collar.uv.top, [80, 86, 96, 255], 42, false);
    paintMetalRect(texture, collar.uv.bottom, [80, 86, 96, 255], 43, false);
    paintMetalRect(texture, bell.uv.side, [62, 68, 78, 255], 51, false);
    paintGlowRect(texture, bell.uv.top, [110, 222, 255, 255], 'crt');
    paintMetalRect(texture, bell.uv.bottom, [42, 46, 54, 255], 53, false);
    return project;
  }

  if (key === 'hazard_drum') {
    const plinth = box('Pallet Base', [-0.44, -0.5, -0.44], [0.44, -0.4, 0.44]);
    const shell = cyl('Containment Drum', [0, -0.02, 0], 0.34, 0.34, 0.72, 'y', 14);
    const rimBot = cyl('Lower Rib', [0, -0.26, 0], 0.37, 0.37, 0.08, 'y', 14);
    const rimTop = cyl('Upper Rib', [0, 0.24, 0], 0.37, 0.37, 0.08, 'y', 14);
    const cap = cyl('Vault Lid', [0, 0.4, 0], 0.22, 0.28, 0.14, 'y', 12);
    const gauge = box('Rad Meter', [-0.14, -0.1, 0.3], [0.14, 0.16, 0.38]);

    const project: StudioProject = {
      meta: {
        ...baseMeta,
        blockId: 'hazard_drum',
        name: 'Hazard Drum',
        description: 'Sealed radioactive isotope drum with gauge.',
        category: 'explosives',
        type: 'explosive',
        mass: 6,
        durability: 45,
      },
      elements: [plinth, shell, rimBot, rimTop, cap, gauge],
      texture,
    };
    autoUnwrapProject(project);
    paintAllBoxFaces(texture, plinth, [58, 62, 70, 255], 3);
    paintHazardPair(texture, shell.uv.side, [242, 188, 28, 255], [32, 34, 38, 255]);
    paintMetalRect(texture, shell.uv.top, [82, 88, 96, 255], 12, true);
    paintMetalRect(texture, shell.uv.bottom, [64, 68, 76, 255], 13, false);
    for (const r of [rimBot, rimTop, cap]) {
      paintMetalRect(texture, r.uv.side, [92, 98, 108, 255], 25, false);
      paintMetalRect(texture, r.uv.top, [74, 80, 90, 255], 26, false);
      paintMetalRect(texture, r.uv.bottom, [74, 80, 90, 255], 27, false);
    }
    paintAllBoxFaces(texture, gauge, [62, 68, 78, 255], 37, false);
    paintGlowRect(texture, gauge.faces.south.uv, [106, 248, 72, 255], 'solid');
    return project;
  }

  // hull_wedge
  const lowerStep = box('Lower Armor Step', [-0.5, -0.5, -0.5], [0.5, -0.16, 0.5]);
  const midStep = box('Mid Armor Step', [-0.48, -0.16, -0.5], [0.48, 0.16, 0.16]);
  const upperStep = box('Upper Bulkhead', [-0.46, 0.16, -0.5], [0.46, 0.5, -0.16]);
  const ribL = box('Side Rib L', [-0.48, -0.34, -0.36], [-0.36, 0.24, 0.36], [-45, 0, 0]);
  const ribR = box('Side Rib R', [0.36, -0.34, -0.36], [0.48, 0.24, 0.36], [-45, 0, 0]);
  const trim = box('Front Bumper', [-0.5, -0.46, 0.38], [0.5, -0.26, 0.5]);

  const project: StudioProject = {
    meta: {
      ...baseMeta,
      blockId: 'hull_wedge',
      name: 'Hull Slope Wedge',
      description: 'Ribbed armored hull step wedge.',
      category: 'building',
      type: 'cube',
      mass: 4,
      durability: 80,
    },
    elements: [lowerStep, midStep, upperStep, ribL, ribR, trim],
    texture,
  };
  autoUnwrapProject(project);
  paintAllBoxFaces(texture, lowerStep, [108, 118, 134, 255], 5);
  paintAllBoxFaces(texture, midStep, [118, 128, 144, 255], 11);
  paintAllBoxFaces(texture, upperStep, [128, 138, 154, 255], 17);
  paintAllBoxFaces(texture, ribL, [78, 86, 98, 255], 23, false);
  paintAllBoxFaces(texture, ribR, [78, 86, 98, 255], 29, false);
  paintHazardPair(texture, trim.faces.south.uv, [238, 184, 34, 255], [34, 36, 42, 255]);
  for (const f of ['north', 'east', 'west', 'up', 'down'] as const) {
    paintMetalRect(texture, trim.faces[f].uv, [72, 78, 88, 255], 39, false);
  }
  paintGlowRect(texture, upperStep.faces.south.uv, [242, 178, 52, 255], 'crt');
  return project;
}

