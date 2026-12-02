import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgressManager } from '../src/core/async-progress';
import { createBoxElement, createPresetProject } from '../src/core/model-studio';
import type { ProjectileJSON } from '../src/core/projectiles';
import type { MigrationPreview } from '../src/schema/migrator';
import {
  computeStoreMigrationPreview,
  openMigrationModal,
  type MigratableStore,
} from '../src/ui/components/migration-modal';
import {
  createLazyMediaHydrator,
  isRealBrowserDom,
  mountGlobalProgressBar,
  mountInlineProgress,
  runProgressiveBatches,
  spinnerSvg,
  uiFrameScheduler,
  uiFrameYield,
} from '../src/ui/components/progress-bar';
import { ModPackHubPanel } from '../src/ui/mod-hub-panel';
import type { ModHubCallbacks, ModHubSection } from '../src/ui/mod-hub-types';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import { ProjectilePreview } from '../src/ui/preview/projectile-preview';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';

function makeEl(tag = 'div'): MockElement {
  return (globalThis as unknown as { document: { createElement(t: string): MockElement } }).document.createElement(tag);
}

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

describe('Milestone 4 — Offline CI Coverage Suite (AllFilesPanel, ModPackHubPanel, ProgressBar, ProjectilePreview, MigrationModal)', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    cleanupDom = installMockDom();
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. AllFilesPanel covers virtual 0.1.6 file synthesis, binary/audio/wikitext/OBJ/JSON viewers, raw editing, validation errors, and deletion guards', () => {
    const statuses: string[] = [];
    const errors: string[] = [];
    const callbacks: ModHubCallbacks = {
      onStatus: (m) => statuses.push(m),
      onError: (m) => errors.push(m),
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };

    const store = new StudioStore();
    store.loadBlankMod('0.1.6');

    // Populate custom non-cubic block + patch block
    const wedge = createPresetProject('hull_wedge');
    wedge.meta.blockId = 'wedge_custom';
    wedge.meta.name = 'Wedge Custom';
    wedge.meta.modelName = 'wedge_custom';
    wedge.meta.texName = 'wedge_custom_tex';
    wedge.meta.isPatch = false;

    const patchCube = createPresetProject('hull_wedge');
    patchCube.meta.blockId = 'patch_cube';
    patchCube.meta.isPatch = true;
    patchCube.elements = [createBoxElement({ name: 'Cube', from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    store.workspace.projects = [wedge, patchCube];
    store.workspace.iconPng = new Uint8Array([137, 80, 78, 71]);

    // Populate entities across every Spacebox 0.1.5.1 + 0.1.6 domain
    const enc = new TextEncoder();
    store.entities.player = {
      GiveItemsOnStart: [{ ID: 'drill_mk1', Count: 1, PutIn: 'hotbar' }],
      SpawnSettings: { HealthOnSpawn: 100 },
    };
    store.entities.gameModes = [
      { Id: 0, Key: 'survival', Name: 'Survival', Tag: 'SUR', TagColor: '#38bdf8', Rules: {} },
    ];
    store.entities.items.set('drill_mk1', {
      ID: 'drill_mk1',
      Name: 'Drill',
      Type: 'drill',
      Category: 'Tools',
      Tier: 1,
    });
    store.entities.itemOrder = ['drill_mk1'];
    store.entities.itemSprites.set('drill_mk1', new Uint8Array([1, 2, 3, 4]));
    store.entities.projectiles.set('p_test', { Speed: 20, MaxTravelDistance: 50, Damage: 10 });
    store.entities.mobs.set('guard_bot', {
      Id: 'guard_bot',
      Name: 'Guard Bot',
      Behaviour: 'guard',
      Model: 'Resources/Models/Mobs/guard_bot.obj',
      Texture: 'Resources/Textures/Mobs/guard_bot.png',
      Health: 60,
    });
    store.entities.mobAssets.set('guard_bot.obj', enc.encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3'));
    store.entities.mobAssets.set('Resources/Models/Mobs/ignored.obj', enc.encode('v 0 0 0'));
    store.entities.disassemblyConfig = { DefaultReturnPercent: 50, DefaultDurationSec: 2 };
    store.entities.disassemblyItems.set('drill_mk1', { Item: 'drill_mk1', Outputs: [] });
    store.entities.machineRecipes.set('furnace', { Type: 'furnace', Recipes: [] });
    store.entities.categories = { Categories: [{ Id: 'tools', Name: 'Tools', Icon: 'icon_tools' }] };
    store.entities.blueprints.set('bp_drill', { Product: { Item: 'drill_mk1', Quantity: 1 }, Ingredients: [] });
    store.entities.lootTables.set('crate_basic', []);
    store.entities.tutorials.set('intro', { Id: 'intro', Name: 'Intro', Chapters: [] });
    store.entities.asteroids.set('ast_iron', {
      Id: 'ast_iron',
      Name: 'Iron',
      MinRadius: 8,
      MaxRadius: 12,
      DensityThreshold: 120,
      NoiseOctaves: 2,
      NoiseScale: 0.1,
      Layers: [],
    });
    store.entities.biomes.set('bio_belt', {
      Id: 'bio_belt',
      Name: 'Belt',
      SpawnChance: 100,
      MinDistanceFromCenter: 0,
      MaxDistanceFromCenter: 1000,
      Density: 1,
      Asteroids: {},
    });
    store.entities.generatorSettings = {
      MinAsteroidsInSector: 4,
      MaxAsteroidsInSector: 8,
      RejectionSamples: 8,
      MinDistanceBetweenAsteroids: 50,
      BiomesMapNoiseFrequency: 0.002,
      Biomes: ['bio_belt'],
      FallbackBiome: 'bio_belt',
    };
    store.entities.soundFiles.set('Sounds/ping.ogg', new Uint8Array([79, 103, 103, 83]));
    store.entities.soundFiles.set('Sounds/beep.wav', new Uint8Array([82, 73, 70, 70]));
    store.entities.soundFiles.set('Sounds/hum.mp3', new Uint8Array([73, 68, 51]));
    store.setRawFile('Docs/notes.wikitext', enc.encode('== Heading ==\n[[Page]]'), { markDirty: false });
    store.setRawFile('Data/raw.bin', new Uint8Array([0, 255, 16, 32]), { markDirty: false });
    store.setRawFile('Images/banner.jpg', new Uint8Array([255, 216, 255]), { markDirty: false });
    store.setRawFile('Presets/starter/icon.png', new Uint8Array([137, 80, 78, 71]), { markDirty: false });

    store.setShipPhysics({ MaxSpeed: 44, MaxAngularSpeed: 1.5 });
    store.setStructure('Outposts/hub.json', {
      Id: 'hub',
      Size: [2, 2, 2],
      Palette: [{ Block: 'air' }],
      Blocks: '0x8',
    });
    store.setPreset('starter', { Name: 'Starter', Icon: 'icon.png' });
    store.setLanguageFile('en.json', { ui_hello: 'Hello' });

    const host = makeEl();
    const panel = new AllFilesPanel(asHtml(host), store, callbacks);
    panel.mount();

    expect(panel.getFileCount()).toBeGreaterThan(25);
    expect(panel.activateCached()).toBe(true);

    // Click through diverse virtual & binary file rows to exercise readFileBytes and renderContentArea
    const pathsToInspect = [
      'icon.png',
      'Images/banner.jpg',
      'Sounds/ping.ogg',
      'Sounds/beep.wav',
      'Sounds/hum.mp3',
      'Data/raw.bin',
      'Docs/notes.wikitext',
      'Models/Blocks/wedge_custom.obj',
      'Blocks/Custom/wedge_custom/wedge_custom.json',
      'Blocks/Custom/wedge_custom/blueprint.json',
      'Blocks/Custom/wedge_custom/wedge_custom_tex.png',
      'Blocks/order.json',
      'Items/order.json',
      'Items/drill_mk1.json',
      'Projectiles/p_test.json',
      'Mobs/guard_bot.json',
      'Recipes/furnace.json',
      'Crafting/categories.json',
      'Crafting/bp_drill.json',
      'Generation/Asteroids/ast_iron.json',
      'Generation/Biomes/bio_belt.json',
      'Generation/generator.json',
      'Generation/Loot/crate_basic.json',
      'Tutorials/intro.json',
      'Player/spawn_parameters.json',
      'GameModes/game_modes.json',
      'disassembly.json',
      'ships.json',
      'Structures/Outposts/hub.json',
      'Presets/starter/starter.json',
      'Languages/en.json',
    ];

    const treeContainer = host.querySelector<MockElement>('#fil-tree-container')!;
    for (const targetPath of pathsToInspect) {
      const row = host.querySelector<MockElement>(`.fil-tree-file[data-path="${targetPath}"]`);
      expect(row, `expected tree row for ${targetPath}`).not.toBeNull();
      treeContainer.dispatchEvent({ type: 'click', target: row! });
      expect(host.querySelector<MockElement>('#fil-selected-path')?.textContent).toBe(targetPath);
    }

    // Toggle raw text editor on .obj mesh and back
    const objRow = host.querySelector<MockElement>('.fil-tree-file[data-path="Models/Blocks/wedge_custom.obj"]')!;
    treeContainer.dispatchEvent({ type: 'click', target: objRow });
    host.querySelector<MockElement>('#fil-raw-toggle')?.click();
    expect(host.querySelector('#fil-text-editor')).not.toBeNull();
    host.querySelector<MockElement>('#fil-raw-toggle')?.click();

    // Create file validation error + valid file creation
    const newPathIn = host.querySelector<MockElement>('#fil-new-path')!;
    newPathIn.value = '../escape.json';
    host.querySelector<MockElement>('#fil-create-btn')?.click();
    expect(errors.length).toBeGreaterThan(0);

    newPathIn.value = 'Custom/extra.json';
    host.querySelector<MockElement>('#fil-create-btn')?.click();
    expect(store.entities.rawFiles.has('Custom/extra.json')).toBe(true);

    // Edit and save JSON files (invalid JSON error, config.json, ships.json, Structures, Presets, Languages, raw file)
    const editAndSaveJson = (filePath: string, jsonText: string) => {
      const row = host.querySelector<MockElement>(`.fil-tree-file[data-path="${filePath}"]`)!;
      treeContainer.dispatchEvent({ type: 'click', target: row });
      if (!host.querySelector('#fil-text-editor')) {
        host.querySelector<MockElement>('#fil-raw-toggle')?.click();
      }
      const ta = host.querySelector<MockElement>('#fil-text-editor')!;
      ta.value = jsonText;
      host.querySelector<MockElement>('#fil-save-text-btn')?.click();
    };

    editAndSaveJson('config.json', '{ broken json');
    expect(host.querySelector<MockElement>('#fil-editor-error')?.style.display).toBe('block');

    editAndSaveJson('config.json', '{"ModId":"updated_id","ModName":"Updated Name","Version":"0.2.0"}');
    expect(store.workspace.modId).toBe('updated_id');
    expect(store.workspace.modName).toBe('Updated Name');

    editAndSaveJson('ships.json', '{"MaxSpeed":62,"MaxAngularSpeed":2.0}');
    editAndSaveJson('Structures/Outposts/hub.json', '{"Id":"hub","Size":[2,2,2],"Palette":[{"Block":"air"}],"Blocks":"0x8"}');
    editAndSaveJson('Presets/starter/starter.json', '{"Name":"Starter V2"}');
    editAndSaveJson('Languages/en.json', '{"ui_hello":"Greetings"}');
    editAndSaveJson('Custom/extra.json', '{"ok":true}');

    // Protected root deletion guard vs deleting ships.json, structure, and custom file
    const cfgRow = host.querySelector<MockElement>('.fil-tree-file[data-path="config.json"]')!;
    treeContainer.dispatchEvent({ type: 'click', target: cfgRow });
    host.querySelector<MockElement>('#fil-delete-btn')?.click();
    expect(errors.some((e) => e.includes('Cannot delete protected'))).toBe(true);

    const extraRow = host.querySelector<MockElement>('.fil-tree-file[data-path="Custom/extra.json"]')!;
    treeContainer.dispatchEvent({ type: 'click', target: extraRow });
    host.querySelector<MockElement>('#fil-delete-btn')?.click();
    expect(store.entities.rawFiles.has('Custom/extra.json')).toBe(false);

    const structRow = host.querySelector<MockElement>('.fil-tree-file[data-path="Structures/Outposts/hub.json"]')!;
    treeContainer.dispatchEvent({ type: 'click', target: structRow });
    host.querySelector<MockElement>('#fil-delete-btn')?.click();

    const shipsRow = host.querySelector<MockElement>('.fil-tree-file[data-path="ships.json"]')!;
    treeContainer.dispatchEvent({ type: 'click', target: shipsRow });
    host.querySelector<MockElement>('#fil-delete-btn')?.click();

    expect(statuses.length).toBeGreaterThan(5);
    panel.destroy();
  });

  it('2. ModPackHubPanel switches across all 16 sections, reuses cached heavy tabs, and handles toolbar actions & modals', async () => {
    const statuses: string[] = [];
    const errors: string[] = [];
    const cb: ModHubCallbacks = {
      onStatus: (m) => statuses.push(m),
      onError: (m) => errors.push(m),
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };

    const store = new StudioStore();
    store.loadBlankMod('0.1.6');
    store.workspace.iconPng = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    store.setShipPhysics({ MaxSpeed: 40, MaxAngularSpeed: 1.5 });

    const root = makeEl();
    const hub = new ModPackHubPanel(asHtml(root), store, cb);
    hub.mount('overview');

    const allSections: ModHubSection[] = [
      'overview',
      'player',
      'blocks',
      'items',
      'projectiles',
      'mobs',
      'ships',
      'recipes',
      'disassembly',
      'loot',
      'generation',
      'tutorials',
      'sounds',
      'atlases',
      'files',
      'pack',
    ];
    for (const sec of allSections) {
      hub.setSection(sec);
      expect(root.querySelector<MockElement>(`#mh-sec-${sec}`)?.style.display).toBe('block');
    }

    // Revisit cached sections to hit activateCached() fast paths
    for (const cachedSec of ['blocks', 'items', 'recipes', 'generation', 'atlases', 'files'] as ModHubSection[]) {
      hub.setSection(cachedSec);
    }

    // Toggle active visibility
    hub.setActive(false);
    expect(root.querySelector<MockElement>('#mh-sec-files')?.style.display).toBe('none');
    hub.setActive(true, 'ships');
    expect(root.querySelector<MockElement>('#mh-sec-ships')?.style.display).toBe('block');

    // Toolbar buttons & starter modal
    root.querySelector<MockElement>('#mh-new-block')?.click();
    expect(root.querySelector<MockElement>('#mh-starter-modal')?.classList.contains('show')).toBe(true);
    root.querySelector<MockElement>('#mh-tpl-cancel')?.click();
    expect(root.querySelector<MockElement>('#mh-starter-modal')?.classList.contains('show')).toBe(false);

    root.querySelector<MockElement>('#mh-new-block')?.click();
    const blankCard = root.querySelector<MockElement>('button[data-tpl="__blank"]')!;
    root.querySelector<MockElement>('#mh-tpl-cards')?.dispatchEvent({ type: 'click', target: blankCard });
    expect(store.workspace.projects.some((p) => p.meta.blockId === 'custom_block')).toBe(true);

    vi.spyOn(store, 'exportZip').mockReturnValueOnce('Exported mod.zip');
    root.querySelector<MockElement>('#mh-export-zip')?.click();
    vi.spyOn(store, 'exportZip').mockImplementationOnce(() => {
      throw new Error('zip failure');
    });
    root.querySelector<MockElement>('#mh-export-zip')?.click();
    expect(errors).toContain('zip failure');

    vi.spyOn(store, 'saveToDirectory').mockResolvedValueOnce('Saved folder');
    root.querySelector<MockElement>('#mh-save-dir')?.click();
    await Promise.resolve();
    vi.spyOn(store, 'saveToDirectory').mockRejectedValueOnce(new Error('disk full'));
    root.querySelector<MockElement>('#mh-save-dir')?.click();
    await Promise.resolve();
    expect(errors).toContain('disk full');

    vi.spyOn(store, 'openWithDirectoryPicker').mockRejectedValueOnce(new Error('DIRECT_PICKER_UNAVAILABLE'));
    root.querySelector<MockElement>('#mh-open-dir')?.click();
    await Promise.resolve();

    root.querySelector<MockElement>('#mh-new-mod')?.click();
    expect(statuses.some((s) => s.includes('Spacebox Extension'))).toBe(true);

    hub.destroy();
  });

  it('3. progress-bar covers global & inline progress bars, cancellation, runProgressiveBatches edge cases, and LazyMediaHydrator', async () => {
    vi.useFakeTimers();
    try {
      expect(spinnerSvg(14)).toContain('<svg');
      expect(isRealBrowserDom(null)).toBe(false);

      let scheduled = false;
      uiFrameScheduler(() => {
        scheduled = true;
      });
      vi.advanceTimersByTime(20);
      expect(scheduled).toBe(true);

      const yieldPromise = uiFrameYield();
      vi.advanceTimersByTime(20);
      await yieldPromise;

      const mgr = new ProgressManager();
      const root = makeEl();
      const pill = makeEl('span');
      pill.id = 'app-state-pill';
      root.appendChild(pill);
      const stage = makeEl('div');
      stage.id = 'ws-stage';
      root.appendChild(stage);

      const unmountGlobal = mountGlobalProgressBar(asHtml(root), mgr);
      const t1 = mgr.beginTask({
        id: 'job-1',
        label: 'Indexing blocks',
        step: '10 / 100',
        progress: 10,
        cancellable: true,
      });
      const t2 = mgr.beginTask({
        id: 'job-2',
        label: 'Compiling atlas',
        progress: null,
      });
      expect(root.querySelector<MockElement>('#app-progress-wrap')?.style.display).toBe('inline-flex');
      root.querySelector<MockElement>('#app-progress-cancel')?.click();
      expect(t1.isCancelled()).toBe(true);
      t1.finish();
      t2.finish();
      expect(root.querySelector<MockElement>('#app-progress-wrap')?.style.display).toBe('none');

      // Inline progress (both overload signatures)
      const panelHost = makeEl();
      const unmountInlineA = mountInlineProgress(asHtml(panelHost), 'sec-a', mgr);
      const unmountInlineB = mountInlineProgress(asHtml(panelHost), mgr, 'sec-b');
      const pTask = mgr.beginTask({
        id: 'panel-a',
        label: 'Loading items',
        step: '5 / 20',
        progress: 25,
        scope: 'panel',
        targetId: 'sec-a',
        cancellable: true,
      });
      expect(panelHost.querySelector('.dcc-inline-progress')).not.toBeNull();
      panelHost.querySelector<MockElement>('.dcc-inline-progress-cancel')?.click();
      expect(pTask.isCancelled()).toBe(true);
      pTask.finish();
      unmountInlineA();
      unmountInlineB();
      unmountGlobal();

      // runProgressiveBatches: immediate completion, multi-slice completion, cancel, and throwing batch
      let immediateDone = false;
      const hImmediate = runProgressiveBatches({
        items: [1, 2],
        startIndex: 2,
        chunkSize: 2,
        taskId: 'imm',
        label: 'Immediate',
        targetId: 'sec-a',
        manager: mgr,
        onBatch: () => {},
        onComplete: (all) => {
          immediateDone = all;
        },
      });
      expect(hImmediate.active).toBe(false);
      expect(immediateDone).toBe(true);

      const seen: number[] = [];
      let completedAll = false;
      runProgressiveBatches({
        items: [10, 20, 30, 40, 50],
        startIndex: 1,
        chunkSize: 2,
        taskId: 'norm',
        label: 'Normal',
        unitLabel: 'rows',
        targetId: 'sec-a',
        manager: mgr,
        onBatch: (slice) => seen.push(...slice),
        onComplete: (all) => {
          completedAll = all;
        },
      });
      vi.advanceTimersByTime(100);
      expect(seen).toEqual([20, 30, 40, 50]);
      expect(completedAll).toBe(true);

      let cancelledResult: boolean | null = null;
      const hCancel = runProgressiveBatches({
        items: [1, 2, 3, 4],
        startIndex: 0,
        chunkSize: 1,
        taskId: 'canc',
        label: 'Cancel',
        targetId: 'sec-a',
        manager: mgr,
        onBatch: () => {},
        onComplete: (all) => {
          cancelledResult = all;
        },
      });
      hCancel.cancel();
      vi.advanceTimersByTime(50);
      expect(cancelledResult).toBe(false);

      let threwResult: boolean | null = null;
      runProgressiveBatches({
        items: [1, 2, 3],
        startIndex: 0,
        chunkSize: 1,
        taskId: 'err',
        label: 'Throw',
        targetId: 'sec-a',
        manager: mgr,
        onBatch: () => {
          throw new Error('boom');
        },
        onComplete: (all) => {
          threwResult = all;
        },
      });
      vi.advanceTimersByTime(50);
      expect(threwResult).toBe(false);

      // createLazyMediaHydrator with synthetic IntersectionObserver
      let ioCallback: ((entries: Array<{ isIntersecting: boolean; target: HTMLElement }>) => void) | null = null;
      class FakeIntersectionObserver {
        constructor(cb: (entries: Array<{ isIntersecting: boolean; target: HTMLElement }>) => void) {
          ioCallback = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);

      const hydratedEls: HTMLElement[] = [];
      const hydrator = createLazyMediaHydrator({
        batchPerFrame: 1,
        idleBatch: 1,
        hydrate: (el) => {
          hydratedEls.push(el);
          if (hydratedEls.length === 2) throw new Error('ignored thumb failure');
        },
      });
      const slot1 = asHtml(makeEl('span'));
      const slot2 = asHtml(makeEl('span'));
      hydrator.observe(slot1);
      hydrator.observe(slot2);
      const notifyIo = ioCallback as
        | ((entries: Array<{ isIntersecting: boolean; target: HTMLElement }>) => void)
        | null;
      notifyIo?.([
        { isIntersecting: false, target: slot1 },
        { isIntersecting: true, target: slot1 },
        { isIntersecting: true, target: slot2 },
      ]);
      vi.advanceTimersByTime(100);
      expect(hydratedEls).toEqual([slot1, slot2]);
      hydrator.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it('4. ProjectilePreview covers flight/static modes, Look/EMP meshes, camera/grid helpers, flight detonation loop, and disposal', () => {
    const hostA = makeEl();
    const hostB = makeEl();
    const pv = new ProjectilePreview(asHtml(hostA));

    const empDart: ProjectileJSON = {
      Speed: 30,
      MaxTravelDistance: 12,
      Length: 1.1,
      Thickness: 0.14,
      Look: 'swarm_needle',
      LookScale: 1.2,
      Color: { r: 80, g: 220, b: 255 },
      Damage: 8,
      DamageBlocks: 3,
      RicochetAngle: 120,
      Emp: { StunSeconds: 5, PlayerPowerDrain: 40 },
    };
    const stdBolt: ProjectileJSON = {
      Speed: 20,
      MaxTravelDistance: 10,
      Damage: 15,
      ImpactExplosionRadius: 2.5,
    };

    pv.setProjectile(empDart);
    pv.update(stdBolt);
    pv.setProjectile(empDart);

    pv.setMode('static');
    pv.resetCamera();
    pv.setMode('flight');
    pv.resetCamera();
    pv.setGridVisible(false);
    pv.setGridVisible(true);
    pv.attachTo(asHtml(hostB));
    pv.triggerFireAnimation();

    // Step internal flight -> impact detonation -> shockwave expansion -> reset cycle
    const sim = pv as unknown as { updateFlightSimulation(dt: number): void };
    for (let i = 0; i < 12; i++) {
      sim.updateFlightSimulation(0.25);
    }

    expect(pv.isDisposed).toBe(false);
    pv.dispose();
    expect(pv.isDisposed).toBe(true);
    pv.dispose();
  });

  it('5. MigrationModal covers preview diffs across all change kinds, warnings, 1-click Apply & Undo, standalone fallback, and keyboard/backdrop close', () => {
    const statuses: string[] = [];
    let appliedCount = 0;
    let undoneCount = 0;
    let closedCount = 0;

    // 5a. Unsupported source version (already 0.1.6) + Escape key close
    const store016 = new StudioStore();
    store016.loadBlankMod('0.1.6');
    const hUnsupported = openMigrationModal(store016, {
      toVersion: '0.1.6',
      onClose: () => {
        closedCount++;
      },
    });
    expect(hUnsupported.el.querySelector('#mig-unsupported-note')).not.toBeNull();
    hUnsupported.el.dispatchEvent({ type: 'keydown', key: 'Escape' } as unknown as Event);
    expect(closedCount).toBe(1);

    // 5b. Empty diff 0.1.5.1 mod + standalone fallback Apply & Undo
    const storePlain = new StudioStore();
    storePlain.loadBlankMod('0.1.5.1');
    const standaloneStore: MigratableStore = Object.assign(Object.create(storePlain) as StudioStore, {
      previewActiveMigration: () => ({
        from: '0.1.5.1' as const,
        to: '0.1.6' as const,
        supported: true,
        warnings: [],
        changes: [],
      }),
      applyActiveMigration: undefined,
      undo: () => false,
    });
    const hEmpty = openMigrationModal(standaloneStore, {
      onStatus: (m) => statuses.push(m),
      onApplied: () => {
        appliedCount++;
      },
      onUndone: () => {
        undoneCount++;
      },
    });
    expect(hEmpty.el.querySelector('#mig-empty-diff')).not.toBeNull();
    (hEmpty.el.querySelector('#mig-apply-btn') as HTMLElement | null)?.click();
    expect(appliedCount).toBe(1);
    expect(standaloneStore.targetVersion).toBe('0.1.6');
    (hEmpty.el.querySelector('#mig-undo-btn') as HTMLElement | null)?.click();
    expect(undoneCount).toBe(1);
    expect(standaloneStore.targetVersion).toBe('0.1.5.1');
    expect(hEmpty.el.querySelector('#mig-reverted-banner')).not.toBeNull();
    hEmpty.close();

    // Also verify real StudioStore 0.1.5.1 -> 0.1.6 preview, apply, and undo
    const hReal = openMigrationModal(storePlain);
    (hReal.el.querySelector('#mig-apply-btn') as HTMLElement | null)?.click();
    expect(storePlain.targetVersion).toBe('0.1.6');
    (hReal.el.querySelector('#mig-undo-banner-btn') as HTMLElement | null)?.click();
    expect(storePlain.targetVersion).toBe('0.1.5.1');
    hReal.destroy();

    // 5c. Rich diff preview covering all 5 MigrationChange kinds, warnings, non-applied branch, and backdrop close
    const baseStore = new StudioStore();
    baseStore.loadBlankMod('0.1.5.1');
    let shouldApply = false;
    const richPreview: MigrationPreview = {
      from: '0.1.5.1',
      to: '0.1.6',
      supported: true,
      warnings: ['Check custom Gravity.BlackHole power threshold'],
      changes: [
        {
          kind: 'rename-id',
          entityType: 'block',
          entityId: 'old_gyro',
          fromValue: 'old_gyro',
          toValue: 'ship_gyroscope',
          description: 'Renamed legacy gyroscope ID',
        },
        {
          kind: 'update-field',
          entityType: 'block',
          entityId: 'grav_gen',
          field: 'Gravity.BlackHole',
          fromValue: true,
          toValue: {
            Power: 9999,
            Delay: 6,
            CollapseSound: 'bhCollapse',
            ImplodeSound: 'bhImplode',
            Explosion: { Radius: 32, Damage: 500, Penetration: 400 },
          },
          description: 'Upgraded boolean BlackHole flag to object config',
        },
        {
          kind: 'add-field',
          entityType: 'item',
          entityId: 'railgun',
          field: 'Durability',
          toValue: 150,
          description: 'Added default 0.1.6 weapon durability',
        },
        {
          kind: 'remove-field',
          entityType: 'mob',
          entityId: 'parasite',
          field: 'LegacyFlag',
          fromValue: null,
          description: 'Removed deprecated field',
        },
        {
          kind: 'notice',
          entityType: 'projectile',
          entityId: 'p_emp',
          description: 'EMP payload preserved',
        },
      ],
    };

    const customStore: MigratableStore = Object.assign(Object.create(baseStore) as StudioStore, {
      previewActiveMigration: () => richPreview,
      applyActiveMigration: () => ({
        applied: shouldApply,
        changes: richPreview.changes,
        warnings: richPreview.warnings,
      }),
    });

    expect(computeStoreMigrationPreview(customStore, '0.1.6').changes.length).toBe(5);
    const hRich = openMigrationModal(customStore, { onStatus: (m) => statuses.push(m) });
    expect(hRich.el.querySelector('#mig-warnings-box')).not.toBeNull();
    expect(hRich.el.textContent).toContain('RENAME');
    expect(hRich.el.textContent).toContain('UPDATE');
    expect(hRich.el.textContent).toContain('ADD');
    expect(hRich.el.textContent).toContain('REMOVE');
    expect(hRich.el.textContent).toContain('NOTICE');

    // First click with shouldApply = false hits the non-applied status branch
    (hRich.el.querySelector('#mig-apply-btn') as HTMLElement | null)?.click();
    expect(statuses.some((s) => s.includes('was not applied'))).toBe(true);

    // Second click with shouldApply = true applies cleanly
    shouldApply = true;
    (hRich.el.querySelector('#mig-apply-btn') as HTMLElement | null)?.click();
    expect(hRich.el.querySelector('#mig-applied-banner')).not.toBeNull();

    // Close by clicking backdrop overlay directly
    hRich.el.dispatchEvent({ type: 'click', target: hRich.el } as unknown as Event);
  });
});
