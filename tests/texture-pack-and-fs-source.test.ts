import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FileSource } from '../src/core/gameset';
import {
  compareTextureOverrides,
  copyTextureIntoPack,
  diffTexturePack,
  generateCompositeAtlas,
  removeTextureFromPack,
  resolveTexture,
  validatePackConfig,
} from '../src/core/texture-pack';
import { dirSource } from '../src/node/fs-source';

describe('Texture Pack Core & Node dirSource Security/Coverage', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('src/core/texture-pack.ts', () => {
    it('prevents Object.prototype key pollution in resolveTexture and diffTexturePack', () => {
      expect(resolveTexture('constructor', {})).toBeNull();
      expect(resolveTexture('toString', {}, {})).toBeNull();
      expect(resolveTexture('__proto__', {}, {})).toBeNull();

      const diffBaseOnly = diffTexturePack({ constructor: 'Blocks/constructor.png' }, {});
      expect(diffBaseOnly).toEqual([
        {
          category: 'Blocks',
          name: 'constructor',
          status: 'game_only',
          gameSetRelativePath: 'Blocks/constructor.png',
        },
      ]);

      const diffPackOnly = diffTexturePack({}, { toString: 'Blocks/toString.png' }, 'Items');
      expect(diffPackOnly).toEqual([
        {
          category: 'Items',
          name: 'toString',
          status: 'pack_only',
          packRelativePath: 'Blocks/toString.png',
        },
      ]);
    });

    it('validates pack.json schema and computes full texture pack diffs and overrides', async () => {
      expect(validatePackConfig(null).valid).toBe(false);
      expect(validatePackConfig([]).valid).toBe(false);
      expect(validatePackConfig({ Id: '', Name: '' }).errors.length).toBe(2);

      const validCfg = validatePackConfig({
        Id: 'hd_hull',
        Name: 'HD Hull Pack',
        Description: 'Crisp hull plates',
        Author: 'community',
        Version: '1.0.0',
      });
      expect(validCfg.valid).toBe(true);
      expect(validCfg.data?.Id).toBe('hd_hull');

      const diffs = diffTexturePack(
        { hull: 'Blocks/Metal/hull.png', glass: 'Blocks/Windows/glass.png' },
        { hull: 'Blocks/hull.png', bonus: 'Blocks/bonus.png' },
        'Blocks',
      );
      expect(diffs).toEqual([
        { category: 'Blocks', name: 'bonus', status: 'pack_only', packRelativePath: 'Blocks/bonus.png' },
        { category: 'Blocks', name: 'glass', status: 'game_only', gameSetRelativePath: 'Blocks/Windows/glass.png' },
        {
          category: 'Blocks',
          name: 'hull',
          status: 'overridden',
          gameSetRelativePath: 'Blocks/Metal/hull.png',
          packRelativePath: 'Blocks/hull.png',
        },
      ]);

      expect(
        resolveTexture(
          'hull',
          { hull: 'Blocks/Metal/hull.png' },
          { hull: 'Blocks/hull.png' },
          'Blocks',
        ),
      ).toEqual({
        path: 'Blocks/hull.png',
        isOverridden: true,
        category: 'Blocks',
        name: 'hull',
      });
      expect(resolveTexture('hull', { hull: 'Blocks/Metal/hull.png' })).toEqual({
        path: 'Blocks/Metal/hull.png',
        isOverridden: false,
        category: 'Blocks',
        name: 'hull',
      });

      const gsBytes: Record<string, Uint8Array> = {
        'Blocks/Metal/hull.png': new Uint8Array([1, 2]),
        'Blocks/Windows/glass.png': new Uint8Array([3, 4]),
        'Items/Tools/drill.png': new Uint8Array([5, 6]),
        'Emissions/glow.png': new Uint8Array([7, 8]),
        'Blocks/Metal/hull.json': new Uint8Array([123, 125]),
      };
      const packStore = new Map<string, Uint8Array>([
        ['Blocks/hull.png', new Uint8Array([9, 9])],
        ['Emissions/glow.png', new Uint8Array([8, 8])],
      ]);

      const gsSrc: FileSource = {
        list: () => Object.keys(gsBytes),
        read: (p) => gsBytes[p]!,
      };
      const packSrc: FileSource & {
        write(p: string, d: Uint8Array): void;
        delete(p: string): boolean;
      } = {
        list: () => Array.from(packStore.keys()),
        read: (p) => packStore.get(p)!,
        write: (p, d) => {
          packStore.set(p, d);
        },
        delete: (p) => packStore.delete(p),
      };

      const overrides = await compareTextureOverrides(gsSrc, packSrc);
      expect(overrides).toHaveLength(4);
      expect(overrides.find((o) => o.id === 'hull')?.isOverridden).toBe(true);
      expect(overrides.find((o) => o.id === 'glass')?.isOverridden).toBe(false);
      expect(overrides.find((o) => o.id === 'glow')?.overridePath).toBe('Emissions/glow.png');

      await copyTextureIntoPack(gsSrc, packSrc, '/Items\\Tools\\drill.png');
      expect(Array.from(packStore.get('Items/drill.png') ?? [])).toEqual([5, 6]);

      const blockAtlas = await generateCompositeAtlas(gsSrc, packSrc, 'Blocks');
      expect(blockAtlas.tiles).toEqual([
        { id: 'hull', source: 'pack', data: new Uint8Array([9, 9]) },
        { id: 'glass', source: 'gameset', data: new Uint8Array([3, 4]) },
      ]);

      expect(await removeTextureFromPack(packSrc, '/Items/drill.png')).toBe(true);
      expect(packStore.has('Items/drill.png')).toBe(false);
    });
  });

  describe('src/node/fs-source.ts (dirSource)', () => {
    it('lists and reads nested files inside root while rejecting ../, absolute, and null-byte root escapes', async () => {
      const parent = mkdtempSync(join(tmpdir(), 'smt-dirsource-'));
      tempDirs.push(parent);

      const secretPath = join(parent, 'outside-secret.txt');
      writeFileSync(secretPath, 'top-secret');

      const modRoot = join(parent, 'mod');
      mkdirSync(join(modRoot, 'Blocks', 'Hull'), { recursive: true });
      writeFileSync(join(modRoot, 'config.json'), '{"ModId":"demo"}');
      writeFileSync(join(modRoot, 'Blocks', 'Hull', 'plate.json'), '{"ID":"plate"}');

      const src = dirSource(modRoot);
      const listed = (await src.list()).sort();
      expect(listed).toEqual(['Blocks/Hull/plate.json', 'config.json']);

      const cfgText = new TextDecoder().decode(await src.read('config.json'));
      expect(cfgText).toBe('{"ModId":"demo"}');

      expect(() => src.read('../outside-secret.txt')).toThrow(/outside|unsafe|invalid/i);
      expect(() => src.read('Blocks/../../outside-secret.txt')).toThrow(/outside|unsafe|invalid/i);
      expect(() => src.read(secretPath)).toThrow(/outside|unsafe|invalid/i);
      expect(() => src.read('config.json\0')).toThrow(/outside|unsafe|invalid/i);
    });
  });
});
