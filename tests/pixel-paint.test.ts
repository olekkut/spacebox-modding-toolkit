import { describe, expect, it } from 'vitest';
import { createStudioTexture, paintPixel, readPixel, type RGBA } from '../src/core/model-studio';
import {
  applyShapeTool,
  bucketFill,
  expandSymmetry,
  extractTexturePalette,
  hsvToRgb,
  previewShapePixels,
  recolorRgba,
  rgbToHsv,
  shiftTexturePixels,
  stampBrushDab,
  strokeBrushLine,
} from '../src/core/pixel-paint';

describe('pixel-paint engine', () => {
  it('converts RGB <-> HSV accurately across primaries and grayscale', () => {
    for (const [r, g, b] of [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [232, 163, 33],
      [255, 255, 255],
      [128, 128, 128],
      [0, 0, 0],
    ] as const) {
      const [h, s, v] = rgbToHsv(r, g, b);
      const [rr, gg, bb] = hsvToRgb(h, s, v);
      expect(Math.abs(rr - r)).toBeLessThanOrEqual(1);
      expect(Math.abs(gg - g)).toBeLessThanOrEqual(1);
      expect(Math.abs(bb - b)).toBeLessThanOrEqual(1);
    }
  });

  it('extracts sorted frequent non-transparent palette and honors maxColors', () => {
    const tex = createStudioTexture(16);
    paintPixel(tex, 0, 0, [255, 0, 0, 255], 'on', 'on');
    paintPixel(tex, 1, 0, [255, 0, 0, 255], 'on', 'on');
    paintPixel(tex, 2, 0, [255, 0, 0, 255], 'on', 'on');
    paintPixel(tex, 3, 0, [0, 255, 0, 255], 'on', 'on');
    paintPixel(tex, 4, 0, [0, 255, 0, 255], 'on', 'on');
    paintPixel(tex, 5, 0, [0, 0, 255, 255], 'on', 'on');
    const pal = extractTexturePalette(tex.on, 2);
    expect(pal).toEqual(['#ff0000', '#00ff00']);
  });

  it('leaves near-identical shades out of the texture palette', () => {
    const tex = createStudioTexture(16);
    for (let x = 0; x < 4; x++) paintPixel(tex, x, 0, [157, 157, 157, 255], 'on', 'on');
    for (let x = 4; x < 7; x++) paintPixel(tex, x, 0, [158, 157, 157, 255], 'on', 'on');
    for (let x = 7; x < 9; x++) paintPixel(tex, x, 0, [160, 160, 158, 255], 'on', 'on');
    paintPixel(tex, 9, 0, [120, 120, 120, 255], 'on', 'on');
    expect(extractTexturePalette(tex.on)).toEqual(['#9d9d9d', '#787878']);
    expect(extractTexturePalette(tex.on, 24, 0)).toHaveLength(4);
  });

  it('recolors RGBA hue while preserving alpha and transparent pixels', () => {
    const src = new Uint8Array([
      255, 0, 0, 255,
      0, 0, 0, 0,
      255, 0, 0, 120,
    ]);
    const out = recolorRgba(src, 120, 0, 0);
    expect([out[0], out[1], out[2], out[3]]).toEqual([0, 255, 0, 255]);
    expect([out[4], out[5], out[6], out[7]]).toEqual([0, 0, 0, 0]);
    expect([out[8], out[9], out[10], out[11]]).toEqual([0, 255, 0, 120]);
  });

  it('expands H / V / Quad symmetry with deduplication', () => {
    expect(expandSymmetry(1, 2, [0, 0, 8, 8], 'off')).toEqual([[1, 2]]);
    expect(expandSymmetry(1, 2, [0, 0, 8, 8], 'h')).toEqual([[1, 2], [6, 2]]);
    expect(expandSymmetry(1, 2, [0, 0, 8, 8], 'v')).toEqual([[1, 2], [1, 5]]);
    expect(expandSymmetry(1, 2, [0, 0, 8, 8], 'quad')).toEqual([[1, 2], [6, 2], [1, 5], [6, 5]]);
    // Odd width center stays deduplicated
    expect(expandSymmetry(2, 2, [0, 0, 5, 5], 'quad')).toEqual([[2, 2]]);
  });

  it('supports opacity blending, Lock Alpha, clipRect, glow, eraser, shade, noise, and visited dedup', () => {
    const tex = createStudioTexture(16);
    // Base white pixel at (2,2), transparent at (3,2)
    paintPixel(tex, 2, 2, [200, 200, 200, 255], 'on', 'on');

    // Lock Alpha blocks transparent (3,2) but blends on opaque (2,2) at 50%
    const red: RGBA = [0, 0, 0, 255];
    stampBrushDab(tex, 3, 2, { tool: 'brush', color: red, size: 1, lockAlpha: true, layer: 'on' });
    expect(readPixel(tex, 'on', 3, 2)[3]).toBe(0);

    const visited = new Set<number>();
    stampBrushDab(tex, 2, 2, { tool: 'brush', color: [100, 100, 100, 255], size: 1, opacity: 0.5, lockAlpha: true, layer: 'on' }, visited);
    const blended = readPixel(tex, 'on', 2, 2);
    expect(blended[0]).toBeGreaterThanOrEqual(148);
    expect(blended[0]).toBeLessThanOrEqual(152);
    // Repeating same stroke coordinate with same visited set does not double-darken!
    stampBrushDab(tex, 2, 2, { tool: 'brush', color: [100, 100, 100, 255], size: 1, opacity: 0.5, lockAlpha: true, layer: 'on' }, visited);
    expect(readPixel(tex, 'on', 2, 2)).toEqual(blended);

    // Clip rect blocks painting outside
    stampBrushDab(tex, 6, 6, { tool: 'brush', color: [255, 0, 0, 255], size: 3, clipRect: [0, 0, 6, 6], layer: 'on' });
    expect(readPixel(tex, 'on', 6, 6)[3]).toBe(0);
    expect(readPixel(tex, 'on', 5, 5)).toEqual([255, 0, 0, 255]);

    // Glow writes active, dimmed inactive, and emission
    stampBrushDab(tex, 0, 0, { tool: 'glow', color: [255, 160, 40, 255], size: 1, layer: 'on' });
    expect(readPixel(tex, 'on', 0, 0)).toEqual([255, 160, 40, 255]);
    expect(readPixel(tex, 'em', 0, 0)).toEqual([255, 160, 40, 255]);
    expect(readPixel(tex, 'off', 0, 0)[0]).toBeLessThan(150);

    // Eraser clears all layers
    stampBrushDab(tex, 0, 0, { tool: 'eraser', color: [0, 0, 0, 0], size: 1, layer: 'on', eraseAllLayers: true });
    expect(readPixel(tex, 'on', 0, 0)[3]).toBe(0);
    expect(readPixel(tex, 'em', 0, 0)[3]).toBe(0);
    expect(readPixel(tex, 'off', 0, 0)[3]).toBe(0);

    // Shade darkens and noise shifts value deterministically
    paintPixel(tex, 1, 1, [160, 160, 160, 255], 'on', 'on');
    stampBrushDab(tex, 1, 1, { tool: 'shade', color: [0, 0, 0, 255], size: 1, strength: 0.5, shadeDir: 'darken', layer: 'on' });
    expect(readPixel(tex, 'on', 1, 1)[0]).toBeLessThan(160);

    paintPixel(tex, 4, 4, [120, 120, 120, 255], 'on', 'on');
    stampBrushDab(tex, 4, 4, { tool: 'noise', color: [120, 120, 120, 255], size: 1, strength: 0.8, seed: 42, layer: 'on' });
    expect(readPixel(tex, 'on', 4, 4)[0]).not.toBe(120);
  });

  it('draws continuous strokeBrushLine and shapes (line, rect, circle) with fill & symmetry', () => {
    const tex = createStudioTexture(16);
    strokeBrushLine(tex, 1, 1, 6, 6, { tool: 'brush', color: [10, 200, 30, 255], size: 1, layer: 'on' });
    for (let i = 1; i <= 6; i++) {
      expect(readPixel(tex, 'on', i, i)).toEqual([10, 200, 30, 255]);
    }

    const preview = previewShapePixels('circle', 2, 2, 7, 7, { fillShapes: false, symmetry: 'h', symmetryBounds: [0, 0, 16, 16] });
    expect(preview.length).toBeGreaterThan(8);
    expect(preview.some(([x]) => x >= 8)).toBe(true);

    applyShapeTool(tex, 'rect', 10, 10, 13, 13, { tool: 'brush', color: [255, 255, 0, 255], size: 1, fillShapes: true, layer: 'on' });
    expect(readPixel(tex, 'on', 11, 11)).toEqual([255, 255, 0, 255]);
    expect(readPixel(tex, 'on', 13, 13)).toEqual([255, 255, 0, 255]);
  });

  it('performs bucketFill with clipRect and tolerance and shifts pixels with wrap', () => {
    const tex = createStudioTexture(16);
    paintPixel(tex, 1, 1, [40, 40, 40, 255], 'on', 'on');
    paintPixel(tex, 2, 1, [45, 45, 45, 255], 'on', 'on');
    paintPixel(tex, 3, 1, [220, 220, 220, 255], 'on', 'on');

    bucketFill(tex, 1, 1, { tool: 'brush', color: [99, 11, 22, 255], size: 1, tolerance: 20, clipRect: [0, 0, 4, 4], layer: 'on' });
    expect(readPixel(tex, 'on', 1, 1)).toEqual([99, 11, 22, 255]);
    expect(readPixel(tex, 'on', 2, 1)).toEqual([99, 11, 22, 255]);
    expect(readPixel(tex, 'on', 3, 1)).toEqual([220, 220, 220, 255]);

    const tex2 = createStudioTexture(16);
    paintPixel(tex2, 0, 0, [11, 22, 33, 255], 'on', 'on');
    shiftTexturePixels(tex2, -1, 1, 'on', [0, 0, 4, 4], true);
    expect(readPixel(tex2, 'on', 3, 1)).toEqual([11, 22, 33, 255]);
    shiftTexturePixels(tex2, 2, 0, 'on', [0, 0, 4, 4], false);
    expect(readPixel(tex2, 'on', 0, 1)[3]).toBe(0);
  });
});
