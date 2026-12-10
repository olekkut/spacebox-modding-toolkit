import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeStudioState, createStudioState } from '../src/ui/studio/studio-state';
import { modeLineItems, mountModeLine, MODE_LINE_ID, type ModeLineInfo } from '../src/ui/studio/panels/mode-line';
import { installMockDom, type MockElement } from './helpers/mock-dom';

const base = (): ModeLineInfo => ({
  tool: createStudioState('on').tool.get(),
  partName: 'Lid',
  face: 'north',
  texture: { name: 'lid.png', width: 32, height: 32 },
  texel: null,
  grid: '1/16',
  snap: true,
});

describe('mode line', () => {
  it('lists the exact values for Edit and Paint mode', () => {
    expect(modeLineItems(base())).toEqual(['Edit', 'Move', 'Part "Lid"', 'Face Back', 'lid.png 32×32', 'Grid 1/16', 'Snap on']);
    const paint = { ...base(), tool: { ...base().tool, editMode: 'paint' as const, drawTool: 'fill' as const, brushSize: 3, colorHex: '#ABCDEF', layer: 'em' as const } };
    expect(modeLineItems({ ...paint, partName: null, face: null, texel: { px: 4, py: 9, face: 'Top' } })).toEqual([
      'Paint', 'Fill 3 px', '#abcdef', 'Emissions layer', 'No part selected', 'lid.png 32×32', 'Texel 4, 9 (Top)',
    ]);
  });

  describe('mounted', () => {
    let cleanup: () => void = () => {};
    beforeEach(() => {
      cleanup = installMockDom();
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
      cleanup();
    });

    it('follows the shared state, once a frame, and maps texture-canvas texels', () => {
      const state = createStudioState('on');
      const ctx: Record<string, unknown> = { editMode: 'edit', vpTool: 'translate', drawTool: 'pencil', brushSize: 1, colorHex: '#000000',
        selectedFace: null, hover2dPx: null, hover3dTexel: null, store: { selectedPartId: 'a' } };
      bridgeStudioState(ctx as never, state);
      let snap = false;
      const changed = new Set<() => void>();
      const host = (globalThis as any).document.createElement('div') as MockElement;
      const inst = mountModeLine(host as unknown as HTMLElement, {
        state,
        read: () => ({ partName: (ctx.store as { selectedPartId: string }).selectedPartId, texture: null, grid: '1/4', snap }),
        texelAt: (px, py) => ({ px: px % 8, py: py % 8, face: 'Back' }),
        changes: [(fn) => { changed.add(fn); return () => changed.delete(fn); }],
      });
      const text = () => (host.children[0] as MockElement).children.map((c) => c.textContent).join(' | ');
      expect((host.children[0] as MockElement).id).toBe(MODE_LINE_ID);
      expect(text()).toBe('Edit | Move | Part "a" | Grid 1/4 | Snap off');

      // Old code writing plain fields reaches the line through the bridged slices.
      ctx.vpTool = 'rotate';
      ctx.selectedFace = 'up';
      (ctx.store as { selectedPartId: string }).selectedPartId = 'b';
      ctx.hover2dPx = [10, 3];
      expect(state.selection.get()).toEqual({ partId: 'b', face: 'up' });
      vi.advanceTimersByTime(20);
      expect(text()).toBe('Edit | Rotate | Part "b" | Face Up | Texel 2, 3 (Back) | Grid 1/4 | Snap off');

      snap = true;
      for (const fn of changed) fn();
      vi.advanceTimersByTime(20);
      expect(text()).toContain('Snap on');

      inst.dispose();
      expect(host.children.length).toBe(0);
      expect(changed.size).toBe(0);
    });
  });
});
