// Pointer input on the 3D view: modal transform confirm / cancel, Paint 3D strokes, orbit on empty space, click to
// pick or place, and the hover (brush outline, linked highlight, size / position readout). Hover raycasts are
// batched to one per animation frame. Bound by the viewport panel (viewport.ts) once the renderer exists; every
// listener comes off again on dispose.

import * as THREE from 'three';
import { getElementBounds } from '../../core/model-studio';
import { ensureCompareSnap } from './canvas-2d-renderer';
import { paintAt3dEvent } from './pixel-painter';
import { pushStudioUndo, type StudioContext } from './studio-state-and-shell';
import { formatTexelPoint } from './texel-readout';
import { raycastFloor, raycastMain, update3dHoverCursor } from './viewport-3d';
import {
  applyOrbitKeymap, cancelModalTransform, confirmModalTransform, pickAt3dEvent, placePendingAt3dEvent,
} from './viewport-gizmos';

export interface ViewportPointerInput {
  /** Drops a hover raycast waiting for the next frame (the view was hidden). */
  cancelHover(): void;
  /** Removes every listener and drops a waiting hover raycast. */
  dispose(): void;
}

/** Binds pointer input on the renderer's canvas; `host` is the view (`#st-vp-wrap`) holding the readout. */
export function bindViewportPointer(ctx: StudioContext, host: HTMLElement): ViewportPointerInput {
  const glCanvas = ctx.renderer.domElement;
  const offs: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
    opts?: AddEventListenerOptions,
  ) => {
    target.addEventListener(type, fn as EventListener, opts);
    offs.push(() => target.removeEventListener(type, fn as EventListener, opts));
  };
  const readout = () => host.querySelector<HTMLElement>('#st-vp-readout') ?? document.createElement('div');
  let hoverRafId = 0;
  let pendingHoverEvent: PointerEvent | null = null;
  const cancelHover = () => {
    if (hoverRafId) cancelAnimationFrame(hoverRafId);
    hoverRafId = 0;
    pendingHoverEvent = null;
  };

  on(glCanvas, 'contextmenu', (e) => {
    if (ctx.suppressNextContextMenu || ctx.modalTransform.active) {
      e.preventDefault();
      ctx.suppressNextContextMenu = false;
    }
  });
  on(
    glCanvas,
    'pointerdown',
    (e) => {
      if (ctx.modalTransform.active) {
        if (e.button === 0) {
          e.preventDefault();
          e.stopPropagation();
          confirmModalTransform(ctx);
        } else if (e.button === 2) {
          e.preventDefault();
          e.stopPropagation();
          ctx.suppressNextContextMenu = true;
          cancelModalTransform(ctx);
        }
        return;
      }
      if (ctx.keymapPreset === 'blender' && e.button === 1) {
        e.preventDefault();
        applyOrbitKeymap(ctx, e.shiftKey);
        return;
      }
      if (e.button !== 0) return;
      // A press on a gizmo handle belongs to the gizmo: without this, Ctrl/Shift+drag (snap invert) would also
      // start an orbit pan that follows the cursor, so the handle never moves.
      if (ctx.transform?.axis && ctx.vpTool !== 'paint3d') ctx.orbit.enabled = false;
      if (ctx.vpTool === 'paint3d') {
        const hit = raycastMain(ctx, e);
        if (!hit) {
          if (ctx.keymapPreset === 'default') {
            ctx.tempOrbitLmb = true;
            ctx.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
          }
          return;
        }
        ctx.tempOrbitLmb = false;
        applyOrbitKeymap(ctx, e.shiftKey);
        if (ctx.drawTool !== 'eyedropper') {
          ensureCompareSnap(ctx);
          pushStudioUndo(ctx);
          ctx.pendingPaintUndo = true;
        }
        ctx.painting3d = true;
        ctx.paintVisited = new Set();
        ctx.last3dPx = null;
        paintAt3dEvent(ctx, e, hit);
        return;
      }
      ctx.vpDownAt = [e.clientX, e.clientY];
    },
    { capture: true },
  );

  const flushHoverRaycast = () => {
    hoverRafId = 0;
    const ev = pendingHoverEvent;
    pendingHoverEvent = null;
    if (!ev || !ctx.active || ctx.disposed || ctx.modalTransform.active || ctx.tempOrbitLmb || ctx.transform.dragging) {
      return;
    }
    const hit = raycastMain(ctx, ev);
    // The brush outline only for Paint 3D; the other tools still track the face for the linked highlight.
    update3dHoverCursor(ctx, hit, ctx.vpTool === 'paint3d');
    const ro = readout();
    if (!hit || hit.faceIndex == null) {
      // Over empty space: show where the cursor meets the floor grid, in texels.
      const floor = raycastFloor(ctx, ev);
      if (floor && Math.abs(floor.x) <= 8 && Math.abs(floor.z) <= 8) {
        ro.textContent = `Floor at ${formatTexelPoint(floor.x, null, floor.z)} px`;
        ro.style.display = '';
      } else {
        ro.style.display = 'none';
      }
      return;
    }
    const elId = ctx.triElementIds[hit.faceIndex];
    const el = ctx.store.project.elements.find((x) => x.id === elId);
    if (el) {
      const b = getElementBounds(el);
      const p = hit.point;
      ro.textContent = `${el.name}, ${(b.size[0] * 16).toFixed(1)}×${(b.size[1] * 16).toFixed(1)}×${(b.size[2] * 16).toFixed(1)} px · at ${formatTexelPoint(p.x, p.y, p.z)}`;
      ro.style.display = '';
    } else {
      ro.style.display = 'none';
    }
  };

  on(glCanvas, 'pointermove', (e) => {
    if (ctx.modalTransform.active || ctx.tempOrbitLmb) return;
    if (ctx.painting3d && ctx.vpTool === 'paint3d') {
      const hit = raycastMain(ctx, e);
      update3dHoverCursor(ctx, hit);
      if (hit) paintAt3dEvent(ctx, e, hit);
      return;
    }
    if (ctx.transform.dragging || e.buttons !== 0) return;
    pendingHoverEvent = e;
    if (!hoverRafId) hoverRafId = requestAnimationFrame(flushHoverRaycast);
  });
  on(glCanvas, 'pointerleave', () => {
    cancelHover();
    if (!ctx.modalTransform.active) readout().style.display = 'none';
    update3dHoverCursor(ctx, null);
  });
  on(glCanvas, 'pointerup', (e) => {
    if (ctx.vpTool !== 'paint3d' && e.button === 0 && ctx.vpDownAt && !ctx.transform.dragging) {
      const moved = Math.hypot(e.clientX - ctx.vpDownAt[0], e.clientY - ctx.vpDownAt[1]);
      if (moved < 5 && !ctx.transform.axis && !placePendingAt3dEvent(ctx, e)) pickAt3dEvent(ctx, e);
    }
    ctx.vpDownAt = null;
  });

  return {
    cancelHover,
    dispose() {
      cancelHover();
      for (const off of offs.splice(0)) off();
    },
  };
}
