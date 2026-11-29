// ChromaHull: an original Spacebox v0.1.5 Extension that adds 16 coloured hull blocks, 16 heavy armour blocks, two hazard
// trim blocks and a survival recipe for Paint. Every texture is drawn here from code (no game files are used), so the
// same module feeds the build script (writes the Extension folder), the app's optional palette and the .zip download.
import { encode } from 'fast-png';
import type { GameSet, RGB, SpaceboxBlock } from './gameset';

export const CHROMA_MOD_ID = 'chromahull';
/** Folder (and mod list name) of the Extension: authorship is part of the name. Pure ASCII so the game's font renders it. */
export const CHROMA_FOLDER_NAME = "olekkut's ChromaHull";
const AUTHOR = 'olekkut';

/** The 16 colour families (dye / concrete / terracotta), with a representative colour each. */
export const CHROMA_PALETTE: readonly { key: string; name: string; rgb: RGB }[] = [
  { key: 'white', name: 'White', rgb: [236, 240, 241] },
  { key: 'light_gray', name: 'Light Gray', rgb: [157, 157, 151] },
  { key: 'gray', name: 'Gray', rgb: [71, 79, 82] },
  { key: 'black', name: 'Black', rgb: [29, 29, 33] },
  { key: 'red', name: 'Red', rgb: [176, 46, 38] },
  { key: 'orange', name: 'Orange', rgb: [249, 128, 29] },
  { key: 'yellow', name: 'Yellow', rgb: [254, 216, 61] },
  { key: 'lime', name: 'Lime', rgb: [128, 199, 31] },
  { key: 'green', name: 'Green', rgb: [94, 124, 22] },
  { key: 'cyan', name: 'Cyan', rgb: [22, 156, 156] },
  { key: 'light_blue', name: 'Light Blue', rgb: [58, 179, 218] },
  { key: 'blue', name: 'Blue', rgb: [60, 68, 170] },
  { key: 'purple', name: 'Purple', rgb: [137, 50, 184] },
  { key: 'magenta', name: 'Magenta', rgb: [199, 78, 189] },
  { key: 'pink', name: 'Pink', rgb: [243, 139, 170] },
  { key: 'brown', name: 'Brown', rgb: [131, 84, 50] },
];

const HAZARDS = [
  { key: 'hazard_yellow_black', name: 'Yellow Hazard Hull', tex: 'chromaHazardYellow', a: [250, 204, 21], b: [28, 28, 30] },
  { key: 'hazard_orange_white', name: 'Orange Hazard Hull', tex: 'chromaHazardOrange', a: [240, 120, 20], b: [236, 236, 232] },
] as const satisfies readonly { key: string; name: string; tex: string; a: RGB; b: RGB }[];

const HEAVY_SHADE = 0.82;

// ---------- tiny raster helpers (32x32 RGBA) ----------
type Px = Uint8Array;
const S = 32;
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
const hash = (x: number, y: number, seed: number) => { let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const mul = (c: RGB, f: number): RGB => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f)];
const add = (c: RGB, d: number): RGB => [clamp(c[0] + d), clamp(c[1] + d), clamp(c[2] + d)];
function put(px: Px, x: number, y: number, c: RGB) {
  if (x < 0 || y < 0 || x >= S || y >= S) return;
  const i = (y * S + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
}
function png(px: Px, size = S): Uint8Array { return encode({ width: size, height: size, data: px, channels: 4, depth: 8 }); }
/** Matte base with a faint top-to-bottom light falloff and fine grain. */
function matte(base: RGB, seed: number): Px {
  const px = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    put(px, x, y, add(mul(base, 1.04 - 0.08 * (y / (S - 1))), Math.round((hash(x, y, seed) - 0.5) * 5)));
  }
  return px;
}
function read(px: Px, x: number, y: number): RGB { const i = (y * S + x) * 4; return [px[i]!, px[i + 1]!, px[i + 2]!]; }
/** Bevel: light on the top/left edges, dark on the bottom/right, `w` pixels wide. */
function bevel(px: Px, w: number, light = 30, dark = 0.7) {
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.min(x, y, S - 1 - x, S - 1 - y);
    if (d >= w) continue;
    const topLeft = Math.min(x, y) <= Math.min(S - 1 - x, S - 1 - y);
    put(px, x, y, topLeft ? add(read(px, x, y), light) : mul(read(px, x, y), dark));
  }
}
function rivet(px: Px, x: number, y: number, size: number, c: RGB) {
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const hi = i === 0 && j === 0, lo = i === size - 1 && j === size - 1;
    put(px, x + i, y + j, hi ? add(c, 46) : lo ? mul(c, 0.55) : mul(c, 0.8));
  }
}

function hullTexture(base: RGB, seed: number): Px {
  const px = matte(base, seed);
  bevel(px, 1);
  for (let i = 2; i < S - 2; i++) for (const [x, y] of [[i, 2], [2, i], [i, S - 3], [S - 3, i]] as const) put(px, x, y, mul(read(px, x, y), 0.94)); // faint inner groove
  for (const [x, y] of [[4, 4], [26, 4], [4, 26], [26, 26], [15, 4], [15, 26], [4, 15], [26, 15]] as const) rivet(px, x, y, 2, base);
  return px;
}

function heavyTexture(base: RGB, seed: number): Px {
  const c = mul(base, HEAVY_SHADE);
  const px = matte(c, seed + 100);
  // Recessed cross seams, 2 px wide, with a highlight on the lit side.
  for (let i = 0; i < S; i++) {
    for (const k of [15, 16]) { put(px, k, i, mul(read(px, k, i), 0.5)); put(px, i, k, mul(read(px, i, k), 0.5)); }
    for (const [x, y] of [[14, i], [i, 14]] as const) put(px, x, y, mul(read(px, x, y), 0.9));
    for (const [x, y] of [[17, i], [i, 17]] as const) put(px, x, y, add(read(px, x, y), 22));
  }
  bevel(px, 2, 26, 0.62);
  // Corner bolts (3x3 ring with a bright centre) and a central boss.
  for (const [bx, by] of [[4, 4], [25, 4], [4, 25], [25, 25]] as const) {
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) put(px, bx + i, by + j, i === 1 && j === 1 ? add(c, 48) : mul(c, 0.55));
  }
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) put(px, 14 + i, 14 + j, i + j < 2 ? add(c, 40) : i + j > 4 ? mul(c, 0.6) : mul(c, 1.05));
  return px;
}

function hazardTexture(a: RGB, b: RGB, seed: number): Px {
  const px = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const stripe = ((x + y) >> 3) & 1;
    put(px, x, y, add(stripe ? b : a, Math.round((hash(x, y, seed) - 0.5) * 6)));
  }
  bevel(px, 1, 34, 0.6);
  return px;
}

function icon(): Uint8Array {
  const out = new Uint8Array(128 * 128 * 4);
  CHROMA_PALETTE.forEach((p, n) => {
    const tex = hullTexture(p.rgb, n);
    const ox = (n % 4) * S, oy = Math.floor(n / 4) * S;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = ((oy + y) * 128 + ox + x) * 4, j = (y * S + x) * 4;
      out[i] = tex[j]!; out[i + 1] = tex[j + 1]!; out[i + 2] = tex[j + 2]!; out[i + 3] = 255;
    }
  });
  return encode({ width: 128, height: 128, data: out, channels: 4, depth: 8 });
}

// ---------- block definitions ----------
const camel = (key: string) => key.split('_').map((w) => w[0]!.toUpperCase() + w.slice(1)).join('');
export interface ChromaBlock {
  localId: string; name: string; description: string; folder: string; tex: string; color: RGB;
  mass: number; durability: number; power: number; sound: 'blockPlaceLight' | 'blockPlaceHeavy';
  /** Recipe: ingredients and the amount made. */
  recipe: { item: string; qty: number }[]; makes: number;
  png: () => Uint8Array;
}

export function chromaBlocks(): ChromaBlock[] {
  const list: ChromaBlock[] = [];
  CHROMA_PALETTE.forEach((p, n) => {
    list.push({
      localId: `hull_${p.key}`, name: `${p.name} Hull`, description: `${p.name} composite hull plate.`,
      folder: `Blocks/ColoredHulls/hull_${p.key}`, tex: `chromaHull${camel(p.key)}`, color: p.rgb,
      mass: 4, durability: 50, power: 2, sound: 'blockPlaceLight',
      recipe: [{ item: 'iron_panels', qty: 1 }, { item: 'plastic', qty: 1 }], makes: 1,
      png: () => png(hullTexture(p.rgb, n)),
    });
    const heavy = mul(p.rgb, HEAVY_SHADE);
    list.push({
      localId: `heavy_hull_${p.key}`, name: `${p.name} Heavy Hull`, description: `Reinforced ${p.name.toLowerCase()} armor plate.`,
      folder: `Blocks/ColoredHulls/heavy_hull_${p.key}`, tex: `chromaHeavy${camel(p.key)}`, color: heavy,
      mass: 8, durability: 100, power: 4, sound: 'blockPlaceHeavy',
      recipe: [{ item: 'titanium_panels', qty: 2 }, { item: 'paint', qty: 1 }], makes: 1,
      png: () => png(heavyTexture(p.rgb, n)),
    });
  });
  HAZARDS.forEach((h, n) => {
    list.push({
      localId: h.key, name: h.name, description: 'Industrial warning stripe armor.', folder: `Blocks/ColoredHulls/${h.key}`, tex: h.tex,
      color: [0, 1, 2].map((k) => Math.round((h.a[k]! + h.b[k]!) / 2)) as RGB,
      mass: 6, durability: 60, power: 3, sound: 'blockPlaceHeavy',
      recipe: [{ item: 'iron_panels', qty: 2 }, { item: 'paint', qty: 1 }], makes: 2,
      png: () => png(hazardTexture(h.a, h.b, n)),
    });
  });
  return list;
}

const json = (v: unknown) => new TextEncoder().encode(JSON.stringify(v, null, 2) + '\n');

/** Every file of the Extension, keyed by its path inside the ChromaHull folder (forward slashes). */
export function buildChromaHullFiles(): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  files['config.json'] = json({
    ModId: CHROMA_MOD_ID,
    ModName: CHROMA_FOLDER_NAME,
    Description: '16 colored hulls, heavy armor, hazard stripes, and craftable Paint.',
    Author: AUTHOR,
    Version: '0.1.0',
    Extends: 'default',
    Includes: [],
    ItemsOnStart: [],
  });
  files['icon.png'] = icon();
  const blocks = chromaBlocks();
  for (const b of blocks) {
    files[`${b.folder}/${b.localId}.json`] = json({
      ID: b.localId, Name: b.name, Description: b.description, Category: 'building',
      Mass: b.mass, Durability: b.durability, PowerToDrill: b.power,
      Textures: { Active: { All: b.tex } },
      Sounds: { Place: b.sound },
    });
    files[`${b.folder}/${b.tex}.png`] = b.png();
    files[`${b.folder}/blueprint.json`] = json({
      Product: { Item: b.localId, Quantity: b.makes },
      Ingredients: b.recipe.map((r) => ({ Item: r.item, Quantity: r.qty })),
    });
  }
  files['Blocks/order.json'] = json(blocks.map((b) => b.localId));
  // Paint already exists in the base GameSet (a dead end there): stack it and make it craftable.
  files['Items/Patches/paint/paint.json'] = json({ ID: 'paint', Category: 'items', MaxStack: 64 });
  files['Items/Patches/paint/blueprint.json'] = json({
    Product: { Item: 'paint', Quantity: 4 },
    Ingredients: [{ Item: 'polymer_pellets', Quantity: 2 }, { Item: 'water', Quantity: 1 }],
  });
  return files;
}

// ---------- Blockport integration ----------
/** Path prefix used for the in-app textures (not a real folder). */
export const CHROMA_TEX_ROOT = 'chromahull/';

/** The ChromaHull blocks as GameSet entries. Hulls join MetalBlocks so ship profiles can pick them; hazard trim stays out of auto-mapping. */
export function chromaGameBlocks(): SpaceboxBlock[] {
  return chromaBlocks().map((b) => ({
    id: `${CHROMA_MOD_ID}:${b.localId}`, localId: b.localId, name: b.name,
    category: b.localId.startsWith('hazard_') ? 'ColoredHulls' : 'MetalBlocks',
    size: [1, 1, 1] as [number, number, number], transparent: false, color: b.color,
    textures: { All: `${CHROMA_TEX_ROOT}${b.folder}/${b.tex}.png` }, file: '',
  }));
}

/** PNG bytes of the in-app textures, keyed by the paths used in `chromaGameBlocks()`. */
export function chromaTextureBytes(): Map<string, Uint8Array> {
  return new Map(chromaBlocks().map((b) => [`${CHROMA_TEX_ROOT}${b.folder}/${b.tex}.png`, b.png()]));
}

export function withChromaHull(gs: GameSet): GameSet {
  if (gs.blocks.some((b) => b.id.startsWith(`${CHROMA_MOD_ID}:`))) return gs;
  const blocks = [...gs.blocks, ...chromaGameBlocks()].sort((a, b) => a.category.localeCompare(b.category) || a.localId.localeCompare(b.localId));
  return { ...gs, blocks, byId: new Map(blocks.map((b) => [b.id, b])), categories: [...new Set(blocks.map((b) => b.category))] };
}
