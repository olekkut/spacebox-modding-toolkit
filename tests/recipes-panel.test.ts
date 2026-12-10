import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { RecipesPanel } from '../src/ui/panels/recipes-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { BlueprintJSON, MachineRecipeCatalog, CraftingCategories } from '../src/core/recipes';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('RecipesPanel Component Unit Tests', () => {
  let cleanupDom: () => void;
  let container: MockElement;
  let store: StudioStore;
  let lastStatus = '';
  let lastError = '';

  const cb: ModHubCallbacks = {
    onStatus: (msg) => { lastStatus = msg; },
    onError: (msg) => { lastError = msg; },
    onOpenInStudio: () => {},
    onOpenInShips: () => {},
  };

  beforeEach(() => {
    cleanupDom = installMockDom();
    container = (globalThis as any).document.createElement('div');
    store = new StudioStore();

    // Seed blueprints
    const ironCrateBp: BlueprintJSON = {
      Product: { Item: 'basic_iron_crate', Quantity: 1 },
      Ingredients: [
        { Item: 'iron_plate', Quantity: 4 },
        { Item: '$power', Quantity: 10 },
      ],
      Category: 'Blocks',
    };
    store.entities.blueprints.set('basic_iron_crate', ironCrateBp);

    // Seed machine recipes
    const furnaceCat: MachineRecipeCatalog = {
      Type: 'furnace',
      Recipes: [
        {
          DurationSec: 4.5,
          Ingredient: { Item: 'iron_ore', Quantity: 1 },
          Product: { Item: 'iron_ingot', Quantity: 1 },
        },
      ],
    };
    store.entities.machineRecipes.set('furnace', furnaceCat);

    // Seed crafting categories
    const categories: CraftingCategories = {
      Categories: [
        { Id: 'cat_building', Name: 'Building Blocks', Icon: 'block_icon', Row: 1, Group: 'Blocks' },
        { Id: 'cat_machinery', Name: 'Machinery', Icon: 'gear_icon', Row: 2, Group: 'Blocks' },
      ],
    };
    store.entities.categories = categories;

    lastStatus = '';
    lastError = '';
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('mounts RecipesPanel and verifies subtabs navigation', () => {
    const panel = new RecipesPanel(container as any, store, cb);
    panel.mount();

    expect(panel.getSubtab()).toBe('crafting');

    // Check DOM elements for crafting subtab
    const craftingBtn = container.querySelector<MockElement>('#rcp-tab-crafting');
    const processingBtn = container.querySelector<MockElement>('#rcp-tab-processing');
    const categoriesBtn = container.querySelector<MockElement>('#rcp-tab-categories');
    expect(craftingBtn).not.toBeNull();
    expect(processingBtn).not.toBeNull();
    expect(categoriesBtn).not.toBeNull();

    // Switch to Processing subtab
    processingBtn?.click();
    expect(panel.getSubtab()).toBe('processing');

    // Switch to Categories subtab
    categoriesBtn?.click();
    expect(panel.getSubtab()).toBe('categories');

    panel.destroy();
  });

  it('edits blueprint properties and handles ingredient management', () => {
    const panel = new RecipesPanel(container as any, store, cb);
    panel.mount();

    // Initially selected blueprint is basic_iron_crate
    const bp = store.entities.blueprints.get('basic_iron_crate');
    expect(bp).toBeDefined();
    expect(bp?.Ingredients).toHaveLength(2);

    // Add ingredient using #rcp-add-ing-btn
    const addIngBtn = container.querySelector<MockElement>('#rcp-add-ing-btn');
    expect(addIngBtn).not.toBeNull();
    addIngBtn?.click();

    expect(bp?.Ingredients.length).toBe(3);
    expect(store.dirty).toBe(true);

    panel.destroy();
  });

  it('manages machine processing recipes (adds and edits recipe)', () => {
    const panel = new RecipesPanel(container as any, store, cb);
    panel.mount();
    panel.setSubtab('processing');

    const furnaceCat = store.entities.machineRecipes.get('furnace');
    expect(furnaceCat).toBeDefined();
    const initialCount = furnaceCat!.Recipes.length;

    // Add new machine recipe using #rcp-new-proc-btn
    const addRecipeBtn = container.querySelector<MockElement>('#rcp-new-proc-btn');
    expect(addRecipeBtn).not.toBeNull();
    addRecipeBtn?.click();

    expect(furnaceCat!.Recipes.length).toBe(initialCount + 1);
    expect(store.dirty).toBe(true);

    panel.destroy();
  });

  it('manages categories layout (2-row layout preview and category editing)', () => {
    const panel = new RecipesPanel(container as any, store, cb);
    panel.mount();
    panel.setSubtab('categories');

    expect(store.entities.categories?.Categories).toHaveLength(2);

    // Add category button using #rcp-new-cat-btn
    const addCatBtn = container.querySelector<MockElement>('#rcp-new-cat-btn');
    expect(addCatBtn).not.toBeNull();
    addCatBtn?.click();

    expect(store.entities.categories?.Categories.length).toBe(3);
    expect(store.dirty).toBe(true);

    panel.destroy();
  });

  it('supports undo and redo for recipe modifications', () => {
    const panel = new RecipesPanel(container as any, store, cb);
    panel.mount();

    const initialBpCount = store.entities.blueprints.size;
    const newBpBtn = container.querySelector<MockElement>('#rcp-new-bp-btn');
    expect(newBpBtn).not.toBeNull();
    newBpBtn?.click();

    expect(store.entities.blueprints.size).toBe(initialBpCount + 1);

    // Undo
    expect(container.querySelector<MockElement>('#rcp-undo-btn')).toBeNull();
    store.undo();
    expect(store.entities.blueprints.size).toBe(initialBpCount);

    // Redo
    store.redo();
    expect(store.entities.blueprints.size).toBe(initialBpCount + 1);

    panel.destroy();
  });

  it('each tab is its own panel and keeps its selection across a tab switch', () => {
    store.entities.blueprints.set('second_bp', { Product: { Item: 'second_bp', Quantity: 1 }, Ingredients: [], Category: 'Blocks' });
    const panel = new RecipesPanel(container as any, store, cb);
    panel.mount();
    const pick = container.querySelectorAll<MockElement>('.rcp-bp-card').find((c) => c.dataset.id === 'second_bp')!;
    pick.click();
    const selected = () =>
      container.querySelectorAll<MockElement>('.rcp-bp-card').find((c) => /\bsel\b/.test(c.className))?.dataset.id;
    expect(selected()).toBe('second_bp');
    panel.setSubtab('categories');
    expect(container.querySelector('.rcp-bp-card')).toBeNull();
    expect(panel.entryActions().duplicate).toBeUndefined();
    panel.setSubtab('processing');
    expect(panel.entryActions().duplicate).toBeDefined();
    panel.setSubtab('crafting');
    expect(selected()).toBe('second_bp');
    panel.destroy();
  });
});
