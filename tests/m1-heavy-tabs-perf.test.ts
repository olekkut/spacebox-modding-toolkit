import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { encode as encodePng } from 'fast-png';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { StudioStore } from '../src/ui/studio-store';
import { ModPackHubPanel } from '../src/ui/mod-hub-panel';
import type { ModHubCallbacks } from '../src/ui/mod-hub-types';
import { BlocksPanel } from '../src/ui/panels/blocks-panel';
import { AllFilesPanel } from '../src/ui/panels/all-files-panel';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { RecipesPanel } from '../src/ui/panels/recipes-panel';
import { AtlasesPanel } from '../src/ui/panels/atlases-panel';
import { GenerationPanel } from '../src/ui/panels/generation-panel';
import { mountGlobalProgressBar } from '../src/ui/components/progress-bar';
import { blockThumbCache } from '../src/ui/block-thumb-renderer';
import { globalProgress } from '../src/core/async-progress';
import { createPresetProject } from '../src/core/model-studio';

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

function createMockContainer(id?: string): MockElement {
  const doc = (globalThis as unknown as { document: { createElement: (tag: string) => MockElement; body: MockElement } }).document;
  const el = doc.createElement('div');
  if (id) el.id = id;
  doc.body.appendChild(el);
  return el;
}

function isMockVisible(el: MockElement | null | undefined): boolean {
  return Boolean(el && el.style.display !== 'none');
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

async function waitForProgressIdle(maxWaitMs = 4000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  while (globalProgress.activeTasks().length > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 12));
  }
  await new Promise((r) => setTimeout(r, 12));
}

function populateHeavyWorkspace(
  store: StudioStore,
  counts: { blocks: number; extraRawFiles: number; items?: number; blueprints?: number; extraTiles?: number },
): void {
  const baseTemplate = createPresetProject();
  const projects = [];
  for (let i = 0; i < counts.blocks; i++) {
    const p = JSON.parse(JSON.stringify(baseTemplate)) as ReturnType<typeof createPresetProject>;
    p.texture = {
      width: baseTemplate.texture.width,
      height: baseTemplate.texture.height,
      on: new Uint8Array(baseTemplate.texture.on),
      off: new Uint8Array(baseTemplate.texture.off),
      em: new Uint8Array(baseTemplate.texture.em),
    };
    const suffix = String(i).padStart(3, '0');
    p.meta.blockId = `synth_hull_${suffix}`;
    p.meta.name = `Synth Hull ${suffix}`;
    p.meta.texName = `synth_hull_${suffix}_tex`;
    p.meta.modelName = `synth_hull_${suffix}`;
    projects.push(p);
  }
  store.workspace.projects = projects;
  store.selectBlock(0);

  const enc = new TextEncoder();
  for (let i = 0; i < counts.extraRawFiles; i++) {
    const suffix = String(i).padStart(3, '0');
    store.entities.rawFiles.set(
      `Data/Tables/table_${suffix}.json`,
      enc.encode(JSON.stringify({ id: `table_${suffix}`, index: i })),
    );
  }

  const itemCount = counts.items ?? 0;
  for (let i = 0; i < itemCount; i++) {
    const suffix = String(i).padStart(3, '0');
    const id = `synth_item_${suffix}`;
    store.entities.items.set(id, {
      ID: id,
      Name: `Synth Item ${suffix}`,
      Category: i % 2 === 0 ? 'Materials' : 'Components',
      Type: 'item',
      MaxStack: 99,
    });
    store.entities.itemOrder.push(id);
  }

  const bpCount = counts.blueprints ?? 0;
  for (let i = 0; i < bpCount; i++) {
    const suffix = String(i).padStart(3, '0');
    const targetBlock = projects[i % projects.length]?.meta.blockId ?? `synth_hull_${suffix}`;
    const bpId = `bp_${suffix}`;
    store.entities.blueprints.set(bpId, {
      Product: { Item: targetBlock, Quantity: 1 },
      Ingredients: [{ Item: 'iron_panels', Quantity: 2 }],
    });
  }

  const extraTiles = counts.extraTiles ?? 0;
  if (extraTiles > 0) {
    const samplePng = makeSolidPng(64, 128, 210, 4);
    for (let i = 0; i < extraTiles; i++) {
      store.entities.blockTextures.set(`extra_atlas_tile_${String(i).padStart(3, '0')}`, samplePng);
    }
  }
}

describe('M1.2 — Heavy Mod IDE Tabs Non-Blocking Progress, Lazy Thumbnails & <16 ms Cached Revisit', () => {
  let cleanupDom: () => void;
  let store: StudioStore;
  let cb: ModHubCallbacks;
  let unsubGlobalBar: (() => void) | null = null;
  let statusHost: MockElement;

  beforeEach(() => {
    cleanupDom = installMockDom();
    store = new StudioStore();
    cb = {
      onStatus: () => {},
      onError: () => {},
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };
    statusHost = createMockContainer('statusbar');
    unsubGlobalBar = mountGlobalProgressBar(asHtml(statusHost));
  });

  afterEach(() => {
    unsubGlobalBar?.();
    unsubGlobalBar = null;
    globalProgress.cancelAll();
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. BlocksPanel renders Frame-0 batch with active selection, shows inline + global spinner/progress, skips sync WebGL thumbs, and completes 360 blocks across slices', async () => {
    populateHeavyWorkspace(store, { blocks: 360, extraRawFiles: 0 });
    store.selectBlock(320);

    const syncThumbSpy = vi.spyOn(blockThumbCache, 'renderProjectThumb');
    const secBlocks = createMockContainer('mh-sec-blocks');
    const panel = new BlocksPanel(asHtml(secBlocks), store, cb);
    panel.mount();

    // Frame 0: non-blocking first batch + active selected block #320 immediately present
    const initialRows = secBlocks.querySelectorAll<MockElement>('.blk-row-item');
    expect(initialRows.length).toBeLessThanOrEqual(60);
    expect(initialRows.length).toBeGreaterThanOrEqual(56);
    const activeRow = initialRows.find((r) => r.classList.contains('sel'));
    expect(activeRow).toBeDefined();
    expect(activeRow?.dataset.idx).toBe('320');

    // Zero synchronous WebGL thumbnail renders on Frame 0
    expect(syncThumbSpy).toHaveBeenCalledTimes(0);

    // Both inline panel progress bar + spinner and global #status-progress are immediately visible
    const inlineBar = secBlocks.querySelector<MockElement>('.dcc-inline-progress');
    expect(inlineBar).not.toBeNull();
    expect(isMockVisible(inlineBar)).toBe(true);
    expect(inlineBar?.querySelector('.dcc-spinner')).not.toBeNull();

    const globalWrap = statusHost.querySelector<MockElement>('#app-progress-wrap');
    const statusSpinner = statusHost.querySelector<MockElement>('#status-progress');
    expect(isMockVisible(globalWrap)).toBe(true);
    expect(statusSpinner).not.toBeNull();

    await waitForProgressIdle();

    const allRows = secBlocks.querySelectorAll<MockElement>('.blk-row-item');
    expect(allRows.length).toBe(360);
    expect(globalProgress.activeTasks()).toHaveLength(0);
    expect(isMockVisible(inlineBar)).toBe(false);

    // Delegated click works on progressively appended rows (e.g. index 295)
    const row295 = allRows.find((r) => r.dataset.idx === '295');
    expect(row295).toBeDefined();
    row295?.click();
    expect(store.activeBlockIndex).toBe(295);

    panel.destroy();
  });

  it('2. AllFilesPanel lists 750+ files with zero synchronous PNG encoding, shows immediate progress spinner, and updates inspector in-place', async () => {
    populateHeavyWorkspace(store, { blocks: 200, extraRawFiles: 220 });

    const genFilesSpy = vi.spyOn(store, 'getGeneratedFiles');
    const fileEntriesSpy = vi.spyOn(store, 'getWorkspaceFileEntries');

    const secFiles = createMockContainer('mh-sec-files');
    const panel = new AllFilesPanel(asHtml(secFiles), store, cb);
    panel.mount();

    // Strictly zero synchronous buildWorkspaceFiles PNG-encode sweeps!
    expect(genFilesSpy).toHaveBeenCalledTimes(0);
    expect(fileEntriesSpy).toHaveBeenCalledTimes(0);
    expect(panel.getFileCount()).toBeGreaterThanOrEqual(750);

    // Frame 0: initial slice + active inline & global progress indicators
    const frame0Files = secFiles.querySelectorAll<MockElement>('.fil-tree-file');
    expect(frame0Files.length).toBeGreaterThanOrEqual(60);
    expect(frame0Files.length).toBeLessThanOrEqual(70);
    const inlineBar = secFiles.querySelector<MockElement>('.dcc-inline-progress');
    expect(isMockVisible(inlineBar)).toBe(true);
    expect(inlineBar?.querySelector('.dcc-spinner')).not.toBeNull();

    await waitForProgressIdle();

    const completedFiles = secFiles.querySelectorAll<MockElement>('.fil-tree-file');
    expect(completedFiles.length).toBe(panel.getFileCount());
    expect(completedFiles.length).toBeGreaterThanOrEqual(750);
    expect(globalProgress.activeTasks()).toHaveLength(0);

    // Clicking a deep file updates right pane in-place without rebuilding the 750+ file tree container
    const treeContainerBefore = secFiles.querySelector<MockElement>('#fil-tree-container');
    const tableRow = completedFiles.find((r) => r.dataset.path === 'Data/Tables/table_180.json');
    expect(tableRow).toBeDefined();
    tableRow?.click();
    expect(secFiles.querySelector<MockElement>('#fil-tree-container')).toBe(treeContainerBefore);
    expect(secFiles.querySelector<MockElement>('#fil-selected-path')?.textContent).toBe('Data/Tables/table_180.json');
    expect(genFilesSpy).toHaveBeenCalledTimes(0);

    panel.destroy();
  });

  it('3. ItemsPanel, RecipesPanel, AtlasesPanel, and GenerationPanel render heavy datasets progressively with visible loading spinners', async () => {
    populateHeavyWorkspace(store, {
      blocks: 80,
      extraRawFiles: 0,
      items: 220,
      blueprints: 210,
      extraTiles: 80,
    });

    const syncThumbSpy = vi.spyOn(blockThumbCache, 'renderProjectThumb');

    // ItemsPanel (220 items)
    const secItems = createMockContainer('mh-sec-items');
    const itemsPanel = new ItemsPanel(asHtml(secItems), store, cb);
    itemsPanel.mount();
    expect(secItems.querySelectorAll('.it-list-card').length).toBeLessThanOrEqual(60);
    expect(isMockVisible(secItems.querySelector<MockElement>('.dcc-inline-progress'))).toBe(true);
    await waitForProgressIdle();
    expect(secItems.querySelectorAll('.it-list-card').length).toBe(220);
    itemsPanel.destroy();

    // RecipesPanel (210 crafting blueprints referencing blocks -> zero sync WebGL thumb renders!)
    syncThumbSpy.mockClear();
    const secRecipes = createMockContainer('mh-sec-recipes');
    const recipesPanel = new RecipesPanel(asHtml(secRecipes), store, cb);
    recipesPanel.mount();
    expect(syncThumbSpy).toHaveBeenCalledTimes(0);
    expect(secRecipes.querySelectorAll('.rcp-bp-card').length).toBeLessThanOrEqual(60);
    expect(isMockVisible(secRecipes.querySelector<MockElement>('.dcc-inline-progress'))).toBe(true);
    await waitForProgressIdle();
    expect(secRecipes.querySelectorAll('.rcp-bp-card').length).toBe(210);
    recipesPanel.destroy();

    // AtlasesPanel (160+ packed tiles -> progressive outliner + delegated selection)
    const secAtlases = createMockContainer('mh-sec-atlases');
    const atlasesPanel = new AtlasesPanel(asHtml(secAtlases), store, cb);
    atlasesPanel.mount();
    expect(secAtlases.querySelectorAll('.atl-tile-item').length).toBeLessThanOrEqual(60);
    expect(isMockVisible(secAtlases.querySelector<MockElement>('.dcc-inline-progress'))).toBe(true);
    await waitForProgressIdle();
    const allTiles = secAtlases.querySelectorAll<MockElement>('.atl-tile-item');
    expect(allTiles.length).toBeGreaterThanOrEqual(150);
    allTiles[120]?.click();
    expect(allTiles[120]?.classList.contains('sel')).toBe(true);
    atlasesPanel.destroy();

    // GenerationPanel begins determinate task on Frame 0 before background asteroid voxel step runs
    const secGen = createMockContainer('mh-sec-generation');
    const genPanel = new GenerationPanel(asHtml(secGen), store, cb);
    genPanel.mount();
    expect(globalProgress.forTarget('mh-sec-generation').some((t) => t.id === 'generation-asteroid-voxels')).toBe(true);
    expect(isMockVisible(secGen.querySelector<MockElement>('.dcc-inline-progress'))).toBe(true);
    await waitForProgressIdle();
    expect(globalProgress.forTarget('mh-sec-generation')).toHaveLength(0);
    genPanel.destroy();
  });

  it('4. ModPackHubPanel revision-keyed cache achieves <16 ms revisits on 360 blocks & 750+ files and invalidates cleanly on edits', async () => {
    populateHeavyWorkspace(store, { blocks: 360, extraRawFiles: 120 });

    const hubRoot = createMockContainer('hub-root');
    const hub = new ModPackHubPanel(asHtml(hubRoot), store, cb);
    hub.mount();

    // Initial visit to Blocks -> wait for progressive slices to settle
    hub.setSection('blocks');
    await waitForProgressIdle();
    expect(hubRoot.querySelectorAll('.blk-row-item').length).toBe(360);

    // Initial visit to All files -> wait for progressive slices to settle
    hub.setSection('files');
    await waitForProgressIdle();
    const initialFileRows = hubRoot.querySelectorAll('.fil-tree-file').length;
    expect(initialFileRows).toBeGreaterThanOrEqual(750);

    // Switch away to Overview, then measure cached revisit to Blocks (<16 ms)
    hub.setSection('overview');
    const tBlocks0 = performance.now();
    hub.setSection('blocks');
    const blocksRevisitMs = performance.now() - tBlocks0;
    expect(blocksRevisitMs).toBeLessThan(16);
    expect(hubRoot.querySelectorAll('.blk-row-item').length).toBe(360);

    // Switch away to Overview, then measure cached revisit to All files (<16 ms)
    hub.setSection('overview');
    const tFiles0 = performance.now();
    hub.setSection('files');
    const filesRevisitMs = performance.now() - tFiles0;
    expect(filesRevisitMs).toBeLessThan(16);
    expect(hubRoot.querySelectorAll('.fil-tree-file').length).toBe(initialFileRows);

    // Mutate workspace while on Overview -> cache must invalidate and reflect 361 blocks & new raw file
    hub.setSection('overview');
    const addedProj = createPresetProject();
    addedProj.meta.blockId = 'synth_hull_added';
    addedProj.meta.name = 'Added Synth Hull';
    store.addProject(addedProj, true);
    store.setRawFile('Data/Tables/added_after_cache.json', new TextEncoder().encode('{"ok":true}'));

    hub.setSection('blocks');
    await waitForProgressIdle();
    expect(hubRoot.querySelectorAll('.blk-row-item').length).toBe(361);

    hub.setSection('files');
    await waitForProgressIdle();
    expect(hubRoot.querySelectorAll('.fil-tree-file').length).toBeGreaterThan(initialFileRows);

    // Destroying hub mid-flight cancels progressive work with 0 leaked tasks
    store.setRawFile('Data/Tables/another_file.json', new TextEncoder().encode('{"ok":2}'));
    hub.setSection('overview');
    hub.setSection('files');
    hub.destroy();
    expect(globalProgress.activeTasks()).toHaveLength(0);
  });
});
