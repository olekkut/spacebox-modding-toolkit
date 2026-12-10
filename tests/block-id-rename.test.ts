import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StudioStore } from '../src/ui/studio-store';
import { BlocksPanel } from '../src/ui/panels/blocks-panel';
import { createBoxElement, createPresetProject } from '../src/core/model-studio';
import { installMockDom, MockElement } from './helpers/mock-dom';

describe('renaming a block id', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  function twoBlocks(): StudioStore {
    const store = new StudioStore();
    store.loadBlankMod();
    for (const id of ['alpha', 'safe']) {
      const p = createPresetProject('furnace_core');
      p.meta.blockId = id;
      p.elements = [createBoxElement({ name: `${id} part` })];
      store.addProject(p, true);
    }
    return store;
  }

  it('refuses an id another block uses, or an empty one', () => {
    const store = twoBlocks();
    const alpha = store.workspace.projects.find((p) => p.meta.blockId === 'alpha')!;
    expect(store.renameProjectBlockId(alpha, 'safe')).toBe(false);
    expect(store.renameProjectBlockId(alpha, '  ')).toBe(false);
    expect(alpha.meta.blockId).toBe('alpha');
    expect(store.renameProjectBlockId(alpha, 'alpha_2')).toBe(true);
    expect(alpha.meta.blockId).toBe('alpha_2');
  });

  it('typing through another block\'s id leaves both undo histories where they belong', () => {
    const store = twoBlocks();
    const safe = store.workspace.projects.find((p) => p.meta.blockId === 'safe')!;
    store.activeBlockIndex = store.workspace.projects.indexOf(safe);
    store.pushUndo();
    const alpha = store.workspace.projects.find((p) => p.meta.blockId === 'alpha')!;
    store.activeBlockIndex = store.workspace.projects.indexOf(alpha);
    store.pushUndo();
    store.pushUndo();
    for (const typed of ['s', 'sa', 'saf', 'safe', 'safe2']) store.renameProjectBlockId(alpha, typed);
    expect(alpha.meta.blockId).toBe('safe2');
    expect(store.undoMap.get('safe2')?.undo).toHaveLength(2);
    expect(store.undoMap.get('safe')?.undo).toHaveLength(1);
  });

  it('the Blocks panel marks a taken id and puts the real one back when the field is left', () => {
    const store = twoBlocks();
    const container = (globalThis as any).document.createElement('div');
    const errors: string[] = [];
    const panel = new BlocksPanel(container, store, { onStatus: () => {}, onError: (m: string) => errors.push(m), onOpenInStudio: () => {}, onOpenInShips: () => {} } as any);
    panel.mount();
    const sel = container.querySelector('#blk-select') as MockElement;
    const alphaIdx = store.workspace.projects.findIndex((p) => p.meta.blockId === 'alpha');
    sel.value = String(alphaIdx);
    sel.dispatchEvent({ type: 'change' } as any);
    const idIn = container.querySelector('#blk-id') as MockElement;
    idIn.value = 'safe';
    idIn.dispatchEvent({ type: 'input' } as any);
    expect(store.workspace.projects[alphaIdx]!.meta.blockId).toBe('alpha');
    expect(idIn.getAttribute('aria-invalid')).toBe('true');
    idIn.dispatchEvent({ type: 'change' } as any);
    expect(idIn.value).toBe('alpha');
    expect(idIn.getAttribute('aria-invalid')).toBeNull();
    panel.destroy();
  });
});
