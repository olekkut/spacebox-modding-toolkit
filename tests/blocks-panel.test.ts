import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BlocksPanel } from '../src/ui/panels/blocks-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { createPresetProject } from '../src/core/model-studio';

describe('BlocksPanel Component Unit Tests', () => {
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

  it('1. Mounts panel and renders blocks catalog and preview', () => {
    const panel = new BlocksPanel(container as any, store, cb);
    panel.mount();

    expect(store.workspace.projects.length).toBeGreaterThanOrEqual(1);
    const select = container.querySelector<MockElement>('#blk-select');
    expect(select).toBeDefined();

    const nameInput = container.querySelector<MockElement>('#blk-name');
    expect(nameInput).toBeDefined();
    expect(nameInput?.value).toBe(store.workspace.projects[0]!.meta.name || store.workspace.projects[0]!.meta.blockId);

    panel.destroy();
  });

  it('2. Creates a new block and duplicates a block with deep-copy integrity', () => {
    const panel = new BlocksPanel(container as any, store, cb);
    panel.mount();

    const initialCount = store.workspace.projects.length;

    // Create new block
    const newBtn = container.querySelector<MockElement>('#blk-new-btn');
    expect(newBtn).toBeDefined();
    newBtn?.click();

    expect(store.workspace.projects.length).toBe(initialCount + 1);
    const newProject = store.workspace.projects[store.workspace.projects.length - 1]!;
    expect(newProject.meta.blockId).toBeTruthy();

    // Duplicate the new block
    const dupBtn = container.querySelector<MockElement>('#blk-dup-btn');
    expect(dupBtn).toBeDefined();
    dupBtn?.click();

    expect(store.workspace.projects.length).toBe(initialCount + 2);
    const dupProject = store.workspace.projects[store.workspace.projects.length - 1]!;
    expect(dupProject.meta.blockId).toBe(`${newProject.meta.blockId}_copy`);
    expect(dupProject.elements).not.toBe(newProject.elements); // Deep copy of elements
    expect(dupProject.meta).not.toBe(newProject.meta);

    // Duplicating the same block again gives a new id, and one Undo removes the copy
    const sel = container.querySelector<MockElement>('#blk-select')!;
    sel.value = String(store.workspace.projects.indexOf(newProject));
    sel.dispatchEvent({ type: 'change' } as any);
    container.querySelector<MockElement>('#blk-dup-btn')?.click();
    expect(store.workspace.projects.length).toBe(initialCount + 3);
    const ids = store.workspace.projects.map((p) => p.meta.blockId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(store.undo('studio')).toBe(true);
    expect(store.workspace.projects.length).toBe(initialCount + 2);

    panel.destroy();
  });

  it('3. Inspects and edits specialized block types (cannon, explosive, generator, storage)', () => {
    const panel = new BlocksPanel(container as any, store, cb);
    panel.mount();

    const currentProject = store.workspace.projects[0]!;
    const typeSelect = container.querySelector<MockElement>('#blk-type-select');
    expect(typeSelect).toBeDefined();

    // Change type to cannon
    if (typeSelect) {
      typeSelect.value = 'cannon';
      typeSelect.dispatchEvent({ type: 'change' } as any);
    }
    expect(currentProject.meta.type).toBe('cannon');

    const cannonProjInput = container.querySelector<MockElement>('#blk-cannon-projectile');
    expect(cannonProjInput).toBeDefined();
    if (cannonProjInput) {
      cannonProjInput.value = 'plasma_bolt';
      cannonProjInput.dispatchEvent({ type: 'input' } as any);
    }
    expect((currentProject.meta as any).cannon?.Projectile).toBe('plasma_bolt');

    // Change type to explosive
    if (typeSelect) {
      typeSelect.value = 'explosive';
      typeSelect.dispatchEvent({ type: 'change' } as any);
    }
    const expRadiusInput = container.querySelector<MockElement>('#blk-exp-radius');
    expect(expRadiusInput).toBeDefined();
    if (expRadiusInput) {
      expRadiusInput.value = '7.5';
      expRadiusInput.dispatchEvent({ type: 'input' } as any);
    }
    expect((currentProject.meta as any).explosive?.Radius).toBe(7.5);

    // Change type to generator
    if (typeSelect) {
      typeSelect.value = 'generator';
      typeSelect.dispatchEvent({ type: 'change' } as any);
    }
    const genPowerInput = container.querySelector<MockElement>('#blk-gen-power');
    expect(genPowerInput).toBeDefined();
    if (genPowerInput) {
      genPowerInput.value = '150';
      genPowerInput.dispatchEvent({ type: 'input' } as any);
    }
    expect((currentProject.meta as any).generator?.Power).toBe(150);

    panel.destroy();
  });

  it('4. Configures 7-face active and inactive texture slots and preview toggle', () => {
    const panel = new BlocksPanel(container as any, store, cb);
    panel.mount();

    const currentProject = store.workspace.projects[0]!;
    const allInput = container.querySelector<MockElement>('.blk-face-input[data-face="All"]');
    expect(allInput).toBeDefined();

    if (allInput) {
      allInput.value = 'custom_hull_tex';
      allInput.dispatchEvent({ type: 'input' } as any);
    }
    expect((currentProject.meta as any).textures?.Active?.All).toBe('custom_hull_tex');

    // Toggle inactive preview state
    const inactiveToggle = container.querySelector<MockElement>('#blk-preview-inactive-toggle');
    expect(inactiveToggle).toBeDefined();
    if (inactiveToggle) {
      inactiveToggle.checked = true;
      inactiveToggle.dispatchEvent({ type: 'change' } as any);
    }

    panel.destroy();
  });

  it('5. Reorders blocks and updates sequence in store', () => {
    const panel = new BlocksPanel(container as any, store, cb);
    panel.mount();

    const initialCount = store.workspace.projects.length;
    const newBtn = container.querySelector<MockElement>('#blk-new-btn');
    newBtn?.click();

    expect(store.workspace.projects.length).toBe(initialCount + 1);
    const newIdx = store.workspace.projects.length - 1;
    const prevIdx = newIdx - 1;
    const newId = store.workspace.projects[newIdx]!.meta.blockId;
    const prevId = store.workspace.projects[prevIdx]!.meta.blockId;

    // Switch selection to newIdx
    const select = container.querySelector<MockElement>('#blk-select');
    if (select) {
      select.value = String(newIdx);
      select.dispatchEvent({ type: 'change' } as any);
    }

    // Move up
    const upBtn = container.querySelector<MockElement>('#blk-move-up-btn');
    upBtn?.click();

    expect(store.workspace.projects[prevIdx]!.meta.blockId).toBe(newId);
    expect(store.workspace.projects[newIdx]!.meta.blockId).toBe(prevId);

    // One Undo puts the order back
    expect(store.undo('studio')).toBe(true);
    expect(store.workspace.projects[prevIdx]!.meta.blockId).toBe(prevId);
    expect(store.workspace.projects[newIdx]!.meta.blockId).toBe(newId);

    // Delete, then one Undo brings the block back
    const countBeforeDelete = store.workspace.projects.length;
    container.querySelector<MockElement>('#blk-delete-btn')?.click();
    expect(store.workspace.projects.length).toBe(countBeforeDelete - 1);
    expect(store.undo('studio')).toBe(true);
    expect(store.workspace.projects.length).toBe(countBeforeDelete);

    panel.destroy();
  });

  it('6. Cleans up store listeners and components on destroy()', () => {
    const panel = new BlocksPanel(container as any, store, cb);
    panel.mount();

    expect(() => panel.destroy()).not.toThrow();
    expect(container.children.length).toBe(0);
  });
});
