import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StudioStore } from '../src/ui/studio-store';
import { createBoxElement, createPresetProject } from '../src/core/model-studio';
import { installMockDom } from './helpers/mock-dom';

describe('undo history of a deleted block', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('does not carry over to a new block that gets the same id', () => {
    const store = new StudioStore();
    store.loadBlankMod();
    const first = createPresetProject('furnace_core');
    first.meta.blockId = 'reused_block';
    first.elements = [createBoxElement({ name: 'Old part' })];
    store.addProject(first, true);
    store.pushUndo();
    store.project.elements.push(createBoxElement({ name: 'Old extra' }));
    expect(store.canUndo('studio')).toBe(true);

    store.deleteBlock(store.activeBlockIndex);
    const second = createPresetProject('furnace_core');
    second.meta.blockId = 'reused_block';
    second.elements = [createBoxElement({ name: 'New part' })];
    store.addProject(second, true);
    expect(store.project.meta.blockId).toBe('reused_block');
    expect(store.historyForCurrent().undo).toHaveLength(0);
    // Undo now goes back through the block-list changes, never into the old block's parts.
    store.undo('studio');
    expect(store.project.elements.some((e) => e.name === 'Old part')).toBe(false);
  });
});
