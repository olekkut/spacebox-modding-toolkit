import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StudioStore } from '../src/ui/studio-store';
import { createBoxElement, createPresetProject, detectCubeMapping, switchCubeMapping } from '../src/core/model-studio';
import { installMockDom } from './helpers/mock-dom';

describe('undo of a cube-map mode switch', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  function cubeStore(): StudioStore {
    const store = new StudioStore();
    store.loadBlankMod();
    const p = createPresetProject('furnace_core');
    p.elements = [createBoxElement({ from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
    switchCubeMapping(p, 'single');
    store.addProject(p, true);
    return store;
  }

  it('restores the mode together with the textures', () => {
    const store = cubeStore();
    expect(detectCubeMapping(store.project)).toBe('single');

    store.pushUndo();
    switchCubeMapping(store.project, 'six_face');
    expect(detectCubeMapping(store.project)).toBe('six_face');

    expect(store.undo('studio')).toBe(true);
    expect(detectCubeMapping(store.project)).toBe('single');
    expect(store.project.textures).toBeUndefined();

    expect(store.redo('studio')).toBe(true);
    expect(detectCubeMapping(store.project)).toBe('six_face');
    expect(store.project.textures).toHaveLength(6);
  });

  it('restores a switch to Custom UV, which changes only the mode', () => {
    const store = cubeStore();
    store.pushUndo();
    store.project.meta.cubeMapping = 'custom';
    expect(store.undo('studio')).toBe(true);
    expect(detectCubeMapping(store.project)).toBe('single');
  });
});
