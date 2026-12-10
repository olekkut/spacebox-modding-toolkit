import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSourceList } from '../src/ui/ships/panels/source-list-panel';
import { viewportBarPanel } from '../src/ui/ships/panels/viewport-bar-panel';
import { settingsPanel } from '../src/ui/ships/panels/settings-panel';
import { createShipState } from '../src/ui/ships/ship-state';
import type { ShipActions } from '../src/ui/ships/ship-builder-panel';
import type { ShipBuilderState } from '../src/ui/ships/ship-builder-core';
import { installMockDom } from './helpers/mock-dom';

/** Just the fields the source list reads. */
function fakeState(): ShipBuilderState {
  return {
    result: {
      report: {
        states: [
          { key: 'minecraft:stone', count: 5, target: 'default:hull' },
          { key: 'minecraft:oak_planks', count: 9, target: null },
          { key: 'minecraft:stone_slab', count: 2, target: 'default:hull' },
        ],
      },
    },
    profile: { rules: [] },
    gameSet: { byId: new Map() },
    groupMode: 'id',
    filter: '',
    selection: null,
  } as unknown as ShipBuilderState;
}

describe('Ship Builder panels', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('the source list builds its rows, picks a row and regroups by material', () => {
    const S = fakeState();
    const onSelect = vi.fn();
    const onRowClick = vi.fn();
    const onGroupChange = vi.fn();
    const list = createSourceList({ state: S, iconUrl: () => undefined, onSelect, onRowClick, onGroupChange });
    const host = (globalThis as any).document.createElement('div');
    const inst = list.def.mount(host);
    list.render();

    const rows = host.querySelectorAll('.row');
    expect(rows.map((r: any) => r.dataset.key)).toEqual(['minecraft:oak_planks', 'minecraft:stone', 'minecraft:stone_slab']);

    rows[1].click();
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(S.selection?.key).toBe('minecraft:stone');
    expect(host.querySelectorAll('.row').find((r: any) => r.dataset.key === 'minecraft:stone').className).toMatch(/\bsel\b/);

    host.querySelector('#tab-family').click();
    expect(S.groupMode).toBe('family');
    expect(S.selection).toBeNull();
    expect(onGroupChange).toHaveBeenCalledTimes(1);
    list.render();
    expect(list.rowKey('minecraft:stone_slab')).toBe('minecraft:stone');
    expect(host.querySelectorAll('.row').length).toBe(2);

    inst.dispose();
    expect(host.innerHTML).toBe('');
  });

  it('the viewport bar runs the actions and follows the tool and view slices', () => {
    const state = createShipState();
    const setTool = vi.fn((t) => state.tool.set({ tool: t }));
    const view = vi.fn();
    const actions = {
      setTool,
      view,
      autoRotate: () => state.view.get().autoRotate,
      setAutoRotate: (on: boolean) => state.view.set({ autoRotate: on }),
    } as unknown as ShipActions;
    const host = (globalThis as any).document.createElement('div');
    viewportBarPanel(state, () => actions).mount(host);
    const lit = () => host.querySelectorAll('#tools button').filter((b: any) => /\bon\b/.test(b.className)).map((b: any) => b.dataset.tool);

    expect(lit()).toEqual(['remap']);
    host.querySelector('#tools').querySelectorAll('button')[2].click();
    expect(setTool).toHaveBeenCalledWith('erase');
    expect(lit()).toEqual(['erase']);
    state.tool.set({ tool: 'place' });
    expect(lit()).toEqual(['place']);

    host.querySelector('#cams').querySelectorAll('button')[3].click();
    expect(view).toHaveBeenCalledWith('top');
    host.querySelector('#cam-rotate').click();
    expect(state.view.get().autoRotate).toBe(true);
    expect(host.querySelector('#cam-rotate').className).toMatch(/\bon\b/);
  });

  it('the settings column builds the controls the builder binds', () => {
    const host = (globalThis as any).document.createElement('div');
    settingsPanel().mount(host);
    for (const id of ['pick-title', 'picker', 'sel-profile', 'shapes', 'crop', 'chk-hollow', 'chk-flip', 'meta-name']) {
      expect(host.querySelector(`#${id}`), id).not.toBeNull();
    }
  });
});
