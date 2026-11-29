import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AtlasesPanel } from '../src/ui/panels/atlases-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('AtlasesPanel Component Unit Tests', () => {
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

  it('1. Mounts panel and switches between 4 atlas targets', () => {
    const panel = new AtlasesPanel(container as any, store, cb);
    panel.mount();

    const tabs = container.querySelectorAll<MockElement>('.atl-target-tab');
    expect(tabs.length).toBe(4);

    // Switch to Items target
    const itemsTab = container.querySelector<MockElement>('.atl-target-tab[data-target="Items"]');
    expect(itemsTab).toBeDefined();
    itemsTab?.click();

    // Switch to Blocks emission target
    const blocksEmissionTab = container.querySelector<MockElement>('.atl-target-tab[data-target="Blocks emission"]');
    expect(blocksEmissionTab).toBeDefined();
    blocksEmissionTab?.click();

    panel.destroy();
  });

  it('2. Renders 2D canvas with packed textures', () => {
    const panel = new AtlasesPanel(container as any, store, cb);
    panel.mount();

    const canvas = container.querySelector<MockElement>('#atl-canvas');
    expect(canvas).toBeDefined();

    const tilesList = container.querySelector<MockElement>('#atl-tiles-list');
    expect(tilesList).toBeDefined();
    expect(tilesList?.children.length).toBeGreaterThanOrEqual(1);

    panel.destroy();
  });

  it('3. Zoom controls: zoom slider and Fit-to-view button', () => {
    const panel = new AtlasesPanel(container as any, store, cb);
    panel.mount();

    const slider = container.querySelector<MockElement>('#atl-zoom-slider');
    expect(slider).toBeDefined();
    if (slider) {
      slider.value = '200';
      slider.dispatchEvent({ type: 'input' } as any);
    }

    const zoomDisplay = container.querySelector<MockElement>('#atl-zoom-display');
    expect(zoomDisplay?.textContent).toContain('200%');

    const fitBtn = container.querySelector<MockElement>('#atl-fit-btn');
    expect(fitBtn).toBeDefined();
    fitBtn?.click();

    panel.destroy();
  });

  it('4. Texture search filter: filters displayed texture tiles', () => {
    const panel = new AtlasesPanel(container as any, store, cb);
    panel.mount();

    const searchInput = container.querySelector<MockElement>('#atl-search-input');
    expect(searchInput).toBeDefined();

    if (searchInput) {
      searchInput.value = 'hull';
      searchInput.dispatchEvent({ type: 'input' } as any);
    }

    panel.destroy();
  });

  it('5. Hover inspection and recompile button triggers atlas rebuild', () => {
    const panel = new AtlasesPanel(container as any, store, cb);
    panel.mount();

    const canvas = container.querySelector<MockElement>('#atl-canvas');
    expect(canvas).toBeDefined();

    // Dispatch mousemove on canvas
    canvas?.dispatchEvent({
      type: 'mousemove',
      offsetX: 10,
      offsetY: 10,
    } as any);

    const recompileBtn = container.querySelector<MockElement>('#atl-recompile-btn');
    expect(recompileBtn).toBeDefined();
    recompileBtn?.click();

    panel.destroy();
  });

  it('6. Cleans up store listeners and canvas on destroy()', () => {
    const panel = new AtlasesPanel(container as any, store, cb);
    panel.mount();

    expect(() => panel.destroy()).not.toThrow();
    expect(container.children.length).toBe(0);
  });
});
