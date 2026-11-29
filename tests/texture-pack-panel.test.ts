import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TexturePackPanel } from '../src/ui/panels/texture-pack-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { createPresetProject } from '../src/core/model-studio';

describe('TexturePackPanel Component Unit Tests', () => {
  let cleanupDom: () => void;
  let container: MockElement;
  let store: StudioStore;
  let lastStatus = '';
  let lastError = '';

  const cb: ModHubCallbacks = {
    onStatus: (msg) => {
      lastStatus = msg;
    },
    onError: (msg) => {
      lastError = msg;
    },
    onOpenInStudio: () => {},
    onOpenInShips: () => {},
  };

  beforeEach(() => {
    cleanupDom = installMockDom();
    container = (globalThis as any).document.createElement('div');
    store = new StudioStore();
    lastStatus = '';
    lastError = '';

    // Seed workspace
    store.workspace.modId = 'scifi_overhaul';
    store.workspace.modName = 'Sci-Fi Overhaul';
    store.workspace.version = '1.0.0';
    store.workspace.author = 'ModArtisan';
    store.workspace.description = 'Futuristic texture pack and blocks.';

    // Add block projects
    const proj1 = createPresetProject('furnace_core');
    proj1.meta.blockId = 'hull_iron';
    proj1.meta.name = 'Iron Hull Plating';
    proj1.texture.width = 32;
    proj1.texture.height = 32;
    proj1.texture.on = new Uint8Array(32 * 32 * 4);
    proj1.texture.on.fill(100);

    const proj2 = createPresetProject('hull_wedge');
    proj2.meta.blockId = 'hull_copper';
    proj2.meta.name = 'Copper Hull Plating';
    proj2.texture.width = 32;
    proj2.texture.height = 32;
    proj2.texture.on = new Uint8Array(32 * 32 * 4);
    proj2.texture.on.fill(150);

    store.workspace.projects = [proj1, proj2];

    // Add item
    store.entities.items.set('drill_mk1', {
      Id: 'drill_mk1',
      Name: 'Mining Drill MK1',
      Type: 'drill',
      MaxStack: 1,
    } as any);
    const drillSprite = new Uint8Array(16 * 16 * 4);
    drillSprite.fill(200);
    store.entities.itemSprites.set('drill_mk1', drillSprite);

    // Initial packConfig
    store.entities.packConfig = {
      Id: 'scifi_hd_pack',
      Name: 'Sci-Fi HD Texture Pack',
      Description: 'High resolution 64x64 replacement textures.',
      Author: 'ModArtisan',
      Version: '1.2.0',
    };
    store.entities.packOverrides = new Map<string, Uint8Array>();
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. Mounts TexturePackPanel and switches between 3 subtabs (textures, pack, atlases)', () => {
    const panel = new TexturePackPanel(container as any, store, cb);
    panel.mount();

    expect(panel.getSubtab()).toBe('textures');

    const tabTextures = container.querySelector<MockElement>('#tp-subtab-textures');
    const tabPack = container.querySelector<MockElement>('#tp-subtab-pack');
    const tabAtlases = container.querySelector<MockElement>('#tp-subtab-atlases');

    expect(tabTextures).toBeDefined();
    expect(tabPack).toBeDefined();
    expect(tabAtlases).toBeDefined();

    // Switch to 'pack'
    tabPack?.click();
    expect(panel.getSubtab()).toBe('pack');
    expect(container.querySelector<MockElement>('#tp-pack-id')).toBeDefined();

    // Switch to 'atlases'
    tabAtlases?.click();
    expect(panel.getSubtab()).toBe('atlases');
    expect(container.querySelector<MockElement>('#tp-atlas-canvas')).toBeDefined();

    // Switch back to 'textures'
    tabTextures?.click();
    expect(panel.getSubtab()).toBe('textures');
    expect(container.querySelector<MockElement>('#tp-tex-search')).toBeDefined();

    panel.destroy();
  });

  it('2. Metadata form fields population and input mutation with dirty tracking', () => {
    const panel = new TexturePackPanel(container as any, store, cb);
    panel.mount();
    panel.setSubtab('pack');

    const idInput = container.querySelector<MockElement>('#tp-pack-id');
    const nameInput = container.querySelector<MockElement>('#tp-pack-name');
    const versionInput = container.querySelector<MockElement>('#tp-pack-version');
    const authorInput = container.querySelector<MockElement>('#tp-pack-author');
    const descInput = container.querySelector<MockElement>('#tp-pack-desc');

    expect(idInput?.value).toBe('scifi_hd_pack');
    expect(nameInput?.value).toBe('Sci-Fi HD Texture Pack');
    expect(versionInput?.value).toBe('1.2.0');
    expect(authorInput?.value).toBe('ModArtisan');
    expect(descInput?.value).toBe('High resolution 64x64 replacement textures.');

    // Mutate Name
    if (nameInput) {
      nameInput.value = 'Sci-Fi Ultra 4K HD';
      nameInput.dispatchEvent({ type: 'input' } as any);
    }

    expect(store.entities.packConfig?.Name).toBe('Sci-Fi Ultra 4K HD');
    expect(store.isDirty()).toBe(true);
    expect(store.isDirty('pack.json')).toBe(true);

    // Mutate Version
    if (versionInput) {
      versionInput.value = '2.0.0';
      versionInput.dispatchEvent({ type: 'input' } as any);
    }
    expect(store.entities.packConfig?.Version).toBe('2.0.0');

    panel.destroy();
  });

  it('3. Dynamic parameters editor integration in pack subtab', () => {
    const panel = new TexturePackPanel(container as any, store, cb);
    panel.mount();
    panel.setSubtab('pack');

    const dynamicContainer = container.querySelector<MockElement>('#tp-dynamic-params-container');
    expect(dynamicContainer).toBeDefined();

    // Adding dynamic parameter via dynamicParamsEditor
    const addParamKeyInput = dynamicContainer?.querySelector<MockElement>('.dp-add-key-input');
    const addParamValInput = dynamicContainer?.querySelector<MockElement>('.dp-add-val-input');
    const addParamBtn = dynamicContainer?.querySelector<MockElement>('.dp-add-btn');

    if (addParamKeyInput && addParamValInput && addParamBtn) {
      addParamKeyInput.value = 'CustomEngineTarget';
      addParamValInput.value = 'spacebox_v0.1.5';
      addParamBtn.click();
      expect(store.entities.packConfig?.CustomEngineTarget).toBe('spacebox_v0.1.5');
    }

    panel.destroy();
  });

  it('4. Raw JSON editor toggle and apply updates store packConfig', () => {
    const panel = new TexturePackPanel(container as any, store, cb);
    panel.mount();

    const rawBtn = container.querySelector<MockElement>('#tp-raw-json-btn');
    expect(rawBtn).toBeDefined();
    rawBtn?.click();

    // Simulate modal applying valid JSON
    const modal = (panel as any).rawJsonModal;
    expect(modal).toBeDefined();

    const newConfig = {
      Id: 'overridden_id',
      Name: 'Overridden Pack',
      Version: '3.0.0',
      Author: 'SuperAuthor',
      Description: 'Applied via Raw JSON modal.',
    };

    modal.options.onApply(newConfig, JSON.stringify(newConfig));

    expect(store.entities.packConfig?.Id).toBe('overridden_id');
    expect(store.entities.packConfig?.Name).toBe('Overridden Pack');
    expect(store.entities.packConfig?.Version).toBe('3.0.0');

    panel.destroy();
  });

  it('5. Side-by-side override diff table rendering, status badges, and filtering', () => {
    // Seed one override in store
    store.entities.packOverrides.set('Blocks/hull_iron.png', new Uint8Array(64 * 64 * 4));

    const panel = new TexturePackPanel(container as any, store, cb);
    panel.mount();
    panel.setSubtab('textures');

    const rows = container.querySelectorAll<MockElement>('.tp-diff-row');
    expect(rows.length).toBe(3); // hull_iron, hull_copper, drill_mk1

    // Check hull_iron is OVERRIDDEN
    const hullIronRow = container.querySelector<MockElement>('.tp-diff-row[data-id="hull_iron"]');
    expect(hullIronRow).toBeDefined();
    const overriddenBadge = hullIronRow?.querySelector<MockElement>('.tp-badge-overridden');
    expect(overriddenBadge).toBeDefined();
    expect(overriddenBadge?.textContent).toBe('OVERRIDDEN');

    // Check hull_copper is DEFAULT
    const hullCopperRow = container.querySelector<MockElement>('.tp-diff-row[data-id="hull_copper"]');
    expect(hullCopperRow).toBeDefined();
    const defaultBadge = hullCopperRow?.querySelector<MockElement>('.tp-badge-default');
    expect(defaultBadge).toBeDefined();
    expect(defaultBadge?.textContent).toBe('DEFAULT');

    // Search filter
    const searchInput = container.querySelector<MockElement>('#tp-tex-search');
    if (searchInput) {
      searchInput.value = 'copper';
      searchInput.dispatchEvent({ type: 'input' } as any);
    }

    const filteredRows = container.querySelectorAll<MockElement>('.tp-diff-row');
    expect(filteredRows.length).toBe(1);
    expect(filteredRows[0]?.dataset.id).toBe('hull_copper');

    panel.destroy();
  });

  it('6. "Copy to Pack" and "Remove from Pack" button actions update store overrides', () => {
    const panel = new TexturePackPanel(container as any, store, cb);
    panel.mount();
    panel.setSubtab('textures');

    // Initially hull_copper is not overridden
    expect(store.entities.packOverrides.has('Blocks/hull_copper.png')).toBe(false);

    // Click "Copy to Pack" on hull_copper
    const copyCopperBtn = container.querySelector<MockElement>('.tp-btn-copy[data-id="hull_copper"]');
    expect(copyCopperBtn).toBeDefined();
    copyCopperBtn?.click();

    expect(store.entities.packOverrides.has('Blocks/hull_copper.png')).toBe(true);
    expect(lastStatus).toContain('hull_copper');

    // Diff row now has OVERRIDDEN badge
    const copperRow = container.querySelector<MockElement>('.tp-diff-row[data-id="hull_copper"]');
    expect(copperRow?.querySelector('.tp-badge-overridden')).toBeDefined();

    // Click "Remove from Pack" on hull_copper
    const removeCopperBtn = container.querySelector<MockElement>('.tp-btn-remove[data-id="hull_copper"]');
    expect(removeCopperBtn).toBeDefined();
    removeCopperBtn?.click();

    expect(store.entities.packOverrides.has('Blocks/hull_copper.png')).toBe(false);
    expect(lastStatus).toContain('Removed override');

    panel.destroy();
  });

  it('7. Dedicated composite atlas canvas viewer and interactive controls', () => {
    // Seed override
    store.entities.packOverrides.set('Blocks/hull_iron.png', new Uint8Array(64 * 64 * 4));

    const panel = new TexturePackPanel(container as any, store, cb);
    panel.mount();
    panel.setSubtab('atlases');

    const canvas = container.querySelector<MockElement>('#tp-atlas-canvas');
    expect(canvas).toBeDefined();

    // Zoom slider
    const zoomSlider = container.querySelector<MockElement>('#tp-zoom-slider');
    const zoomDisplay = container.querySelector<MockElement>('#tp-zoom-display');
    expect(zoomSlider).toBeDefined();
    expect(zoomDisplay).toBeDefined();

    if (zoomSlider) {
      zoomSlider.value = '150';
      zoomSlider.dispatchEvent({ type: 'input' } as any);
    }
    expect(zoomDisplay?.textContent).toBe('150%');

    // Fit view button
    const fitBtn = container.querySelector<MockElement>('#tp-fit-btn');
    fitBtn?.click();
    expect(zoomDisplay?.textContent).toBeDefined();

    // Target switcher to Items
    const itemsTargetBtn = container.querySelector<MockElement>('.tp-atlas-target-btn[data-target="Items"]');
    expect(itemsTargetBtn).toBeDefined();
    itemsTargetBtn?.click();

    const catalogItems = container.querySelectorAll<MockElement>('.tp-tile-item');
    expect(catalogItems.length).toBeGreaterThanOrEqual(1);

    // Recompile button
    const recompileBtn = container.querySelector<MockElement>('#tp-recompile-btn');
    expect(recompileBtn).toBeDefined();
    recompileBtn?.click();

    panel.destroy();
  });

  it('8. Clean lifecycle teardown on destroy()', () => {
    const panel = new TexturePackPanel(container as any, store, cb);
    panel.mount();

    expect(container.children.length).toBeGreaterThan(0);

    panel.destroy();

    expect(container.children.length).toBe(0);
  });
});
