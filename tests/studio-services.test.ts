import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createPresetProject } from '../src/core/model-studio';
import { getCanvasTexDims } from '../src/ui/studio/canvas-2d-renderer';
import { createTextureCanvasService } from '../src/ui/studio/services/texture-canvas-service';
import { createViewportService } from '../src/ui/studio/services/viewport-service';
import { getStudioViewportRuntime } from '../src/ui/studio/viewport-3d';
import type { StudioContext } from '../src/ui/studio/studio-state-and-shell';

function fakeCtx(canvasRect = { left: 100, top: 50, width: 200, height: 200 }) {
  const canvas = { getBoundingClientRect: () => canvasRect };
  return {
    root: { querySelector: (sel: string) => (sel === '#st-canvas' ? canvas : null) },
    store: { project: createPresetProject(), selectedPartId: null },
    canvasZoom: 'fit',
    showAllUvs: true,
    triElementIds: [] as string[],
    triFaceNames: [] as string[],
    triTextureIds: [] as string[],
  } as unknown as StudioContext;
}

describe('texture canvas service', () => {
  it('turns a pointer into a canvas pixel and the face there', () => {
    const ctx = fakeCtx();
    const svc = createTextureCanvasService(ctx);
    const dims = svc.dims();
    expect(dims).toEqual(getCanvasTexDims(ctx));
    // The middle of the canvas box is the middle of the texture.
    const mid = svc.hitTest({ clientX: 200, clientY: 150 });
    expect(mid.px).toBeCloseTo(dims.width / 2);
    expect(mid.py).toBeCloseTo(dims.height / 2);
    const corner = svc.hitTest({ clientX: 100, clientY: 50 });
    expect([corner.px, corner.py]).toEqual([0, 0]);
    // The face is whatever the renderer's own lookup says for that texel.
    for (const hit of [mid, corner]) {
      if (hit.face) expect(hit.face).toHaveProperty('elementId');
    }
  });

  it('keeps the zoom on the context', () => {
    const ctx = fakeCtx();
    const svc = createTextureCanvasService(ctx);
    // No DOM to draw into here: rendering is a no-op on this fake, so only the state is checked.
    try { svc.setZoom(4); } catch { /* no canvas to draw on */ }
    expect(ctx.canvasZoom).toBe(4);
    expect(svc.zoom()).toBe(4);
  });
});

describe('viewport service', () => {
  it('reads the part, face and texel from a pick', () => {
    const ctx = fakeCtx();
    const slotId = ctx.store.project.textures?.[0]?.id ?? '';
    (ctx as any).triElementIds = ['part-a'];
    (ctx as any).triFaceNames = ['up'];
    (ctx as any).triTextureIds = [slotId];
    const svc = createViewportService(ctx);
    const hit = { faceIndex: 0, uv: new THREE.Vector2(0.25, 0.75), point: new THREE.Vector3(1, 2, 3) } as THREE.Intersection;
    svc.pick = vi.fn(() => hit);
    const face = svc.pickFace({} as PointerEvent)!;
    const w = ctx.store.project.textures?.[0]?.width ?? ctx.store.project.texture.width;
    const h = ctx.store.project.textures?.[0]?.height ?? ctx.store.project.texture.height;
    expect(face).toMatchObject({ elementId: 'part-a', face: 'up', px: Math.floor(0.25 * w), py: Math.floor(0.25 * h), point: [1, 2, 3] });
    svc.pick = vi.fn(() => null);
    expect(svc.pickFace({} as PointerEvent)).toBeNull();
  });

  it('asks for a frame without rendering, and picks nothing before the view exists', () => {
    const ctx = fakeCtx();
    const svc = createViewportService(ctx);
    getStudioViewportRuntime(ctx).needsRender = false;
    svc.requestRender();
    expect(getStudioViewportRuntime(ctx).needsRender).toBe(true);
    expect(svc.pick({} as PointerEvent)).toBeNull();
    expect(svc.pickFloor({} as PointerEvent)).toBeNull();
  });
});

describe('viewport service render loop', () => {
  it('keeps one frame queued, draws only when asked, and stops cleanly', () => {
    const queue = new Map<number, FrameRequestCallback>();
    let next = 1;
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => { queue.set(next, cb); return next++; }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = ((id: number) => { queue.delete(id); }) as typeof cancelAnimationFrame;
    const step = () => {
      const first = [...queue][0];
      if (!first) throw new Error('no frame queued');
      queue.delete(first[0]);
      first[1](0);
    };
    try {
      const ctx = fakeCtx() as any;
      const render = vi.fn();
      Object.assign(ctx, {
        renderer: { render }, scene: { background: null }, camera: {}, orbit: { update: vi.fn() },
        active: true, mounted: true, disposed: false, raf: 0, autoRotate: false,
        doorVec: null, doorProgress: 0, doorTarget: 0, transform: null, modalTransform: { active: false },
      });
      const svc = createViewportService(ctx as StudioContext);
      svc.renderNow();
      expect(render).toHaveBeenCalledTimes(1);
      svc.start();
      svc.start(); // already running: still one frame queued
      expect(queue.size).toBe(1);
      for (let i = 0; i < 3; i++) step();
      expect(render).toHaveBeenCalledTimes(1); // idle frames draw nothing
      expect(queue.size).toBe(1);
      svc.requestRender();
      step();
      expect(render).toHaveBeenCalledTimes(2);
      svc.stop();
      expect(queue.size).toBe(0);
      expect(ctx.raf).toBe(0);
      ctx.active = false;
      svc.start(); // hidden: does not start
      expect(queue.size).toBe(0);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });
});
