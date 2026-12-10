// Pure TypeScript Pixel-Art Drawing & Texture Manipulation Engine.
// Zero DOM / Three.js imports so Vitest runs cleanly in Node.
import {
  dimGlowColor,
  readPixel,
  type RGBA,
  type StudioTexture,
  type TextureLayer,
  type UVRectPx,
} from './model-studio';

export type PixelTool =
  | 'brush'
  | 'glow'
  | 'eraser'
  | 'fill'
  | 'line'
  | 'rect'
  | 'circle'
  | 'shade'
  | 'noise'
  | 'eyedropper'
  | 'shift';

export type SymmetryMode = 'off' | 'h' | 'v' | 'quad';
export type BrushShape = 'square' | 'circle';

export interface PixelPaintOpts {
  tool: PixelTool;
  color: RGBA;
  size: number;
  shape?: BrushShape;
  /** Blend opacity in 0..1 (default 1). */
  opacity?: number;
  /** Tool strength in 0..1 for Shade and Noise brushes (default 0.25). */
  strength?: number;
  shadeDir?: 'lighten' | 'darken';
  fillShapes?: boolean;
  lockAlpha?: boolean;
  symmetry?: SymmetryMode;
  symmetryBounds?: UVRectPx;
  /** Optional clipping rectangle [x0, y0, x1, y1] in top-down pixels. */
  clipRect?: UVRectPx;
  layer: TextureLayer;
  eraseAllLayers?: boolean;
  /** Color similarity tolerance 0..255 for bucket fill (default 0). */
  tolerance?: number;
  seed?: number;
}

const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);

/** Converts 8-bit RGB [0..255] to [hue 0..360, sat 0..1, val 0..1]. */
export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rf = clamp(r, 0, 255) / 255;
  const gf = clamp(g, 0, 255) / 255;
  const bf = clamp(b, 0, 255) / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  const s = max <= 1e-6 ? 0 : d / max;
  return [h, s, max];
}

/** Converts [hue 0..360, sat 0..1, val 0..1] to 8-bit RGB [0..255]. */
export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const val = clamp(v, 0, 1);
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  let rf = 0, gf = 0, bf = 0;
  if (hue < 60) [rf, gf, bf] = [c, x, 0];
  else if (hue < 120) [rf, gf, bf] = [x, c, 0];
  else if (hue < 180) [rf, gf, bf] = [0, c, x];
  else if (hue < 240) [rf, gf, bf] = [0, x, c];
  else if (hue < 300) [rf, gf, bf] = [x, 0, c];
  else [rf, gf, bf] = [c, 0, x];
  return [
    Math.round((rf + m) * 255),
    Math.round((gf + m) * 255),
    Math.round((bf + m) * 255),
  ];
}

/** Extracts up to `maxColors` hex colors present in `rgba`, sorted most-frequent first. */
/**
 * Most frequent colours of a texture. Colours closer than `minDistance` (RGB distance) to a
 * more frequent one are left out, so near-identical shades from noise or dithering do not
 * fill the swatch list with look-alikes.
 */
export function extractTexturePalette(rgba: Uint8Array, maxColors = 24, minDistance = 12, maxSamples = 65536): string[] {
  const counts = new Map<number, number>();
  // Textures over 256x256 are sampled, so a 2048 px texture costs about as much as a 256 px one. The step is odd, so
  // on power-of-two widths it walks across the columns instead of reading the same ones on every row.
  const pixels = rgba.length >> 2;
  const step = pixels > maxSamples ? (Math.ceil(pixels / maxSamples) | 1) * 4 : 4;
  for (let i = 0; i + 3 < rgba.length; i += step) {
    if (rgba[i + 3]! <= 10) continue;
    const key = (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const limit = Math.max(1, maxColors);
  const minSq = minDistance * minDistance;
  const kept: number[] = [];
  for (const [key] of Array.from(counts.entries()).sort((a, b) => b[1] - a[1])) {
    const r = key >> 16, g = (key >> 8) & 255, b = key & 255;
    const near = kept.some((k) => {
      const dr = (k >> 16) - r, dg = ((k >> 8) & 255) - g, db = (k & 255) - b;
      return dr * dr + dg * dg + db * db < minSq;
    });
    if (near) continue;
    kept.push(key);
    if (kept.length >= limit) break;
  }
  return kept.map((k) => '#' + k.toString(16).padStart(6, '0'));
}

/** Shifts Hue/Saturation/Value across all non-transparent pixels in a copy of `rgba`. */
export function recolorRgba(
  rgba: Uint8Array,
  hueShiftDeg: number,
  satDelta: number,
  valDelta: number,
): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a === 0) continue;
    const [h, s, v] = rgbToHsv(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!);
    const [nr, ng, nb] = hsvToRgb(h + hueShiftDeg, s + satDelta, v + valDelta);
    out[i] = nr;
    out[i + 1] = ng;
    out[i + 2] = nb;
    out[i + 3] = a;
  }
  return out;
}

/** Integer clipping bounds `[x0, y0, x1, y1]` (x0/y0 inclusive, x1/y1 exclusive). */
function resolveClipBounds(texW: number, texH: number, clipRect?: UVRectPx): [number, number, number, number] {
  if (!clipRect) return [0, 0, texW, texH];
  const x0 = clamp(Math.floor(Math.min(clipRect[0], clipRect[2])), 0, texW);
  const y0 = clamp(Math.floor(Math.min(clipRect[1], clipRect[3])), 0, texH);
  const x1 = clamp(Math.ceil(Math.max(clipRect[0], clipRect[2])), x0, texW);
  const y1 = clamp(Math.ceil(Math.max(clipRect[1], clipRect[3])), y0, texH);
  return [x0, y0, x1, y1];
}

/** Expands `(x, y)` inside `bounds` under symmetry mode `mode` (deduplicated). */
export function expandSymmetry(x: number, y: number, bounds: UVRectPx, mode: SymmetryMode): Array<[number, number]> {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (mode === 'off') return [[ix, iy]];
  const bx0 = Math.floor(Math.min(bounds[0], bounds[2]));
  const by0 = Math.floor(Math.min(bounds[1], bounds[3]));
  const bx1 = Math.ceil(Math.max(bounds[0], bounds[2])) - 1;
  const by1 = Math.ceil(Math.max(bounds[1], bounds[3])) - 1;
  const mx = bx0 + bx1 - ix;
  const my = by0 + by1 - iy;
  const pts: Array<[number, number]> = [[ix, iy]];
  const pushUnique = (px: number, py: number) => {
    if (!pts.some(([ax, ay]) => ax === px && ay === py)) pts.push([px, py]);
  };
  if (mode === 'h' || mode === 'quad') pushUnique(mx, iy);
  if (mode === 'v' || mode === 'quad') pushUnique(ix, my);
  if (mode === 'quad') pushUnique(mx, my);
  return pts;
}

/** Bresenham integer pixel coordinates along the line `(x0, y0) -> (x1, y1)`. */
export function rasterizeLine(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  let cx = Math.floor(x0), cy = Math.floor(y0);
  const tx = Math.floor(x1), ty = Math.floor(y1);
  const dx = Math.abs(tx - cx), sx = cx < tx ? 1 : -1;
  const dy = -Math.abs(ty - cy), sy = cy < ty ? 1 : -1;
  let err = dx + dy;
  const pts: Array<[number, number]> = [];
  for (;;) {
    pts.push([cx, cy]);
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; cx += sx; }
    if (e2 <= dx) { err += dx; cy += sy; }
  }
  return pts;
}

/** Integer pixel coordinates for a filled or outlined rectangle. */
export function rasterizeRect(x0: number, y0: number, x1: number, y1: number, filled: boolean): Array<[number, number]> {
  const lx = Math.min(Math.floor(x0), Math.floor(x1));
  const rx = Math.max(Math.floor(x0), Math.floor(x1));
  const ty = Math.min(Math.floor(y0), Math.floor(y1));
  const by = Math.max(Math.floor(y0), Math.floor(y1));
  const pts: Array<[number, number]> = [];
  for (let y = ty; y <= by; y++) {
    for (let x = lx; x <= rx; x++) {
      if (filled || x === lx || x === rx || y === ty || y === by) pts.push([x, y]);
    }
  }
  return pts;
}

/** Integer pixel coordinates for a filled or outlined ellipse inside box `(x0, y0)..(x1, y1)`. */
export function rasterizeEllipse(x0: number, y0: number, x1: number, y1: number, filled: boolean): Array<[number, number]> {
  const lx = Math.min(Math.floor(x0), Math.floor(x1));
  const rx = Math.max(Math.floor(x0), Math.floor(x1));
  const ty = Math.min(Math.floor(y0), Math.floor(y1));
  const by = Math.max(Math.floor(y0), Math.floor(y1));
  const w = rx - lx + 1;
  const h = by - ty + 1;
  if (w <= 2 || h <= 2) return rasterizeRect(lx, ty, rx, by, true);
  const cx = (lx + rx) * 0.5;
  const cy = (ty + by) * 0.5;
  const a = w * 0.5;
  const b = h * 0.5;
  const inside = (x: number, y: number) => {
    const nx = (x - cx) / a;
    const ny = (y - cy) / b;
    return nx * nx + ny * ny <= 1.0001;
  };
  const pts: Array<[number, number]> = [];
  for (let y = ty; y <= by; y++) {
    for (let x = lx; x <= rx; x++) {
      if (!inside(x, y)) continue;
      if (
        filled ||
        !inside(x - 1, y) ||
        !inside(x + 1, y) ||
        !inside(x, y - 1) ||
        !inside(x, y + 1)
      ) {
        pts.push([x, y]);
      }
    }
  }
  return pts;
}

/** Computes preview pixels for `line` / `rect` / `circle` under symmetry & clip bounds. */
export function previewShapePixels(
  tool: 'line' | 'rect' | 'circle',
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: Pick<PixelPaintOpts, 'fillShapes' | 'symmetry' | 'symmetryBounds' | 'clipRect'> = {},
): Array<[number, number]> {
  const base =
    tool === 'line'
      ? rasterizeLine(x0, y0, x1, y1)
      : tool === 'rect'
      ? rasterizeRect(x0, y0, x1, y1, Boolean(opts.fillShapes))
      : rasterizeEllipse(x0, y0, x1, y1, Boolean(opts.fillShapes));
  const sym = opts.symmetry ?? 'off';
  const bounds: UVRectPx = opts.symmetryBounds ?? opts.clipRect ?? [
    Math.min(x0, x1),
    Math.min(y0, y1),
    Math.max(x0, x1) + 1,
    Math.max(y0, y1) + 1,
  ];
  const clip = opts.clipRect ? resolveClipBounds(1e9, 1e9, opts.clipRect) : null;
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const [bx, by] of base) {
    for (const [px, py] of expandSymmetry(bx, by, bounds, sym)) {
      if (clip && (px < clip[0] || px >= clip[2] || py < clip[1] || py >= clip[3])) continue;
      const k = `${px},${py}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push([px, py]);
    }
  }
  return out;
}

const noiseHash = (x: number, y: number, seed: number): number => {
  let h = ((x * 374761393) ^ (y * 668265263) ^ (seed * 1442695041)) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function blendSourceOver(buf: Uint8Array, i: number, src: RGBA, lockAlpha: boolean): void {
  const da = buf[i + 3]!;
  if (lockAlpha && da === 0) return;
  const sa = src[3] / 255;
  if (sa <= 0) return;
  if (lockAlpha) {
    buf[i] = clamp(Math.round(buf[i]! * (1 - sa) + src[0] * sa), 0, 255);
    buf[i + 1] = clamp(Math.round(buf[i + 1]! * (1 - sa) + src[1] * sa), 0, 255);
    buf[i + 2] = clamp(Math.round(buf[i + 2]! * (1 - sa) + src[2] * sa), 0, 255);
    buf[i + 3] = da;
    return;
  }
  if (sa >= 0.999) {
    buf[i] = clamp(Math.round(src[0]), 0, 255);
    buf[i + 1] = clamp(Math.round(src[1]), 0, 255);
    buf[i + 2] = clamp(Math.round(src[2]), 0, 255);
    buf[i + 3] = 255;
    return;
  }
  const daf = da / 255;
  const outA = sa + daf * (1 - sa);
  if (outA <= 1e-6) {
    buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0;
    return;
  }
  buf[i] = clamp(Math.round((src[0] * sa + buf[i]! * daf * (1 - sa)) / outA), 0, 255);
  buf[i + 1] = clamp(Math.round((src[1] * sa + buf[i + 1]! * daf * (1 - sa)) / outA), 0, 255);
  buf[i + 2] = clamp(Math.round((src[2] * sa + buf[i + 2]! * daf * (1 - sa)) / outA), 0, 255);
  buf[i + 3] = clamp(Math.round(outA * 255), 0, 255);
}

function eraseAtPixel(tex: StudioTexture, x: number, y: number, opts: PixelPaintOpts): void {
  const op = clamp(opts.opacity ?? 1, 0, 1);
  if (op <= 0) return;
  const layers: TextureLayer[] = opts.eraseAllLayers !== false ? ['on', 'off', 'em'] : [opts.layer];
  const i = (y * tex.width + x) * 4;
  for (const l of layers) {
    const buf = tex[l];
    if (op >= 0.999) {
      buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0;
    } else {
      const nextA = clamp(Math.round(buf[i + 3]! * (1 - op)), 0, 255);
      buf[i + 3] = nextA;
      if (nextA === 0) buf[i] = buf[i + 1] = buf[i + 2] = 0;
    }
  }
}

function applySinglePixel(
  tex: StudioTexture,
  x: number,
  y: number,
  opts: PixelPaintOpts,
  visited?: Set<number>,
): void {
  if (x < 0 || y < 0 || x >= tex.width || y >= tex.height) return;
  const op = clamp(opts.opacity ?? 1, 0, 1);
  const flat = y * tex.width + x;
  if (
    visited &&
    (opts.tool === 'shade' || opts.tool === 'noise' || ((opts.tool === 'brush' || opts.tool === 'glow') && op < 0.999))
  ) {
    if (visited.has(flat)) return;
    visited.add(flat);
  }
  const lockAlpha = Boolean(opts.lockAlpha);
  const idx = flat * 4;

  if (opts.tool === 'eraser') {
    eraseAtPixel(tex, x, y, opts);
    return;
  }

  if (opts.tool === 'glow') {
    const srcA = Math.round(clamp(opts.color[3] ?? 255, 0, 255) * op);
    const bright: RGBA = [opts.color[0], opts.color[1], opts.color[2], srcA];
    blendSourceOver(tex.on, idx, bright, lockAlpha);
    const dim = dimGlowColor(bright);
    dim[3] = srcA;
    blendSourceOver(tex.off, idx, dim, lockAlpha);
    blendSourceOver(tex.em, idx, bright, lockAlpha);
    return;
  }

  if (opts.tool === 'shade') {
    const buf = tex[opts.layer];
    const da = buf[idx + 3]!;
    if (da === 0) return;
    const [h, s, v] = rgbToHsv(buf[idx]!, buf[idx + 1]!, buf[idx + 2]!);
    const step = clamp(opts.strength ?? 0.25, 0.02, 1) * 0.35;
    const nv = opts.shadeDir === 'darken' ? clamp(v - step, 0, 1) : clamp(v + step, 0, 1);
    const [nr, ng, nb] = hsvToRgb(h, s, nv);
    buf[idx] = nr;
    buf[idx + 1] = ng;
    buf[idx + 2] = nb;
    return;
  }

  if (opts.tool === 'noise') {
    const buf = tex[opts.layer];
    const da = buf[idx + 3]!;
    if (lockAlpha && da === 0) return;
    const baseR = da > 0 ? buf[idx]! : opts.color[0];
    const baseG = da > 0 ? buf[idx + 1]! : opts.color[1];
    const baseB = da > 0 ? buf[idx + 2]! : opts.color[2];
    const [h, s, v] = rgbToHsv(baseR, baseG, baseB);
    const rndV = noiseHash(x, y, opts.seed ?? 1337) * 2 - 1;
    const rndS = noiseHash(x + 71, y - 37, (opts.seed ?? 1337) + 19) * 2 - 1;
    const amt = clamp(opts.strength ?? 0.3, 0.02, 1) * 0.35;
    const [nr, ng, nb] = hsvToRgb(h, clamp(s + rndS * amt * 0.4, 0, 1), clamp(v + rndV * amt, 0, 1));
    const srcA = da > 0 ? Math.round(255 * op) : Math.round((opts.color[3] ?? 255) * op);
    blendSourceOver(buf, idx, [nr, ng, nb, srcA], da > 0 ? true : lockAlpha);
    return;
  }

  // Standard brush or shape pixel
  const srcA = Math.round(clamp(opts.color[3] ?? 255, 0, 255) * op);
  blendSourceOver(tex[opts.layer], idx, [opts.color[0], opts.color[1], opts.color[2], srcA], lockAlpha);
}

/** Stamps one brush dab at `(cx, cy)` respecting brush size, shape, symmetry, clipping, and blend mode. */
export function stampBrushDab(
  tex: StudioTexture,
  cx: number,
  cy: number,
  opts: PixelPaintOpts,
  visited?: Set<number>,
): void {
  const size = clamp(Math.round(opts.size || 1), 1, 32);
  const clip = resolveClipBounds(tex.width, tex.height, opts.clipRect);
  const sym = opts.symmetry ?? 'off';
  const bounds: UVRectPx = opts.symmetryBounds ?? opts.clipRect ?? [0, 0, tex.width, tex.height];
  const minOff = -Math.floor((size - 1) / 2);
  const maxOff = minOff + size - 1;
  const rSq = (size * 0.5) * (size * 0.5);
  const midOff = (minOff + maxOff) * 0.5;
  const roundTip = opts.shape === 'circle' && size >= 3;

  for (const [sx, sy] of expandSymmetry(cx, cy, bounds, sym)) {
    for (let dy = minOff; dy <= maxOff; dy++) {
      for (let dx = minOff; dx <= maxOff; dx++) {
        if (roundTip) {
          const rx = dx - midOff, ry = dy - midOff;
          if (rx * rx + ry * ry > rSq + 0.25) continue;
        }
        const px = sx + dx;
        const py = sy + dy;
        if (px < clip[0] || px >= clip[2] || py < clip[1] || py >= clip[3]) continue;
        applySinglePixel(tex, px, py, opts, visited);
      }
    }
  }
}

/** Draws a continuous brush stroke along `(x0, y0) -> (x1, y1)`. */
export function strokeBrushLine(
  tex: StudioTexture,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: PixelPaintOpts,
  visited?: Set<number>,
): void {
  for (const [px, py] of rasterizeLine(x0, y0, x1, y1)) {
    stampBrushDab(tex, px, py, opts, visited);
  }
}

/** Applies a finalized `line`, `rect`, or `circle` shape onto `tex`. */
export function applyShapeTool(
  tex: StudioTexture,
  tool: 'line' | 'rect' | 'circle',
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: PixelPaintOpts,
): void {
  const clip = resolveClipBounds(tex.width, tex.height, opts.clipRect);
  const bounds: UVRectPx = opts.symmetryBounds ?? opts.clipRect ?? [0, 0, tex.width, tex.height];
  const pts = previewShapePixels(tool, x0, y0, x1, y1, {
    fillShapes: opts.fillShapes,
    symmetry: opts.symmetry,
    symmetryBounds: bounds,
    clipRect: clip,
  });
  for (const [px, py] of pts) {
    if (opts.size > 1 && !opts.fillShapes) {
      stampBrushDab(tex, px, py, { ...opts, symmetry: 'off', tool: opts.tool });
    } else {
      if (px < clip[0] || px >= clip[2] || py < clip[1] || py >= clip[3]) continue;
      applySinglePixel(tex, px, py, opts);
    }
  }
}

/** Contiguous 4-way flood fill with optional tolerance, clipRect, opacity, lockAlpha, and symmetry. */
export function bucketFill(tex: StudioTexture, startX: number, startY: number, opts: PixelPaintOpts): void {
  const clip = resolveClipBounds(tex.width, tex.height, opts.clipRect);
  const sym = opts.symmetry ?? 'off';
  const bounds: UVRectPx = opts.symmetryBounds ?? opts.clipRect ?? [0, 0, tex.width, tex.height];
  const tol = clamp(Math.round(opts.tolerance ?? 0), 0, 255);
  const tolSq = tol * tol * 4;

  for (const [sx, sy] of expandSymmetry(startX, startY, bounds, sym)) {
    if (sx < clip[0] || sx >= clip[2] || sy < clip[1] || sy >= clip[3]) continue;
    const checkLayer: TextureLayer = opts.layer;
    const target = readPixel(tex, checkLayer, sx, sy);
    if (opts.lockAlpha && target[3] === 0) continue;

    const visited = new Uint8Array(tex.width * tex.height);
    const queue: number[] = [sx, sy];
    visited[sy * tex.width + sx] = 1;
    const matchesTarget = (nx: number, ny: number): boolean => {
      const c = readPixel(tex, checkLayer, nx, ny);
      if (tol === 0) {
        return c[0] === target[0] && c[1] === target[1] && c[2] === target[2] && c[3] === target[3];
      }
      const dr = c[0] - target[0], dg = c[1] - target[1], db = c[2] - target[2], da = c[3] - target[3];
      return dr * dr + dg * dg + db * db + da * da <= tolSq;
    };

    const filledPts: Array<[number, number]> = [];
    while (queue.length > 0) {
      const y = queue.pop()!;
      const x = queue.pop()!;
      filledPts.push([x, y]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < clip[0] || nx >= clip[2] || ny < clip[1] || ny >= clip[3]) continue;
        const idx = ny * tex.width + nx;
        if (visited[idx]) continue;
        if (matchesTarget(nx, ny)) {
          visited[idx] = 1;
          queue.push(nx, ny);
        }
      }
    }
    const drawAs: PixelTool = opts.tool === 'eraser' ? 'eraser' : opts.tool === 'glow' ? 'glow' : 'brush';
    for (const [fx, fy] of filledPts) {
      applySinglePixel(tex, fx, fy, { ...opts, tool: drawAs });
    }
  }
}

/** Shifts pixels inside `clipRect` (or whole texture) by `(dx, dy)`, wrapping cleanly when `wrap = true`. */
export function shiftTexturePixels(
  tex: StudioTexture,
  dx: number,
  dy: number,
  layer: TextureLayer | 'all',
  clipRect?: UVRectPx,
  wrap = true,
): void {
  const sx = Math.round(dx), sy = Math.round(dy);
  if (!sx && !sy) return;
  const [x0, y0, x1, y1] = resolveClipBounds(tex.width, tex.height, clipRect);
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  const layers: TextureLayer[] = layer === 'all' ? ['on', 'off', 'em'] : [layer];
  for (const l of layers) {
    const src = tex[l].slice();
    const dst = tex[l];
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const di = (y * tex.width + x) * 4;
        let rx = x - sx;
        let ry = y - sy;
        if (wrap) {
          rx = x0 + ((((rx - x0) % w) + w) % w);
          ry = y0 + ((((ry - y0) % h) + h) % h);
        } else if (rx < x0 || rx >= x1 || ry < y0 || ry >= y1) {
          dst[di] = dst[di + 1] = dst[di + 2] = dst[di + 3] = 0;
          continue;
        }
        const si = (ry * tex.width + rx) * 4;
        dst[di] = src[si]!;
        dst[di + 1] = src[si + 1]!;
        dst[di + 2] = src[si + 2]!;
        dst[di + 3] = src[si + 3]!;
      }
    }
  }
}
