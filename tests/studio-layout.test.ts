import { describe, expect, it } from 'vitest';
import {
  COLLAPSE_BELOW_PX,
  DEFAULT_STUDIO_LAYOUT,
  MIN_VIEW_PX,
  balancedUvWidth,
  isFolded,
  loadStudioLayout,
  normalizeStudioLayout,
  saveStudioLayout,
} from '../src/ui/studio/studio-layout';

describe('3D Design layout', () => {
  it('splits the centre by the share, keeping both views usable', () => {
    expect(balancedUvWidth(1000, 0.5)).toBe(500);
    expect(balancedUvWidth(1000, 0.3)).toBe(300);
    // The share is clamped to 20-80 %, and each view keeps MIN_VIEW_PX when there is room.
    expect(balancedUvWidth(1000, 0.05)).toBe(MIN_VIEW_PX);
    expect(balancedUvWidth(600, 0.8)).toBe(600 - MIN_VIEW_PX);
    // A centre too narrow for two minimum views is simply halved.
    expect(balancedUvWidth(300, 0.7)).toBe(150);
  });

  it('folds automatic side columns only on narrow windows, the left one first', () => {
    expect(isFolded('auto', COLLAPSE_BELOW_PX.left - 1, 'left')).toBe(true);
    expect(isFolded('auto', COLLAPSE_BELOW_PX.left - 1, 'right')).toBe(false);
    expect(isFolded('auto', COLLAPSE_BELOW_PX.left, 'left')).toBe(false);
    expect(isFolded('auto', COLLAPSE_BELOW_PX.right - 1, 'right')).toBe(true);
    expect(isFolded('auto', 0, 'left')).toBe(false); // not laid out yet
    expect(isFolded('open', 600, 'left')).toBe(false);
    expect(isFolded('folded', 2000, 'right')).toBe(true);
  });

  it('reads back what it saved and repairs bad values', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(loadStudioLayout(store)).toEqual(DEFAULT_STUDIO_LAYOUT);
    saveStudioLayout({ center: 'classic', uvShare: 0.35, left: 'folded', right: 'open' }, store);
    expect(loadStudioLayout(store)).toEqual({ center: 'classic', uvShare: 0.35, left: 'folded', right: 'open' });
    expect(normalizeStudioLayout({ center: 'wide', uvShare: 7, left: 'x' })).toEqual({ center: 'balanced', uvShare: 0.8, left: 'auto', right: 'auto' });
    mem.set('sbx.studio.layout.v1', '{not json');
    expect(loadStudioLayout(store)).toEqual(DEFAULT_STUDIO_LAYOUT);
  });
});
