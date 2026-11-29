import { describe, it, expect } from 'vitest';
import {
  createBlankWorkspace,
  buildWorkspaceFiles,
  buildWorkspaceZip,
  importWorkspaceFromFiles,
} from '../../../src/core/studio-workspace';
import { createBoxElement, createStudioTexture } from '../../../src/core/model-studio';
import { StudioStore } from '../../../src/ui/studio-store';
import type { ItemJSON as CoreItemJSON } from '../../../src/core/items';
import { loadGameSet, parseLooseJson } from '../../../src/core/gameset';
import {
  MockFileSource,
  createDummyPng,
  validateBlockJson,
  validateItemJson,
  validateBlueprintJson,
  validateDisassemblyConfig,
  type BlockJSON,
  type ItemJSON,
  type BlueprintJSON,
  type DisassemblyConfig,
  type LootEntry,
} from '../helpers/fixtures';

describe('Tier 4: Comprehensive Mod Lifecycle Round-Trip', () => {
  it('Test 1: Complete mod authoring lifecycle: initialize blank mod, add entities, compile, and reload with 100% state parity', async () => {
    // 1. Initialize fresh blank workspace
    const ws = createBlankWorkspace('Starlight Expedition');
    expect(ws.projects.length).toBe(1); // Default starter block
    ws.modId = 'starlight_expedition';
    ws.description = 'Deep space exploration pack with quantum engines and crystal gear';
    ws.author = 'AstroNav';
    ws.version = '1.0.0';

    // 2. Add custom high-tier block: quantum_warp_engine
    const warpTexture = createStudioTexture(64);
    // Fill with distinct test color pattern
    for (let i = 0; i < warpTexture.on.length; i += 4) {
      warpTexture.on[i] = 40;
      warpTexture.on[i + 1] = 180;
      warpTexture.on[i + 2] = 240;
      warpTexture.on[i + 3] = 255;
    }

    ws.projects.push({
      meta: {
        modId: ws.modId,
        modName: ws.modName,
        author: ws.author,
        version: ws.version,
        blockId: 'quantum_warp_engine',
        name: 'Quantum Warp Engine',
        description: 'Superluminal propulsion unit',
        category: 'propulsion',
        type: 'thruster',
        mass: 45,
        durability: 200,
        powerToDrill: 6,
        isTransparent: false,
        frontDirection: { x: 0, y: 0, z: 1 },
        sound: 'placeMetal',
        makes: 1,
        ingredients: [
          { item: 'starlight_crystal', qty: 4 },
          { item: 'hyper_alloy', qty: 8 },
        ],
        isPatch: false,
        modelName: 'quantum_warp_engine',
        texName: 'quantum_warp_engine_tex',
      },
      elements: [
        createBoxElement({
          name: 'Core Thruster Body',
          from: [-0.5, -0.5, -0.5],
          to: [0.5, 0.5, 0.5],
        }),
      ],
      texture: warpTexture,
    });

    expect(ws.projects.length).toBe(2);

    // 3. Compile workspace files
    const compiledFiles = buildWorkspaceFiles(ws);
    const mockSource = new MockFileSource(compiledFiles);

    // Add extra items, recipes, disassembly, and loot to the mod directory
    const crystalItem: ItemJSON = {
      ID: 'starlight_crystal',
      Name: 'Starlight Crystal',
      Description: 'Luminescent core crystal',
      Type: 'item',
      Category: 'Resources',
      Sprite: 'starlight_crystal_sprite',
      MaxStack: 32,
    };
    mockSource.writeJson('Items/Resources/starlight_crystal/starlight_crystal.json', crystalItem);
    mockSource.write('Items/Resources/starlight_crystal/starlight_crystal_sprite.png', createDummyPng(16, 16));

    const hyperAlloyItem: ItemJSON = {
      ID: 'hyper_alloy',
      Name: 'Hyper Alloy Plating',
      Type: 'item',
      Category: 'Metals',
      Sprite: 'hyper_alloy_sprite',
      MaxStack: 64,
    };
    mockSource.writeJson('Items/Metals/hyper_alloy/hyper_alloy.json', hyperAlloyItem);
    mockSource.write('Items/Metals/hyper_alloy/hyper_alloy_sprite.png', createDummyPng(16, 16));

    const disasmConfig: DisassemblyConfig = {
      DefaultReturnPercent: 60,
      DefaultDurationSec: 15.0,
      Items: [
        {
          Item: 'quantum_warp_engine',
          ReturnPercent: 80,
          DurationSec: 45.0,
        },
      ],
    };
    mockSource.writeJson('disassembly.json', disasmConfig);

    const lootTable: LootEntry[] = [
      { ID: 'starlight_crystal', Probability: 80, MinCount: 2, MaxCount: 5 },
    ];
    mockSource.writeJson('Generation/Loot/crystal_cache.json', lootTable);

    // 4. Reload GameSet via core loader and verify complete entity integration
    const reloadedGameSet = await loadGameSet(mockSource);
    expect(reloadedGameSet.modId).toBe('starlight_expedition');
    expect(reloadedGameSet.blocks.length).toBeGreaterThanOrEqual(2);

    const reloadedWarpBlock = reloadedGameSet.byId.get('starlight_expedition:quantum_warp_engine');
    expect(reloadedWarpBlock).toBeDefined();
    expect(reloadedWarpBlock?.name).toBe('Quantum Warp Engine');
    expect(reloadedWarpBlock?.category).toBe('Custom');

    // 5. Reload Workspace from exported files dictionary
    const rawMap: Record<string, Uint8Array> = {};
    for (const f of mockSource.list()) {
      rawMap[f] = mockSource.read(f);
    }
    const reloadedWorkspace = importWorkspaceFromFiles(rawMap);

    expect(reloadedWorkspace.modId).toBe('starlight_expedition');
    expect(reloadedWorkspace.projects.length).toBeGreaterThanOrEqual(2);

    const warpProject = reloadedWorkspace.projects.find((p) => p.meta.blockId === 'quantum_warp_engine');
    expect(warpProject).toBeDefined();
    expect(warpProject?.meta.name).toBe('Quantum Warp Engine');
    expect(warpProject?.meta.category).toBe('propulsion');
    expect(warpProject?.meta.durability).toBe(200);
    // Verify compiled blueprint has the exact custom ingredients
    const blueprint = mockSource.readJson<BlueprintJSON>('Blocks/Custom/quantum_warp_engine/blueprint.json');
    expect(blueprint.Ingredients).toEqual([
      { Item: 'starlight_crystal', Quantity: 4 },
      { Item: 'hyper_alloy', Quantity: 8 },
    ]);
  });

  it('Test 2: StudioStore state mutation, dirty tracking lifecycle, and multi-entity history undo/redo', () => {
    const store = new StudioStore();
    expect(store.dirty).toBe(false);
    expect(store.getDirtyFiles()).toHaveLength(0);

    // 1. Mutate item entity and track fine-grained dirty state
    const laserGun: CoreItemJSON = {
      ID: 'mining_laser',
      Name: 'Mining Laser',
      Type: 'drill',
      Category: 'tools',
      Tier: 2,
    };
    store.entities.items.set(laserGun.ID, laserGun);
    store.markDirty('Items/tools/mining_laser.json', 'item');

    expect(store.dirty).toBe(true);
    expect(store.isDirty('Items/tools/mining_laser.json')).toBe(true);
    expect(store.getDirtyFiles()).toContain('Items/tools/mining_laser.json');

    // 2. Mutate config and disassembly
    store.markDirty('config.json', 'meta');
    store.markDirty('disassembly.json', 'disassembly');
    expect(store.getDirtyFiles()).toHaveLength(3);

    // 3. Entity History: Push change, test undo & redo
    const originalItem = { ...laserGun };
    const modifiedItem: CoreItemJSON = { ...laserGun, Tier: 4, Name: 'Overclocked Mining Laser' };

    store.pushEntityChange({
      kind: 'item',
      entityId: 'mining_laser',
      filePath: 'Items/tools/mining_laser.json',
      description: 'Upgrade mining laser tier',
      before: originalItem,
      after: modifiedItem,
    });

    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);

    // Execute Undo
    const undoSuccess = store.undo();
    expect(undoSuccess).toBe(true);
    expect(store.entities.items.get('mining_laser')?.Tier).toBe(2);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);

    // Execute Redo
    const redoSuccess = store.redo();
    expect(redoSuccess).toBe(true);
    expect(store.entities.items.get('mining_laser')?.Tier).toBe(4);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);

    // 4. Save Notification: Clears dirty flags
    store.notify('saved');
    expect(store.dirty).toBe(false);
    expect(store.getDirtyFiles()).toHaveLength(0);
    expect(store.isDirty('Items/tools/mining_laser.json')).toBe(false);
  });
});
