// The 3D view's renderer as a service (docs/architecture/ui-modules.md, step 6). Windows, tools and commands call it
// to ask for a frame, pick what is under the pointer, refresh the overlays and frame the camera, instead of reaching
// into the shared context. This first version wraps viewport-3d.ts and viewport-gizmos.ts; the viewport panel will
// own the canvas and the render loop later.

import type * as THREE from 'three';
import type { BlenderCameraView } from '../../../studio/keymap';
import { canvasBackgroundColor } from '../../../core/preferences';
import {
  allocateGpuTextures, clearStudioRenderFlag, raycastFloor, raycastMain, rebuildMeshOnly, requestStudioRender,
  resizeViewport, shouldStudioRenderFrame, syncGpuTextures, syncHoverFaceOverlay, syncSelectedFaceOverlay,
  syncTransformGizmo, update3dHoverCursor, updateDoorTest,
} from '../viewport-3d';
import { frameSelectedPart, frameWholeModel, setBlenderCameraView } from '../viewport-gizmos';
import { activeTextureSlotId, findTextureSlot } from '../../../core/model-studio';
import type { StudioContext } from '../studio-state-and-shell';

export interface ViewportFaceHit {
  elementId: string;
  face: string;
  slotId: string;
  /** Texel on that face's texture. */
  px: number;
  py: number;
  point: [number, number, number];
}

export type ViewportFrameTarget = 'model' | 'selection' | BlenderCameraView;

export interface ViewportService {
  /**
   * Starts the render loop: one animation frame queued at a time, drawing only when something asked for a frame (or
   * the turntable, a door test or a gizmo drag is running). Does nothing while the view is hidden or not built yet.
   */
  start(): void;
  /** Stops the render loop (the view was hidden or disposed). */
  stop(): void;
  /** Draws a frame right now, outside the loop (the view was just shown). */
  renderNow(): void;
  /** Asks for a frame; the render loop draws at most one per animation frame, and none while idle. */
  requestRender(): void;
  /** The view's box changed size. */
  resize(): void;
  /** The model hit under a pointer, or null. */
  pick(ev: PointerEvent): THREE.Intersection | null;
  /** The part, face and texel under a pointer, or null. */
  pickFace(ev: PointerEvent): ViewportFaceHit | null;
  /** The point on the floor grid under a pointer. */
  pickFloor(ev: PointerEvent): THREE.Vector3 | null;
  /** Tracks the hover from a pick; `showCursor` draws the Paint 3D brush outline. */
  hover(hit: THREE.Intersection | null, showCursor?: boolean): void;
  /** Outlines a face as hovered (the linked highlight from the texture editor), or clears it. */
  setHoverFace(target: { elementId: string; face: string } | null): void;
  /** Redraws the selected face overlay and the transform gizmo after the selection changed. */
  syncSelection(): void;
  /** Rebuilds the model mesh after its parts changed. */
  rebuildMesh(): void;
  /** Uploads the textures again; `realloc` when their number or sizes changed. */
  syncTextures(realloc?: boolean): void;
  /** Points the camera at the whole model, the selected part, or a named view. */
  frame(target: ViewportFrameTarget): void;
}

/** The canvas background set by Preferences > Appearance (`--canvas-bg` on the root element), grey by default. */
function canvasBgFromDocument(): string {
  const v = typeof document !== 'undefined' ? document.documentElement?.style?.getPropertyValue?.('--canvas-bg') : '';
  return (v && v.trim()) || canvasBackgroundColor('grey');
}

export function createViewportService(ctx: StudioContext): ViewportService {
  let shownBg = '';
  /** Applies the canvas background setting to the scene; `redraw` asks for a frame when it changed. */
  const syncBackground = (redraw: boolean) => {
    const bg = canvasBgFromDocument();
    if (bg === shownBg) return;
    shownBg = bg;
    (ctx.scene.background as THREE.Color | null)?.set?.(bg);
    if (redraw) requestStudioRender(ctx);
  };
  const tick = () => {
    ctx.raf = 0;
    if (!ctx.active || ctx.disposed) return;
    // Follow the canvas background setting without a reload.
    syncBackground(true);
    const doorMovingBefore = Boolean(ctx.doorVec) && Math.abs(ctx.doorProgress - ctx.doorTarget) > 1e-4;
    updateDoorTest(ctx);
    if (ctx.autoRotate) ctx.orbit.update();
    if (shouldStudioRenderFrame(ctx) || doorMovingBefore) {
      ctx.renderer.render(ctx.scene, ctx.camera);
      clearStudioRenderFlag(ctx);
    }
    if (ctx.active && !ctx.disposed) ctx.raf = requestAnimationFrame(tick);
  };
  const svc: ViewportService = {
    start() {
      if (ctx.raf || !ctx.active || ctx.disposed || !ctx.mounted || !ctx.renderer) return;
      ctx.raf = requestAnimationFrame(tick);
    },
    stop() {
      if (ctx.raf) cancelAnimationFrame(ctx.raf);
      ctx.raf = 0;
    },
    renderNow() {
      if (!ctx.renderer) return;
      syncBackground(false);
      ctx.renderer.render(ctx.scene, ctx.camera);
      clearStudioRenderFlag(ctx);
    },
    requestRender: () => requestStudioRender(ctx),
    resize: () => resizeViewport(ctx),
    pick: (ev) => (ctx.renderer ? raycastMain(ctx, ev) : null),
    pickFace(ev) {
      const hit = svc.pick(ev);
      if (!hit || hit.faceIndex == null || !hit.uv) return null;
      const proj = ctx.store.project;
      const slotId = ctx.triTextureIds[hit.faceIndex] ?? activeTextureSlotId(proj);
      const { width: w, height: h } = findTextureSlot(proj, slotId);
      const u = hit.uv.x - Math.floor(hit.uv.x);
      const v = hit.uv.y - Math.floor(hit.uv.y);
      return {
        elementId: ctx.triElementIds[hit.faceIndex] ?? '',
        face: ctx.triFaceNames[hit.faceIndex] ?? '',
        slotId,
        px: Math.min(w - 1, Math.max(0, Math.floor(u * w))),
        py: Math.min(h - 1, Math.max(0, Math.floor((1 - v) * h))),
        point: [hit.point.x, hit.point.y, hit.point.z],
      };
    },
    pickFloor: (ev) => (ctx.renderer ? raycastFloor(ctx, ev) : null),
    hover: (hit, showCursor = true) => update3dHoverCursor(ctx, hit, showCursor),
    setHoverFace: (target) => syncHoverFaceOverlay(ctx, target),
    syncSelection() {
      syncSelectedFaceOverlay(ctx);
      syncTransformGizmo(ctx);
      requestStudioRender(ctx);
    },
    rebuildMesh: () => rebuildMeshOnly(ctx),
    syncTextures(realloc = false) {
      if (realloc) allocateGpuTextures(ctx);
      else syncGpuTextures(ctx);
      requestStudioRender(ctx);
    },
    frame(target) {
      if (target === 'model') frameWholeModel(ctx);
      else if (target === 'selection') frameSelectedPart(ctx);
      else setBlenderCameraView(ctx, target);
    },
  };
  return svc;
}

/** The workspace's viewport service, created on first use (lightweight test contexts have none up front). */
export function viewportOf(ctx: StudioContext): ViewportService {
  return (ctx.viewportSvc ??= createViewportService(ctx));
}
