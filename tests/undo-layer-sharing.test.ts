import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StudioStore } from '../src/ui/studio-store';
import { addTextureSlot, createBoxElement, createPresetProject } from '../src/core/model-studio';
import { snapshotProject, trimUndoToBudget, undoTextureBytes } from '../src/ui/store/undo-layer-sharing';
import { cloneProjectSnapshot } from '../src/ui/store/store-types-and-autosave';
import type { ProjectSnapshot } from '../src/ui/store/store-types-and-autosave';
import { installMockDom } from './helpers/mock-dom';

describe('undo steps share texture layers that did not change', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  function blockStore(): StudioStore {
    const store = new StudioStore();
    store.loadBlankMod();
    const p = createPresetProject('furnace_core');
    p.elements = [createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    store.addProject(p, true);
    return store;
  }

  it('keeps one buffer for a layer no step painted, and undo still restores each step', () => {
    const store = blockStore();
    const tex = store.project.texture;
    store.pushUndo();
    tex.on[0] = 11;
    store.pushUndo();
    tex.on[0] = 22;
    store.pushUndo();
    tex.on[0] = 33;
    const undo = store.historyForCurrent().undo;
    expect(undo).toHaveLength(3);
    expect(undo[1]!.off).toBe(undo[0]!.off);
    expect(undo[2]!.em).toBe(undo[0]!.em);
    expect(undo[1]!.on).not.toBe(undo[0]!.on);
    // Live painting never reaches a stored step.
    expect(undo[0]!.on).not.toBe(tex.on);

    store.undo('studio');
    expect(store.project.texture.on[0]).toBe(22);
    store.project.texture.off[0] = 99; // painting after an undo must not change the shared buffer
    expect(undo[0]!.off[0]).not.toBe(99);
    store.undo('studio');
    expect(store.project.texture.on[0]).toBe(11);
    expect(store.project.texture.off[0]).not.toBe(99);
    store.redo('studio');
    expect(store.project.texture.on[0]).toBe(22);
  });

  it('shares unchanged layers of every texture slot and keeps the active slot in step', () => {
    const store = blockStore();
    const p = store.project;
    addTextureSlot(p, 'second.png', 32, 32);
    store.pushUndo();
    p.textures![0]!.on[4] = 7;
    store.pushUndo();
    const [a, b] = store.historyForCurrent().undo;
    expect(b!.textures![1]!.on).toBe(a!.textures![1]!.on);
    expect(b!.textures![0]!.on).not.toBe(a!.textures![0]!.on);
    const active = b!.textures![b!.activeTexture ?? 0]!;
    expect(b!.on).toBe(active.on);
    expect(b!.off).toBe(active.off);
  });

  it('makes the same snapshot as a full copy, copying only layers that changed', () => {
    const store = blockStore();
    const p = store.project;
    addTextureSlot(p, 'second.png', 32, 32);
    const prev = snapshotProject(p, undefined);
    expect(prev).toEqual(cloneProjectSnapshot(p));
    p.textures![1]!.em[8] = 5;
    const next = snapshotProject(p, prev);
    expect(next).toEqual(cloneProjectSnapshot(p));
    expect(next.textures![1]!.em).not.toBe(prev.textures![1]!.em);
    expect(next.textures![1]!.on).toBe(prev.textures![1]!.on);
    expect(next.textures![0]!.on).toBe(prev.textures![0]!.on);
    expect(next.textures![0]!.on).not.toBe(p.textures![0]!.on);
  });

  it('holds the history to a byte budget while keeping the newest steps', () => {
    const layer = (fill: number) => new Uint8Array(1000).fill(fill);
    const step = (n: number): ProjectSnapshot => ({ elements: [], on: layer(n), off: layer(n), em: layer(n), width: 1, height: 1 });
    const stack = Array.from({ length: 10 }, (_, i) => step(i));
    expect(undoTextureBytes(stack)).toBe(30_000);
    trimUndoToBudget(stack, 12_000, 2);
    expect(stack).toHaveLength(4);
    expect(stack[0]!.on[0]).toBe(6);
    trimUndoToBudget(stack, 1, 2);
    expect(stack).toHaveLength(2);
    expect(stack[1]!.on[0]).toBe(9);
  });
});
