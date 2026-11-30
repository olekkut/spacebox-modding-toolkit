// Pure TypeScript models and diffing logic for Texture Packs.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

import type { FileSource } from './gameset';

export interface PackConfig {
  Id: string;
  Name: string;
  Description: string;
  Author: string;
  Version: string;
  [key: string]: unknown;
}

export type TextureCategory = 'Blocks' | 'Items' | 'Emissions' | 'UI';

export interface TextureOverrideDiff {
  category: TextureCategory;
  name: string;
  status: 'overridden' | 'game_only' | 'pack_only';
  gameSetRelativePath?: string;
  packRelativePath?: string;
}

export interface ResolvedTexture {
  path: string;
  isOverridden: boolean;
  category: TextureCategory;
  name: string;
}

export interface TextureOverride {
  category: 'Blocks' | 'Items' | 'Emissions';
  id: string;
  basePath: string;
  overridePath: string | null;
  isOverridden: boolean;
}

export interface ValidationResult<T> {
  valid: boolean;
  errors: string[];
  data?: T;
}

/**
 * Validates raw JSON object against Spacebox pack.json schema.
 */
export function validatePackConfig(raw: unknown): ValidationResult<PackConfig> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root must be a JSON object'] };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.Id !== 'string' || obj.Id.trim() === '') {
    errors.push('Id is required and must be a non-empty string');
  }
  if (typeof obj.Name !== 'string' || obj.Name.trim() === '') {
    errors.push('Name is required and must be a non-empty string');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (raw as PackConfig) : undefined,
  };
}

function ownStringValue(map: Record<string, string> | undefined, key: string): string | undefined {
  if (!map || !Object.hasOwn(map, key)) return undefined;
  const val = map[key];
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

/**
 * Computes side-by-side override diff between base GameSet texture paths and Texture Pack paths.
 */
export function diffTexturePack(
  baseTextures: Record<string, string>, // textureName -> relative path in GameSet
  packTextures: Record<string, string>, // textureName -> relative path in Pack
  category: TextureCategory = 'Blocks'
): TextureOverrideDiff[] {
  const diffs: TextureOverrideDiff[] = [];
  const allNames = new Set([...Object.keys(baseTextures), ...Object.keys(packTextures)]);

  for (const name of Array.from(allNames).sort()) {
    const gamePath = ownStringValue(baseTextures, name);
    const packPath = ownStringValue(packTextures, name);

    if (gamePath && packPath) {
      diffs.push({
        category,
        name,
        status: 'overridden',
        gameSetRelativePath: gamePath,
        packRelativePath: packPath,
      });
    } else if (gamePath) {
      diffs.push({
        category,
        name,
        status: 'game_only',
        gameSetRelativePath: gamePath,
      });
    } else if (packPath) {
      diffs.push({
        category,
        name,
        status: 'pack_only',
        packRelativePath: packPath,
      });
    }
  }

  return diffs;
}

/**
 * Resolves texture path taking into account texture pack overrides.
 */
export function resolveTexture(
  textureName: string,
  baseTextures: Record<string, string>,
  packTextures?: Record<string, string>,
  category: TextureCategory = 'Blocks'
): ResolvedTexture | null {
  const packPath = ownStringValue(packTextures, textureName);
  if (packPath) {
    return {
      path: packPath,
      isOverridden: true,
      category,
      name: textureName,
    };
  }

  const basePath = ownStringValue(baseTextures, textureName);
  if (basePath) {
    return {
      path: basePath,
      isOverridden: false,
      category,
      name: textureName,
    };
  }

  return null;
}

/**
 * Compares all textures between a base GameSet and a Texture Pack FileSource.
 */
export async function compareTextureOverrides(
  gameSet: FileSource,
  pack: FileSource
): Promise<TextureOverride[]> {
  const baseFiles = (await gameSet.list()).map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''));
  const packFiles = new Set((await pack.list()).map((f) => f.replace(/\\/g, '/').replace(/^\/+/, '')));

  const overrides: TextureOverride[] = [];

  for (const f of baseFiles) {
    let cat: 'Blocks' | 'Items' | 'Emissions' | null = null;
    if (f.startsWith('Blocks/') && /\.(png|jpe?g)$/i.test(f)) {
      cat = 'Blocks';
    } else if (f.startsWith('Items/') && /\.(png|jpe?g)$/i.test(f)) {
      cat = 'Items';
    } else if (f.startsWith('Emissions/') && /\.(png|jpe?g)$/i.test(f)) {
      cat = 'Emissions';
    }

    if (!cat) continue;

    const fileName = f.split('/').pop()!;
    const id = fileName.replace(/\.(png|jpe?g)$/i, '');

    let overridePath: string | null = null;
    const directCandidate = `${cat}/${fileName}`;
    if (packFiles.has(directCandidate)) {
      overridePath = directCandidate;
    } else if (packFiles.has(f)) {
      overridePath = f;
    }

    overrides.push({
      category: cat,
      id,
      basePath: f,
      overridePath,
      isOverridden: overridePath !== null,
    });
  }

  return overrides;
}

/**
 * Copies a texture from base GameSet into Texture Pack.
 */
export async function copyTextureIntoPack(
  gameSet: FileSource,
  pack: { write(path: string, data: Uint8Array): void | Promise<void> },
  relativePath: string
): Promise<void> {
  const clean = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const data = await gameSet.read(clean);
  const fileName = clean.split('/').pop()!;
  const cat = clean.startsWith('Items/') ? 'Items' : clean.startsWith('Emissions/') ? 'Emissions' : 'Blocks';
  const packPath = `${cat}/${fileName}`;
  await pack.write(packPath, data);
}

/**
 * Removes a texture override from Texture Pack.
 */
export async function removeTextureFromPack(
  pack: { delete(path: string): boolean | Promise<boolean> },
  relativePath: string
): Promise<boolean> {
  const clean = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  return pack.delete(clean);
}

/**
 * Generates composite texture atlas data replacing base textures with pack override textures.
 */
export async function generateCompositeAtlas(
  gameSet: FileSource,
  pack: FileSource,
  category: 'Blocks' | 'Items'
): Promise<{ tiles: { id: string; source: 'pack' | 'gameset'; data: Uint8Array }[] }> {
  const overrides = await compareTextureOverrides(gameSet, pack);
  const relevant = overrides.filter((o) => o.category === category);
  const tiles: { id: string; source: 'pack' | 'gameset'; data: Uint8Array }[] = [];

  for (const o of relevant) {
    if (o.isOverridden && o.overridePath) {
      const data = await pack.read(o.overridePath);
      tiles.push({ id: o.id, source: 'pack', data });
    } else {
      const data = await gameSet.read(o.basePath);
      tiles.push({ id: o.id, source: 'gameset', data });
    }
  }

  return { tiles };
}

