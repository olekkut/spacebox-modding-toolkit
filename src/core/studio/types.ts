// Shared pure TypeScript domain types, constants, element constructors, coordinate math, and Base64 codecs.
// Zero DOM / Three.js imports.
import type { GameSet, SpaceboxBlock } from "../gameset";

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
  'block',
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
  'airlock',
  'assembler',
  'bait',
  'charger',
  'fuelport',
  'gyroscope',
  'modular',
  'neonsign',
  'repairbench',
  'repellent',
  'sorter',
  'spotlight',
  'tank',
  'vent',
  'waypointbeacon',
  'gravity',
  'sign',
  'frame',
  'pipe',
  'disassembler',
  'analyzer',
  'dnareconstructor',
  'claim',
  'shipcamera',
  'interactive',
  'mineral',
  'craftingtable',
  'cable',
  'consumer',
  'invisible',
] as const;
export type StudioBlockType = (typeof STUDIO_BLOCK_TYPES)[number];

/** Maps a block JSON `Type` string to the studio type it edits as. Types the studio has no editor for map to `cube`. */
export function studioTypeForRawType(rawType: string): StudioBlockType {
  const low = rawType.trim().toLowerCase();
  if (low === 'block' || low === 'cube') return 'cube';
  return (STUDIO_BLOCK_TYPES as readonly string[]).includes(low) ? (low as StudioBlockType) : 'cube';
}

/**
 * Where an imported block came from. Save writes an unchanged block back from its original files, and writes an
 * edited one to the same place, leaving out fields the file never had. Set by the importer only.
 */
export interface StudioBlockSource {
  /** Path of the block JSON inside the mod folder. */
  path: string;
  /** Block ID at import time; a block whose ID changed (or a copy of it) no longer owns `path`. */
  id: string;
  /** `fingerprintProject` of the block right after import. */
  fingerprint: string;
  /** Path of the block's crafting blueprint, when it had one. */
  blueprintPath?: string;
  /** `makes` + `ingredients` at import, to tell a recipe edited in the 3D Studio from one edited in the Recipes panel. */
  recipe: string;
  /** Block JSON keys the file did not have, with the value the importer filled in for each. */
  defaults: Record<string, unknown>;
}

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
  // Spacebox 0.1.6 BlockJSON sections & properties
  airlock?: Record<string, unknown>;
  assembler?: Record<string, unknown>;
  charger?: Record<string, unknown>;
  dispenser?: Record<string, unknown>;
  fuelPort?: Record<string, unknown>;
  gravity?: Record<string, unknown>;
  gyroscope?: Record<string, unknown>;
  neon?: Record<string, unknown>;
  repairBench?: Record<string, unknown>;
  repellent?: Record<string, unknown>;
  seat?: Record<string, unknown>;
  sorter?: Record<string, unknown>;
  spotlight?: Record<string, unknown>;
  tank?: Record<string, unknown>;
  components?: string[];
  consumer?: Record<string, unknown>;
  climbable?: boolean;
  facesPlayer?: boolean;
  glowsWhenDropped?: boolean;
  rotatable?: boolean;
  senseColor?: unknown;
  steps?: boolean;
  upright?: boolean;
  customParams?: Record<string, unknown>;
  /** Original relative JSON path when imported from a GameSet/Mod folder (e.g. `Blocks/Ship/gyroscope/gyroscope.json`). */
  sourceRelPath?: string;
  /** Whether an imported block originally had a companion `blueprint.json` (`undefined` on newly authored Studio blocks). */
  hasBlueprint?: boolean;
  /** Set when the block was loaded from a mod folder or archive. */
  source?: StudioBlockSource;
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

export const round4 = (n: number): number => Math.round(n * 10000) / 10000;
export const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);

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

export const FACE_ORDER: readonly StudioFaceName[] = ['north', 'south', 'east', 'west', 'up', 'down'];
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

/** Pixels per block Auto-UV aims for; faces are never packed smaller unless even 128x128 is too small. */
export const AUTO_UV_DENSITY = 16;

export interface UvSegmentPx {
  elementId: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ElementBounds {
  min: V3;
  max: V3;
  center: V3;
  size: V3;
}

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

export function nearestStudioTexSize(w: number, h: number): StudioTexSize {
  const m = Math.max(w, h);
  return STUDIO_TEX_SIZES.find((s) => s >= m) ?? 1024;
}

export const STUDIO_TEX_ROOT = 'studio_custom/';

export interface RegisteredStudioBlock {
  gameSet: GameSet;
  block: SpaceboxBlock;
  texturePath: string;
  texturePng: Uint8Array;
  meshData: CompiledMeshData;
}


export interface NetFaceRequest {
  face: StudioFaceName;
  /** Rect size in pixels. */
  w: number;
  h: number;
}

// Saved projects keep their slot ids, so a plain counter would hand out `tex_1` again after a reload. The random
// per-load prefix keeps new ids apart from saved ones; addTextureSlot also checks the project's own ids.
const slotSession = Math.random().toString(36).slice(2, 7);
let slotSeq = 1;
export const nextTextureSlotId = (): string => `tex_${slotSession}${(slotSeq++).toString(36)}`;
