import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GenerationPanel } from '../src/ui/panels/generation-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('GenerationPanel Component Unit Tests', () => {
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
    lastStatus = '';
    lastError = '';
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. Mounts panel and switches between 4 subtabs', () => {
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.asteroids.size).toBeGreaterThanOrEqual(1);

    // Initial subtab is asteroids
    const astSelect = container.querySelector<MockElement>('#gen-ast-select');
    expect(astSelect).toBeDefined();

    // Switch to biome map
    const tabMap = container.querySelector<MockElement>('#gen-tab-biome-map');
    tabMap?.click();
    const canvas = container.querySelector<MockElement>('#gen-biome-canvas');
    expect(canvas).toBeDefined();

    // Switch to biomes
    const tabBio = container.querySelector<MockElement>('#gen-tab-biomes');
    tabBio?.click();
    const bioSelect = container.querySelector<MockElement>('#gen-biome-select');
    expect(bioSelect).toBeDefined();

    // Switch to generator settings
    const tabSet = container.querySelector<MockElement>('#gen-tab-generator-settings');
    tabSet?.click();
    const minAstInput = container.querySelector<MockElement>('#gen-set-min-ast');
    expect(minAstInput).toBeDefined();

    panel.destroy();
  });

  it('2. Asteroids: manages layer ordering, adds/removes ore veins, displays calculated composition breakdown % card', () => {
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();

    // Check composition list
    const compList = container.querySelector<MockElement>('#gen-ast-composition-list');
    expect(compList).toBeDefined();
    expect(compList?.children.length).toBeGreaterThanOrEqual(1);

    // Add layer
    const addLayerBtn = container.querySelector<MockElement>('#gen-add-layer-btn');
    expect(addLayerBtn).toBeDefined();
    addLayerBtn?.click();

    const selectedAstId = Array.from(store.entities.asteroids.keys())[0]!;
    const ast = store.entities.asteroids.get(selectedAstId)!;
    expect(ast.Layers.length).toBeGreaterThanOrEqual(2);

    // Add vein to selected layer
    const addVeinBtn = container.querySelector<MockElement>('#gen-add-vein-btn');
    expect(addVeinBtn).toBeDefined();
    addVeinBtn?.click();

    const currentLayer = ast.Layers[ast.Layers.length - 1]!;
    expect(currentLayer.Veins?.length).toBeGreaterThanOrEqual(1);

    // Delete vein
    const delVeinBtn = container.querySelector<MockElement>('.gen-del-vein-btn');
    if (delVeinBtn) {
      delVeinBtn.click();
    }

    panel.destroy();
  });

  it('2b. Asteroids: Generate builds the asteroid with the game generator and lists real block counts', async () => {
    store.entities.asteroids.set('rocky', {
      Id: 'rocky', Name: 'Rocky', MinRadius: 8, MaxRadius: 8, DensityThreshold: 100, NoiseOctaves: 3, NoiseScale: 0.05,
      Shape: { Chance: 100 }, Layers: [{ Name: 'Rock', FillBlockID: 'light_rock', Ratio: 100, Veins: [] }],
    } as any);
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();
    (container.querySelector<MockElement>('#gen-ast-radius') as any).value = '8';
    container.querySelector<MockElement>('#gen-ast-radius')!.dispatchEvent({ type: 'input' } as any);
    container.querySelector<MockElement>('#gen-ast-generate-btn')!.click();
    await new Promise((r) => setTimeout(r, 50));
    const note = container.querySelector<MockElement>('#gen-ast-composition-note')!.textContent ?? '';
    expect(note).toMatch(/^[1-9][\d,]* blocks, radius 8$/);
    expect(container.querySelector<MockElement>('#gen-ast-shape')!.textContent).toMatch(/^Shape: /);
    expect(container.querySelector<MockElement>('#gen-ast-composition-list')!.children.length).toBeGreaterThanOrEqual(1);
    panel.destroy();
  });

  it('2c. Asteroids: the Seed input is visible, editable, and Enter regenerates with that seed', async () => {
    store.entities.asteroids.set('rocky', {
      Id: 'rocky', Name: 'Rocky', MinRadius: 6, MaxRadius: 6, DensityThreshold: 100, NoiseOctaves: 3, NoiseScale: 0.05,
      Shape: { Chance: 100 }, Layers: [{ Name: 'Rock', FillBlockID: 'light_rock', Ratio: 100, Veins: [] }],
    } as any);
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();
    const seed = container.querySelector<MockElement>('#gen-ast-seed-in') as any;
    expect(seed).toBeTruthy();
    const style = String(seed.attributes?.style ?? '');
    expect(style).not.toMatch(/display:\s*none|visibility:\s*hidden|width:\s*0(px)?;/);
    expect(style).toMatch(/width:\s*78px/);
    // Lives in the toolbar below the viewport, not in an overlay clipped by the preview pane.
    expect(container.querySelector<MockElement>('#gen-ast-toolbar')).toBeTruthy();
    seed.value = '424242';
    seed.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault() {} } as any);
    await new Promise((r) => setTimeout(r, 50));
    expect((panel as any).asteroidsTab.currentSeed).toBe(424242);
    expect(container.querySelector<MockElement>('#gen-ast-composition-note')!.textContent).toMatch(/blocks, radius 6$/);
    panel.destroy();
  });

  it('3. Biome Map: renders canvas visualizer and tests coordinate inspection', () => {
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();

    panel.setSubTab('biome_map');
    const canvas = container.querySelector<MockElement>('#gen-biome-canvas');
    expect(canvas).toBeDefined();

    // Simulate mousemove on canvas
    canvas?.dispatchEvent({
      type: 'mousemove',
      offsetX: 150,
      offsetY: 150,
    } as any);

    const coordsLabel = container.querySelector<MockElement>('#gen-biome-hover-coords');
    expect(coordsLabel).toBeDefined();

    panel.destroy();
  });

  it('3b. Biome Map: Build places asteroids, shows the count and a biome tooltip', () => {
    const g = globalThis as any;
    const raf = g.requestAnimationFrame;
    g.requestAnimationFrame = undefined; // build synchronously
    try {
      const panel = new GenerationPanel(container as any, store, cb);
      panel.mount();
      panel.setSubTab('biome_map');
      container.querySelector<MockElement>('#gen-map-build')!.click();
      const count = container.querySelector<MockElement>('#gen-map-count')!.textContent ?? '';
      expect(count).toMatch(/^\d+ asteroids, \d+-\d+ blocks from the world centre/);
      // The structure legend says how many asteroids each rule fits in the built sector.
      expect(container.querySelector<MockElement>('#gen-map-structures-legend')).toBeTruthy();
      container.querySelector<MockElement>('#gen-biome-canvas')!.dispatchEvent({ type: 'mousemove', offsetX: 10, offsetY: 10 } as any);
      expect(container.querySelector<MockElement>('#gen-biome-hover-coords')!.textContent).toMatch(/: x -?\d+, y -?\d+, z -?\d+$/);
      expect(lastStatus).toMatch(/Biome map built/);
      panel.destroy();
    } finally {
      g.requestAnimationFrame = raf;
    }
  });

  it('4. Biomes: edits spawn chances and distance ranges', () => {
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();

    panel.setSubTab('biomes');
    const bioId = Array.from(store.entities.biomes.keys())[0]!;
    const biome = store.entities.biomes.get(bioId)!;

    const spawnInput = container.querySelector<MockElement>('#gen-b-chance');
    expect(spawnInput).toBeDefined();
    if (spawnInput) {
      spawnInput.value = '180';
      spawnInput.dispatchEvent({ type: 'input' } as any);
    }
    expect(biome.SpawnChance).toBe(180);

    const minDistInput = container.querySelector<MockElement>('#gen-b-mindist');
    if (minDistInput) {
      minDistInput.value = '500';
      minDistInput.dispatchEvent({ type: 'input' } as any);
    }
    expect(biome.MinDistanceFromCenter).toBe(500);

    panel.destroy();
  });

  it('5. Generator settings: edits sector min/max and fallback biome', () => {
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();

    panel.setSubTab('generator_settings');
    const settings = store.entities.generatorSettings!;
    expect(settings).toBeDefined();

    const minAstInput = container.querySelector<MockElement>('#gen-set-min');
    if (minAstInput) {
      minAstInput.value = '15';
      minAstInput.dispatchEvent({ type: 'input' } as any);
    }
    expect(settings.MinAsteroidsInSector).toBe(15);

    const fallbackSelect = container.querySelector<MockElement>('#gen-set-fallback');
    expect(fallbackSelect).toBeDefined();

    panel.destroy();
  });

  it('6. Cleans up store listeners and components on destroy()', () => {
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();

    expect(() => panel.destroy()).not.toThrow();
    expect(container.children.length).toBe(0);
  });

  it('7. Structures subtab: switches via #gen-tab-structures, creates piece & pool, and cleans up on destroy()', () => {
    const panel = new GenerationPanel(container as unknown as HTMLElement, store, cb);
    panel.mount();

    container.querySelector<MockElement>('#gen-tab-structures')?.click();
    expect(container.querySelector('#gen-structures-root')).not.toBeNull();

    container.querySelector<MockElement>('#gen-str-new-piece')?.click();
    expect(container.querySelectorAll('.gen-str-row').length).toBe(1);
    expect(container.querySelector('#gen-str-valid-badge')?.textContent).toContain('Valid RLE');

    panel.destroy();
  });

  it('each tab is its own panel: the asteroid selection survives tab switches and list actions follow the tab', () => {
    const panel = new GenerationPanel(container as any, store, cb);
    panel.mount();
    panel.entryActions().new!.run(); // selects the new asteroid
    const asteroids = (panel as any).asteroidsTab;
    const picked = asteroids.domKey().split('|')[0];
    expect(store.entities.asteroids.has(picked)).toBe(true);
    panel.setSubTab('biome_map');
    expect(panel.entryActions()).toEqual({});
    expect(container.querySelector('#gen-ast-preview-container')).toBeNull();
    panel.setSubTab('biomes');
    expect(panel.entryActions().duplicate).toBeUndefined();
    expect(panel.entryActions().new).toBeDefined();
    panel.setSubTab('asteroids');
    expect(asteroids.domKey().split('|')[0]).toBe(picked);
    expect(panel.entryActions().duplicate!.enabled()).toBe(true);
    panel.destroy();
  });
});
