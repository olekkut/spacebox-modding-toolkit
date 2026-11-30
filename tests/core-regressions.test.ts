import { describe, expect, it } from 'vitest';
import { zipSync, unzipSync } from 'fflate';
import { Tag, nbt, readNbt, writeNbt } from '../src/core/nbt';
import { countBlocks, createGrid, decodeOrient, encodeOrient, paletteIndex } from '../src/core/grid';
import { applyEdits } from '../src/core/edits';
import { chunkCount, readSbs, writeSbs } from '../src/core/sbs';
import { validateFilePath } from '../src/core/all-files';
import { buildMemoryFileSourceFromZip, parseRemoteManifest } from '../src/core/remote-gamesets';
import { resolveMobAsset } from '../src/core/mobs';
import { parseProfile } from '../src/core/profiles';
import {
  buildWorkspaceFiles,
  buildWorkspaceZip,
  createBlankWorkspace,
  importWorkspaceFromFiles,
  writeWorkspaceFilesToDirectory,
  type DirectoryWritable,
} from '../src/core/studio-workspace';

describe('Core & Schema Regressions — SBS, NBT, Grid & Edits', () => {
  it('rejects NBT strings exceeding 65535 UTF-8 bytes instead of silently wrapping u16 length', () => {
    const huge = 'a'.repeat(65536);
    const root = { name: 'root', value: nbt.compound({ text: nbt.string(huge) }) };
    expect(() => writeNbt(root, { gzip: false })).toThrow(/65535/);
  });

  it('rejects negative Tag.List lengths and invalid list item tag types in readNbt', () => {
    // Root compound ("") -> Tag.List ("items"), itemType = Tag.Int (3), length = -1, Tag.End
    const negativeList = new Uint8Array([
      Tag.Compound, 0x00, 0x00,
      Tag.List, 0x00, 0x05, 0x69, 0x74, 0x65, 0x6d, 0x73,
      Tag.Int,
      0xff, 0xff, 0xff, 0xff,
      Tag.End,
    ]);
    expect(() => readNbt(negativeList)).toThrow(/list length/i);
  });

  it('bounds VoxelGrid allocation on extreme sparse .sbs chunk coordinates instead of OOM', () => {
    const chunkA = nbt.compound({
      index_x: nbt.byte(-128),
      index_y: nbt.byte(-128),
      index_z: nbt.byte(-128),
      blocks: (() => {
        const b = new Int8Array(32768);
        b[0] = 1;
        return nbt.byteArray(b);
      })(),
      palette_blocks: nbt.list(Tag.String, [nbt.string('default:void'), nbt.string('default:iron_block')]),
      directions: nbt.intArray(new Int32Array(0)),
      rotations: nbt.intArray(new Int32Array(0)),
    });
    const chunkB = nbt.compound({
      index_x: nbt.byte(127),
      index_y: nbt.byte(127),
      index_z: nbt.byte(127),
      blocks: (() => {
        const b = new Int8Array(32768);
        b[32767] = 1;
        return nbt.byteArray(b);
      })(),
      palette_blocks: nbt.list(Tag.String, [nbt.string('default:void'), nbt.string('default:iron_block')]),
      directions: nbt.intArray(new Int32Array(0)),
      rotations: nbt.intArray(new Int32Array(0)),
    });
    const raw = writeNbt({
      name: 'ship',
      value: nbt.compound({
        format: nbt.int(1),
        entity: nbt.compound({ chunks: nbt.list(Tag.Compound, [chunkA, chunkB]) }),
      }),
    });
    expect(() => readSbs(raw)).toThrow(/limit|too large/i);
  });

  it('caps malformed .sbs chunk block arrays at 32768 cells so trailing bytes do not spill into neighbor chunks', () => {
    const oversized = new Int8Array(33000);
    oversized[0] = 1;
    oversized[32768] = 1; // index outside 32x32x32 chunk
    const raw = writeNbt({
      name: 'ship',
      value: nbt.compound({
        format: nbt.int(1),
        entity: nbt.compound({
          chunks: nbt.list(Tag.Compound, [
            nbt.compound({
              index_x: nbt.byte(0),
              index_y: nbt.byte(0),
              index_z: nbt.byte(0),
              blocks: nbt.byteArray(oversized),
              palette_blocks: nbt.list(Tag.String, [nbt.string('default:void'), nbt.string('default:iron_block')]),
              directions: nbt.intArray(new Int32Array(0)),
              rotations: nbt.intArray(new Int32Array(0)),
            }),
          ]),
        }),
      }),
    });
    const { grid } = readSbs(raw);
    expect(countBlocks(grid)).toBe(1);
    expect(grid.size).toEqual([1, 1, 1]);
  });

  it('preserves non-zero chunk rotations even when directions omits the cell entry', () => {
    const blocks = new Int8Array(32768);
    blocks[0] = 1;
    const raw = writeNbt({
      name: 'ship',
      value: nbt.compound({
        format: nbt.int(1),
        entity: nbt.compound({
          chunks: nbt.list(Tag.Compound, [
            nbt.compound({
              index_x: nbt.byte(0),
              index_y: nbt.byte(0),
              index_z: nbt.byte(0),
              blocks: nbt.byteArray(blocks),
              palette_blocks: nbt.list(Tag.String, [nbt.string('default:void'), nbt.string('default:iron_block')]),
              directions: nbt.intArray(new Int32Array(0)),
              rotations: nbt.intArray(Int32Array.from([0, 3])),
            }),
          ]),
        }),
      }),
    });
    const { grid } = readSbs(raw);
    expect(decodeOrient(grid.orient[0]!)).toEqual({ direction: 0, rotation: 3 });
  });

  it('treats void/air palette names at non-zero indices as air during writeSbs and chunkCount (incl. fast-check custom_mod:air counterexample)', () => {
    const grid = createGrid([0, 0, 0], [3, 1, 1]);
    grid.data[0] = paletteIndex(grid, 'default:void');
    grid.data[1] = paletteIndex(grid, 'custom_mod:air');
    grid.data[2] = paletteIndex(grid, 'default:iron_block');
    expect(chunkCount(grid)).toBe(1);
    const { meta, grid: parsed } = readSbs(writeSbs(grid));
    expect(meta.blocks).toBe(1);
    expect(countBlocks(parsed)).toBe(1);
  });

  it('normalizes negative and >3 rotations in encodeOrient so multi-block place + erase cleans up all cells', () => {
    expect(decodeOrient(encodeOrient(-1, -1))).toEqual({ direction: 5, rotation: 3 });
    expect(decodeOrient(encodeOrient(6, 4))).toEqual({ direction: 0, rotation: 0 });

    const base = createGrid([0, 0, 0], [1, 1, 1]);
    base.data[0] = paletteIndex(base, 'default:hull');
    const sizeOf = (id: string): [number, number, number] => (id === 'default:beam' ? [2, 1, 1] : [1, 1, 1]);

    const placed = applyEdits(
      base,
      [{ type: 'place', pos: [2, 0, 0], blockId: 'default:beam', direction: 1, rotation: -1 }],
      sizeOf,
    );
    expect(countBlocks(placed)).toBe(3);

    // Erase from the non-anchor cell of the placed beam (world [2, 1, 0] or [2, 0, -1] depending on orientationMatrix(1, 3))
    let beamOtherPos: [number, number, number] | null = null;
    for (let y = 0; y < placed.size[1]; y++) {
      for (let z = 0; z < placed.size[2]; z++) {
        for (let x = 0; x < placed.size[0]; x++) {
          const idx = (y * placed.size[2] + z) * placed.size[0] + x;
          if (placed.offsets.has(idx)) {
            beamOtherPos = [placed.min[0] + x, placed.min[1] + y, placed.min[2] + z];
          }
        }
      }
    }
    expect(beamOtherPos).not.toBeNull();
    const erased = applyEdits(placed, [{ type: 'erase', pos: beamOtherPos! }], sizeOf);
    expect(countBlocks(erased)).toBe(1);
    expect(erased.offsets.size).toBe(0);
  });
});

describe('Core & Schema Regressions — Workspace, Loose JSON, Path Safety & Mobs', () => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  it('handles non-object JSON roots (null, arrays, primitives) and non-string texture refs in importWorkspaceFromFiles without crashing', () => {
    const ws = importWorkspaceFromFiles({
      'config.json': enc.encode('null'),
      'Blocks/Custom/bad_tex/bad_tex.json': enc.encode(JSON.stringify({
        ID: 'bad_tex',
        Name: 'Bad Tex',
        Textures: { Active: { All: 12345 }, Inactive: ['not_a_map'] },
        FrontDirection: { x: 'nan', y: 1, z: 0 },
        Sounds: ['not_an_object'],
      })),
      'Player/spawn_parameters.json': enc.encode('42'),
      'GameModes/game_modes.json': enc.encode('"not_array"'),
      'Items/order.json': enc.encode('{"not":"array"}'),
      'Items/Materials/null_item.json': enc.encode('null'),
    });

    expect(ws.modId).toBe('imported_mod');
    expect(ws.projects.length).toBe(1);
    expect(ws.projects[0]!.meta.frontDirection).toEqual({ x: 0, y: 1, z: 0 });
    expect(ws.player).toBeUndefined();
    expect(ws.gameModes).toBeUndefined();
    expect(ws.itemOrder).toBeUndefined();

    const out = buildWorkspaceFiles(ws);
    const cfgOut = JSON.parse(dec.decode(out['config.json']!)) as Record<string, unknown>;
    expect(cfgOut['0']).toBeUndefined();
    expect(cfgOut.ModId).toBe('imported_mod');
  });

  it('excludes install-root Resources/ files (including Resources/Sounds/, lowercase resources/, and backslash/slash variants) from exported mod files', () => {
    const ws = importWorkspaceFromFiles({
      'config.json': enc.encode(JSON.stringify({ ModId: 'clean_mod', ModName: 'Clean Mod' })),
      'Resources/Sounds/ui_click.ogg': new Uint8Array([1, 2, 3]),
      'Sounds/custom_hum.ogg': new Uint8Array([4, 5, 6]),
      'resources/Editor/extra_note.txt': enc.encode('install note'),
      'Resources/Models/Mobs/parasite.obj': enc.encode('v 0 0 0\n'),
    });
    const mobMap = ws.mobAssets instanceof Map ? ws.mobAssets : new Map<string, Uint8Array>();
    mobMap.set('\\Resources\\Textures\\Mobs\\parasite.png', new Uint8Array([9, 9]));
    mobMap.set('/Resources/Models/Mobs/other.obj', new Uint8Array([8, 8]));
    ws.mobAssets = mobMap;

    const exported = buildWorkspaceFiles(ws);
    const keys = Object.keys(exported);
    expect(keys).toContain('Sounds/custom_hum.ogg');
    expect(keys.some((k) => /(^|\/)resources\//i.test(k))).toBe(false);
  });

  it('prevents zip-slip and path traversal across buildWorkspaceZip, buildWorkspaceFiles, writeWorkspaceFilesToDirectory, validateFilePath, and remote-gamesets', async () => {
    // 1. validateFilePath control characters & trailing dot segments
    expect(validateFilePath('Blocks/foo\nbar.json').valid).toBe(false);
    expect(validateFilePath('Blocks/foo\x1fbar.json').valid).toBe(false);
    expect(validateFilePath('Blocks/trailing./bar.json').valid).toBe(false);

    // 2. buildWorkspaceZip with ".." modName / modId
    const ws = createBlankWorkspace();
    ws.modName = '..';
    ws.modId = '../escape';
    ws.extraFiles = new Map([
      ['../../etc/passwd', enc.encode('nope')],
      ['Notes/readme.txt', enc.encode('ok')],
    ]);
    ws.soundFiles = new Map([['Sounds/../../leak.ogg', new Uint8Array([1, 2])]]);
    const zipEntries = Object.keys(unzipSync(buildWorkspaceZip(ws)));
    expect(zipEntries.length).toBeGreaterThan(0);
    for (const entry of zipEntries) {
      expect(entry.split('/').includes('..')).toBe(false);
      expect(entry.startsWith('/')).toBe(false);
    }
    expect(zipEntries.some((e) => e.endsWith('/Notes/readme.txt'))).toBe(true);

    // 3. writeWorkspaceFilesToDirectory direct call guard
    const mockDir: DirectoryWritable = {
      name: 'root',
      async getDirectoryHandle(name) {
        return { ...mockDir, name };
      },
      async getFileHandle() {
        return {
          async createWritable() {
            return { async write() {}, async close() {} };
          },
        };
      },
    };
    await expect(
      writeWorkspaceFilesToDirectory(mockDir, { '../outside.json': enc.encode('{}') }),
    ).rejects.toThrow(/unsafe|invalid|traversal/i);

    // 4. remote-gamesets manifest NaN / negative pack counts & zip-slip archive entries
    expect(
      parseRemoteManifest({
        schemaVersion: 1,
        latest: '0.1.5.1',
        versions: [
          {
            version: '0.1.5.1',
            defaultPack: { path: 'packs/default.zip', sha256: 'abc', bytes: Number.NaN, files: 10 },
          },
          {
            version: '0.1.6',
            defaultPack: { path: 'packs/neg.zip', sha256: 'def', bytes: -5, files: Number.POSITIVE_INFINITY },
          },
        ],
      }),
    ).toBeNull();

    const maliciousZip = zipSync({
      '../escaped.json': enc.encode('{}'),
      'Mods/GameSets/Default/../../outside.txt': enc.encode('bad'),
      'Mods/GameSets/Default/config.json': enc.encode('{"ModId":"default"}'),
    });
    const unpacked = buildMemoryFileSourceFromZip(maliciousZip);
    expect(unpacked.src.list()).toEqual(['config.json']);
  });

  it('keeps .obj geometry and .png texture stems isolated in resolveMobAsset and rejects directory-only refs', () => {
    const objBytes = enc.encode('v 0 0 0\n');
    const pngBytes = new Uint8Array([137, 80, 78, 71]);
    const onlyObj = new Map<string, Uint8Array>([['Resources/Models/Mobs/mineral_parasite.obj', objBytes]]);
    expect(resolveMobAsset(onlyObj, 'Resources/Textures/Mobs/mineral_parasite.png')).toBeUndefined();
    expect(resolveMobAsset(onlyObj, 'Resources/Models/Mobs/mineral_parasite.obj')).toBe(objBytes);
    expect(resolveMobAsset(onlyObj, 'Resources/Models/Mobs/')).toBeUndefined();

    const both = new Map<string, Uint8Array>([
      ['Resources/Models/Mobs/mineral_parasite.obj', objBytes],
      ['Resources/Textures/Mobs/mineral_parasite.png', pngBytes],
    ]);
    expect(resolveMobAsset(both, 'mineral_parasite.png')).toBe(pngBytes);
    expect(resolveMobAsset(both, 'mineral_parasite.obj')).toBe(objBytes);
  });

  it('validates root object and preserves default pool arrays when parseProfile receives null or partial pools', () => {
    expect(() => parseProfile('null')).toThrow(/object/i);
    expect(() => parseProfile('[1, 2, 3]')).toThrow(/object/i);

    const partial = parseProfile(JSON.stringify({ pools: { solid: { categories: ['MetalBlocks'] } } }));
    expect(partial.pools.solid.categories).toEqual(['MetalBlocks']);
    expect(partial.pools.solid.exclude).toEqual([]);
    expect(partial.pools.glass.categories).toEqual(['Windows']);
  });
});
