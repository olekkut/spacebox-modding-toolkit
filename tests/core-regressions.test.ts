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
import { averageColor } from '../src/core/gameset';
import { encode as encodePng } from 'fast-png';
import {
  addTextureSlot,
  base64ToBytes,
  buildCustomBlockModFiles,
  bytesToBase64,
  compileProjectMeshData,
  createCylinderElement,
  createPresetProject,
  exportBbmodel,
  importBbmodel,
  parseObjToStudioMesh,
  typeSectionFor,
} from '../src/core/model-studio';
import { compareVersions, detectTargetVersionFromConfig } from '../src/schema/versions';
import {
  validateBlockForVersion,
  validateConfigForVersion,
  validateItemForVersion,
  validateMobForVersion,
  validateProjectileForVersion,
  validateWorkspaceForVersion,
  type WorkspaceValidationInput,
} from '../src/schema/validator';
import { previewMigration } from '../src/schema/migrator';
import { escapeHtml, highlightJsonHtml, highlightWikitextHtml } from '../src/core/syntax-highlight';
import {
  buildMediaWikiImportXml,
  buildWikiExportFiles,
  generateMobsIndexWiki,
  upscalePixelPngNearest,
  wikiImageFilename,
  wikiPageSlug,
  type WikiEntityContext,
} from '../src/core/wiki-export';
import type { MobJSON } from '../src/core/mobs';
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

describe('Core & Schema Regressions — 3D Studio Mesh, Block Export, OBJ/.bbmodel/Base64 & PNG', () => {
  const dec = new TextDecoder();

  it('compiles Z-axis cylinders (including bell_thruster preset) with outward-pointing normals on sides and caps', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const proj = createPresetProject();
      proj.elements = [
        createCylinderElement({
          name: `cyl_${axis}`,
          axis,
          center: [0, 0, 0],
          radiusTop: 0.3,
          radiusBottom: 0.3,
          height: 0.6,
          segments: 12,
        }),
      ];
      const mesh = compileProjectMeshData(proj);
      const triCount = mesh.positions.length / 9;
      expect(triCount).toBeGreaterThan(0);
      for (let t = 0; t < triCount; t++) {
        const base = t * 9;
        // Triangle centroid relative to cylinder center (0,0,0) must have positive dot product with outward face normal
        const cx = (mesh.positions[base]! + mesh.positions[base + 3]! + mesh.positions[base + 6]!) / 3;
        const cy = (mesh.positions[base + 1]! + mesh.positions[base + 4]! + mesh.positions[base + 7]!) / 3;
        const cz = (mesh.positions[base + 2]! + mesh.positions[base + 5]! + mesh.positions[base + 8]!) / 3;
        const nx = mesh.normals[base]!, ny = mesh.normals[base + 1]!, nz = mesh.normals[base + 2]!;
        const dot = cx * nx + cy * ny + cz * nz;
        expect(dot, `axis=${axis} tri=${t} normal=[${nx},${ny},${nz}] centroid=[${cx},${cy},${cz}]`).toBeGreaterThan(0);
      }
    }

    const bellMesh = compileProjectMeshData(createPresetProject('bell_thruster'));
    expect(bellMesh.positions.length).toBeGreaterThan(0);
  });

  it('emits valid Spacebox 0.1.5.1 section keys in typeSectionFor and preserves user Door/Cannon/StorageSize/0.1.6 fields on export', () => {
    expect(typeSectionFor('door')).toMatchObject({ Door: { MoveDirection: 'Up' } });
    expect(typeSectionFor('storage')).toEqual({ StorageSize: { x: 4, y: 3 } });
    expect(typeSectionFor('generator')).toEqual({ Generator: { Power: 60 } });
    expect(typeSectionFor('thruster')).toMatchObject({ Thruster: { NozzleLength: 2 } });
    expect(typeSectionFor('shipconsole')).toMatchObject({ Console: { Buttons: 8 } });
    expect(typeSectionFor('oxygengenerator')).toMatchObject({ OxygenGenerator: { WaterItem: 'water', TankCapacity: 50 } });

    const ws = createBlankWorkspace();
    const doorProj = createPresetProject();
    doorProj.meta.blockId = 'blast_door';
    doorProj.meta.type = 'door';
    doorProj.meta.door = { MoveDirection: 'Left', Speed: 6, OpenTime: 5, AutoCloseMode: 'WhenClear' };
    doorProj.meta.drop = 'titanium_ingot';
    doorProj.meta.dropQuantity = 2;
    doorProj.meta.rawBlockJson = { Rotatable: false, Components: ['light'] };
    ws.projects = [doorProj];

    const wsFiles = buildWorkspaceFiles(ws);
    const doorJson = JSON.parse(dec.decode(wsFiles['Blocks/Custom/blast_door/blast_door.json']!)) as Record<string, unknown>;
    expect(doorJson.Door).toMatchObject({
      MoveDirection: 'Left',
      Speed: 6,
      OpenTime: 5,
      AutoCloseMode: 'WhenClear',
    });
    expect(doorJson.Rotatable).toBe(false);
    expect(doorJson.Components).toEqual(['light']);
    expect(doorJson.Drop).toBe('titanium_ingot');
    expect(doorJson.DropQuantity).toBe(2);

    const singleModFiles = buildCustomBlockModFiles(doorProj);
    const singleJson = JSON.parse(dec.decode(singleModFiles['Blocks/Custom/blast_door/blast_door.json']!)) as Record<string, unknown>;
    expect(singleJson.Door).toMatchObject({ MoveDirection: 'Left', Speed: 6 });
    expect(singleJson.Rotatable).toBe(false);
  });

  it('strips inline # comments and guards NaN coordinates in parseObjToStudioMesh', () => {
    const obj = [
      'v 0 0 0 # origin',
      'v 1 0 0 # +x',
      'v 0 1 0 # +y',
      'f 1 2 3 # front triangle comment',
    ].join('\n');
    const mesh = parseObjToStudioMesh(obj, 'commented', false);
    expect(mesh.indices.length).toBe(3);
    expect(mesh.positions.length).toBe(9);

    const nanObj = ['v NaN 0 0', 'v 1 0 0', 'v 0 1 0', 'f 1 2 3'].join('\n');
    const nanMesh = parseObjToStudioMesh(nanObj, 'nan_guard', true);
    expect(nanMesh.positions.every((n) => Number.isFinite(n))).toBe(true);
  });

  it('decodes URL-safe, unpadded, and out-of-alphabet characters safely in base64ToBytes without -1 sign-extension corruption', () => {
    const raw = new Uint8Array([0xfb, 0xff, 0xbf, 0x41]);
    const std = bytesToBase64(raw); // "+/+_QQ==" -> "+/+/QQ=="
    const urlSafeUnpadded = std.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(Array.from(base64ToBytes(urlSafeUnpadded))).toEqual(Array.from(raw));

    // Unpadded 2-char base64 ("YQ" === "a")
    expect(Array.from(base64ToBytes('YQ'))).toEqual([97]);
  });

  it('preserves multi-texture cylinder textureId and extended StudioBlockMeta fields across .bbmodel export/import', () => {
    const proj = createPresetProject();
    const secondSlot = addTextureSlot(proj, 'nozzle_secondary.png', 32, 32);
    const secondSlotId = secondSlot.id;
    const cyl = createCylinderElement({ name: 'nozzle', axis: 'z', textureId: secondSlotId });
    proj.elements = [cyl];
    proj.meta.efficiency = 1.75;
    proj.meta.door = { MoveDirection: 'Right', Speed: 3 };
    proj.meta.size = { x: 2, y: 2, z: 1 };

    const reimported = importBbmodel(exportBbmodel(proj));
    const reCyl = reimported.elements[0]!;
    expect(reCyl.kind).toBe('cylinder');
    if (reCyl.kind === 'cylinder') {
      expect(reCyl.textureId).toBe(reimported.textures![1]!.id);
    }
    expect(reimported.meta.efficiency).toBe(1.75);
    expect(reimported.meta.door).toEqual({ MoveDirection: 'Right', Speed: 3 });
    expect(reimported.meta.size).toEqual({ x: 2, y: 2, z: 1 });
  });

  it('computes accurate averageColor on 1-bit / 4-bit packed grayscale PNGs', () => {
    // 4x1 1-bit grayscale PNG: 0b11110000 -> all 4 pixels are 1 (white = 255)
    const packed1Bit = encodePng({
      width: 4,
      height: 1,
      data: new Uint8Array([0xf0]),
      channels: 1,
      depth: 1,
    });
    expect(averageColor(packed1Bit)).toEqual([255, 255, 255]);
  });
});

describe('Core & Schema Regressions — Multi-Version Schema Validator, Detector & Migrator', () => {
  const asRecord = (v: unknown): Record<string, unknown> => v as Record<string, unknown>;
  const asWsInput = (v: unknown): WorkspaceValidationInput => v as WorkspaceValidationInput;

  it('rejects non-object entity roots cleanly and never crashes on null/array/primitive inputs across detector, validator, and migrator', () => {
    expect(detectTargetVersionFromConfig(asRecord([]))).toMatchObject({
      versionId: '0.1.5.1',
      detected: false,
    });
    expect(validateConfigForVersion(asRecord([]), '0.1.6').some((d) => d.code === 'INVALID_ENTITY_ROOT')).toBe(true);
    expect(validateBlockForVersion(asRecord(null), '0.1.6').some((d) => d.code === 'INVALID_ENTITY_ROOT')).toBe(true);
    expect(validateItemForVersion(asRecord('str'), '0.1.6').some((d) => d.code === 'INVALID_ENTITY_ROOT')).toBe(true);
    expect(validateProjectileForVersion(asRecord(123), '0.1.6').some((d) => d.code === 'INVALID_ENTITY_ROOT')).toBe(true);
    expect(validateMobForVersion(asRecord(false), '0.1.6').some((d) => d.code === 'INVALID_ENTITY_ROOT')).toBe(true);

    expect(validateWorkspaceForVersion(asWsInput(null), '0.1.6').counts.error).toBe(0);
    expect(
      previewMigration(
        asWsInput({ config: null, blocks: [{ id: 'null_raw', raw: null }] }),
        '0.1.5.1',
        '0.1.6',
      ).supported,
    ).toBe(true);
  });

  it('enforces declared field value types, non-string/empty enums, and ComponentSchema.requires while preserving valid shorthand unions', () => {
    const badBlock = {
      ID: 'bad_types',
      Type: 123,
      Rotatable: 'yes',
      OxygenGenerator: { Volume: 'fast' },
      Door: { AutoCloseMode: '' },
      Components: [42, 'dispenser'],
    };
    const diags = validateBlockForVersion(badBlock, '0.1.6', 'bad_types');
    expect(diags.some((d) => d.field === 'Type' && d.severity === 'error')).toBe(true);
    expect(diags.some((d) => d.field === 'Rotatable' && d.code === 'INVALID_FIELD_TYPE')).toBe(true);
    expect(diags.some((d) => d.field === 'OxygenGenerator.Volume' && d.code === 'INVALID_FIELD_TYPE')).toBe(true);
    expect(diags.some((d) => d.field === 'Door.AutoCloseMode' && d.code === 'INVALID_ENUM_VALUE')).toBe(true);
    expect(diags.some((d) => d.field === 'Components' && d.code === 'INVALID_FIELD_TYPE')).toBe(true);
    expect(diags.some((d) => d.field === 'Components' && d.code === 'MISSING_REQUIRED_COMPONENT' && d.severity === 'warning')).toBe(true);

    // Valid shorthand unions: Extends array & string Textures.Active + satisfied dispenser -> storage dependency
    expect(validateConfigForVersion({ ModId: 'm', Extends: ['default'], MinBaseVersion: '0.1.6' }, '0.1.6')).toEqual([]);
    const goodDispenser = validateBlockForVersion(
      { ID: 'disp', Type: 'modular', Textures: { Active: 'dispTex' }, Components: ['storage', 'dispenser'] },
      '0.1.6',
      'disp',
    );
    expect(goodDispenser).toEqual([]);
  });

  it('keeps previewMigration idempotent on MinBaseVersion 0.1.6 and matches Door.AutoClose case-insensitively', () => {
    const preview = previewMigration(
      {
        config: { ModId: 'already_new', Extends: 'default', MinBaseVersion: '0.1.6' },
        blocks: [{ id: 'ci_door', raw: { ID: 'ci_door', door: { autoclose: false } } }],
      },
      '0.1.5.1',
      '0.1.6',
    );
    expect(preview.changes.some((c) => c.field === 'MinBaseVersion')).toBe(false);
    expect(preview.changes.some((c) => c.field === 'Door.AutoCloseMode' && c.toValue === 'never')).toBe(true);
    expect(compareVersions('v0.1.6', '0.1.6.0')).toBe(0);
  });
});

describe('Core & Schema Regressions — Syntax Highlighter & MediaWiki Export', () => {
  it("escapes single quotes in escapeHtml and handles CRLF, incomplete \\u escapes, and unclosed /* comments in syntax highlighters", () => {
    expect(escapeHtml(`a'b"c<d>e&f`)).toBe('a&#39;b&quot;c&lt;d&gt;e&amp;f');

    const crlfWiki = "{{BlockInfobox\r\n| Mass = 5\r\n* '''Durability:''' 50\r\n}}";
    const wikiHtml = highlightWikitextHtml(crlfWiki);
    expect(wikiHtml).toContain('class="hl-key"');
    expect(wikiHtml).toContain('class="hl-bul"');

    // Incomplete \u escape inside first string must not invert string/key quotes for subsequent keys
    const brokenUnicodeJson = '{"first": "bad\\u12", "second": "ok"} /* unclosed comment';
    const jsonHtml = highlightJsonHtml(brokenUnicodeJson);
    expect(jsonHtml).toContain('<span class="hl-key" style="color:#7dd3fc;">&quot;second&quot;</span>');
    expect(jsonHtml).toContain('<span class="hl-str" style="color:#f6ad7b;">&quot;ok&quot;</span>');
    expect(jsonHtml).toContain('class="hl-cmt"');
  });

  it('renders MinDamage-MaxDamage in generateMobsIndexWiki, disambiguates colliding wiki filenames, strips XML 1.0 C0 chars, and bounds upscalePixelPngNearest', () => {
    const b1 = createPresetProject();
    b1.meta.blockId = 'plate_mk1';
    b1.meta.name = 'Hull Plate';
    const b2 = createPresetProject();
    b2.meta.blockId = 'plate_mk2';
    b2.meta.name = 'Hull Plate'; // Same display name -> must not overwrite blocks/Hull_Plate.wikitext

    const mob: MobJSON = {
      Id: 'cave_crawler',
      Name: 'Cave Crawler | Elite',
      Behaviour: 'parasite',
      Model: 'Resources/Models/Mobs/crawler.obj',
      Texture: 'Resources/Textures/Mobs/crawler.png',
      Health: 35,
      MinDamage: 6,
      MaxDamage: 12,
    };

    const ctx: WikiEntityContext = {
      modName: 'TestMod',
      modId: 'test_mod',
      blocks: [b1, b2],
      items: new Map(),
      mobs: new Map([['cave_crawler', mob]]),
      blueprints: new Map(),
      machineRecipes: new Map(),
      categories: null,
      lootTables: new Map(),
      asteroids: new Map(),
    };

    const mobsIdx = generateMobsIndexWiki(ctx);
    expect(mobsIdx.wikitext).toContain('6-12');

    expect(wikiImageFilename('   ')).toBe('Block.png');
    expect(wikiPageSlug('Bad [Title] #1')).not.toMatch(/[\[\]#]/);

    const exported = buildWikiExportFiles(ctx);
    const blockWikiFiles = Object.keys(exported).filter((k) => k.startsWith('blocks/'));
    expect(blockWikiFiles.length).toBe(2);

    const xml = buildMediaWikiImportXml([
      { title: 'Ctrl\x00Title', wikitext: 'Valid\x07Text\x1fEnd' },
    ]);
    expect(/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(xml)).toBe(false);
    expect(xml).toContain('<text bytes="12" xml:space="preserve">ValidTextEnd</text>');

    const widePng = encodePng({
      width: 2400,
      height: 1,
      data: new Uint8Array(2400 * 4).fill(200),
      channels: 4,
      depth: 8,
    });
    expect(upscalePixelPngNearest(widePng, Number.NaN)).toBe(widePng);
    expect(upscalePixelPngNearest(widePng, -16)).toBe(widePng);
    // Capped at 4096 max output dimension -> 2400 * 2 > 4096 so scale=1 returns input unchanged without multi-GB alloc
    expect(upscalePixelPngNearest(widePng, 100_000)).toBe(widePng);
    expect(upscalePixelPngNearest(widePng, Number.POSITIVE_INFINITY)).toBe(widePng);
  });
});
