import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { encode as encodePng } from 'fast-png';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { StudioStore } from '../src/ui/studio-store';
import type { ModHubCallbacks } from '../src/ui/mod-hub-types';
import { RecipesPanel } from '../src/ui/panels/recipes-panel';
import { PlayerPanel } from '../src/ui/panels/player-panel';
import {
  TutorialsPanel,
  ALL_26_TASK_TYPES,
  createDefaultTask,
} from '../src/ui/panels/tutorials-panel';
import { DisassemblyPanel } from '../src/ui/panels/disassembly-panel';
import { LootPanel } from '../src/ui/panels/loot-panel';
import { SoundsPanel } from '../src/ui/panels/sounds-panel';
import { AtlasesPanel } from '../src/ui/panels/atlases-panel';
import { TexturePackPanel } from '../src/ui/panels/texture-pack-panel';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import { ItemPickerModal } from '../src/ui/components/item-picker-modal';
import { createPresetProject } from '../src/core/model-studio';

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

interface MockDocShape {
  body: MockElement;
  createElement: (tag: string) => MockElement;
  querySelector: (sel: string) => MockElement | null;
}

function getMockDoc(): MockDocShape {
  return (globalThis as unknown as { document: MockDocShape }).document;
}

function createMockContainer(): MockElement {
  return getMockDoc().createElement('div');
}

function makeSolidPng(r: number, g: number, b: number, size = 4): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return new Uint8Array(encodePng({ width: size, height: size, data, channels: 4, depth: 8 }));
}

function makeCubeObjText(): string {
  return [
    'v -0.2 0.0 -0.2',
    'v  0.2 0.0 -0.2',
    'v  0.2 0.4 -0.2',
    'v -0.2 0.4 -0.2',
    'vt 0 0',
    'vt 1 0',
    'vt 1 1',
    'vt 0 1',
    'vn 0 0 1',
    'f 1/1/1 2/2/1 3/3/1',
    'f 1/1/1 3/3/1 4/4/1',
  ].join('\n');
}

function setInputAndChange(root: MockElement, selector: string, value: string, eventType: 'change' | 'input' = 'change'): void {
  const el = root.querySelector(selector);
  expect(el, `Expected element ${selector}`).toBeTruthy();
  el!.value = value;
  el!.dispatchEvent({ type: eventType, target: el! });
}

function applyOpenRawJsonModal(nextJson: unknown): void {
  const body = getMockDoc().body;
  const ta = body.querySelector('.st-rawjson');
  const applyBtn = body.querySelector('.st-raw-apply');
  expect(ta, 'Expected .st-rawjson in open RawJsonEditorComponent').toBeTruthy();
  expect(applyBtn, 'Expected .st-raw-apply in open RawJsonEditorComponent').toBeTruthy();
  body.querySelector('.st-raw-fmt')?.click();
  ta!.value = JSON.stringify(nextJson, null, 2);
  ta!.dispatchEvent({ type: 'input', target: ta! });
  applyBtn!.click();
}

describe('Deep Coverage — Mod IDE Panels (Recipes, Player, Tutorials, Disassembly, Loot, Sounds, Atlases, TexturePack, AllFiles)', () => {
  let cleanupDom: () => void;
  let store: StudioStore;
  let statuses: string[];
  let errors: string[];
  let cb: ModHubCallbacks;

  beforeEach(() => {
    cleanupDom = installMockDom();
    store = new StudioStore();
    statuses = [];
    errors = [];
    cb = {
      onStatus: (msg) => statuses.push(msg),
      onError: (msg) => errors.push(msg),
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanupDom();
  });

  it('RecipesPanel: covers crafting blueprints, self-loop warning, processing machines, categories, undo/redo, and raw JSON across all 3 subtabs', async () => {
    vi.stubGlobal('confirm', () => true);
    let nextPrompt: string | null = 'chemical_reactor';
    const alerts: string[] = [];
    vi.stubGlobal('prompt', () => nextPrompt);
    vi.stubGlobal('alert', (msg: string) => {
      alerts.push(msg);
    });

    store.entities.items.set('iron_plate', { ID: 'iron_plate', Name: 'Iron Plate', Type: 'item', Category: 'Items' });
    store.entities.items.set('copper_wire', { ID: 'copper_wire', Name: 'Copper Wire', Type: 'item', Category: 'Items' });

    const container = createMockContainer();
    const panel = new RecipesPanel(asHtml(container), store, cb);
    panel.mount();

    // Create new blueprint & search
    container.querySelector('#rcp-new-bp-btn')!.click();
    expect(store.entities.blueprints.has('new_recipe')).toBe(true);

    setInputAndChange(container, '#rcp-bp-search', 'new_recipe', 'input');
    expect(container.querySelectorAll('.rcp-bp-card').length).toBe(1);
    setInputAndChange(container, '#rcp-bp-search', '', 'input');

    // Select blueprint card
    const cards = container.querySelectorAll('.rcp-bp-card');
    cards[0]!.click();

    // Edit product item, pick product item, product qty, and category
    setInputAndChange(container, '#rcp-prod-item', 'Copper Wire!');
    expect(store.entities.blueprints.get('new_recipe')?.Product?.Item).toBe('copper_wire_');

    const pickSpy = vi.spyOn(ItemPickerModal, 'pick').mockResolvedValueOnce('copper_wire');
    container.querySelector('#rcp-prod-pick-btn')!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(store.entities.blueprints.get('new_recipe')?.Product?.Item).toBe('copper_wire');

    setInputAndChange(container, '#rcp-prod-qty', '4');
    expect(store.entities.blueprints.get('new_recipe')?.Product?.Quantity).toBe(4);
    setInputAndChange(container, '#rcp-bp-category', 'Items');
    expect(store.entities.blueprints.get('new_recipe')?.Category).toBe('Items');

    // Quick $power, $health, and + Add Ingredient
    container.querySelector('#rcp-quick-power')!.click();
    container.querySelector('#rcp-quick-health')!.click();
    container.querySelector('#rcp-add-ing-btn')!.click();
    const ings = store.entities.blueprints.get('new_recipe')?.Ingredients ?? [];
    expect(ings.some((i) => i.Item === '$power')).toBe(true);
    expect(ings.some((i) => i.Item === '$health')).toBe(true);

    // Trigger self-loop warning by setting ingredient #0 to match Product.Item ('copper_wire')
    const ingInputs = container.querySelectorAll('.rcp-ing-item');
    ingInputs[0]!.value = 'copper_wire';
    ingInputs[0]!.dispatchEvent({ type: 'change', target: ingInputs[0]! });
    expect(container.textContent.toLowerCase()).toContain('loop');

    // Ingredient picker, quantity clamp, and delete ingredient
    pickSpy.mockResolvedValueOnce('iron_plate');
    container.querySelectorAll('.rcp-ing-pick-btn')[0]!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(store.entities.blueprints.get('new_recipe')?.Ingredients?.[0]?.Item).toBe('iron_plate');

    const ingQtyInputs = container.querySelectorAll('.rcp-ing-qty');
    ingQtyInputs[0]!.value = '999';
    ingQtyInputs[0]!.dispatchEvent({ type: 'change', target: ingQtyInputs[0]! });
    expect(store.entities.blueprints.get('new_recipe')?.Ingredients?.[0]?.Quantity).toBe(255);

    const beforeDelCount = store.entities.blueprints.get('new_recipe')!.Ingredients!.length;
    container.querySelectorAll('.rcp-ing-del-btn')[0]!.click();
    expect(store.entities.blueprints.get('new_recipe')!.Ingredients!.length).toBe(beforeDelCount - 1);

    // Crafting Raw JSON edit + Undo / Redo
    container.querySelector('#rcp-raw-json-btn')!.click();
    applyOpenRawJsonModal({
      Product: { Item: 'iron_plate', Quantity: 2 },
      Ingredients: [{ Item: 'copper_wire', Quantity: 3 }],
      Category: 'Items',
    });
    expect(store.entities.blueprints.get('new_recipe')?.Product?.Quantity).toBe(2);

    container.querySelector('#rcp-undo-btn')!.click();
    container.querySelector('#rcp-redo-btn')!.click();
    expect(store.entities.blueprints.get('new_recipe')?.Product?.Quantity).toBe(2);

    // Delete blueprint
    container.querySelector('#rcp-del-bp-btn')!.click();
    expect(store.entities.blueprints.has('new_recipe')).toBe(false);

    // --- Subtab 2: Processing ---
    container.querySelector('#rcp-tab-processing')!.click();
    container.querySelector('#rcp-new-machine-btn')!.click();
    expect(store.entities.machineRecipes.has('chemical_reactor')).toBe(true);

    // Duplicate machine type alert guard
    nextPrompt = 'chemical_reactor';
    container.querySelector('#rcp-new-machine-btn')!.click();
    expect(alerts.some((a) => a.includes('already exists'))).toBe(true);

    // Filter by machine type & add recipe
    setInputAndChange(container, '#rcp-machine-sel', 'chemical_reactor');
    container.querySelector('#rcp-new-proc-btn')!.click();
    expect(store.entities.machineRecipes.get('chemical_reactor')?.Recipes.length).toBe(1);

    // Duplicate processing recipe, filter search, select card
    container.querySelector('#rcp-dup-proc-btn')!.click();
    expect(store.entities.machineRecipes.get('chemical_reactor')?.Recipes.length).toBe(2);

    setInputAndChange(container, '#rcp-proc-search', 'iron', 'input');
    expect(container.querySelectorAll('.rcp-proc-card').length).toBe(2);
    container.querySelectorAll('.rcp-proc-card')[1]!.click();

    // Edit duration, ingredient item/pick/qty, product item/pick/qty
    setInputAndChange(container, '#rcp-proc-duration', '12.5');
    setInputAndChange(container, '#rcp-proc-ing-item', 'raw_uranium');
    setInputAndChange(container, '#rcp-proc-ing-qty', '5');
    setInputAndChange(container, '#rcp-proc-prod-item', 'refined_uranium');
    setInputAndChange(container, '#rcp-proc-prod-qty', '2');

    pickSpy.mockResolvedValueOnce('iron_plate');
    container.querySelector('#rcp-proc-ing-pick')!.click();
    await Promise.resolve();
    await Promise.resolve();

    pickSpy.mockResolvedValueOnce('copper_wire');
    container.querySelector('#rcp-proc-prod-pick')!.click();
    await Promise.resolve();
    await Promise.resolve();

    const editedProc = store.entities.machineRecipes.get('chemical_reactor')!.Recipes[1]!;
    expect(editedProc.DurationSec).toBe(12.5);
    expect(editedProc.Ingredient.Item).toBe('iron_plate');
    expect(editedProc.Ingredient.Quantity).toBe(5);
    expect(editedProc.Product.Item).toBe('copper_wire');
    expect(editedProc.Product.Quantity).toBe(2);

    // Processing Raw JSON edit & delete recipe
    container.querySelector('#rcp-raw-json-btn')!.click();
    applyOpenRawJsonModal({
      Type: 'chemical_reactor',
      Recipes: [
        {
          DurationSec: 8,
          Ingredient: { Item: 'iron_plate', Quantity: 1 },
          Product: { Item: 'copper_wire', Quantity: 4 },
        },
      ],
    });
    expect(store.entities.machineRecipes.get('chemical_reactor')?.Recipes.length).toBe(1);

    container.querySelector('#rcp-del-proc-btn')!.click();
    expect(store.entities.machineRecipes.get('chemical_reactor')?.Recipes.length).toBe(0);

    // --- Subtab 3: Categories ---
    container.querySelector('#rcp-tab-categories')!.click();
    container.querySelector('#rcp-new-cat-btn')!.click();
    container.querySelector('#rcp-new-cat-btn')!.click();
    const cats = store.entities.categories!.Categories;
    expect(cats.some((c) => c.Id === 'new_category')).toBe(true);
    expect(cats.some((c) => c.Id === 'new_category_2')).toBe(true);

    // Select 'new_category_2' and test duplicate ID guard vs valid rename
    const catCard = container.querySelectorAll('.rcp-cat-card').find((el) => el.dataset.id === 'new_category_2');
    catCard!.click();

    setInputAndChange(container, '#rcp-cat-id', 'new_category');
    expect(alerts.some((a) => a.includes('new_category'))).toBe(true);

    setInputAndChange(container, '#rcp-cat-id', 'logistics_tier');
    setInputAndChange(container, '#rcp-cat-name', 'Logistics Tier');
    setInputAndChange(container, '#rcp-cat-icon', 'iron_plate');
    setInputAndChange(container, '#rcp-cat-group', 'Items');
    setInputAndChange(container, '#rcp-cat-row', '2');

    const renamedCat = store.entities.categories!.Categories.find((c) => c.Id === 'logistics_tier');
    expect(renamedCat).toBeDefined();
    expect(renamedCat?.Name).toBe('Logistics Tier');
    expect(renamedCat?.Row).toBe(2);

    // Categories Raw JSON apply & delete category
    container.querySelector('#rcp-raw-json-btn')!.click();
    applyOpenRawJsonModal({
      Categories: [
        { Id: 'logistics_tier', Name: 'Logistics Updated', Icon: 'iron_plate', Group: 'Items', Row: 1 },
      ],
    });
    expect(store.entities.categories?.Categories[0]?.Name).toBe('Logistics Updated');

    container.querySelector('#rcp-del-cat-btn')!.click();
    expect(store.entities.categories?.Categories.length).toBe(0);

    panel.destroy();
  });

  it('PlayerPanel: covers spawn stats, excluded asteroids, starting inventory CRUD, resource CTAs & 3D skin selector, game modes & rules, and raw JSON', async () => {
    store.entities.items.set('medkit', { ID: 'medkit', Name: 'Medkit', Type: 'consumable' });
    store.entities.items.set('jetpack_cell', { ID: 'jetpack_cell', Name: 'Jetpack Cell', Type: 'item' });

    const container = createMockContainer();
    const panel = new PlayerPanel(asHtml(container), store, cb);
    panel.mount();

    // Unlinked resource CTA buttons (resolve + error paths)
    const linkSpy = vi
      .spyOn(store, 'linkInstallResourcesFolder')
      .mockResolvedValueOnce('Linked install resources')
      .mockRejectedValueOnce(new Error('Link denied'));
    const onlineSpy = vi
      .spyOn(store, 'loadOnlineResourcesPack')
      .mockResolvedValueOnce(12)
      .mockRejectedValueOnce(new Error('Mirror offline'));

    container.querySelector('#pl-link-resources-btn')!.click();
    await Promise.resolve();
    expect(linkSpy).toHaveBeenCalledTimes(1);
    expect(statuses).toContain('Linked install resources');

    container.querySelector('#pl-link-resources-btn')!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toContain('Link denied');

    container.querySelector('#pl-load-online-resources-btn')!.click();
    await Promise.resolve();
    expect(onlineSpy).toHaveBeenCalledWith('full');
    expect(statuses.some((s) => s.includes('12'))).toBe(true);

    container.querySelector('#pl-load-online-resources-btn')!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toContain('Mirror offline');

    // Spawn settings numeric & biome edits
    setInputAndChange(container, '#pl-health-in', '85');
    setInputAndChange(container, '#pl-power-in', '75');
    setInputAndChange(container, '#pl-oxygen-in', '90');
    setInputAndChange(container, '#pl-min-radius-in', '32');
    setInputAndChange(container, '#pl-min-dist-in', '100');
    setInputAndChange(container, '#pl-max-dist-in', '800');
    setInputAndChange(container, '#pl-biome-in', 'outer_ice_ring');

    const spawn = store.entities.player!.SpawnSettings;
    expect(spawn.HealthOnSpawn).toBe(85);
    expect(spawn.PowerOnSpawn).toBe(75);
    expect(spawn.OxygenOnSpawn).toBe(90);
    expect(spawn.MinAsteroidRadius).toBe(32);
    expect(spawn.MinDistanceFromCenter).toBe(100);
    expect(spawn.MaxDistanceFromCenter).toBe(800);
    expect(spawn.PreferredSpawnBiome).toBe('outer_ice_ring');

    // Excluded asteroids via button and Enter key, then delete
    const addExIn = container.querySelector('#pl-add-excluded-in')!;
    addExIn.value = 'radioactive_core';
    container.querySelector('#pl-add-excluded-btn')!.click();
    expect(store.entities.player!.SpawnSettings.ExcludedAsteroids).toContain('radioactive_core');

    const addExIn2 = container.querySelector('#pl-add-excluded-in')!;
    addExIn2.value = 'void_crystal';
    addExIn2.dispatchEvent({ type: 'keydown', key: 'Enter', target: addExIn2 });
    expect(store.entities.player!.SpawnSettings.ExcludedAsteroids).toEqual([
      'radioactive_core',
      'void_crystal',
    ]);

    container.querySelectorAll('.pl-del-excluded-btn')[0]!.click();
    expect(store.entities.player!.SpawnSettings.ExcludedAsteroids).toEqual(['void_crystal']);

    // Starting inventory: add, change, PutIn, SlotId, Count, reorder up/down, delete
    const pickSpy = vi.spyOn(ItemPickerModal, 'pick');
    pickSpy.mockResolvedValueOnce('medkit');
    container.querySelector('#pl-add-item-btn')!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(store.entities.player!.GiveItemsOnStart.some((i) => i.ID === 'medkit')).toBe(true);

    pickSpy.mockResolvedValueOnce('jetpack_cell');
    container.querySelectorAll('.pl-change-item-btn')[0]!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(store.entities.player!.GiveItemsOnStart[0]?.ID).toBe('jetpack_cell');

    const putInSel = container.querySelectorAll('.pl-putin-sel')[0]!;
    putInSel.value = 'hotbar';
    putInSel.dispatchEvent({ type: 'change', target: putInSel });
    expect(store.entities.player!.GiveItemsOnStart[0]?.PutIn).toBe('hotbar');

    const slotIn = container.querySelectorAll('.pl-slotid-in')[0]!;
    slotIn.value = '2';
    slotIn.dispatchEvent({ type: 'change', target: slotIn });
    expect(store.entities.player!.GiveItemsOnStart[0]?.SlotId).toBe(2);

    const countIn = container.querySelectorAll('.pl-count-in')[0]!;
    countIn.value = '15';
    countIn.dispatchEvent({ type: 'change', target: countIn });
    expect(store.entities.player!.GiveItemsOnStart[0]?.Count).toBe(15);

    container.querySelectorAll('.pl-item-down-btn')[0]!.click();
    expect(store.entities.player!.GiveItemsOnStart[1]?.ID).toBe('jetpack_cell');
    container.querySelectorAll('.pl-item-up-btn')[1]!.click();
    expect(store.entities.player!.GiveItemsOnStart[0]?.ID).toBe('jetpack_cell');
    container.querySelectorAll('.pl-item-del-btn')[0]!.click();
    expect(store.entities.player!.GiveItemsOnStart.some((i) => i.ID === 'jetpack_cell')).toBe(false);

    // Spawn Raw JSON edit
    container.querySelector('#pl-raw-json-btn')!.click();
    applyOpenRawJsonModal({
      GiveItemsOnStart: [{ ID: 'medkit', Count: 5, PutIn: 'inventory', SlotId: 0 }],
      SpawnSettings: {
        PreferredSpawnBiome: 'belt_alpha',
        MinDistanceFromCenter: 10,
        MaxDistanceFromCenter: 200,
        MinAsteroidRadius: 20,
        ExcludedAsteroids: [],
        HealthOnSpawn: 95,
        PowerOnSpawn: 100,
        OxygenOnSpawn: 100,
      },
    });
    expect(store.entities.player?.SpawnSettings.HealthOnSpawn).toBe(95);

    // Link synthetic Astronaut model + 2 skins and verify skin selector & turntable toggle
    const astroObjBytes = new TextEncoder().encode(makeCubeObjText());
    const whiteSkin = makeSolidPng(240, 240, 245);
    const orangeSkin = makeSolidPng(217, 130, 43);
    vi.spyOn(store, 'listInstallResources').mockImplementation((prefix?: string) => {
      if (prefix === 'Resources/Models/Player/') return ['Resources/Models/Player/Astronaut_Body_Fly.obj'];
      if (prefix === 'Resources/Textures/Skins/') {
        return ['Resources/Textures/Skins/Astronaut_White.png', 'Resources/Textures/Skins/Astronaut_Orange.png'];
      }
      return [];
    });
    vi.spyOn(store, 'getInstallResourceBytes').mockImplementation((path: string) => {
      if (path.endsWith('.obj')) return astroObjBytes;
      if (path.includes('Orange')) return orangeSkin;
      if (path.includes('White')) return whiteSkin;
      return null;
    });
    panel.render();

    const skinSelect = container.querySelector('#pl-skin-select');
    expect(skinSelect).toBeTruthy();
    skinSelect!.value = 'Resources/Textures/Skins/Astronaut_Orange.png';
    skinSelect!.dispatchEvent({ type: 'change', target: skinSelect! });
    expect(panel.getPreview()?.activeSkinPath).toBe('Resources/Textures/Skins/Astronaut_Orange.png');

    const turntableChk = container.querySelector('#pl-turntable-chk')!;
    turntableChk.checked = false;
    turntableChk.dispatchEvent({ type: 'change', target: turntableChk });

    // --- Subtab 2: Game Modes ---
    container.querySelector('#pl-tab-modes')!.click();
    container.querySelector('#pl-new-mode-btn')!.click();
    const newModeIdx = store.entities.gameModes.length - 1;
    expect(store.entities.gameModes[newModeIdx]?.Key).toBe('custom_3');

    // Edit custom mode properties & rules
    setInputAndChange(container, '#pl-mode-id', '7');
    setInputAndChange(container, '#pl-mode-key', 'hardcore_survival');
    setInputAndChange(container, '#pl-mode-name', 'Hardcore Survival');
    setInputAndChange(container, '#pl-mode-base', 'spectator');
    setInputAndChange(container, '#pl-mode-tag', 'hc');
    setInputAndChange(container, '#pl-mode-color-picker', '#aa3322', 'input');
    setInputAndChange(container, '#pl-mode-color-text', '#bb4433');
    setInputAndChange(container, '#pl-hotbar-slots', '12');
    setInputAndChange(container, '#pl-hotbar-rows', '2');

    const ruleChks = container.querySelectorAll('.pl-rule-chk');
    expect(ruleChks.length).toBeGreaterThan(10);
    const needOxy = ruleChks.find((el) => el.dataset.rule === 'NeedOxygen')!;
    const prevOxy = needOxy.checked;
    needOxy.checked = !prevOxy;
    needOxy.dispatchEvent({ type: 'change', target: needOxy });

    const editedMode = store.entities.gameModes[newModeIdx]!;
    expect(editedMode.Id).toBe(7);
    expect(editedMode.Key).toBe('hardcore_survival');
    expect(editedMode.Tag).toBe('HC');
    expect(editedMode.TagColor).toBe('#bb4433');
    expect(editedMode.Rules.HotbarSlots).toBe(12);
    expect(editedMode.Rules.HotbarRows).toBe(2);
    expect(editedMode.Rules.NeedOxygen).toBe(!prevOxy);

    // Game Mode Raw JSON edit, duplicate, select card, and delete custom mode
    container.querySelector('#pl-raw-json-btn')!.click();
    applyOpenRawJsonModal({
      ...editedMode,
      Name: 'Hardcore V2',
    });
    expect(store.entities.gameModes[newModeIdx]?.Name).toBe('Hardcore V2');

    container.querySelector('#pl-dup-mode-btn')!.click();
    expect(store.entities.gameModes.some((m) => m.Key === 'hardcore_survival_copy')).toBe(true);

    container.querySelector('#pl-del-mode-btn')!.click();
    expect(store.entities.gameModes.some((m) => m.Key === 'hardcore_survival_copy')).toBe(false);

    container.querySelectorAll('.pl-mode-card')[0]!.click();
    panel.destroy();
  });

  it('TutorialsPanel: covers all 26 task types, tutorial/chapter/step CRUD & reordering, live token preview, rewards, undo/redo, and raw JSON', async () => {
    store.entities.items.set('iron_plate', { ID: 'iron_plate', Name: 'Iron Plate', Type: 'item' });
    store.entities.items.set('repair_kit', { ID: 'repair_kit', Name: 'Repair Kit', Type: 'consumable' });

    // Exercise createDefaultTask for all 26 official task types + unknown fallback
    expect(ALL_26_TASK_TYPES.length).toBe(26);
    const allTasks = ALL_26_TASK_TYPES.map((t) => createDefaultTask(t));
    for (let i = 0; i < ALL_26_TASK_TYPES.length; i++) {
      expect(allTasks[i]?.Type).toBe(ALL_26_TASK_TYPES[i]);
    }
    const fallbackTask = createDefaultTask('custom_unknown_type');
    expect(fallbackTask.Type).toBeTruthy();

    const container = createMockContainer();
    const panel = new TutorialsPanel(asHtml(container), store, cb);
    panel.mount();

    // Create tutorial, duplicate, switch selector, delete duplicate
    container.querySelector('#tut-new-tutorial-btn')!.click();
    expect(store.entities.tutorials.has('new_tutorial_1')).toBe(true);

    container.querySelector('#tut-dup-btn')!.click();
    expect(store.entities.tutorials.has('new_tutorial_1_copy')).toBe(true);

    container.querySelector('#tut-delete-btn')!.click();
    expect(store.entities.tutorials.has('new_tutorial_1_copy')).toBe(false);

    const tutSelect = container.querySelector('#tut-select')!;
    tutSelect.value = 'new_tutorial_1';
    tutSelect.dispatchEvent({ type: 'change', target: tutSelect });

    // Add second chapter, move up/down, duplicate, delete extra chapter
    container.querySelector('#tut-add-chapter-btn')!.click();
    expect(store.entities.tutorials.get('new_tutorial_1')?.Chapters.length).toBe(2);

    container.querySelectorAll('.tut-ch-move-up')[1]!.click();
    expect(store.entities.tutorials.get('new_tutorial_1')?.Chapters[0]?.Id).toBe('chapter_2');
    container.querySelectorAll('.tut-ch-move-down')[0]!.click();
    expect(store.entities.tutorials.get('new_tutorial_1')?.Chapters[0]?.Id).toBe('ch_1');

    container.querySelectorAll('.tut-ch-dup')[0]!.click();
    expect(store.entities.tutorials.get('new_tutorial_1')?.Chapters.length).toBe(3);
    container.querySelectorAll('.tut-ch-del')[2]!.click();
    expect(store.entities.tutorials.get('new_tutorial_1')?.Chapters.length).toBe(2);

    // Click chapter header -> inspect & edit Chapter properties
    container.querySelectorAll('.tut-ch-header')[0]!.click();
    setInputAndChange(container, '#tut-ch-id-in', 'intro_chapter');
    setInputAndChange(container, '#tut-ch-title-in', 'Intro Flight');
    setInputAndChange(container, '#tut-ch-icon-in', 'pilot_badge');
    const chOptCb = container.querySelector('#tut-ch-optional-cb')!;
    chOptCb.checked = true;
    chOptCb.dispatchEvent({ type: 'change', target: chOptCb });

    const ch0 = store.entities.tutorials.get('new_tutorial_1')!.Chapters[0]!;
    expect(ch0.Id).toBe('intro_chapter');
    expect(ch0.Title).toBe('Intro Flight');
    expect(ch0.Optional).toBe(true);

    // Add step, move up/down, duplicate, delete extra step
    container.querySelectorAll('.tut-add-step-btn')[0]!.click();
    expect(ch0.Steps.length).toBe(2);

    const moveUpBtns = container.querySelectorAll('.tut-step-move-up').filter((b) => b.dataset.chindex === '0');
    moveUpBtns[1]!.click();
    const moveDownBtns = container.querySelectorAll('.tut-step-move-down').filter((b) => b.dataset.chindex === '0');
    moveDownBtns[0]!.click();

    const stepDupBtns = container.querySelectorAll('.tut-step-dup').filter((b) => b.dataset.chindex === '0');
    stepDupBtns[0]!.click();
    expect(ch0.Steps.length).toBe(3);

    const stepDelBtns = container.querySelectorAll('.tut-step-del').filter((b) => b.dataset.chindex === '0');
    stepDelBtns[2]!.click();
    expect(ch0.Steps.length).toBe(2);

    // Select step 0 -> populate all 26 task types so every renderTaskTypeInputs branch executes!
    ch0.Steps[0]!.Tasks = ALL_26_TASK_TYPES.map((t) => createDefaultTask(t));
    const stepNodes = container.querySelectorAll('.tut-step-node').filter((n) => n.dataset.chindex === '0');
    stepNodes[0]!.click();
    expect(container.querySelectorAll('.tut-task-card').length).toBe(26);

    // Edit step metadata, live token preview, and step rewards
    setInputAndChange(container, '#tut-step-id-in', 'step_alpha');
    setInputAndChange(container, '#tut-step-title-in', 'Use Ship Controls');
    setInputAndChange(container, '#tut-step-icon-in', 'ship_icon');
    const skipCb = container.querySelector('#tut-step-skippable-cb')!;
    skipCb.checked = true;
    skipCb.dispatchEvent({ type: 'change', target: skipCb });

    setInputAndChange(container, '#tut-step-hint-in', 'Craft {item:iron_plate} first.', 'input');
    setInputAndChange(container, '#tut-step-text-in', 'Press {key:use} to equip {item:repair_kit}.', 'input');
    expect(container.querySelector('#tut-token-preview-box')!.textContent).toContain('Repair Kit');

    setInputAndChange(container, '#tut-step-delay-in', '1.5');
    setInputAndChange(container, '#tut-step-read-sec-in', '3');
    setInputAndChange(container, '#tut-step-sound-in', 'Sounds/UI/ping.ogg');
    setInputAndChange(container, '#tut-step-reward-item-in', 'iron_plate');
    setInputAndChange(container, '#tut-step-reward-count-in', '4');
    expect(ch0.Steps[0]?.Reward?.[0]).toEqual({ Item: 'iron_plate', Count: 4 });

    const pickSpy = vi.spyOn(ItemPickerModal, 'pick').mockResolvedValueOnce('repair_kit');
    container.querySelector('#tut-step-reward-pick')!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(ch0.Steps[0]?.Reward?.[0]?.Item).toBe('repair_kit');

    // Add task via dropdown, edit label/optional/prop/checkbox/picker, remove task
    const taskDd = container.querySelector('#tut-add-task-dropdown')!;
    taskDd.value = 'toggle';
    container.querySelector('#tut-add-task-btn')!.click();
    expect(ch0.Steps[0]!.Tasks!.length).toBe(27);

    const taskLabels = container.querySelectorAll('.tut-task-label-in');
    taskLabels[0]!.value = 'Interact Prompt';
    taskLabels[0]!.dispatchEvent({ type: 'change', target: taskLabels[0]! });

    const taskOpts = container.querySelectorAll('.tut-task-optional-cb');
    taskOpts[0]!.checked = true;
    taskOpts[0]!.dispatchEvent({ type: 'change', target: taskOpts[0]! });

    const tprops = container.querySelectorAll('.tut-tprop-in');
    tprops[0]!.value = 'jump';
    tprops[0]!.dispatchEvent({ type: 'change', target: tprops[0]! });

    const numProp = tprops.find((el) => el.attributes['type'] === 'number');
    expect(numProp).toBeTruthy();
    numProp!.value = '7';
    numProp!.dispatchEvent({ type: 'change', target: numProp! });

    const tpropCb = container.querySelectorAll('.tut-tprop-cb')[0]!;
    tpropCb.checked = true;
    tpropCb.dispatchEvent({ type: 'change', target: tpropCb });

    pickSpy.mockResolvedValueOnce('iron_plate');
    const taskPickBtn = container.querySelectorAll('.tut-tprop-pick-btn')[0]!;
    taskPickBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    container.querySelectorAll('.tut-task-remove-btn')[0]!.click();
    expect(ch0.Steps[0]!.Tasks!.length).toBe(26);

    // Undo / Redo + Raw JSON
    container.querySelector('#tut-undo-btn')!.click();
    container.querySelector('#tut-redo-btn')!.click();

    container.querySelector('#tut-raw-json-btn')!.click();
    applyOpenRawJsonModal({
      ...store.entities.tutorials.get('new_tutorial_1')!,
      Name: 'Updated Flight Academy',
    });
    expect(store.entities.tutorials.get('new_tutorial_1')?.Name).toBe('Updated Flight Academy');

    panel.destroy();
  });

  it('DisassemblyPanel & LootPanel: covers item rules, global defaults, loot table CRUD, entry probabilities & clamping, simulator, undo/redo, and raw JSON', async () => {
    store.entities.items.set('steel_beam', { ID: 'steel_beam', Name: 'Steel Beam', Type: 'item' });
    store.entities.items.set('titanium_ingot', { ID: 'titanium_ingot', Name: 'Titanium Ingot', Type: 'item' });

    // --- DisassemblyPanel ---
    const disContainer = createMockContainer();
    const disPanel = new DisassemblyPanel(asHtml(disContainer), store, cb);
    disPanel.mount();

    disContainer.querySelector('#dis-add-item-btn')!.click();
    disContainer.querySelector('#dis-add-item-btn')!.click();
    expect(store.entities.disassemblyConfig?.Items?.length).toBeGreaterThanOrEqual(2);

    // Duplicate, move up/down, search, select card
    disContainer.querySelector('.dis-dup-btn')!.click();
    disContainer.querySelector('.dis-move-up-btn')!.click();
    disContainer.querySelector('.dis-move-down-btn')!.click();
    setInputAndChange(disContainer, '#dis-search-in', 'new_item', 'input');
    setInputAndChange(disContainer, '#dis-search-in', '', 'input');
    disContainer.querySelectorAll('.dis-item-card')[0]!.click();

    // Edit rule fields: disabled, ID, Pick, InputQuantity, ReturnPercent (number & clear), DurationSec (number & clear)
    const disCb = disContainer.querySelector('#dis-item-disabled-cb')!;
    disCb.checked = true;
    disCb.dispatchEvent({ type: 'change', target: disCb });

    setInputAndChange(disContainer, '#dis-item-id-in', 'steel_beam');
    const pickSpy = vi.spyOn(ItemPickerModal, 'pick').mockResolvedValueOnce('titanium_ingot');
    disContainer.querySelector('#dis-item-pick-btn')!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(store.entities.disassemblyItems.has('titanium_ingot')).toBe(true);

    setInputAndChange(disContainer, '#dis-item-quantity-in', '3');
    setInputAndChange(disContainer, '#dis-item-return-in', '75');
    expect(store.entities.disassemblyItems.get('titanium_ingot')?.ReturnPercent).toBe(75);
    setInputAndChange(disContainer, '#dis-item-return-in', '');
    expect(store.entities.disassemblyItems.get('titanium_ingot')?.ReturnPercent).toBeUndefined();

    setInputAndChange(disContainer, '#dis-item-duration-in', '4.5');
    expect(store.entities.disassemblyItems.get('titanium_ingot')?.DurationSec).toBe(4.5);
    setInputAndChange(disContainer, '#dis-item-duration-in', '');
    expect(store.entities.disassemblyItems.get('titanium_ingot')?.DurationSec).toBeUndefined();

    // Explicit return products: add, edit item, pick item, edit qty, delete
    disContainer.querySelector('#dis-add-product-btn')!.click();
    const prodIn = disContainer.querySelectorAll('.dis-prod-item-in')[0]!;
    prodIn.value = 'steel_beam';
    prodIn.dispatchEvent({ type: 'change', target: prodIn });

    pickSpy.mockResolvedValueOnce('steel_beam');
    disContainer.querySelectorAll('.dis-prod-pick-btn')[0]!.click();
    await Promise.resolve();
    await Promise.resolve();

    const prodQty = disContainer.querySelectorAll('.dis-prod-qty-in')[0]!;
    prodQty.value = '6';
    prodQty.dispatchEvent({ type: 'change', target: prodQty });
    expect(store.entities.disassemblyItems.get('titanium_ingot')?.Products?.[0]?.Quantity).toBe(6);

    disContainer.querySelectorAll('.dis-prod-del-btn')[0]!.click();
    expect(store.entities.disassemblyItems.get('titanium_ingot')?.Products).toBeUndefined();

    // Global Defaults subtab
    disContainer.querySelector('#dis-subtab-defaults')!.click();
    setInputAndChange(disContainer, '#dis-default-return-range', '65', 'input');
    disContainer.querySelector('#dis-default-return-range')!.dispatchEvent({
      type: 'change',
      target: disContainer.querySelector('#dis-default-return-range')!,
    });
    setInputAndChange(disContainer, '#dis-default-return-in', '80');
    setInputAndChange(disContainer, '#dis-default-duration-in', '6.5');
    expect(store.entities.disassemblyConfig?.DefaultReturnPercent).toBe(80);
    expect(store.entities.disassemblyConfig?.DefaultDurationSec).toBe(6.5);

    // Undo / Redo, Raw JSON, and delete item rule
    disContainer.querySelector('#dis-undo-btn')!.click();
    disContainer.querySelector('#dis-redo-btn')!.click();

    disContainer.querySelector('#dis-raw-json-btn')!.click();
    applyOpenRawJsonModal({
      DefaultReturnPercent: 60,
      DefaultDurationSec: 5,
      Items: [{ Item: 'steel_beam', InputQuantity: 1, ReturnPercent: 60 }],
    });
    expect(store.entities.disassemblyConfig?.DefaultReturnPercent).toBe(60);

    disContainer.querySelector('#dis-subtab-items')!.click();
    while (store.entities.disassemblyConfig?.Items && store.entities.disassemblyConfig.Items.length > 0) {
      disContainer.querySelector('.dis-delete-btn')!.click();
    }
    expect(store.entities.disassemblyConfig?.Items?.length).toBe(0);
    disPanel.destroy();

    // --- LootPanel ---
    const lootContainer = createMockContainer();
    const lootPanel = new LootPanel(asHtml(lootContainer), store, cb);
    lootPanel.mount();

    lootContainer.querySelector('#lt-new-table-btn')!.click();
    expect(store.entities.lootTables.has('new_loot_table_1')).toBe(true);

    // Duplicate table, select card, rename table, search
    lootContainer.querySelectorAll('.lt-table-dup-btn')[0]!.click();
    const copyId = Array.from(store.entities.lootTables.keys()).find((k) => k.endsWith('_copy'))!;
    expect(copyId).toBeTruthy();

    const origCard = lootContainer
      .querySelectorAll('.lt-table-card')
      .find((c) => c.dataset.id === 'new_loot_table_1');
    origCard!.click();

    const renameIn = lootContainer.querySelector('#lt-table-id-in')!;
    renameIn.value = 'pirate_crate';
    lootContainer.querySelector('#lt-table-rename-btn')!.click();
    expect(store.entities.lootTables.has('pirate_crate')).toBe(true);

    setInputAndChange(lootContainer, '#lt-search-in', 'pirate', 'input');
    setInputAndChange(lootContainer, '#lt-search-in', '', 'input');

    // Add entry, reorder up/down, edit ID, pick item, probability range/num, min/max count clamping
    lootContainer.querySelector('#lt-add-entry-btn')!.click();
    expect(store.entities.lootTables.get('pirate_crate')?.length).toBe(2);

    lootContainer.querySelectorAll('.lt-entry-up-btn')[1]!.click();
    lootContainer.querySelectorAll('.lt-entry-down-btn')[0]!.click();
    lootContainer.querySelectorAll('.lt-entry-row')[0]!.click();

    const entryIdIn = lootContainer.querySelectorAll('.lt-entry-id-in')[0]!;
    entryIdIn.value = 'steel_beam';
    entryIdIn.dispatchEvent({ type: 'change', target: entryIdIn });

    pickSpy.mockResolvedValueOnce('titanium_ingot');
    lootContainer.querySelectorAll('.lt-entry-pick-btn')[0]!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(store.entities.lootTables.get('pirate_crate')?.[0]?.ID).toBe('titanium_ingot');

    const probRange = lootContainer.querySelectorAll('.lt-entry-prob-range')[0]!;
    probRange.value = '85';
    probRange.dispatchEvent({ type: 'input', target: probRange });
    probRange.dispatchEvent({ type: 'change', target: probRange });

    const probNum = lootContainer.querySelectorAll('.lt-entry-prob-num')[0]!;
    probNum.value = '100';
    probNum.dispatchEvent({ type: 'change', target: probNum });
    expect(store.entities.lootTables.get('pirate_crate')?.[0]?.Probability).toBe(100);

    // Min > Max clamping & Max < Min clamping
    const minIn = lootContainer.querySelectorAll('.lt-entry-min-in')[0]!;
    minIn.value = '8';
    minIn.dispatchEvent({ type: 'change', target: minIn });
    expect(store.entities.lootTables.get('pirate_crate')?.[0]?.MaxCount).toBe(8);

    const maxIn = lootContainer.querySelectorAll('.lt-entry-max-in')[0]!;
    maxIn.value = '3';
    maxIn.dispatchEvent({ type: 'change', target: maxIn });
    expect(store.entities.lootTables.get('pirate_crate')?.[0]?.MaxCount).toBe(8);

    // Simulator: seed, random seed, trials select, single roll, multi-trial Monte Carlo
    setInputAndChange(lootContainer, '#lt-sim-seed-in', '42');
    lootContainer.querySelector('#lt-sim-random-seed-btn')!.click();
    setInputAndChange(lootContainer, '#lt-sim-trials-select', '50');
    lootContainer.querySelector('#lt-sim-roll-btn')!.click();
    lootContainer.querySelector('#lt-sim-multitrial-btn')!.click();
    expect(lootContainer.querySelector('#lt-sim-summary-table')).toBeTruthy();

    // Remove entry, Undo / Redo, Raw JSON, and delete table
    lootContainer.querySelectorAll('.lt-entry-remove-btn')[1]!.click();
    expect(store.entities.lootTables.get('pirate_crate')?.length).toBe(1);

    lootContainer.querySelector('#lt-undo-btn')!.click();
    lootContainer.querySelector('#lt-redo-btn')!.click();

    lootContainer.querySelector('#lt-raw-json-btn')!.click();
    applyOpenRawJsonModal([{ ID: 'steel_beam', Probability: 75, MinCount: 2, MaxCount: 4 }]);
    expect(store.entities.lootTables.get('pirate_crate')?.[0]?.Probability).toBe(75);

    const delCopyBtn = lootContainer
      .querySelectorAll('.lt-table-del-btn')
      .find((b) => b.dataset.id === copyId);
    delCopyBtn!.click();
    expect(store.entities.lootTables.has(copyId)).toBe(false);

    lootPanel.destroy();
  });

  it('SoundsPanel, AtlasesPanel, TexturePackPanel & AllFilesPanel: covers audio playback/install refs, atlas hit-testing & async >=32 recompile, pack overrides, and file tree/editor', async () => {
    // --- 1. SoundsPanel ---
    const playedUrls: string[] = [];
    let pausedCount = 0;
    class FakeAudio {
      public src = '';
      public volume = 1;
      public currentTime = 0;
      public play(): Promise<void> {
        playedUrls.push(this.src);
        return Promise.resolve();
      }
      public pause(): void {
        pausedCount++;
      }
    }
    vi.stubGlobal('Audio', FakeAudio);
    const winRef = (globalThis as unknown as { window?: { Audio?: unknown } }).window;
    if (winRef) {
      winRef.Audio = FakeAudio;
    }
    const copiedKeys: string[] = [];
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: (t: string) => {
          copiedKeys.push(t);
          return Promise.resolve();
        },
      },
    });

    store.setSoundFile('Sounds/UI/click.wav', new Uint8Array([82, 73, 70, 70]));
    store.setSoundFile('Sounds/Weapons/laser.mp3', new Uint8Array([73, 68, 51, 4]));

    const sndContainer = createMockContainer();
    const sndPanel = new SoundsPanel(asHtml(sndContainer), store, cb);
    sndPanel.mount();

    // Unlinked resource buttons on SoundsPanel
    vi.spyOn(store, 'linkInstallResourcesFolder').mockResolvedValueOnce('Linked audio folder');
    vi.spyOn(store, 'loadOnlineResourcesPack').mockResolvedValueOnce(6);
    sndContainer.querySelector('#snd-link-resources-btn')?.click();
    await Promise.resolve();
    sndContainer.querySelector('#snd-load-online-resources-btn')?.click();
    await Promise.resolve();

    // Now provide read-only install audio and re-render
    vi.spyOn(store, 'listInstallResources').mockImplementation((prefix?: string) => {
      if (prefix === 'Resources/Audio/') return ['Resources/Audio/UI/install_beep.ogg'];
      if (prefix === 'Resources/Textures/') return ['Resources/Textures/UI/hud_reticle.png'];
      return [];
    });
    const pngBytes = makeSolidPng(60, 140, 220);
    vi.spyOn(store, 'getInstallResourceBytes').mockImplementation((path: string) => {
      if (path.startsWith('Resources/Audio/')) return new Uint8Array([79, 103, 103, 83]);
      if (path.startsWith('Resources/Textures/')) return pngBytes;
      return null;
    });
    sndPanel.render();

    // Category click, file click (plays audio), pause, play, volume, copy key, stop
    const uiCat = sndContainer.querySelectorAll('.snd-cat-item').find((c) => c.dataset.cat === 'UI');
    uiCat?.click();
    const allCat = sndContainer.querySelectorAll('.snd-cat-item').find((c) => c.dataset.cat === 'All');
    allCat?.click();

    const fileRows = sndContainer.querySelectorAll('.snd-file-item');
    expect(fileRows.length).toBeGreaterThanOrEqual(3);
    fileRows[0]!.click();
    expect(playedUrls.length).toBeGreaterThanOrEqual(1);

    setInputAndChange(sndContainer, '#snd-volume-slider', '45', 'input');
    sndContainer.querySelector('#snd-pause-btn')!.click();
    expect(pausedCount).toBeGreaterThanOrEqual(1);
    sndContainer.querySelector('#snd-play-btn')!.click();
    sndContainer.querySelector('#snd-copy-key-btn')!.click();
    expect(copiedKeys.length).toBe(1);
    sndContainer.querySelector('#snd-stop-btn')!.click();
    sndPanel.destroy();

    // --- 2. AtlasesPanel (sync + async >= 32 tiles + canvas hover/click) ---
    for (let i = 0; i < 34; i++) {
      store.entities.blockTextures.set(`tile_blk_${i}`, makeSolidPng(20 + i, 80, 120));
    }
    store.entities.emissionTextures.set('tile_blk_0_emission', makeSolidPng(255, 120, 0));
    store.entities.itemSprites.set('plasma_coil', makeSolidPng(80, 200, 160));

    const atlContainer = createMockContainer();
    const atlPanel = new AtlasesPanel(asHtml(atlContainer), store, cb);
    atlPanel.mount();

    // Switch across all 4 targets
    for (const tab of atlContainer.querySelectorAll('.atl-target-tab')) {
      tab.click();
    }
    atlContainer.querySelectorAll('.atl-target-tab')[0]!.click();

    // Zoom, Fit, Grid toggle, Search, Tile list click, Canvas mousemove & click
    setInputAndChange(atlContainer, '#atl-zoom-slider', '200', 'input');
    atlContainer.querySelector('#atl-fit-btn')!.click();
    const gridToggle = atlContainer.querySelector('#atl-grid-toggle')!;
    gridToggle.checked = false;
    gridToggle.dispatchEvent({ type: 'change', target: gridToggle });

    setInputAndChange(atlContainer, '#atl-search-input', 'tile_blk_1', 'input');
    expect(atlContainer.querySelectorAll('.atl-tile-item').length).toBeGreaterThan(0);
    setInputAndChange(atlContainer, '#atl-search-input', '', 'input');

    atlContainer.querySelectorAll('.atl-tile-item')[0]!.click();
    const atlCanvas = atlContainer.querySelector('#atl-canvas')!;
    atlCanvas.dispatchEvent({ type: 'mousemove', offsetX: 2, offsetY: 2, target: atlCanvas });
    atlCanvas.dispatchEvent({ type: 'click', offsetX: 2, offsetY: 2, target: atlCanvas });

    // Trigger >= 32 tiles async recompile
    await atlPanel.recompileAllAsync();
    atlContainer.querySelector('#atl-recompile-btn')!.click();
    await new Promise((r) => setTimeout(r, 30));
    atlPanel.destroy();

    // --- 3. TexturePackPanel ---
    const tpContainer = createMockContainer();
    const tpPanel = new TexturePackPanel(asHtml(tpContainer), store, cb);
    tpPanel.mount();

    // Category filters & search
    for (const btn of tpContainer.querySelectorAll('.tp-cat-filter-btn')) {
      btn.click();
    }
    // Now on 'InstallRef' -> click 'Create Override'
    const createOvrBtn = tpContainer.querySelector('.tp-btn-create-override');
    expect(createOvrBtn).toBeTruthy();
    createOvrBtn!.click();
    expect(store.entities.packOverrides.has('UI/hud_reticle.png')).toBe(true);

    // Switch back to 'All', copy to pack & remove from pack
    tpContainer.querySelectorAll('.tp-cat-filter-btn')[0]!.click();
    setInputAndChange(tpContainer, '#tp-tex-search', 'tile_blk_0', 'input');
    tpContainer.querySelector('.tp-btn-copy')?.click();
    tpContainer.querySelector('.tp-btn-remove')?.click();
    setInputAndChange(tpContainer, '#tp-tex-search', '', 'input');

    // Subtab 'pack' metadata inputs + raw JSON
    tpContainer.querySelectorAll('.tp-subtab-btn').find((b) => b.dataset.subtab === 'pack')!.click();
    setInputAndChange(tpContainer, '#tp-pack-id', 'hd_carbon_pack', 'input');
    setInputAndChange(tpContainer, '#tp-pack-name', 'HD Carbon Pack', 'input');
    setInputAndChange(tpContainer, '#tp-pack-version', '1.2.0', 'input');
    setInputAndChange(tpContainer, '#tp-pack-author', 'olekkut', 'input');
    setInputAndChange(tpContainer, '#tp-pack-desc', 'Clean-room pack test', 'input');
    expect(store.entities.packConfig?.Author).toBe('olekkut');

    tpContainer.querySelector('#tp-raw-json-btn')!.click();
    applyOpenRawJsonModal({
      Id: 'hd_carbon_pack',
      Name: 'HD Carbon Pack V2',
      Version: '1.3.0',
      Author: 'olekkut',
      Description: 'Updated via raw JSON',
    });
    expect(store.entities.packConfig?.Version).toBe('1.3.0');

    // Subtab 'atlases' composite targets, zoom, fit, search, tile click, canvas hover, async recompile
    tpContainer.querySelectorAll('.tp-subtab-btn').find((b) => b.dataset.subtab === 'atlases')!.click();
    for (const btn of tpContainer.querySelectorAll('.tp-atlas-target-btn')) {
      btn.click();
    }
    tpContainer.querySelectorAll('.tp-atlas-target-btn')[0]!.click();
    setInputAndChange(tpContainer, '#tp-zoom-slider', '150', 'input');
    tpContainer.querySelector('#tp-fit-btn')!.click();
    setInputAndChange(tpContainer, '#tp-atlas-search', 'tile_blk_0', 'input');
    tpContainer.querySelectorAll('.tp-tile-item')[0]?.click();
    const tpCanvas = tpContainer.querySelector('#tp-atlas-canvas')!;
    tpCanvas.dispatchEvent({ type: 'mousemove', offsetX: 2, offsetY: 2, target: tpCanvas });
    await tpPanel.recompileCompositeAtlasesAsync();
    tpPanel.destroy();

    // --- 4. AllFilesPanel ---
    const proj = createPresetProject();
    proj.meta.blockId = 'test_hull';
    proj.meta.name = 'Test Hull';
    store.workspace.projects.push(proj);
    store.setRawFile('Textures/Blocks/preview.png', pngBytes, { markDirty: false });
    store.setRawFile('Docs/article.wikitext', new TextEncoder().encode('== Heading ==\nBody'), { markDirty: false });
    store.setRawFile('Data/blob.bin', new Uint8Array([1, 2, 3, 4]), { markDirty: false });
    store.setRawFile('Models/Blocks/custom_mesh.obj', new TextEncoder().encode(makeCubeObjText()), { markDirty: false });

    const filContainer = createMockContainer();
    const filPanel = new AllFilesPanel(asHtml(filContainer), store, cb);
    filPanel.mount();

    // Invalid file path guard
    const newPathIn = filContainer.querySelector('#fil-new-path')!;
    newPathIn.value = '../escape.json';
    filContainer.querySelector('#fil-create-btn')!.click();
    expect(errors.length).toBeGreaterThan(0);

    // Valid new JSON file creation, invalid JSON save error, valid JSON save, and delete
    const newPathIn2 = filContainer.querySelector('#fil-new-path')!;
    newPathIn2.value = 'Custom/settings.json';
    filContainer.querySelector('#fil-create-btn')!.click();
    expect(store.entities.rawFiles.has('Custom/settings.json')).toBe(true);

    filContainer.querySelector('#fil-raw-toggle')!.click();
    const errCountBefore = errors.length;
    const editor = filContainer.querySelector('#fil-text-editor')!;
    editor.value = '{ malformed json ';
    filContainer.querySelector('#fil-save-text-btn')!.click();
    expect(errors.length).toBeGreaterThan(errCountBefore);

    editor.value = '{\n  "ok": true\n}';
    filContainer.querySelector('#fil-save-text-btn')!.click();
    filContainer.querySelector('#fil-delete-btn')!.click();
    expect(store.entities.rawFiles.has('Custom/settings.json')).toBe(false);

    // Inspect .obj (3D stub + wireframe + toggle raw), .png, .wav, .wikitext, .bin, and config.json save
    for (const targetPath of [
      'Models/Blocks/custom_mesh.obj',
      'Textures/Blocks/preview.png',
      'Sounds/UI/click.wav',
      'Docs/article.wikitext',
      'Data/blob.bin',
      'config.json',
    ]) {
      const node = filContainer.querySelectorAll('.fil-tree-file').find((n) => n.dataset.path === targetPath);
      expect(node, `Expected tree node for ${targetPath}`).toBeTruthy();
      node!.click();
      if (targetPath.endsWith('.obj')) {
        expect(filContainer.querySelector('.obj-preview-stub')).toBeTruthy();
        const wireCb = filContainer.querySelector('#fil-obj-wire-toggle')!;
        wireCb.checked = true;
        wireCb.dispatchEvent({ type: 'change', target: wireCb });
        filContainer.querySelector('#fil-raw-toggle')!.click();
        expect(filContainer.querySelector('#fil-text-editor')).toBeTruthy();
      }
    }

    // Now on config.json -> raw toggle & save updated ModName
    filContainer.querySelector('#fil-raw-toggle')!.click();
    const cfgEditor = filContainer.querySelector('#fil-text-editor')!;
    cfgEditor.value = JSON.stringify({ ModId: 'test_mod', ModName: 'Edited Via AllFiles', Version: '0.2.0' }, null, 2);
    filContainer.querySelector('#fil-save-text-btn')!.click();
    expect(store.workspace.modName).toBe('Edited Via AllFiles');

    // hubHidden === '1' skips render cleanly
    filContainer.dataset.hubHidden = '1';
    store.notify('meta');
    filPanel.destroy();
  });
});
