// Procedural 128x128 riveted industrial badge icon for olekkut's MechWorks.
import { encode } from 'fast-png';
import type { RGB } from './gameset';

const S = 128;

const clampByte = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  clampByte(a[0] + (b[0] - a[0]) * t),
  clampByte(a[1] + (b[1] - a[1]) * t),
  clampByte(a[2] + (b[2] - a[2]) * t),
];
const addRgb = (c: RGB, d: number): RGB => [clampByte(c[0] + d), clampByte(c[1] + d), clampByte(c[2] + d)];

function hash(x: number, y: number, seed = 42): number {
  let n = (Math.imul(x + 37, 374761393) + Math.imul(y + 91, 668265263) + Math.imul(seed, 1442695041)) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothRust(x: number, y: number, seed: number): number {
  const n1 = hash(Math.floor(x / 3), Math.floor(y / 3), seed);
  const n2 = hash(x, y, seed + 13);
  return n1 * 0.68 + n2 * 0.32;
}

class IconCanvas {
  readonly data = new Uint8Array(S * S * 4);

  put(x: number, y: number, c: RGB, a = 255): void {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= S || iy >= S || a <= 0) return;
    const i = (iy * S + ix) * 4;
    const prevA = this.data[i + 3]!;
    if (a >= 255 || prevA === 0) {
      this.data[i] = c[0];
      this.data[i + 1] = c[1];
      this.data[i + 2] = c[2];
      this.data[i + 3] = clampByte(a);
      return;
    }
    const f = a / 255;
    const inv = 1 - f;
    this.data[i] = clampByte(this.data[i]! * inv + c[0] * f);
    this.data[i + 1] = clampByte(this.data[i + 1]! * inv + c[1] * f);
    this.data[i + 2] = clampByte(this.data[i + 2]! * inv + c[2] * f);
    this.data[i + 3] = clampByte(Math.min(255, prevA + a * (1 - prevA / 255)));
  }

  rect(x0: number, y0: number, w: number, h: number, c: RGB, a = 255): void {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.put(x, y, c, a);
  }

  disc(cx: number, cy: number, r: number, c: RGB, a = 255): void {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) this.put(x, y, c, a);
      }
    }
  }

  seg(x0: number, y0: number, x1: number, y1: number, r: number, c: RGB, a = 255): void {
    const minX = Math.floor(Math.min(x0, x1) - r - 1), maxX = Math.ceil(Math.max(x0, x1) + r + 1);
    const minY = Math.floor(Math.min(y0, y1) - r - 1), maxY = Math.ceil(Math.max(y0, y1) + r + 1);
    const dx = x1 - x0, dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1;
    const r2 = r * r;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2));
        const px = x0 + t * dx, py = y0 + t * dy;
        if ((x - px) ** 2 + (y - py) ** 2 <= r2) this.put(x, y, c, a);
      }
    }
  }

  cable(pts: readonly [number, number][], core: RGB, glow: RGB): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
      this.seg(x0, y0, x1, y1, 2.2, [10, 12, 16]);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
      this.seg(x0, y0, x1, y1, 1.3, glow);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
      this.seg(x0, y0, x1, y1, 0.55, core);
    }
  }
}

// Mixed-case pixel glyphs (7px row height with true ascenders for lowercase "olekkut's")
const FONT_PLATE: Record<string, string[]> = {
  o: ['0000', '0000', '0110', '1001', '1001', '1001', '0110'],
  l: ['110', '010', '010', '010', '010', '010', '111'],
  e: ['0000', '0000', '0110', '1001', '1111', '1000', '0111'],
  k: ['100', '100', '101', '110', '110', '101', '101'],
  u: ['0000', '0000', '1001', '1001', '1001', '1001', '0111'],
  t: ['010', '010', '111', '010', '010', '010', '011'],
  "'": ['1', '1', '0', '0', '0', '0', '0'],
  s: ['0000', '0000', '0111', '1000', '0110', '0001', '1110'],
  '3': ['1110', '0001', '0110', '0001', '1110'],
  D: ['1110', '1001', '1001', '1001', '1110'],
  M: ['10001', '11011', '10101', '10001', '10001'],
  A: ['0110', '1001', '1111', '1001', '1001'],
  C: ['0111', '1000', '1000', '1000', '0111'],
  H: ['1001', '1001', '1111', '1001', '1001'],
  I: ['111', '010', '010', '010', '111'],
  N: ['1001', '1101', '1011', '1001', '1001'],
  E: ['1111', '1000', '1110', '1000', '1111'],
  S: ['0111', '1000', '0110', '0001', '1110'],
  ' ': ['00', '00', '00', '00', '00'],
};

function drawBitmapText(cv: IconCanvas, text: string, cx: number, y0: number, col: RGB, shadow?: RGB): void {
  let totalW = 0;
  for (let i = 0; i < text.length; i++) {
    const g = FONT_PLATE[text[i]!] ?? FONT_PLATE[' ']!;
    totalW += g[0]!.length + (i + 1 < text.length ? 1 : 0);
  }
  let x = Math.round(cx - totalW / 2);
  for (const ch of text) {
    const g = FONT_PLATE[ch] ?? FONT_PLATE[' ']!;
    for (let r = 0; r < g.length; r++) {
      const row = g[r]!;
      for (let c = 0; c < row.length; c++) {
        if (row[c] === '1') {
          if (shadow) cv.put(x + c, y0 + r + 1, shadow);
          cv.put(x + c, y0 + r, col);
        }
      }
    }
    x += g[0]!.length + 1;
  }
}

type BoxPart = readonly [number, number, number, number]; // [x0, y0, x1, y1] inclusive integer box
type SegPart = readonly [number, number, number, number]; // [x0, y0, x1, y1] diagonal line
interface BlockGlyphSpec {
  w: number;
  h: number;
  boxes: readonly BoxPart[];
  segs: readonly SegPart[];
  rivets: readonly [number, number][];
}

// Blocky industrial stencil glyphs with flat horizontal/vertical stem caps + chamfered outer corners
const TITLE_GLYPHS: Record<string, BlockGlyphSpec> = {
  M: {
    w: 15, h: 19,
    boxes: [[0, 0, 3, 18], [11, 0, 14, 18]],
    segs: [[2.5, 1.5, 7.5, 11], [12.5, 1.5, 7.5, 11]],
    rivets: [[1, 2], [1, 15], [13, 2], [13, 15]],
  },
  E: {
    w: 11, h: 19,
    boxes: [[0, 0, 3, 18], [0, 0, 10, 3], [0, 8, 8, 10], [0, 15, 10, 18]],
    segs: [],
    rivets: [[1, 2], [1, 16], [8, 1], [8, 16]],
  },
  C: {
    w: 11, h: 19,
    boxes: [[2, 0, 9, 3], [0, 2, 3, 16], [2, 15, 9, 18], [7, 2, 10, 5], [7, 13, 10, 16]],
    segs: [],
    rivets: [[1, 4], [1, 14], [8, 3], [8, 15]],
  },
  H: {
    w: 11, h: 19,
    boxes: [[0, 0, 3, 18], [7, 0, 10, 18], [0, 8, 10, 11]],
    segs: [],
    rivets: [[1, 2], [1, 16], [9, 2], [9, 16]],
  },
  W: {
    w: 15, h: 17,
    boxes: [[0, 0, 3, 14], [11, 0, 14, 14], [6, 5, 8, 12]],
    segs: [[2, 13, 6.5, 6], [13, 13, 8.5, 6], [1.5, 11, 4, 15.5], [13.5, 11, 11, 15.5]],
    rivets: [[1, 2], [13, 2], [7, 7]],
  },
  O: {
    w: 11, h: 17,
    boxes: [[2, 0, 8, 3], [2, 14, 8, 16], [0, 2, 3, 14], [7, 2, 10, 14]],
    segs: [],
    rivets: [[1, 4], [1, 12], [9, 4], [9, 12]],
  },
  R: {
    w: 11, h: 17,
    boxes: [[0, 0, 3, 16], [0, 0, 8, 3], [7, 2, 10, 7], [0, 7, 8, 9]],
    segs: [[5.5, 9.2, 9.2, 15.6]],
    rivets: [[1, 2], [1, 14], [8, 4], [9, 15]],
  },
  K: {
    w: 11, h: 17,
    boxes: [[0, 0, 3, 16]],
    segs: [[9, 1.4, 2.5, 8.4], [3.5, 8.0, 9.2, 15.6]],
    rivets: [[1, 2], [1, 14], [8, 2], [8, 14]],
  },
  S: {
    w: 11, h: 17,
    boxes: [[2, 0, 9, 3], [0, 2, 3, 7], [2, 7, 8, 9], [7, 9, 10, 14], [1, 14, 8, 16], [7, 2, 10, 4], [0, 12, 3, 14]],
    segs: [],
    rivets: [[2, 1], [8, 14], [1, 5], [9, 11]],
  },
};

function pointSegDist2(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0, dy = y1 - y0;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2));
  return (px - (x0 + t * dx)) ** 2 + (py - (y0 + t * dy)) ** 2;
}

function drawRivetedWord(cv: IconCanvas, word: string, cx: number, y0: number, gap: number, segR: number): void {
  const glyphs = [...word].map((ch) => TITLE_GLYPHS[ch]!);
  const totalW = glyphs.reduce((s, g) => s + g.w, 0) + gap * (glyphs.length - 1);
  const startX = Math.round(cx - totalW / 2);
  const h = glyphs[0]!.h;

  const pad = 3;
  const bw = totalW + pad * 2, bh = h + pad * 2;
  const face = new Uint8Array(bw * bh);
  let curX = pad;
  for (const g of glyphs) {
    for (const [bx0, by0, bx1, by1] of g.boxes) {
      for (let ly = by0; ly <= by1; ly++) {
        for (let lx = bx0; lx <= bx1; lx++) face[(ly + pad) * bw + (curX + lx)] = 1;
      }
    }
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const lx = x - curX, ly = y - pad;
        if (lx < -1 || ly < 0 || lx > g.w + 1 || ly >= g.h) continue;
        for (const [sx0, sy0, sx1, sy1] of g.segs) {
          if (pointSegDist2(lx, ly, sx0, sy0, sx1, sy1) <= segR * segR) {
            face[y * bw + x] = 1;
            break;
          }
        }
      }
    }
    curX += g.w + gap;
  }

  const isFace = (x: number, y: number) => x >= 0 && y >= 0 && x < bw && y < bh && face[y * bw + x] === 1;
  // Pass 1: hard 1px black contour around extrude & front face
  for (let y = -1; y < bh + 4; y++) {
    for (let x = -1; x < bw + 3; x++) {
      const hitExt = isFace(x, y) || isFace(x, y - 1) || isFace(x - 1, y - 2) || isFace(x, y - 2) || isFace(x - 1, y - 3);
      if (hitExt) continue;
      let adj = false;
      for (let oy = -1; oy <= 1 && !adj; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const tx = x + ox, ty = y + oy;
          if (isFace(tx, ty) || isFace(tx - 1, ty - 2) || isFace(tx, ty - 2) || isFace(tx - 1, ty - 3)) {
            adj = true;
            break;
          }
        }
      }
      if (adj) cv.put(startX - pad + x, y0 - pad + y, [10, 12, 16]);
    }
  }

  // Pass 2: 3D rusted bronze/orange extrusion depth
  for (let y = 0; y < bh + 3; y++) {
    for (let x = 0; x < bw + 2; x++) {
      if (isFace(x, y)) continue;
      const d3 = isFace(x - 1, y - 3) || isFace(x, y - 3);
      const d2 = isFace(x - 1, y - 2) || isFace(x, y - 2);
      const d1 = isFace(x, y - 1);
      if (d1 || d2 || d3) {
        const col: RGB = d1 ? [202, 108, 44] : d2 ? [152, 74, 28] : [88, 38, 16];
        cv.put(startX - pad + x, y0 - pad + y, col);
      }
    }
  }

  // Pass 3: brushed steel gradient front + fine dithered rust + molten bottom glow
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (!isFace(x, y)) continue;
      const ly = (y - pad) / Math.max(1, h - 1);
      const gx = startX - pad + x, gy = y0 - pad + y;
      const topRim = !isFace(x, y - 1);
      const botRim = !isFace(x, y + 1);
      const leftRim = !isFace(x - 1, y);
      const rightRim = !isFace(x + 1, y);

      let col = mixRgb([188, 198, 212], [88, 94, 104], ly);
      col = addRgb(col, (hash(gx, gy, 19) - 0.5) * 14);
      if (ly > 0.65) col = mixRgb(col, [220, 124, 52], (ly - 0.65) * 1.15);
      const rust = smoothRust(gx, gy, 77);
      if (rust > 0.80) col = mixRgb(col, [128, 62, 28], (rust - 0.80) * 3.0);
      if (topRim) col = mixRgb(col, [238, 244, 250], 0.55);
      else if (leftRim) col = mixRgb(col, [218, 226, 236], 0.30);
      if (botRim) col = [238, 148, 56];
      else if (rightRim) col = addRgb(col, -26);

      cv.put(gx, gy, col);
    }
  }

  // Pass 4: subtle plate rivets inside each glyph stem
  let rxOff = startX;
  for (const g of glyphs) {
    for (const [rx, ry] of g.rivets) {
      cv.put(rxOff + rx, y0 + ry, [46, 50, 58]);
    }
    rxOff += g.w + gap;
  }
}

function drawGearCrown(cv: IconCanvas): void {
  const cx = 64, cy = 16;
  for (let y = 0; y <= 22; y++) {
    for (let x = 44; x <= 84; x++) {
      const dx = x - cx, dy = y - cy;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const tooth = Math.cos(ang * 10) > 0.2 ? 15.6 : 12;
      if (r <= tooth + 1.1 && r >= 4) {
        if (r > tooth) {
          cv.put(x, y, [10, 12, 16]);
        } else if (r < 6) {
          cv.put(x, y, [38, 42, 48]);
        } else {
          let c: RGB = dx + dy < 0 ? [156, 164, 176] : [92, 98, 108];
          if (Math.abs(r - 9.8) < 1) c = [60, 64, 72];
          const rust = smoothRust(x, y, 55);
          if (rust > 0.78) c = mixRgb(c, [132, 64, 28], (rust - 0.78) * 3.0);
          cv.put(x, y, c);
        }
      }
    }
  }
}

function drawIsoCube(cv: IconCanvas, cx: number, cy: number): void {
  const pts: [number, number][] = [
    [cx, cy - 11], [cx + 10, cy - 6], [cx + 10, cy + 5],
    [cx, cy + 10], [cx - 10, cy + 5], [cx - 10, cy - 6], [cx, cy - 1],
  ];
  const edges: [number, number][] = [
    [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0],
    [5, 6], [1, 6], [6, 3],
    [0, 3], [5, 2], [1, 4],
  ];
  for (let y = cy - 11; y <= cy + 10; y++) {
    for (let x = cx - 10; x <= cx + 10; x++) {
      const dx = Math.abs(x - cx), dy = y - cy;
      if (dx <= 10 && dy >= -11 + dx * 0.5 && dy <= 10 - dx * 0.5) {
        cv.put(x, y, [22, 26, 34], 225);
      }
    }
  }
  for (const [a, b] of edges.slice(9)) {
    cv.seg(pts[a]![0], pts[a]![1], pts[b]![0], pts[b]![1], 0.9, [66, 74, 86]);
  }
  for (const [a, b] of edges.slice(0, 9)) {
    cv.seg(pts[a]![0], pts[a]![1], pts[b]![0], pts[b]![1], 1.7, [10, 12, 16]);
  }
  for (const [a, b] of edges.slice(0, 9)) {
    cv.seg(pts[a]![0], pts[a]![1], pts[b]![0], pts[b]![1], 0.9, [174, 184, 198]);
  }
  for (const [px, py] of pts) {
    cv.disc(px, py, 1.3, [220, 228, 238]);
  }
}

/** Builds a 128x128 transparent-backed riveted industrial badge icon for olekkut's MechWorks. */
export function mechworksIconPng(): Uint8Array {
  const cv = new IconCanvas();

  // Top-center cogwheel + top-left heavy truss girder integrated onto upper frame rail
  drawGearCrown(cv);
  cv.rect(17, 7, 30, 7, [10, 12, 16]);
  cv.rect(18, 8, 28, 5, [30, 34, 42]);
  cv.rect(18, 8, 28, 2, [144, 152, 164]);
  for (let x = 20; x <= 44; x += 6) {
    cv.seg(x, 13, x + 3, 9, 0.75, [118, 126, 138]);
    cv.seg(x + 3, 9, x + 5, 13, 0.75, [92, 98, 108]);
  }

  // Heavy chamfered industrial steel frame + diamond perforated inner grate
  const fL = 8, fT = 13, fR = 119, fB = 113;
  for (let y = fT - 1; y <= fB + 1; y++) {
    for (let x = fL - 1; x <= fR + 1; x++) {
      const m = Math.min(x - fL, fR - x) + Math.min(y - fT, fB - y);
      if (m < 4) {
        if (m >= 2) cv.put(x, y, [10, 12, 16]);
        continue;
      }
      const edge = x === fL || x === fR || y === fT || y === fB || m === 4;
      const inFrame = x < fL + 8 || x > fR - 8 || y < fT + 8 || y > fB - 8;
      if (edge) {
        cv.put(x, y, [10, 12, 16]);
      } else if (inFrame) {
        const corner = (x < fL + 15 || x > fR - 15) && (y < fT + 15 || y > fB - 15);
        let c: RGB = corner ? [132, 140, 152] : [98, 106, 118];
        if (y === fT + 1 || x === fL + 1) c = addRgb(c, 34);
        if (y === fB - 1 || x === fR - 1) c = addRgb(c, -26);
        const rust = smoothRust(x, y, 31);
        if (rust > 0.80) c = mixRgb(c, [136, 66, 30], (rust - 0.80) * 3.1);
        c = addRgb(c, (hash(x, y, 7) - 0.5) * 12);
        cv.put(x, y, c);
      } else {
        const innerBevel = x === fL + 8 || x === fR - 8 || y === fT + 8 || y === fB - 8;
        if (innerBevel) {
          cv.put(x, y, [12, 14, 18]);
        } else {
          const wire = (x + y) % 5 === 0 || (x - y + 256) % 5 === 0;
          const distCenter = Math.hypot(x - 64, y - 62) / 62;
          const base = mixRgb([30, 34, 42], [14, 16, 20], Math.min(1, distCenter * 0.85));
          cv.put(x, y, wire ? addRgb(base, 14) : addRgb(base, -8));
        }
      }
    }
  }

  // Frame rivets & diagnostic LED arrays
  for (const [bx, by] of [
    [fL + 4, fT + 4], [fR - 4, fT + 4], [fL + 4, fB - 4], [fR - 4, fB - 4],
    [fL + 11, fT + 4], [fR - 11, fT + 4], [fL + 11, fB - 4], [fR - 11, fB - 4],
    [fL + 4, fT + 11], [fR - 4, fT + 11], [fL + 4, fB - 11], [fR - 4, fB - 11],
  ] as const) {
    cv.put(bx, by, [48, 52, 60]);
    cv.put(bx - 1, by - 1, [172, 180, 190], 180);
  }
  cv.rect(97, 15, 3, 3, [238, 52, 52]);
  cv.rect(102, 15, 3, 3, [58, 224, 96]);
  cv.rect(114, 62, 3, 6, [66, 228, 108]);
  cv.rect(114, 70, 3, 6, [54, 184, 246]);
  cv.rect(96, 107, 2, 2, [58, 224, 96]);
  cv.rect(100, 107, 2, 2, [238, 52, 52]);
  cv.rect(104, 107, 2, 2, [54, 184, 246]);

  // Frame-to-frame power cables & copper conduits snaking cleanly behind plaques
  cv.cable([[16, 44], [21, 27], [35, 22]], [142, 234, 255], [46, 162, 246]);
  cv.cable([[16, 56], [24, 34], [38, 25]], [238, 156, 86], [198, 96, 44]);
  cv.cable([[82, 21], [95, 24], [105, 19]], [142, 234, 255], [46, 162, 246]);
  cv.cable([[80, 26], [92, 27], [112, 30]], [148, 255, 134], [48, 208, 72]);
  cv.cable([[16, 98], [22, 106], [35, 106]], [88, 246, 114], [40, 184, 64]);
  cv.cable([[82, 106], [94, 106], [111, 98]], [242, 92, 72], [186, 44, 36]);

  // Top "olekkut's" riveted nameplate badge with true mixed-case typography
  const pX = 34, pY = 12, pW = 60, pH = 15;
  cv.rect(pX - 1, pY - 1, pW + 2, pH + 2, [10, 12, 16]);
  cv.rect(pX, pY, pW, pH, [94, 100, 110]);
  cv.rect(pX, pY, pW, 1, [192, 200, 210]);
  cv.rect(pX, pY + pH - 1, pW, 1, [52, 56, 64]);
  cv.rect(pX + 2, pY + 2, pW - 4, pH - 4, [70, 74, 84]);
  for (const [rx, ry] of [[pX + 2, pY + 2], [pX + pW - 3, pY + 2], [pX + 2, pY + pH - 3], [pX + pW - 3, pY + pH - 3]] as const) {
    cv.put(rx, ry, [40, 44, 50]);
  }
  drawBitmapText(cv, "olekkut's", 64, pY + 4, [252, 152, 48], [26, 18, 12]);

  // Bottom caution hazard banner + crisp dark lettering "3D MACHINES" with wide clean yellow field
  const banY0 = 86, banY1 = 104, banX0 = 21, banX1 = 106;
  for (let x = banX0 - 1; x <= banX1 + 1; x++) {
    const curve = Math.floor(((x - 64) / 43) ** 2 * 1.4);
    for (let y = banY0 - curve - 1; y <= banY1 - curve + 1; y++) {
      const border = x < banX0 || x > banX1 || y === banY0 - curve - 1 || y === banY1 - curve + 1;
      if (border) {
        cv.put(x, y, [10, 12, 16]);
      } else {
        const edgeBand = x < banX0 + 11 || x > banX1 - 11 || y <= banY0 - curve + 1 || y >= banY1 - curve - 1;
        const stripe = edgeBand && ((x + y) % 8 < 4);
        let c: RGB = stripe ? [26, 28, 32] : [244, 198, 36];
        if (!stripe && y <= banY0 - curve + 2) c = mixRgb(c, [255, 232, 122], 0.45);
        if (!stripe) {
          const rust = smoothRust(x, y, 91);
          if (rust > 0.86) c = mixRgb(c, [148, 86, 24], 0.45);
        }
        cv.put(x, y, c);
      }
    }
  }
  drawBitmapText(cv, '3D MACHINES', 64, 92, [20, 20, 24], [250, 218, 96]);

  // Articulated welding arm (bottom-left) + isometric exoskeleton cube (top-right) + reactor core vial (bot-right)
  cv.seg(15, 91, 18, 76, 2.2, [10, 12, 16]);
  cv.seg(18, 76, 16, 61, 2.0, [10, 12, 16]);
  cv.seg(16, 61, 27, 50, 1.6, [10, 12, 16]);
  cv.seg(15, 91, 18, 76, 1.3, [142, 150, 162]);
  cv.seg(18, 76, 16, 61, 1.2, [170, 178, 190]);
  cv.seg(16, 61, 27, 50, 0.85, [212, 146, 78]);
  cv.disc(18, 76, 2.0, [82, 88, 98]);
  cv.disc(16, 61, 1.8, [202, 134, 64]);

  drawIsoCube(cv, 106, 36);

  // Compact glowing reactor cylinder (bottom-right) nestled cleanly against inner frame corner
  cv.rect(98, 77, 11, 20, [10, 12, 16]);
  cv.rect(99, 78, 9, 3, [138, 146, 158]);
  cv.rect(99, 93, 9, 3, [126, 134, 144]);
  cv.rect(99, 81, 9, 12, [64, 92, 102]);
  cv.rect(101, 82, 5, 10, [248, 148, 34]);
  cv.rect(102, 84, 3, 6, [255, 244, 162]);
  for (let s = 0; s < 14; s++) {
    const sx = 103 + Math.sin(s * 0.9) * 2.5;
    const sy = 75 - s * 1.1;
    cv.put(sx, sy, [176, 184, 194], Math.max(0, 115 - s * 8));
  }

  // Hero beveled riveted steel headline ("MECH" / "WORKS")
  drawRivetedWord(cv, 'MECH', 63, 33, 3, 1.7);
  drawRivetedWord(cv, 'WORKS', 63, 57, 2, 1.55);

  // Welding arc & spark spray at torch contact on left stem of M
  const sx0 = 28, sy0 = 50;
  cv.disc(sx0, sy0, 2.1, [255, 250, 206]);
  cv.disc(sx0, sy0, 1.1, [255, 255, 255]);
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * Math.PI * 2 + hash(k, 1, 9) * 0.35;
    const d = 3 + hash(k, 2, 9) * 8.5;
    const col: RGB = k % 2 === 0 ? [255, 232, 108] : [255, 154, 46];
    cv.put(sx0 + Math.cos(a) * d, sy0 + Math.sin(a) * d, col);
  }

  return encode({ width: S, height: S, data: cv.data, channels: 4, depth: 8 });
}
