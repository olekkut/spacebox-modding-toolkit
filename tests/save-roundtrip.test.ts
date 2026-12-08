// Open-then-save round trips: saving a mod must not change what the user did not edit.
import { describe, it, expect } from 'vitest';
import { encode } from 'fast-png';
import { buildWorkspaceFiles, importWorkspaceFromFiles, type DirectoryWritable } from '../src/core/studio-workspace';
import { findWorkspaceRootPrefix } from '../src/core/workspace/workspace-types';
import { parseLooseJson } from '../src/core/gameset';
import { StudioStore } from '../src/ui/studio-store';
import { resolveModFolder } from '../src/ui/store/workspace-io';
import { buildMechWorksFiles } from '../src/core/mechworks';
import { buildDoorsFiles } from '../src/core/doors';
import { buildAeroShapesFiles } from '../src/core/aeroshapes';
import { buildChromaHullFiles } from '../src/core/chromahull';

const enc = new TextEncoder();
const dec = new TextDecoder();
const text = (s: string): Uint8Array => enc.encode(s);
const png = (rgba: [number, number, number, number]): Uint8Array => {
  const data = new Uint8Array(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i++) data.set(rgba, i * 4);
  return encode({ width: 16, height: 16, data, channels: 4, depth: 8 });
};
const json = (bytes: Uint8Array | undefined): Record<string, unknown> => {
  expect(bytes).toBeDefined();
  return parseLooseJson(dec.decode(bytes!)) as Record<string, unknown>;
};

/** A small mod written by hand the way people (and the game's Default set) write them, not by this toolkit. */
function sampleMod(): Record<string, Uint8Array> {
  return {
    'config.json': text(`{
  // Mod settings
  "ModID": "MyMod",
  "ModName": "My Mod",
  "Extends": ["default", "chromahull"],
  "Author": "someone",
  "Version": "1.2.0",
  "Website": "https://example.invalid"
}
`),
    'Blocks/order.json': text('["zz_first", "gravity_generator", "aa_second"]'),
    'Blocks/Devices/gravity_generator/gravity_generator.json': text(`{
    "ID": "gravity_generator",
    "Type": "gravity",
    "Name": "Heavy Gravity Generator Mk2",
    "Description": "Generates 50 kW, range 200m",
    "Durability": 1000,
    "Mass": 40,
    "Textures": { "Active": "gravTex" }
}`),
    'Blocks/Devices/gravity_generator/gravTex.png': png([90, 80, 200, 255]),
    'Blocks/Devices/gravity_generator/blueprint.json': text('{"Product":{"Item":"gravity_generator","Quantity":2},"Ingredients":[{"Item":"steel","Quantity":7},{"Item":"chip","Quantity":3}]}'),
    'Blocks/Custom/zz_first/zz_first.json': text('{"ID":"zz_first","Name":"First","Textures":{"Active":"zzTex"}}'),
    'Blocks/Custom/zz_first/zzTex.png': png([200, 30, 30, 255]),
    'Blocks/Custom/aa_second/aa_second.json': text('{"ID":"aa_second","Name":"Second","Type":"Generator","Generator":{"Power":5},"Textures":{"Active":"aaTex"}}'),
    'Blocks/Custom/aa_second/aaTex.png': png([30, 200, 30, 255]),
    'Items/Patches/paint/paint.json': text('{"ID":"paint","Name":"Paint","Category":"items"}'),
    'Items/Patches/paint/paint.png': png([10, 10, 10, 255]),
    'Tutorials/intro.json': text('{"Id":"welcome","Title":"Welcome"}'),
    'Generation/Biomes/cold.json': text('{"Id":"frost","Name":"Frost"}'),
    'notes/readme.txt': text('hello'),
  };
}

const bytesEqual = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean =>
  !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

describe('saving an opened mod', () => {
  it('writes every untouched file back byte for byte and adds no duplicates', () => {
    const input = sampleMod();
    const out = buildWorkspaceFiles(importWorkspaceFromFiles(input));
    for (const [path, bytes] of Object.entries(input)) {
      expect(bytesEqual(out[path], bytes), `${path} changed`).toBe(true);
    }
    const added = Object.keys(out).filter((p) => !(p in input));
    expect(added).toEqual(['icon.png']);
  });

  it('reads the real block recipe, values and type instead of placeholders', () => {
    const ws = importWorkspaceFromFiles(sampleMod());
    const grav = ws.projects.find((p) => p.meta.blockId === 'gravity_generator')!.meta;
    expect(grav.makes).toBe(2);
    expect(grav.ingredients).toEqual([{ item: 'steel', qty: 7 }, { item: 'chip', qty: 3 }]);
    expect(grav.name).toBe('Heavy Gravity Generator Mk2');
    expect(grav.description).toBe('Generates 50 kW, range 200m');
    expect(grav.durability).toBe(1000);
    // The file's Type wins over a guess from the ID (gravity_generator is not a 'generator').
    expect(grav.type).toBe('gravity');
    expect(ws.blockOrder).toEqual(['zz_first', 'gravity_generator', 'aa_second']);
    expect(ws.modId).toBe('mymod');
  });

  it('changes only the edited field of an edited block', () => {
    const ws = importWorkspaceFromFiles(sampleMod());
    ws.projects.find((p) => p.meta.blockId === 'gravity_generator')!.meta.mass = 45;
    ws.projects.find((p) => p.meta.blockId === 'aa_second')!.meta.durability = 70;
    const out = buildWorkspaceFiles(ws);

    const grav = json(out['Blocks/Devices/gravity_generator/gravity_generator.json']);
    expect(grav.Mass).toBe(45);
    expect(grav.Type).toBe('gravity');
    expect(grav.Name).toBe('Heavy Gravity Generator Mk2');
    expect(grav.Description).toBe('Generates 50 kW, range 200m');
    expect(grav.Durability).toBe(1000);
    for (const absent of ['Generator', 'Sounds', 'Category', 'PowerToDrill', 'FrontDirection', 'IsTransparent']) {
      expect(grav, `${absent} was added`).not.toHaveProperty(absent);
    }
    expect(Object.keys(out).some((p) => p.startsWith('Blocks/Custom/gravity_generator'))).toBe(false);
    // Its recipe was not edited, so the original file is kept.
    expect(bytesEqual(out['Blocks/Devices/gravity_generator/blueprint.json'], sampleMod()['Blocks/Devices/gravity_generator/blueprint.json'])).toBe(true);

    const second = json(out['Blocks/Custom/aa_second/aa_second.json']);
    expect(second.Type).toBe('Generator');
    expect(second.Generator).toEqual({ Power: 5 });
    expect(second.Durability).toBe(70);
    // Neither block had a blueprint of its own creation, and none is invented.
    expect(out['Blocks/Custom/aa_second/blueprint.json']).toBeUndefined();
  });

  it('writes a recipe edited in the 3D Studio over the block blueprint, keeping its place', () => {
    const ws = importWorkspaceFromFiles(sampleMod());
    const grav = ws.projects.find((p) => p.meta.blockId === 'gravity_generator')!;
    grav.meta.ingredients = [{ item: 'steel', qty: 9 }];
    const bp = json(buildWorkspaceFiles(ws)['Blocks/Devices/gravity_generator/blueprint.json']);
    expect(bp).toEqual({ Product: { Item: 'gravity_generator', Quantity: 2 }, Ingredients: [{ Item: 'steel', Quantity: 9 }] });
  });

  it('writes a block recipe edited in the Recipes panel', () => {
    const ws = importWorkspaceFromFiles(sampleMod());
    ws.blueprints!.set('gravity_generator', { Product: { Item: 'gravity_generator', Quantity: 4 }, Ingredients: [{ Item: 'gold', Quantity: 1 }] });
    const bp = json(buildWorkspaceFiles(ws)['Blocks/Devices/gravity_generator/blueprint.json']);
    expect(bp.Product).toEqual({ Item: 'gravity_generator', Quantity: 4 });
    expect(bp.Ingredients).toEqual([{ Item: 'gold', Quantity: 1 }]);
  });

  it('keeps config.json key spelling, ModId case and an Extends list when other fields change', () => {
    const ws = importWorkspaceFromFiles(sampleMod());
    ws.modName = 'My Renamed Mod';
    const cfg = json(buildWorkspaceFiles(ws)['config.json']);
    expect(cfg).toEqual({
      ModID: 'MyMod',
      ModName: 'My Renamed Mod',
      Extends: ['default', 'chromahull'],
      Author: 'someone',
      Version: '1.2.0',
      Website: 'https://example.invalid',
    });
  });

  it('leaves deleted blocks out and keeps the remaining block order', () => {
    const ws = importWorkspaceFromFiles(sampleMod());
    ws.projects = ws.projects.filter((p) => p.meta.blockId !== 'gravity_generator');
    const out = buildWorkspaceFiles(ws);
    expect(out['Blocks/Devices/gravity_generator/gravity_generator.json']).toBeUndefined();
    expect(out['Blocks/Devices/gravity_generator/blueprint.json']).toBeUndefined();
    expect(json(out['Blocks/order.json'] as Uint8Array) as unknown).toEqual(['zz_first', 'aa_second']);
  });

  it('saves a renamed block under its new ID without overwriting the old file', () => {
    const ws = importWorkspaceFromFiles(sampleMod());
    ws.projects.find((p) => p.meta.blockId === 'zz_first')!.meta.blockId = 'zz_renamed';
    const out = buildWorkspaceFiles(ws);
    expect(json(out['Blocks/Custom/zz_renamed/zz_renamed.json']).ID).toBe('zz_renamed');
    expect(out['Blocks/Custom/zz_first/zz_first.json']).toBeUndefined();
    expect(json(out['Blocks/order.json'] as Uint8Array) as unknown).toEqual(['gravity_generator', 'aa_second', 'zz_renamed']);
  });

  it('writes edited items, tutorials and biomes back to the files they came from', () => {
    const ws = importWorkspaceFromFiles(sampleMod());
    const items = ws.items as Array<Record<string, unknown>>;
    items.find((i) => i.ID === 'paint')!.Name = 'Red Paint';
    ws.tutorials!.get('welcome')!.Title = 'Hello';
    (ws.biomes as Map<string, Record<string, unknown>>).get('frost')!.Name = 'Ice';
    const out = buildWorkspaceFiles(ws);
    expect(json(out['Items/Patches/paint/paint.json']).Name).toBe('Red Paint');
    expect(json(out['Tutorials/intro.json']).Title).toBe('Hello');
    expect(json(out['Generation/Biomes/cold.json']).Name).toBe('Ice');
    for (const dup of ['Items/items/paint/paint.json', 'Tutorials/welcome.json', 'Generation/Biomes/frost.json']) {
      expect(out[dup], dup).toBeUndefined();
    }
  });
});

describe('the built-in sample mods', () => {
  it.each([
    ['MechWorks', buildMechWorksFiles],
    ['Blast Doors', buildDoorsFiles],
    ['AeroShapes', buildAeroShapesFiles],
    ['ChromaHull', buildChromaHullFiles],
  ])('%s saves back unchanged after opening', (_name, build) => {
    const input = build();
    const out = buildWorkspaceFiles(importWorkspaceFromFiles(input));
    const changed = Object.keys(input).filter((p) => !bytesEqual(out[p], input[p]));
    expect(changed).toEqual([]);
  });
});

describe('opening a parent folder', () => {
  it('finds the mod one level down and saves into that folder', async () => {
    const wrapped: Record<string, Uint8Array> = {};
    for (const [p, b] of Object.entries(sampleMod())) wrapped[`MyMod-main/${p}`] = b;
    const prefix = findWorkspaceRootPrefix(wrapped);
    expect(prefix).toBe('MyMod-main/');

    const opened: string[] = [];
    const dir = (name: string): DirectoryWritable => ({
      name,
      async getDirectoryHandle(sub: string) { opened.push(sub); return dir(sub); },
      async getFileHandle() { throw new Error('not used'); },
    });
    const modDir = await resolveModFolder(dir('Downloads'), prefix);
    expect(modDir.name).toBe('MyMod-main');
    expect(opened).toEqual(['MyMod-main']);
    expect((await resolveModFolder(dir('MyMod'), '')).name).toBe('MyMod');
  });
});

describe('File > Recover', () => {
  const folder: DirectoryWritable = {
    name: 'open-mod',
    async getDirectoryHandle() { return folder; },
    async getFileHandle() { throw new Error('not used'); },
  };

  it('restores another mod without the open folder or its files', () => {
    const other = new StudioStore();
    other.replaceWorkspace(importWorkspaceFromFiles(sampleMod()));
    const { text: snapshot } = other.snapshotText();

    const store = new StudioStore();
    store.replaceWorkspace(importWorkspaceFromFiles({ 'config.json': text('{"ModId":"open_mod"}'), 'notes/a.txt': text('a') }), folder);
    store.restoreSnapshotText(snapshot);
    expect(store.workspace.modId).toBe('mymod');
    expect(store.dirHandle).toBeNull();
    expect(store.workspace.sourceFiles?.has('notes/a.txt') ?? false).toBe(false);
  });

  it('keeps the folder when restoring a snapshot of the same mod', () => {
    const store = new StudioStore();
    store.replaceWorkspace(importWorkspaceFromFiles(sampleMod()), folder);
    const { text: snapshot } = store.snapshotText();
    store.restoreSnapshotText(snapshot);
    expect(store.dirHandle).toBe(folder);
  });
});

describe('saving through the store', () => {
  it('writes an opened, unedited mod back unchanged', async () => {
    const input = sampleMod();
    const written = new Map<string, Uint8Array>();
    const dir = (prefix: string): DirectoryWritable => ({
      name: prefix || 'mod',
      async getDirectoryHandle(sub: string) { return dir(prefix ? `${prefix}/${sub}` : sub); },
      async getFileHandle(fileName: string) {
        const full = prefix ? `${prefix}/${fileName}` : fileName;
        return {
          async createWritable() {
            return { async write(data: Uint8Array) { written.set(full, data); }, async close() {} };
          },
        };
      },
    });
    const store = new StudioStore();
    store.replaceWorkspace(importWorkspaceFromFiles(input), dir(''));
    await store.saveToDirectory();
    for (const [path, bytes] of Object.entries(input)) {
      expect(bytesEqual(written.get(path), bytes), `${path} changed`).toBe(true);
    }
  });
});
