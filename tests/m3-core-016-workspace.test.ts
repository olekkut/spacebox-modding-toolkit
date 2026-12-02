import { describe, expect, it, vi } from 'vitest';
import {
  computeFullWorkspaceCounts,
  computeWorkspace016Counts,
  computeWorkspaceCounts,
} from '../src/core/gameset-counts';
import {
  STUDIO_BLOCK_TYPES,
  createBoxElement,
  createPresetProject,
  createStudioTexture,
  typeSectionFor,
} from '../src/core/model-studio';
import {
  buildWorkspaceFiles,
  createBlankWorkspace,
  importWorkspaceFromFiles,
} from '../src/core/studio-workspace';
import { dirSource } from '../src/node/fs-source';
import { validateBlockForVersion } from '../src/schema/validator';
import { getVersionProfile } from '../src/schema/versions';
import { StudioStore, setAutosaveEnabled } from '../src/ui/studio-store';
import { local } from './local-paths';

const enc = new TextEncoder();
const dec = new TextDecoder();
const png1x1 = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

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

describe('Milestone 3 — 3D Studio 0.1.6 Block Preservation & Workspace/Store Entities', () => {
  it('registers all Spacebox 0.1.6 block types in STUDIO_BLOCK_TYPES with schema-valid typeSectionFor defaults', () => {
    const profile016Types = getVersionProfile('0.1.6').blockTypes;
    for (const bt of profile016Types) {
      expect(STUDIO_BLOCK_TYPES).toContain(bt);
    }

    for (const bt of STUDIO_BLOCK_TYPES) {
      const sec = typeSectionFor(bt);
      const blk: Record<string, unknown> = {
        ID: `studio_${bt}`,
        Name: `Studio ${bt}`.slice(0, 20),
        Type: bt === 'cube' ? 'block' : bt,
        ...sec,
      };
      const errs = validateBlockForVersion(blk, '0.1.6', blk.ID as string).filter((d) => d.severity === 'error');
      expect(errs, `Unexpected 0.1.6 schema error on StudioBlockType "${bt}"`).toEqual([]);
    }
  });

  it('never strips any of the 22 Spacebox 0.1.6 BlockJSON sections/fields or custom keys across Studio import/edit/export', () => {
    const ws = createBlankWorkspace('M3 Block Fidelity', '0.1.6');
    ws.modId = 'm3_fidelity';

    const proj = createPresetProject('furnace_core');
    proj.elements = [createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    proj.texture = createStudioTexture(32);
    proj.meta.cubeMapping = 'single';
    proj.meta.modId = ws.modId;
    proj.meta.modName = ws.modName;
    proj.meta.blockId = 'omni_016_hub';
    proj.meta.name = 'Omni Hub';
    proj.meta.description = 'Integrated station module';
    proj.meta.type = 'assembler';
    proj.meta.rawType = 'assembler';
    proj.meta.textures = {
      Active: { All: 'omni_016_hubTex' },
      Empty: { All: 'omni_016_hub_empty' },
    };
    proj.meta.airlock = { Range: 4, PullSeconds: 1.5, PowerShare: 0.5 };
    proj.meta.assembler = { CraftTime: 3, Power: 30, InputSlots: 6, OutputSlots: 2 };
    proj.meta.charger = { Resource: 'power', Capacity: 250, Rate: 25 };
    proj.meta.consumer = { Fluid: 'hydrogen', Rate: 0.2 };
    proj.meta.dispenser = { Cooldown: 0.5, DropSpeed: 8 };
    proj.meta.fuelPort = { FuelItem: 'fuel_canister', UnitsPerItem: 50 };
    proj.meta.gravity = {
      Radius: 16,
      FallDamage: { MinSpeed: 12, MaxSpeed: 30, MaxDamage: 100 },
      Presets: [-1, 0, 1],
      PlayerGravityScale: 1,
      InsideOnly: true,
      BlackHole: { Power: 9999, Delay: 6, Explosion: { Radius: 10, Damage: 400 } },
    };
    proj.meta.gyroscope = { Torque: 160, Power: 12 };
    proj.meta.neon = { DefaultColor: 'magenta' };
    proj.meta.repairBench = { Power: 18 };
    proj.meta.repellent = { Radius: 32, Mobs: ['mineral_parasite'] };
    proj.meta.seat = { Offset: { x: 0, y: 0.25, z: 0 }, ThirdPersonDistance: 6 };
    proj.meta.sorter = { TransferInterval: 0.2, Power: 3, FilterSlots: 5 };
    proj.meta.spotlight = { Power: 6, Range: 52, BeamLength: 36, Angle: 30, Intensity: 2.2 };
    proj.meta.tank = { Capacity: 800, FuelItem: 'fuel_canister', UnitsPerItem: 50 };
    proj.meta.door = { MoveDirection: 'Up', Speed: 3, AutoCloseMode: 'powered', PowerUsage: 2, Split: true };
    proj.meta.components = ['storage', 'dispenser'];
    proj.meta.climbable = true;
    proj.meta.facesPlayer = true;
    proj.meta.glowsWhenDropped = true;
    proj.meta.rotatable = true;
    proj.meta.senseColor = { r: 80, g: 200, b: 255 };
    proj.meta.steps = true;
    proj.meta.upright = true;
    proj.meta.customParams = { CustomAuthorExtensionKey: { tier: 'mk2', tags: ['station', 'core'] } };

    ws.projects = [proj];

    const exported = buildWorkspaceFiles(ws);
    const rawJsonText = dec.decode(exported['Blocks/Custom/omni_016_hub/omni_016_hub.json']!);
    const exportedJson = JSON.parse(rawJsonText) as Record<string, unknown>;

    expect(exportedJson.Type).toBe('assembler');
    expect((exportedJson.Textures as Record<string, unknown>).Empty).toEqual({ All: 'omni_016_hub_empty' });
    expect(exportedJson.Airlock).toEqual(proj.meta.airlock);
    expect(exportedJson.Assembler).toEqual(proj.meta.assembler);
    expect(exportedJson.Charger).toEqual(proj.meta.charger);
    expect(exportedJson.Consumer).toEqual(proj.meta.consumer);
    expect(exportedJson.Dispenser).toEqual(proj.meta.dispenser);
    expect(exportedJson.FuelPort).toEqual(proj.meta.fuelPort);
    expect(exportedJson.Gravity).toEqual(proj.meta.gravity);
    expect(exportedJson.Gyroscope).toEqual(proj.meta.gyroscope);
    expect(exportedJson.Neon).toEqual(proj.meta.neon);
    expect(exportedJson.RepairBench).toEqual(proj.meta.repairBench);
    expect(exportedJson.Repellent).toEqual(proj.meta.repellent);
    expect(exportedJson.Seat).toEqual(proj.meta.seat);
    expect(exportedJson.Sorter).toEqual(proj.meta.sorter);
    expect(exportedJson.Spotlight).toEqual(proj.meta.spotlight);
    expect(exportedJson.Tank).toEqual(proj.meta.tank);
    expect(exportedJson.Door).toEqual(proj.meta.door);
    expect(exportedJson.Components).toEqual(['storage', 'dispenser']);
    expect(exportedJson.Climbable).toBe(true);
    expect(exportedJson.FacesPlayer).toBe(true);
    expect(exportedJson.GlowsWhenDropped).toBe(true);
    expect(exportedJson.Rotatable).toBe(true);
    expect(exportedJson.SenseColor).toEqual({ r: 80, g: 200, b: 255 });
    expect(exportedJson.Steps).toBe(true);
    expect(exportedJson.Upright).toBe(true);
    expect(exportedJson.CustomAuthorExtensionKey).toEqual({ tier: 'mk2', tags: ['station', 'core'] });
    expect(validateBlockForVersion(exportedJson, '0.1.6', 'omni_016_hub').filter((d) => d.severity === 'error')).toEqual([]);

    // Re-import and re-export: 100% preserved
    const reimported = importWorkspaceFromFiles(exported);
    const reProj = reimported.projects[0]!;
    expect(reProj.meta.type).toBe('assembler');
    expect(reProj.meta.airlock).toEqual(proj.meta.airlock);
    expect(reProj.meta.assembler).toEqual(proj.meta.assembler);
    expect(reProj.meta.gravity).toEqual(proj.meta.gravity);
    expect(reProj.meta.gyroscope).toEqual(proj.meta.gyroscope);
    expect(reProj.meta.neon).toEqual(proj.meta.neon);
    expect(reProj.meta.tank).toEqual(proj.meta.tank);
    expect(reProj.meta.components).toEqual(['storage', 'dispenser']);
    expect(reProj.meta.rotatable).toBe(true);
    expect(reProj.meta.rawBlockJson?.CustomAuthorExtensionKey).toEqual({ tier: 'mk2', tags: ['station', 'core'] });

    const reExported = buildWorkspaceFiles(reimported);
    const reExportedJson = JSON.parse(dec.decode(reExported['Blocks/Custom/omni_016_hub/omni_016_hub.json']!)) as Record<string, unknown>;
    expect(reExportedJson).toEqual(exportedJson);
  });

  it('loads, edits, undoes/redoes, and exports Structures, ships.json, Presets, and Languages cleanly in StudioStore', () => {
    setAutosaveEnabled(false);
    const rawFiles: Record<string, Uint8Array> = {
      'config.json': enc.encode(JSON.stringify({ ModId: 'sector_mod', ModName: 'Sector Mod', Extends: 'default', MinBaseVersion: '0.1.6' })),
      'ships.json': enc.encode(JSON.stringify({ MaxSpeed: 40, AngularDrag: 0.3, FuelPerThrust: 0.0058, FuelPerTorque: 0.0003 })),
      'Structures/abandoned_outpost/abandoned_outpost.json': enc.encode(
        JSON.stringify({ Pools: { core: [{ Piece: 'outpost_cap', Weight: 1 }] } }),
      ),
      'Structures/abandoned_outpost/outpost_cap.json': enc.encode(
        JSON.stringify({ Size: { x: 4, y: 4, z: 4 }, Anchor: { x: 2, y: 0, z: 2 }, Palette: ['air', 'iron_block_light'], Blocks: '0x3f 1' }),
      ),
      'Presets/classic/classic.json': enc.encode(
        JSON.stringify({ Id: 'classic', Name: 'Classic', Icon: 'classic.png', GameMode: 'survival', Start: 'asteroid' }),
      ),
      'Presets/classic/classic.png': png1x1,
      'Languages/ru/blocks.json': enc.encode(JSON.stringify({ 'gyroscope.name': 'Гироскоп' })),
      'Languages/de/mod.json': enc.encode(JSON.stringify({ 'mod.name': 'Standard' })),
    };

    const ws = importWorkspaceFromFiles(rawFiles);
    expect(computeWorkspace016Counts(ws)).toEqual({
      structures: 2,
      presets: 1,
      languages: 2,
      hasShipPhysics: true,
    });

    const store = new StudioStore();
    store.replaceWorkspace(ws);
    expect(store.targetVersion).toBe('0.1.6');
    expect(store.entities.structures.size).toBe(2);
    expect(store.entities.shipPhysics?.MaxSpeed).toBe(40);
    expect(store.entities.presets.get('classic')?.Name).toBe('Classic');
    expect(store.entities.languages.get('ru/blocks.json')).toEqual({ 'gyroscope.name': 'Гироскоп' });

    // O(1) getFileBytes lookup without triggering full buildWorkspaceFiles PNG-encode sweep
    const genSpy = vi.spyOn(store, 'getGeneratedFiles');
    expect(JSON.parse(dec.decode(store.getFileBytes('ships.json')!))).toMatchObject({ MaxSpeed: 40, AngularDrag: 0.3 });
    expect(JSON.parse(dec.decode(store.getFileBytes('Structures/abandoned_outpost/outpost_cap.json')!))).toMatchObject({
      Blocks: '0x3f 1',
    });
    expect(JSON.parse(dec.decode(store.getFileBytes('Presets/classic/classic.json')!))).toMatchObject({ Id: 'classic' });
    expect(store.getFileBytes('Presets/classic/classic.png')).toEqual(png1x1);
    expect(JSON.parse(dec.decode(store.getFileBytes('Languages/ru/blocks.json')!))).toEqual({ 'gyroscope.name': 'Гироскоп' });
    expect(genSpy).toHaveBeenCalledTimes(0);
    genSpy.mockRestore();

    // 1. setStructure + deleteStructure with Undo/Redo (notifies 'generation')
    const events: string[] = [];
    const unsub = store.subscribe((kind) => events.push(kind));

    store.setStructure('abandoned_outpost/outpost_cap.json', {
      Size: { x: 6, y: 4, z: 6 },
      Anchor: { x: 3, y: 0, z: 3 },
      Palette: ['air', 'titanium_block_heavy'],
      Blocks: '0x8f 1',
    });
    expect(events).toContain('generation');
    expect(store.entities.structures.get('abandoned_outpost/outpost_cap.json')?.Palette).toEqual([
      'air',
      'titanium_block_heavy',
    ]);
    expect(store.undo()).toBe(true);
    expect(store.entities.structures.get('abandoned_outpost/outpost_cap.json')?.Palette).toEqual([
      'air',
      'iron_block_light',
    ]);
    expect(store.redo()).toBe(true);
    expect(store.entities.structures.get('abandoned_outpost/outpost_cap.json')?.Palette).toEqual([
      'air',
      'titanium_block_heavy',
    ]);

    store.deleteStructure('Structures/abandoned_outpost/outpost_cap.json');
    expect(store.entities.structures.has('abandoned_outpost/outpost_cap.json')).toBe(false);
    expect(store.undo()).toBe(true);
    expect(store.entities.structures.has('abandoned_outpost/outpost_cap.json')).toBe(true);

    // 2. setShipPhysics with Undo/Redo (notifies 'meta' & feeds validateActiveWorkspace)
    events.length = 0;
    store.setShipPhysics({ MaxSpeed: 65, AngularDrag: 0.45, FuelPerThrust: 0.004, FuelPerTorque: 0.0002 });
    expect(events).toContain('meta');
    expect(store.entities.shipPhysics?.MaxSpeed).toBe(65);
    expect(store.validateActiveWorkspace().counts.error).toBe(0);
    expect(store.undo()).toBe(true);
    expect(store.entities.shipPhysics?.MaxSpeed).toBe(40);
    expect(store.redo()).toBe(true);
    expect(store.entities.shipPhysics?.MaxSpeed).toBe(65);

    // 3. setPreset / deletePreset & setLanguageFile / deleteLanguageFile with Undo/Redo
    store.setPreset('classic', { Id: 'classic', Name: 'Classic Hardcore', Icon: 'classic.png', GameMode: 'survival' });
    expect(store.entities.presets.get('classic')?.Name).toBe('Classic Hardcore');
    expect(store.undo()).toBe(true);
    expect(store.entities.presets.get('classic')?.Name).toBe('Classic');

    store.setLanguageFile('ru/blocks.json', { 'gyroscope.name': 'Корабельный гироскоп' });
    expect(store.entities.languages.get('ru/blocks.json')).toEqual({ 'gyroscope.name': 'Корабельный гироскоп' });
    expect(store.undo()).toBe(true);
    expect(store.entities.languages.get('ru/blocks.json')).toEqual({ 'gyroscope.name': 'Гироскоп' });

    // 4. Raw file sync fallback
    store.setRawFile('ships.json', enc.encode(JSON.stringify({ MaxSpeed: 55, AngularDrag: 0.25 })));
    expect(store.entities.shipPhysics).toEqual({ MaxSpeed: 55, AngularDrag: 0.25 });

    unsub();
    store.cancelBackground();
  });
});

describe.runIf(Boolean(local.gameSet016))('Official Spacebox 0.1.6 Default GameSet 100% Lossless Round-Trip', () => {
  it('round-trips all 207 blocks, 173 items, 178 structures, ships.json, 3 presets (+PNGs), and 24 languages losslessly', async () => {
    const rawFiles = await readDirectoryBytes(local.gameSet016!);
    const ws1 = importWorkspaceFromFiles(rawFiles);

    const counts1 = computeFullWorkspaceCounts(ws1);
    expect(counts1).toEqual({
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

    const exported = buildWorkspaceFiles(ws1);

    // Preset icons round-trip byte-for-byte
    for (const presetId of ['classic', 'rich_explorer', 'ship_start']) {
      expect(exported[`Presets/${presetId}/${presetId}.json`]).toBeDefined();
      expect(exported[`Presets/${presetId}/${presetId}.png`]).toEqual(rawFiles[`Presets/${presetId}/${presetId}.png`]);
    }

    const ws2 = importWorkspaceFromFiles(exported);
    expect(computeWorkspaceCounts(ws2)).toEqual(computeWorkspaceCounts(ws1));
    expect(computeFullWorkspaceCounts(ws2)).toEqual(counts1);

    // 100% lossless equality across all 178 structures, ships.json, 3 presets, and 24 language catalogs
    expect(ws2.shipPhysics).toEqual(ws1.shipPhysics);
    expect(ws2.structures).toEqual(ws1.structures);
    expect(ws2.presets).toEqual(ws1.presets);
    expect(ws2.languages).toEqual(ws1.languages);

    // 100% lossless equality across all 207 BlockJSON definitions (including >20 char names, Textures.Empty, and all 22 0.1.6 sections)
    const rawBlocks1 = new Map(ws1.projects.map((p) => [p.meta.blockId, p.meta.rawBlockJson]));
    const rawBlocks2 = new Map(ws2.projects.map((p) => [p.meta.blockId, p.meta.rawBlockJson]));
    expect(Array.from(rawBlocks2.keys()).sort()).toEqual(Array.from(rawBlocks1.keys()).sort());
    for (const [blockId, origJson] of rawBlocks1.entries()) {
      expect(rawBlocks2.get(blockId), `BlockJSON mismatch after round-trip on "${blockId}"`).toEqual(origJson);
    }

    // Re-imported 0.1.6 GameSet still validates with 0 schema errors and 0 Door.AutoClose warnings
    const store = new StudioStore();
    store.replaceWorkspace(ws2);
    const val = store.validateActiveWorkspace();
    expect(val.counts.error).toBe(0);
    expect(val.diagnostics.filter((d) => d.field === 'Door.AutoClose')).toEqual([]);
  }, 45_000);
});
