// Procedural 128x128 industrial UV-atlas texture generator for olekkut's MechWorks.
import { encode } from 'fast-png';
import type { RGB } from './gameset';
import type { UVRect } from './mechworks-mesh';

/** 4x4 grid of 32x32 tiles inside the 128x128 block atlas. */
export const TILES = {
  FRAME:   [0, 0, 32, 32] as UVRect,
  CASING:  [32, 0, 64, 32] as UVRect,
  PANEL:   [64, 0, 96, 32] as UVRect,
  DARK:    [96, 0, 128, 32] as UVRect,
  VENT:    [0, 32, 32, 64] as UVRect,
  PIPE:    [32, 32, 64, 64] as UVRect,
  HAZARD:  [64, 32, 96, 64] as UVRect,
  DRUM:    [96, 32, 128, 64] as UVRect,
  DISPLAY: [0, 64, 32, 96] as UVRect,
  GLASS:   [32, 64, 64, 96] as UVRect,
  ACCENT:  [64, 64, 96, 96] as UVRect,
  GRATE:   [96, 64, 128, 96] as UVRect,
  // Fourth row: industrial detail tiles, so the whole 128x128 canvas is used.
  BOLTED_PLATE:   [0, 96, 32, 128] as UVRect,
  CAUTION_STRIPE: [32, 96, 64, 128] as UVRect,
  STATUS_LEDS:    [64, 96, 96, 128] as UVRect,
  CONDUIT_RIBS:   [96, 96, 128, 128] as UVRect,
} as const;

export type DrumStyle =
  | 'tank'
  | 'coil'
  | 'teeth'
  | 'corrugated'
  | 'vault'
  | 'warhead'
  | 'nozzle'
  | 'lattice';

export type DisplayStyle =
  | 'furnace'
  | 'crt'
  | 'radar'
  | 'keypad'
  | 'chevron'
  | 'spinner'
  | 'visor'
  | 'thruster'
  | 'graviton'
  | 'none';

export type GlassStyle = 'lens' | 'cryo' | 'ember' | 'holo' | 'viewport';

export interface TexTheme {
  seed: number;
  frame: RGB;
  casing: RGB;
  dark: RGB;
  pipe: RGB;
  drum: RGB;
  accent: RGB;
  hazard: readonly [RGB, RGB];
  glow: RGB;
  drumStyle: DrumStyle;
  displayStyle: DisplayStyle;
  glassStyle: GlassStyle;
  hasInactive: boolean;
  hasEmission: boolean;
}

export interface BlockTextures {
  active: Uint8Array;
  inactive?: Uint8Array;
  emission?: Uint8Array;
}

const W = 128;
const clamp = (n: number) => (n < 0 ? 0 : n > 255 ? 255 : Math.round(n));
const mul = (c: RGB, f: number): RGB => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f)];
const add = (c: RGB, d: number): RGB => [clamp(c[0] + d), clamp(c[1] + d), clamp(c[2] + d)];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  clamp(a[0] + (b[0] - a[0]) * t),
  clamp(a[1] + (b[1] - a[1]) * t),
  clamp(a[2] + (b[2] - a[2]) * t),
];

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

class Canvas {
  readonly rgba = new Uint8Array(W * W * 4);
  constructor(fillAlpha = 255) {
    if (fillAlpha === 0) return;
    for (let i = 3; i < this.rgba.length; i += 4) this.rgba[i] = fillAlpha;
  }

  put(x: number, y: number, c: RGB, a = 255): void {
    if (x < 0 || y < 0 || x >= W || y >= W) return;
    const i = (y * W + x) * 4;
    this.rgba[i] = c[0];
    this.rgba[i + 1] = c[1];
    this.rgba[i + 2] = c[2];
    this.rgba[i + 3] = a;
  }

  getPixel(x: number, y: number): [RGB, number] {
    const i = (y * W + x) * 4;
    return [[this.rgba[i]!, this.rgba[i + 1]!, this.rgba[i + 2]!], this.rgba[i + 3]!];
  }

  fillRect(r: UVRect, fn: (lx: number, ly: number, w: number, h: number) => RGB | readonly [RGB, number]): void {
    const [x0, y0, x1, y1] = r;
    const w = x1 - x0;
    const h = y1 - y0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const res = fn(x - x0, y - y0, w, h);
        if (typeof res[0] === 'number') {
          this.put(x, y, res as RGB, 255);
        } else {
          const [rgb, alpha] = res as readonly [RGB, number];
          this.put(x, y, rgb, alpha);
        }
      }
    }
  }

  /** Repeats inner row/col [2..w-3] outward to the 2px border so UV_PAD=1.25 never bleeds across tiles. */
  clampTileGutters(r: UVRect, borderPx = 2): void {
    const [x0, y0, x1, y1] = r;
    for (let y = y0 + borderPx; y < y1 - borderPx; y++) {
      const [cL, aL] = this.getPixel(x0 + borderPx, y);
      const [cR, aR] = this.getPixel(x1 - 1 - borderPx, y);
      for (let b = 0; b < borderPx; b++) {
        this.put(x0 + b, y, cL, aL);
        this.put(x1 - 1 - b, y, cR, aR);
      }
    }
    for (let x = x0; x < x1; x++) {
      const [cT, aT] = this.getPixel(x, y0 + borderPx);
      const [cB, aB] = this.getPixel(x, y1 - 1 - borderPx);
      for (let b = 0; b < borderPx; b++) {
        this.put(x, y0 + b, cT, aT);
        this.put(x, y1 - 1 - b, cB, aB);
      }
    }
  }

  bolt(cx: number, cy: number, base: RGB): void {
    this.put(cx, cy, add(base, 36));
    this.put(cx + 1, cy + 1, mul(base, 0.52));
  }

  png(): Uint8Array {
    return encode({ width: W, height: W, data: this.rgba, channels: 4, depth: 8 });
  }
}

function paintStaticTiles(cv: Canvas, th: TexTheme, dim: number): void {
  const s = th.seed;
  const f = (c: RGB) => (dim === 1 ? c : mul(c, dim));

  // FRAME: seamlessly tiled structural steel with subtle brushed streaks & micro-rivets (zero outer box border).
  cv.fillRect(TILES.FRAME, (lx, ly) => {
    const brush = (hash(lx & ~3, ly, s) - 0.5) * 6;
    const fine = (hash(lx, ly, s + 11) - 0.5) * 5;
    const seam = ly === 15 ? 0.86 : ly === 16 ? 1.09 : 1.0;
    return f(add(mul(th.frame, seam), brush + fine));
  });
  for (const bx of [4, 12, 20, 28]) {
    for (const by of [6, 24]) {
      cv.bolt(TILES.FRAME[0] + bx, TILES.FRAME[1] + by, f(th.frame));
    }
  }

  // CASING: riveted alloy bulkhead plate with safe 2px gutter perimeter & inner recessed panel seam.
  cv.fillRect(TILES.CASING, (lx, ly, w, h) => {
    const g = (hash(lx, ly, s + 2) - 0.5) * 8;
    const cx = Math.max(2, Math.min(w - 3, lx));
    const cy = Math.max(2, Math.min(h - 3, ly));
    const bevelHi = cx === 2 || cy === 2;
    const bevelLo = cx === w - 3 || cy === h - 3;
    if (bevelHi) return f(add(th.casing, 20 + g));
    if (bevelLo) return f(add(mul(th.casing, 0.70), g));
    const groove =
      ((cx === 6 || cx === w - 7) && cy >= 6 && cy <= h - 7) ||
      ((cy === 6 || cy === h - 7) && cx >= 6 && cx <= w - 7);
    const midSeam = cy === 16 && cx > 7 && cx < w - 8;
    const shade = 1.03 - 0.08 * (cy / (h - 1));
    const c = groove || midSeam ? mul(th.casing, 0.80) : mul(th.casing, shade);
    return f(add(c, g));
  });
  for (const [rx, ry] of [
    [4, 4], [27, 4], [4, 27], [27, 27],
    [15, 4], [15, 27], [4, 15], [27, 15],
  ] as const) {
    cv.bolt(TILES.CASING[0] + rx, TILES.CASING[1] + ry, f(th.casing));
  }
  cv.clampTileGutters(TILES.CASING, 2);

  // PANEL: smooth cylindrical / turbine sheet metal with fine weld line (seamless for cylinders & funnels).
  const panelBase = mix(th.casing, th.pipe, 0.28);
  cv.fillRect(TILES.PANEL, (lx, ly) => {
    const g = (hash(lx, ly, s + 13) - 0.5) * 6;
    const band = ly === 7 || ly === 24 ? 0.86 : 1.0 + 0.04 * Math.sin((ly / 32) * Math.PI * 2);
    return f(add(mul(panelBase, band), g));
  });

  // DARK: deep machined vulcanized cavity / soot-darkened manifold.
  cv.fillRect(TILES.DARK, (lx, ly) => {
    const g = (hash(lx, ly, s + 5) - 0.5) * 6;
    const knurl = (lx + ly) % 6 === 0;
    return f(add(knurl ? add(th.dark, 9) : th.dark, g));
  });

  // VENT: seamless industrial radiator louvers without outer frame clip.
  cv.fillRect(TILES.VENT, (lx, ly) => {
    if (lx % 16 === 0) return f(mul(th.frame, 0.92));
    const fin = ly % 3;
    if (fin === 0) return f(add(th.frame, 18));
    if (fin === 1) return f(mul(th.dark, 0.82));
    return f(mul(th.dark, 0.44));
  });

  // PIPE: periodic cylindrical specular wrap (zero 0/32 seam) + crisp collar rings.
  cv.fillRect(TILES.PIPE, (lx, ly) => {
    const g = (hash(lx, ly, s + 3) - 0.5) * 5;
    const collar = ly === 7 || ly === 8 || ly === 23 || ly === 24;
    const cylShade = 0.88 + 0.16 * Math.sin((lx / 32) * Math.PI * 2);
    const c = collar ? mul(th.pipe, 0.72) : mul(th.pipe, cylShade);
    return f(add(c, g));
  });
  cv.clampTileGutters(TILES.PIPE, 1);

  // HAZARD: seamless 45-degree warning stripes modulo 32 (crisp on thin strips & full plates alike).
  cv.fillRect(TILES.HAZARD, (lx, ly) => {
    const g = (hash(lx, ly, s + 4) - 0.5) * 5;
    const stripe = ((lx + ly) >> 2) % 2 === 0;
    return f(add(stripe ? th.hazard[0] : th.hazard[1], g));
  });

  // DRUM: high-res 32x32 specialty barrel / coil / gear / vault / nozzle finish.
  cv.fillRect(TILES.DRUM, (lx, ly, w, h) => {
    const g = (hash(lx, ly, s + 6) - 0.5) * 6;
    const cyl = 0.88 + 0.14 * Math.sin((lx / w) * Math.PI * 2);
    switch (th.drumStyle) {
      case 'coil': {
        const turn = ly % 4;
        const gap = turn === 3;
        const c = gap ? mul(th.dark, 0.65) : turn === 0 ? add(th.drum, 26) : th.drum;
        return f(add(mul(c, cyl), g));
      }
      case 'teeth': {
        const tooth = (lx + (ly >> 3) * 2) % 6 < 3;
        return f(add(tooth ? add(th.drum, 22) : mul(th.dark, 0.74), g));
      }
      case 'corrugated': {
        const rib = ly % 4 === 0 ? 1.15 : ly % 4 === 1 ? 0.98 : ly % 4 === 2 ? 0.84 : 0.74;
        return f(add(mul(th.drum, rib), g));
      }
      case 'vault': {
        const dx = lx - 15.5, dy = ly - 15.5;
        const r = Math.hypot(dx, dy);
        const spoke = Math.abs(dx) < 1.3 || Math.abs(dy) < 1.3;
        const ring = Math.abs(r - 4.0) < 1.1 || Math.abs(r - 10.5) < 1.3 || r < 2.2;
        if (ring || (spoke && r < 11.2)) return f(add(th.accent, 18));
        return f(add(mul(th.drum, 0.86), g));
      }
      case 'warhead': {
        const band = ly >= 10 && ly <= 21;
        return f(add(mul(band ? th.accent : th.drum, cyl), g));
      }
      case 'nozzle': {
        const rib = ly % 5 === 0 ? 0.74 : 1.04;
        return f(add(mul(th.drum, cyl * rib), g));
      }
      case 'lattice': {
        const rib = lx % 8 <= 1 || ly % 8 <= 1;
        return f(add(rib ? add(th.drum, 16) : mul(th.dark, 0.74), g));
      }
      case 'tank':
      default: {
        const stripe = ly === 7 || ly === 8 || ly === 23 || ly === 24;
        return f(add(mul(stripe ? th.accent : th.drum, cyl), g));
      }
    }
  });
  cv.clampTileGutters(TILES.DRUM, 1);

  // ACCENT: seamless anodized trim / tabletop / brass bar with fine parallel grain.
  cv.fillRect(TILES.ACCENT, (lx, ly) => {
    const g = (hash(lx, ly, s + 7) - 0.5) * 6;
    const slot = ly % 8 === 0;
    const c = slot ? mul(th.accent, 0.86) : th.accent;
    return f(add(c, g));
  });

  // GRATE: crisp forged 4px open-bar hearth / catwalk grille.
  cv.fillRect(TILES.GRATE, (lx, ly) => {
    const bar = lx % 6 <= 1 || ly % 6 <= 1;
    const shade = lx % 6 === 0 || ly % 6 === 0 ? add(th.frame, 18) : mul(th.frame, 0.78);
    return f(bar ? shade : mul(th.dark, 0.48));
  });

  // BOLTED_PLATE: riveted cover plate with a centre seam and corner/edge bolts.
  cv.fillRect(TILES.BOLTED_PLATE, (lx, ly) => {
    const g = (hash(lx, ly, s + 21) - 0.5) * 5;
    const seam = ly === 15 ? 0.82 : ly === 16 ? 1.1 : 1.0;
    const edge = lx < 2 || ly < 2 || lx > 29 || ly > 29 ? 0.9 : 1.0;
    return f(add(mul(th.casing, seam * edge), g));
  });
  for (const bx of [4, 16, 27]) {
    for (const by of [4, 27]) cv.bolt(TILES.BOLTED_PLATE[0] + bx, TILES.BOLTED_PLATE[1] + by, f(th.casing));
  }

  // CAUTION_STRIPE: seamless chevron warning band, black and safety yellow.
  cv.fillRect(TILES.CAUTION_STRIPE, (lx, ly) => {
    const stripe = (Math.abs(lx - 16) + ly) % 12 < 6;
    const g = (hash(lx, ly, s + 33) - 0.5) * 8;
    return f(stripe ? add([226, 178, 28], g) : add([30, 30, 33], g * 0.5));
  });

  // STATUS_LEDS: dark housing with a 4x2 grid of small indicator lamps.
  cv.fillRect(TILES.STATUS_LEDS, (lx, ly) => {
    const cx = lx - 4;
    const cy = ly - 6;
    const col = Math.floor(cx / 7);
    const row = Math.floor(cy / 11);
    const inLamp = cx >= 0 && cy >= 0 && col >= 0 && col < 4 && row >= 0 && row < 2 && cx % 7 < 5 && cy % 11 < 5;
    if (!inLamp) return f(add(mul(th.dark, 0.9), (hash(lx, ly, s + 45) - 0.5) * 4));
    const lamp: RGB[] = [[60, 214, 96], [236, 176, 40], [232, 70, 52], [70, 150, 232]];
    const base = lamp[(col + row * 2) % 4]!;
    const lit = (cx % 7 === 1 || cx % 7 === 2) && (cy % 11 === 1 || cy % 11 === 2);
    return f(lit ? add(base, 28) : mul(base, 0.72));
  });

  // CONDUIT_RIBS: horizontal ribbed conduit, periodic so it tiles vertically with no seam.
  cv.fillRect(TILES.CONDUIT_RIBS, (lx, ly) => {
    const m = ly % 8;
    const groove = m === 0 || m === 7;
    const shade = 0.78 + 0.28 * Math.sin((m / 8) * Math.PI);
    const g = (hash(lx, ly, s + 57) - 0.5) * 4;
    return f(groove ? mul(th.dark, 0.6) : add(mul(th.frame, shade), g));
  });

  // Clamp a 2px bleed-safe gutter around every static 32x32 tile in the 128x128 atlas.
  for (const tile of [
    TILES.FRAME,
    TILES.CASING,
    TILES.PANEL,
    TILES.DARK,
    TILES.VENT,
    TILES.PIPE,
    TILES.HAZARD,
    TILES.DRUM,
    TILES.ACCENT,
    TILES.GRATE,
    TILES.BOLTED_PLATE,
    TILES.CAUTION_STRIPE,
    TILES.STATUS_LEDS,
    TILES.CONDUIT_RIBS,
  ]) {
    cv.clampTileGutters(tile, 2);
  }
}

function paintGlassTile(cv: Canvas, th: TexTheme, active: boolean): void {
  const g = th.glow;
  cv.fillRect(TILES.GLASS, (lx, ly, w, h) => {
    const cx = Math.max(2, Math.min(w - 3, lx));
    const cy = Math.max(2, Math.min(h - 3, ly));
    const mullion = cx === 2 || cy === 2 || cx === w - 3 || cy === h - 3;
    if (mullion) return [mul(th.frame, 0.82), 220];

    const glint =
      Math.abs(cx + cy - 16) <= 1 ||
      (cx + cy >= 39 && cx + cy <= 40);

    let tint: RGB;
    if (th.glassStyle === 'ember') {
      tint = active ? mix([175, 58, 16], g, 0.45) : [52, 42, 40];
    } else if (th.glassStyle === 'cryo') {
      tint = active ? mix([42, 132, 162], g, 0.35) : [36, 56, 68];
    } else if (th.glassStyle === 'lens') {
      const r = Math.hypot(cx - 15.5, cy - 15.5);
      tint = active ? mix([24, 58, 92], g, Math.max(0, 1 - r / 14) * 0.6) : [24, 34, 46];
    } else {
      tint = active ? mix([56, 108, 146], g, th.glassStyle === 'holo' ? 0.32 : 0.14) : [42, 58, 72];
    }

    if (glint) return [add(tint, 88), 205];
    return [tint, 96];
  });
  cv.clampTileGutters(TILES.GLASS, 2);
}

function paintDisplayTile(cv: Canvas, em: Canvas | null, th: TexTheme, active: boolean): void {
  const [x0, y0, x1, y1] = TILES.DISPLAY;
  const g = th.glow;
  const offScr: RGB = [18, 22, 26];

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const lx = x - x0, ly = y - y0;
      const cx = Math.max(2, Math.min(29, lx));
      const cy = Math.max(2, Math.min(29, ly));
      const bezel = cx <= 3 || cy <= 3 || cx >= 28 || cy >= 28;
      if (bezel) {
        cv.put(x, y, mul(th.frame, cx <= 2 || cy <= 2 ? 1.05 : 0.68));
        continue;
      }

      let lit = false;
      let col: RGB = offScr;

      if (th.displayStyle === 'furnace') {
        if (active) {
          lit = true;
          const n = hash(cx, cy, th.seed + 29);
          const coal = cy > 20 || (cy > 16 && n > 0.45);
          const core = cy > 15 && cx >= 8 && cx <= 23;
          col = core
            ? mix([255, 240, 140], g, 0.35)
            : coal
              ? mix([210, 65, 12], g, 0.5 + 0.35 * n)
              : mix([120, 32, 8], g, 0.35 * n);
        } else {
          col = [34, 24, 22];
        }
      } else if (th.displayStyle === 'crt') {
        const wave = Math.round(15.5 + 4.5 * Math.sin((cx - 4) * 0.42));
        const grid = cx % 6 === 0 || cy % 6 === 0;
        if (active && (Math.abs(cy - wave) <= 1 || (cy >= 23 && cy <= 25 && cx % 4 !== 0))) {
          lit = true;
          col = cy >= 23 ? [255, 198, 56] : g;
        } else {
          col = active ? mix(grid ? [18, 38, 34] : [10, 22, 20], g, 0.15) : offScr;
        }
      } else if (th.displayStyle === 'radar') {
        const dx = cx - 15.5, dy = cy - 15.5, dist = Math.hypot(dx, dy);
        const sweep = active && Math.abs(Math.atan2(dy, dx) + 0.65) < 0.35 && dist < 11;
        const ring = Math.abs(dist - 5) < 0.7 || Math.abs(dist - 10) < 0.7 || Math.abs(dx) < 0.6 || Math.abs(dy) < 0.6;
        const blip = (Math.hypot(cx - 21, cy - 10) < 1.3) || (Math.hypot(cx - 11, cy - 20) < 1.1);
        if (active && (sweep || ring || blip)) {
          lit = true;
          col = blip ? [255, 240, 110] : g;
        } else {
          col = active ? [10, 30, 18] : offScr;
        }
      } else if (th.displayStyle === 'chevron') {
        const d1 = Math.abs(Math.abs(cx - 15.5) + (23.5 - cy) - 9.5);
        const d2 = Math.abs(Math.abs(cx - 15.5) + (15.5 - cy) - 9.5);
        if (active && (d1 < 1.15 || d2 < 1.15) && cy >= 6 && cy <= 25) {
          lit = true;
          col = g;
        } else {
          col = [26, 30, 34];
        }
      } else if (th.displayStyle === 'spinner' || th.displayStyle === 'graviton' || th.displayStyle === 'thruster') {
        const dist = Math.hypot(cx - 15.5, cy - 15.5);
        if (active && dist < 11.2) {
          lit = true;
          const t = Math.max(0, 1 - dist / 11.2);
          col = dist < 4.2 ? [250, 255, 255] : mix(g, [255, 255, 255], t * 0.45);
        } else {
          col = mul(th.dark, 0.72);
        }
      } else if (th.displayStyle === 'keypad') {
        const key = cx >= 6 && cx <= 25 && cy >= 10 && cy <= 25 && cx % 5 !== 0 && cy % 5 !== 0;
        const ledBar = (cy >= 5 && cy <= 8 && cx >= 6 && cx <= 25) || (cy === 14 && cx >= 13 && cx <= 18);
        if (active && ledBar) {
          lit = true;
          col = g;
        } else {
          col = key ? add(th.frame, 28) : mul(th.dark, 0.85);
        }
      } else if (th.displayStyle === 'visor') {
        const dot = (cy === 7 || cy === 24) && (cx === 7 || cx === 24);
        if (active && (dot || (cy >= 13 && cy <= 18 && cx >= 6 && cx <= 25))) {
          lit = true;
          col = dot ? [255, 92, 68] : g;
        } else {
          col = [20, 24, 30];
        }
      } else {
        col = th.dark;
      }

      cv.put(x, y, col);
      if (em && lit) em.put(x, y, col, 255);
    }
  }
  cv.clampTileGutters(TILES.DISPLAY, 2);
  if (em) em.clampTileGutters(TILES.DISPLAY, 2);
}

export function buildBlockTexturesRgba(th: TexTheme): BlockTextures {
  const activeCv = new Canvas(255);
  const emCv = th.hasEmission ? new Canvas(0) : null;
  paintStaticTiles(activeCv, th, 1);
  paintGlassTile(activeCv, th, true);
  paintDisplayTile(activeCv, emCv, th, true);

  let inactive: Uint8Array | undefined;
  if (th.hasInactive) {
    const offCv = new Canvas(255);
    paintStaticTiles(offCv, th, 0.88);
    paintGlassTile(offCv, th, false);
    paintDisplayTile(offCv, null, th, false);
    inactive = offCv.rgba;
  }

  return {
    active: activeCv.rgba,
    inactive,
    emission: emCv ? emCv.rgba : undefined,
  };
}

export function buildBlockTextures(th: TexTheme): BlockTextures {
  const raw = buildBlockTexturesRgba(th);
  const encRgba = (data: Uint8Array) => encode({ width: W, height: W, data, channels: 4, depth: 8 });
  return {
    active: encRgba(raw.active),
    inactive: raw.inactive ? encRgba(raw.inactive) : undefined,
    emission: raw.emission ? encRgba(raw.emission) : undefined,
  };
}

export { mechworksIconPng } from './mechworks-icon';
