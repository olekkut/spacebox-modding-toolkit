// Reads a Spacebox GameSet folder (Mods/GameSets/<Name>): block JSON files and their 32x32 textures.
// The files are read through a FileSource so the same code works with Node's fs and with a browser folder picker.
// Nothing from the GameSet is copied anywhere: colours are computed on the user's machine.
import { decode } from 'fast-png';
import { parseLooseJson, serializeJson } from './json';

export { parseLooseJson, serializeJson };

export interface FileSource {
  /** Every file below the GameSet root, as forward-slash relative paths. */
  list(): string[] | Promise<string[]>;
  read(path: string): Uint8Array | Promise<Uint8Array>;
}

export type RGB = [number, number, number];

export interface SpaceboxBlock {
  /** Full id as written in .sbs files, e.g. "default:iron_block_light". */
  id: string;
  localId: string;
  name: string;
  /** Folder path below Blocks/ without the block's own folder, e.g. "MetalBlocks" or "Ships/Thrusters". */
  category: string;
  size: [number, number, number];
  transparent: boolean;
  /** Uses a custom 3D model (for example the wall torch), so it is not a plain cube. */
  model?: string;
  type?: string;
  /** Average colour of the block's texture(s). */
  color: RGB | null;
  /** Texture file paths by face name, for the viewer. */
  textures: Record<string, string>;
  /** Source of the block's own JSON, relative to the GameSet root. */
  file: string;
}

export interface GameSet {
  modId: string;
  modName: string;
  version: string;
  blocks: SpaceboxBlock[];
  byId: Map<string, SpaceboxBlock>;
  categories: string[];
}

const NOT_ENTRY = new Set(['blueprint.json', 'recipes.json', 'order.json']);
const dec = new TextDecoder();


/** Case-insensitive property lookup, because Spacebox treats "ID", "Id" and "id" alike. */
function prop(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const lk = key.toLowerCase();
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) if (k.toLowerCase() === lk) return v;
  return undefined;
}

export function averageColor(png: Uint8Array): RGB | null {
  const img = decode(png);
  const { width, height, channels, depth } = img;
  const data = img.data as ArrayLike<number>;
  const shift = depth === 16 ? 8 : 0;
  let r = 0, g = 0, b = 0, w = 0;
  const palette = (img as { palette?: number[][] }).palette;
  const packed = channels === 1 && depth < 8;
  const mask = packed ? (1 << depth) - 1 : 255;
  const rowBytes = packed ? Math.ceil((width * depth) / 8) : 0;
  for (let i = 0; i < width * height; i++) {
    let pr: number, pg: number, pb: number, pa = 255;
    if (packed) {
      const x = i % width;
      const y = (i - x) / width;
      const bit = x * depth;
      const byte = data[y * rowBytes + (bit >> 3)] ?? 0;
      const v = (byte >> (8 - depth - (bit & 7))) & mask;
      if (palette) {
        const p = palette[v] ?? [0, 0, 0];
        pr = p[0]!; pg = p[1]!; pb = p[2]!; pa = p[3] ?? 255;
      } else {
        pr = pg = pb = Math.round((v * 255) / mask);
      }
    } else if (palette && channels === 1) {
      const p = palette[data[i]!] ?? [0, 0, 0];
      pr = p[0]!; pg = p[1]!; pb = p[2]!; pa = p[3] ?? 255;
    } else if (channels >= 3) {
      pr = data[i * channels]! >> shift; pg = data[i * channels + 1]! >> shift; pb = data[i * channels + 2]! >> shift;
      if (channels === 4) pa = data[i * channels + 3]! >> shift;
    } else {
      pr = pg = pb = data[i * channels]! >> shift;
      if (channels === 2) pa = data[i * channels + 1]! >> shift;
    }
    r += pr * pa; g += pg * pa; b += pb * pa; w += pa;
  }
  return w === 0 ? null : [Math.round(r / w), Math.round(g / w), Math.round(b / w)];
}

export async function loadGameSet(src: FileSource): Promise<GameSet> {
  const files = (await src.list()).map((f) => f.replace(/\\/g, '/'));
  const fileSet = new Set(files);
  if (!fileSet.has('config.json')) {
    throw new Error('config.json not found: pick the GameSet folder itself (for example Mods/GameSets/Default)');
  }
  const config = parseLooseJson(dec.decode(await src.read('config.json')));
  const modId = String(prop(config, 'ModId') ?? 'default');
  const modName = String(prop(config, 'ModName') ?? modId);
  const version = String(prop(config, 'Version') ?? '');

  const blockFiles = files.filter((f) => f.startsWith('Blocks/') && !f.split('/').some((p) => p.startsWith('_')));

  // Texture name (file name without extension) -> path. Later files win, as in the game.
  const textureByName = new Map<string, string>();
  for (const f of blockFiles) if (/\.(png|jpe?g)$/i.test(f)) textureByName.set(f.slice(f.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), f);

  const colorCache = new Map<string, RGB | null>();
  const textureColor = async (name: string): Promise<RGB | null> => {
    if (colorCache.has(name)) return colorCache.get(name)!;
    const path = textureByName.get(name);
    let c: RGB | null = null;
    if (path && /\.png$/i.test(path)) {
      try { c = averageColor(await src.read(path)); } catch { c = null; }
    }
    colorCache.set(name, c);
    return c;
  };

  const blocks: SpaceboxBlock[] = [];
  for (const f of blockFiles) {
    if (!f.endsWith('.json')) continue;
    const parts = f.split('/');
    const fileName = parts[parts.length - 1]!;
    const folder = parts[parts.length - 2]!;
    if (NOT_ENTRY.has(fileName.toLowerCase())) continue;
    if (fileName !== `${folder}.json` && fileName.toLowerCase() !== 'block.json') continue;
    let json: unknown;
    try { json = parseLooseJson(dec.decode(await src.read(f))); } catch { continue; }
    if (!json || typeof json !== 'object' || Array.isArray(json)) continue;
    const localId = String(prop(json, 'ID') ?? folder);

    const faces: Record<string, string> = {};
    const active = prop(prop(json, 'Textures'), 'Active');
    if (typeof active === 'string' && active) {
      faces.All = active;
    } else if (active && typeof active === 'object' && !Array.isArray(active)) {
      for (const [k, v] of Object.entries(active as Record<string, unknown>)) if (typeof v === 'string') faces[k] = v;
    }
    if (Object.keys(faces).length === 0) {
      const single = prop(json, 'Texture');
      if (typeof single === 'string' && single) faces.All = single;
    }
    const names = faces.All ? [faces.All] : Object.values(faces);
    const cols: RGB[] = [];
    for (const n of names) { const c = await textureColor(n); if (c) cols.push(c); }
    const color: RGB | null = cols.length
      ? [0, 1, 2].map((k) => Math.round(cols.reduce((s, c) => s + c[k]!, 0) / cols.length)) as RGB
      : null;
    const texPaths: Record<string, string> = {};
    for (const [face, n] of Object.entries(faces)) { const p = textureByName.get(n); if (p) texPaths[face] = p; }

    const sz = prop(json, 'Size');
    const size: [number, number, number] = [
      Number(prop(sz, 'X') ?? 1) || 1, Number(prop(sz, 'Y') ?? 1) || 1, Number(prop(sz, 'Z') ?? 1) || 1,
    ];
    const model = prop(json, 'Model');
    const type = prop(json, 'Type');
    blocks.push({
      id: `${modId}:${localId}`,
      localId,
      name: String(prop(json, 'Name') ?? localId),
      category: parts.slice(1, -2).join('/') || parts[1]!,
      size,
      transparent: prop(json, 'IsTransparent') === true,
      model: typeof model === 'string' ? model : undefined,
      type: typeof type === 'string' ? type : undefined,
      color,
      textures: texPaths,
      file: f,
    });
  }

  blocks.sort((a, b) => a.category.localeCompare(b.category) || a.localId.localeCompare(b.localId));
  return {
    modId, modName, version, blocks,
    byId: new Map(blocks.map((b) => [b.id, b])),
    categories: [...new Set(blocks.map((b) => b.category))],
  };
}

export interface ModConfig {
  ModId: string;
  ModName: string;
  Author?: string;
  Version?: string;
  Description?: string;
  Extends?: string | string[];
  Includes?: string[];
  ItemsOnStart?: unknown[];
  OxygenConsumeInterval?: number;
  [key: string]: unknown;
}

export interface GameSetCounts {
  blocks: number;
  items: number;
  projectiles: number;
  blueprints: number;
  recipes: number;
  mobs: number;
  sounds: number;
  blockTextures: number;
  itemSprites: number;
}

export function validateModConfig(raw: unknown): { valid: boolean; errors: string[]; data?: ModConfig } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;
  const modId = obj.ModId;
  const modName = obj.ModName;

  if (typeof modId !== 'string' || modId.trim() === '') {
    errors.push('ModId is required and must be a non-empty string');
  }
  if (typeof modName !== 'string' || modName.trim() === '') {
    errors.push('ModName is required and must be a non-empty string');
  }
  if (obj.Version !== undefined && typeof obj.Version !== 'string') {
    errors.push('Version must be a string if provided');
  }
  if (obj.Extends !== undefined) {
    if (typeof obj.Extends !== 'string' && !Array.isArray(obj.Extends)) {
      errors.push('Extends must be a string or string[]');
    }
  }
  if (obj.OxygenConsumeInterval !== undefined && typeof obj.OxygenConsumeInterval !== 'number') {
    errors.push('OxygenConsumeInterval must be a number if provided');
  }
  if (obj.ItemsOnStart !== undefined && !Array.isArray(obj.ItemsOnStart)) {
    errors.push('ItemsOnStart must be an array if provided');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as ModConfig) : undefined,
  };
}

export async function calculateGameSetCounts(source: FileSource): Promise<GameSetCounts> {
  const rawList = await source.list();
  const files = rawList.map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''));

  let blocks = 0;
  let items = 0;
  let projectiles = 0;
  let blueprints = 0;
  let recipes = 0;
  let mobs = 0;
  let sounds = 0;
  let blockTextures = 0;
  let itemSprites = 0;

  for (const f of files) {
    const parts = f.split('/');
    const fileName = parts[parts.length - 1]!;

    if (f.startsWith('Blocks/')) {
      if (/\.(png|jpe?g)$/i.test(fileName)) {
        blockTextures++;
      } else if (fileName.endsWith('.json')) {
        if (fileName.toLowerCase() === 'blueprint.json') {
          blueprints++;
        } else if (fileName.toLowerCase() !== 'order.json' && fileName.toLowerCase() !== 'recipes.json' && !fileName.startsWith('_')) {
          blocks++;
        }
      }
    } else if (f.startsWith('Items/')) {
      if (/\.(png|jpe?g)$/i.test(fileName)) {
        itemSprites++;
      } else if (fileName.endsWith('.json')) {
        if (fileName.toLowerCase() === 'blueprint.json') {
          blueprints++;
        } else if (fileName.toLowerCase() !== 'order.json' && !fileName.startsWith('_')) {
          items++;
        }
      }
    } else if (f.startsWith('Projectiles/') && fileName.endsWith('.json')) {
      projectiles++;
    } else if (f.startsWith('Mobs/') && fileName.endsWith('.json')) {
      mobs++;
    } else if (f.startsWith('Recipes/') && fileName.endsWith('.json')) {
      recipes++;
    } else if (f.startsWith('Sounds/') && /\.(ogg|wav|mp3)$/i.test(fileName)) {
      sounds++;
    } else if (fileName.toLowerCase() === 'blueprint.json' || f.startsWith('Crafting/')) {
      if (fileName.endsWith('.json')) {
        blueprints++;
      }
    }
  }

  return {
    blocks,
    items,
    projectiles,
    blueprints,
    recipes,
    mobs,
    sounds,
    blockTextures,
    itemSprites,
  };
}

