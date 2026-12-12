// Pure TypeScript procedural 128x128 RGBA8 UV-atlas generator for MechWorks 0.1.6 mobs.
// Produces a 4x4 grid of 16 high-detail 32x32 industrial & biomechanical material tiles
// with sub-panel seams, bevel highlights, drop shadows, rivets, louvers, and surface wear
// across the entire 28x28 interior, clamping a 2 px anti-bleed gutter around every tile.

import { encode } from 'fast-png';
import type { RGB } from './gameset';
import type { UVRect } from './mechworks-mesh';

export const MOB_TILES = {
  CHASSIS:     [0, 0, 32, 32] as UVRect,
  ARMOR:       [32, 0, 64, 32] as UVRect,
  TRIM:        [64, 0, 96, 32] as UVRect,
  DARK:        [96, 0, 128, 32] as UVRect,
  JOINT:       [0, 32, 32, 64] as UVRect,
  ACTUATOR:    [32, 32, 64, 64] as UVRect,
  HAZARD:      [64, 32, 96, 64] as UVRect,
  CARAPACE:    [96, 32, 128, 64] as UVRect,
  OPTIC:       [0, 64, 32, 96] as UVRect,
  THRUSTER:    [32, 64, 64, 96] as UVRect,
  ACCENT:      [64, 64, 96, 96] as UVRect,
  VENT:        [96, 64, 128, 96] as UVRect,
  RIVET_PLATE: [0, 96, 32, 128] as UVRect,
  CABLE_RIB:   [32, 96, 64, 128] as UVRect,
  BIO_VEIN:    [64, 96, 96, 128] as UVRect,
  CAUTION:     [96, 96, 128, 128] as UVRect,
} as const;

export type MobSurfaceStyle = 'mech' | 'hybrid' | 'organic';

export interface MobTexTheme {
  seed: number;
  style: MobSurfaceStyle;
  chassis: RGB;
  armor: RGB;
  trim: RGB;
  dark: RGB;
  joint: RGB;
  accent: RGB;
  hazard: readonly [RGB, RGB];
  optic: RGB;
  thruster: RGB;
}

const W = 128;
const clampByte = (n: number): number => (n < 0 ? 0 : n > 255 ? 255 : Math.round(n));
const mul = (c: RGB, f: number): RGB => [clampByte(c[0] * f), clampByte(c[1] * f), clampByte(c[2] * f)];
const add = (c: RGB, d: number): RGB => [clampByte(c[0] + d), clampByte(c[1] + d), clampByte(c[2] + d)];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  clampByte(a[0] + (b[0] - a[0]) * t),
  clampByte(a[1] + (b[1] - a[1]) * t),
  clampByte(a[2] + (b[2] - a[2]) * t),
];

function hash2d(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

class MobCanvas {
  readonly rgba = new Uint8Array(W * W * 4);

  constructor() {
    for (let i = 3; i < this.rgba.length; i += 4) this.rgba[i] = 255;
  }

  put(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= W || y >= W) return;
    const i = (y * W + x) * 4;
    this.rgba[i] = c[0];
    this.rgba[i + 1] = c[1];
    this.rgba[i + 2] = c[2];
    this.rgba[i + 3] = 255;
  }

  get(x: number, y: number): RGB {
    const i = (y * W + x) * 4;
    return [this.rgba[i]!, this.rgba[i + 1]!, this.rgba[i + 2]!];
  }

  fillTile(r: UVRect, fn: (lx: number, ly: number) => RGB): void {
    const [x0, y0, x1, y1] = r;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        this.put(x, y, fn(x - x0, y - y0));
      }
    }
  }

  rivet(x: number, y: number, base: RGB): void {
    this.put(x, y, add(base, 44));
    this.put(x + 1, y, mul(base, 0.88));
    this.put(x, y + 1, mul(base, 0.82));
    this.put(x + 1, y + 1, mul(base, 0.44));
  }

  clampTileGutters(r: UVRect, borderPx = 2): void {
    const [x0, y0, x1, y1] = r;
    for (let y = y0 + borderPx; y < y1 - borderPx; y++) {
      const cL = this.get(x0 + borderPx, y);
      const cR = this.get(x1 - 1 - borderPx, y);
      for (let b = 0; b < borderPx; b++) {
        this.put(x0 + b, y, cL);
        this.put(x1 - 1 - b, y, cR);
      }
    }
    for (let x = x0; x < x1; x++) {
      const cT = this.get(x, y0 + borderPx);
      const cB = this.get(x, y1 - 1 - borderPx);
      for (let b = 0; b < borderPx; b++) {
        this.put(x, y0 + b, cT);
        this.put(x, y1 - 1 - b, cB);
      }
    }
  }
}

export function buildMobTextureRgba(th: MobTexTheme): Uint8Array {
  const cv = new MobCanvas();
  const s = th.seed;

  // 1. CHASSIS: structural girder sub-frame with 7 px recessed channels, bevel lips, wear & dense rivets
  cv.fillTile(MOB_TILES.CHASSIS, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const streak = (hash2d(cx & ~1, cy, s + 1) - 0.5) * 11;
    const grain = (hash2d(cx, cy, s + 2) - 0.5) * 8;
    const wear = hash2d(cx >> 1, cy >> 1, s + 31) > 0.84 ? 16 : 0;
    const vSeam = (cx - 2) % 9;
    const hSeam = (cy - 2) % 7;
    if (vSeam === 0 || hSeam === 0) return add(mul(th.chassis, 0.56), grain);
    if (vSeam === 1 || hSeam === 1) return add(th.chassis, 26 + grain);
    if (vSeam === 8 || hSeam === 6) return add(mul(th.chassis, 0.76), grain);
    const diagBrace = ((cx + cy) % 7 === 0) ? 0.88 : 1.02;
    return add(mul(th.chassis, diagBrace), streak + grain + wear);
  });
  for (const bx of [4, 13, 22]) {
    for (const by of [4, 11, 18, 25]) {
      cv.rivet(MOB_TILES.CHASSIS[0] + bx, MOB_TILES.CHASSIS[1] + by, th.chassis);
    }
  }

  // 2. ARMOR: multi-cell bevelled armor plating (9x9 sub-panels with highlights, shadows, wear chips & corner bolts)
  cv.fillTile(MOB_TILES.ARMOR, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 3) - 0.5) * 10;
    const scuff = hash2d(cx, cy >> 1, s + 33) > 0.87 ? 20 : 0;

    // Outer bevel & internal 9 px sub-panel grid at 11 and 20
    const isSeamX = cx === 11 || cx === 20;
    const isSeamY = cy === 11 || cy === 20;
    if (isSeamX || isSeamY) return add(mul(th.armor, 0.55), g);

    const isHiX = cx === 2 || cx === 12 || cx === 21;
    const isHiY = cy === 2 || cy === 12 || cy === 21;
    const isLoX = cx === 10 || cx === 19 || cx === 29;
    const isLoY = cy === 10 || cy === 19 || cy === 29;
    if (isHiX || isHiY) return add(mix(th.armor, [245, 248, 252], 0.24), 18 + g);
    if (isLoX || isLoY) return add(mul(th.armor, 0.68), g);

    // Subtle inset panel stripe & gradient across each sub-plate
    const subY = (cy - 2) % 9;
    const stripe = subY === 4 || subY === 5;
    const grad = 1.06 - 0.12 * (subY / 8);
    const base = stripe ? mix(mul(th.armor, grad), th.accent, 0.28) : mul(th.armor, grad);
    return add(base, g + scuff);
  });
  for (const bx of [4, 8, 13, 17, 22, 26]) {
    for (const by of [4, 13, 22, 26]) {
      cv.rivet(MOB_TILES.ARMOR[0] + bx, MOB_TILES.ARMOR[1] + by, th.armor);
    }
  }

  // 3. TRIM: stepped lap-jointed cowling with 6 px horizontal ribs, vertical flutes & edge highlights
  cv.fillTile(MOB_TILES.TRIM, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 4) - 0.5) * 8;
    const lap = (cy - 2) % 7;
    const flute = (cx - 2) % 7;
    if (lap === 0) return add(mul(th.trim, 0.58), g);
    if (lap === 1) return add(th.trim, 28 + g);
    if (flute === 0) return add(mul(th.trim, 0.74), g);
    if (flute === 1) return add(th.trim, 16 + g);
    const sheen = 0.94 + 0.12 * Math.sin((cx / 14) * Math.PI * 2);
    return add(mul(th.trim, sheen), g);
  });
  for (const bx of [5, 19, 26]) {
    for (const by of [5, 12, 19, 26]) {
      cv.rivet(MOB_TILES.TRIM[0] + bx, MOB_TILES.TRIM[1] + by, th.trim);
    }
  }

  // 4. DARK: exposed under-armor mechanical bay (honeycomb perforation + conduit ribs + dark oil grime)
  cv.fillTile(MOB_TILES.DARK, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 5) - 0.5) * 7;
    if ((cy - 2) % 8 === 0) return add(th.dark, 22 + g);
    if ((cy - 2) % 8 === 1) return add(mul(th.dark, 0.52), g);
    const hexHole = (cx + (cy % 2) * 2) % 4 === 0 && cy % 2 === 0;
    const base = hexHole ? mul(th.dark, 0.58) : add(th.dark, 10);
    return add(base, g);
  });

  // 5. JOINT: repeating 2x2 rotary servo bearing caps & gear teeth so any sub-rect catches mechanical rings
  cv.fillTile(MOB_TILES.JOINT, (lx, ly) => {
    const cx = ((Math.max(2, Math.min(29, lx)) - 2) % 14) - 6.5;
    const cy = ((Math.max(2, Math.min(29, ly)) - 2) % 14) - 6.5;
    const r = Math.hypot(cx, cy);
    const g = (hash2d(lx, ly, s + 6) - 0.5) * 7;
    if (r < 1.8) return add(mul(th.dark, 0.7), g);
    if (r < 3.2) return add(th.accent, 14 + g);
    if (r < 4.8) return add(th.joint, 24 + g);
    if (r < 6.4) {
      const ang = ((Math.atan2(cy, cx) + Math.PI) / (Math.PI * 2)) * 8;
      const tooth = Math.floor(ang * 2) % 2 === 0;
      return add(mul(th.joint, tooth ? 1.08 : 0.68), g);
    }
    return add(mul(th.chassis, 0.78), g);
  });

  // 6. ACTUATOR: chrome-and-steel hydraulic piston barrels with 6 px seal collars & specular highlight bar
  cv.fillTile(MOB_TILES.ACTUATOR, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 7) - 0.5) * 6;
    const ring = (cy - 2) % 7;
    const cyl = 0.78 + 0.34 * Math.pow(Math.max(0, Math.sin(((cx % 14) / 14) * Math.PI)), 1.4);
    if (ring === 0) return add(mul(th.dark, 0.65), g);
    if (ring === 1) return add(th.accent, 12 + g);
    const chrome = mix(th.joint, [224, 232, 242], 0.46);
    return add(mul(chrome, cyl), g);
  });

  // 7. HAZARD: scuffed 3 px diagonal hazard stripes framed by 14 px riveted steel borders
  cv.fillTile(MOB_TILES.HAZARD, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 8) - 0.5) * 8;
    if (cy === 2 || cy === 15 || cy === 29) return add(mul(th.chassis, 0.65), g);
    if (cy === 3 || cy === 16) return add(th.chassis, 24 + g);
    const chip = hash2d(cx, cy, s + 81) > 0.89;
    if (chip) return add(th.chassis, 14 + g);
    const stripe = Math.floor((cx + cy) / 3) % 2 === 0;
    return add(stripe ? th.hazard[0] : th.hazard[1], g);
  });
  for (const bx of [4, 15, 26]) {
    for (const by of [4, 27]) {
      cv.rivet(MOB_TILES.HAZARD[0] + bx, MOB_TILES.HAZARD[1] + by, th.chassis);
    }
  }

  // 8. CARAPACE: deeply sculpted overlapping hexagonal / chitin-alloy scales (7x7 staggered grid)
  cv.fillTile(MOB_TILES.CARAPACE, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 9) - 0.5) * 10;
    const row = Math.floor((cy - 2) / 7);
    const off = (row % 2) * 4;
    const sx = ((cx - 2 + off) % 8) - 3.5;
    const sy = ((cy - 2) % 7) - 3.0;
    if (sy <= -2.5) return add(th.armor, 28 + g);
    const d = Math.hypot(sx * 0.9, sy * 1.15);
    if (d > 3.7) return add(mul(th.dark, 0.72), g);
    const shade = 1.12 - d * 0.1;
    const tint = th.style === 'mech' ? th.armor : mix(th.armor, th.accent, d < 1.3 ? 0.22 : 0.05);
    return add(mul(tint, shade), g);
  });

  // 9. OPTIC: 7x7 tiled recessed armored indicator / visor lens cells with bright core & white-hot specular glint
  cv.fillTile(MOB_TILES.OPTIC, (lx, ly) => {
    const cx = (Math.max(2, Math.min(29, lx)) - 2) % 7;
    const cy = (Math.max(2, Math.min(29, ly)) - 2) % 7;
    if (cx === 0 || cy === 0) return mul(th.dark, 0.55);
    if (cx === 6 || cy === 6) return mul(th.chassis, 0.85);
    if (cx === 2 && cy === 2) return add(th.optic, 85);
    const d = Math.hypot(cx - 3, cy - 3);
    const t = Math.max(0, 1 - d / 3.2);
    return mix(mul(th.optic, 0.52), add(th.optic, 42), t);
  });

  // 10. THRUSTER: 2x2 tiled thruster exhaust cells with scorched cowling ring & bright ion core
  cv.fillTile(MOB_TILES.THRUSTER, (lx, ly) => {
    const cx = ((Math.max(2, Math.min(29, lx)) - 2) % 14) - 6.5;
    const cy = ((Math.max(2, Math.min(29, ly)) - 2) % 14) - 6.5;
    const r = Math.hypot(cx, cy);
    if (r > 6.0) return mul(th.dark, 0.62);
    if (r > 4.6) return mul(th.joint, 0.88);
    const t = Math.max(0, 1 - r / 4.6);
    return mix(mul(th.thruster, 0.58), add(th.thruster, 58), t);
  });

  // 11. ACCENT: painted faction emblem panels (7x7 sub-cells with edge wear chips, dark seams & bolts)
  cv.fillTile(MOB_TILES.ACCENT, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 11) - 0.5) * 9;
    const sx = (cx - 2) % 9;
    const sy = (cy - 2) % 9;
    if (sx === 0 || sy === 0) return add(mul(th.accent, 0.58), g);
    if (sx === 1 || sy === 1) return add(th.accent, 30 + g);
    const wearChip = hash2d(cx, cy, s + 111) > 0.88;
    if (wearChip) return add(th.trim, 18 + g);
    return add(mul(th.accent, 1.04 - 0.08 * (sy / 8)), g);
  });
  for (const bx of [4, 13, 22]) {
    for (const by of [4, 13, 22]) {
      cv.rivet(MOB_TILES.ACCENT[0] + bx, MOB_TILES.ACCENT[1] + by, th.accent);
    }
  }

  // 12. VENT: deep high-contrast radiator louvers (3 px fin pitch + 7 px vertical mullions & rivets)
  cv.fillTile(MOB_TILES.VENT, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const mullion = (cx - 2) % 7;
    if (mullion === 0) return add(th.chassis, 20);
    if (mullion === 6) return mul(th.dark, 0.62);
    const slot = (cy - 2) % 3;
    if (slot === 0) return add(th.trim, 22);
    if (slot === 1) return mul(th.chassis, 0.78);
    return th.style === 'mech' ? mul(th.dark, 0.36) : mix(mul(th.dark, 0.4), th.optic, 0.36);
  });

  // 13. RIVET_PLATE: staggered welded hull plates with dark weld seams, bright bevel edges & dense bolts
  cv.fillTile(MOB_TILES.RIVET_PLATE, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 13) - 0.5) * 11;
    const row = Math.floor((cy - 2) / 9);
    const off = (row % 2) * 5;
    const px = (cx - 2 + off) % 10;
    const py = (cy - 2) % 9;
    const base = mix(th.chassis, th.armor, row % 2 === 0 ? 0.38 : 0.65);
    if (px === 0 || py === 0) return add(mul(base, 0.52), g);
    if (px === 1 || py === 1) return add(base, 26 + g);
    if (px === 9 || py === 8) return add(mul(base, 0.74), g);
    return add(base, g);
  });
  for (const bx of [4, 9, 14, 19, 24]) {
    for (const by of [4, 13, 22]) {
      cv.rivet(MOB_TILES.RIVET_PLATE[0] + bx, MOB_TILES.RIVET_PLATE[1] + by, th.armor);
    }
  }

  // 14. CABLE_RIB: corrugated armored conduit hose with 3 px annular ribs & parallel copper tracer wire
  cv.fillTile(MOB_TILES.CABLE_RIB, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 14) - 0.5) * 6;
    if (cx % 9 === 4) return add(th.accent, 14 + g);
    const ring = cy % 3;
    const shade = ring === 0 ? 1.24 : ring === 2 ? 0.54 : 0.94;
    const cyl = 0.84 + 0.24 * Math.sin(((cx % 9) / 9) * Math.PI);
    return add(mul(mix(th.dark, th.joint, 0.58), shade * cyl), g);
  });

  // 15. BIO_VEIN: ribbed dark carapace / manifold framing bright 7 px pulsing reactor / plasma conduits
  cv.fillTile(MOB_TILES.BIO_VEIN, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 15) - 0.5) * 7;
    const wave = Math.sin((cy / 14) * Math.PI * 2) * 1.6;
    const lane = Math.abs(((cx - 2) % 9) - (4 + wave));
    if (lane < 1.1) return add(th.optic, 36);
    if (lane < 2.3) return mix(th.dark, th.optic, 0.58);
    const rib = cy % 4 === 0 ? 1.16 : 0.86;
    return add(mul(th.dark, rib), g);
  });

  // 16. CAUTION: crisp chevron hazard emblem badge with dark stenciled frame bars every 9 px
  cv.fillTile(MOB_TILES.CAUTION, (lx, ly) => {
    const cx = Math.max(2, Math.min(29, lx));
    const cy = Math.max(2, Math.min(29, ly));
    const g = (hash2d(cx, cy, s + 16) - 0.5) * 7;
    const bandY = (cy - 2) % 9;
    if (bandY === 0 || bandY === 8) return add(mul(th.chassis, 0.62), g);
    if (bandY === 1) return add(th.chassis, 22 + g);
    const chev = Math.floor((Math.abs(bandY - 4.5) + cx) / 3) % 2 === 0;
    return add(chev ? th.hazard[0] : th.hazard[1], g);
  });
  for (const bx of [4, 15, 26]) {
    for (const by of [4, 13, 22]) {
      cv.rivet(MOB_TILES.CAUTION[0] + bx, MOB_TILES.CAUTION[1] + by, th.chassis);
    }
  }

  // Enforce 2 px anti-bleed gutter across all 16 32x32 tiles.
  for (const tile of Object.values(MOB_TILES)) {
    cv.clampTileGutters(tile, 2);
  }

  return cv.rgba;
}

export function buildMobTexturePng(th: MobTexTheme): Uint8Array {
  const rgba = buildMobTextureRgba(th);
  return encode({ width: W, height: W, data: rgba, channels: 4, depth: 8 });
}
