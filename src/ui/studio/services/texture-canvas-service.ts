// The texture editor's 2D renderer as a service (docs/architecture/ui-modules.md, step 6). Windows and tools call it
// to draw the texture canvas and to turn a pointer into a texel and face, instead of reaching into the shared context.
// This first version wraps the functions in canvas-2d-renderer.ts; the texture editor panel will own the canvas later.

import type { CubeCrossLayout, StudioFaceName, UVRectPx } from '../../../core/model-studio';
import {
  effectiveZoom, faceAtTexturePx, findFaceClipRect2d, getCanvasTexDims, renderCanvas2d, renderMini3dCanvas,
} from '../canvas-2d-renderer';
import { q, type StudioContext } from '../studio-state-and-shell';

export interface TexelHit {
  /** Texture-canvas pixel under the pointer (fractional; floor it for the texel). */
  px: number;
  py: number;
  /** The part and face whose texture rectangle holds that pixel, null over empty texture. */
  face: { elementId: string; face: StudioFaceName } | null;
}

export interface TextureCanvasService {
  /** Follows the canvas box's size (a ResizeObserver on `wrap`); returns the detach function. */
  attach(wrap: HTMLElement): () => void;
  /** Redraws the texture canvas: the texture, the UV rectangles and the hover / selection outlines. */
  render(): void;
  /** Redraws the small texture preview in the 3D view. */
  renderMini(): void;
  /** The texel and face under a pointer position. */
  hitTest(ev: { clientX: number; clientY: number }): TexelHit;
  /** Size of what the canvas shows: the active texture, or the 6-face cross. */
  dims(): { width: number; height: number; cross: CubeCrossLayout | null };
  /** Screen pixels per texel. */
  zoom(): number;
  setZoom(z: number | 'fit'): void;
  /** The canvas was resized: redraw when the zoom follows the space ('fit'). */
  resize(): void;
  /** The face rectangle holding a pixel, for painting clipped to one face. */
  faceClipRect(px: number, py: number): UVRectPx | undefined;
}

export function createTextureCanvasService(ctx: StudioContext): TextureCanvasService {
  const svc: TextureCanvasService = {
    attach(wrap) {
      if (typeof ResizeObserver === 'undefined') return () => {};
      const ro = new ResizeObserver(() => svc.resize());
      ro.observe(wrap);
      return () => ro.disconnect();
    },
    render: () => renderCanvas2d(ctx),
    renderMini: () => renderMini3dCanvas(ctx),
    hitTest(ev) {
      const dims = getCanvasTexDims(ctx);
      const canvas = q<HTMLCanvasElement>(ctx, '#st-canvas');
      const r = canvas?.getBoundingClientRect();
      const px = r ? ((ev.clientX - r.left) / Math.max(1, r.width)) * dims.width : 0;
      const py = r ? ((ev.clientY - r.top) / Math.max(1, r.height)) * dims.height : 0;
      return { px, py, face: faceAtTexturePx(ctx, Math.floor(px), Math.floor(py)) };
    },
    dims: () => getCanvasTexDims(ctx),
    zoom: () => effectiveZoom(ctx),
    setZoom(z) {
      ctx.canvasZoom = z;
      renderCanvas2d(ctx);
    },
    resize() {
      if (ctx.canvasZoom === 'fit') renderCanvas2d(ctx);
    },
    faceClipRect: (px, py) => findFaceClipRect2d(ctx, px, py),
  };
  return svc;
}

/** The workspace's texture canvas service, created on first use (lightweight test contexts have none up front). */
export function texCanvasOf(ctx: StudioContext): TextureCanvasService {
  return (ctx.texCanvas ??= createTextureCanvasService(ctx));
}
