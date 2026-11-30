// Clean-room 3D Model & Pixel-Art Texture Studio engine for Spacebox v0.1.5.1.
// Zero DOM / Three.js imports so Vitest runs every geometry, UV, .bbmodel, pixel-paint, and Extension check natively.
import { decode, encode } from 'fast-png';
import { zipSync } from 'fflate';
import { averageColor, type GameSet, type RGB, type SpaceboxBlock } from './gameset';
import { blockCellSize, isGlassBlock } from './block-shapes';

export type V3 = [number, number, number];
export type RGBA = [number, number, number, number];
export type StudioFaceName = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';
export type StudioTexSize = 16 | 32 | 64 | 128 | 256 | 512 | 1024;
export type CubeMappingMode = 'single' | 'six_face' | 'custom';
export type SpaceboxFaceKey = 'Up' | 'Down' | 'Left' | 'Right' | 'Forward' | 'Back';
export type TextureLayer = 'on' | 'off' | 'em';
export type PaintMode = TextureLayer | 'glow' | 'erase';
export type AxisName = 'x' | 'y' | 'z';
export type UVRectPx = [number, number, number, number]; // [x0, y0, x1, y1] top-down pixels

export const STUDIO_TEX_SIZES: readonly StudioTexSize[] = [16, 32, 64, 128, 256, 512, 1024];

export const SPACEBOX_FACE_TO_STUDIO: Record<SpaceboxFaceKey, StudioFaceName> = {
  Up: 'up',
  Down: 'down',
  Left: 'west',
  Right: 'east',
  Forward: 'south',
  Back: 'north',
};

export const STUDIO_TO_SPACEBOX_FACE: Record<StudioFaceName, SpaceboxFaceKey> = {
  up: 'Up',
  down: 'Down',
  west: 'Left',
  east: 'Right',
  south: 'Forward',
  north: 'Back',
};

export interface CubeCrossCell {
  spaceboxFace: SpaceboxFaceKey;
  studioFace: StudioFaceName;
  col: number;
  row: number;
}

/** 4x3 unfolded cube cross matching compileProjectMeshData seams 1:1. */
export const CUBE_CROSS_LAYOUT: readonly CubeCrossCell[] = [
  { spaceboxFace: 'Up', studioFace: 'up', col: 1, row: 0 },
  { spaceboxFace: 'Left', studioFace: 'west', col: 0, row: 1 },
  { spaceboxFace: 'Forward', studioFace: 'south', col: 1, row: 1 },
  { spaceboxFace: 'Right', studioFace: 'east', col: 2, row: 1 },
  { spaceboxFace: 'Back', studioFace: 'north', col: 3, row: 1 },
  { spaceboxFace: 'Down', studioFace: 'down', col: 1, row: 2 },
];

export const STUDIO_BLOCK_TYPES = [
  'cube',
  'generator',
  'thruster',
  'door',
  'storage',
  'explosive',
  'cannon',
  'shipconsole',
  'radar',
  'oxygengenerator',
  'furnace',
  'crusher',
] as const;
export type StudioBlockType = (typeof STUDIO_BLOCK_TYPES)[number];

export interface StudioFaceUv {
  uv: UVRectPx;
  rotation?: 0 | 90 | 180 | 270;
  hidden?: boolean;
  /** Texture slot this face samples (`project.textures[].id`); omitted = the first slot / `project.texture`. */
  textureId?: string;
  /**
   * Repeat count across the face [u, v] (Spacebox without `TextureFit`: a 32 px texture repeats once per cell).
   * Only meaningful when `uv` covers the whole slot texture.
   */
  repeat?: [number, number];
}

export interface StudioBox {
  id: string;
  kind: 'box';
  name: string;
  visible?: boolean;
  /** Locked parts cannot be moved with the gizmo or edited in the Transform panel. */
  locked?: boolean;
  from: V3;
  to: V3;
  pivot: V3;
  rotation: V3; // degrees [rx, ry, rz]
  faces: Record<StudioFaceName, StudioFaceUv>;
  /**
   * `box`: classic Box UV - the six faces form one unfolded net placed at `boxUvOffset` (moving the offset moves the
   * whole net). Omitted = per-face UV (every face has its own rectangle).
   */
  uvMode?: 'box' | 'face';
  boxUvOffset?: [number, number];
  /** Box UV pixels per block (omitted = 16, Blockbench's default). */
  boxUvDensity?: number;
}

export interface StudioCylinder {
  id: string;
  kind: 'cylinder';
  name: string;
  visible?: boolean;
  /** Locked parts cannot be moved with the gizmo or edited in the Transform panel. */
  locked?: boolean;
  center: V3;
  radiusTop: number;
  radiusBottom: number;
  height: number;
  segments: number; // 6..64
  axis: AxisName;
  pivot: V3;
  rotation: V3; // degrees [rx, ry, rz]
  /** Texture slot of the whole cylinder (omitted = first slot). */
  textureId?: string;
  uv: {
    side: UVRectPx;
    top: UVRectPx;
    bottom: UVRectPx;
  };
}

export interface StudioMesh {
  id: string;
  kind: 'mesh';
  name: string;
  visible?: boolean;
  /** Locked parts cannot be moved with the gizmo or edited in the Transform panel. */
  locked?: boolean;
  pivot: V3;
  rotation: V3; // degrees [rx, ry, rz]
  /** Texture slot of the whole mesh (omitted = first slot). */
  textureId?: string;
  positions: number[]; // flat xyz triplets
  uvs: number[];       // flat uv pairs [0..1]
  normals: number[];   // flat xyz triplets
  indices: number[];   // triangle indices into vertex arrays
}

export type StudioElement = StudioBox | StudioCylinder | StudioMesh;

export interface StudioTexture {
  /** Usually 32/64/128; texture slots keep the native size of their PNG. */
  width: number;
  height: number;
  on: Uint8Array;  // Active RGBA
  off: Uint8Array; // Inactive RGBA
  em: Uint8Array;  // Emissions RGBA
}

export interface StudioIngredient {
  item: string;
  qty: number;
}

export interface StudioBlockMeta {
  modId: string;
  modName: string;
  author: string;
  version: string;
  blockId: string;
  name: string;
  description: string;
  category: string;
  type: StudioBlockType;
  mass: number;
  durability: number;
  powerToDrill: number;
  efficiency?: number;
  isTransparent: boolean;
  frontDirection: { x: number; y: number; z: number };
  sound: string;
  makes: number;
  ingredients: StudioIngredient[];
  /** Optional metadata when loaded from or packaged as an Extension patch/mod or full GameSet. */
  isPatch?: boolean;
  /** Mapping mode for unit cubic blocks (`single`: 1 All texture; `six_face`: 6 unfolded face textures; `custom`: UV model). */
  cubeMapping?: CubeMappingMode;
  modelName?: string;
  texName?: string;
  textures?: Record<string, unknown>;
  /** Source text of the block's .obj model when it came from a GameSet or Extension (kept for exact rendering). */
  modelObj?: string;
  size?: { x: number; y: number; z: number };
  /** True when `elements` already have the block's `Size` baked into their geometry (do not scale again). */
  sizeBaked?: boolean;
  /** Original `Type` string of the block JSON ("block", "frame", "sign", "door", ...), kept for exact round trips. */
  rawType?: string;
  textureFit?: boolean;
  cellPixels?: number;
  frame?: { Width?: number; Height?: number; Pictures?: string[]; [k: string]: unknown };
  sign?: Record<string, unknown>;
  door?: Record<string, unknown>;
  lightColor?: unknown;
  /** Sounds object of the block JSON (Place, Destroy, Working, Open, Close, Footsteps: string[]). */
  sounds?: { Place?: string; Destroy?: string; Working?: string; Open?: string; Close?: string; Footsteps?: string[]; [k: string]: unknown };
  /** Entire parsed block JSON as loaded, so no property is lost. */
  rawBlockJson?: Record<string, unknown>;
  rotation?: string;
  thrusterForce?: number;
  torques?: { x: number; y: number; z: number };
  cannon?: Record<string, unknown>;
  explosive?: Record<string, unknown>;
  generator?: Record<string, unknown>;
  storageSize?: { x: number; y: number };
  disassembler?: Record<string, unknown>;
  drop?: string;
  dropQuantity?: number;
}

export interface StudioUvRegion {
  elementId: string;
  label: string;
  uv: UVRectPx;
}

/** One texture file of a model (like Blockbench's TEXTURES list): native size, three layers. */
export interface StudioTextureSlot extends StudioTexture {
  id: string;
  /** File name shown in the TEXTURES list, e.g. `doorTitanium.png`. */
  name: string;
}

/** Outliner group (kept for `.bbmodel` round trips). Children are element ids or nested groups. */
export interface StudioGroup {
  id: string;
  name: string;
  origin?: V3;
  children: Array<string | StudioGroup>;
}

export interface StudioProject {
  meta: StudioBlockMeta;
  elements: StudioElement[];
  /**
   * The texture being edited. With `textures`, this is the same object as the active slot, so painting and UV tools
   * work on whichever slot is selected.
   */
  texture: StudioTexture;
  /** Several texture files (multi-texture models). Faces pick one with `textureId`; absent = single texture. */
  textures?: StudioTextureSlot[];
  /** `.bbmodel` outliner groups. */
  groups?: StudioGroup[];
  uvRegions?: StudioUvRegion[];
}

export interface CompiledMeshData {
  positions: number[];
  uvs: number[];
  normals: number[];
  triElementIds: string[];
  /** Texture slot id per triangle (only with `project.textures`; '' = single texture). */
  triTextureIds: string[];
  /** Box face per triangle ('' for cylinders and meshes). */
  triFaceNames: string[];
}

export interface StudioValidationResult {
  valid: boolean;
  errors: string[];
}

// ---------- Coordinate conversions (16 px units = 1.0 block in [-0.5, +0.5]) ----------

const round4 = (n: number): number => Math.round(n * 10000) / 10000;
const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);

export const pxToBlock = (px: number): number => round4(px / 16);
export const blockToPx = (b: number): number => round4(b * 16);

/** Converts Blockbench coordinates (x, z in [-8..8], y in [0..16]) to Spacebox [-0.5, +0.5]^3. */
export const bbToBlock = (p: readonly [number, number, number]): V3 => [
  round4(p[0] / 16),
  round4((p[1] - 8) / 16),
  round4(p[2] / 16),
];

/** Converts Spacebox [-0.5, +0.5]^3 to Blockbench coordinates (x, z in [-8..8], y in [0..16]). */
export const blockToBb = (p: readonly [number, number, number]): V3 => [
  round4(p[0] * 16),
  round4(p[1] * 16 + 8),
  round4(p[2] * 16),
];

export const snapBlock = (v: number, stepsPerBlock = 16): number =>
  round4(Math.round(v * stepsPerBlock) / stepsPerBlock);

// ---------- Texture helpers ----------

export function createStudioTexture(size: StudioTexSize = 64): StudioTexture {
  const len = size * size * 4;
  return {
    width: size,
    height: size,
    on: new Uint8Array(len),
    off: new Uint8Array(len),
    em: new Uint8Array(len),
  };
}

export function cloneStudioTexture(src: StudioTexture): StudioTexture {
  return {
    width: src.width,
    height: src.height,
    on: src.on.slice(),
    off: src.off.slice(),
    em: src.em.slice(),
  };
}

export function dimGlowColor(c: readonly [number, number, number, number?]): RGBA {
  return [
    clamp(Math.round(0.2 * c[0] + 10), 0, 255),
    clamp(Math.round(0.2 * c[1] + 10), 0, 255),
    clamp(Math.round(0.2 * c[2] + 10), 0, 255),
    c[3] ?? 255,
  ];
}

function writeRawPixel(buf: Uint8Array, width: number, height: number, x: number, y: number, c: RGBA): void {
  const ix = Math.floor(x), iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= width || iy >= height) return;
  const i = (iy * width + ix) * 4;
  buf[i] = clamp(Math.round(c[0]), 0, 255);
  buf[i + 1] = clamp(Math.round(c[1]), 0, 255);
  buf[i + 2] = clamp(Math.round(c[2]), 0, 255);
  buf[i + 3] = clamp(Math.round(c[3]), 0, 255);
}

export function readPixel(tex: StudioTexture, layer: TextureLayer, x: number, y: number): RGBA {
  const ix = clamp(Math.floor(x), 0, tex.width - 1);
  const iy = clamp(Math.floor(y), 0, tex.height - 1);
  const i = (iy * tex.width + ix) * 4;
  const buf = tex[layer];
  return [buf[i]!, buf[i + 1]!, buf[i + 2]!, buf[i + 3]!];
}

export function paintPixel(
  tex: StudioTexture,
  x: number,
  y: number,
  color: RGBA,
  mode: PaintMode = 'on',
  eraseTarget: TextureLayer | 'all' = 'all',
): void {
  const { width, height } = tex;
  if (mode === 'glow') {
    const bright: RGBA = [color[0], color[1], color[2], 255];
    writeRawPixel(tex.on, width, height, x, y, bright);
    writeRawPixel(tex.off, width, height, x, y, dimGlowColor(bright));
    writeRawPixel(tex.em, width, height, x, y, bright);
    return;
  }
  if (mode === 'erase') {
    const clear: RGBA = [0, 0, 0, 0];
    if (eraseTarget === 'all' || eraseTarget === 'on') writeRawPixel(tex.on, width, height, x, y, clear);
    if (eraseTarget === 'all' || eraseTarget === 'off') writeRawPixel(tex.off, width, height, x, y, clear);
    if (eraseTarget === 'all' || eraseTarget === 'em') writeRawPixel(tex.em, width, height, x, y, clear);
    return;
  }
  writeRawPixel(tex[mode], width, height, x, y, color);
}

export function drawLine(
  tex: StudioTexture,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: RGBA,
  mode: PaintMode = 'on',
  eraseTarget: TextureLayer | 'all' = 'all',
): void {
  let cx = Math.floor(x0), cy = Math.floor(y0);
  const tx = Math.floor(x1), ty = Math.floor(y1);
  const dx = Math.abs(tx - cx), sx = cx < tx ? 1 : -1;
  const dy = -Math.abs(ty - cy), sy = cy < ty ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    paintPixel(tex, cx, cy, color, mode, eraseTarget);
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; cx += sx; }
    if (e2 <= dx) { err += dx; cy += sy; }
  }
}

export function drawRect(
  tex: StudioTexture,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: RGBA,
  mode: PaintMode = 'on',
  filled = true,
  eraseTarget: TextureLayer | 'all' = 'all',
): void {
  const lx = clamp(Math.min(Math.floor(x0), Math.floor(x1)), 0, tex.width - 1);
  const rx = clamp(Math.max(Math.floor(x0), Math.floor(x1)), 0, tex.width - 1);
  const ty = clamp(Math.min(Math.floor(y0), Math.floor(y1)), 0, tex.height - 1);
  const by = clamp(Math.max(Math.floor(y0), Math.floor(y1)), 0, tex.height - 1);
  for (let y = ty; y <= by; y++) {
    for (let x = lx; x <= rx; x++) {
      if (filled || x === lx || x === rx || y === ty || y === by) {
        paintPixel(tex, x, y, color, mode, eraseTarget);
      }
    }
  }
}

export function floodFill(
  tex: StudioTexture,
  startX: number,
  startY: number,
  color: RGBA,
  mode: PaintMode = 'on',
  eraseTarget: TextureLayer | 'all' = 'all',
): void {
  const sx = Math.floor(startX), sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= tex.width || sy >= tex.height) return;
  const checkLayer: TextureLayer =
    mode === 'off' ? 'off' : mode === 'em' ? 'em' : mode === 'erase' && eraseTarget !== 'all' ? eraseTarget : 'on';
  const target = readPixel(tex, checkLayer, sx, sy);
  const fillCol = mode === 'erase' ? ([0, 0, 0, 0] as RGBA) : mode === 'glow' ? ([color[0], color[1], color[2], 255] as RGBA) : color;
  if (target[0] === fillCol[0] && target[1] === fillCol[1] && target[2] === fillCol[2] && target[3] === fillCol[3]) {
    return;
  }

  const visited = new Uint8Array(tex.width * tex.height);
  const queue: number[] = [sx, sy];
  visited[sy * tex.width + sx] = 1;
  while (queue.length > 0) {
    const y = queue.pop()!;
    const x = queue.pop()!;
    paintPixel(tex, x, y, color, mode, eraseTarget);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    for (const [dx, dy] of dirs) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= tex.width || ny >= tex.height) continue;
      const idx = ny * tex.width + nx;
      if (visited[idx]) continue;
      const cur = readPixel(tex, checkLayer, nx, ny);
      if (cur[0] === target[0] && cur[1] === target[1] && cur[2] === target[2] && cur[3] === target[3]) {
        visited[idx] = 1;
        queue.push(nx, ny);
      }
    }
  }
}

function clampRect(tex: StudioTexture, rect?: UVRectPx): [number, number, number, number] {
  const x0 = clamp(Math.floor(rect ? Math.min(rect[0], rect[2]) : 0), 0, tex.width - 1);
  const y0 = clamp(Math.floor(rect ? Math.min(rect[1], rect[3]) : 0), 0, tex.height - 1);
  const x1 = clamp(Math.ceil(rect ? Math.max(rect[0], rect[2]) : tex.width) - 1, x0, tex.width - 1);
  const y1 = clamp(Math.ceil(rect ? Math.max(rect[1], rect[3]) : tex.height) - 1, y0, tex.height - 1);
  return [x0, y0, x1, y1];
}

export function stampBevel(
  tex: StudioTexture,
  rect?: UVRectPx,
  layer: TextureLayer = 'on',
  strength = 36,
): void {
  const [x0, y0, x1, y1] = clampRect(tex, rect);
  if (x1 - x0 < 2 || y1 - y0 < 2) return;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const topOrLeft = y === y0 || x === x0;
      const botOrRight = y === y1 || x === x1;
      if (!topOrLeft && !botOrRight) continue;
      const cur = readPixel(tex, layer, x, y);
      const base: RGBA = cur[3] === 0 ? [92, 98, 108, 255] : cur;
      const d = topOrLeft && !botOrRight ? strength : -strength;
      paintPixel(tex, x, y, [clamp(base[0] + d, 0, 255), clamp(base[1] + d, 0, 255), clamp(base[2] + d, 0, 255), base[3]], layer);
    }
  }
}

export function stampRivets(
  tex: StudioTexture,
  rect?: UVRectPx,
  color: RGBA = [165, 174, 188, 255],
  layer: TextureLayer = 'on',
): void {
  const [x0, y0, x1, y1] = clampRect(tex, rect);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const inset = w >= 8 && h >= 8 ? 2 : 1;
  const pts: [number, number][] = [
    [x0 + inset, y0 + inset],
    [x1 - inset, y0 + inset],
    [x0 + inset, y1 - inset],
    [x1 - inset, y1 - inset],
  ];
  const shadow: RGBA = [clamp(Math.round(color[0] * 0.45), 0, 255), clamp(Math.round(color[1] * 0.45), 0, 255), clamp(Math.round(color[2] * 0.45), 0, 255), 255];
  for (const [rx, ry] of pts) {
    paintPixel(tex, rx, ry, color, layer);
    if (rx + 1 <= x1 && ry + 1 <= y1 && w >= 6 && h >= 6) paintPixel(tex, rx + 1, ry + 1, shadow, layer);
  }
}

export function stampHazardStripes(
  tex: StudioTexture,
  rect?: UVRectPx,
  colA: RGBA = [242, 186, 28, 255],
  colB: RGBA = [32, 34, 40, 255],
  layer: TextureLayer = 'on',
  stripeWidth = 4,
): void {
  const [x0, y0, x1, y1] = clampRect(tex, rect);
  const period = Math.max(2, Math.floor(stripeWidth) * 2);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const band = Math.floor(((x - x0) + (y - y0)) / Math.max(1, Math.floor(stripeWidth)));
      paintPixel(tex, x, y, band % 2 === 0 ? colA : colB, layer);
      void period;
    }
  }
}

export function layerHasPixels(tex: StudioTexture, layer: TextureLayer): boolean {
  const buf = tex[layer];
  for (let i = 3; i < buf.length; i += 4) if (buf[i]! > 0) return true;
  return false;
}

export function encodeLayerPng(tex: StudioTexture, layer: TextureLayer): Uint8Array {
  return encode({ width: tex.width, height: tex.height, data: tex[layer], channels: 4, depth: 8 });
}

export function decodePngToRgba(bytes: Uint8Array, targetW: number, targetH: number): Uint8Array {
  const img = decode(bytes);
  const srcW = img.width, srcH = img.height;
  const ch = img.channels, shift = img.depth === 16 ? 8 : 0;
  const data = img.data as ArrayLike<number>;
  const palette = (img as { palette?: number[][] }).palette;
  const out = new Uint8Array(targetW * targetH * 4);
  // 1/2/4-bit images arrive packed (several pixels per byte, rows padded to a byte); unpack to one value per pixel.
  const packed = ch === 1 && img.depth < 8;
  const mask = (1 << img.depth) - 1;
  const rowBytes = Math.ceil((srcW * img.depth) / 8);
  const packedValue = (sx: number, sy: number): number => {
    const bit = sx * img.depth;
    const byte = data[sy * rowBytes + (bit >> 3)]!;
    return (byte >> (8 - img.depth - (bit & 7))) & mask;
  };
  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / targetH));
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / targetW));
      const si = sy * srcW + sx;
      const di = (y * targetW + x) * 4;
      if (packed) {
        const v = packedValue(sx, sy);
        if (palette) {
          const p = palette[v] ?? [0, 0, 0, 255];
          out[di] = p[0]!; out[di + 1] = p[1]!; out[di + 2] = p[2]!; out[di + 3] = p[3] ?? 255;
        } else {
          const g = Math.round((v * 255) / mask);
          out[di] = g; out[di + 1] = g; out[di + 2] = g; out[di + 3] = 255;
        }
      } else if (palette && ch === 1) {
        const p = palette[data[si]!] ?? [0, 0, 0, 255];
        out[di] = p[0]!; out[di + 1] = p[1]!; out[di + 2] = p[2]!; out[di + 3] = p[3] ?? 255;
      } else if (ch >= 3) {
        out[di] = data[si * ch]! >> shift;
        out[di + 1] = data[si * ch + 1]! >> shift;
        out[di + 2] = data[si * ch + 2]! >> shift;
        out[di + 3] = ch === 4 ? (data[si * ch + 3]! >> shift) : 255;
      } else {
        const v = data[si * ch]! >> shift;
        out[di] = v; out[di + 1] = v; out[di + 2] = v;
        out[di + 3] = ch === 2 ? (data[si * ch + 1]! >> shift) : 255;
      }
    }
  }
  return out;
}

// ---------- Element builders & Auto Box-UV Unwrapper ----------

const FACE_ORDER: readonly StudioFaceName[] = ['north', 'south', 'east', 'west', 'up', 'down'];
let uidSeq = 1;
export const nextElementId = (prefix = 'el'): string => `${prefix}_${(uidSeq++).toString(36)}`;

export function createBoxElement(opts: {
  id?: string;
  name?: string;
  from?: V3;
  to?: V3;
  pivot?: V3;
  rotation?: V3;
} = {}): StudioBox {
  const from: V3 = opts.from ? [...opts.from] as V3 : [-0.25, -0.25, -0.25];
  const to: V3 = opts.to ? [...opts.to] as V3 : [0.25, 0.25, 0.25];
  const pivot: V3 = opts.pivot
    ? [...opts.pivot] as V3
    : [round4((from[0] + to[0]) / 2), round4((from[1] + to[1]) / 2), round4((from[2] + to[2]) / 2)];
  const faces = {} as Record<StudioFaceName, StudioFaceUv>;
  for (const f of FACE_ORDER) faces[f] = { uv: [0, 0, 16, 16], rotation: 0 };
  return {
    id: opts.id ?? nextElementId('box'),
    kind: 'box',
    name: opts.name ?? 'Cube',
    visible: true,
    from,
    to,
    pivot,
    rotation: opts.rotation ? [...opts.rotation] as V3 : [0, 0, 0],
    faces,
  };
}

export function createCylinderElement(opts: {
  id?: string;
  name?: string;
  center?: V3;
  radiusTop?: number;
  radiusBottom?: number;
  height?: number;
  segments?: number;
  axis?: AxisName;
  pivot?: V3;
  rotation?: V3;
  textureId?: string;
} = {}): StudioCylinder {
  const center: V3 = opts.center ? [...opts.center] as V3 : [0, 0, 0];
  return {
    id: opts.id ?? nextElementId('cyl'),
    kind: 'cylinder',
    name: opts.name ?? 'Cylinder',
    visible: true,
    center,
    radiusTop: opts.radiusTop ?? 0.22,
    radiusBottom: opts.radiusBottom ?? 0.22,
    height: opts.height ?? 0.5,
    segments: clamp(Math.round(opts.segments ?? 12), 6, 64),
    axis: opts.axis ?? 'y',
    pivot: opts.pivot ? [...opts.pivot] as V3 : [...center] as V3,
    rotation: opts.rotation ? [...opts.rotation] as V3 : [0, 0, 0],
    ...(opts.textureId ? { textureId: opts.textureId } : {}),
    uv: {
      side: [0, 0, 16, 8],
      top: [16, 0, 24, 8],
      bottom: [24, 0, 32, 8],
    },
  };
}

export function duplicateElement(el: StudioElement): StudioElement {
  const copy = JSON.parse(JSON.stringify(el)) as StudioElement;
  copy.id = nextElementId(el.kind);
  copy.name = `${el.name} Copy`;
  return copy;
}

interface UvPackJob {
  /** Island size in pixels at the target density. */
  wPx: number;
  hPx: number;
  /** Where this part's pixels currently live (top-down pixels); used to carry the look over to the new island. */
  old?: UVRectPx;
  /** Writes the new rect; `W`/`H` is the (possibly grown) texture size. */
  apply: (rect: UVRectPx, W: number, H: number) => void;
}

/** Pixels per block Auto-UV aims for; faces are never packed smaller unless even 128x128 is too small. */
export const AUTO_UV_DENSITY = 16;

/**
 * Lays out UV islands:
 * - a single box with texture slots keeps every face on its whole slot texture (`[0, 0, w, h]`);
 * - a single box without slots gets a clean pixel-aligned 6-face net (with `preservePixels`);
 * - multi-part models pack every part at {@link AUTO_UV_DENSITY} px per block, growing the texture to 64/128 when
 *   needed so faces are not shrunk; only parts on the edited texture slot are moved.
 */
export function autoUnwrapProject(project: StudioProject, opts: { preservePixels?: boolean } = {}): void {
  const preserve = opts.preservePixels === true;
  const single = project.elements.length === 1 && project.elements[0]!.kind === 'box';
  if (single && project.textures?.length) {
    const el = project.elements[0] as StudioBox;
    for (const face of FACE_ORDER) {
      const slot = findTextureSlot(project, el.faces[face].textureId);
      el.faces[face].uv = [0, 0, slot.width, slot.height];
      el.faces[face].rotation = 0;
    }
    return;
  }
  // A single box (block, door, frame): a clean pixel-aligned 6-face net that keeps every face's art in place.
  if (preserve && unwrapSingleBoxNet(project)) return;

  const W = project.texture.width;
  const H = project.texture.height;
  const activeId = activeTextureSlotId(project);
  const onActive = (id?: string) => !project.textures?.length || findTextureSlot(project, id).id === activeId;
  const jobs: UvPackJob[] = [];
  const D = AUTO_UV_DENSITY;

  for (const el of project.elements) {
    if (el.kind === 'box') {
      const dx = Math.max(0.0625, Math.abs(el.to[0] - el.from[0]));
      const dy = Math.max(0.0625, Math.abs(el.to[1] - el.from[1]));
      const dz = Math.max(0.0625, Math.abs(el.to[2] - el.from[2]));
      const dims = boxFaceDims([dx, dy, dz]);
      for (const face of FACE_ORDER) {
        const f = el.faces[face];
        if (f.hidden || !onActive(f.textureId)) continue;
        const [pw, ph] = dims[face];
        jobs.push({
          wPx: Math.max(1, Math.round(pw * D)),
          hPx: Math.max(1, Math.round(ph * D)),
          old: [...f.uv] as UVRectPx,
          apply: (rect) => { f.uv = rect; f.rotation = 0; delete f.repeat; },
        });
      }
    } else if (el.kind === 'cylinder') {
      if (!onActive(el.textureId)) continue;
      const circ = Math.max(0.15, Math.PI * (el.radiusTop + el.radiusBottom));
      const diam = Math.max(0.1, Math.max(el.radiusTop, el.radiusBottom) * 2);
      const side = el.uv.side, top = el.uv.top, bottom = el.uv.bottom;
      jobs.push({ wPx: Math.max(2, Math.round(circ * D)), hPx: Math.max(2, Math.round(Math.max(0.1, el.height) * D)), old: [...side] as UVRectPx, apply: (r) => { el.uv.side = r; } });
      jobs.push({ wPx: Math.max(2, Math.round(diam * D)), hPx: Math.max(2, Math.round(diam * D)), old: [...top] as UVRectPx, apply: (r) => { el.uv.top = r; } });
      jobs.push({ wPx: Math.max(2, Math.round(diam * D)), hPx: Math.max(2, Math.round(diam * D)), old: [...bottom] as UVRectPx, apply: (r) => { el.uv.bottom = r; } });
    } else if (el.kind === 'mesh' && el.uvs.length >= 2) {
      if (!onActive(el.textureId)) continue;
      // Each mesh part becomes its own island: the bounding box of its current UVs is moved as one, 1:1 in pixels.
      let ox0 = Infinity, oy0 = Infinity, ox1 = -Infinity, oy1 = -Infinity;
      for (let i = 0; i + 1 < el.uvs.length; i += 2) {
        const px = clamp(el.uvs[i]! * W, 0, W);
        const py = clamp((1 - el.uvs[i + 1]!) * H, 0, H);
        ox0 = Math.min(ox0, px); ox1 = Math.max(ox1, px);
        oy0 = Math.min(oy0, py); oy1 = Math.max(oy1, py);
      }
      const ow = Math.max(1, ox1 - ox0);
      const oh = Math.max(1, oy1 - oy0);
      jobs.push({
        wPx: Math.max(2, Math.round(ow)),
        hPx: Math.max(2, Math.round(oh)),
        old: [ox0, oy0, ox0 + ow, oy0 + oh],
        apply: (rect, NW, NH) => {
          const sx = (rect[2] - rect[0]) / ow;
          const sy = (rect[3] - rect[1]) / oh;
          for (let i = 0; i + 1 < el.uvs.length; i += 2) {
            const px = clamp(el.uvs[i]! * W, 0, W);
            const py = clamp((1 - el.uvs[i + 1]!) * H, 0, H);
            el.uvs[i] = (rect[0] + (px - ox0) * sx) / NW;
            el.uvs[i + 1] = 1 - (rect[1] + (py - oy0) * sy) / NH;
          }
        },
      });
    }
  }

  if (jobs.length === 0) return;

  const tryPack = (scale: number, pad: number, PW: number, PH: number): UVRectPx[] | null => {
    const ordered = jobs.map((j, idx) => ({
      idx,
      w: Math.max(1, Math.round(j.wPx * scale)),
      h: Math.max(1, Math.round(j.hPx * scale)),
    })).sort((a, b) => b.h - a.h || b.w - a.w);
    const out = new Array<UVRectPx>(jobs.length);
    let x = pad, y = pad, rowH = 0;
    for (const item of ordered) {
      if (item.w + pad > PW || item.h + pad > PH) return null;
      if (x + item.w + pad > PW) {
        x = pad;
        y += rowH + pad;
        rowH = 0;
      }
      if (y + item.h + pad > PH) return null;
      out[item.idx] = [x, y, x + item.w, y + item.h];
      x += item.w + pad;
      if (item.h > rowH) rowH = item.h;
    }
    return out;
  };

  // Same pixel density everywhere: the smallest square texture (never smaller than now) that fits at 1:1.
  // Only slotless standard sizes grow (up to 1024); a slot keeps its size and falls back to scaling.
  let NW = W, NH = H;
  let best: UVRectPx[] | null = null;
  // Growing is for the user's Auto-UV (pixels carried over); presets and internal re-packs keep their size.
  const canGrow = preserve && !project.textures?.length && W === H && (STUDIO_TEX_SIZES as readonly number[]).includes(W);
  for (const size of canGrow ? STUDIO_TEX_SIZES.filter((s) => s >= W) : [W]) {
    best = tryPack(1, 1, size, canGrow ? size : H);
    if (best) { NW = size; NH = canGrow ? size : H; break; }
  }
  if (!best) {
    if (canGrow) { const maxSz = STUDIO_TEX_SIZES[STUDIO_TEX_SIZES.length - 1]!; NW = maxSz; NH = maxSz; }
    let lo = 0.05, hi = 1.0;
    for (let step = 0; step < 14; step++) {
      const mid = (lo + hi) * 0.5;
      const packed = tryPack(mid, 1, NW, NH);
      if (packed) { best = packed; lo = mid; } else hi = mid;
    }
    if (!best) best = tryPack(0.12, 0, NW, NH);
  }
  if (!best) return;
  best.forEach((r, i) => jobs[i]!.apply(r, NW, NH));
  const grown = NW !== W || NH !== H;
  if (!preserve && !grown) return;

  // Carry the old pixels into each part's new island so the look is kept while parts become independent.
  const layers = ['on', 'off', 'em'] as const;
  const src = layers.map((l) => project.texture[l].slice());
  const dst = layers.map(() => new Uint8Array(NW * NH * 4));
  if (preserve) {
    best.forEach((r, i) => {
      const old = jobs[i]!.old;
      if (!old) return;
      const o: UVRectPx = [Math.min(old[0], old[2]), Math.min(old[1], old[3]), Math.max(old[0], old[2]), Math.max(old[1], old[3])];
      if (o[2] - o[0] <= 0 || o[3] - o[1] <= 0) return;
      layers.forEach((_, k) => blitIntoRect(dst[k]!, NW, r, src[k]!, W, H, 'fit', o));
    });
  } else {
    // Grown without carrying islands: keep the old pixels where they were.
    layers.forEach((_, k) => blitIntoRect(dst[k]!, NW, [0, 0, W, H], src[k]!, W, H, 'fit'));
  }
  if (grown) {
    project.texture.width = NW;
    project.texture.height = NH;
  }
  layers.forEach((l, k) => { project.texture[l] = dst[k]!; });
}

function meshUvIslands(el: StudioMesh, W: number, H: number): StudioUvRegion[] {
  const triCount = Math.floor(el.indices.length / 3);
  if (triCount <= 0) return [];
  const boxes: [number, number, number, number][] = [];
  const qKey = (px: number, py: number) => `${Math.round(px * 2)},${Math.round(py * 2)}`;
  const trisByVert = new Map<string, number[]>();
  const triKeys: [string, string, string][] = [];

  for (let t = 0; t < triCount; t++) {
    const ks: string[] = [];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const vi = el.indices[t * 3 + k]!;
      const px = clamp((el.uvs[vi * 2] ?? 0) * W, 0, W);
      const py = clamp((1 - (el.uvs[vi * 2 + 1] ?? 0)) * H, 0, H);
      u0 = Math.min(u0, px); u1 = Math.max(u1, px);
      v0 = Math.min(v0, py); v1 = Math.max(v1, py);
      const key = qKey(px, py);
      ks.push(key);
      let arr = trisByVert.get(key);
      if (!arr) { arr = []; trisByVert.set(key, arr); }
      arr.push(t);
    }
    triKeys.push([ks[0]!, ks[1]!, ks[2]!]);
    boxes.push([u0, v0, u1, v1]);
  }

  const visited = new Uint8Array(triCount);
  const islands: UVRectPx[] = [];
  for (let t = 0; t < triCount; t++) {
    if (visited[t]) continue;
    const stack = [t];
    visited[t] = 1;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const b = boxes[cur]!;
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]);
      x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
      for (const k of triKeys[cur]!) {
        for (const nb of trisByVert.get(k) ?? []) {
          if (!visited[nb]) { visited[nb] = 1; stack.push(nb); }
        }
      }
    }
    const rx0 = clamp(Math.floor(x0), 0, W);
    const ry0 = clamp(Math.floor(y0), 0, H);
    const rx1 = clamp(Math.ceil(x1), 0, W);
    const ry1 = clamp(Math.ceil(y1), 0, H);
    if (rx1 > rx0 && ry1 > ry0) islands.push([rx0, ry0, rx1, ry1]);
  }

  // Merge overlapping/touching UV islands cleanly so quad-splits on the same patch combine.
  const merged: UVRectPx[] = [];
  for (const r of islands) {
    const hit = merged.find((m) => r[0] <= m[2] && r[2] >= m[0] && r[1] <= m[3] && r[3] >= m[1]);
    if (hit) {
      hit[0] = Math.min(hit[0], r[0]);
      hit[1] = Math.min(hit[1], r[1]);
      hit[2] = Math.max(hit[2], r[2]);
      hit[3] = Math.max(hit[3], r[3]);
    } else {
      merged.push([...r] as UVRectPx);
    }
  }
  return merged.map((uv, i) => ({
    elementId: el.id,
    label: merged.length > 1 ? `${el.name} UV #${i + 1}` : el.name,
    uv,
  }));
}

export interface UvSegmentPx {
  elementId: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Extracts exact deduplicated UV wireframe segments (in top-down pixels) for all visible elements. */
export function computeElementUvSegments(project: StudioProject): UvSegmentPx[] {
  const out: UvSegmentPx[] = [];
  const W = project.texture.width, H = project.texture.height;
  const seen = new Set<string>();
  const addSeg = (elementId: string, ax: number, ay: number, bx: number, by: number) => {
    const x0 = round4(clamp(ax, 0, W)), y0 = round4(clamp(ay, 0, H));
    const x1 = round4(clamp(bx, 0, W)), y1 = round4(clamp(by, 0, H));
    if (Math.hypot(x1 - x0, y1 - y0) < 0.05) return;
    const pA = `${x0},${y0}`, pB = `${x1},${y1}`;
    const k = pA < pB ? `${elementId}|${pA}|${pB}` : `${elementId}|${pB}|${pA}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ elementId, x0, y0, x1, y1 });
  };

  for (const el of project.elements) {
    if (el.visible === false) continue;
    if (el.kind === 'box') {
      for (const face of FACE_ORDER) {
        const f = el.faces[face];
        if (f.hidden) continue;
        const corners = uvCorners(f.uv, W, H, f.rotation ?? 0).map(([u, v]) => [u * W, (1 - v) * H] as const);
        for (let i = 0; i < 4; i++) {
          const a = corners[i]!, b = corners[(i + 1) & 3]!;
          addSeg(el.id, a[0], a[1], b[0], b[1]);
        }
      }
    } else if (el.kind === 'cylinder') {
      const [sx0, sy0, sx1, sy1] = el.uv.side;
      addSeg(el.id, sx0, sy0, sx1, sy0);
      addSeg(el.id, sx1, sy0, sx1, sy1);
      addSeg(el.id, sx1, sy1, sx0, sy1);
      addSeg(el.id, sx0, sy1, sx0, sy0);
      const seg = clamp(Math.round(el.segments), 6, 64);
      for (let i = 1; i < seg; i++) {
        const x = sx0 + ((sx1 - sx0) * i) / seg;
        addSeg(el.id, x, sy0, x, sy1);
      }
      for (const cap of [el.uv.top, el.uv.bottom]) {
        const cx = (cap[0] + cap[2]) * 0.5, cy = (cap[1] + cap[3]) * 0.5;
        const rx = Math.abs(cap[2] - cap[0]) * 0.5, ry = Math.abs(cap[3] - cap[1]) * 0.5;
        for (let i = 0; i < seg; i++) {
          const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
          addSeg(el.id, cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry, cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry);
        }
      }
    } else if (el.kind === 'mesh') {
      // Group coplanar/adjacent triangles forming a quad into boundary edges so diagonal splits don't clutter UI!
      const edgeCounts = new Map<string, { ax: number; ay: number; bx: number; by: number; count: number }>();
      for (let i = 0; i + 2 < el.indices.length; i += 3) {
        const idx = [el.indices[i]!, el.indices[i + 1]!, el.indices[i + 2]!] as const;
        const pts = idx.map((vi) => [
          round4(clamp((el.uvs[vi * 2] ?? 0) * W, 0, W)),
          round4(clamp((1 - (el.uvs[vi * 2 + 1] ?? 0)) * H, 0, H)),
        ] as const);
        for (let e = 0; e < 3; e++) {
          const a = pts[e]!, b = pts[(e + 1) % 3]!;
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
          const kA = `${Math.round(a[0] * 100)},${Math.round(a[1] * 100)}`;
          const kB = `${Math.round(b[0] * 100)},${Math.round(b[1] * 100)}`;
          const key = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
          const prev = edgeCounts.get(key);
          if (prev) prev.count++;
          else edgeCounts.set(key, { ax: a[0], ay: a[1], bx: b[0], by: b[1], count: 1 });
        }
      }
      // Show outer boundary segments (count === 1) strongly; internal seam lines if count === 1 too
      for (const edge of edgeCounts.values()) {
        if (edge.count === 1) addSeg(el.id, edge.ax, edge.ay, edge.bx, edge.by);
      }
      // Fallback if every edge was double-shared (closed UV shell): emit unique edges
      if (out.length === 0 || !out.some((s) => s.elementId === el.id)) {
        for (const edge of edgeCounts.values()) addSeg(el.id, edge.ax, edge.ay, edge.bx, edge.by);
      }
    }
  }
  return out;
}

export function elementUvRects(project: StudioProject): StudioUvRegion[] {
  const out: StudioUvRegion[] = [];
  const W = project.texture.width, H = project.texture.height;
  for (const el of project.elements) {
    if (el.kind === 'box') {
      for (const face of FACE_ORDER) {
        if (!el.faces[face].hidden) out.push({ elementId: el.id, label: `${el.name}:${face}`, uv: el.faces[face].uv });
      }
    } else if (el.kind === 'cylinder') {
      out.push(
        { elementId: el.id, label: `${el.name}:side`, uv: el.uv.side },
        { elementId: el.id, label: `${el.name}:top`, uv: el.uv.top },
        { elementId: el.id, label: `${el.name}:bottom`, uv: el.uv.bottom },
      );
    } else if (el.kind === 'mesh' && el.uvs.length >= 6) {
      out.push(...meshUvIslands(el, W, H));
    }
  }
  if (project.uvRegions) out.push(...project.uvRegions);
  return out;
}

// ---------- Uniform 3D Element Transforms (box, cylinder, mesh) ----------

export interface ElementBounds {
  min: V3;
  max: V3;
  center: V3;
  size: V3;
}

export function getElementBounds(el: StudioElement): ElementBounds {
  if (el.kind === 'box') {
    const min: V3 = [Math.min(el.from[0], el.to[0]), Math.min(el.from[1], el.to[1]), Math.min(el.from[2], el.to[2])];
    const max: V3 = [Math.max(el.from[0], el.to[0]), Math.max(el.from[1], el.to[1]), Math.max(el.from[2], el.to[2])];
    return {
      min,
      max,
      center: [round4((min[0] + max[0]) * 0.5), round4((min[1] + max[1]) * 0.5), round4((min[2] + max[2]) * 0.5)],
      size: [round4(max[0] - min[0]), round4(max[1] - min[1]), round4(max[2] - min[2])],
    };
  }
  if (el.kind === 'cylinder') {
    const d = Math.max(el.radiusTop, el.radiusBottom) * 2;
    const h = el.height;
    const size: V3 = el.axis === 'y' ? [d, h, d] : el.axis === 'x' ? [h, d, d] : [d, d, h];
    const min: V3 = [round4(el.center[0] - size[0] * 0.5), round4(el.center[1] - size[1] * 0.5), round4(el.center[2] - size[2] * 0.5)];
    const max: V3 = [round4(el.center[0] + size[0] * 0.5), round4(el.center[1] + size[1] * 0.5), round4(el.center[2] + size[2] * 0.5)];
    return { min, max, center: [...el.center] as V3, size: [round4(size[0]), round4(size[1]), round4(size[2])] };
  }
  if (el.positions.length < 3) {
    return { min: [0, 0, 0], max: [0, 0, 0], center: [...el.pivot] as V3, size: [0, 0, 0] };
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < el.positions.length; i += 3) {
    const x = el.positions[i]!, y = el.positions[i + 1]!, z = el.positions[i + 2]!;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return {
    min: [round4(minX), round4(minY), round4(minZ)],
    max: [round4(maxX), round4(maxY), round4(maxZ)],
    center: [round4((minX + maxX) * 0.5), round4((minY + maxY) * 0.5), round4((minZ + maxZ) * 0.5)],
    size: [round4(maxX - minX), round4(maxY - minY), round4(maxZ - minZ)],
  };
}

/** Returns the world position of an element's local bounding-box center after pivot rotation. */
export function getElementWorldCenter(el: StudioElement): V3 {
  return rotatePointDeg(getElementBounds(el).center, el.pivot, el.rotation);
}

export function translateElementBy(el: StudioElement, delta: V3): void {
  const [dx, dy, dz] = delta;
  if (!dx && !dy && !dz) return;
  el.pivot = [round4(el.pivot[0] + dx), round4(el.pivot[1] + dy), round4(el.pivot[2] + dz)];
  if (el.kind === 'box') {
    el.from = [round4(el.from[0] + dx), round4(el.from[1] + dy), round4(el.from[2] + dz)];
    el.to = [round4(el.to[0] + dx), round4(el.to[1] + dy), round4(el.to[2] + dz)];
  } else if (el.kind === 'cylinder') {
    el.center = [round4(el.center[0] + dx), round4(el.center[1] + dy), round4(el.center[2] + dz)];
  } else {
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      el.positions[i] = el.positions[i]! + dx;
      el.positions[i + 1] = el.positions[i + 1]! + dy;
      el.positions[i + 2] = el.positions[i + 2]! + dz;
    }
  }
}

export function setElementPosition(el: StudioElement, newCenter: V3): void {
  const cur = getElementBounds(el).center;
  translateElementBy(el, [newCenter[0] - cur[0], newCenter[1] - cur[1], newCenter[2] - cur[2]]);
}

export function setElementSize(el: StudioElement, rawSize: V3): void {
  const minS = 1 / 64;
  const target: V3 = [
    Math.max(minS, Math.abs(rawSize[0])),
    Math.max(minS, Math.abs(rawSize[1])),
    Math.max(minS, Math.abs(rawSize[2])),
  ];
  const bounds = getElementBounds(el);
  if (el.kind === 'box') {
    el.from = [
      round4(bounds.center[0] - target[0] * 0.5),
      round4(bounds.center[1] - target[1] * 0.5),
      round4(bounds.center[2] - target[2] * 0.5),
    ];
    el.to = [
      round4(bounds.center[0] + target[0] * 0.5),
      round4(bounds.center[1] + target[1] * 0.5),
      round4(bounds.center[2] + target[2] * 0.5),
    ];
  } else if (el.kind === 'cylinder') {
    const hAxis = el.axis === 'x' ? 0 : el.axis === 'y' ? 1 : 2;
    const rAxes: [number, number] = el.axis === 'y' ? [0, 2] : el.axis === 'x' ? [1, 2] : [0, 1];
    const oldR = Math.max(minS, Math.max(el.radiusTop, el.radiusBottom));
    const d0 = Math.abs(target[rAxes[0]]! - bounds.size[rAxes[0]]!);
    const d1 = Math.abs(target[rAxes[1]]! - bounds.size[rAxes[1]]!);
    const newD = d0 >= d1 ? target[rAxes[0]]! : target[rAxes[1]]!;
    const rScale = Math.max(0.01, (newD * 0.5) / oldR);
    el.height = round4(Math.max(minS, target[hAxis]!));
    el.radiusTop = round4(Math.max(0, el.radiusTop * rScale));
    el.radiusBottom = round4(Math.max(0, el.radiusBottom * rScale));
  } else {
    const sx = bounds.size[0] > 1e-5 ? target[0] / bounds.size[0] : 1;
    const sy = bounds.size[1] > 1e-5 ? target[1] / bounds.size[1] : 1;
    const sz = bounds.size[2] > 1e-5 ? target[2] / bounds.size[2] : 1;
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      el.positions[i] = bounds.center[0] + (el.positions[i]! - bounds.center[0]) * sx;
      el.positions[i + 1] = bounds.center[1] + (el.positions[i + 1]! - bounds.center[1]) * sy;
      el.positions[i + 2] = bounds.center[2] + (el.positions[i + 2]! - bounds.center[2]) * sz;
    }
  }
}

export function mirrorElementAxis(el: StudioElement, axis: AxisName): void {
  const ai = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  const c = getElementBounds(el).center[ai]!;
  if (el.kind === 'box') {
    const nf = 2 * c - el.to[ai]!;
    const nt = 2 * c - el.from[ai]!;
    el.from[ai] = round4(Math.min(nf, nt));
    el.to[ai] = round4(Math.max(nf, nt));
  } else if (el.kind === 'cylinder') {
    if (el.axis === axis) {
      const tmp = el.radiusTop;
      el.radiusTop = el.radiusBottom;
      el.radiusBottom = tmp;
    }
  } else {
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      el.positions[i + ai] = 2 * c - el.positions[i + ai]!;
      el.normals[i + ai] = -(el.normals[i + ai] ?? 0);
    }
    for (let i = 0; i + 2 < el.indices.length; i += 3) {
      const tmp = el.indices[i + 1]!;
      el.indices[i + 1] = el.indices[i + 2]!;
      el.indices[i + 2] = tmp;
    }
  }
  // Flip rotations on perpendicular axes so mirror stays intuitive
  el.rotation = [
    axis === 'x' ? el.rotation[0] : -el.rotation[0],
    axis === 'y' ? el.rotation[1] : -el.rotation[1],
    axis === 'z' ? el.rotation[2] : -el.rotation[2],
  ];
}

export function bakeElementRotation(el: StudioElement): void {
  if (!el.rotation[0] && !el.rotation[1] && !el.rotation[2]) return;
  if (el.kind === 'mesh') {
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      const rotated = rotatePointDeg(
        [el.positions[i]!, el.positions[i + 1]!, el.positions[i + 2]!],
        el.pivot,
        el.rotation,
      );
      el.positions[i] = rotated[0];
      el.positions[i + 1] = rotated[1];
      el.positions[i + 2] = rotated[2];
    }
    el.rotation = [0, 0, 0];
    el.pivot = getElementBounds(el).center;
  } else {
    const newCenter = getElementWorldCenter(el);
    setElementPosition(el, newCenter);
    el.rotation = [0, 0, 0];
  }
}

// ---------- Rotation & Wavefront .obj compilation / parsing ----------

const DEG2RAD = Math.PI / 180;
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
function normalize(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-8 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0];
}

function inverseRotatePointDeg(w: V3, pivot: V3, rotDeg: V3): V3 {
  const [rx, ry, rz] = rotDeg;
  if (!rx && !ry && !rz) return w;
  let x = w[0] - pivot[0];
  let y = w[1] - pivot[1];
  let z = w[2] - pivot[2];
  if (rz) {
    const c = Math.cos(-rz * DEG2RAD), s = Math.sin(-rz * DEG2RAD);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  if (ry) {
    const c = Math.cos(-ry * DEG2RAD), s = Math.sin(-ry * DEG2RAD);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rx) {
    const c = Math.cos(-rx * DEG2RAD), s = Math.sin(-rx * DEG2RAD);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  return [x + pivot[0], y + pivot[1], z + pivot[2]];
}

/** Updates an element's rotation hinge pivot; for mesh parts with active rotation, preserves world positions cleanly. */
export function setElementPivot(el: StudioElement, newPivot: V3, preserveWorld = true): void {
  const clean: V3 = [round4(newPivot[0]), round4(newPivot[1]), round4(newPivot[2])];
  if (preserveWorld && el.kind === 'mesh' && (el.rotation[0] || el.rotation[1] || el.rotation[2])) {
    const oldPivot = el.pivot;
    for (let i = 0; i + 2 < el.positions.length; i += 3) {
      const world = rotatePointDeg([el.positions[i]!, el.positions[i + 1]!, el.positions[i + 2]!], oldPivot, el.rotation);
      const local = inverseRotatePointDeg(world, clean, el.rotation);
      el.positions[i] = local[0];
      el.positions[i + 1] = local[1];
      el.positions[i + 2] = local[2];
    }
  }
  el.pivot = clean;
}

export function rotatePointDeg(p: V3, pivot: V3, rotDeg: V3): V3 {
  const [rx, ry, rz] = rotDeg;
  if (!rx && !ry && !rz) return p;
  let x = p[0] - pivot[0];
  let y = p[1] - pivot[1];
  let z = p[2] - pivot[2];
  if (rx) {
    const c = Math.cos(rx * DEG2RAD), s = Math.sin(rx * DEG2RAD);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (ry) {
    const c = Math.cos(ry * DEG2RAD), s = Math.sin(ry * DEG2RAD);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rz) {
    const c = Math.cos(rz * DEG2RAD), s = Math.sin(rz * DEG2RAD);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x + pivot[0], y + pivot[1], z + pivot[2]];
}

function uvCorners(uv: UVRectPx, texW: number, texH: number, rotDeg: 0 | 90 | 180 | 270 = 0): [number, number][] {
  const u0 = uv[0] / texW, u1 = uv[2] / texW;
  // Top-down image pixel Y -> bottom-up OpenGL V
  const vTop = 1 - uv[1] / texH, vBot = 1 - uv[3] / texH;
  const base: [number, number][] = [
    [u0, vBot], // bottom-left
    [u1, vBot], // bottom-right
    [u1, vTop], // top-right
    [u0, vTop], // top-left
  ];
  const shift = ((rotDeg / 90) | 0) & 3;
  if (shift === 0) return base;
  return [
    base[(0 + shift) & 3]!,
    base[(1 + shift) & 3]!,
    base[(2 + shift) & 3]!,
    base[(3 + shift) & 3]!,
  ];
}

function pushTri(
  out: CompiledMeshData,
  elementId: string,
  p0: V3, p1: V3, p2: V3,
  t0: [number, number], t1: [number, number], t2: [number, number],
  customNormal?: V3,
): void {
  const n = customNormal ?? normalize(cross(sub(p1, p0), sub(p2, p0)));
  out.positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  out.uvs.push(t0[0], t0[1], t1[0], t1[1], t2[0], t2[1]);
  out.normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
  out.triElementIds.push(elementId);
}

function pushQuad(
  out: CompiledMeshData,
  elementId: string,
  pts: [V3, V3, V3, V3],
  uvs: [number, number][],
): void {
  const n = normalize(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  pushTri(out, elementId, pts[0], pts[1], pts[2], uvs[0]!, uvs[1]!, uvs[2]!, n);
  pushTri(out, elementId, pts[0], pts[2], pts[3], uvs[0]!, uvs[2]!, uvs[3]!, n);
}

function mapCylAxis(x: number, y: number, z: number, axis: AxisName): V3 {
  if (axis === 'y') return [x, y, z];
  if (axis === 'x') return [y, x, z];
  return [x, z, y]; // axis === 'z'
}

export function compileProjectMeshData(project: StudioProject): CompiledMeshData {
  const out: CompiledMeshData = { positions: [], uvs: [], normals: [], triElementIds: [], triTextureIds: [], triFaceNames: [] };
  const multi = Boolean(project.textures?.length);
  let curTex = '';
  let curFace = '';
  const tagTris = () => {
    while (out.triTextureIds.length < out.triElementIds.length) out.triTextureIds.push(curTex);
    while (out.triFaceNames.length < out.triElementIds.length) out.triFaceNames.push(curFace);
  };
  const dims = (id?: string): [number, number] => {
    const slot = findTextureSlot(project, id);
    curTex = multi ? slot.id : '';
    return [slot.width, slot.height];
  };

  for (const el of project.elements) {
    if (el.visible === false) continue;
    let [W, H] = el.kind === 'box' ? [project.texture.width, project.texture.height] : dims(el.textureId);

    if (el.kind === 'box') {
      const x0 = Math.min(el.from[0], el.to[0]), x1 = Math.max(el.from[0], el.to[0]);
      const y0 = Math.min(el.from[1], el.to[1]), y1 = Math.max(el.from[1], el.to[1]);
      const z0 = Math.min(el.from[2], el.to[2]), z1 = Math.max(el.from[2], el.to[2]);
      const rot = (v: V3): V3 => rotatePointDeg(v, el.pivot, el.rotation);

      // Outward CCW quads [bottom-left, bottom-right, top-right, top-left] from viewer looking onto the face.
      const quads: Record<StudioFaceName, [V3, V3, V3, V3]> = {
        north: [rot([x1, y0, z0]), rot([x0, y0, z0]), rot([x0, y1, z0]), rot([x1, y1, z0])], // -Z
        south: [rot([x0, y0, z1]), rot([x1, y0, z1]), rot([x1, y1, z1]), rot([x0, y1, z1])], // +Z
        east:  [rot([x1, y0, z1]), rot([x1, y0, z0]), rot([x1, y1, z0]), rot([x1, y1, z1])], // +X
        west:  [rot([x0, y0, z0]), rot([x0, y0, z1]), rot([x0, y1, z1]), rot([x0, y1, z0])], // -X
        up:    [rot([x0, y1, z1]), rot([x1, y1, z1]), rot([x1, y1, z0]), rot([x0, y1, z0])], // +Y
        down:  [rot([x0, y0, z0]), rot([x1, y0, z0]), rot([x1, y0, z1]), rot([x0, y0, z1])], // -Y
      };
      for (const face of FACE_ORDER) {
        const f = el.faces[face];
        if (f.hidden) continue;
        [W, H] = dims(f.textureId);
        let corners = uvCorners(f.uv, W, H, f.rotation ?? 0);
        if (f.repeat && (f.repeat[0] !== 1 || f.repeat[1] !== 1)) {
          // Repeat the face texture: stretch the UV span; renderers sample with repeat wrapping.
          const u0 = f.uv[0] / W, vTop = 1 - f.uv[1] / H;
          const [nx, ny] = f.repeat;
          corners = corners.map(([u, v]) => [u0 + (u - u0) * nx, vTop - (vTop - v) * ny] as [number, number]);
        }
        curFace = face;
        pushQuad(out, el.id, quads[face], corners);
        tagTris();
      }
      curFace = '';
    } else if (el.kind === 'cylinder') {
      const seg = clamp(Math.round(el.segments), 6, 64);
      const hh = el.height * 0.5;
      const rot = (lx: number, ly: number, lz: number): V3 => {
        const mapped = mapCylAxis(lx, ly, lz, el.axis);
        const world: V3 = [el.center[0] + mapped[0], el.center[1] + mapped[1], el.center[2] + mapped[2]];
        return rotatePointDeg(world, el.pivot, el.rotation);
      };

      const sideU0 = el.uv.side[0] / W, sideU1 = el.uv.side[2] / W;
      const sideVTop = 1 - el.uv.side[1] / H, sideVBot = 1 - el.uv.side[3] / H;

      const topC = rot(0, hh, 0);
      const botC = rot(0, -hh, 0);
      const topUvCenter: [number, number] = [
        (el.uv.top[0] + el.uv.top[2]) * 0.5 / W,
        1 - (el.uv.top[1] + el.uv.top[3]) * 0.5 / H,
      ];
      const topUvRx = Math.abs(el.uv.top[2] - el.uv.top[0]) * 0.5 / W;
      const topUvRy = Math.abs(el.uv.top[3] - el.uv.top[1]) * 0.5 / H;

      const botUvCenter: [number, number] = [
        (el.uv.bottom[0] + el.uv.bottom[2]) * 0.5 / W,
        1 - (el.uv.bottom[1] + el.uv.bottom[3]) * 0.5 / H,
      ];
      const botUvRx = Math.abs(el.uv.bottom[2] - el.uv.bottom[0]) * 0.5 / W;
      const botUvRy = Math.abs(el.uv.bottom[3] - el.uv.bottom[1]) * 0.5 / H;

      const ringTop: V3[] = [];
      const ringBot: V3[] = [];
      const cosA: number[] = [];
      const sinA: number[] = [];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        cosA.push(c);
        sinA.push(s);
        ringTop.push(rot(c * el.radiusTop, hh, s * el.radiusTop));
        ringBot.push(rot(c * el.radiusBottom, -hh, s * el.radiusBottom));
      }

      for (let i = 0; i < seg; i++) {
        const uA = sideU0 + (sideU1 - sideU0) * (i / seg);
        const uB = sideU0 + (sideU1 - sideU0) * ((i + 1) / seg);
        // Side quad (CCW from outside)
        const b0 = ringBot[i]!, b1 = ringBot[i + 1]!, t1 = ringTop[i + 1]!, t0 = ringTop[i]!;
        // For axis === 'y', (cos a, sin a) goes around +Y; both 'x' and 'z' swap two axes in mapCylAxis (det = -1).
        const swap = el.axis !== 'y';
        const quad: [V3, V3, V3, V3] = swap ? [b0, b1, t1, t0] : [b1, b0, t0, t1];
        const quadUv: [number, number][] = swap
          ? [[uA, sideVBot], [uB, sideVBot], [uB, sideVTop], [uA, sideVTop]]
          : [[uB, sideVBot], [uA, sideVBot], [uA, sideVTop], [uB, sideVTop]];
        pushQuad(out, el.id, quad, quadUv);

        // Caps
        if (el.radiusTop > 1e-5) {
          const tu0: [number, number] = [topUvCenter[0] + cosA[i]! * topUvRx, topUvCenter[1] - sinA[i]! * topUvRy];
          const tu1: [number, number] = [topUvCenter[0] + cosA[i + 1]! * topUvRx, topUvCenter[1] - sinA[i + 1]! * topUvRy];
          if (swap) pushTri(out, el.id, topC, ringTop[i]!, ringTop[i + 1]!, topUvCenter, tu0, tu1);
          else pushTri(out, el.id, topC, ringTop[i + 1]!, ringTop[i]!, topUvCenter, tu1, tu0);
        }
        if (el.radiusBottom > 1e-5) {
          const bu0: [number, number] = [botUvCenter[0] + cosA[i]! * botUvRx, botUvCenter[1] - sinA[i]! * botUvRy];
          const bu1: [number, number] = [botUvCenter[0] + cosA[i + 1]! * botUvRx, botUvCenter[1] - sinA[i + 1]! * botUvRy];
          if (swap) pushTri(out, el.id, botC, ringBot[i + 1]!, ringBot[i]!, botUvCenter, bu1, bu0);
          else pushTri(out, el.id, botC, ringBot[i]!, ringBot[i + 1]!, botUvCenter, bu0, bu1);
        }
      }
    } else if (el.kind === 'mesh') {
      const rot = (v: V3): V3 => rotatePointDeg(v, el.pivot, el.rotation);
      for (let i = 0; i + 2 < el.indices.length; i += 3) {
        const i0 = el.indices[i]!, i1 = el.indices[i + 1]!, i2 = el.indices[i + 2]!;
        const p0 = rot([el.positions[i0 * 3]!, el.positions[i0 * 3 + 1]!, el.positions[i0 * 3 + 2]!]);
        const p1 = rot([el.positions[i1 * 3]!, el.positions[i1 * 3 + 1]!, el.positions[i1 * 3 + 2]!]);
        const p2 = rot([el.positions[i2 * 3]!, el.positions[i2 * 3 + 1]!, el.positions[i2 * 3 + 2]!]);
        const t0: [number, number] = [el.uvs[i0 * 2] ?? 0, el.uvs[i0 * 2 + 1] ?? 0];
        const t1: [number, number] = [el.uvs[i1 * 2] ?? 0, el.uvs[i1 * 2 + 1] ?? 0];
        const t2: [number, number] = [el.uvs[i2 * 2] ?? 0, el.uvs[i2 * 2 + 1] ?? 0];
        pushTri(out, el.id, p0, p1, p2, t0, t1, t2);
      }
    }
    tagTris();
  }
  return out;
}

const fmt = (n: number): string => {
  const r = Math.abs(n) < 1e-6 ? 0 : Math.round(n * 100000) / 100000;
  return String(r);
};

export function compileProjectToObj(project: StudioProject, opts: { yOffset?: number } = {}): string {
  const data = compileProjectMeshData(project);
  const yOff = opts.yOffset ?? 0;
  const lines: string[] = [
    `# Generated by Spacebox Studio`,
    `o ${project.meta.blockId}`,
  ];
  const vertCount = Math.floor(data.positions.length / 3);
  for (let i = 0; i < vertCount; i++) {
    lines.push(`v ${fmt(data.positions[i * 3]!)} ${fmt(data.positions[i * 3 + 1]! + yOff)} ${fmt(data.positions[i * 3 + 2]!)}`);
  }
  for (let i = 0; i < vertCount; i++) {
    lines.push(`vt ${fmt(data.uvs[i * 2]!)} ${fmt(data.uvs[i * 2 + 1]!)}`);
  }
  for (let i = 0; i < vertCount; i++) {
    lines.push(`vn ${fmt(data.normals[i * 3]!)} ${fmt(data.normals[i * 3 + 1]!)} ${fmt(data.normals[i * 3 + 2]!)}`);
  }
  for (let i = 1; i <= vertCount; i += 3) {
    lines.push(`f ${i}/${i}/${i} ${i + 1}/${i + 1}/${i + 1} ${i + 2}/${i + 2}/${i + 2}`);
  }
  return lines.join('\n') + '\n';
}

export function parseObjToStudioMesh(objText: string, name = 'Imported Mesh', centerIntoUnitCube = true): StudioMesh {
  const vs: V3[] = [];
  const vts: [number, number][] = [];
  const vns: V3[] = [];
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const finiteNum = (s: string | undefined, fallback = 0): number => {
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  };

  for (const raw of objText.split(/\r?\n/)) {
    const hashIdx = raw.indexOf('#');
    const line = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw).trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      vs.push([finiteNum(parts[1]), finiteNum(parts[2]), finiteNum(parts[3])]);
    } else if (parts[0] === 'vt' && parts.length >= 3) {
      vts.push([finiteNum(parts[1]), finiteNum(parts[2])]);
    } else if (parts[0] === 'vn' && parts.length >= 4) {
      vns.push([finiteNum(parts[1]), finiteNum(parts[2]), finiteNum(parts[3])]);
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const refs: Array<{ p: V3; t: [number, number]; n: V3 }> = [];
      for (const tok of parts.slice(1)) {
        const [vi, ti, ni] = tok.split('/');
        const pIdx = Number(vi);
        if (!Number.isInteger(pIdx) || pIdx === 0) continue;
        const tIdx = ti ? Number(ti) : 0;
        const nIdx = ni ? Number(ni) : 0;
        const p = vs[pIdx < 0 ? vs.length + pIdx : pIdx - 1] ?? [0, 0, 0];
        const t: [number, number] = Number.isInteger(tIdx) && tIdx !== 0 ? (vts[tIdx < 0 ? vts.length + tIdx : tIdx - 1] ?? [0, 0]) : [0, 0];
        const n: V3 = Number.isInteger(nIdx) && nIdx !== 0 ? (vns[nIdx < 0 ? vns.length + nIdx : nIdx - 1] ?? [0, 1, 0]) : [0, 1, 0];
        refs.push({ p, t, n });
      }
      for (let i = 1; i + 1 < refs.length; i++) {
        const tri = [refs[0]!, refs[i]!, refs[i + 1]!] as const;
        const computedN = normalize(cross(sub(tri[1].p, tri[0].p), sub(tri[2].p, tri[0].p)));
        for (const v of tri) {
          const idx = positions.length / 3;
          positions.push(v.p[0], v.p[1], v.p[2]);
          uvs.push(v.t[0], v.t[1]);
          const vn = (v.n[0] || v.n[1] || v.n[2]) ? v.n : computedN;
          normals.push(vn[0], vn[1], vn[2]);
          indices.push(idx);
        }
      }
    }
  }

  if (centerIntoUnitCube && positions.length >= 3) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      minX = Math.min(minX, positions[i]!); maxX = Math.max(maxX, positions[i]!);
      minY = Math.min(minY, positions[i + 1]!); maxY = Math.max(maxY, positions[i + 1]!);
      minZ = Math.min(minZ, positions[i + 2]!); maxZ = Math.max(maxZ, positions[i + 2]!);
    }
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
    const span = Math.max(1e-6, maxX - minX, maxY - minY, maxZ - minZ);
    const scale = span > 1.001 || maxY > 0.501 || minY < -0.501 ? 1 / span : 1;
    if (scale !== 1 || Math.abs(cx) > 0.5 || Math.abs(cy) > 0.5 || Math.abs(cz) > 0.5) {
      for (let i = 0; i < positions.length; i += 3) {
        positions[i] = round4((positions[i]! - cx) * scale);
        positions[i + 1] = round4((positions[i + 1]! - cy) * scale);
        positions[i + 2] = round4((positions[i + 2]! - cz) * scale);
      }
    }
  }

  return {
    id: nextElementId('mesh'),
    kind: 'mesh',
    name,
    visible: true,
    pivot: [0, 0, 0],
    rotation: [0, 0, 0],
    positions,
    uvs,
    normals,
    indices,
  };
}

// ---------- Base64 <-> Uint8Array & Blockbench .bbmodel Import / Export ----------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = i + 1 < bytes.length ? bytes[i + 1]! : 0, c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >>> 18) & 63]! + B64[(n >>> 12) & 63]!
      + (i + 1 < bytes.length ? B64[(n >>> 6) & 63]! : '=')
      + (i + 2 < bytes.length ? B64[n & 63]! : '=');
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  let clean = b64
    .replace(/^data:[^,]+,/, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean.length) return new Uint8Array(0);
  clean = clean.replace(/=+$/, '');
  const rem = clean.length % 4;
  if (rem === 1) clean = clean.slice(0, -1);
  else if (rem === 2) clean += '==';
  else if (rem === 3) clean += '=';
  if (!clean.length) return new Uint8Array(0);
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length * 3) / 4 - pad);
  const rev = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) rev[B64.charCodeAt(i)] = i;
  const sextet = (idx: number): number => {
    const ch = clean[idx];
    if (!ch || ch === '=') return 0;
    const code = ch.charCodeAt(0);
    if (code >= 128) return 0;
    const val = rev[code]!;
    return val >= 0 ? val : 0;
  };
  let oi = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = sextet(i);
    const b = sextet(i + 1);
    const c = sextet(i + 2);
    const d = sextet(i + 3);
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (oi < out.length) out[oi++] = (n >>> 16) & 255;
    if (oi < out.length) out[oi++] = (n >>> 8) & 255;
    if (oi < out.length) out[oi++] = n & 255;
  }
  return out;
}

function nearestStudioTexSize(w: number, h: number): StudioTexSize {
  const m = Math.max(w, h);
  return STUDIO_TEX_SIZES.find((s) => s >= m) ?? 1024;
}

export function exportBbmodel(project: StudioProject): string {
  const slots = project.textures?.length ? project.textures : null;
  const primary = slots ? slots[0]! : project.texture;
  const { width, height } = primary;
  const texIndex = (id?: string): number => (slots ? Math.max(0, slots.indexOf(findTextureSlot(project, id))) : 0);
  const texDims = (id?: string): StudioTexture => (slots ? findTextureSlot(project, id) : project.texture);
  const elements: Record<string, unknown>[] = [];

  for (const el of project.elements) {
    if (el.kind === 'box') {
      const faces: Record<string, unknown> = {};
      for (const f of FACE_ORDER) {
        if (el.faces[f].hidden) continue;
        const fc = el.faces[f];
        faces[f] = {
          uv: [...fc.uv],
          texture: texIndex(fc.textureId),
          ...(fc.rotation ? { rotation: fc.rotation } : {}),
          ...(fc.repeat ? { spacebox_repeat: [...fc.repeat] } : {}),
        };
      }
      elements.push({
        uuid: el.id,
        name: el.name,
        type: 'cube',
        visibility: el.visible !== false,
        from: blockToBb(el.from),
        to: blockToBb(el.to),
        origin: blockToBb(el.pivot),
        rotation: [...el.rotation],
        ...(el.uvMode === 'box' ? { box_uv: true, uv_offset: [...(el.boxUvOffset ?? [0, 0])] } : { box_uv: false }),
        faces,
      });
    } else if (el.kind === 'cylinder') {
      // Export cylinders as valid Blockbench 'mesh' elements + lossless studio cylinder spec for exact round-trip.
      const seg = clamp(Math.round(el.segments), 6, 64);
      const hh = el.height * 0.5;
      const vertices: Record<string, V3> = {};
      const faces: Record<string, unknown> = {};
      const sideU0 = el.uv.side[0], sideU1 = el.uv.side[2];
      const sideV0 = el.uv.side[1], sideV1 = el.uv.side[3];
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        const ptT = mapCylAxis(c * el.radiusTop, hh, s * el.radiusTop, el.axis);
        const ptB = mapCylAxis(c * el.radiusBottom, -hh, s * el.radiusBottom, el.axis);
        vertices[`t${i}`] = blockToBb([el.center[0] + ptT[0], el.center[1] + ptT[1], el.center[2] + ptT[2]]);
        vertices[`b${i}`] = blockToBb([el.center[0] + ptB[0], el.center[1] + ptB[1], el.center[2] + ptB[2]]);
      }
      for (let i = 0; i < seg; i++) {
        const j = (i + 1) % seg;
        const uA = sideU0 + (sideU1 - sideU0) * (i / seg);
        const uB = sideU0 + (sideU1 - sideU0) * ((i + 1) / seg);
        faces[`s${i}`] = {
          vertices: [`b${i}`, `b${j}`, `t${j}`, `t${i}`],
          uv: { [`b${i}`]: [uA, sideV1], [`b${j}`]: [uB, sideV1], [`t${j}`]: [uB, sideV0], [`t${i}`]: [uA, sideV0] },
          texture: texIndex(el.textureId),
        };
      }
      elements.push({
        uuid: el.id,
        name: el.name,
        type: 'mesh',
        visibility: el.visible !== false,
        origin: blockToBb(el.pivot),
        rotation: [...el.rotation],
        vertices,
        faces,
        spacebox_cylinder: {
          center: [...el.center],
          radiusTop: el.radiusTop,
          radiusBottom: el.radiusBottom,
          height: el.height,
          segments: el.segments,
          axis: el.axis,
          uv: {
            side: [...el.uv.side],
            top: [...el.uv.top],
            bottom: [...el.uv.bottom],
          },
        },
      });
    } else {
      // Raw StudioMesh -> Blockbench mesh
      const { width: mw, height: mh } = texDims(el.textureId);
      const vertices: Record<string, V3> = {};
      const faces: Record<string, unknown> = {};
      const vCount = Math.floor(el.positions.length / 3);
      for (let i = 0; i < vCount; i++) {
        vertices[`v${i}`] = blockToBb([el.positions[i * 3]!, el.positions[i * 3 + 1]!, el.positions[i * 3 + 2]!]);
      }
      for (let i = 0; i + 2 < el.indices.length; i += 3) {
        const a = el.indices[i]!, b = el.indices[i + 1]!, c = el.indices[i + 2]!;
        const keys = [`v${a}`, `v${b}`, `v${c}`] as const;
        faces[`f${i / 3}`] = {
          vertices: [...keys],
          uv: {
            [keys[0]]: [(el.uvs[a * 2] ?? 0) * mw, (1 - (el.uvs[a * 2 + 1] ?? 0)) * mh],
            [keys[1]]: [(el.uvs[b * 2] ?? 0) * mw, (1 - (el.uvs[b * 2 + 1] ?? 0)) * mh],
            [keys[2]]: [(el.uvs[c * 2] ?? 0) * mw, (1 - (el.uvs[c * 2 + 1] ?? 0)) * mh],
          },
          texture: texIndex(el.textureId),
        };
      }
      elements.push({
        uuid: el.id,
        name: el.name,
        type: 'mesh',
        visibility: el.visible !== false,
        origin: blockToBb(el.pivot),
        rotation: [...el.rotation],
        vertices,
        faces,
      });
    }
  }

  const pngEntry = (id: number, name: string, t: StudioTexture, layer: TextureLayer, visible: boolean) => ({
    id: String(id), name, mode: 'bitmap', visible, width: t.width, height: t.height, uv_width: t.width, uv_height: t.height,
    source: `data:image/png;base64,${bytesToBase64(encodeLayerPng(t, layer))}`,
  });
  const textures: Record<string, unknown>[] = slots
    // One texture per slot (face `texture` = slot index); Inactive/Emission layers follow as `<name>_inactive/_emissions`.
    ? slots.map((t, i) => pngEntry(i, t.name, t, 'on', true))
    : [];
  if (slots) {
    for (const t of slots) {
      const base = t.name.replace(/\.png$/i, '');
      if (layerHasPixels(t, 'off')) textures.push(pngEntry(textures.length, `${base}_inactive.png`, t, 'off', false));
      if (layerHasPixels(t, 'em')) textures.push(pngEntry(textures.length, `${base}_emissions.png`, t, 'em', false));
    }
  }
  if (!slots) textures.push(
    {
      id: '0',
      name: `${project.meta.blockId}_active`,
      mode: 'bitmap',
      visible: true,
      width,
      height,
      uv_width: width,
      uv_height: height,
      source: `data:image/png;base64,${bytesToBase64(encodeLayerPng(project.texture, 'on'))}`,
    },
  );
  if (!slots && layerHasPixels(project.texture, 'off')) {
    textures.push({
      id: '1',
      name: `${project.meta.blockId}_inactive`,
      mode: 'bitmap',
      visible: false,
      width,
      height,
      uv_width: width,
      uv_height: height,
      source: `data:image/png;base64,${bytesToBase64(encodeLayerPng(project.texture, 'off'))}`,
    });
  }
  if (!slots && layerHasPixels(project.texture, 'em')) {
    textures.push({
      id: '2',
      name: `${project.meta.blockId}_emissions`,
      mode: 'bitmap',
      visible: false,
      width,
      height,
      uv_width: width,
      uv_height: height,
      source: `data:image/png;base64,${bytesToBase64(encodeLayerPng(project.texture, 'em'))}`,
    });
  }

  return JSON.stringify(
    {
      meta: { format_version: '4.10', model_format: 'free', box_uv: false },
      name: project.meta.blockId,
      resolution: { width, height },
      elements,
      outliner: buildBbOutliner(project),
      textures,
      spacebox_meta: project.meta,
    },
    null,
    2,
  );
}

export function importBbmodel(jsonText: string): StudioProject {
  const raw = JSON.parse(jsonText) as Record<string, unknown>;
  const res = (raw.resolution as { width?: number; height?: number } | undefined) ?? {};
  const texSize = nearestStudioTexSize(Number(res.width ?? 64) || 64, Number(res.height ?? 64) || 64);
  const texture = createStudioTexture(texSize);

  const rawTexs = Array.isArray(raw.textures) ? (raw.textures as Record<string, unknown>[]) : [];
  const layerOfName = (n: string): TextureLayer | null => {
    const name = n.toLowerCase().replace(/\.png$/i, '');
    return name.includes('emission') || name.endsWith('_em') ? 'em' : name.includes('inactive') || name.endsWith('_off') ? 'off' : null;
  };
  // Two or more ordinary textures = a multi-texture model: every one becomes a slot at its own size.
  const onTexIdx = rawTexs.map((t, i) => (layerOfName(String(t.name ?? '')) ? -1 : i)).filter((i) => i >= 0);
  const slotByTexIdx = new Map<number, StudioTextureSlot>();
  const uvScaleByTexIdx = new Map<number, [number, number]>();
  if (onTexIdx.length >= 2) {
    const decodeAny = (src: string): { w: number; h: number; rgba: Uint8Array } | null => {
      if (!src.includes('base64,')) return null;
      try {
        const bytes = base64ToBytes(src);
        const info = decode(bytes);
        return { w: info.width, h: info.height, rgba: decodePngToRgba(bytes, info.width, info.height) };
      } catch { return null; }
    };
    for (const i of onTexIdx) {
      const t = rawTexs[i]!;
      const img = decodeAny(String(t.source ?? ''));
      const w = img?.w ?? (Number(t.width ?? res.width ?? 16) || 16);
      const h = img?.h ?? (Number(t.height ?? res.height ?? 16) || 16);
      const slot = createTextureSlot(String(t.name ?? `texture_${i}.png`), w, h);
      if (img) slot.on = img.rgba;
      slotByTexIdx.set(i, slot);
      const uvW = Number(t.uv_width ?? res.width ?? w) || w;
      const uvH = Number(t.uv_height ?? res.height ?? h) || h;
      uvScaleByTexIdx.set(i, [w / uvW, h / uvH]);
    }
    for (let i = 0; i < rawTexs.length; i++) {
      const t = rawTexs[i]!;
      const layer = layerOfName(String(t.name ?? ''));
      if (!layer) continue;
      const base = String(t.name ?? '').toLowerCase().replace(/\.png$/i, '').replace(/_(inactive|off|emissions?|em)$/, '');
      const target = [...slotByTexIdx.values()].find((sl) => sl.name.toLowerCase().replace(/\.png$/i, '') === base) ?? [...slotByTexIdx.values()][0]!;
      const src = String(t.source ?? '');
      if (!src.includes('base64,')) continue;
      try { target[layer] = decodePngToRgba(base64ToBytes(src), target.width, target.height); } catch { /* skip */ }
    }
  }
  const multiSlots = slotByTexIdx.size >= 2 ? [...slotByTexIdx.values()] : null;
  const slotIdOf = (texIdx: unknown): string | undefined => {
    if (!multiSlots) return undefined;
    const n = Number(texIdx);
    return (Number.isInteger(n) ? slotByTexIdx.get(n) : undefined)?.id ?? multiSlots[0]!.id;
  };
  const uvScaleOf = (texIdx: unknown): [number, number] => (multiSlots ? uvScaleByTexIdx.get(Number(texIdx)) ?? [1, 1] : [1, 1]);
  for (let i = 0; i < rawTexs.length && !multiSlots; i++) {
    const t = rawTexs[i]!;
    const src = typeof t.source === 'string' ? t.source : '';
    if (!src.includes('base64,')) continue;
    const pngBytes = base64ToBytes(src);
    const name = String(t.name ?? '').toLowerCase();
    const target: TextureLayer =
      name.includes('emissions') || name.endsWith('_em') ? 'em'
        : name.includes('inactive') || name.endsWith('_off') ? 'off'
          : i === 1 && rawTexs.length >= 2 ? 'off'
            : i === 2 && rawTexs.length >= 3 ? 'em'
              : 'on';
    try {
      texture[target] = decodePngToRgba(pngBytes, texSize, texSize);
    } catch { /* skip corrupt texture */ }
  }

  const rawEls = Array.isArray(raw.elements) ? (raw.elements as Record<string, unknown>[]) : [];
  // Detect whether X or Z was authored in Minecraft [0..16] instead of Blockbench centered [-8..8].
  let maxAbsX = 0, minX = Infinity, maxAbsZ = 0, minZ = Infinity;
  for (const e of rawEls) {
    const f = Array.isArray(e.from) ? (e.from as number[]) : null;
    const t = Array.isArray(e.to) ? (e.to as number[]) : null;
    if (f && t) {
      minX = Math.min(minX, f[0] ?? 0, t[0] ?? 0); maxAbsX = Math.max(maxAbsX, f[0] ?? 0, t[0] ?? 0);
      minZ = Math.min(minZ, f[2] ?? 0, t[2] ?? 0); maxAbsZ = Math.max(maxAbsZ, f[2] ?? 0, t[2] ?? 0);
    }
  }
  const shiftX = minX >= -0.001 && maxAbsX > 8.001 ? -8 : 0;
  const shiftZ = minZ >= -0.001 && maxAbsZ > 8.001 ? -8 : 0;
  const convPoint = (p: readonly number[] | undefined): V3 => {
    const a = p ?? [0, 8, 0];
    return bbToBlock([(a[0] ?? 0) + shiftX, a[1] ?? 8, (a[2] ?? 0) + shiftZ]);
  };

  const elements: StudioElement[] = [];
  for (const e of rawEls) {
    const id = typeof e.uuid === 'string' && e.uuid ? e.uuid : nextElementId('el');
    const name = typeof e.name === 'string' && e.name ? e.name : 'Element';
    const visible = e.visibility !== false;
    const pivot = convPoint(e.origin as number[] | undefined);
    const rotRaw = Array.isArray(e.rotation) ? (e.rotation as number[]) : [0, 0, 0];
    const rotation: V3 = [rotRaw[0] ?? 0, rotRaw[1] ?? 0, rotRaw[2] ?? 0];

    if (e.spacebox_cylinder && typeof e.spacebox_cylinder === 'object') {
      const sc = e.spacebox_cylinder as Record<string, unknown>;
      const scUv = (sc.uv as Record<string, UVRectPx>) ?? {};
      const cylFaces = e.faces && typeof e.faces === 'object'
        ? (e.faces as Record<string, { texture?: unknown }>)
        : {};
      const firstCylTex = Object.values(cylFaces)[0]?.texture;
      const cylTexId = slotIdOf(firstCylTex);
      elements.push({
        id,
        kind: 'cylinder',
        name,
        visible,
        center: (Array.isArray(sc.center) ? sc.center : [0, 0, 0]) as V3,
        radiusTop: Number(sc.radiusTop ?? 0.2),
        radiusBottom: Number(sc.radiusBottom ?? 0.2),
        height: Number(sc.height ?? 0.5),
        segments: Number(sc.segments ?? 12),
        axis: (sc.axis as AxisName) ?? 'y',
        pivot,
        rotation,
        ...(cylTexId ? { textureId: cylTexId } : {}),
        uv: {
          side: [...(scUv.side ?? [0, 0, 16, 8])] as UVRectPx,
          top: [...(scUv.top ?? [16, 0, 24, 8])] as UVRectPx,
          bottom: [...(scUv.bottom ?? [24, 0, 32, 8])] as UVRectPx,
        },
      });
      continue;
    }

    if (e.type === 'mesh' && e.vertices && e.faces) {
      const verts = e.vertices as Record<string, number[]>;
      const bbFaces = e.faces as Record<string, { vertices?: string[]; uv?: Record<string, number[]>; texture?: unknown }>;
      const positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
      const firstTex = Object.values(bbFaces)[0]?.texture;
      const meshTexId = slotIdOf(firstTex);
      const meshSlot = meshTexId ? multiSlots!.find((t) => t.id === meshTexId)! : null;
      const [msx, msy] = uvScaleOf(firstTex);
      const uvW = meshSlot ? meshSlot.width / msx : texSize, uvH = meshSlot ? meshSlot.height / msy : texSize;
      for (const f of Object.values(bbFaces)) {
        const vk = f.vertices ?? [];
        if (vk.length < 3) continue;
        for (let i = 1; i + 1 < vk.length; i++) {
          const triKeys = [vk[0]!, vk[i]!, vk[i + 1]!] as const;
          const pts = triKeys.map((k) => convPoint(verts[k]));
          const n = normalize(cross(sub(pts[1]!, pts[0]!), sub(pts[2]!, pts[0]!)));
          for (let k = 0; k < 3; k++) {
            const idx = positions.length / 3;
            const pt = pts[k]!;
            const pxUv = f.uv?.[triKeys[k]!] ?? [0, 0];
            positions.push(pt[0], pt[1], pt[2]);
            uvs.push((pxUv[0] ?? 0) / uvW, 1 - (pxUv[1] ?? 0) / uvH);
            normals.push(n[0], n[1], n[2]);
            indices.push(idx);
          }
        }
      }
      elements.push({ id, kind: 'mesh', name, visible, pivot, rotation, positions, uvs, normals, indices, ...(meshTexId ? { textureId: meshTexId } : {}) });
      continue;
    }

    const from = convPoint(e.from as number[] | undefined);
    const to = convPoint(e.to as number[] | undefined);
    const rawFaces = (e.faces as Record<string, Record<string, unknown>> | undefined) ?? {};
    const faces = {} as Record<StudioFaceName, StudioFaceUv>;
    for (const fName of FACE_ORDER) {
      const rf = rawFaces[fName];
      if (!rf) {
        faces[fName] = { uv: [0, 0, Math.min(16, texSize), Math.min(16, texSize)], rotation: 0, hidden: Object.keys(rawFaces).length > 0 };
      } else {
        const u = Array.isArray(rf.uv) ? (rf.uv as number[]) : [0, 0, 16, 16];
        const r = Number(rf.rotation ?? 0);
        const rot = (r === 90 || r === 180 || r === 270 ? r : 0) as 0 | 90 | 180 | 270;
        const [sx, sy] = uvScaleOf(rf.texture);
        const texId = slotIdOf(rf.texture);
        const rep = Array.isArray(rf.spacebox_repeat) ? (rf.spacebox_repeat as number[]) : null;
        faces[fName] = {
          uv: [(u[0] ?? 0) * sx, (u[1] ?? 0) * sy, (u[2] ?? 16) * sx, (u[3] ?? 16) * sy],
          rotation: rot,
          ...(texId ? { textureId: texId } : {}),
          ...(rep ? { repeat: [Number(rep[0]) || 1, Number(rep[1]) || 1] as [number, number] } : {}),
        };
      }
    }
    const box: StudioBox = { id, kind: 'box', name, visible, from, to, pivot, rotation, faces };
    const boxUv = e.box_uv === true || (e.box_uv === undefined && (raw.meta as { box_uv?: boolean } | undefined)?.box_uv === true);
    if (boxUv) {
      const off = Array.isArray(e.uv_offset) ? (e.uv_offset as number[]) : [0, 0];
      box.uvMode = 'box';
      box.boxUvOffset = [Number(off[0]) || 0, Number(off[1]) || 0];
      if (!e.faces) applyBoxUv(box);
    }
    elements.push(box);
  }

  const savedMeta = (raw.spacebox_meta && typeof raw.spacebox_meta === 'object' && !Array.isArray(raw.spacebox_meta))
    ? (raw.spacebox_meta as Partial<StudioBlockMeta>)
    : undefined;
  const rawName = String(raw.name ?? 'custom_block');
  const cleanId = rawName.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '') || 'custom_block';
  const meta: StudioBlockMeta = {
    ...(savedMeta ?? {}),
    modId: savedMeta?.modId ?? 'studio_mod',
    modName: savedMeta?.modName ?? 'Studio Custom Pack',
    author: savedMeta?.author ?? 'Spacebox Studio',
    version: savedMeta?.version ?? '0.1.0',
    blockId: savedMeta?.blockId ?? cleanId,
    name: (savedMeta?.name ?? rawName).slice(0, 20) || 'Custom Block',
    description: (savedMeta?.description ?? 'Custom sculpted block exported from Spacebox Studio.').replace(/\d+/g, '').slice(0, 72),
    category: savedMeta?.category ?? 'building',
    type: savedMeta?.type ?? 'cube',
    mass: clamp(Number(savedMeta?.mass ?? 4), 1, 255),
    durability: clamp(Number(savedMeta?.durability ?? 50), 1, 255),
    powerToDrill: clamp(Number(savedMeta?.powerToDrill ?? 2), 0, 255),
    isTransparent: savedMeta?.isTransparent ?? true,
    frontDirection: savedMeta?.frontDirection ?? { x: 0, y: 0, z: 1 },
    sound: savedMeta?.sound ?? 'placeMetal',
    makes: clamp(Number(savedMeta?.makes ?? 1), 1, 255),
    ingredients: savedMeta?.ingredients?.length ? savedMeta.ingredients : [{ item: 'iron_panels', qty: 2 }],
  };

  const groups = parseBbOutliner(raw.outliner);
  if (multiSlots) return { meta, elements, texture: multiSlots[0]!, textures: multiSlots, ...(groups ? { groups } : {}) };
  return { meta, elements, texture, ...(groups ? { groups } : {}) };
}

/** Blockbench outliner from `project.groups` (elements not in any group are listed at the top level). */
function buildBbOutliner(project: StudioProject): Array<string | Record<string, unknown>> {
  const ids = new Set(project.elements.map((e) => e.id));
  const used = new Set<string>();
  const conv = (g: StudioGroup): Record<string, unknown> => ({
    name: g.name,
    uuid: g.id,
    origin: blockToBb(g.origin ?? [0, 0, 0]),
    children: g.children
      .map((c) => (typeof c === 'string' ? (ids.has(c) ? (used.add(c), c) : null) : conv(c)))
      .filter((c): c is string | Record<string, unknown> => c !== null),
  });
  const out: Array<string | Record<string, unknown>> = (project.groups ?? []).map(conv);
  for (const e of project.elements) if (!used.has(e.id)) out.push(e.id);
  return out;
}

/** Groups from a Blockbench outliner, or undefined when it is a flat list. */
function parseBbOutliner(raw: unknown): StudioGroup[] | undefined {
  if (!Array.isArray(raw) || !raw.some((c) => c && typeof c === 'object')) return undefined;
  const conv = (g: Record<string, unknown>): StudioGroup => ({
    id: typeof g.uuid === 'string' ? g.uuid : nextElementId('group'),
    name: String(g.name ?? 'group'),
    ...(Array.isArray(g.origin) ? { origin: bbToBlock(g.origin as [number, number, number]) } : {}),
    children: (Array.isArray(g.children) ? g.children : [])
      .map((c: unknown) => (typeof c === 'string' ? c : c && typeof c === 'object' ? conv(c as Record<string, unknown>) : null))
      .filter((c): c is string | StudioGroup => c !== null),
  });
  return (raw as unknown[]).filter((c) => c && typeof c === 'object').map((c) => conv(c as Record<string, unknown>));
}

/**
 * Box UV: lays the six faces of `el` out as one classic unfolded net at `el.boxUvOffset`, `pxPerBlock` pixels per
 * block (16 = Blockbench's default). Row 1: up, down; row 2: east, north, west, south.
 */
export function applyBoxUv(el: StudioBox, pxPerBlock: number = el.boxUvDensity ?? 16): void {
  const [u, v] = el.boxUvOffset ?? [0, 0];
  const w = Math.abs(el.to[0] - el.from[0]) * pxPerBlock;
  const h = Math.abs(el.to[1] - el.from[1]) * pxPerBlock;
  const d = Math.abs(el.to[2] - el.from[2]) * pxPerBlock;
  const r = (x0: number, y0: number, x1: number, y1: number): UVRectPx => [round4(u + x0), round4(v + y0), round4(u + x1), round4(v + y1)];
  const set = (f: StudioFaceName, uv: UVRectPx) => { el.faces[f].uv = uv; el.faces[f].rotation = 0; };
  set('up', r(d, 0, d + w, d));
  set('down', r(d + w, d, d + 2 * w, 0));
  set('east', r(0, d, d, d + h));
  set('north', r(d, d, d + w, d + h));
  set('west', r(d + w, d, 2 * d + w, d + h));
  set('south', r(2 * d + w, d, 2 * d + 2 * w, d + h));
}

// ---------- Spacebox v0.1.5.1 Schema Validation & Extension Builder ----------

const ASCII_PRINTABLE = /^[\x20-\x7E]*$/;
const LOWER_ID = /^[a-z][a-z0-9_]*$/;

export function validateStudioProject(project: StudioProject): StudioValidationResult {
  const errors: string[] = [];
  const m = project.meta;

  const checkAscii = (field: string, val: string) => {
    if (!ASCII_PRINTABLE.test(val)) errors.push(`${field} must contain only printable 7-bit ASCII characters.`);
  };

  checkAscii('ModId', m.modId);
  checkAscii('ModName', m.modName);
  checkAscii('Author', m.author);
  checkAscii('Block ID', m.blockId);
  checkAscii('Block Name', m.name);
  checkAscii('Description', m.description);

  if (!LOWER_ID.test(m.modId)) errors.push('ModId must match ^[a-z][a-z0-9_]*$.');
  if (!LOWER_ID.test(m.blockId)) errors.push('Block ID must match ^[a-z][a-z0-9_]*$.');
  if (!m.modName.trim()) errors.push('ModName must not be empty.');
  if (!m.name.trim()) errors.push('Block Name must not be empty.');
  if (m.name.length > 20) errors.push(`Block Name must be <= 20 chars (got ${m.name.length}).`);
  if (m.description.length > 72) errors.push(`Description must be <= 72 chars (got ${m.description.length}).`);
  if (/\d/.test(m.description)) errors.push('Description must not contain digits (Spacebox adds stats automatically).');
  if (!Number.isInteger(m.mass) || m.mass < 1 || m.mass > 255) errors.push('Mass must be an integer in 1..255.');
  if (!Number.isInteger(m.durability) || m.durability < 1 || m.durability > 255) errors.push('Durability must be an integer in 1..255.');
  if (!Number.isInteger(m.powerToDrill) || m.powerToDrill < 0 || m.powerToDrill > 255) errors.push('PowerToDrill must be an integer in 0..255.');
  if (project.elements.length === 0) errors.push('Model must contain at least one 3D element.');

  return { valid: errors.length === 0, errors };
}

/** Renders a 128x128 Extension icon using a center crop/upscale of the block's Active layer + steel bevel frame. */
export function renderStudioModIcon(tex: StudioTexture): Uint8Array {
  const S = 128;
  const rgba = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const di = (y * S + x) * 4;
      const border = Math.min(x, y, S - 1 - x, S - 1 - y);
      if (border < 6) {
        const hi = x < 6 || y < 6;
        rgba[di] = hi ? 130 : 42;
        rgba[di + 1] = hi ? 142 : 48;
        rgba[di + 2] = hi ? 160 : 58;
        rgba[di + 3] = 255;
      } else if (border < 9) {
        rgba[di] = 232; rgba[di + 1] = 163; rgba[di + 2] = 33; rgba[di + 3] = 255;
      } else {
        const sx = Math.min(tex.width - 1, Math.floor(((x - 9) * tex.width) / (S - 18)));
        const sy = Math.min(tex.height - 1, Math.floor(((y - 9) * tex.height) / (S - 18)));
        const c = readPixel(tex, 'on', sx, sy);
        if (c[3] > 20) {
          rgba[di] = c[0]; rgba[di + 1] = c[1]; rgba[di + 2] = c[2]; rgba[di + 3] = 255;
        } else {
          rgba[di] = 20; rgba[di + 1] = 25; rgba[di + 2] = 35; rgba[di + 3] = 255;
        }
      }
    }
  }
  return encode({ width: S, height: S, data: rgba, channels: 4, depth: 8 });
}

const enc = new TextEncoder();
const jsonBytes = (v: unknown): Uint8Array => enc.encode(JSON.stringify(v, null, 2) + '\n');
const allFaces = (name: string) => ({ All: name, Up: name, Down: name, Left: name, Right: name, Forward: name, Back: name });

export function typeSectionFor(type: StudioBlockType): Record<string, unknown> {
  switch (type) {
    case 'generator': return { Generator: { Power: 60 } };
    case 'thruster': return { Thruster: { Force: 180, Power: 20, NozzleLength: 2 } };
    case 'door': return { Door: { MoveDirection: 'Up', Speed: 2.5, OpenTime: 3, AutoClose: true } };
    case 'storage': return { StorageSize: { x: 4, y: 3 } };
    case 'explosive': return { Explosive: { Radius: 6, Damage: 120 } };
    case 'cannon': return { Cannon: { Projectile: 'p_cannon_light', ReloadTime: 0.6, Power: 15 } };
    case 'shipconsole': return { Console: { Buttons: 8, Power: 15 } };
    case 'oxygengenerator': return { OxygenGenerator: { WaterItem: 'water', TankCapacity: 50, WaterConsumeInterval: 120, WaterFillInterval: 1 } };
    case 'furnace': return { Processing: { Power: 20, RecipeType: 'furnace' } };
    case 'crusher': return { Processing: { Power: 25, RecipeType: 'crusher' } };
    default: return {};
  }
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Builds the canonical Spacebox `BlockJSON` payload for a custom block project, layering:
 * 1. `typeSectionFor(meta.type)` defaults,
 * 2. `meta.rawBlockJson` (preserving Spacebox 0.1.6 & unrecognized fields),
 * 3. core `StudioBlockMeta` fields,
 * 4. explicit typed section overrides (`door`, `cannon`, `storageSize`, `generator`, `explosive`, etc.).
 */
export function buildCustomBlockJsonPayload(
  meta: StudioBlockMeta,
  opts: {
    modelName: string;
    nativeCube: { texturesJson: Record<string, unknown> } | null;
    texName: string;
    texOffName: string;
    hasOff: boolean;
  },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(typeSectionFor(meta.type))) {
    out[k] = isPlainObj(v) ? { ...v } : v;
  }
  if (isPlainObj(meta.rawBlockJson)) {
    for (const [k, v] of Object.entries(meta.rawBlockJson)) {
      if (isPlainObj(out[k]) && isPlainObj(v)) {
        out[k] = { ...(out[k] as Record<string, unknown>), ...v };
      } else {
        out[k] = v;
      }
    }
  }

  const spaceboxType = meta.type === 'cube' ? (meta.rawType || 'block') : meta.type;
  out.ID = meta.blockId;
  out.Name = meta.name;
  out.Description = meta.description;
  out.Category = meta.category || 'building';
  out.Type = spaceboxType;
  if (opts.nativeCube) {
    delete out.Model;
  } else {
    out.Model = opts.modelName;
  }
  out.IsTransparent = meta.isTransparent;
  out.FrontDirection = meta.frontDirection;
  out.Mass = meta.mass;
  out.Durability = meta.durability;
  out.PowerToDrill = meta.powerToDrill;
  if (typeof meta.efficiency === 'number' && meta.efficiency !== 1) {
    out.Efficiency = meta.efficiency;
  } else if (meta.efficiency === 1) {
    delete out.Efficiency;
  }
  out.Textures = opts.nativeCube
    ? opts.nativeCube.texturesJson
    : opts.hasOff
    ? { Active: allFaces(opts.texName), Inactive: allFaces(opts.texOffName) }
    : { Active: allFaces(opts.texName) };
  out.Sounds = {
    ...(isPlainObj(out.Sounds) ? out.Sounds : {}),
    ...(isPlainObj(meta.sounds) ? meta.sounds : {}),
    Place: meta.sound || meta.sounds?.Place || 'placeMetal',
  };

  const mergeSec = (key: string, sec: unknown): void => {
    if (!isPlainObj(sec)) return;
    out[key] = isPlainObj(out[key]) ? { ...(out[key] as Record<string, unknown>), ...sec } : { ...sec };
  };

  mergeSec('Size', meta.size);
  if (typeof meta.textureFit === 'boolean') out.TextureFit = meta.textureFit;
  if (typeof meta.cellPixels === 'number') out.CellPixels = meta.cellPixels;
  mergeSec('Frame', meta.frame);
  mergeSec('Sign', meta.sign);
  mergeSec('Door', meta.door);
  mergeSec('Cannon', meta.cannon);
  mergeSec('Explosive', meta.explosive);
  mergeSec('Generator', meta.generator);
  mergeSec('StorageSize', meta.storageSize);
  mergeSec('Disassembler', meta.disassembler);
  if (typeof meta.drop === 'string' && meta.drop) out.Drop = meta.drop;
  if (typeof meta.dropQuantity === 'number') out.DropQuantity = meta.dropQuantity;
  if (meta.lightColor !== undefined) out.LightColor = meta.lightColor;
  if (typeof meta.rotation === 'string' && meta.rotation) out.Rotation = meta.rotation;
  if (typeof meta.thrusterForce === 'number') out.ThrusterForce = meta.thrusterForce;
  mergeSec('Torques', meta.torques);

  return out;
}

const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Returns true when this project represents a native 1x1x1 Spacebox cubic block (1-Face All or 6-Face Unfolded Cube). */
export function shouldExportAsNativeCube(project: StudioProject): boolean {
  const m = project.meta;
  if (m.isPatch || m.modelObj) return false;
  if (m.cubeMapping !== 'single' && m.cubeMapping !== 'six_face') return false;
  if (project.elements.length !== 1) return false;
  const el = project.elements[0]!;
  if (el.kind !== 'box') return false;
  return el.rotation[0] === 0 && el.rotation[1] === 0 && el.rotation[2] === 0;
}

/**
 * Emits PNG texture files + Spacebox `Textures` JSON for a native cubic block (`1-Face` or `6-Face`),
 * deduplicating byte-identical face buffers automatically. Returns null if the block requires a `.obj` model.
 */
export function emitNativeCubeBlockFiles(
  projectIn: StudioProject,
  dir: string,
  files: Record<string, Uint8Array>,
): { texturesJson: Record<string, unknown>; iconTexture: StudioTexture } | null {
  if (!shouldExportAsNativeCube(projectIn)) return null;
  const id = projectIn.meta.blockId;
  const mode = detectCubeMapping(projectIn);
  if (mode === 'six_face') {
    const box = projectIn.elements[0] as StudioBox;
    const activeMap: Record<string, string> = {};
    const inactiveMap: Record<string, string> = {};
    const uniqueFaces: Array<{ tex: StudioTexture; name: string; offName: string; hasOff: boolean }> = [];

    const extractFaceTex = (sf: StudioFaceName): StudioTexture => {
      const slot = findTextureSlot(projectIn, box.faces[sf].textureId);
      const uv = box.faces[sf].uv;
      const rot = box.faces[sf].rotation ?? 0;
      if (rot === 0 && uv[0] === 0 && uv[1] === 0 && uv[2] === slot.width && uv[3] === slot.height) {
        return slot;
      }
      const w = clamp(Math.round(Math.abs(uv[2] - uv[0])) || slot.width, 16, 1024);
      const h = clamp(Math.round(Math.abs(uv[3] - uv[1])) || slot.height, 16, 1024);
      const out: StudioTexture = {
        width: w,
        height: h,
        on: new Uint8Array(w * h * 4),
        off: new Uint8Array(w * h * 4),
        em: new Uint8Array(w * h * 4),
      };
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [ox, oy] = faceTexelAt(uv, rot, (x + 0.5) / w, (y + 0.5) / h);
          const sxp = clamp(Math.floor(ox), 0, slot.width - 1);
          const syp = clamp(Math.floor(oy), 0, slot.height - 1);
          const si = (syp * slot.width + sxp) * 4;
          const di = (y * w + x) * 4;
          for (const l of ['on', 'off', 'em'] as const) {
            out[l][di] = slot[l][si]!;
            out[l][di + 1] = slot[l][si + 1]!;
            out[l][di + 2] = slot[l][si + 2]!;
            out[l][di + 3] = slot[l][si + 3]!;
          }
        }
      }
      return out;
    };

    for (const cell of CUBE_CROSS_LAYOUT) {
      const ft = extractFaceTex(cell.studioFace);
      const existing = uniqueFaces.find(
        (u) =>
          u.tex.width === ft.width &&
          u.tex.height === ft.height &&
          bytesEqual(u.tex.on, ft.on) &&
          bytesEqual(u.tex.off, ft.off) &&
          bytesEqual(u.tex.em, ft.em),
      );
      if (existing) {
        activeMap[cell.spaceboxFace] = existing.name;
        inactiveMap[cell.spaceboxFace] = existing.hasOff ? existing.offName : existing.name;
      } else {
        const name = `${id}_${cell.spaceboxFace.toLowerCase()}`;
        const offName = `${name}Off`;
        const hasOff = layerHasPixels(ft, 'off');
        const hasEm = layerHasPixels(ft, 'em');
        files[`${dir}/${name}.png`] = encodeLayerPng(ft, 'on');
        if (hasOff) files[`${dir}/${offName}.png`] = encodeLayerPng(ft, 'off');
        if (hasEm) files[`${dir}/Emissions/${name}.png`] = encodeLayerPng(ft, 'em');
        uniqueFaces.push({ tex: ft, name, offName, hasOff });
        activeMap[cell.spaceboxFace] = name;
        inactiveMap[cell.spaceboxFace] = hasOff ? offName : name;
      }
    }

    const anyOff = uniqueFaces.some((u) => u.hasOff);
    const iconTex = extractFaceTex('south');
    return {
      texturesJson: anyOff ? { Active: activeMap, Inactive: inactiveMap } : { Active: activeMap },
      iconTexture: iconTex,
    };
  }

  const project = flattenTextureSlots(projectIn);
  const { texture } = project;
  const texName = projectIn.meta.texName || `${id}Tex`;
  const hasOff = layerHasPixels(texture, 'off');
  const hasEm = layerHasPixels(texture, 'em');
  const texOffName = texName.endsWith('_off') ? texName : `${texName}Off`;
  files[`${dir}/${texName}.png`] = encodeLayerPng(texture, 'on');
  if (hasOff) files[`${dir}/${texOffName}.png`] = encodeLayerPng(texture, 'off');
  if (hasEm) files[`${dir}/Emissions/${texName}.png`] = encodeLayerPng(texture, 'em');
  return {
    texturesJson: hasOff ? { Active: { All: texName }, Inactive: { All: texOffName } } : { Active: { All: texName } },
    iconTexture: texture,
  };
}

export function buildCustomBlockModFiles(projectIn: StudioProject): Record<string, Uint8Array> {
  const project = flattenTextureSlots(projectIn);
  const check = validateStudioProject(project);
  if (!check.valid) throw new Error(`Invalid Spacebox project:\n- ${check.errors.join('\n- ')}`);

  const { meta, texture } = project;
  const id = meta.blockId;
  const modelName = id;
  const texName = `${id}Tex`;
  const hasOff = layerHasPixels(texture, 'off');
  const hasEm = layerHasPixels(texture, 'em');
  const texOffName = `${texName}Off`;
  const blockDir = `Blocks/Custom/${id}`;

  const files: Record<string, Uint8Array> = {};
  files['config.json'] = jsonBytes({
    ModId: meta.modId,
    ModName: meta.modName,
    Description: meta.description || 'Custom block mod created with Spacebox Studio.',
    Author: meta.author || 'Spacebox Studio',
    Version: meta.version || '0.1.0',
    Extends: 'default',
    Includes: [],
    ItemsOnStart: [],
  });

  const nativeCube = emitNativeCubeBlockFiles(projectIn, blockDir, files);
  files['icon.png'] = renderStudioModIcon(nativeCube ? nativeCube.iconTexture : texture);
  if (!nativeCube) {
    files[`Models/Blocks/${modelName}.obj`] = enc.encode(compileProjectToObj(project));
    files[`${blockDir}/${texName}.png`] = encodeLayerPng(texture, 'on');
    if (hasOff) files[`${blockDir}/${texOffName}.png`] = encodeLayerPng(texture, 'off');
    if (hasEm) files[`${blockDir}/Emissions/${texName}.png`] = encodeLayerPng(texture, 'em');
  }

  const blockJson = buildCustomBlockJsonPayload(meta, {
    modelName,
    nativeCube,
    texName,
    texOffName,
    hasOff,
  });
  files[`${blockDir}/${id}.json`] = jsonBytes(blockJson);

  const ingredients = (meta.ingredients.length ? meta.ingredients : [{ item: 'iron_panels', qty: 2 }])
    .map((ing) => ({ Item: ing.item, Quantity: clamp(Math.round(ing.qty), 1, 255) }));
  files[`${blockDir}/blueprint.json`] = jsonBytes({
    Product: { Item: id, Quantity: clamp(Math.round(meta.makes), 1, 255) },
    Ingredients: ingredients,
  });
  files['Blocks/order.json'] = jsonBytes([id]);

  return files;
}

export function buildCustomBlockModZip(project: StudioProject): Uint8Array {
  const raw = buildCustomBlockModFiles(project);
  const rawFolder = project.meta.modName.replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '_').trim().replace(/^\.+|\.+$/g, '').trim();
  const folder = rawFolder && rawFolder !== '.' && rawFolder !== '..' ? rawFolder : (project.meta.modId || 'mod');
  const wrapped: Record<string, Uint8Array> = {};
  for (const [rel, bytes] of Object.entries(raw)) wrapped[`${folder}/${rel}`] = bytes;
  return zipSync(wrapped);
}

// ---------- Blockport GameSet registration ----------

export const STUDIO_TEX_ROOT = 'studio_custom/';

export interface RegisteredStudioBlock {
  gameSet: GameSet;
  block: SpaceboxBlock;
  texturePath: string;
  texturePng: Uint8Array;
  meshData: CompiledMeshData;
}

/**
 * Is this project a see-through pane (window, barrier, transparent plain cube)? Multi-part models and `.obj`
 * blocks are opaque geometry even when their JSON says `IsTransparent` (that flag only disables neighbour culling).
 */
export function isProjectGlass(project: StudioProject): boolean {
  const single = project.elements.length === 1 && project.elements[0]!.kind === 'box';
  return isGlassBlock({ ...project.meta, model: single ? undefined : 'elements' });
}

/** One box whose six faces each show the whole texture and no custom model: the game draws it as a normal block. */
export function isPlainCubeProject(project: StudioProject): boolean {
  if (project.meta.modelObj || project.elements.length !== 1) return false;
  const el = project.elements[0]!;
  if (el.kind !== 'box') return false;
  const W = project.texture.width, H = project.texture.height;
  return FACE_ORDER.every((f) => {
    const uv = el.faces[f].uv;
    return !el.faces[f].hidden && uv[0] === 0 && uv[1] === 0 && uv[2] === W && uv[3] === H;
  });
}

/** A copy whose box elements are divided by the block's Size, so a model registered with `size` is not scaled twice. */
function withSizeUnbaked(project: StudioProject): StudioProject {
  if (!project.meta.sizeBaked) return project;
  const c = blockCellSize(project.meta);
  const div = (v: V3): V3 => [v[0] / c.x, v[1] / c.y, v[2] / c.z];
  return {
    ...project,
    elements: project.elements.map((e) => (e.kind === 'box' ? { ...e, from: div(e.from), to: div(e.to), pivot: div(e.pivot) } : e)),
  };
}

export function registerCustomBlockInGameSet(gs: GameSet, projectIn: StudioProject): RegisteredStudioBlock {
  const project = flattenTextureSlots(projectIn);
  const id = project.meta.blockId;
  const modId = project.meta.modId || 'studio_mod';
  const modelName = project.meta.modelName || id;
  const fullId = `${modId}:${id}`;
  const texturePng = encodeLayerPng(project.texture, 'on');
  let color: RGB | null = null;
  try { color = averageColor(texturePng); } catch { color = [160, 170, 185]; }
  const texturePath = `${STUDIO_TEX_ROOT}${modId}/${id}Tex.png`;

  const existingPatchTarget = project.meta.isPatch
    ? gs.blocks.find((b) => b.localId === id)
    : undefined;
  const cells = blockCellSize(project.meta);
  const glass = isProjectGlass(project);
  // Plain cubes keep the engine's own block rendering (full per-face textures); only real models get a custom mesh.
  const plain = isPlainCubeProject(project);

  const block: SpaceboxBlock = existingPatchTarget
    ? {
        ...existingPatchTarget,
        model: modelName,
        transparent: existingPatchTarget.transparent || glass,
        color: color ?? existingPatchTarget.color,
        textures: { All: texturePath },
      }
    : {
        id: fullId,
        localId: id,
        name: project.meta.name,
        category: 'CustomStudio',
        size: [cells.x, cells.y, cells.z],
        transparent: glass,
        ...(plain ? {} : { model: modelName }),
        type: project.meta.type === 'cube' ? 'block' : project.meta.type,
        color: color ?? [160, 170, 185],
        textures: { All: texturePath },
        file: '',
      };

  const blocks = existingPatchTarget
    ? gs.blocks.map((b) => (b.id === existingPatchTarget.id ? block : b))
    : [...gs.blocks.filter((b) => b.id !== fullId), block].sort(
        (a, b) => a.category.localeCompare(b.category) || a.localId.localeCompare(b.localId),
      );
  const nextGs: GameSet = {
    ...gs,
    blocks,
    byId: new Map(blocks.map((b) => [b.id, b])),
    categories: [...new Set(blocks.map((b) => b.category))],
  };
  return {
    gameSet: nextGs,
    block,
    texturePath,
    texturePng,
    meshData: compileProjectMeshData(withSizeUnbaked(project)),
  };
}

export { STUDIO_PRESETS, createPresetProject, type StudioPresetInfo, type StudioPresetKey } from './model-studio-presets';


// ---------------------------------------------------------------------------------------------------------------
// Pixel-aligned box nets (multi-cell blocks, doors, frames). Each face gets its own rect sized cells * cellPx.
// ---------------------------------------------------------------------------------------------------------------

export interface NetFaceRequest {
  face: StudioFaceName;
  /** Rect size in pixels. */
  w: number;
  h: number;
}

/**
 * Packs face rects into the smallest square studio texture (32/64/128) with a skyline bottom-left packer.
 * Returns null when they do not fit in 128x128.
 */
export function packFaceRects(faces: readonly NetFaceRequest[]): { size: StudioTexSize; rects: Partial<Record<StudioFaceName, UVRectPx>> } | null {
  const order = faces.map((f, i) => ({ ...f, i })).sort((a, b) => b.h - a.h || b.w - a.w || a.i - b.i);
  for (const size of STUDIO_TEX_SIZES) {
    const sky = new Array<number>(size).fill(0);
    const rects: Partial<Record<StudioFaceName, UVRectPx>> = {};
    let ok = true;
    for (const f of order) {
      if (f.w > size || f.h > size) { ok = false; break; }
      let bestX = -1, bestY = Infinity;
      for (let x = 0; x + f.w <= size; x++) {
        let y = 0;
        for (let k = x; k < x + f.w; k++) if (sky[k]! > y) y = sky[k]!;
        if (y < bestY) { bestY = y; bestX = x; }
      }
      if (bestX < 0 || bestY + f.h > size) { ok = false; break; }
      for (let k = bestX; k < bestX + f.w; k++) sky[k] = bestY + f.h;
      rects[f.face] = [bestX, bestY, bestX + f.w, bestY + f.h];
    }
    if (ok) return { size, rects };
  }
  return null;
}

/**
 * Copies `src` (srcW x srcH RGBA, optionally a sub-rect) into `dstRect` of `dst` (dstW wide).
 * `tile` repeats the source at its native pixel size (Spacebox behaviour without `TextureFit`);
 * `fit` resamples nearest-neighbour to the rect. A source exactly the rect size is copied 1:1 either way.
 */
export function blitIntoRect(
  dst: Uint8Array, dstW: number, dstRect: UVRectPx,
  src: Uint8Array, srcW: number, srcH: number,
  mode: 'tile' | 'fit', srcRect: UVRectPx = [0, 0, srcW, srcH],
): void {
  const [dx0, dy0, dx1, dy1] = dstRect;
  const rw = dx1 - dx0, rh = dy1 - dy0;
  const sx0 = Math.max(0, Math.floor(srcRect[0])), sy0 = Math.max(0, Math.floor(srcRect[1]));
  const sw = Math.max(1, Math.min(srcW, Math.round(srcRect[2])) - sx0);
  const sh = Math.max(1, Math.min(srcH, Math.round(srcRect[3])) - sy0);
  for (let y = 0; y < rh; y++) {
    const sy = sy0 + (mode === 'tile' ? y % sh : Math.min(sh - 1, Math.floor((y * sh) / rh)));
    for (let x = 0; x < rw; x++) {
      const sx = sx0 + (mode === 'tile' ? x % sw : Math.min(sw - 1, Math.floor((x * sw) / rw)));
      const si = (sy * srcW + sx) * 4;
      const di = ((dy0 + y) * dstW + dx0 + x) * 4;
      dst[di] = src[si]!; dst[di + 1] = src[si + 1]!; dst[di + 2] = src[si + 2]!; dst[di + 3] = src[si + 3]!;
    }
  }
}

/** Face size of a box in blocks: [width, height] as the face is seen from outside. */
export function boxFaceDims(size: V3): Record<StudioFaceName, [number, number]> {
  const [dx, dy, dz] = size;
  return { north: [dx, dy], south: [dx, dy], east: [dz, dy], west: [dz, dy], up: [dx, dz], down: [dx, dz] };
}

/**
 * Lays out a pixel-aligned net for one box: every face rect is round(blocks * cellPx) pixels, halving cellPx until
 * the net fits a 128x128 texture. Thin faces (frames, signs) get at least 2 px.
 */
export function planBoxNet(size: V3, cellPx: number): { cellPx: number; size: StudioTexSize; rects: Record<StudioFaceName, UVRectPx> } | null {
  const dims = boxFaceDims(size);
  for (let cp = Math.max(4, Math.round(cellPx)); cp >= 4; cp = Math.floor(cp / 2)) {
    const req = FACE_ORDER.map((face) => ({
      face,
      w: Math.max(2, Math.round(dims[face][0] * cp)),
      h: Math.max(2, Math.round(dims[face][1] * cp)),
    }));
    const packed = packFaceRects(req);
    if (packed) return { cellPx: cp, size: packed.size, rects: packed.rects as Record<StudioFaceName, UVRectPx> };
  }
  return null;
}

/**
 * Auto-UV for a single box (blocks, doors, frames): a clean 6-face net at the box's current pixel density. Each
 * face's current art is moved into its new rect (copied 1:1 when the size matches, otherwise resampled), faces are
 * never swapped. Returns false when the project is not a single box or the net does not fit.
 */
export function unwrapSingleBoxNet(project: StudioProject): boolean {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return false;
  const el = project.elements[0] as StudioBox;
  const size: V3 = [0, 1, 2].map((a) => Math.max(1 / 64, Math.abs(el.to[a]! - el.from[a]!))) as V3;
  const dims = boxFaceDims(size);
  // Current pixel density: the densest face decides (a 64px face on 2 blocks = 32 px per block).
  let density = 0;
  for (const f of FACE_ORDER) {
    const uv = el.faces[f].uv;
    const [bw, bh] = dims[f];
    if (bw >= 0.5) density = Math.max(density, Math.abs(uv[2] - uv[0]) / bw);
    if (bh >= 0.5) density = Math.max(density, Math.abs(uv[3] - uv[1]) / bh);
  }
  const pow2 = [8, 16, 32, 64, 128, 256].reduce((best, v) => (Math.abs(v - density) < Math.abs(best - density) ? v : best), 32);
  const plan = planBoxNet(size, pow2);
  if (!plan) return false;
  const old = project.texture;
  const next = createStudioTexture(plan.size);
  for (const f of FACE_ORDER) {
    const src = [...el.faces[f].uv] as UVRectPx;
    const flipX = src[2] < src[0], flipY = src[3] < src[1];
    const sRect: UVRectPx = [Math.min(src[0], src[2]), Math.min(src[1], src[3]), Math.max(src[0], src[2]), Math.max(src[1], src[3])];
    const dRect = plan.rects[f];
    for (const layer of ['on', 'off', 'em'] as const) {
      blitIntoRect(next[layer], plan.size, dRect, old[layer], old.width, old.height, 'fit', sRect);
    }
    el.faces[f].uv = [flipX ? dRect[2] : dRect[0], flipY ? dRect[3] : dRect[1], flipX ? dRect[0] : dRect[2], flipY ? dRect[1] : dRect[3]];
  }
  project.texture = next;
  return true;
}

/**
 * Texture pixel (fractional, top-down) that face point (s, t) samples, with s left to right and t top to bottom as the
 * face is seen. Follows the face's UV rect, flips and rotation exactly like the mesh compiler.
 */
export function faceTexelAt(uv: UVRectPx, rotation: 0 | 90 | 180 | 270 | undefined, s: number, t: number): [number, number] {
  // Image corners in the compiler's order: bottom-left, bottom-right, top-right, top-left.
  const img: [number, number][] = [[uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]], [uv[0], uv[1]]];
  const shift = (((rotation ?? 0) / 90) | 0) & 3;
  const at = (i: number) => img[(i + shift) & 3]!;
  const bl = at(0), br = at(1), tr = at(2), tl = at(3);
  const x = tl[0] * (1 - s) * (1 - t) + tr[0] * s * (1 - t) + bl[0] * (1 - s) * t + br[0] * s * t;
  const y = tl[1] * (1 - s) * (1 - t) + tr[1] * s * (1 - t) + bl[1] * (1 - s) * t + br[1] * s * t;
  return [x, y];
}

/** Nearest-neighbour resample of one RGBA layer. */
function resampleLayer(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array {
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / dw));
      const si = (sy * sw + sx) * 4, di = (y * dw + x) * 4;
      out[di] = src[si]!; out[di + 1] = src[si + 1]!; out[di + 2] = src[si + 2]!; out[di + 3] = src[si + 3]!;
    }
  }
  return out;
}

const scaleRect = (r: UVRectPx, sx: number, sy: number): UVRectPx =>
  [Math.round(r[0] * sx), Math.round(r[1] * sy), Math.round(r[2] * sx), Math.round(r[3] * sy)];

/**
 * Changes the resolution of the edited texture (`project.texture`, which is the active slot when there are slots)
 * without changing how the model looks: every layer is resampled nearest-neighbour and every pixel UV on that texture
 * (box faces, Box UV nets, cylinders, UV regions) is scaled by the same factor. Mesh UVs are normalized and stay.
 * Never re-unwraps.
 */
export function resizeProjectTexture(project: StudioProject, newWidth: number, newHeight: number): void {
  const tex = project.texture;
  const W = tex.width, H = tex.height;
  const NW = Math.max(1, Math.round(newWidth)), NH = Math.max(1, Math.round(newHeight));
  if (NW === W && NH === H) return;
  const sx = NW / W, sy = NH / H;
  for (const layer of ['on', 'off', 'em'] as const) tex[layer] = resampleLayer(tex[layer], W, H, NW, NH);
  // Mutated in place: with slots, `project.texture` is the slot object itself, so the TEXTURES list stays in sync.
  tex.width = NW;
  tex.height = NH;
  const slotted = Boolean(project.textures?.length);
  const activeId = activeTextureSlotId(project);
  const onTex = (id?: string) => !slotted || findTextureSlot(project, id).id === activeId;
  for (const el of project.elements) {
    if (el.kind === 'box') {
      for (const f of FACE_ORDER) {
        const face = el.faces[f];
        if (onTex(face.textureId)) face.uv = scaleRect(face.uv, sx, sy);
      }
      if (el.uvMode === 'box' && onTex(el.faces.north.textureId)) {
        if (el.boxUvOffset) el.boxUvOffset = [Math.round(el.boxUvOffset[0] * sx), Math.round(el.boxUvOffset[1] * sy)];
        el.boxUvDensity = (el.boxUvDensity ?? 16) * sx;
      }
    } else if (el.kind === 'cylinder' && onTex(el.textureId)) {
      el.uv.side = scaleRect(el.uv.side, sx, sy);
      el.uv.top = scaleRect(el.uv.top, sx, sy);
      el.uv.bottom = scaleRect(el.uv.bottom, sx, sy);
    }
  }
  if (project.uvRegions) {
    for (const r of project.uvRegions) {
      const el = project.elements.find((e) => e.id === r.elementId);
      if (!el || el.kind === 'mesh' || !slotted || onTex(el.kind === 'box' ? el.faces.north.textureId : el.textureId)) r.uv = scaleRect(r.uv, sx, sy);
    }
  }
}

/**
 * Grows the edited texture canvas to NW x NH, keeping every pixel where it was (pixel UVs stay valid); normalized UVs of
 * meshes on it are rescaled so they keep sampling the same pixels.
 */
function growTextureCanvas(project: StudioProject, NW: number, NH: number): void {
  const tex = project.texture;
  const W = tex.width, H = tex.height;
  if (NW === W && NH === H) return;
  for (const layer of ['on', 'off', 'em'] as const) {
    const dst = new Uint8Array(NW * NH * 4);
    for (let y = 0; y < Math.min(H, NH); y++) dst.set(tex[layer].subarray(y * W * 4, y * W * 4 + Math.min(W, NW) * 4), y * NW * 4);
    tex[layer] = dst;
  }
  const slotted = Boolean(project.textures?.length);
  const activeId = activeTextureSlotId(project);
  for (const el of project.elements) {
    if (el.kind !== 'mesh' || (slotted && findTextureSlot(project, el.textureId).id !== activeId)) continue;
    for (let i = 0; i + 1 < el.uvs.length; i += 2) {
      el.uvs[i] = (el.uvs[i]! * W) / NW;
      el.uvs[i + 1] = 1 - ((1 - el.uvs[i + 1]!) * H) / NH;
    }
  }
  tex.width = NW;
  tex.height = NH;
}

/**
 * Box Net: switches a box to classic Box UV (one unfolded net) and bakes each face's current art into its new rect, so
 * the model looks the same. The net keeps the box's pixel density (snapped to 8/16/32/64/128 px per block); a square
 * 32/64/128 edited texture grows when the net does not fit, otherwise the density is halved until it fits. With texture
 * slots, every face's art is read from its own slot and the box ends up on the edited slot.
 * Returns false when there is no such box.
 */
export function applyBoxNetUnwrap(project: StudioProject, elementId?: string): boolean {
  const el = (elementId
    ? project.elements.find((e) => e.id === elementId)
    : project.elements.find((e) => e.kind === 'box')) as StudioBox | undefined;
  if (!el || el.kind !== 'box') return false;
  const tex = project.texture;
  const W0 = tex.width, H0 = tex.height;
  // Each face's art comes from its own texture slot; the net is baked into the edited texture (the active slot).
  const snaps = new Map<StudioTexture, FaceArtSource>();
  const snap = (t: StudioTexture): FaceArtSource => {
    let v = snaps.get(t);
    if (!v) { v = { on: t.on.slice(), off: t.off.slice(), em: t.em.slice(), w: t.width, h: t.height }; snaps.set(t, v); }
    return v;
  };
  const slotted = Boolean(project.textures?.length);
  const oldFaces = FACE_ORDER.map((f) => ({
    f,
    uv: [...el.faces[f].uv] as UVRectPx,
    rot: el.faces[f].rotation,
    src: snap(slotted ? findTextureSlot(project, el.faces[f].textureId) : tex),
  }));
  const size: V3 = [0, 1, 2].map((a) => Math.max(1 / 64, Math.abs(el.to[a]! - el.from[a]!))) as V3;
  const dims = boxFaceDims(size);
  let density = 0;
  for (const { f, uv } of oldFaces) {
    const [bw, bh] = dims[f];
    if (bw >= 0.5) density = Math.max(density, Math.abs(uv[2] - uv[0]) / bw);
    if (bh >= 0.5) density = Math.max(density, Math.abs(uv[3] - uv[1]) / bh);
  }
  if (!(density > 0)) density = 16;
  let cp = [8, 16, 32, 64, 128, 256].reduce((best, v) => (Math.abs(v - density) < Math.abs(best - density) ? v : best), 16);
  const netOf = (p: number) => ({
    w: Math.round(2 * size[2] * p + 2 * size[0] * p),
    h: Math.round(size[2] * p + size[1] * p),
  });
  const single = project.elements.length === 1;
  // The edited texture (or slot) grows up to 1024 when the net needs it; pixel UVs keep pointing at the same pixels.
  const canGrow = W0 === H0 && (STUDIO_TEX_SIZES as readonly number[]).includes(W0);
  let NW = W0, NH = H0;
  for (;;) {
    const net = netOf(cp);
    const fitSize = canGrow ? STUDIO_TEX_SIZES.find((s) => s >= W0 && s >= net.w && s >= net.h) : undefined;
    if (fitSize !== undefined) { NW = fitSize; NH = fitSize; break; }
    if (net.w <= W0 && net.h <= H0) break;
    if (cp <= 2) break;
    cp = cp / 2;
  }
  if (NW !== W0 || NH !== H0) growTextureCanvas(project, NW, NH);
  const net = netOf(cp);
  let ox = 0, oy = 0;
  if (!single) {
    // Other parts keep their islands: the net starts where this box's faces were, pulled back inside the texture.
    ox = Infinity; oy = Infinity;
    for (const { uv } of oldFaces) { ox = Math.min(ox, uv[0], uv[2]); oy = Math.min(oy, uv[1], uv[3]); }
    ox = clamp(Math.round(Number.isFinite(ox) ? ox : 0), 0, Math.max(0, NW - net.w));
    oy = clamp(Math.round(Number.isFinite(oy) ? oy : 0), 0, Math.max(0, NH - net.h));
  }
  el.uvMode = 'box';
  el.boxUvOffset = [ox, oy];
  el.boxUvDensity = cp;
  applyBoxUv(el, cp);
  bakeFaceArt(project, el, oldFaces);
  if (slotted) {
    const activeId = activeTextureSlotId(project);
    for (const f of FACE_ORDER) el.faces[f].textureId = activeId;
  }
  return true;
}

interface FaceArtSource { on: Uint8Array; off: Uint8Array; em: Uint8Array; w: number; h: number }

/** Copies each face's old art (old rect, rotation, flips) into its current rect, nearest-neighbour. */
function bakeFaceArt(
  project: StudioProject,
  el: StudioBox,
  oldFaces: ReadonlyArray<{ f: StudioFaceName; uv: UVRectPx; rot?: 0 | 90 | 180 | 270; src: FaceArtSource }>,
): void {
  const tex = project.texture;
  const NW = tex.width, NH = tex.height;
  for (const { f, uv, rot, src } of oldFaces) {
    const face = el.faces[f];
    const W0 = src.w, H0 = src.h;
    if (face.hidden) continue;
    const dst = face.uv;
    const x0 = Math.round(Math.min(dst[0], dst[2])), x1 = Math.round(Math.max(dst[0], dst[2]));
    const y0 = Math.round(Math.min(dst[1], dst[3])), y1 = Math.round(Math.max(dst[1], dst[3]));
    const rw = x1 - x0, rh = y1 - y0;
    if (rw <= 0 || rh <= 0) continue;
    for (let y = Math.max(0, y0); y < Math.min(NH, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(NW, x1); x++) {
        // Where this destination pixel sits on the face now, then which old texel showed there.
        const [s, t] = faceCoordOf(dst, face.rotation, x + 0.5, y + 0.5);
        const [ox, oy] = faceTexelAt(uv, rot, s, t);
        const sxp = clamp(Math.floor(ox), 0, W0 - 1), syp = clamp(Math.floor(oy), 0, H0 - 1);
        const si = (syp * W0 + sxp) * 4, di = (y * NW + x) * 4;
        for (const layer of ['on', 'off', 'em'] as const) {
          const d = tex[layer], s0 = src[layer];
          d[di] = s0[si]!; d[di + 1] = s0[si + 1]!; d[di + 2] = s0[si + 2]!; d[di + 3] = s0[si + 3]!;
        }
      }
    }
  }
}

/** Inverse of {@link faceTexelAt} for a face's current rect: face point (s, t) shown at texture pixel (px, py). */
function faceCoordOf(uv: UVRectPx, rotation: 0 | 90 | 180 | 270 | undefined, px: number, py: number): [number, number] {
  // The map is affine: solve with the three corners (s,t) = (0,0), (1,0), (0,1).
  const o = faceTexelAt(uv, rotation, 0, 0);
  const a = faceTexelAt(uv, rotation, 1, 0);
  const b = faceTexelAt(uv, rotation, 0, 1);
  const ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1];
  const det = ax * by - ay * bx;
  if (Math.abs(det) < 1e-9) return [0, 0];
  const dx = px - o[0], dy = py - o[1];
  return [clamp((dx * by - dy * bx) / det, 0, 1), clamp((ax * dy - ay * dx) / det, 0, 1)];
}


// ---------------------------------------------------------------------------------------------------------------
// Texture slots (several texture files per model, like Blockbench's TEXTURES list)
// ---------------------------------------------------------------------------------------------------------------

let slotSeq = 1;
export const nextTextureSlotId = (): string => `tex_${(slotSeq++).toString(36)}`;

/** Creates an empty slot of any size. */
export function createTextureSlot(name: string, width: number, height: number, id = nextTextureSlotId()): StudioTextureSlot {
  const len = width * height * 4;
  return { id, name, width, height, on: new Uint8Array(len), off: new Uint8Array(len), em: new Uint8Array(len) };
}

/** The slot a face/element samples: its `textureId`, else the first slot, else `project.texture` itself. */
export function findTextureSlot(project: StudioProject, id?: string): StudioTextureSlot {
  const list = project.textures;
  if (list?.length) return (id ? list.find((t) => t.id === id) : undefined) ?? list[0]!;
  return project.texture as StudioTextureSlot;
}

/** Id of the slot `project.texture` points at ('' without slots). */
export function activeTextureSlotId(project: StudioProject): string {
  return project.textures?.find((t) => t === project.texture)?.id ?? project.textures?.[0]?.id ?? '';
}

/** Makes slot `id` the edited texture (`project.texture`). Returns false when there is no such slot. */
export function setActiveTextureSlot(project: StudioProject, id: string): boolean {
  const slot = project.textures?.find((t) => t.id === id);
  if (!slot) return false;
  project.texture = slot;
  return true;
}

/**
 * Turns a single-texture project into a slotted one (the current texture becomes the first slot) so more textures
 * can be added. Returns the slot list.
 */
export function ensureTextureSlots(project: StudioProject, name = `${project.meta.blockId}.png`): StudioTextureSlot[] {
  if (project.textures?.length) return project.textures;
  const t = project.texture as Partial<StudioTextureSlot> & StudioTexture;
  const slot = Object.assign(t, { id: t.id ?? nextTextureSlotId(), name: t.name ?? name }) as StudioTextureSlot;
  project.textures = [slot];
  project.texture = slot;
  return project.textures;
}

/** Adds a slot (optionally with RGBA pixels for the Active layer) and makes it the edited texture. */
export function addTextureSlot(project: StudioProject, name: string, width: number, height: number, onPixels?: Uint8Array): StudioTextureSlot {
  ensureTextureSlots(project);
  const slot = createTextureSlot(name, width, height);
  if (onPixels && onPixels.length === slot.on.length) slot.on.set(onPixels);
  project.textures!.push(slot);
  project.texture = slot;
  return slot;
}

/** Deep copy of the texture(s); `texture` stays on the same slot index. */
export function cloneTextureSlots(project: StudioProject): { textures?: StudioTextureSlot[]; texture: StudioTexture } {
  const copyTex = <T extends StudioTexture>(t: T): T => ({ ...t, on: t.on.slice(), off: t.off.slice(), em: t.em.slice() });
  if (!project.textures?.length) return { texture: copyTex(project.texture) };
  const idx = Math.max(0, project.textures.indexOf(project.texture as StudioTextureSlot));
  const textures = project.textures.map((t) => copyTex(t));
  return { textures, texture: textures[idx]! };
}

const hasRepeat = (f: StudioFaceUv): boolean => Boolean(f.repeat && (f.repeat[0] !== 1 || f.repeat[1] !== 1));

const needsFlatten = (project: StudioProject): boolean =>
  Boolean(project.textures?.length) ||
  project.elements.some((e) => e.kind === 'box' && FACE_ORDER.some((f) => hasRepeat(e.faces[f])));

/** Skyline bottom-left packing of arbitrary rects into the smallest square of `sizes`. */
function packAtlas(items: ReadonlyArray<{ key: string; w: number; h: number }>, sizes: readonly number[]): { size: number; at: Map<string, [number, number]> } | null {
  const order = [...items].sort((a, b) => b.h - a.h || b.w - a.w);
  for (const size of sizes) {
    const sky = new Array<number>(size).fill(0);
    const at = new Map<string, [number, number]>();
    let ok = true;
    for (const it of order) {
      if (it.w > size || it.h > size) { ok = false; break; }
      let bx = -1, by = Infinity;
      for (let x = 0; x + it.w <= size; x++) {
        let y = 0;
        for (let k = x; k < x + it.w; k++) if (sky[k]! > y) y = sky[k]!;
        if (y < by) { by = y; bx = x; }
      }
      if (bx < 0 || by + it.h > size) { ok = false; break; }
      for (let k = bx; k < bx + it.w; k++) sky[k] = by + it.h;
      at.set(it.key, [bx, by]);
    }
    if (ok) return { size, at };
  }
  return null;
}

/**
 * Bakes texture slots and repeated faces into one atlas texture: the single-texture project that exports, thumbnails,
 * the block preview and the ship viewer use. Projects without slots or repeats are returned unchanged.
 */
export function flattenTextureSlots(project: StudioProject): StudioProject {
  if (!needsFlatten(project)) return project;
  const multi = Boolean(project.textures?.length);
  const slots: StudioTextureSlot[] = multi ? project.textures! : [findTextureSlot(project)];
  const slotOf = (id?: string) => (multi ? findTextureSlot(project, id) : slots[0]!);
  const slotKey = (slot: StudioTextureSlot) => `slot:${slots.indexOf(slot)}`;
  const items: Array<{ key: string; w: number; h: number }> = [];
  const usedSlots = new Set<StudioTextureSlot>();
  const repeatFaces: Array<{ elId: string; face: StudioFaceName; key: string; slot: StudioTextureSlot; w: number; h: number; uv: UVRectPx }> = [];
  for (const el of project.elements) {
    if (el.kind !== 'box') { usedSlots.add(slotOf(el.textureId)); continue; }
    for (const face of FACE_ORDER) {
      const f = el.faces[face];
      if (f.hidden) continue;
      const slot = slotOf(f.textureId);
      if (hasRepeat(f)) {
        const w = Math.max(1, Math.round(Math.abs(f.uv[2] - f.uv[0]) * f.repeat![0]));
        const h = Math.max(1, Math.round(Math.abs(f.uv[3] - f.uv[1]) * f.repeat![1]));
        const key = `face:${el.id}:${face}`;
        repeatFaces.push({ elId: el.id, face, key, slot, w, h, uv: [...f.uv] as UVRectPx });
        items.push({ key, w, h });
      } else usedSlots.add(slot);
    }
  }
  for (const slot of usedSlots) items.push({ key: slotKey(slot), w: slot.width, h: slot.height });
  const packed = packAtlas(items, [32, 64, 128, 256, 512, 1024, 2048, 4096]);
  if (!packed) return project;
  const A = packed.size;
  const atlas: StudioTexture = { width: A, height: A, on: new Uint8Array(A * A * 4), off: new Uint8Array(A * A * 4), em: new Uint8Array(A * A * 4) };
  const layers = ['on', 'off', 'em'] as const;
  for (const slot of usedSlots) {
    const [ox, oy] = packed.at.get(slotKey(slot))!;
    for (const l of layers) blitIntoRect(atlas[l], A, [ox, oy, ox + slot.width, oy + slot.height], slot[l], slot.width, slot.height, 'fit');
  }
  const elements = JSON.parse(JSON.stringify(project.elements)) as StudioElement[];
  const done = new Set<string>();
  for (const rf of repeatFaces) {
    const [ox, oy] = packed.at.get(rf.key)!;
    const src: UVRectPx = [Math.min(rf.uv[0], rf.uv[2]), Math.min(rf.uv[1], rf.uv[3]), Math.max(rf.uv[0], rf.uv[2]), Math.max(rf.uv[1], rf.uv[3])];
    for (const l of layers) blitIntoRect(atlas[l], A, [ox, oy, ox + rf.w, oy + rf.h], rf.slot[l], rf.slot.width, rf.slot.height, 'tile', src);
    const out = (elements.find((e) => e.id === rf.elId) as StudioBox).faces[rf.face];
    const fx = rf.uv[2] < rf.uv[0], fy = rf.uv[3] < rf.uv[1];
    out.uv = [fx ? ox + rf.w : ox, fy ? oy + rf.h : oy, fx ? ox : ox + rf.w, fy ? oy : oy + rf.h];
    delete out.repeat;
    delete out.textureId;
    done.add(rf.key);
  }
  for (const e of elements) {
    if (e.kind === 'box') {
      for (const face of FACE_ORDER) {
        const f = e.faces[face];
        if (done.has(`face:${e.id}:${face}`)) continue;
        const slot = slotOf(f.textureId);
        const [ox, oy] = packed.at.get(slotKey(slot)) ?? [0, 0];
        f.uv = [f.uv[0] + ox, f.uv[1] + oy, f.uv[2] + ox, f.uv[3] + oy];
        delete f.textureId;
        delete f.repeat;
      }
    } else if (e.kind === 'cylinder') {
      const [ox, oy] = packed.at.get(slotKey(slotOf(e.textureId))) ?? [0, 0];
      const sh = (r: UVRectPx): UVRectPx => [r[0] + ox, r[1] + oy, r[2] + ox, r[3] + oy];
      e.uv = { side: sh(e.uv.side), top: sh(e.uv.top), bottom: sh(e.uv.bottom) };
      delete e.textureId;
    } else {
      const slot = slotOf(e.textureId);
      const [ox, oy] = packed.at.get(slotKey(slot)) ?? [0, 0];
      for (let i = 0; i + 1 < e.uvs.length; i += 2) {
        e.uvs[i] = (ox + e.uvs[i]! * slot.width) / A;
        e.uvs[i + 1] = 1 - (oy + (1 - e.uvs[i + 1]!) * slot.height) / A;
      }
      delete e.textureId;
    }
  }
  return { ...project, elements, texture: atlas, textures: undefined, uvRegions: multi ? undefined : project.uvRegions };
}

// ---------------------------------------------------------------------------------------------------------------
// Cubic block 1-Face (All) <-> 6-Face (Unfolded Cube Cross) mapping + lossless part UV allocation
// ---------------------------------------------------------------------------------------------------------------

/** Returns true when this project is a single axis-aligned box without a locked .obj model. */
export function isUnitCubicBox(project: StudioProject): boolean {
  if (project.meta.modelObj || project.elements.length !== 1) return false;
  const el = project.elements[0]!;
  if (el.kind !== 'box') return false;
  return el.rotation[0] === 0 && el.rotation[1] === 0 && el.rotation[2] === 0;
}

/** Detects whether a project currently behaves as 1-Face (All), 6-Face (Unfolded), or Custom UV model. */
export function detectCubeMapping(project: StudioProject): CubeMappingMode {
  if (!isUnitCubicBox(project)) return 'custom';
  if (project.meta.cubeMapping === 'single' || project.meta.cubeMapping === 'six_face' || project.meta.cubeMapping === 'custom') {
    return project.meta.cubeMapping;
  }
  const box = project.elements[0] as StudioBox;
  if (box.uvMode === 'box') return 'custom';
  const multi = Boolean(project.textures?.length);
  if (multi) {
    const ids = new Set<string>();
    for (const f of FACE_ORDER) {
      const fc = box.faces[f];
      if (fc.hidden || fc.rotation) return 'custom';
      const slot = findTextureSlot(project, fc.textureId);
      if (fc.uv[0] !== 0 || fc.uv[1] !== 0 || fc.uv[2] !== slot.width || fc.uv[3] !== slot.height) return 'custom';
      ids.add(slot.id);
    }
    return ids.size <= 1 ? 'single' : 'six_face';
  }
  const W = project.texture.width, H = project.texture.height;
  const allFull = FACE_ORDER.every((f) => {
    const fc = box.faces[f];
    return !fc.hidden && !fc.rotation && fc.uv[0] === 0 && fc.uv[1] === 0 && fc.uv[2] === W && fc.uv[3] === H;
  });
  return allFull ? 'single' : 'custom';
}

function readFaceSampleBuffer(project: StudioProject, box: StudioBox, sf: StudioFaceName, size: number): StudioTexture {
  const slot = findTextureSlot(project, box.faces[sf].textureId);
  const uv = box.faces[sf].uv;
  const rot = box.faces[sf].rotation ?? 0;
  const out = createStudioTexture(clamp(size, 16, 1024) as StudioTexSize);
  out.width = size;
  out.height = size;
  const len = size * size * 4;
  out.on = new Uint8Array(len);
  out.off = new Uint8Array(len);
  out.em = new Uint8Array(len);
  if (rot === 0 && uv[0] === 0 && uv[1] === 0 && uv[2] === slot.width && uv[3] === slot.height && slot.width === size && slot.height === size) {
    out.on.set(slot.on);
    out.off.set(slot.off);
    out.em.set(slot.em);
    return out;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [ox, oy] = faceTexelAt(uv, rot, (x + 0.5) / size, (y + 0.5) / size);
      const sxp = clamp(Math.floor(ox), 0, slot.width - 1);
      const syp = clamp(Math.floor(oy), 0, slot.height - 1);
      const si = (syp * slot.width + sxp) * 4;
      const di = (y * size + x) * 4;
      for (const l of ['on', 'off', 'em'] as const) {
        out[l][di] = slot[l][si]!;
        out[l][di + 1] = slot[l][si + 1]!;
        out[l][di + 2] = slot[l][si + 2]!;
        out[l][di + 3] = slot[l][si + 3]!;
      }
    }
  }
  return out;
}

/**
 * Switches a single-box project between `1-Face (All)` and `6-Face (Unfolded Cube)` mapping while preserving
 * existing face pixel art.
 */
export function switchCubeMapping(project: StudioProject, mode: 'single' | 'six_face', faceSize?: StudioTexSize): boolean {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return false;
  const box = project.elements[0] as StudioBox;
  const fwdSlot = findTextureSlot(project, box.faces.south.textureId);
  const targetSize = faceSize ?? nearestStudioTexSize(
    Math.max(16, Math.round(Math.abs(box.faces.south.uv[2] - box.faces.south.uv[0])) || fwdSlot.width),
    Math.max(16, Math.round(Math.abs(box.faces.south.uv[3] - box.faces.south.uv[1])) || fwdSlot.height),
  );

  if (mode === 'single') {
    const baked = readFaceSampleBuffer(project, box, 'south', targetSize);
    project.textures = undefined;
    project.texture = baked;
    box.uvMode = 'face';
    delete box.boxUvOffset;
    for (const f of FACE_ORDER) {
      box.faces[f].uv = [0, 0, targetSize, targetSize];
      box.faces[f].rotation = 0;
      delete box.faces[f].textureId;
      delete box.faces[f].repeat;
      delete box.faces[f].hidden;
    }
    project.meta.cubeMapping = 'single';
    return true;
  }

  const faceBufs = new Map<StudioFaceName, StudioTexture>();
  for (const cell of CUBE_CROSS_LAYOUT) {
    faceBufs.set(cell.studioFace, readFaceSampleBuffer(project, box, cell.studioFace, targetSize));
  }
  const slots: StudioTextureSlot[] = [];
  for (const cell of CUBE_CROSS_LAYOUT) {
    const art = faceBufs.get(cell.studioFace)!;
    const slot: StudioTextureSlot = {
      id: nextTextureSlotId(),
      name: `${project.meta.blockId || 'block'}_${cell.spaceboxFace.toLowerCase()}.png`,
      width: targetSize,
      height: targetSize,
      on: art.on,
      off: art.off,
      em: art.em,
    };
    slots.push(slot);
    box.faces[cell.studioFace].textureId = slot.id;
    box.faces[cell.studioFace].uv = [0, 0, targetSize, targetSize];
    box.faces[cell.studioFace].rotation = 0;
    delete box.faces[cell.studioFace].repeat;
    delete box.faces[cell.studioFace].hidden;
  }
  box.uvMode = 'face';
  delete box.boxUvOffset;
  project.textures = slots;
  const fwdIdx = CUBE_CROSS_LAYOUT.findIndex((c) => c.studioFace === 'south');
  project.texture = slots[fwdIdx >= 0 ? fwdIdx : 0]!;
  project.meta.cubeMapping = 'six_face';
  return true;
}

/** Composes the 4x3 unfolded cube cross RGBA buffer from the project's 6 faces on `layer`. */
export function composeCubeCross(
  project: StudioProject,
  layer: TextureLayer,
): { width: number; height: number; faceSize: number; rgba: Uint8Array; cellRects: Record<StudioFaceName, UVRectPx> } {
  const box = (project.elements.find((e) => e.kind === 'box') as StudioBox | undefined) ?? createBoxElement();
  let faceSize = 0;
  for (const cell of CUBE_CROSS_LAYOUT) {
    const slot = findTextureSlot(project, box.faces[cell.studioFace].textureId);
    const span = Math.max(Math.round(Math.abs(box.faces[cell.studioFace].uv[2] - box.faces[cell.studioFace].uv[0])), slot.width);
    if (span > faceSize) faceSize = span;
  }
  if (faceSize <= 0) faceSize = 32;
  faceSize = nearestStudioTexSize(faceSize, faceSize);
  const width = faceSize * 4;
  const height = faceSize * 3;
  const rgba = new Uint8Array(width * height * 4);
  const cellRects = {} as Record<StudioFaceName, UVRectPx>;

  for (const cell of CUBE_CROSS_LAYOUT) {
    const buf = readFaceSampleBuffer(project, box, cell.studioFace, faceSize);
    const x0 = cell.col * faceSize;
    const y0 = cell.row * faceSize;
    cellRects[cell.studioFace] = [x0, y0, x0 + faceSize, y0 + faceSize];
    const src = buf[layer];
    for (let y = 0; y < faceSize; y++) {
      const si = y * faceSize * 4;
      const di = ((y0 + y) * width + x0) * 4;
      rgba.set(src.subarray(si, si + faceSize * 4), di);
    }
  }
  return { width, height, faceSize, rgba, cellRects };
}

/** Maps a pixel `(px, py)` on the 4x3 unfolded cross to its Spacebox face cell + local pixel coords. */
export function cubeCrossCellAt(
  px: number,
  py: number,
  faceSize: number,
): (CubeCrossCell & { localX: number; localY: number; cellRect: UVRectPx }) | null {
  if (px < 0 || py < 0 || px >= faceSize * 4 || py >= faceSize * 3) return null;
  const col = Math.floor(px / faceSize);
  const row = Math.floor(py / faceSize);
  const hit = CUBE_CROSS_LAYOUT.find((c) => c.col === col && c.row === row);
  if (!hit) return null;
  return {
    ...hit,
    localX: clamp(Math.floor(px - col * faceSize), 0, faceSize - 1),
    localY: clamp(Math.floor(py - row * faceSize), 0, faceSize - 1),
    cellRect: [col * faceSize, row * faceSize, (col + 1) * faceSize, (row + 1) * faceSize],
  };
}

/** Writes edited 4x3 unfolded cube cross pixels cleanly back into the 6 face slots. */
export function applyCrossBufferToSlots(
  project: StudioProject,
  layer: TextureLayer,
  crossRgba: Uint8Array,
  faceSize: number,
): void {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return;
  const box = project.elements[0] as StudioBox;
  const multi = Boolean(project.textures?.length);
  const seenSlots = new Set<string>();
  let needsSplit = !multi;
  if (multi) {
    for (const cell of CUBE_CROSS_LAYOUT) {
      const id = findTextureSlot(project, box.faces[cell.studioFace].textureId).id;
      if (seenSlots.has(id)) { needsSplit = true; break; }
      seenSlots.add(id);
    }
  }
  if (needsSplit) {
    switchCubeMapping(project, 'six_face', faceSize as StudioTexSize);
  }
  const crossW = faceSize * 4;
  for (const cell of CUBE_CROSS_LAYOUT) {
    const slot = findTextureSlot(project, box.faces[cell.studioFace].textureId);
    if (slot.width !== faceSize || slot.height !== faceSize) {
      const prev = project.texture;
      project.texture = slot;
      resizeProjectTexture(project, faceSize, faceSize);
      project.texture = prev;
    }
    const x0 = cell.col * faceSize;
    const y0 = cell.row * faceSize;
    const dst = slot[layer];
    for (let y = 0; y < faceSize; y++) {
      const si = ((y0 + y) * crossW + x0) * 4;
      dst.set(crossRgba.subarray(si, si + faceSize * 4), y * faceSize * 4);
    }
  }
}

/**
 * Allocates clean UV coordinates for a newly added box/cylinder while preserving existing elements' painted
 * pixels and UVs intact (grows canvas cleanly if needed instead of re-packing and losing artwork).
 */
export function allocateElementUv(project: StudioProject, newEl: StudioElement): void {
  if (project.elements.length > 1) project.meta.cubeMapping = 'custom';
  if (newEl.kind === 'mesh') return;

  const activeId = activeTextureSlotId(project);
  if (project.textures?.length) {
    if (newEl.kind === 'cylinder') newEl.textureId = activeId;
    else for (const f of FACE_ORDER) newEl.faces[f].textureId = activeId;
  }

  const occupied: UVRectPx[] = [];
  for (const el of project.elements) {
    if (el === newEl || el.visible === false) continue;
    if (el.kind === 'box') {
      for (const f of FACE_ORDER) {
        const fc = el.faces[f];
        if (fc.hidden || (project.textures?.length && findTextureSlot(project, fc.textureId).id !== activeId)) continue;
        occupied.push([Math.min(fc.uv[0], fc.uv[2]), Math.min(fc.uv[1], fc.uv[3]), Math.max(fc.uv[0], fc.uv[2]), Math.max(fc.uv[1], fc.uv[3])]);
      }
    } else if (el.kind === 'cylinder') {
      if (project.textures?.length && findTextureSlot(project, el.textureId).id !== activeId) continue;
      for (const r of [el.uv.side, el.uv.top, el.uv.bottom]) {
        occupied.push([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]);
      }
    } else if (el.uvs.length >= 6) {
      if (project.textures?.length && findTextureSlot(project, el.textureId).id !== activeId) continue;
      for (const island of meshUvIslands(el, project.texture.width, project.texture.height)) occupied.push(island.uv);
    }
  }

  const density = 16;
  const req: Array<{ w: number; h: number; apply: (uv: UVRectPx) => void }> = [];
  if (newEl.kind === 'box') {
    const dx = Math.max(0.0625, Math.abs(newEl.to[0] - newEl.from[0]));
    const dy = Math.max(0.0625, Math.abs(newEl.to[1] - newEl.from[1]));
    const dz = Math.max(0.0625, Math.abs(newEl.to[2] - newEl.from[2]));
    const dims = boxFaceDims([dx, dy, dz]);
    for (const face of FACE_ORDER) {
      const [bw, bh] = dims[face];
      req.push({ w: Math.max(2, Math.round(bw * density)), h: Math.max(2, Math.round(bh * density)), apply: (uv) => { newEl.faces[face].uv = uv; newEl.faces[face].rotation = 0; } });
    }
  } else {
    const circ = Math.max(0.25, Math.PI * (newEl.radiusTop + newEl.radiusBottom));
    const diam = Math.max(0.25, Math.max(newEl.radiusTop, newEl.radiusBottom) * 2);
    const sw = Math.max(4, Math.round(circ * density));
    const sh = Math.max(4, Math.round(Math.max(0.1, newEl.height) * density));
    const dw = Math.max(4, Math.round(diam * density));
    req.push(
      { w: sw, h: sh, apply: (uv) => { newEl.uv.side = uv; } },
      { w: dw, h: dw, apply: (uv) => { newEl.uv.top = uv; } },
      { w: dw, h: dw, apply: (uv) => { newEl.uv.bottom = uv; } },
    );
  }

  const overlapsAny = (list: readonly UVRectPx[], x: number, y: number, w: number, h: number) =>
    list.some((r) => x < r[2] && x + w > r[0] && y < r[3] && y + h > r[1]);

  const tryPlaceIn = (W: number, H: number): UVRectPx[] | null => {
    const placed: UVRectPx[] = [];
    const allOcc = [...occupied];
    const order = req.map((r, i) => ({ ...r, i })).sort((a, b) => b.h - a.h || b.w - a.w);
    const step = Math.max(1, Math.min(4, Math.floor(W / 32)));
    for (const item of order) {
      if (item.w + 2 > W || item.h + 2 > H) return null;
      let found: UVRectPx | null = null;
      for (let y = 1; y + item.h + 1 <= H && !found; y += step) {
        for (let x = 1; x + item.w + 1 <= W; x += step) {
          if (!overlapsAny(allOcc, x, y, item.w, item.h)) {
            found = [x, y, x + item.w, y + item.h];
            break;
          }
        }
      }
      if (!found) return null;
      placed[item.i] = found;
      allOcc.push([found[0] - 1, found[1] - 1, found[2] + 1, found[3] + 1]);
    }
    return placed;
  };

  const W0 = project.texture.width, H0 = project.texture.height;
  const square = W0 === H0 && (STUDIO_TEX_SIZES as readonly number[]).includes(W0);
  const trySizes = square ? STUDIO_TEX_SIZES.filter((s) => s >= W0) : [W0];
  for (const S of trySizes) {
    const H = square ? S : H0;
    const hit = tryPlaceIn(S, H);
    if (hit) {
      if (S !== W0 || H !== H0) growTextureCanvas(project, S, H);
      hit.forEach((uv, i) => req[i]!.apply(uv));
      return;
    }
  }
  autoUnwrapProject(project, { preservePixels: true });
}
