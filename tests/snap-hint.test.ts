import { describe, it, expect, afterEach } from 'vitest';
import { maybeShowSnapHint, snapHintText } from '../src/ui/studio/snap-hint';
import { installMockDom } from './helpers/mock-dom';

describe('snap hint', () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => { cleanup?.(); cleanup = null; });

  it('shows once, then never again', () => {
    cleanup = installMockDom();
    const store = new Map<string, string>();
    const prevLs = (globalThis as any).localStorage;
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    try {
      const doc = (globalThis as any).document;
      const root = doc.createElement('div');
      root.innerHTML = '<div class="vp"><div id="st-vp-readout"></div></div>';
      const ctx = { root, snapGrid: true } as any;
      maybeShowSnapHint(ctx);
      maybeShowSnapHint(ctx);
      const hints = root.querySelectorAll('.st-vp-hint');
      expect(hints.length).toBe(1);
      expect(hints[0].textContent).toBe(snapHintText(true));
    } finally {
      (globalThis as any).localStorage = prevLs;
    }
  });

  it('words the hint for snap on and off', () => {
    expect(snapHintText(true)).toMatch(/Hold Ctrl to move freely/);
    expect(snapHintText(false)).toMatch(/Hold Ctrl to snap/);
  });
});
