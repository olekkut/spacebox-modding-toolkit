// olekkut's Blast Doors: a Spacebox v0.1.5 Extension with 14 sliding doors, from a 1x1x1 duct hatch to a 12x6x1 carrier
// gate. All artwork (door faces, edge rims, Inactive variants and Emissions glow masks) is drawn here from code.
// Pure TypeScript (no DOM or Three.js).
//
// How Spacebox 0.1.5.1 textures multi-cell blocks (Resources/Editor/field-help.json, checked against the vanilla doors):
//  - Without TextureFit a texture REPEATS per cell. The vanilla 2x2 doors get away with it only because the 64x64 art is
//    sized to the auto-picked cell size, so a bigger or smaller door tiles its art once per cell.
//  - With "TextureFit": true "each face texture is stretched once over the whole face", so a face is one canvas.
//  - Face keys: All, Up, Down, Left, Right, Forward, Back. FrontDirection (0,0,1) makes Forward/Back the big faces.
// So every multi-cell door here sets TextureFit and draws Forward/Back at (width*32) x (height*32), Left/Right at
// 32 x (height*32) and Up/Down at (width*32) x 32, each stretched exactly once with no distortion.
// "Model" is not used on doors: the docs describe it only as a block shape (Empty = normal cube), no vanilla door uses
// one, and nothing says a model keeps Size or the sliding animation, so a custom .obj on a door could not be verified.
import { encode } from 'fast-png';
import type { GameSet, RGB, SpaceboxBlock } from './gameset';

export const DOORS_MOD_ID = 'olekkut_doors';
/** Folder and mod list name. Pure ASCII so the game's bitmap font renders it. */
export const DOORS_FOLDER_NAME = "olekkut's Blast Doors";
const AUTHOR = 'olekkut';
const CELL = 32;

// ---------- a texture that exists as Active, Inactive and a glow mask at once ----------
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
const mul = (c: RGB, f: number): RGB => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f)];
const add = (c: RGB, d: number): RGB => [clamp(c[0] + d), clamp(c[1] + d), clamp(c[2] + d)];
const dim = (c: RGB): RGB => [clamp(c[0] * 0.2 + 10), clamp(c[1] * 0.2 + 10), clamp(c[2] * 0.2 + 14)];
const hash = (x: number, y: number, s: number) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

class Tex {
  on: Uint8Array; off: Uint8Array; em: Uint8Array; glows = false;
  constructor(readonly w: number, readonly h: number) {
    this.on = new Uint8Array(w * h * 4); this.off = new Uint8Array(w * h * 4); this.em = new Uint8Array(w * h * 4);
  }
  inside(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  get(x: number, y: number): RGB { const i = (y * this.w + x) * 4; return [this.on[i]!, this.on[i + 1]!, this.on[i + 2]!]; }
  /** Same colour in Active and Inactive. */
  px(x: number, y: number, c: RGB, a = 255) {
    if (!this.inside(x, y)) return;
    const i = (y * this.w + x) * 4;
    for (const img of [this.on, this.off]) { img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = a; }
  }
  /** Glowing pixel: bright when Active, dark when Inactive, and written to the Emissions mask. */
  glow(x: number, y: number, c: RGB) {
    if (!this.inside(x, y)) return;
    const i = (y * this.w + x) * 4, d = dim(c);
    this.on[i] = c[0]; this.on[i + 1] = c[1]; this.on[i + 2] = c[2]; this.on[i + 3] = 255;
    this.off[i] = d[0]; this.off[i + 1] = d[1]; this.off[i + 2] = d[2]; this.off[i + 3] = 255;
    this.em[i] = c[0]; this.em[i + 1] = c[1]; this.em[i + 2] = c[2]; this.em[i + 3] = 255;
    this.glows = true;
  }
  rect(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 255) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.px(x, y, c, a); }
  shade(x0: number, y0: number, x1: number, y1: number, f: number) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (this.inside(x, y)) this.px(x, y, mul(this.get(x, y), f)); }
}
type Paint = (t: Tex) => void;
const png = (img: Uint8Array, w: number, h: number) => encode({ width: w, height: h, data: img, channels: 4, depth: 8 });

// ---------- drawing primitives ----------
/** Matte metal with grain and a gentle top-to-bottom falloff, one canvas for the whole door. */
function noiseFill(t: Tex, base: RGB, seed: number, grain = 5) {
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) t.px(x, y, add(mul(base, 1.05 - 0.09 * (y / t.h)), Math.round((hash(x, y, seed) - 0.5) * grain)));
}
/** Raised (or recessed) bevel frame, `th` pixels thick, drawn over what is already there. */
function bevel(t: Tex, x0: number, y0: number, x1: number, y1: number, th: number, raised = true, light = 28, dark = 0.64) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.min(x - x0, y - y0, x1 - x, y1 - y);
    if (d >= th) continue;
    const tl = Math.min(x - x0, y - y0) <= Math.min(x1 - x, y1 - y);
    const c = t.get(x, y);
    t.px(x, y, (tl === raised) ? add(c, light) : mul(c, dark));
  }
}
function disc(t: Tex, cx: number, cy: number, r0: number, r1: number, f: (x: number, y: number, d: number, a: number) => void) {
  for (let y = Math.floor(cy - r1); y <= Math.ceil(cy + r1); y++) for (let x = Math.floor(cx - r1); x <= Math.ceil(cx + r1); x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
    if (d >= r0 && d < r1) f(x, y, d, Math.atan2(dy, dx));
  }
}
function bolt(t: Tex, x: number, y: number, r: number, c: RGB) {
  disc(t, x, y, 0, r, (px, py, d) => t.px(px, py, d > r * 0.6 ? mul(c, 0.55) : add(c, px < x && py < y ? 40 : 10)));
}
/** Thick line by sampling. */
function line(t: Tex, x0: number, y0: number, x1: number, y1: number, w: number, f: (x: number, y: number, s: number) => RGB) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
  for (let i = 0; i <= n; i++) {
    const cx = x0 + ((x1 - x0) * i) / n, cy = y0 + ((y1 - y0) * i) / n;
    for (let oy = -Math.ceil(w / 2); oy <= Math.ceil(w / 2); oy++) for (let ox = -Math.ceil(w / 2); ox <= Math.ceil(w / 2); ox++) {
      const s = Math.hypot(ox, oy) / (w / 2);
      if (s <= 1) t.px(Math.round(cx + ox), Math.round(cy + oy), f(Math.round(cx + ox), Math.round(cy + oy), s));
    }
  }
}
const YELLOW: RGB = [244, 196, 20], BLACK: RGB = [26, 26, 30], ORANGE: RGB = [240, 120, 20], WHITE: RGB = [236, 236, 232];
function hazard(t: Tex, x0: number, y0: number, x1: number, y1: number, a: RGB = YELLOW, b: RGB = BLACK, period = 5) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) t.px(x, y, (Math.floor((x + y) / period) & 1) ? b : a);
  bevel(t, x0, y0, x1, y1, 1, true, 20, 0.7);
}
function chevrons(t: Tex, x0: number, y0: number, x1: number, y1: number, a: RGB = YELLOW, b: RGB = BLACK, period = 5) {
  const cx = (x0 + x1) / 2;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) t.px(x, y, (Math.floor((Math.abs(x - cx) + y) / period) & 1) ? b : a);
  bevel(t, x0, y0, x1, y1, 1, true, 20, 0.7);
}
function rivetRow(t: Tex, x0: number, y0: number, x1: number, y1: number, step: number, c: RGB) {
  if (y0 === y1) for (let x = x0; x <= x1; x += step) bolt(t, x, y0, 1.6, c); else for (let y = y0; y <= y1; y += step) bolt(t, x0, y, 1.6, c);
}
/** A small status LED: dark socket and a glowing core. */
function led(t: Tex, x: number, y: number, s: number, c: RGB) {
  t.rect(x - 1, y - 1, x + s, y + s, [14, 16, 20]);
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) t.glow(x + i, y + j, c);
}

// ---------- door faces ----------
const STEEL: RGB = [66, 72, 82];

const ductHatch: Paint = (t) => {
  noiseFill(t, [60, 64, 72], 1);
  bevel(t, 0, 0, 31, 31, 2);
  hazard(t, 4, 25, 27, 28);
  for (const [x, y] of [[3, 3], [25, 3], [3, 19], [25, 19]] as const) { t.rect(x, y, x + 3, y + 3, [150, 156, 168]); t.rect(x + 1, y + 1, x + 2, y + 2, [40, 44, 52]); }
  t.rect(9, 11, 22, 15, [30, 32, 38]);
  t.rect(10, 11, 21, 13, [176, 182, 194]); t.rect(10, 14, 21, 14, [110, 116, 128]);
  t.rect(7, 12, 8, 14, [120, 126, 138]); t.rect(23, 12, 24, 14, [120, 126, 138]);
};

const airlockBase = (side: boolean): Paint => (t) => {
  noiseFill(t, [208, 216, 226], 21, 4);
  bevel(t, 0, 0, 31, 63, 2, true, 14, 0.74);
  t.rect(2, 50, 29, 61, [74, 86, 102]); bevel(t, 2, 50, 29, 61, 1, false, 22, 0.7);
  rivetRow(t, 6, 55, 26, 55, 10, [150, 160, 176]);
  // Octagonal viewport.
  disc(t, 16, 16, 0, 15, (x, y) => {
    const dx = Math.abs(x + 0.5 - 16), dy = Math.abs(y + 0.5 - 16);
    if (dx + dy > 17.5 || Math.max(dx, dy) > 10) return;
    t.px(x, y, dx + dy > 15.5 || Math.max(dx, dy) > 8.5 ? [70, 82, 98] : add([88, 176, 204], Math.round((16 - y) * 1.4)));
  });
  for (let i = 0; i < 8; i++) t.px(10 + i, 22 - i, [214, 244, 255]);
  t.px(11 + 6, 15, [214, 244, 255]);
  if (side) {
    t.rect(29, 6, 29, 46, [92, 102, 118]);
    t.rect(23, 26, 25, 44, [90, 100, 116]); t.rect(23, 26, 23, 44, [160, 170, 186]);
    led(t, 22, 46, 3, [90, 230, 255]);
  } else {
    for (const y of [30, 40]) t.rect(3, y, 28, y, mul(t.get(3, y), 0.6));
    t.rect(5, 33, 26, 36, [92, 102, 118]); t.rect(5, 33, 26, 33, [170, 178, 192]);
    for (const x of [3, 27]) { t.rect(x, 31, x + 1, 38, [150, 158, 172]); t.rect(x, 31, x, 38, [200, 208, 220]); }
  }
};

const glassAirlock: Paint = (t) => {
  noiseFill(t, [54, 60, 72], 31);
  bevel(t, 0, 0, 63, 63, 3);
  t.rect(30, 3, 33, 60, [64, 70, 84]); t.rect(3, 30, 60, 33, [64, 70, 84]);
  bevel(t, 30, 3, 33, 60, 1, true, 24); bevel(t, 3, 30, 60, 33, 1, true, 24);
  for (const [x0, y0] of [[6, 6], [36, 6], [6, 36], [36, 36]] as const) {
    for (let y = 0; y < 22; y++) for (let x = 0; x < 22; x++) {
      const edge = Math.min(x, y, 21 - x, 21 - y) === 0;
      t.px(x0 + x, y0 + y, edge ? [70, 120, 140] : [118, 204, 228], edge ? 210 : 130);
    }
    for (let i = 0; i < 12; i++) { t.px(x0 + 4 + i, y0 + 15 - i, [214, 246, 255], 200); t.px(x0 + 5 + i, y0 + 15 - i, [214, 246, 255], 170); }
  }
  for (const [x, y] of [[3, 3], [60, 3], [3, 60], [60, 60], [31, 3], [31, 60], [3, 31], [60, 31]] as const) bolt(t, x, y, 1.8, [150, 158, 172]);
};

const bulkhead: Paint = (t) => {
  noiseFill(t, [74, 80, 90], 41);
  bevel(t, 0, 0, 63, 63, 3);
  chevrons(t, 3, 3, 60, 11);
  chevrons(t, 3, 52, 60, 60);
  for (const y of [15, 46]) { t.rect(3, y, 60, y + 4, [84, 90, 102]); bevel(t, 3, y, 60, y + 4, 1, true, 30); rivetRow(t, 8, y + 2, 56, y + 2, 12, [150, 156, 168]); }
  for (const x0 of [5, 47]) {
    t.rect(x0, 25, x0 + 11, 38, [50, 54, 62]); bevel(t, x0, 25, x0 + 11, 38, 2, true, 36);
    bolt(t, x0 + 3, 28, 1.8, [160, 166, 178]); bolt(t, x0 + 8, 35, 1.8, [160, 166, 178]);
  }
  for (const [x0, x1] of [[17, 28], [35, 46]] as const) { t.rect(x0, 30, x1, 33, [120, 126, 138]); t.rect(x0, 30, x1, 30, [190, 196, 208]); t.rect(x0, 33, x1, 33, [60, 64, 72]); }
  t.rect(29, 24, 34, 39, [44, 48, 56]); bevel(t, 29, 24, 34, 39, 1, true, 30);
};

const AMBER: RGB = [255, 190, 40], AMBER_HOT: RGB = [255, 236, 150];
const containment: Paint = (t) => {
  noiseFill(t, [118, 46, 38], 51, 9);
  for (let x = 0; x < 64; x++) { const s = hash(x >> 1, 7, 51); for (let y = 0; y < 64; y++) if (hash(x, y >> 3, 52) < 0.35 * s) t.px(x, y, mul(t.get(x, y), 0.82)); }
  bevel(t, 0, 0, 63, 63, 4);
  for (const [a, b] of [[[5, 5], [58, 58]], [[58, 5], [5, 58]]] as const) line(t, a[0], a[1], b[0], b[1], 7, (x, y, s) => (s > 0.78 ? [54, 22, 20] : mul([92, 34, 28], 1 - s * 0.2)));
  // Radiation emblem: yellow disc, three black blades, black hub.
  disc(t, 32, 32, 0, 19, (x, y, d) => t.px(x, y, d > 17 ? BLACK : YELLOW));
  disc(t, 32, 32, 6, 16, (x, y, d, a) => { if (((((a + Math.PI / 2) * 3) / (2 * Math.PI)) % 1 + 1) % 1 < 0.5) t.px(x, y, BLACK); });
  disc(t, 32, 32, 0, 5, (x, y) => t.px(x, y, BLACK));
  for (const [x, y] of [[7, 7], [54, 7], [7, 54], [54, 54]] as const) { led(t, x, y, 3, AMBER); t.glow(x + 1, y + 1, AMBER_HOT); }
  rivetRow(t, 10, 3, 54, 3, 11, [160, 120, 110]); rivetRow(t, 10, 60, 54, 60, 11, [160, 120, 110]);
};

const cargoBay: Paint = (t) => {
  noiseFill(t, [92, 98, 108], 61);
  for (let y = 4; y < 52; y++) {
    const r = (y - 4) % 6;
    t.shade(7, y, 88, y, r < 2 ? 1.22 : r < 4 ? 1.0 : 0.72);
  }
  t.rect(0, 0, 95, 3, [46, 50, 58]);
  for (const x0 of [0, 89]) { t.rect(x0, 4, x0 + 6, 53, [48, 52, 60]); bevel(t, x0, 4, x0 + 6, 53, 1, true, 24); rivetRow(t, x0 + 3, 8, x0 + 3, 50, 8, [150, 156, 168]); }
  for (let y = 54; y < 64; y++) for (let x = 0; x < 96; x++) t.px(x, y, ((x >> 3) & 1) ? WHITE : ORANGE);
  bevel(t, 0, 54, 95, 63, 1, true, 20, 0.7);
  bevel(t, 0, 0, 95, 63, 2, true, 16, 0.7);
  t.rect(44, 40, 51, 46, [40, 44, 52]); bevel(t, 44, 40, 51, 46, 1, true, 30);
};

function gear(t: Tex, cx: number, cy: number, R: number) {
  const body: RGB = [118, 126, 140];
  disc(t, cx, cy, 0, R + 3, (x, y, d, a) => {
    if (d > R) { if (Math.floor(((a + Math.PI) * 24) / (2 * Math.PI)) % 2 === 0) t.px(x, y, mul(body, 0.8)); return; }
    t.px(x, y, d > R * 0.74 ? add(body, Math.round(30 * (-(x - cx) - (y - cy)) / R)) : [30, 33, 40]);
  });
  disc(t, cx, cy, R * 0.7, R * 0.74, (x, y) => t.px(x, y, [18, 20, 26]));
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 + Math.PI / 6;
    line(t, cx + Math.cos(a) * R * 0.2, cy + Math.sin(a) * R * 0.2, cx + Math.cos(a) * R * 0.72, cy + Math.sin(a) * R * 0.72, Math.max(3, R * 0.13), (x, y, s) => add(body, Math.round(26 * (1 - s) - 10)));
  }
  disc(t, cx, cy, 0, R * 0.26, (x, y, d) => t.px(x, y, d > R * 0.2 ? [60, 64, 74] : add(body, 36 - Math.round(d))));
  disc(t, cx, cy, 0, R * 0.09, (x, y) => t.px(x, y, [20, 22, 28]));
}

const vaultDoor: Paint = (t) => {
  noiseFill(t, [52, 56, 64], 71);
  bevel(t, 0, 0, 95, 95, 4);
  hazard(t, 5, 86, 90, 91, YELLOW, BLACK, 6);
  const cx = 48, cy = 43, R = 30;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4, reach = k % 2 === 0 ? 42 : 40;
    const x1 = cx + Math.cos(a) * reach, y1 = cy + Math.sin(a) * reach;
    line(t, cx + Math.cos(a) * (R + 2), cy + Math.sin(a) * (R + 2), x1, y1, 5, (x, y, s) => add([96, 102, 114], Math.round(24 * (1 - s) - 12)));
    t.rect(Math.round(x1) - 3, Math.round(y1) - 3, Math.round(x1) + 3, Math.round(y1) + 3, [40, 44, 52]); bevel(t, Math.round(x1) - 3, Math.round(y1) - 3, Math.round(x1) + 3, Math.round(y1) + 3, 1, true, 36);
  }
  gear(t, cx, cy, R);
  for (const [x, y] of [[9, 9], [86, 9], [9, 80], [86, 80]] as const) { disc(t, x, y, 0, 5, (px, py, d) => t.px(px, py, d > 3.5 ? [20, 22, 28] : [88, 94, 106])); bolt(t, x, y, 2, [170, 176, 190]); }
};

/** Twin armored blast leaves with truss ribs, a toothed centre seam and cyan/amber lock lights. */
const hangarBlast = (a: RGB, b: RGB): Paint => (t) => {
  const W = t.w, H = t.h;
  noiseFill(t, [74, 82, 96], 81);
  bevel(t, 0, 0, W - 1, H - 1, 3);
  hazard(t, 3, 3, W - 4, 11); hazard(t, 3, H - 12, W - 4, H - 4);
  for (const side of [0, 1]) {
    const x0 = side ? W / 2 + 3 : 6, x1 = side ? W - 7 : W / 2 - 4;
    t.rect(x0, 16, x1, H - 17, [58, 64, 76]); bevel(t, x0, 16, x1, H - 17, 2, false, 26, 0.7);
    for (let i = 1; i <= 3; i++) { const rx = side ? x1 - i * 14 : x0 + i * 14 - 6; t.rect(rx, 17, rx + 5, H - 18, [92, 100, 114]); bevel(t, rx, 17, rx + 5, H - 18, 1, true, 30); }
    const xa = x0 + 4, xb = x1 - 4;
    line(t, xa, 20, xb, H - 21, 2, () => [48, 54, 64]); line(t, xb, 20, xa, H - 21, 2, () => [48, 54, 64]);
  }
  t.rect(W / 2 - 2, 12, W / 2 + 1, H - 13, [12, 14, 18]);
  for (let y = 12; y < H - 12; y += 8) { t.rect(W / 2 - 4, y, W / 2 - 3, y + 3, [150, 158, 172]); t.rect(W / 2 + 2, y + 4, W / 2 + 3, y + 7, [150, 158, 172]); }
  for (const [x, y, c] of [[W / 2 - 9, 28, a], [W / 2 + 7, 28, b], [W / 2 - 9, H / 2, b], [W / 2 + 7, H / 2, a], [W / 2 - 9, H - 34, a], [W / 2 + 7, H - 34, b]] as [number, number, RGB][]) led(t, x, y, 3, c);
};

const silo: Paint = (t) => {
  noiseFill(t, [58, 62, 70], 91, 7);
  bevel(t, 0, 0, 159, 159, 5);
  for (let y = 10; y < 150; y += 16) for (let x = 10; x < 150; x += 16) if (Math.hypot(x - 80, y - 80) > 60) bolt(t, x, y, 1.7, [120, 126, 138]);
  chevrons(t, 7, 7, 152, 15, YELLOW, BLACK, 6); chevrons(t, 7, 144, 152, 152, YELLOW, BLACK, 6);
  const cx = 80, cy = 80;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const ex = cx + sx * 58, ey = cy + sy * 58;
    line(t, cx + sx * 40, cy + sy * 40, ex, ey, 11, (x, y, s) => add([88, 94, 106], Math.round(30 * (1 - s) - 14)));
    line(t, cx + sx * 40, cy + sy * 40, ex, ey, 3, () => [150, 156, 170]);
    for (let r = 50; r < 76; r += 12) disc(t, cx + sx * r * 0.82, cy + sy * r * 0.82, 0, 6.5, (x, y, d) => d > 5 ? t.px(x, y, [30, 32, 38]) : undefined);
    disc(t, ex + sx * 8, ey + sy * 8, 0, 8, (x, y, d) => t.px(x, y, d > 6 ? [26, 28, 34] : [70, 74, 84]));
    disc(t, ex + sx * 8, ey + sy * 8, 0, 4.5, (x, y, d) => t.glow(x, y, d < 2 ? AMBER_HOT : AMBER));
  }
  disc(t, cx, cy, 0, 58, (x, y, d) => t.px(x, y, d > 52 ? [24, 26, 32] : d > 44 ? add([120, 128, 142], Math.round(26 * (-(x - cx) - (y - cy)) / 58)) : [30, 33, 40]));
  disc(t, cx, cy, 36, 44, (x, y) => t.px(x, y, [18, 20, 26]));
  for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8; bolt(t, cx + Math.cos(a) * 48, cy + Math.sin(a) * 48, 2.2, [170, 176, 190]); }
  disc(t, cx, cy, 0, 22, (x, y, d) => t.px(x, y, d > 18 ? [150, 156, 170] : add([60, 64, 74], Math.round(14 * (1 - d / 18)))));
  for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; line(t, cx, cy, cx + Math.cos(a) * 34, cy + Math.sin(a) * 34, 4, (x, y, s) => add([96, 102, 114], Math.round(20 * (1 - s) - 8))); }
  disc(t, cx, cy, 0, 9, (x, y, d) => t.px(x, y, d > 6 ? [30, 32, 38] : [180, 186, 198]));
};

const CYAN: RGB = [120, 238, 255], GREEN: RGB = [130, 255, 140], VIOLET: RGB = [200, 140, 255];
const frigate: Paint = (t) => {
  const W = t.w, H = t.h;
  noiseFill(t, [70, 78, 92], 101);
  bevel(t, 0, 0, W - 1, H - 1, 3);
  for (let y = 8; y < H - 14; y += 8) { t.rect(12, y, W - 13, y + 3, [96, 104, 118]); t.rect(12, y + 4, W - 13, y + 6, [44, 48, 58]); t.rect(12, y, W - 13, y, [150, 158, 172]); }
  for (const [x0, x1] of [[22, 88], [104, 170]] as const) {
    t.rect(x0 - 2, 28, x1 + 2, 40, [30, 34, 42]); bevel(t, x0 - 2, 28, x1 + 2, 40, 1, true, 34);
    for (let y = 30; y <= 38; y++) for (let x = x0; x <= x1; x++) t.px(x, y, add([16, 30, 46], Math.round((38 - y) * 1.5)));
    for (let x = x0 + 2; x < x1 - 20; x++) t.px(x, 32, [80, 170, 200]);
  }
  hazard(t, 3, H - 12, W - 4, H - 4, YELLOW, BLACK, 6);
  for (const x0 of [5, W - 8]) for (let y = 10; y < H - 16; y++) if ((y % 10) < 6) for (let i = 0; i < 3; i++) t.glow(x0 + i, y, i === 1 ? CYAN : [40, 170, 215]);
  for (let x = 20; x < W - 20; x += 14) t.glow(x, H - 15, CYAN);
};

const cruiser: Paint = (t) => {
  const W = t.w, H = t.h;
  noiseFill(t, [62, 70, 84], 111);
  for (let y = 12; y < H - 12; y += 24) for (let x = 12; x < W - 12; x += 8) t.rect(x, y, x, y + 2, [50, 56, 68]);
  for (const rx of [40, 88, 154, 202]) { t.rect(rx, 10, rx + 13, H - 11, [88, 96, 110]); bevel(t, rx, 10, rx + 13, H - 11, 2, true, 34); rivetRow(t, rx + 7, 16, rx + 7, H - 16, 12, [160, 166, 180]); }
  t.rect(W / 2 - 3, 8, W / 2 + 2, H - 9, [12, 14, 18]);
  for (let y = 8; y < H - 8; y += 8) { t.rect(W / 2 - 6, y, W / 2 - 4, y + 3, [150, 158, 172]); t.rect(W / 2 + 3, y + 4, W / 2 + 5, y + 7, [150, 158, 172]); }
  bevel(t, 0, 0, W - 1, H - 1, 3);
  hazard(t, 3, 3, W - 4, 10); hazard(t, 3, H - 11, W - 4, H - 4); hazard(t, 3, 11, 10, H - 12); hazard(t, W - 11, 11, W - 4, H - 12);
  for (let x = 24, n = 0; x < W - 22; x += 12, n++) if (Math.abs(x - W / 2) > 8) { t.glow(x, H - 24, n % 2 ? CYAN : GREEN); t.glow(x + 1, H - 24, n % 2 ? CYAN : GREEN); t.glow(x, H - 23, n % 2 ? CYAN : GREEN); t.glow(x + 1, H - 23, n % 2 ? CYAN : GREEN); }
  for (let y = 22; y < H - 26; y += 14) { led(t, W / 2 - 14, y, 2, y % 28 < 14 ? GREEN : CYAN); led(t, W / 2 + 12, y, 2, y % 28 < 14 ? CYAN : GREEN); }
};

const carrier: Paint = (t) => {
  const W = t.w, H = t.h;
  noiseFill(t, [44, 48, 60], 121, 6);
  for (let x = 6; x < W; x += 24) for (let y = 14; y < H - 14; y += 24) { t.shade(x, y, x + 21, y + 21, 0.94); bevel(t, x, y, x + 21, y + 21, 1, false, 14, 0.8); }
  for (let i = 0; i < 6; i++) {
    const cx = W / 2 + (i - 2.5) * 64;
    t.rect(cx - 9, 12, cx + 9, H - 13, [66, 72, 88]); bevel(t, cx - 9, 12, cx + 9, H - 13, 2, true, 32);
    t.rect(cx - 4, 16, cx + 4, H - 17, [50, 55, 70]); bevel(t, cx - 4, 16, cx + 4, H - 17, 1, false, 26, 0.7);
    rivetRow(t, cx - 6, 18, cx - 6, H - 18, 14, [150, 156, 172]); rivetRow(t, cx + 6, 18, cx + 6, H - 18, 14, [150, 156, 172]);
  }
  t.rect(4, 90, W - 5, 102, [30, 33, 42]); bevel(t, 4, 90, W - 5, 102, 1, true, 26);
  for (let i = 0; i < 6; i++) { const cx = W / 2 + (i - 2.5) * 64; for (const dx of [-30, 30]) { t.rect(cx + dx - 6, 88, cx + dx + 6, 104, [110, 118, 134]); bevel(t, cx + dx - 6, 88, cx + dx + 6, 104, 2, true, 36); bolt(t, cx + dx, 96, 2.2, [180, 186, 200]); } }
  t.rect(W / 2 - 1, 12, W / 2, H - 13, [10, 12, 16]);
  chevrons(t, 4, 4, W - 5, 11, YELLOW, BLACK, 6); chevrons(t, 4, H - 12, W - 5, H - 5, YELLOW, BLACK, 6);
  for (let x = 14, n = 0; x < W - 12; x += 12, n++) { const c = n % 2 ? CYAN : VIOLET; for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) t.glow(x + dx, 170 + dy, c); t.glow(x, 22, c); t.glow(x + 1, 22, c); }
};

/** Door-track rim for the thin faces: a groove down the middle and rivets, vertical or horizontal. */
function rim(base: RGB, vertical: boolean, seed: number): Paint {
  return (t) => {
    noiseFill(t, base, seed, 6);
    bevel(t, 0, 0, t.w - 1, t.h - 1, 2);
    if (vertical) {
      t.rect(13, 2, 18, t.h - 3, [16, 18, 24]); t.rect(13, 2, 13, t.h - 3, [8, 9, 12]); t.rect(18, 2, 18, t.h - 3, add(base, 36));
      for (let y = 8; y < t.h; y += 16) { bolt(t, 6, y, 1.8, add(base, 60)); bolt(t, 25, y, 1.8, add(base, 60)); }
    } else {
      t.rect(2, 13, t.w - 3, 18, [16, 18, 24]); t.rect(2, 13, t.w - 3, 13, [8, 9, 12]); t.rect(2, 18, t.w - 3, 18, add(base, 36));
      for (let x = 8; x < t.w; x += 16) { bolt(t, x, 6, 1.8, add(base, 60)); bolt(t, x, 25, 1.8, add(base, 60)); }
    }
  };
}

// ---------- door definitions ----------
type Move = 'Up' | 'Right';
export interface DoorDef {
  localId: string; name: string; description: string; size: [number, number]; move: Move;
  speed: number; openTime: number; mass: number; durability: number; powerToDrill: number;
  recipe: { item: string; qty: number }[]; transparent: boolean; rim: RGB; color: RGB; abbr: string;
  sound: 'aluminium' | 'iron' | 'titanium'; front: Paint;
}

const D = (d: Omit<DoorDef, 'color'> & { color?: RGB }): DoorDef => ({ color: d.rim, ...d });

export function doorDefs(): DoorDef[] {
  return [
    D({ localId: 'duct_hatch_door', name: 'Duct Hatch Door', description: 'Crawlspace hatch for service tunnels.', size: [1, 1], move: 'Up', speed: 3, openTime: 3, mass: 1, durability: 15, powerToDrill: 1,
      recipe: [{ item: 'aluminium_panels', qty: 3 }], transparent: false, rim: [60, 64, 72], abbr: 'drDuct', sound: 'aluminium', front: ductHatch }),
    D({ localId: 'crew_airlock_up_door', name: 'Airlock Door Up', description: 'Narrow pressure door that slides up.', size: [1, 2], move: 'Up', speed: 2.5, openTime: 3, mass: 2, durability: 25, powerToDrill: 2,
      recipe: [{ item: 'aluminium_panels', qty: 4 }, { item: 'glass', qty: 1 }], transparent: false, rim: [150, 160, 172], abbr: 'drAirUp', sound: 'aluminium', front: airlockBase(false) }),
    D({ localId: 'crew_airlock_side_door', name: 'Airlock Door Side', description: 'Narrow pressure door that slides aside.', size: [1, 2], move: 'Right', speed: 2.5, openTime: 3, mass: 2, durability: 25, powerToDrill: 2,
      recipe: [{ item: 'aluminium_panels', qty: 4 }, { item: 'glass', qty: 1 }], transparent: false, rim: [150, 160, 172], abbr: 'drAirSide', sound: 'aluminium', front: airlockBase(true) }),
    D({ localId: 'glass_airlock_door', name: 'Glass Airlock Door', description: 'Armored door you can see through.', size: [2, 2], move: 'Up', speed: 2.4, openTime: 3, mass: 3, durability: 20, powerToDrill: 2,
      recipe: [{ item: 'titanium_panels', qty: 4 }, { item: 'glass', qty: 4 }], transparent: true, rim: [54, 60, 72], color: [110, 190, 215], abbr: 'drGlass', sound: 'titanium', front: glassAirlock }),
    D({ localId: 'guillotine_bulkhead_door', name: 'Bulkhead Door Up', description: 'Heavy corridor door that slides up.', size: [2, 2], move: 'Up', speed: 2.2, openTime: 3, mass: 4, durability: 50, powerToDrill: 2,
      recipe: [{ item: 'iron_panels', qty: 8 }, { item: 'iron_lens', qty: 1 }], transparent: false, rim: [74, 80, 90], abbr: 'drBulk', sound: 'iron', front: bulkhead }),
    D({ localId: 'containment_rad_door', name: 'Containment Door', description: 'Reactor door marked with a warning sign.', size: [2, 2], move: 'Up', speed: 1.8, openTime: 3, mass: 6, durability: 90, powerToDrill: 3,
      recipe: [{ item: 'titanium_panels', qty: 8 }, { item: 'uranium_rods', qty: 2 }], transparent: false, rim: [96, 38, 32], abbr: 'drCont', sound: 'titanium', front: containment }),
    D({ localId: 'cargo_bay_door', name: 'Cargo Bay Door', description: 'Corrugated shutter for storage bays.', size: [3, 2], move: 'Up', speed: 2, openTime: 4, mass: 6, durability: 70, powerToDrill: 2,
      recipe: [{ item: 'iron_panels', qty: 10 }, { item: 'microchip', qty: 1 }], transparent: false, rim: [92, 98, 108], abbr: 'drCargo', sound: 'iron', front: cargoBay }),
    D({ localId: 'ntm_vault_door', name: 'Vault Gear Door', description: 'Forged vault door with a locking wheel.', size: [3, 3], move: 'Up', speed: 1.4, openTime: 4, mass: 18, durability: 180, powerToDrill: 4,
      recipe: [{ item: 'titanium_panels', qty: 16 }, { item: 'obscurium_ingot', qty: 2 }, { item: 'microchip', qty: 2 }], transparent: false, rim: [52, 56, 64], abbr: 'drVault', sound: 'titanium', front: vaultDoor }),
    D({ localId: 'hangar_blast_up_door', name: 'Hangar Blast Door', description: 'Twin leaf shuttlebay door that slides up.', size: [4, 3], move: 'Up', speed: 1.6, openTime: 4, mass: 16, durability: 190, powerToDrill: 3,
      recipe: [{ item: 'titanium_panels', qty: 18 }, { item: 'microchip', qty: 2 }, { item: 'energy_cell', qty: 2 }], transparent: false, rim: [74, 82, 96], abbr: 'drHangUp', sound: 'titanium', front: hangarBlast(CYAN, AMBER) }),
    D({ localId: 'hangar_blast_side_door', name: 'Hangar Slide Door', description: 'Twin leaf shuttlebay door that slides aside.', size: [4, 3], move: 'Right', speed: 1.6, openTime: 4, mass: 16, durability: 190, powerToDrill: 3,
      recipe: [{ item: 'titanium_panels', qty: 18 }, { item: 'microchip', qty: 2 }, { item: 'energy_cell', qty: 2 }], transparent: false, rim: [74, 82, 96], abbr: 'drHangSide', sound: 'titanium', front: hangarBlast(AMBER, CYAN) }),
    D({ localId: 'ntm_silo_hatch_door', name: 'Silo Blast Door', description: 'Monumental round blast door with rams.', size: [5, 5], move: 'Up', speed: 1.2, openTime: 5, mass: 28, durability: 220, powerToDrill: 4,
      recipe: [{ item: 'titanium_panels', qty: 24 }, { item: 'obscurium_ingot', qty: 4 }, { item: 'microchip', qty: 2 }], transparent: false, rim: [58, 62, 70], abbr: 'drSilo', sound: 'titanium', front: silo }),
    D({ localId: 'frigate_hangar_door', name: 'Frigate Bay Door', description: 'Wide bay door with louvers and guide lights.', size: [6, 4], move: 'Up', speed: 1.4, openTime: 5, mass: 32, durability: 220, powerToDrill: 4,
      recipe: [{ item: 'titanium_panels', qty: 24 }, { item: 'microchip', qty: 4 }, { item: 'energy_cell', qty: 4 }], transparent: false, rim: [70, 78, 92], abbr: 'drFrig', sound: 'titanium', front: frigate }),
    D({ localId: 'cruiser_hangar_door', name: 'Cruiser Hangar Door', description: 'Capital bay door with runway lights.', size: [8, 5], move: 'Up', speed: 1.1, openTime: 6, mass: 48, durability: 240, powerToDrill: 4,
      recipe: [{ item: 'titanium_panels', qty: 36 }, { item: 'microchip', qty: 6 }, { item: 'thulium_energy_cell', qty: 4 }], transparent: false, rim: [62, 70, 84], abbr: 'drCruis', sound: 'titanium', front: cruiser }),
    D({ localId: 'carrier_gate_door', name: 'Carrier Gate Door', description: 'Colossal main gate for carriers and bases.', size: [12, 6], move: 'Up', speed: 1, openTime: 8, mass: 80, durability: 255, powerToDrill: 5,
      recipe: [{ item: 'titanium_panels', qty: 48 }, { item: 'obscurium_ingot', qty: 6 }, { item: 'microchip', qty: 8 }, { item: 'thulium_energy_cell', qty: 6 }], transparent: false, rim: [44, 48, 60], abbr: 'drCarrier', sound: 'titanium', front: carrier }),
  ];
}

// ---------- files ----------
const toJsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v, null, 2) + '\n');
const SOUND = { aluminium: ['aluminiumDoorOpen1', 'aluminiumDoorClose1'], iron: ['ironDoorOpen2', 'ironDoorClose2'], titanium: ['titaniumDoorOpen3', 'titaniumDoorClose3'] } as const;

interface DoorTextures {
  front: { name: string; w: number; h: number; on: Uint8Array; off?: Uint8Array; em?: Uint8Array };
  sideV: { name: string; w: number; h: number; on: Uint8Array };
  edgeH: { name: string; w: number; h: number; on: Uint8Array };
}
function renderDoor(d: DoorDef): DoorTextures {
  const [w, h] = d.size;
  const f = new Tex(w * CELL, h * CELL); d.front(f);
  const v = new Tex(CELL, h * CELL); rim(d.rim, true, 5)(v);
  const e = new Tex(w * CELL, CELL); rim(d.rim, false, 6)(e);
  return {
    front: { name: `${d.abbr}Front`, w: f.w, h: f.h, on: png(f.on, f.w, f.h), off: f.glows ? png(f.off, f.w, f.h) : undefined, em: f.glows ? png(f.em, f.w, f.h) : undefined },
    sideV: { name: `${d.abbr}SideV`, w: v.w, h: v.h, on: png(v.on, v.w, v.h) },
    edgeH: { name: `${d.abbr}EdgeH`, w: e.w, h: e.h, on: png(e.on, e.w, e.h) },
  };
}

export function buildDoorsFiles(): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  files['config.json'] = toJsonBytes({
    ModId: DOORS_MOD_ID, ModName: DOORS_FOLDER_NAME,
    Description: 'NTM-style airlocks, guillotine bulkheads, vault doors & capital hangar gates.',
    Author: AUTHOR, Version: '0.1.0', Extends: 'default', Includes: [], ItemsOnStart: [],
  });
  files['icon.png'] = iconPng();
  const defs = doorDefs();
  for (const d of defs) {
    const dir = `Blocks/Doors/${d.localId}`;
    const tex = renderDoor(d);
    files[`${dir}/${tex.front.name}.png`] = tex.front.on;
    if (tex.front.off) files[`${dir}/${tex.front.name}Off.png`] = tex.front.off;
    if (tex.front.em) files[`${dir}/Emissions/${tex.front.name}.png`] = tex.front.em;
    files[`${dir}/${tex.sideV.name}.png`] = tex.sideV.on;
    files[`${dir}/${tex.edgeH.name}.png`] = tex.edgeH.on;
    const multi = d.size[0] > 1 || d.size[1] > 1;
    const json: Record<string, unknown> = { ID: d.localId, Name: d.name, Description: d.description, Type: 'door', Category: 'doors' };
    if (d.transparent) json.IsTransparent = true;
    Object.assign(json, {
      PowerToDrill: d.powerToDrill, Mass: d.mass, Durability: d.durability,
      Door: { MoveDirection: d.move, Speed: d.speed, OpenTime: d.openTime, AutoClose: true, OpenSound: SOUND[d.sound][0], CloseSound: SOUND[d.sound][1] },
    });
    // Single-cell blocks in the vanilla GameSet (weak thruster, torches) leave Size out, so the hatch does too.
    if (multi) { json.Size = { x: d.size[0], y: d.size[1], z: 1 }; json.TextureFit = true; }
    json.FrontDirection = { x: 0, y: 0, z: 1 };
    json.Textures = {
      Active: { Forward: tex.front.name, Back: tex.front.name, Left: tex.sideV.name, Right: tex.sideV.name, Up: tex.edgeH.name, Down: tex.edgeH.name },
      ...(tex.front.off ? { Inactive: { Forward: `${tex.front.name}Off`, Back: `${tex.front.name}Off` } } : {}),
    };
    json.Sounds = { Place: 'placeMetal' };
    files[`${dir}/${d.localId}.json`] = toJsonBytes(json);
    files[`${dir}/blueprint.json`] = toJsonBytes({ Product: { Item: d.localId, Quantity: 1 }, Ingredients: d.recipe.map((r) => ({ Item: r.item, Quantity: r.qty })) });
  }
  files['Blocks/order.json'] = toJsonBytes(defs.map((d) => d.localId));
  return files;
}

function iconPng(): Uint8Array {
  const t = new Tex(128, 128);
  noiseFill(t, [40, 44, 54], 900);
  bevel(t, 0, 0, 127, 127, 4);
  chevrons(t, 6, 6, 121, 16, YELLOW, BLACK, 6);
  chevrons(t, 6, 111, 121, 121, YELLOW, BLACK, 6);
  gear(t, 64, 64, 36);
  return png(t.on, 128, 128);
}

// ---------- Blockport integration ----------
export const DOORS_TEX_ROOT = 'olekkut_doors/';
const texPath = (d: DoorDef, name: string) => `${DOORS_TEX_ROOT}${d.localId}/${name}.png`;

export function doorsGameBlocks(): SpaceboxBlock[] {
  return doorDefs().map((d) => {
    const names = renderNames(d);
    return {
      id: `${DOORS_MOD_ID}:${d.localId}`, localId: d.localId, name: d.name, category: 'BlastDoors', size: [d.size[0], d.size[1], 1] as [number, number, number],
      transparent: d.transparent, type: 'door', color: d.color,
      textures: { Forward: texPath(d, names.front), Side: texPath(d, names.sideV), Up: texPath(d, names.edgeH), Down: texPath(d, names.edgeH) }, file: '',
    };
  });
}
const renderNames = (d: DoorDef) => ({ front: `${d.abbr}Front`, sideV: `${d.abbr}SideV`, edgeH: `${d.abbr}EdgeH` });

/** PNG bytes (Active textures) of the in-app doors, keyed by the paths used in `doorsGameBlocks()`. */
export function doorsTextureBytes(): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const d of doorDefs()) {
    const t = renderDoor(d);
    out.set(texPath(d, t.front.name), t.front.on); out.set(texPath(d, t.sideV.name), t.sideV.on); out.set(texPath(d, t.edgeH.name), t.edgeH.on);
  }
  return out;
}

export function withDoors(gs: GameSet): GameSet {
  if (gs.blocks.some((b) => b.id.startsWith(`${DOORS_MOD_ID}:`))) return gs;
  const blocks = [...gs.blocks, ...doorsGameBlocks()].sort((a, b) => a.category.localeCompare(b.category) || a.localId.localeCompare(b.localId));
  return { ...gs, blocks, byId: new Map(blocks.map((b) => [b.id, b])), categories: [...new Set(blocks.map((b) => b.category))] };
}
