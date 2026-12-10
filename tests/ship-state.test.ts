import { describe, expect, it, vi } from 'vitest';
import { bridgeShipState, createShipState } from '../src/ui/ships/ship-state';

describe('Ship Builder shared state', () => {
  it('starts on the Remap tool with nothing picked and the turntable off', () => {
    const st = createShipState();
    expect(st.tool.get()).toEqual({ tool: 'remap' });
    expect(st.selection.get()).toEqual({ source: null, placeId: null, placeDir: 5, placeRot: 0 });
    expect(st.view.get()).toEqual({ autoRotate: false });
  });

  it("bridges the builder's own fields, so its writes reach the listeners", () => {
    const st = createShipState();
    const builder: Record<string, unknown> = { tool: 'remap', placeId: null, selection: null, filter: '' };
    bridgeShipState(builder, st);
    const onTool = vi.fn();
    const onSel = vi.fn();
    st.tool.on(onTool);
    st.selection.on(onSel);

    builder.tool = 'place';
    expect(st.tool.get().tool).toBe('place');
    expect(onTool).toHaveBeenCalledTimes(1);

    builder.placeId = 'hull_block';
    builder.selection = { key: 'minecraft:stone', ids: ['minecraft:stone'], props: {} };
    expect(onSel).toHaveBeenCalledTimes(2);
    expect(st.selection.get().source?.key).toBe('minecraft:stone');

    st.tool.set({ tool: 'erase' });
    expect(builder.tool).toBe('erase');
    builder.tool = 'erase';
    expect(onTool).toHaveBeenCalledTimes(2);
  });

  it('takes the fields current values when it bridges them', () => {
    const st = createShipState();
    bridgeShipState({ tool: 'erase', placeId: 'x', selection: null }, st);
    expect(st.tool.get().tool).toBe('erase');
    expect(st.selection.get().placeId).toBe('x');
  });
});
