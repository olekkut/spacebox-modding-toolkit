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

describe('Ship Builder mode line', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('names the tool, what it works on and the structure', async () => {
    const { shipModeLineItems } = await import('../src/ui/ships/panels/mode-line-panel');
    const st = createShipState();
    const result = { blocks: 989, size: [23, 9, 29], chunks: 4 };
    expect(shipModeLineItems(st, { result: null, place: null })).toEqual(['Remap', 'No source block picked', 'No structure']);
    st.selection.set({ source: { key: 'minecraft:stone_bricks', ids: ['minecraft:stone_bricks', 'minecraft:stone_brick_slab'], props: { half: 'top' } } });
    expect(shipModeLineItems(st, { result, place: null })).toEqual(['Remap', 'Source stone_bricks (2 ids) [half=top]', '989 blocks', '23×9×29', '4 chunks']);
    st.tool.set({ tool: 'place' });
    expect(shipModeLineItems(st, { result, place: { name: 'Hull Block', facing: 'Up', roll: 90 } }).slice(0, 4)).toEqual(['Place', 'Hull Block', 'Facing Up', 'Roll 90°']);
    st.tool.set({ tool: 'erase' });
    expect(shipModeLineItems(st, { result: { ...result, chunks: 1 }, place: null })).toEqual(['Erase', '989 blocks', '23×9×29', '1 chunk']);
  });

  it('updates when the slices or the result change', async () => {
    const { modeLinePanel, SHIP_MODE_LINE_ID } = await import('../src/ui/ships/panels/mode-line-panel');
    const st = createShipState();
    let blocks = 0;
    let fire: () => void = () => {};
    const host = (globalThis as any).document.createElement('div');
    const inst = modeLinePanel({
      state: st,
      read: () => ({ result: blocks ? { blocks, size: [1, 1, 1], chunks: 1 } : null, place: null }),
      changes: [(fn) => { fire = fn; return () => { fire = () => {}; }; }],
    }).mount(host);
    const line = host.querySelector(`#${SHIP_MODE_LINE_ID}`);
    const text = () => line.children.map((c: { textContent: string }) => c.textContent).join(' | ');
    expect(text()).toBe('Remap | No source block picked | No structure');
    st.tool.set({ tool: 'erase' });
    expect(text()).toBe('Erase | No structure');
    blocks = 12;
    fire();
    expect(text()).toBe('Erase | 12 blocks | 1×1×1 | 1 chunk');
    inst.dispose();
    expect(host.querySelector(`#${SHIP_MODE_LINE_ID}`)).toBeNull();
  });
});
