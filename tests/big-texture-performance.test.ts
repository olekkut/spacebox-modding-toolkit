import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractTexturePalette } from '../src/core/pixel-paint';
import { slotThumbUrl } from '../src/ui/studio/canvas-2d-renderer';
import type { StudioContext } from '../src/ui/studio/studio-state-and-shell';
import type { StudioTextureSlot } from '../src/core/model-studio';
import { installMockDom } from './helpers/mock-dom';

describe('big textures', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('the texture palette samples a 2048 px texture and still finds its main colours', () => {
    const size = 2048;
    const rgba = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        // Left half green, right half blue, with a one-pixel red grid every 64 px.
        const grid = x % 64 === 0 || y % 64 === 0;
        rgba.set(grid ? [200, 30, 30, 255] : x < size / 2 ? [40, 160, 60, 255] : [30, 60, 200, 255], i);
      }
    }
    const t = performance.now();
    const palette = extractTexturePalette(rgba, 20);
    const ms = performance.now() - t;
    expect(palette).toEqual(expect.arrayContaining(['#28a03c', '#1e3cc8', '#c81e1e']));
    expect(ms).toBeLessThan(500);
  });

  it('keeps every pixel of textures up to 256x256', () => {
    const rgba = new Uint8Array(256 * 256 * 4);
    for (let i = 0; i < rgba.length; i += 4) rgba.set([10, 10, 10, 255], i);
    rgba.set([250, 250, 0, 255], 4 * 777); // a single pixel
    expect(extractTexturePalette(rgba, 20)).toContain('#fafa00');
  });

  it('texture icons are sampled to 48 px and encoded once per picture', () => {
    let encodes = 0;
    const canvas = document.createElement('canvas') as unknown as HTMLCanvasElement & { toDataURL: () => string };
    const realTo = canvas.toDataURL?.bind(canvas);
    canvas.toDataURL = () => { encodes++; return realTo ? realTo() : 'data:'; };
    const ctx = { thumbBufferCanvas: canvas } as unknown as StudioContext;
    const slot = { id: 's', name: 's.png', width: 2048, height: 1024, on: new Uint8Array(2048 * 1024 * 4).fill(90), off: new Uint8Array(0), em: new Uint8Array(0) } as StudioTextureSlot;
    slotThumbUrl(ctx, slot);
    expect([canvas.width, canvas.height]).toEqual([48, 24]);
    slotThumbUrl(ctx, slot);
    expect(encodes).toBe(1);
    slot.on.fill(200, 0, 2048 * 4 * 64); // paint the top rows: the icon changes
    slotThumbUrl(ctx, slot);
    expect(encodes).toBe(2);
  });
});
