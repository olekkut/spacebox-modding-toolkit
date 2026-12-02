import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { zipSync } from 'fflate';
import { parseFieldHelpFile } from '../src/core/field-schema';
import { computeFullWorkspaceCounts, computeWorkspaceCounts } from '../src/core/gameset-counts';
import { createFieldSchemaRegistry } from '../src/core/spacebox-help';
import { buildWorkspaceFiles, importWorkspaceFromFiles } from '../src/core/studio-workspace';
import { dirSource } from '../src/node/fs-source';
import { applyMigration } from '../src/schema/migrator';
import { validateWorkspaceForVersion } from '../src/schema/validator';
import { getVersionProfile } from '../src/schema/versions';
import { recentEntryPath } from '../src/ui/components/backstage';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { fetchRemoteDefaultGameSet } from '../src/ui/remote-gameset-loader';
import { StudioStore, setAutosaveEnabled } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { local } from './local-paths';

const enc = new TextEncoder();
const dec = new TextDecoder();
const png1x1 = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

const noopCallbacks: ModHubCallbacks = {
  onStatus: () => {},
  onError: () => {},
  onOpenInStudio: () => {},
  onOpenInShips: () => {},
};

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

async function readDirectoryBytes(rootDir: string): Promise<Record<string, Uint8Array>> {
  const src = dirSource(rootDir);
  const paths = await src.list();
  const out: Record<string, Uint8Array> = {};
  for (const rel of paths) {
    const norm = rel.replace(/\\/g, '/');
    const raw = await src.read(rel);
    out[norm] = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  }
  return out;
}

describe('Spacebox Dual-Version (0.1.5.1 + 0.1.6) Core, UI Counts & Migration Suite', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    cleanupDom = installMockDom();
    setAutosaveEnabled(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanupDom();
  });

  it('auto-switches targetVersion (0.1.5.1 <-> 0.1.6) on open and keeps Overview, sidebar badges, and header counts 100% identical', () => {
    const files016: Record<string, Uint8Array> = {
      'config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.6', Extends: 'empty' })),
      'Blocks/order.json': enc.encode(JSON.stringify(['gyroscope', 'airlock'])),
      'Blocks/Ship/gyroscope/gyroscope.json': enc.encode(
        JSON.stringify({ ID: 'gyroscope', Name: 'Gyroscope', Type: 'gyroscope', Gyroscope: { Torque: 120, Power: 10 }, Textures: { Active: { All: 'gyro' } } }),
      ),
      'Blocks/Ship/gyroscope/blueprint.json': enc.encode(
        JSON.stringify({ Product: { Item: 'gyroscope', Quantity: 1 }, Ingredients: [{ Item: 'titanium_bar', Quantity: 4 }] }),
      ),
      'Blocks/Ship/gyroscope/gyro.png': png1x1,
      'Blocks/LifeSupport/airlock/airlock.json': enc.encode(
        JSON.stringify({ ID: 'airlock', Name: 'Airlock', Type: 'airlock', Airlock: { Range: 4, PullSeconds: 1.5 }, Textures: { Active: { All: 'gyro' } } }),
      ),
      'Blocks/LifeSupport/airlock/blueprint.json': enc.encode(
        JSON.stringify({ Product: { Item: 'airlock', Quantity: 1 }, Ingredients: [{ Item: 'titanium_bar', Quantity: 2 }] }),
      ),
      'Items/order.json': enc.encode(JSON.stringify(['station_locator'])),
      'Items/Tools/station_locator/station_locator.json': enc.encode(
        JSON.stringify({ ID: 'station_locator', Name: 'Station Locator', Type: 'locator', Durability: 80, Sprite: 'locator_icon' }),
      ),
      'Items/Tools/station_locator/blueprint.json': enc.encode(
        JSON.stringify({ Product: { Item: 'station_locator', Quantity: 1 }, Ingredients: [{ Item: 'titanium_bar', Quantity: 2 }] }),
      ),
      'Items/Tools/station_locator/locator_icon.png': png1x1,
      'Mobs/security_guard.json': enc.encode(
        JSON.stringify({ ID: 'security_guard', Name: 'Security Guard', Behaviour: 'guard', Health: 120, Model: 'guard', Texture: 'guard' }),
      ),
      'Projectiles/emp_bolt.json': enc.encode(
        JSON.stringify({ ID: 'emp_bolt', Speed: 40, Damage: 8, Emp: { StunSeconds: 5 } }),
      ),
      'Structures/abandoned_outpost/abandoned_outpost.json': enc.encode(
        JSON.stringify({ Pools: { core: [{ Piece: 'outpost_cap', Weight: 1 }] } }),
      ),
      'Structures/abandoned_outpost/outpost_cap.json': enc.encode(
        JSON.stringify({ Size: { x: 4, y: 4, z: 4 }, Anchor: { x: 2, y: 0, z: 2 }, Palette: ['air', 'gyroscope'], Blocks: '0x3f 1' }),
      ),
      'Presets/classic/classic.json': enc.encode(
        JSON.stringify({ Id: 'classic', Name: 'Classic', Icon: 'classic.png', GameMode: 'survival' }),
      ),
      'Presets/classic/classic.png': png1x1,
      'Languages/ru/blocks.json': enc.encode(JSON.stringify({ 'gyroscope.name': 'Гироскоп' })),
      'ships.json': enc.encode(JSON.stringify({ MaxSpeed: 40, AngularDrag: 0.3, FuelPerThrust: 0.0058, FuelPerTorque: 0.0003 })),
    };

    const files0151: Record<string, Uint8Array> = {
      'config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.5.1', Extends: 'empty' })),
      'Blocks/Machines/furnace/furnace.json': enc.encode(
        JSON.stringify({ ID: 'furnace', Name: 'Furnace', Type: 'furnace', Textures: { Active: { All: 'furnace_tex' } } }),
      ),
      'Blocks/Machines/furnace/blueprint.json': enc.encode(
        JSON.stringify({ Product: { Item: 'furnace', Quantity: 1 }, Ingredients: [{ Item: 'iron_bar', Quantity: 4 }] }),
      ),
      'Blocks/Machines/furnace/furnace_tex.png': png1x1,
      'Items/Materials/iron_bar/iron_bar.json': enc.encode(
        JSON.stringify({ ID: 'iron_bar', Name: 'Iron Bar', Type: 'item', Sprite: 'iron_bar' }),
      ),
      'Items/Materials/iron_bar/iron_bar.png': png1x1,
    };

    const store = new StudioStore();
    const hubHost = new MockElement('div');
    const hub = new ModPackHubPanel(asHtml(hubHost), store, noopCallbacks);
    hub.setActive(true, 'overview');
    const ovHost = new MockElement('div');
    const overview = new OverviewPanel(asHtml(ovHost), store, noopCallbacks);
    overview.mount();

    const statusTargetEl = new MockElement('span');
    store.subscribe((kind) => {
      if (kind === 'workspace' || kind === 'meta') {
        statusTargetEl.textContent = `Target: ${getVersionProfile(store.targetVersion).label}`;
      }
    });

    // 1. Open 0.1.6 GameSet -> auto-switches to 0.1.6 and matches exact counts everywhere
    store.replaceWorkspace(importWorkspaceFromFiles(files016));
    expect(store.targetVersion).toBe('0.1.6');
    expect(statusTargetEl.textContent).toBe('Target: Spacebox 0.1.6');
    expect(store.validateActiveWorkspace().counts.error).toBe(0);

    expect(ovHost.querySelector('#ov-metric-blocks')?.textContent?.trim()).toBe('2');
    expect(ovHost.querySelector('#ov-metric-items')?.textContent?.trim()).toBe('1');
    expect(ovHost.querySelector('#ov-metric-blueprints')?.textContent?.trim()).toBe('3');
    expect(ovHost.querySelector('#ov-metric-mobs')?.textContent?.trim()).toBe('1');
    expect(ovHost.querySelector('#ov-metric-projectiles')?.textContent?.trim()).toBe('1');
    expect(ovHost.querySelector('#ov-metric-structures')?.textContent?.trim()).toBe('2');
    expect(ovHost.querySelector('#ov-metric-presets')?.textContent?.trim()).toBe('1');
    expect(ovHost.querySelector('#ov-metric-languages')?.textContent?.trim()).toBe('1');

    expect(hubHost.querySelector('#mh-nav-blocks')?.textContent?.trim()).toBe('2');
    expect(hubHost.querySelector('#mh-nav-items')?.textContent?.trim()).toBe('1');
    expect(hubHost.querySelector('#mh-nav-mobs')?.textContent?.trim()).toBe('1');
    expect(hubHost.querySelector('#mh-nav-projectiles')?.textContent?.trim()).toBe('1');
    expect(hubHost.querySelector('#mh-head-sub')?.textContent).toContain('2 blocks');

    // 2. Open 0.1.5.1 GameSet after 0.1.6 -> auto-switches back to 0.1.5.1 cleanly!
    store.replaceWorkspace(importWorkspaceFromFiles(files0151));
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(statusTargetEl.textContent).toBe('Target: Spacebox 0.1.5.1');
    expect(store.validateActiveWorkspace().counts.error).toBe(0);
    expect(ovHost.querySelector('#ov-metric-blocks')?.textContent?.trim()).toBe('1');
    expect(hubHost.querySelector('#mh-nav-blocks')?.textContent?.trim()).toBe('1');
    expect(ovHost.querySelector('#ov-metric-structures')?.textContent?.trim()).toBe('0');

    overview.destroy();
    hub.destroy();
    store.cancelBackground();
  });

  it('fetches version-matched Spacebox Default GameSet packs via mocked manifest.json and records Mods/GameSets/Default in Recent', async () => {
    const zip0151 = zipSync({
      'Mods/GameSets/Default/config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.5.1', Extends: 'empty' })),
      'Resources/Editor/field-help.json': enc.encode(JSON.stringify({ BlockJSON: { fields: { Mass: { description: 'Block mass 0.1.5.1' } } } })),
    });
    const zip016 = zipSync({
      'Mods/GameSets/Default/config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Version: '0.1.6', Extends: 'empty' })),
      'Resources/Editor/field-help.json': enc.encode(
        JSON.stringify({
          BlockJSON: { fields: { Mass: { description: 'Block mass 0.1.6' } } },
          GyroscopeJSON: { fields: { Torque: { description: 'Gyro torque' } } },
        }),
      ),
    });

    const manifest = {
      schemaVersion: 1,
      latest: '0.1.6',
      versions: [
        {
          version: '0.1.6',
          defaultPack: { path: 'packs/default-0.1.6.zip', sha256: '0'.repeat(64), bytes: zip016.byteLength, files: 2 },
        },
        {
          version: '0.1.5.1',
          defaultPack: { path: 'packs/default-0.1.5.1.zip', sha256: '1'.repeat(64), bytes: zip0151.byteLength, files: 2 },
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('manifest.json')) {
        return new Response(JSON.stringify(manifest), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.endsWith('packs/default-0.1.5.1.zip')) {
        return new Response(zip0151.slice().buffer, { status: 200 });
      }
      if (url.endsWith('packs/default-0.1.6.zip')) {
        return new Response(zip016.slice().buffer, { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const loaded0151 = await fetchRemoteDefaultGameSet({ version: '0.1.5.1', pack: 'default', baseUrl: 'https://mock.invalid/gamesets/' });
    expect(loaded0151.version).toBe('0.1.5.1');
    expect(Object.keys(parseFieldHelpFile(dec.decode(await loaded0151.src.read('Resources/Editor/field-help.json'))))).toEqual(['BlockJSON']);

    const loaded016 = await fetchRemoteDefaultGameSet({ version: '0.1.6', pack: 'default', baseUrl: 'https://mock.invalid/gamesets/' });
    expect(loaded016.version).toBe('0.1.6');
    expect(Object.keys(parseFieldHelpFile(dec.decode(await loaded016.src.read('Resources/Editor/field-help.json'))))).toContain('GyroscopeJSON');

    // Online Default GameSet Recent path uses Mods/GameSets/Default (never Mods/Extensions/...)
    expect(
      recentEntryPath({
        action: 'open-gameset',
        label: 'Spacebox Default (0.1.6)',
      }),
    ).toBe('Mods/GameSets/Default');
  });

  it('migrates 0.1.5.1 mods to 0.1.6 idempotently with custom field preservation and single-step StudioStore Undo/Redo', () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.5.1');
    store.workspace.config = {
      ModId: 'legacy_pack',
      ModName: 'Legacy Pack',
      Extends: 'default',
      MinBaseVersion: '0.1.5',
      ItemsOnStart: ['cobalt_flashlight'],
      UserMeta: { keep: true },
    };
    const p = store.project;
    store.renameProjectBlockId(p, 'safe');
    p.meta.type = 'door';
    p.meta.rawType = 'door';
    p.meta.door = { AutoClose: false };
    p.meta.rawBlockJson = { ID: 'safe', Name: 'Vault', Type: 'door', Door: { AutoClose: false }, CustomKey: 'v1' };
    store.captureEntityBaselines();
    store.dirty = false;

    const pure1 = applyMigration(
      {
        targetVersion: '0.1.5.1',
        config: store.workspace.config,
        blocks: [{ id: 'safe', raw: p.meta.rawBlockJson }],
      },
      '0.1.5.1',
      '0.1.6',
    );
    expect(pure1.applied).toBe(true);
    expect(validateWorkspaceForVersion(pure1.workspace, '0.1.6').counts.error).toBe(0);
    const pure2 = applyMigration(pure1.workspace, '0.1.5.1', '0.1.6');
    expect(pure2.applied).toBe(false);
    expect(pure2.changes).toEqual([]);

    const res = store.applyActiveMigration('0.1.6');
    expect(res.applied).toBe(true);
    expect(store.targetVersion).toBe('0.1.6');
    expect(store.project.meta.blockId).toBe('armored_titanium_crate');
    expect(store.project.meta.door).toEqual({ AutoCloseMode: 'never' });
    expect(store.workspace.config?.UserMeta).toEqual({ keep: true });
    expect(store.validateActiveWorkspace().counts.error).toBe(0);

    expect(store.undo()).toBe(true);
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(store.project.meta.blockId).toBe('safe');
    expect(store.project.meta.door).toEqual({ AutoClose: false });
    expect(store.dirty).toBe(false);

    expect(store.redo()).toBe(true);
    expect(store.targetVersion).toBe('0.1.6');
    expect(store.project.meta.blockId).toBe('armored_titanium_crate');
    store.cancelBackground();
  });
});

describe.runIf(Boolean(local.gameSet016))('Official Spacebox 0.1.6 Default GameSet Full Fixture Suite', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    cleanupDom = installMockDom();
    setAutosaveEnabled(false);
  });

  afterEach(() => {
    cleanupDom();
  });

  it('loads the entire 0.1.6 Default GameSet (377 block JSONs, 268 item JSONs, 178 structures, 40 generation, 24 languages, 3 presets, 127-type field-help), validates with 0 errors, and round-trips losslessly', async () => {
    const files = await readDirectoryBytes(local.gameSet016!);
    const allPaths = Object.keys(files);

    // Raw archive inventory checks
    expect(allPaths.filter((p) => p.startsWith('Blocks/') && p.endsWith('.json')).length).toBe(377);
    expect(allPaths.filter((p) => p.startsWith('Items/') && p.endsWith('.json')).length).toBe(268);
    expect(allPaths.filter((p) => p.startsWith('Structures/') && p.endsWith('.json')).length).toBe(178);
    expect(allPaths.filter((p) => p.startsWith('Generation/')).length).toBe(40);
    expect(allPaths.filter((p) => p.startsWith('Languages/') && p.endsWith('.json')).length).toBe(24);
    expect(allPaths.filter((p) => p.startsWith('Presets/') && p.endsWith('.json')).length).toBe(3);
    expect(files['ships.json']).toBeDefined();

    // Sibling 0.1.6 Resources/Editor/field-help.json (127 schema types)
    const fieldHelpPath = join(local.gameSet016!, '..', '..', '..', 'Resources', 'Editor', 'field-help.json');
    if (existsSync(fieldHelpPath)) {
      const fhDefs = parseFieldHelpFile(readFileSync(fieldHelpPath, 'utf8'));
      expect(Object.keys(fhDefs).length).toBe(127);
      const reg = createFieldSchemaRegistry(fhDefs);
      expect(reg.get('GyroscopeJSON', 'Torque')).toBeDefined();
      expect(reg.get('GravityBlackHoleJSON', 'Power')).toBeDefined();
    }

    const ws = importWorkspaceFromFiles(files);
    const fullCounts = computeFullWorkspaceCounts(ws);
    expect(fullCounts).toEqual({
      blocks: 207,
      items: 173,
      projectiles: 15,
      blueprints: 263,
      recipeTypes: 2,
      mobs: 4,
      sounds: 85,
      blockTextures: 443,
      itemSprites: 205,
      structures: 178,
      presets: 3,
      languages: 24,
      hasShipPhysics: true,
    });

    const store = new StudioStore();
    const hubHost = new MockElement('div');
    const hub = new ModPackHubPanel(asHtml(hubHost), store, noopCallbacks);
    hub.setActive(true, 'overview');
    const ovHost = new MockElement('div');
    const overview = new OverviewPanel(asHtml(ovHost), store, noopCallbacks);
    overview.mount();

    store.replaceWorkspace(ws);
    expect(store.targetVersion).toBe('0.1.6');

    // Hard Acceptance Gate: 0 schema errors and 0 noisy Door.AutoClose warnings
    const validation = store.validateActiveWorkspace();
    expect(validation.counts.error).toBe(0);
    expect(validation.diagnostics.filter((d) => d.field === 'Door.AutoClose')).toEqual([]);

    // Exact count consistency across Overview, sidebar badges, and header
    expect(ovHost.querySelector('#ov-metric-blocks')?.textContent?.trim()).toBe('207');
    expect(ovHost.querySelector('#ov-metric-items')?.textContent?.trim()).toBe('173');
    expect(ovHost.querySelector('#ov-metric-structures')?.textContent?.trim()).toBe('178');
    expect(ovHost.querySelector('#ov-metric-presets')?.textContent?.trim()).toBe('3');
    expect(ovHost.querySelector('#ov-metric-languages')?.textContent?.trim()).toBe('24');
    expect(hubHost.querySelector('#mh-nav-blocks')?.textContent?.trim()).toBe('207');
    expect(hubHost.querySelector('#mh-nav-items')?.textContent?.trim()).toBe('173');
    expect(hubHost.querySelector('#mh-nav-mobs')?.textContent?.trim()).toBe('4');
    expect(hubHost.querySelector('#mh-nav-projectiles')?.textContent?.trim()).toBe('15');
    expect(hubHost.querySelector('#mh-nav-sounds')?.textContent?.trim()).toBe('85');
    expect(hubHost.querySelector('#mh-head-sub')?.textContent).toContain('207 blocks');

    // Lossless export -> re-import round-trip
    const exported = buildWorkspaceFiles(ws);
    const reimported = importWorkspaceFromFiles(exported);
    expect(computeFullWorkspaceCounts(reimported)).toEqual(fullCounts);
    expect(reimported.structures).toEqual(ws.structures);
    expect(reimported.shipPhysics).toEqual(ws.shipPhysics);
    expect(reimported.presets).toEqual(ws.presets);
    expect(reimported.languages).toEqual(ws.languages);

    overview.destroy();
    hub.destroy();
    store.cancelBackground();
  }, 45_000);
});

describe.runIf(Boolean(local.gameSet && local.gameSet016))('Official Dual-Version Fixture Switching (0.1.5.1 <-> 0.1.6)', () => {
  it('switches cleanly between official 0.1.5.1 and 0.1.6 Default GameSets with 0 schema errors on both', async () => {
    setAutosaveEnabled(false);
    const [files0151, files016] = await Promise.all([
      readDirectoryBytes(local.gameSet!),
      readDirectoryBytes(local.gameSet016!),
    ]);

    const store = new StudioStore();

    // Load 0.1.6 -> 207 blocks, 173 items, 0 errors
    const ws016 = importWorkspaceFromFiles(files016);
    store.replaceWorkspace(ws016);
    expect(store.targetVersion).toBe('0.1.6');
    expect(computeWorkspaceCounts(store.workspace).blocks).toBe(207);
    expect(computeWorkspaceCounts(store.workspace).items).toBe(173);
    expect(store.validateActiveWorkspace().counts.error).toBe(0);

    // Load 0.1.5.1 -> auto-switches back to 0.1.5.1, 85 blocks, 113 items, 0 errors
    const ws0151 = importWorkspaceFromFiles(files0151);
    store.replaceWorkspace(ws0151);
    expect(store.targetVersion).toBe('0.1.5.1');
    expect(computeWorkspaceCounts(store.workspace).blocks).toBe(85);
    expect(computeWorkspaceCounts(store.workspace).items).toBe(113);
    expect(store.validateActiveWorkspace().counts.error).toBe(0);

    // Switch back to 0.1.6 -> 207 blocks, 173 items, 0 errors
    store.replaceWorkspace(ws016);
    expect(store.targetVersion).toBe('0.1.6');
    expect(computeWorkspaceCounts(store.workspace).blocks).toBe(207);
    expect(store.validateActiveWorkspace().counts.error).toBe(0);

    store.cancelBackground();
  }, 45_000);
});
