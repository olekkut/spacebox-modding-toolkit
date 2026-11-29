// AeroShapes: a Spacebox v0.1.5 Extension with .obj 45-degree slopes, corner wedges, half-slabs, stairs, catwalks and
// canopy glass. Everything (meshes, textures, JSON) is generated from code. Pure TypeScript, no DOM or Three.js imports,
// so the build script, the app's optional palette, the 3D viewer and the .zip download all share it.
import { encode } from 'fast-png';
import type { GameSet, RGB, SpaceboxBlock } from './gameset';

export const AERO_MOD_ID = 'aeroshapes';
/** Folder and mod list name: authorship is part of the name. Pure ASCII so the game's bitmap font renders it. */
export const AERO_FOLDER_NAME = "olekkut's AeroShapes";
const AUTHOR = 'olekkut';

export type AeroShapeKind = 'slope' | 'corner_slope' | 'inner_slope' | 'slab' | 'stair' | 'catwalk';
export const AERO_KINDS: readonly AeroShapeKind[] = ['slope', 'corner_slope', 'inner_slope', 'slab', 'stair', 'catwalk'];

export interface ObjBoundsSpec {
  /** Position of the block cell's minimum corner in .obj space. */
  min: [number, number, number];
  /** Suffix of the JSON "Model" value ('' when Spacebox's own JSON names models without ".obj"). */
  modelSuffix: string;
}

/**
 * Checked against Spacebox 0.1.5.1's Models/Blocks/torch.obj: x and z are centred on 0 (+-0.2 for a 0.4 wide torch),
 * y starts at 0 and goes up ("the bottom of the model rests on the supporting block"), so a full block spans
 * x,z in [-0.5, 0.5] and y in [0, 1]. light_white.json names it "Model": "torch" with no extension and no folder.
 */
export const DEFAULT_OBJ_SPEC: ObjBoundsSpec = { min: [-0.5, 0, -0.5], modelSuffix: '' };

/** Derives the cell origin and model-name style from a vanilla model and the JSON that references it. */
export function detectObjSpec(objText: string, jsonText: string): ObjBoundsSpec {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const line of objText.split(/\r?\n/)) {
    if (!line.startsWith('v ')) continue;
    const p = line.trim().split(/\s+/).slice(1, 4).map(Number);
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a]!, p[a]!); hi[a] = Math.max(hi[a]!, p[a]!); }
  }
  if (!Number.isFinite(lo[0]!)) return DEFAULT_OBJ_SPEC;
  // An axis that straddles 0 is centred on the cell; one that starts at 0 begins at the cell corner.
  const min = [0, 1, 2].map((a) => (lo[a]! < -1e-6 && hi[a]! > 1e-6 ? -0.5 : 0)) as [number, number, number];
  const model = /"Model"\s*:\s*"([^"]*)"/.exec(jsonText)?.[1] ?? '';
  return { min, modelSuffix: model.toLowerCase().endsWith('.obj') ? '.obj' : '' };
}

export type V3 = [number, number, number];
export interface Face {
  /** Vertices in [0..1]^3 unit block space, counter-clockwise when viewed from outside. */
  verts: V3[];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function faceNormal(face: Face): V3 {
  const [a, b, c] = face.verts as [V3, V3, V3];
  const v = cross(sub(b, a), sub(c, a));
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Axis-aligned box in [0..1]^3 space as 6 quads with outward counter-clockwise winding. */
function boxFaces(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Face[] {
  return [
    { verts: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] }, // -Y
    { verts: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]] }, // +Y
    { verts: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]] }, // -Z
    { verts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] }, // +Z
    { verts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] }, // -X
    { verts: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]] }, // +X
  ];
}

/** The polygon faces of each shape in [0..1]^3 unit block space. */
export function shapeFaces(kind: AeroShapeKind): Face[] {
  switch (kind) {
    case 'slope': // full height at the back (z=0), sloping down to the floor at the front (z=1)
      return [
        { verts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
        { verts: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
        { verts: [[0, 0, 1], [1, 0, 1], [1, 1, 0], [0, 1, 0]] },
        { verts: [[0, 0, 0], [0, 0, 1], [0, 1, 0]] },
        { verts: [[1, 0, 1], [1, 0, 0], [1, 1, 0]] },
      ];
    case 'corner_slope': // pyramid: apex at the back-left-top corner, full base
      return [
        { verts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
        { verts: [[1, 0, 0], [0, 0, 0], [0, 1, 0]] },
        { verts: [[0, 0, 0], [0, 0, 1], [0, 1, 0]] },
        { verts: [[0, 0, 1], [1, 0, 1], [0, 1, 0]] },
        { verts: [[1, 0, 1], [1, 0, 0], [0, 1, 0]] },
      ];
    case 'inner_slope': // a cube with its (1,1,1) corner cut off along the plane through the three neighbouring corners
      return [
        { verts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
        { verts: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
        { verts: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
        { verts: [[1, 0, 1], [1, 0, 0], [1, 1, 0]] },
        { verts: [[0, 0, 1], [1, 0, 1], [0, 1, 1]] },
        { verts: [[0, 1, 0], [0, 1, 1], [1, 1, 0]] },
        { verts: [[0, 1, 1], [1, 0, 1], [1, 1, 0]] },
      ];
    case 'slab':
      return boxFaces(0, 0, 0, 1, 0.5, 1);
    case 'stair':
      return [...boxFaces(0, 0, 0, 1, 0.5, 1), ...boxFaces(0, 0.5, 0, 1, 1, 0.5)];
    case 'catwalk':
      return [
        ...boxFaces(0, 0, 0, 1, 0.125, 1),               // grated floor deck
        ...boxFaces(0, 0.125, 0.84, 0.08, 0.95, 1),      // left front post
        ...boxFaces(0, 0.125, 0, 0.08, 0.88, 0.16),      // left back post
        ...boxFaces(0, 0.82, 0.16, 0.08, 0.95, 0.84),    // left handrail
        ...boxFaces(0.92, 0.125, 0.84, 1, 0.95, 1),      // right front post
        ...boxFaces(0.92, 0.125, 0, 1, 0.88, 0.16),      // right back post
        ...boxFaces(0.92, 0.82, 0.16, 1, 0.95, 0.84),    // right handrail
      ];
  }
}

/** Box-projected UV from a [0..1]^3 vertex and its face normal, so pixel art is never stretched. */
export function planarUv(v: V3, n: V3): [number, number] {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  if (ay >= ax && ay >= az) return [v[0], 1 - v[2]];
  if (ax >= az) return [v[2], v[1]];
  return [v[0], v[1]];
}

const fmt = (n: number) => Number(n.toFixed(5)).toString();

/** Wavefront .obj text for a shape: quads/triangles as `f v/vt/vn` like Spacebox's own torch.obj. */
export function buildShapeObj(kind: AeroShapeKind, spec: ObjBoundsSpec = DEFAULT_OBJ_SPEC): string {
  const [ox, oy, oz] = spec.min;
  const vs: string[] = [], vts: string[] = [], vns: string[] = [], fs: string[] = [];
  let vi = 1, vni = 1;
  for (const face of shapeFaces(kind)) {
    const n = faceNormal(face);
    vns.push(`vn ${fmt(n[0])} ${fmt(n[1])} ${fmt(n[2])}`);
    const first = vi;
    for (const v of face.verts) {
      vs.push(`v ${fmt(v[0] + ox)} ${fmt(v[1] + oy)} ${fmt(v[2] + oz)}`);
      const [u, w] = planarUv(v, n);
      vts.push(`vt ${fmt(u)} ${fmt(w)}`);
      vi++;
    }
    // vt indices line up 1:1 with v indices because each face writes its own vertices and UVs.
    for (let i = 1; i + 1 < face.verts.length; i++) fs.push(`f ${first}/${first}/${vni} ${first + i}/${first + i}/${vni} ${first + i + 1}/${first + i + 1}/${vni}`);
    vni++;
  }
  return [`# AeroShapes ${kind}: block model generated by Spacebox Studio`, `o ${kind}`, ...vs, ...vts, ...vns, ...fs, ''].join('\n');
}

export interface MeshData { positions: number[]; normals: number[]; uvs: number[] }
/** Triangle soup of a shape centred on the origin ([-0.5, 0.5]^3), for the 3D viewer. */
export function shapeMesh(kind: AeroShapeKind): MeshData {
  const m: MeshData = { positions: [], normals: [], uvs: [] };
  for (const face of shapeFaces(kind)) {
    const n = faceNormal(face);
    for (let i = 1; i + 1 < face.verts.length; i++) {
      for (const v of [face.verts[0]!, face.verts[i]!, face.verts[i + 1]!]) {
        m.positions.push(v[0] - 0.5, v[1] - 0.5, v[2] - 0.5);
        m.normals.push(n[0], n[1], n[2]);
        m.uvs.push(...planarUv(v, n));
      }
    }
  }
  return m;
}

/** "aero_slope" -> 'slope'; anything else -> undefined. */
export function aeroKindOf(model: string | undefined): AeroShapeKind | undefined {
  if (!model?.startsWith('aero_')) return undefined;
  const k = model.slice(5).replace(/\.obj$/i, '');
  return (AERO_KINDS as readonly string[]).includes(k) ? (k as AeroShapeKind) : undefined;
}

// ---------- procedural 32x32 textures ----------
const S = 32;
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
const mul = (c: RGB, f: number): RGB => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f)];
const add = (c: RGB, d: number): RGB => [clamp(c[0] + d), clamp(c[1] + d), clamp(c[2] + d)];
const hash = (x: number, y: number, s: number) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function put(px: Uint8Array, x: number, y: number, c: RGB, a = 255) {
  if (x < 0 || y < 0 || x >= S || y >= S) return;
  const i = (y * S + x) * 4;
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = a;
}
const png32 = (px: Uint8Array) => encode({ width: S, height: S, data: px, channels: 4, depth: 8 });

function metalPlatePng(base: RGB, seed: number): Uint8Array {
  const px = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const streak = Math.round((hash(x >> 2, y, seed) - 0.5) * 7);
    let c = add(mul(base, 1.03 - 0.06 * (y / (S - 1))), streak);
    const edge = Math.min(x, y, S - 1 - x, S - 1 - y);
    if (edge === 0) c = x === 0 || y === 0 ? add(c, 26) : mul(c, 0.68);
    else if (edge === 2) c = mul(c, 0.92);
    put(px, x, y, c);
  }
  for (const [rx, ry] of [[4, 4], [26, 4], [4, 26], [26, 26]] as const) {
    put(px, rx, ry, add(base, 36));
    put(px, rx + 1, ry + 1, mul(base, 0.6));
  }
  return png32(px);
}

function catwalkPng(base: RGB, seed: number): Uint8Array {
  const px = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const border = x < 3 || y < 3 || x >= S - 3 || y >= S - 3 || x === 15 || x === 16 || y === 15 || y === 16;
    const grate = ((x + y) % 4 === 0) || ((x - y + 32) % 4 === 0);
    const c = border ? mul(base, 1.05) : grate ? mul(base, 0.78) : mul(base, 0.32);
    put(px, x, y, add(c, Math.round((hash(x, y, seed) - 0.5) * 4)));
  }
  return png32(px);
}

function canopyGlassPng(): Uint8Array {
  const px = new Uint8Array(S * S * 4);
  const frame: RGB = [78, 92, 110], glass: RGB = [155, 215, 242], glint: RGB = [225, 248, 255];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (x < 2 || y < 2 || x >= S - 2 || y >= S - 2) { put(px, x, y, frame); continue; }
    const streak = (x + y >= 10 && x + y <= 13) || (x + y >= 24 && x + y <= 25);
    put(px, x, y, streak ? glint : glass, streak ? 190 : 120);
  }
  return png32(px);
}

function aeroIconPng(): Uint8Array {
  const W = 128, out = new Uint8Array(W * W * 4);
  const bg: RGB = [16, 22, 32], alu: RGB = [196, 202, 212], tit: RGB = [118, 134, 162], acc: RGB = [232, 163, 33];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const border = x < 3 || y < 3 || x >= W - 3 || y >= W - 3;
    const inSlope = x >= 20 && x <= 108 && y >= 20 && y <= 108 && x - 20 <= y - 20;
    const onHyp = inSlope && Math.abs(x - y) <= 3;
    const c = border || onHyp ? acc : inSlope ? (x + y < 128 ? alu : tit) : bg;
    const i = (y * W + x) * 4;
    out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255;
  }
  return encode({ width: W, height: W, data: out, channels: 4, depth: 8 });
}

// ---------- block definitions ----------
export interface AeroBlockDef {
  localId: string; name: string; description: string; shape: AeroShapeKind;
  matKey: 'alu' | 'iron' | 'titanium' | 'glass'; texName: string; color: RGB;
  mass: number; durability: number; powerToDrill: number;
  category: 'building' | 'windows'; sound: 'blockPlaceLight' | 'blockPlaceHeavy' | 'placeGlass';
  recipe: { item: string; qty: number }[]; makes: number;
}

const MATERIALS = [
  { key: 'alu' as const, label: 'Alu', full: 'Aluminium', panel: 'aluminium_panels', rgb: [194, 200, 210] as RGB, mass: 2, dur: 20, drill: 1, sound: 'blockPlaceLight' as const },
  { key: 'iron' as const, label: 'Iron', full: 'Iron', panel: 'iron_panels', rgb: [148, 134, 126] as RGB, mass: 4, dur: 50, drill: 2, sound: 'blockPlaceHeavy' as const },
  { key: 'titanium' as const, label: 'Titan', full: 'Titanium', panel: 'titanium_panels', rgb: [134, 148, 172] as RGB, mass: 6, dur: 90, drill: 3, sound: 'blockPlaceHeavy' as const },
];

const SHAPE_META: { shape: AeroShapeKind; suffix: string; label: string; desc: string; makes: number; costPanels: number }[] = [
  { shape: 'slope', suffix: 'slope', label: 'Slope', desc: '45-deg hull wedge.', makes: 2, costPanels: 2 },
  { shape: 'corner_slope', suffix: 'corner', label: 'Corner', desc: 'Outer corner hull wedge.', makes: 2, costPanels: 2 },
  { shape: 'inner_slope', suffix: 'inner', label: 'Inner Wedge', desc: 'Inner corner hull wedge.', makes: 2, costPanels: 2 },
  { shape: 'slab', suffix: 'slab', label: 'Slab', desc: 'Half-thickness hull plate.', makes: 2, costPanels: 1 },
  { shape: 'stair', suffix: 'stair', label: 'Stairs', desc: 'Stepped hull armor block.', makes: 2, costPanels: 2 },
  { shape: 'catwalk', suffix: 'catwalk', label: 'Catwalk', desc: 'Grated walkway with rails.', makes: 2, costPanels: 1 },
];

export function aeroBlocks(): AeroBlockDef[] {
  const list: AeroBlockDef[] = [];
  for (const m of MATERIALS) {
    for (const s of SHAPE_META) {
      const isCatwalk = s.shape === 'catwalk';
      list.push({
        localId: `${m.key}_${s.suffix}`, name: `${m.label} ${s.label}`, description: `${m.full} ${s.desc}`,
        shape: s.shape, matKey: m.key, texName: isCatwalk ? `aero_${m.key}_catwalk` : `aero_${m.key}_hull`, color: m.rgb,
        mass: Math.max(1, Math.round(m.mass * (s.shape === 'slab' || isCatwalk ? 0.5 : 0.75))),
        durability: Math.max(8, Math.round(m.dur * (isCatwalk ? 0.5 : 0.85))),
        powerToDrill: m.drill, category: 'building', sound: m.sound,
        recipe: [{ item: m.panel, qty: s.costPanels }], makes: s.makes,
      });
    }
  }
  const glass: [AeroShapeKind, string, string, string][] = [
    ['slope', 'glass_slope', 'Canopy Slope', 'Angled cockpit window slope.'],
    ['corner_slope', 'glass_corner', 'Canopy Corner', 'Corner cockpit window wedge.'],
    ['slab', 'glass_slab', 'Canopy Slab', 'Half-height armored window.'],
  ];
  for (const [shape, localId, name, description] of glass) {
    list.push({
      localId, name, description, shape, matKey: 'glass', texName: 'aero_canopy_glass', color: [155, 215, 242],
      mass: 2, durability: 12, powerToDrill: 1, category: 'windows', sound: 'placeGlass',
      recipe: [{ item: 'glass', qty: 3 }, { item: 'iron_ingot', qty: 1 }], makes: 2,
    });
  }
  return list;
}

const toJsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v, null, 2) + '\n');
const toTextBytes = (s: string) => new TextEncoder().encode(s);

export function aeroTextureMap(): Map<string, Uint8Array> {
  const m = new Map<string, Uint8Array>();
  MATERIALS.forEach((mat, idx) => {
    m.set(`aero_${mat.key}_hull`, metalPlatePng(mat.rgb, idx + 1));
    m.set(`aero_${mat.key}_catwalk`, catwalkPng(mat.rgb, idx + 20));
  });
  m.set('aero_canopy_glass', canopyGlassPng());
  return m;
}

/** Every file of the Extension, keyed by its path inside the olekkut's AeroShapes folder (forward slashes). */
export function buildAeroShapesFiles(spec: ObjBoundsSpec = DEFAULT_OBJ_SPEC): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  files['config.json'] = toJsonBytes({
    ModId: AERO_MOD_ID,
    ModName: AERO_FOLDER_NAME,
    Description: 'Slopes, corner wedges, slabs, stairs, catwalks and canopy glass.',
    Author: AUTHOR,
    Version: '0.1.0',
    Extends: 'default',
    Includes: [],
    ItemsOnStart: [],
  });
  files['icon.png'] = aeroIconPng();
  for (const kind of AERO_KINDS) files[`Models/Blocks/aero_${kind}.obj`] = toTextBytes(buildShapeObj(kind, spec));
  for (const [texName, bytes] of aeroTextureMap()) files[`Blocks/AeroShapes/${texName}.png`] = bytes;

  const blocks = aeroBlocks();
  for (const b of blocks) {
    const dir = `Blocks/AeroShapes/${b.localId}`;
    files[`${dir}/${b.localId}.json`] = toJsonBytes({
      ID: b.localId, Name: b.name, Description: b.description, Category: b.category,
      Model: `aero_${b.shape}${spec.modelSuffix}`,
      // Not see-through, but these are not full cubes: transparent keeps neighbours from culling the faces next to them.
      IsTransparent: true,
      FrontDirection: { x: 0, y: 0, z: 1 },
      Mass: b.mass, Durability: b.durability, PowerToDrill: b.powerToDrill,
      Textures: { Active: { All: b.texName } },
      Sounds: b.matKey === 'glass' ? { Place: b.sound, Destroy: 'blockDestroyGlass' } : { Place: b.sound },
    });
    files[`${dir}/blueprint.json`] = toJsonBytes({
      Product: { Item: b.localId, Quantity: b.makes },
      Ingredients: b.recipe.map((r) => ({ Item: r.item, Quantity: r.qty })),
    });
  }
  files['Blocks/order.json'] = toJsonBytes(blocks.map((b) => b.localId));
  return files;
}

// ---------- Blockport integration ----------
export const AERO_TEX_ROOT = 'aeroshapes/';

export function aeroGameBlocks(): SpaceboxBlock[] {
  return aeroBlocks().map((b) => ({
    id: `${AERO_MOD_ID}:${b.localId}`, localId: b.localId, name: b.name, category: 'AeroShapes',
    size: [1, 1, 1] as [number, number, number],
    transparent: b.matKey === 'glass', // drawn see-through in the viewer only for the canopy glass
    model: `aero_${b.shape}`, color: b.color,
    textures: { All: `${AERO_TEX_ROOT}${b.texName}.png` }, file: '',
  }));
}

export function aeroTextureBytes(): Map<string, Uint8Array> {
  return new Map([...aeroTextureMap()].map(([n, bytes]) => [`${AERO_TEX_ROOT}${n}.png`, bytes]));
}

export function withAeroShapes(gs: GameSet): GameSet {
  if (gs.blocks.some((b) => b.id.startsWith(`${AERO_MOD_ID}:`))) return gs;
  const blocks = [...gs.blocks, ...aeroGameBlocks()].sort((a, b) => a.category.localeCompare(b.category) || a.localId.localeCompare(b.localId));
  return { ...gs, blocks, byId: new Map(blocks.map((b) => [b.id, b])), categories: [...new Set(blocks.map((b) => b.category))] };
}
