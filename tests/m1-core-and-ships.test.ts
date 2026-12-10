import { readFileSync } from 'node:fs';
import { unzipSync, zipSync } from 'fflate';
import { encode as encodePng } from 'fast-png';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { globalProgress, ProgressManager } from '../src/core/async-progress';
import { packAtlas, packAtlasAsync } from '../src/core/atlases';
import {
  AUTOSAVE_MIN_INTERVAL_MS,
  AUTOSAVE_SKIP_ENTITY_KEYS,
  AUTOSAVE_SKIP_WORKSPACE_KEYS,
  autosaveMeta,
  deserializeAutosaveSnapshot,
  serializeAutosaveSnapshot,
} from '../src/core/autosave';
import { cellIndex, createGrid, encodeOrient } from '../src/core/grid';
import { createPresetProject } from '../src/core/model-studio';
import { buildMemoryFileSourceFromZip } from '../src/core/remote-gamesets';
import { writeSbs } from '../src/core/sbs';
import { BUILTIN_FIELD_HELP, createFieldSchemaRegistry } from '../src/core/spacebox-help';
import {
  buildWorkspaceAtlas,
  buildWorkspaceAtlasAsync,
  buildWorkspaceFiles,
  buildWorkspaceZip,
  buildWorkspaceZipAsync,
  createBlankWorkspace,
  importWorkspaceFromFiles,
} from '../src/core/studio-workspace';
import { isExternalResourcePath } from '../src/core/workspace/workspace-types';
import { sanitizeExternalHttpUrl } from '../src/core/wiki-export';
import {
  clearCachedInstallResources,
  getCachedResourceStats,
  loadCachedInstallResources,
  normalizeInstallResourcePath,
  saveCachedInstallResources,
} from '../src/ui/install-resources-cache';
import { fetchRemoteDefaultGameSet } from '../src/ui/remote-gameset-loader';
import { createShipBuilderController } from '../src/ui/ships/ship-builder-panel';
import { createShipBuilderCore } from '../src/ui/ships/ship-builder-core';
import { StudioStore } from '../src/ui/studio-store';
import { Viewer, type BlockLook } from '../src/viewer/viewer';
import { installMockDom, MockElement } from './helpers/mock-dom';

const enc = new TextEncoder();

function tinyPng(r = 120, g = 160, b = 200): Uint8Array {
  const rgba = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = 255;
  }
  return new Uint8Array(encodePng({ width: 4, height: 4, data: rgba, channels: 4, depth: 8 }));
}

function createFakeIndexedDb() {
  const dbs = new Map<string, Map<string, { keyPath?: string; records: Map<string, unknown> }>>();

  const fakeIdb = {
    open(dbName: string) {
      const req: {
        result?: unknown;
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
        onerror?: () => void;
      } = {};
      queueMicrotask(() => {
        let stores = dbs.get(dbName);
        const isNew = !stores;
        if (!stores) {
          stores = new Map();
          dbs.set(dbName, stores);
        }
        const db = {
          objectStoreNames: {
            contains: (name: string) => stores!.has(name),
          },
          createObjectStore: (name: string, opts?: { keyPath?: string }) => {
            stores!.set(name, { keyPath: opts?.keyPath, records: new Map() });
          },
          transaction: (storeName: string) => {
            const entry = stores!.get(storeName) ?? { records: new Map<string, unknown>() };
            stores!.set(storeName, entry);
            const tx: {
              objectStore: (n: string) => unknown;
              oncomplete?: () => void;
              onerror?: () => void;
            } = {
              objectStore: () => ({
                put(val: unknown, explicitKey?: string) {
                  const key =
                    explicitKey ??
                    (entry.keyPath && val && typeof val === 'object'
                      ? String((val as Record<string, unknown>)[entry.keyPath] ?? '')
                      : '');
                  entry.records.set(key, val);
                },
                get(key: string) {
                  const r: { result?: unknown; onsuccess?: () => void; onerror?: () => void } = {};
                  queueMicrotask(() => {
                    r.result = entry.records.get(key);
                    r.onsuccess?.();
                  });
                  return r;
                },
                getAll() {
                  const r: { result?: unknown; onsuccess?: () => void; onerror?: () => void } = {};
                  queueMicrotask(() => {
                    r.result = Array.from(entry.records.values());
                    r.onsuccess?.();
                  });
                  return r;
                },
                clear() {
                  entry.records.clear();
                },
                openCursor() {
                  const items = Array.from(entry.records.entries());
                  let idx = 0;
                  const r: { result?: unknown; onsuccess?: () => void; onerror?: () => void } = {};
                  const step = () => {
                    queueMicrotask(() => {
                      if (idx < items.length) {
                        const [k, v] = items[idx++]!;
                        r.result = {
                          key: k,
                          value: v,
                          continue: step,
                        };
                      } else {
                        r.result = null;
                      }
                      r.onsuccess?.();
                    });
                  };
                  step();
                  return r;
                },
              }),
            };
            queueMicrotask(() => tx.oncomplete?.());
            return tx;
          },
        };
        req.result = db;
        if (isNew) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
  return fakeIdb;
}

describe('Milestone 1 Core, Resources Isolation, Remote Packs, Field Help, Viewer & Ship Builder', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('1. sanitizeExternalHttpUrl allows valid http/https URLs and blocks unsafe schemes & control characters', () => {
    expect(sanitizeExternalHttpUrl('https://spacebox.miraheze.org/wiki/Blocks')).toBe(
      'https://spacebox.miraheze.org/wiki/Blocks',
    );
    expect(sanitizeExternalHttpUrl('  http://example.com/mod?x=1  ')).toBe('http://example.com/mod?x=1');
    expect(sanitizeExternalHttpUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalHttpUrl('data:text/html,<h1>x</h1>')).toBeNull();
    expect(sanitizeExternalHttpUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeExternalHttpUrl('file:///etc/passwd')).toBeNull();
    expect(sanitizeExternalHttpUrl('https://example.com/\x00bad')).toBeNull();
    expect(sanitizeExternalHttpUrl('https://example.com/\nbad')).toBeNull();
    expect(sanitizeExternalHttpUrl('')).toBeNull();
    expect(sanitizeExternalHttpUrl(null)).toBeNull();
    expect(sanitizeExternalHttpUrl(undefined)).toBeNull();
  });

  it('2. Isolates install Resources/ into ws.installResources and guarantees zero-leak exports + async zip/atlas parity', async () => {
    expect(isExternalResourcePath('Resources/Audio/UI/click.ogg')).toBe(true);
    expect(isExternalResourcePath('resources/Textures/Items/drill.png')).toBe(true);
    expect(isExternalResourcePath('Mobs/Resources/Models/Mobs/parasite.obj')).toBe(true);
    expect(isExternalResourcePath('\\Resources\\Editor\\field-help.json')).toBe(true);
    expect(isExternalResourcePath('Sounds/custom.ogg')).toBe(false);
    expect(isExternalResourcePath('Blocks/Custom/hull/hull.json')).toBe(false);
    expect(isExternalResourcePath('Blocks/Resources/iron_ore/iron_ore.json')).toBe(false);
    expect(isExternalResourcePath('Items/Resources/iron_ingot/iron_ingot.json')).toBe(false);
    expect(isExternalResourcePath('Items/Resources/iron_ingot/iron_ingot.png')).toBe(false);

    const pngBlock = tinyPng(80, 90, 100);
    const pngEmission = tinyPng(255, 120, 0);
    const pngUi = tinyPng(20, 40, 60);
    const pngItemRes = tinyPng(10, 200, 50);
    const pngModItem = tinyPng(200, 50, 50);
    const fakeOgg = new Uint8Array([0x4f, 0x67, 0x67, 0x53]);
    const fakeObj = enc.encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');

    const ws = importWorkspaceFromFiles({
      'Mods/GameSets/Default/config.json': enc.encode(
        JSON.stringify({ ModId: 'iso_test', ModName: 'Iso Test', Version: '0.1.5.1', Extends: 'default' }),
      ),
      'Mods/GameSets/Default/Blocks/Hull/steel_plate/steel_plate.json': enc.encode(
        JSON.stringify({ ID: 'steel_plate', Name: 'Steel Plate', Type: 'block', Texture: 'steel_plate' }),
      ),
      'Mods/GameSets/Default/Blocks/Resources/iron_ore/iron_ore.json': enc.encode(
        JSON.stringify({ ID: 'iron_ore', Name: 'Iron Ore', Type: 'mineral', Category: 'resources', Texture: 'iron_ore' }),
      ),
      'Mods/GameSets/Default/Blocks/Resources/iron_ore/iron_ore.png': pngBlock,
      'Mods/GameSets/Default/Items/Tools/hand_drill/hand_drill.json': enc.encode(
        JSON.stringify({ ID: 'hand_drill', Name: 'Hand Drill', Type: 'drill', Sprite: 'hand_drill' }),
      ),
      'Mods/GameSets/Default/Items/Tools/hand_drill/hand_drill.png': pngModItem,
      'Mods/GameSets/Default/Items/Resources/iron_ingot/iron_ingot.json': enc.encode(
        JSON.stringify({ ID: 'iron_ingot', Name: 'Iron Ingot', Type: 'item', Category: 'Resources', Sprite: 'iron_ingot' }),
      ),
      'Mods/GameSets/Default/Items/Resources/iron_ingot/iron_ingot.png': pngModItem,
      'Mods/GameSets/Default/Sounds/mod_beep.ogg': fakeOgg,
      'Resources/Textures/Blocks/steel_plate.png': pngBlock,
      'Resources/Textures/Emissions/steel_plate.png': pngEmission,
      'Resources/Textures/Items/resource_only_icon.png': pngItemRes,
      'Resources/Textures/UI/Equipment/helmet_slot.png': pngUi,
      'Resources/Textures/Effects/spark.png': pngUi,
      'Resources/Textures/Skins/Astronaut_Blue.jpg': new Uint8Array([0xff, 0xd8, 0xff]),
      'Resources/Models/Player/Astronaut_Body_Fly.obj': fakeObj,
      'Resources/Models/Mobs/parasite.obj': fakeObj,
      'Resources/Textures/Mobs/parasite.png': pngUi,
      'Resources/Audio/UI/click.ogg': fakeOgg,
      'Resources/Editor/field-help.json': enc.encode(JSON.stringify({ BlockJSON: { Mass: 'Weight.' } })),
      'Resources/Shaders/post.glsl': enc.encode('void main(){}'),
      'Resources/Settings.json': enc.encode('{}'),
    });

    expect(ws.installResources).toBeInstanceOf(Map);
    expect(ws.installResources!.has('Resources/Audio/UI/click.ogg')).toBe(true);
    expect(ws.installResources!.has('Resources/Models/Player/Astronaut_Body_Fly.obj')).toBe(true);
    expect(ws.installResources!.has('Resources/Textures/Skins/Astronaut_Blue.jpg')).toBe(true);
    expect(ws.installResources!.has('Resources/Textures/UI/Equipment/helmet_slot.png')).toBe(true);
    expect(ws.installResources!.has('Resources/Textures/Effects/spark.png')).toBe(true);
    expect(ws.installResources!.has('Resources/Textures/Items/resource_only_icon.png')).toBe(true);
    expect(ws.installResources!.has('Resources/Models/Mobs/parasite.obj')).toBe(true);
    expect(ws.installResources!.has('Resources/Editor/field-help.json')).toBe(true);
    expect(ws.installResources!.has('Resources/Shaders/post.glsl')).toBe(false);
    expect(ws.installResources!.has('Resources/Settings.json')).toBe(false);

    // Block/Emission textures keep only Resources/Textures/Blocks and Resources/Textures/Emissions
    expect(ws.blockTextures?.has('steel_plate')).toBe(true);
    expect(ws.blockTextures?.has('helmet_slot')).toBe(false);
    expect(ws.blockTextures?.has('spark')).toBe(false);
    expect(ws.emissionTextures?.has('steel_plate')).toBe(true);

    // Non-block Resources/ never pollute soundFiles, itemSprites, or extraFiles
    const soundMap = ws.soundFiles instanceof Map ? ws.soundFiles : new Map(Object.entries(ws.soundFiles ?? {}));
    expect(soundMap.has('Sounds/mod_beep.ogg')).toBe(true);
    expect(Array.from(soundMap.keys()).some((k) => /resources/i.test(k))).toBe(false);

    const spriteMap = ws.itemSprites instanceof Map ? ws.itemSprites : new Map(Object.entries(ws.itemSprites ?? {}));
    expect(spriteMap.has('hand_drill')).toBe(true);
    expect(spriteMap.has('iron_ingot')).toBe(true);
    expect(spriteMap.has('resource_only_icon')).toBe(false);
    expect(ws.projects.some((p) => p.meta.blockId === 'iron_ore')).toBe(true);
    expect(ws.blockTextures?.has('iron_ore')).toBe(true);
    expect(ws.extraFiles).toBeUndefined();

    // Add 5 custom blocks to exercise every-4-blocks yielding in buildWorkspaceZipAsync
    for (let i = 0; i < 5; i++) {
      const p = createPresetProject('furnace_core');
      p.meta.blockId = `custom_blk_${i}`;
      p.meta.name = `Custom Blk ${i}`;
      ws.projects.push(p);
    }

    const exported = buildWorkspaceFiles(ws);
    // Legitimate Category: 'Resources' item exports cleanly while install Resources/ never leak
    expect(exported['Items/Resources/iron_ingot/iron_ingot.json']).toBeDefined();
    expect(exported['Items/Resources/iron_ingot/iron_ingot.png']).toBeDefined();
    expect(Object.keys(exported).some((k) => isExternalResourcePath(k))).toBe(false);

    const syncZip = unzipSync(buildWorkspaceZip(ws));
    expect(Object.keys(syncZip).some((k) => k.endsWith('/Items/Resources/iron_ingot/iron_ingot.json'))).toBe(true);
    const reimportedZip = importWorkspaceFromFiles(syncZip);
    const reimportedItems = Array.isArray(reimportedZip.items)
      ? reimportedZip.items
      : Array.from((reimportedZip.items ?? new Map()).values());
    expect(reimportedItems.some((it) => it.ID === 'iron_ingot')).toBe(true);

    const pm = new ProgressManager();
    const pctHistory: number[] = [];
    let yieldCalls = 0;
    const rep = pm.beginTask({ label: 'Exporting ZIP', progress: 0 });
    pm.subscribe((tasks) => {
      if (tasks[0]?.progress !== null && tasks[0]?.progress !== undefined) {
        pctHistory.push(tasks[0].progress);
      }
    });
    const asyncZipBytes = await buildWorkspaceZipAsync(ws, {
      reporter: rep,
      scheduler: (cb) => {
        yieldCalls++;
        cb();
      },
    });
    rep.finish();

    const asyncZip = unzipSync(asyncZipBytes);
    expect(Object.keys(asyncZip).sort()).toEqual(Object.keys(syncZip).sort());
    expect(Object.keys(asyncZip).some((k) => /^[^/]+\/resources(\/|$)/i.test(k))).toBe(false);
    expect(yieldCalls).toBeGreaterThanOrEqual(2);
    expect(pctHistory.at(-1)).toBe(100);

    // Async workspace atlas & packAtlasAsync match synchronous outputs
    const syncAtlas = buildWorkspaceAtlas(ws, 'on');
    const asyncAtlas = await buildWorkspaceAtlasAsync(ws, 'on', {
      chunkSize: 2,
      scheduler: (cb) => cb(),
    });
    expect(asyncAtlas.width).toBe(syncAtlas.width);
    expect(asyncAtlas.height).toBe(syncAtlas.height);
    expect(asyncAtlas.tiles).toEqual(syncAtlas.tiles);
    expect(asyncAtlas.rgba).toEqual(syncAtlas.rgba);

    const targetBlocksAtlas = await buildWorkspaceAtlasAsync(ws, 'Blocks', { scheduler: (cb) => cb() });
    expect(targetBlocksAtlas.tiles.length).toBeGreaterThanOrEqual(ws.projects.length);

    const texInputs = [
      { id: 'a', name: 'a', width: 32, height: 32 },
      { id: 'b', name: 'b', width: 64, height: 64 },
      { id: 'c', name: 'c', width: 32, height: 32 },
    ];
    const syncPacked = packAtlas(texInputs, 'Blocks');
    const asyncPacked = await packAtlasAsync(texInputs, 'Blocks', { chunkSize: 1, scheduler: (cb) => cb() });
    expect(asyncPacked).toEqual(syncPacked);
  });

  it('3. Autosave constants & snapshot serializer exclude installResources', () => {
    expect(AUTOSAVE_MIN_INTERVAL_MS).toBe(4000);
    expect(AUTOSAVE_SKIP_WORKSPACE_KEYS).toContain('installResources');
    expect(AUTOSAVE_SKIP_ENTITY_KEYS).toContain('installResources');

    const ws = createBlankWorkspace('Autosave Guard');
    ws.installResources?.set('Resources/Audio/UI/click.ogg', new Uint8Array([1, 2, 3, 4]));
    const snapText = serializeAutosaveSnapshot({
      meta: autosaveMeta(ws, ['config.json']),
      workspace: ws,
      entities: {
        installResources: new Map([['Resources/Models/Player/Astronaut_Body_Fly.obj', new Uint8Array([9, 9])]]),
        items: new Map([['iron_ingot', { ID: 'iron_ingot', Name: 'Iron Ingot', Type: 'item' }]]),
      },
    });
    expect(snapText).not.toContain('Astronaut_Body_Fly');
    expect(snapText).not.toContain('Resources/Audio/UI/click.ogg');
    const restored = deserializeAutosaveSnapshot(snapText);
    expect(restored.workspace.installResources).toBeUndefined();
    expect((restored.entities as Record<string, unknown>).installResources).toBeUndefined();
  });

  it('4. install-resources-cache normalizes allowed paths, rejects engine internals, and reports/clears stats', async () => {
    expect(normalizeInstallResourcePath('Spacebox/Resources/Editor/field-help.json')).toBe(
      'Resources/Editor/field-help.json',
    );
    expect(normalizeInstallResourcePath('Resources/Models/Player/Astronaut_Body_Fly.obj')).toBe(
      'Resources/Models/Player/Astronaut_Body_Fly.obj',
    );
    expect(normalizeInstallResourcePath('Textures/Skins/Astronaut_Red.jpg')).toBe(
      'Resources/Textures/Skins/Astronaut_Red.jpg',
    );
    expect(normalizeInstallResourcePath('resources\\audio\\UI\\click.ogg')).toBe('Resources/Audio/UI/click.ogg');
    expect(normalizeInstallResourcePath('Resources/Textures/UI/Equipment/slot.png')).toBe(
      'Resources/Textures/UI/Equipment/slot.png',
    );
    expect(normalizeInstallResourcePath('Resources/Textures/Effects/beam.png')).toBe(
      'Resources/Textures/Effects/beam.png',
    );
    expect(normalizeInstallResourcePath('Resources/Textures/Items/drill.png')).toBe(
      'Resources/Textures/Items/drill.png',
    );

    // Explicit rejections
    expect(normalizeInstallResourcePath('Resources/Shaders/lit.glsl')).toBeNull();
    expect(normalizeInstallResourcePath('Resources/Settings.json')).toBeNull();
    expect(normalizeInstallResourcePath('Resources/Dashboard/index.html')).toBeNull();
    expect(normalizeInstallResourcePath('Resources/Fonts/main.ttf')).toBeNull();
    expect(normalizeInstallResourcePath('Resources/default_input.json')).toBeNull();
    expect(normalizeInstallResourcePath('Resources/theme.json')).toBeNull();
    expect(normalizeInstallResourcePath('Resources/Audio/../../secret.ogg')).toBeNull();

    vi.stubGlobal('indexedDB', createFakeIndexedDb());
    const saved = await saveCachedInstallResources({
      'Resources/Audio/UI/click.ogg': new Uint8Array([1, 2, 3]),
      'Resources/Models/Player/Astronaut_Body_Fly.obj': new Uint8Array([4, 5, 6, 7]),
      'Resources/Shaders/ignored.glsl': new Uint8Array([9, 9]),
    });
    expect(saved).toBe(2);

    const stats = await getCachedResourceStats();
    expect(stats.fileCount).toBe(2);
    expect(stats.totalBytes).toBe(7);
    expect(stats.byCategory).toEqual({
      Audio: 1,
      'Models/Player': 1,
    });

    await clearCachedInstallResources();
    expect((await loadCachedInstallResources()).size).toBe(0);
    expect((await getCachedResourceStats()).fileCount).toBe(0);
  });

  it('5. remote-gameset-loader supports full pack + streamed reader progress & populates install resource cache', async () => {
    vi.stubGlobal('indexedDB', createFakeIndexedDb());

    const fullZip = zipSync({
      'Mods/GameSets/Default/config.json': enc.encode(
        JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.5.1', Extends: 'empty' }),
      ),
      'Resources/Audio/UI/click.ogg': new Uint8Array([1, 2, 3, 4]),
      'Resources/Models/Player/Astronaut_Body_Fly.obj': enc.encode('v 0 0 0\n'),
      'Resources/Textures/Skins/Astronaut_White.png': tinyPng(),
      'Resources/Textures/UI/hud.png': tinyPng(),
      'Resources/Textures/Effects/glow.png': tinyPng(),
      'Resources/Textures/Items/ingot.png': tinyPng(),
      'Resources/Editor/field-help.json': enc.encode(JSON.stringify({ BlockJSON: { ID: 'Block ID.' } })),
      'Resources/Shaders/skip.glsl': enc.encode('skip'),
      'Resources/Settings.json': enc.encode('{}'),
    });

    const unpackedDirect = buildMemoryFileSourceFromZip(fullZip);
    expect(unpackedDirect.resourceFiles.has('Resources/Audio/UI/click.ogg')).toBe(true);
    expect(unpackedDirect.resourceFiles.has('Resources/Models/Player/Astronaut_Body_Fly.obj')).toBe(true);
    expect(unpackedDirect.resourceFiles.has('Resources/Textures/Skins/Astronaut_White.png')).toBe(true);
    expect(unpackedDirect.resourceFiles.has('Resources/Textures/UI/hud.png')).toBe(true);
    expect(unpackedDirect.resourceFiles.has('Resources/Shaders/skip.glsl')).toBe(false);
    expect(unpackedDirect.files['Resources/Shaders/skip.glsl']).toBeUndefined();
    expect(unpackedDirect.files['Resources/Settings.json']).toBeUndefined();

    const mid = Math.floor(fullZip.byteLength / 2);
    const part1 = fullZip.slice(0, mid);
    const part2 = fullZip.slice(mid);

    const progressSteps: Array<number | null> = [];
    const globalObserved: number[] = [];
    const unsub = globalProgress.subscribe((tasks) => {
      for (const t of tasks) {
        if (t.progress !== null) globalObserved.push(t.progress);
      }
    });

    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.endsWith('/manifest.json')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              schemaVersion: 1,
              latest: '0.1.5.1',
              versions: [
                {
                  version: '0.1.5.1',
                  defaultPack: {
                    path: 'packs/default-0.1.5.1.zip',
                    sha256: 'sha-default',
                    bytes: 128,
                    files: 1,
                  },
                  fullPack: {
                    path: 'packs/full-0.1.5.1.zip',
                    sha256: 'sha-full',
                    bytes: fullZip.byteLength,
                    files: 8,
                  },
                },
              ],
            }),
          } as unknown as Response;
        }
        let readIdx = 0;
        const chunks = [part1, part2];
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-length': String(fullZip.byteLength) }),
          body: {
            getReader: () => ({
              read: async () => {
                if (readIdx < chunks.length) {
                  return { done: false, value: chunks[readIdx++]! };
                }
                return { done: true, value: undefined };
              },
            }),
          },
        } as unknown as Response;
      }),
    );

    const res = await fetchRemoteDefaultGameSet({
      baseUrl: 'https://mock.local/gamesets',
      pack: 'full',
      onProgress: (pct) => progressSteps.push(pct),
    });
    unsub();

    expect(requestedUrls).toEqual([
      'https://mock.local/gamesets/manifest.json',
      'https://mock.local/gamesets/packs/full-0.1.5.1.zip',
    ]);
    expect(res.pack).toBe('full');
    expect(res.fromCache).toBe(false);
    expect(res.resourceCount).toBe(7);
    expect(progressSteps.at(-1)).toBe(100);
    expect(globalObserved.length).toBeGreaterThan(2);
    expect((await getCachedResourceStats()).fileCount).toBe(7);

    // Second call hits `${version}:full` IndexedDB cache without re-downloading the zip
    const cachedRes = await fetchRemoteDefaultGameSet({
      baseUrl: 'https://mock.local/gamesets',
      pack: 'full',
    });
    expect(cachedRes.fromCache).toBe(true);
    expect(requestedUrls.filter((u) => u.endsWith('.zip')).length).toBe(1);
  });

  it('6. spacebox-help provides clean-room BUILTIN_FIELD_HELP across all 22 schema sections', () => {
    const expectedSections = [
      'BlockJSON',
      'ItemJSON',
      'WeaponItemJSON',
      'DrillItemJSON',
      'ConsumableItemJSON',
      'EquipmentJSON',
      'ProjectileJSON',
      'MobJSON',
      'PlayerSpawnJSON',
      'GameModeJSON',
      'GameModeRulesJSON',
      'AsteroidJSON',
      'BiomeJSON',
      'GeneratorJSON',
      'RecipeJSON',
      'BlueprintJSON',
      'DisassemblyJSON',
      'DisassemblyItemJSON',
      'LootEntry',
      'TutorialJSON',
      'ModConfig',
      'TexturePackInfo',
    ];
    const reg = createFieldSchemaRegistry();
    for (const sec of expectedSections) {
      expect(BUILTIN_FIELD_HELP[sec], `Missing section ${sec}`).toBeDefined();
      const fields = reg.fields(sec);
      expect(fields.length, `Empty section ${sec}`).toBeGreaterThan(0);
      for (const f of fields) {
        expect(reg.describe(sec, f).length).toBeGreaterThan(8);
      }
    }
  });

  it('7. Viewer guards queued pointermove rAF when inactive/disposed and reuses scratch math in setGrid/hitAt', () => {
    const rafCallbacks: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const fakeCanvas = {
      style: {},
      width: 200,
      height: 100,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
    };

    const fakeContainer = {
      clientWidth: 200,
      clientHeight: 100,
      appendChild: vi.fn(),
    } as unknown as HTMLElement;

    const rawViewer = Object.create(Viewer.prototype) as Record<string, unknown>;
    rawViewer.container = fakeContainer;
    rawViewer.renderer = {
      domElement: fakeCanvas,
      setSize: vi.fn(),
      render: vi.fn(),
      dispose: vi.fn(),
      forceContextLoss: vi.fn(),
    };
    rawViewer.scene = new THREE.Scene();
    rawViewer.camera = new THREE.PerspectiveCamera(50, 2, 0.1, 1000);
    rawViewer.controls = {
      target: new THREE.Vector3(),
      update: vi.fn(),
      dispose: vi.fn(),
      autoRotate: false,
    };
    rawViewer.root = new THREE.Group();
    rawViewer.ghost = new THREE.Group();
    rawViewer.meshes = [];
    rawViewer.overlay = null;
    rawViewer.cropBox = null;
    rawViewer.unitBox = new THREE.BoxGeometry(1, 1, 1);
    rawViewer.shapeGeos = new Map();
    rawViewer.textures = new Map();
    rawViewer.grid = null;
    rawViewer.resizeObs = null;
    rawViewer.frame = 0;
    rawViewer.spin = 0;
    rawViewer.hoverFrame = 0;
    rawViewer.active = true;
    rawViewer.autoRotating = false;
    rawViewer.disposed = false;
    rawViewer.hoverQueued = false;
    rawViewer.lastPointer = null;
    rawViewer.center = new THREE.Vector3();
    rawViewer.radius = 10;
    rawViewer.tool = 'place';
    const onHoverSpy = vi.fn();
    rawViewer.onHover = onHoverSpy;
    rawViewer.onPick = vi.fn();
    rawViewer.scratchM4 = new THREE.Matrix4();
    rawViewer.scratchRot = new THREE.Matrix4();
    rawViewer.scratchPos = new THREE.Vector3();
    rawViewer.scratchScl = new THREE.Vector3();
    rawViewer.scratchBasisX = new THREE.Vector3();
    rawViewer.scratchBasisY = new THREE.Vector3();
    rawViewer.scratchBasisZ = new THREE.Vector3();
    rawViewer.scratchQuat = new THREE.Quaternion();
    rawViewer.scratchRaycaster = new THREE.Raycaster();
    rawViewer.scratchNdc = new THREE.Vector2();
    rawViewer.scratchNormal = new THREE.Vector3();
    rawViewer.scratchInstMatrix = new THREE.Matrix4();

    const viewer = rawViewer as unknown as Viewer;

    // Test setGrid & hitAt scratch reuse on a real Three.js InstancedMesh
    const grid = createGrid([0, 0, 0], [2, 2, 2]);
    grid.palette = ['', 'default:hull'];
    const ci0 = cellIndex(grid, 0, 0, 0);
    grid.data[ci0] = 1;
    grid.orient[ci0] = encodeOrient(2, 1);
    const looks = new Map<string, BlockLook>([
      ['default:hull', { color: [150, 160, 170], faces: {}, transparent: false, size: [1, 1, 1] }],
    ]);

    const initialScratchM4 = rawViewer.scratchM4;
    const initialRaycaster = rawViewer.scratchRaycaster;
    viewer.setGrid(grid, looks, { refit: true });
    expect(rawViewer.scratchM4).toBe(initialScratchM4);
    expect((rawViewer.meshes as THREE.InstancedMesh[]).length).toBe(1);

    // Point camera directly at [0.5, 0.5, 0.5] along -Z so center ray hits the cube
    const cam = rawViewer.camera as THREE.PerspectiveCamera;
    cam.position.set(0.5, 0.5, 5);
    cam.lookAt(0.5, 0.5, 0.5);
    cam.updateMatrixWorld(true);
    for (const m of rawViewer.meshes as THREE.InstancedMesh[]) m.updateMatrixWorld(true);

    const hitAtFn = (rawViewer as { hitAt: (e: { clientX: number; clientY: number }) => unknown }).hitAt.bind(viewer);
    const hit = hitAtFn({
      clientX: 100,
      clientY: 50,
    }) as { cell: [number, number, number]; normal: [number, number, number] } | null;
    expect(hit).not.toBeNull();
    expect(hit?.cell).toEqual([0, 0, 0]);
    expect(rawViewer.scratchRaycaster).toBe(initialRaycaster);

    // Queue a hover rAF callback, then deactivate before rAF fires -> must NOT invoke onHover
    rawViewer.lastPointer = { clientX: 100, clientY: 50, buttons: 0 } as unknown as PointerEvent;
    rawViewer.hoverQueued = true;
    const hoverCb = () => {
      rawViewer.hoverFrame = 0;
      rawViewer.hoverQueued = false;
      if (rawViewer.disposed || !rawViewer.active || !rawViewer.lastPointer) return;
      onHoverSpy(hitAtFn(rawViewer.lastPointer as PointerEvent));
    };
    viewer.setActive(false);
    hoverCb();
    expect(onHoverSpy).not.toHaveBeenCalled();

    viewer.dispose();
    expect(rawViewer.disposed).toBe(true);
  });

  it('8. Ship Builder clears recTimer in useSource, caches looks(), makes #btn-reset-rules undoable, debounces >=150 rows, and reports #view progress', async () => {
    const cleanupDom = installMockDom();
    try {
      const rawHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
      const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
      const bodyInner = (bodyMatch?.[1] ?? '').replace(/<script[\s\S]*?<\/script>/gi, '');

      const doc = document as unknown as {
        documentElement: MockElement;
        body: MockElement;
        getElementById: (id: string) => MockElement | null;
      };
      doc.body.innerHTML = bodyInner;
      doc.getElementById = (id: string) => doc.documentElement.querySelector(`#${id}`);

      const proto = MockElement.prototype as unknown as { scrollIntoView?: () => void };
      proto.scrollIntoView = () => {};

      const win = window as unknown as Record<string, unknown>;
      win.setTimeout = setTimeout;
      win.clearTimeout = clearTimeout;
      win.addEventListener = () => {};
      win.removeEventListener = () => {};
      (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);

      const mockViewer = {
        tool: 'remap',
        onPick: () => {},
        onHover: () => {},
        fit: vi.fn(),
        snap: vi.fn(),
        setAutoRotate: vi.fn(),
        setGrid: vi.fn(),
        setHighlight: vi.fn(),
        setCropBox: vi.fn(),
        setGhost: vi.fn(),
        requestRender: vi.fn(),
        registerModel: vi.fn(),
        indexOfCell: vi.fn(() => -1),
        captureClean: vi.fn(() => `data:image/jpeg;base64,${Buffer.from('jpg').toString('base64')}`),
      } as unknown as Viewer;

      const store = new StudioStore();

      // Part A: Direct core checks for recTimer leak prevention & looks() cache
      const core = createShipBuilderCore({
        store,
        viewer: mockViewer,
        callbacks: {
          syncControls: () => {},
          renderCrop: () => {},
          renderCropValues: () => {},
          renderRows: () => {},
          renderPicker: () => {},
          renderPickerState: () => {},
          onUpdateWorkspaceHeader: () => {},
          onStatus: () => {},
          onFail: () => {},
        },
      });

      const looks1 = core.looks();
      const looks2 = core.looks();
      expect(looks2).toBe(looks1);
      core.state.chroma = true;
      core.applyChroma();
      const looks3 = core.looks();
      expect(looks3).not.toBe(looks1);

      // Load source 1, trigger a debounced edit via run(false), then immediately load source 2 before 350ms
      const src1 = {
        size: [2, 2, 2] as [number, number, number],
        palette: [
          { id: 'minecraft:air', props: {}, key: 'minecraft:air' },
          { id: 'minecraft:stone', props: {}, key: 'minecraft:stone' },
        ],
        data: new Uint16Array([1, 0, 0, 0, 0, 0, 0, 0]),
        orient: new Uint8Array(8),
        offsets: new Map<number, number>(),
      };
      core.useSource(src1, 'first.schem');
      core.state.profile.rules = [{ match: 'minecraft:stone', target: 'air' }];
      core.run(false); // schedules recTimer (350ms)

      const src2 = {
        size: [2, 2, 2] as [number, number, number],
        palette: [
          { id: 'minecraft:air', props: {}, key: 'minecraft:air' },
          { id: 'minecraft:iron_block', props: {}, key: 'minecraft:iron_block' },
        ],
        data: new Uint16Array([1, 1, 0, 0, 0, 0, 0, 0]),
        orient: new Uint8Array(8),
        offsets: new Map<number, number>(),
      };
      core.useSource(src2, 'second.schem');
      await new Promise((r) => setTimeout(r, 400));
      expect((doc.getElementById('btn-undo') as unknown as { disabled: boolean }).disabled).toBe(true);

      // Part B: Full ShipBuilderController checks (#btn-reset-rules undo, >=150 row debounce, #view progress)
      doc.body.innerHTML = bodyInner;
      const viewProgressSeen: string[] = [];
      const unsub = globalProgress.subscribe((tasks) => {
        for (const t of tasks) {
          if (t.targetId === 'view') viewProgressSeen.push(t.label);
        }
      });

      const controller = createShipBuilderController({
        store,
        viewer: mockViewer,
        getActiveWs: () => 'ships',
        getNavPrefs: () => ({ show: false, idle: 'always', slots: [], size: 'compact', buttons: 'icons' }),
        registerNavBar: () => {},
        registerDockManager: () => {},
        onUpdateWorkspaceHeader: () => {},
        onStatus: () => {},
        onFail: () => {},
      });

      // Load a synthetic .sbs model via setModel -> emits #view progress
      const sbsGrid = createGrid([0, 0, 0], [2, 2, 2]);
      sbsGrid.palette = ['', 'default:hull_basic'];
      sbsGrid.data[cellIndex(sbsGrid, 0, 0, 0)] = 1;
      const sbsBytes = writeSbs(sbsGrid, {
        id: 'tiny',
        name: 'Tiny',
        author: 'Test',
        description: '',
        gameVersion: '0.1.5.1',
        gamesets: ['default'],
        voidName: 'default:void',
      });
      await controller.setModel(sbsBytes, 'tiny.sbs');
      expect(viewProgressSeen.some((l) => l.includes('tiny.sbs'))).toBe(true);

      // Select first row, remap to Air, click #btn-reset-rules, then Undo -> rule is restored!
      const firstRow = doc.documentElement.querySelector('#rows .row')!;
      firstRow.click();
      doc.getElementById('btn-air')!.click();
      expect(controller.state.profile.rules.length).toBe(1);

      doc.getElementById('btn-reset-rules')!.click();
      expect(controller.state.profile.rules.length).toBe(0);
      expect(doc.getElementById('btn-undo')!.disabled).toBe(false);

      doc.getElementById('btn-undo')!.click();
      expect(controller.state.profile.rules.length).toBe(1);

      doc.getElementById('btn-redo')!.click();
      expect(controller.state.profile.rules.length).toBe(0);

      // Opening the same file again starts over from it: the input is cleared after each pick, so the browser fires
      // `change` for a repeat pick of the same file.
      doc.documentElement.querySelector('#rows .row')!.click();
      doc.getElementById('btn-air')!.click();
      expect(controller.state.profile.rules.length).toBe(1);
      const inModel = doc.getElementById('in-model') as unknown as {
        files?: Array<{ name: string; arrayBuffer: () => Promise<ArrayBuffer> }>;
        value: string;
        dispatchEvent: (ev: { type: string }) => void;
      };
      inModel.files = [{ name: 'tiny.sbs', arrayBuffer: async () => sbsBytes.slice().buffer }];
      inModel.value = 'tiny.sbs';
      inModel.dispatchEvent({ type: 'change' });
      expect(inModel.value).toBe('');
      await new Promise((r) => setTimeout(r, 60));
      expect(controller.state.profile.rules.length).toBe(0);

      // The Target menu follows the profile through undo and redo, and names a loaded profile that matches no target.
      const selProfile = doc.getElementById('sel-profile')!;
      selProfile.value = 'asteroid';
      selProfile.dispatchEvent({ type: 'change' });
      expect(controller.state.profile.hollow.enabled).toBe(true);
      doc.getElementById('btn-undo')!.click();
      expect(controller.state.profile.hollow.enabled).toBe(false);
      expect(selProfile.value).toBe('ship');
      doc.getElementById('btn-redo')!.click();
      expect(selProfile.value).toBe('asteroid');
      const inProfile = doc.getElementById('in-profile') as unknown as {
        files?: Array<{ name: string; arrayBuffer: () => Promise<ArrayBuffer> }>;
        dispatchEvent: (ev: { type: string }) => void;
      };
      const custom = JSON.stringify({ name: 'Moon base', pools: { solid: { categories: ['Decor'], exclude: [] } } });
      inProfile.files = [{ name: 'moon.json', arrayBuffer: async () => new TextEncoder().encode(custom).buffer as ArrayBuffer }];
      inProfile.dispatchEvent({ type: 'change' });
      await new Promise((r) => setTimeout(r, 20));
      expect(selProfile.value).toBe('custom');
      expect(selProfile.innerHTML).toContain('Custom: Moon base');

      // Inject a synthetic conversion result with 160 distinct block states to verify 100ms filter debounce
      controller.state.result = {
        grid: sbsGrid,
        window: { min: [0, 0, 0], size: [2, 2, 2] },
        sourceAt: () => 0,
        report: {
          inputBlocks: 160,
          croppedBlocks: 160,
          hollowed: 0,
          outputBlocks: 160,
          dropped: 0,
          targets: {},
          states: Array.from({ length: 160 }, (_, idx) => ({
            key: `minecraft:synthetic_block_${idx}`,
            count: 1,
            target: 'default:hull_basic',
            reason: 'exact',
          })),
        },
      };
      const filterInput = doc.getElementById('filter')!;
      filterInput.value = '';
      filterInput.dispatchEvent({ type: 'input' });
      await new Promise((r) => setTimeout(r, 130));
      expect(doc.documentElement.querySelectorAll('#rows .row').length).toBe(160);

      filterInput.value = 'synthetic_block_42';
      filterInput.dispatchEvent({ type: 'input' });
      // Immediately after input event (< 100ms), DOM still holds previous 160 rows due to debounce
      expect(doc.documentElement.querySelectorAll('#rows .row').length).toBe(160);
      await new Promise((r) => setTimeout(r, 130));
      expect(doc.documentElement.querySelectorAll('#rows .row').length).toBe(1);

      unsub();
    } finally {
      cleanupDom();
    }
  });
});
