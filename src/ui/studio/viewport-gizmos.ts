// 3D viewport TransformControls gizmos, Edit/Paint mode switching, Blender modal transforms
// (Grab/Rotate/Scale + axis guides/HUD), camera presets/framing, 3D part picking, and viewport toolbar.

import * as THREE from 'three';
import {
  ROTATION_SNAP_DEG,
  getElementBounds,
  getElementWorldCenter,
  getElementWorldMin,
  gridStepLabel,
  isGridSteps,
  isSnapActive,
  setElementPivot,
  setElementPosition,
  setElementSize,
  snapAngleDeg,
  snapResizedBounds,
  snapTranslationDelta,
  translateElementBy,
  type StudioElement,
  type StudioFaceName,
  type V3,
} from '../../core/model-studio';
import {
  onStudioKeymapChange,
  type BlenderCameraView,
  type ElementTransformSnapshot,
  type ModalTransformDelta,
} from '../../studio/keymap';
import { renderElementProps, renderOutliner } from './outliner-and-inspector';
import {
  cloneElement,
  emitStoreChange,
  pushStudioUndo,
  q, qIn,
  saveSnapPrefs,
  selectedElement,
  snapButtonTitle,
  type StudioContext,
  type ViewportTool,
} from './studio-state-and-shell';
import { selectFace, syncUvEditBar } from './uv-editor-2d';
import {
  getStudioViewportRuntime,
  raycastMain,
  rebuildMeshOnly,
  requestStudioRender,
  syncMaterialPreview,
  syncTransformGizmo,
  toggleDoorTest,
} from './viewport-3d';
import { syncPaintGrid } from './paint-grid-3d';
import { maybeShowSnapHint } from './snap-hint';
import { isStickToSurface, normalAxis, pendingPlacement, setPendingPlacement, setStickToSurface, surfacePlacementCenter } from './surface-placement';
import { setPressed } from './pressed';

import { texCanvasOf } from './services/texture-canvas-service';
export function applyOrbitKeymap(ctx: StudioContext, shiftHeld = false): void {
  if (!ctx.orbit) return;
  if (ctx.modalTransform.active) {
    ctx.orbit.enabled = false;
    return;
  }
  if (ctx.keymapPreset === 'blender') {
    ctx.orbit.mouseButtons = {
      LEFT: null as unknown as THREE.MOUSE,
      MIDDLE: shiftHeld ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
      RIGHT: null as unknown as THREE.MOUSE,
    };
    ctx.orbit.enabled = !ctx.transform?.dragging;
    return;
  }
  if (ctx.vpTool === 'paint3d') {
    ctx.orbit.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  } else {
    ctx.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  }
  ctx.orbit.enabled = !ctx.transform?.dragging;
}

export function toggleGizmoSpace(ctx: StudioContext): void {
  ctx.gizmoSpace = ctx.gizmoSpace === 'world' ? 'local' : 'world';
  const local = ctx.gizmoSpace === 'local';
  const b = q<HTMLButtonElement>(ctx, '#st-gizmo-space');
  b.textContent = local ? 'Local' : 'World';
  setPressed(b, local);
  b.setAttribute('aria-pressed', String(local));
  b.title = `Gizmo axes: ${local ? 'Local' : 'World'}. Click or press X for ${local ? 'World' : 'Local'}`;
  syncTransformGizmo(ctx);
  ctx.cb.onStatus(`Gizmo axes: ${local ? 'Local' : 'World'}`);
}

export function setEditMode(ctx: StudioContext, mode: 'edit' | 'paint'): void {
  ctx.editMode = mode;
  ctx.root.querySelectorAll('#st-mode button').forEach((b) =>
    setPressed(b, (b as HTMLButtonElement).dataset.mode === mode),
  );
  if (mode === 'paint' && ctx.vpTool !== 'paint3d') setViewportTool(ctx, 'paint3d');
  if (mode === 'edit' && ctx.vpTool === 'paint3d') setViewportTool(ctx, 'translate');
  const drawTools = ctx.root.querySelector<HTMLElement>('#st-draw-tools');
  if (drawTools) drawTools.style.opacity = mode === 'paint' ? '1' : '0.45';
  ctx.uvDrag = null;
  ctx.activeCrossSession = null;
  syncUvEditBar(ctx);
  texCanvasOf(ctx).render();
  texCanvasOf(ctx).renderMini();
  ctx.cb.onStatus(mode === 'edit' ? 'Edit mode: drag UV rectangles, click faces' : 'Paint mode: brush on the texture or the 3D model');
}

export function setViewportTool(ctx: StudioContext, tool: ViewportTool): void {
  if (ctx.modalTransform.active) cancelModalTransform(ctx);
  ctx.vpTool = tool;
  if (tool === 'paint3d' && ctx.editMode !== 'paint') setEditMode(ctx, 'paint');
  ctx.root.querySelectorAll('#st-vp-tools button').forEach((b) =>
    setPressed(b, (b as HTMLButtonElement).dataset.vptool === tool),
  );
  syncPaintGrid(ctx);
  if (tool !== 'paint3d') {
    if (ctx.cursor3dMesh && ctx.cursor3dMesh.visible) {
      ctx.cursor3dMesh.visible = false;
      requestStudioRender(ctx);
    }
    ctx.hover3dTexel = null;
  }
  applyOrbitKeymap(ctx, false);
  q(ctx, '#st-vp-wrap').classList.toggle('painting', tool === 'paint3d');
  syncTransformGizmo(ctx);
}

/** Grid step (steps per block) in effect right now, or null when snapping is off (Ctrl inverts the toggle). */
export function activeSnapSteps(ctx: StudioContext): number | null {
  return isSnapActive(ctx.snapGrid, ctx.snapInvert) ? ctx.gridSteps : null;
}

function activeRotationSnap(ctx: StudioContext): number | null {
  return isSnapActive(ctx.snapGrid, ctx.snapInvert) ? ROTATION_SNAP_DEG : null;
}

/** Resizes a part to new local bounds (any part kind). */
function setElementBoundsTo(el: StudioElement, min: V3, max: V3): void {
  setElementSize(el, [max[0] - min[0], max[1] - min[1], max[2] - min[2]]);
  setElementPosition(el, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]);
}

export function applyTransformDrag(ctx: StudioContext): void {
  const base = ctx.dragBaseElement;
  const target = selectedElement(ctx);
  if (!base || !target) return;
  const steps = activeSnapSteps(ctx);
  const proxy = ctx.transformProxy;
  const start = ctx.dragStartPos;
  const raw: V3 = [proxy.position.x - start.x, proxy.position.y - start.y, proxy.position.z - start.z];

  if (ctx.dragPivotSnapshot) {
    const d = snapTranslationDelta(base.pivot, raw, steps);
    const restored = cloneElement(base);
    setElementPivot(restored, [base.pivot[0] + d[0], base.pivot[1] + d[1], base.pivot[2] + d[2]], true);
    Object.assign(target, restored);
    proxy.position.set(start.x + d[0], start.y + d[1], start.z + d[2]);
    rebuildMeshOnly(ctx);
    ctx.pivotMarker.position.set(target.pivot[0], target.pivot[1], target.pivot[2]);
    return;
  }

  if (ctx.vpTool === 'translate') {
    // Snap the part's lowest corner onto the grid, so its edges sit on the grid lines, not just its offset.
    const d = snapTranslationDelta(getElementWorldMin(base), raw, steps);
    const restored = cloneElement(base);
    translateElementBy(restored, d);
    Object.assign(target, restored);
    proxy.position.set(start.x + d[0], start.y + d[1], start.z + d[2]);
    rebuildMeshOnly(ctx);
    ctx.pivotMarker.position.set(target.pivot[0], target.pivot[1], target.pivot[2]);
  } else if (ctx.vpTool === 'scale') {
    const scale: V3 = [Math.max(0.05, proxy.scale.x), Math.max(0.05, proxy.scale.y), Math.max(0.05, proxy.scale.z)];
    const b = getElementBounds(base);
    const next = snapResizedBounds(b.min, b.max, scale, steps);
    const restored = cloneElement(base);
    setElementBoundsTo(restored, next.min, next.max);
    Object.assign(target, restored);
    // Show the snapped size on the gizmo handles too.
    const nb = getElementBounds(target);
    proxy.scale.set(
      b.size[0] > 1e-6 ? nb.size[0] / b.size[0] : 1,
      b.size[1] > 1e-6 ? nb.size[1] / b.size[1] : 1,
      b.size[2] > 1e-6 ? nb.size[2] / b.size[2] : 1,
    );
    rebuildMeshOnly(ctx);
  } else if (ctx.vpTool === 'rotate') {
    const r2d = 180 / Math.PI;
    const inc = activeRotationSnap(ctx);
    target.rotation = [
      snapAngleDeg(proxy.rotation.x * r2d, inc),
      snapAngleDeg(proxy.rotation.y * r2d, inc),
      snapAngleDeg(proxy.rotation.z * r2d, inc),
    ];
    proxy.rotation.set(target.rotation[0] / r2d, target.rotation[1] / r2d, target.rotation[2] / r2d);
    rebuildMeshOnly(ctx);
  }
}

/** Re-applies the gizmo drag or the modal transform after the snap state changed mid-drag (Ctrl pressed/released). */
export function reapplyActiveTransform(ctx: StudioContext): void {
  if (ctx.transform?.dragging && ctx.dragBaseElement) {
    applyTransformDrag(ctx);
    requestStudioRender(ctx);
  } else if (ctx.modalTransform.active && ctx.modalTransform.snapshot && ctx.modalTransform.mode !== 'idle') {
    applyModalDeltaToSelected(ctx, ctx.modalTransform.snapshot, ctx.modalTransform.delta, ctx.modalTransform.mode);
    updateModalGuidesAndHud(ctx);
  }
}

/** Ctrl held or released: inverts snapping while it is down. */
export function setSnapInvert(ctx: StudioContext, held: boolean): void {
  if (ctx.snapInvert === held) return;
  ctx.snapInvert = held;
  reapplyActiveTransform(ctx);
}

/** Mirrors the snap toggle and grid step into the viewport controls, inspector steps and preferences. */
export function syncSnapControls(ctx: StudioContext): void {
  const btn = ctx.root.querySelector<HTMLButtonElement>('#st-snap-grid');
  if (btn) {
    setPressed(btn, ctx.snapGrid);
    btn.setAttribute('aria-pressed', String(ctx.snapGrid));
    btn.title = snapButtonTitle(ctx.snapGrid, ctx.gridSteps);
  }
  const sel = ctx.root.querySelector<HTMLSelectElement>('#st-snap-step');
  if (sel) sel.value = String(ctx.gridSteps);
  saveSnapPrefs(ctx.snapGrid, ctx.gridSteps);
  renderElementProps(ctx);
}

export function setBlenderCameraView(ctx: StudioContext, view: BlenderCameraView): void {
  const dist = Math.max(1.2, ctx.camera.position.distanceTo(ctx.orbit.target) || 2.1);
  const target = ctx.orbit.target.clone();
  const offset = new THREE.Vector3(0, 0, dist);
  if (view === 'back') offset.set(0, 0, -dist);
  else if (view === 'right') offset.set(dist, 0, 0);
  else if (view === 'left') offset.set(-dist, 0, 0);
  else if (view === 'top') offset.set(0, dist, 0.001);
  else if (view === 'bottom') offset.set(0, -dist, -0.001);
  ctx.camera.position.copy(target).add(offset);
  ctx.orbit.update();
  requestStudioRender(ctx);
  ctx.cb.onStatus(`Camera: ${view[0]!.toUpperCase()}${view.slice(1)}`);
}

/**
 * Frames the whole model (at least the 1x1x1 block cell), keeping the current view direction. Used when a block is
 * opened, so a 2x3x2 block does not start with the camera inside it.
 */
export function frameWholeModel(ctx: StudioContext): void {
  const min = [-0.5, -0.5, -0.5], max = [0.5, 0.5, 0.5];
  for (const el of ctx.store.project.elements) {
    if (el.visible === false) continue;
    const b = getElementBounds(el);
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, b.center[a]! - b.size[a]! / 2);
      max[a] = Math.max(max[a]!, b.center[a]! + b.size[a]! / 2);
    }
  }
  const center = [0, 1, 2].map((a) => (min[a]! + max[a]!) / 2);
  const radius = Math.max(0.45, Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) * 0.85);
  const dir = ctx.camera.position.clone().sub(ctx.orbit.target);
  if (dir.lengthSq() < 1e-4) dir.set(1.3, 1.05, 1.55);
  dir.normalize();
  ctx.orbit.target.set(center[0]!, center[1]!, center[2]!);
  ctx.camera.position.copy(ctx.orbit.target).addScaledVector(dir, radius * 2.2);
  ctx.orbit.update();
  requestStudioRender(ctx);
}

export function frameSelectedPart(ctx: StudioContext): void {
  const sel = selectedElement(ctx);
  if (!sel) {
    frameWholeModel(ctx);
    ctx.cb.onStatus('Framed the whole model');
    return;
  }
  const center = getElementWorldCenter(sel);
  const b = getElementBounds(sel);
  // Small parts get a floor on the framing radius so thin pieces keep some context around them.
  const radius = Math.max(0.45, Math.hypot(b.size[0], b.size[1], b.size[2]) * 0.85);
  const dir = ctx.camera.position.clone().sub(ctx.orbit.target);
  if (dir.lengthSq() < 1e-4) dir.set(0.6, 0.5, 0.7);
  dir.normalize();
  ctx.orbit.target.set(center[0], center[1], center[2]);
  ctx.camera.position.copy(ctx.orbit.target).addScaledVector(dir, radius * 2.2);
  ctx.orbit.update();
  requestStudioRender(ctx);
  ctx.cb.onStatus(`Framed "${sel.name}"`);
}

export function captureElementSnapshot(el: StudioElement): ElementTransformSnapshot {
  const b = getElementBounds(el);
  const c = getElementWorldCenter(el);
  return {
    elementId: el.id,
    originalElement: cloneElement(el),
    position: [c[0] * 16, c[1] * 16, c[2] * 16],
    size: [b.size[0] * 16, b.size[1] * 16, b.size[2] * 16],
    rotation: [el.rotation[0], el.rotation[1], el.rotation[2]],
  };
}

export function applyModalDeltaToSelected(
  ctx: StudioContext,
  snap: ElementTransformSnapshot,
  delta: ModalTransformDelta,
  mode: 'grab' | 'rotate' | 'scale',
): void {
  const target = ctx.store.project.elements.find((x) => x.id === snap.elementId);
  if (!target) return;
  const original = snap.originalElement as StudioElement;
  const restored = cloneElement(original);
  const steps = activeSnapSteps(ctx);
  if (mode === 'grab') {
    const raw: V3 = [delta.translate[0] / 16, delta.translate[1] / 16, delta.translate[2] / 16];
    translateElementBy(restored, snapTranslationDelta(getElementWorldMin(original), raw, steps));
  } else if (mode === 'rotate') {
    const inc = activeRotationSnap(ctx);
    restored.rotation = [0, 1, 2].map((i) =>
      delta.rotateDeg[i] ? snapAngleDeg(snap.rotation[i]! + delta.rotateDeg[i]!, inc) : snap.rotation[i]!,
    ) as V3;
  } else if (mode === 'scale') {
    const b = getElementBounds(original);
    const next = snapResizedBounds(b.min, b.max, [delta.scale[0], delta.scale[1], delta.scale[2]], steps);
    setElementBoundsTo(restored, next.min, next.max);
  }
  Object.assign(target, restored);
  rebuildMeshOnly(ctx);
  ctx.pivotMarker.position.set(target.pivot[0], target.pivot[1], target.pivot[2]);
  renderElementProps(ctx);
}

export function updateModalGuidesAndHud(ctx: StudioContext): void {
  const ro = ctx.root.querySelector<HTMLElement>('#st-vp-readout');
  if (ro) {
    if (ctx.modalTransform.active) {
      const steps = activeSnapSteps(ctx);
      const snapText = steps ? `Snap ${gridStepLabel(steps)}` : 'Snap off';
      ro.textContent = `${ctx.modalTransform.formatHud()}  |  ${snapText} (Ctrl inverts)`;
      ro.style.display = '';
      ro.classList.add('modal-active');
    } else {
      ro.classList.remove('modal-active');
      ro.style.display = 'none';
    }
  }
  const grp = ctx.axisGuideGroup;
  if (!grp) return;
  while (grp.children.length > 0) {
    const ch = grp.children.pop() as THREE.Line;
    ch.geometry?.dispose?.();
    (ch.material as THREE.Material | undefined)?.dispose?.();
  }
  const lock = ctx.modalTransform.axisLock;
  if (!ctx.modalTransform.active || !lock) {
    grp.visible = false;
    requestStudioRender(ctx);
    return;
  }
  const sel = selectedElement(ctx);
  const c = sel ? getElementWorldCenter(sel) : ([0, 0, 0] as V3);
  const axes: Array<'x' | 'y' | 'z'> =
    lock === 'x' || lock === 'y' || lock === 'z'
      ? [lock]
      : lock === 'yz'
      ? ['y', 'z']
      : lock === 'xz'
      ? ['x', 'z']
      : ['x', 'y'];
  const colors: Record<'x' | 'y' | 'z', number> = { x: 0xef4444, y: 0x22c55e, z: 0x3b82f6 };
  const halfLen = 4;
  for (const ax of axes) {
    const pts =
      ax === 'x'
        ? [new THREE.Vector3(c[0] - halfLen, c[1], c[2]), new THREE.Vector3(c[0] + halfLen, c[1], c[2])]
        : ax === 'y'
        ? [new THREE.Vector3(c[0], c[1] - halfLen, c[2]), new THREE.Vector3(c[0], c[1] + halfLen, c[2])]
        : [new THREE.Vector3(c[0], c[1], c[2] - halfLen), new THREE.Vector3(c[0], c[1], c[2] + halfLen)];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: colors[ax], depthTest: false, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    line.renderOrder = 30;
    grp.add(line);
  }
  grp.visible = true;
  requestStudioRender(ctx);
}

export function startModalTransform(ctx: StudioContext, mode: 'grab' | 'rotate' | 'scale'): void {
  const sel = selectedElement(ctx);
  if (!sel || sel.locked) {
    ctx.cb.onStatus(sel?.locked ? `"${sel.name}" is locked` : 'Select a 3D part first');
    return;
  }
  if (ctx.modalTransform.active) cancelModalTransform(ctx);
  ctx.modalTransform.start(mode, captureElementSnapshot(sel), ctx.lastClientPointer);
  ctx.transform.detach();
  applyOrbitKeymap(ctx, false);
  updateModalGuidesAndHud(ctx);
  maybeShowSnapHint(ctx);
}

export function confirmModalTransform(ctx: StudioContext): void {
  const res = ctx.modalTransform.confirm();
  if (!res) return;
  const target = ctx.store.project.elements.find((x) => x.id === res.snapshot.elementId);
  if (target) {
    Object.assign(target, cloneElement(res.snapshot.originalElement as StudioElement));
    pushStudioUndo(ctx);
    applyModalDeltaToSelected(ctx, res.snapshot, res.delta, res.mode);
  }
  updateModalGuidesAndHud(ctx);
  applyOrbitKeymap(ctx, false);
  ctx.syncAll();
  emitStoreChange(ctx, 'paint');
}

export function cancelModalTransform(ctx: StudioContext): void {
  const snap = ctx.modalTransform.cancel();
  if (!snap) return;
  const target = ctx.store.project.elements.find((x) => x.id === snap.elementId);
  if (target) {
    Object.assign(target, cloneElement(snap.originalElement as StudioElement));
  }
  updateModalGuidesAndHud(ctx);
  applyOrbitKeymap(ctx, false);
  ctx.syncAll();
}

/**
 * Places the part waiting from "Stick to surface" flush on the face under the click.
 * Returns false when no part is waiting, so the click is handled as a normal pick.
 */
export function placePendingAt3dEvent(ctx: StudioContext, e: PointerEvent): boolean {
  const id = pendingPlacement(ctx);
  if (!id) return false;
  const el = ctx.store.project.elements.find((x) => x.id === id);
  if (!el) {
    setPendingPlacement(ctx, null);
    return false;
  }
  // The new part may cover the click; take the first hit on any other part.
  const first = raycastMain(ctx, e);
  const hits = first && ctx.mainMesh ? ctx.raycaster.intersectObject(ctx.mainMesh, false) : [];
  const hit = hits.find((h) => h.faceIndex != null && ctx.triElementIds[h.faceIndex] !== id);
  if (!hit || !hit.face || !ctx.mainMesh) {
    ctx.cb.onStatus(`Click a face of another part to place "${el.name}", or press Esc to leave it where it is`);
    return true;
  }
  const n = hit.face.normal.clone().transformDirection(ctx.mainMesh.matrixWorld);
  const { axis, sign } = normalAxis(n);
  const size = getElementBounds(el).size;
  const center = surfacePlacementCenter([hit.point.x, hit.point.y, hit.point.z], axis, sign, size, activeSnapSteps(ctx));
  setElementPosition(el, center);
  setPendingPlacement(ctx, null);
  ctx.store.selectedPartId = el.id;
  rebuildMeshOnly(ctx);
  syncTransformGizmo(ctx);
  renderOutliner(ctx);
  renderElementProps(ctx);
  texCanvasOf(ctx).render();
  emitStoreChange(ctx, 'paint');
  ctx.cb.onStatus(`Placed "${el.name}" on the surface`);
  return true;
}

/** Leaves a waiting part where it was created. */
export function cancelPendingPlacement(ctx: StudioContext): boolean {
  if (!pendingPlacement(ctx)) return false;
  setPendingPlacement(ctx, null);
  ctx.cb.onStatus('Placement cancelled; the part stays where it was added');
  return true;
}

export function pickAt3dEvent(ctx: StudioContext, e: PointerEvent): void {
  const hit = raycastMain(ctx, e);
  if (!hit || hit.faceIndex == null) return;
  const elId = ctx.triElementIds[hit.faceIndex];
  const face = ctx.triFaceNames[hit.faceIndex] ?? '';
  const el = ctx.store.project.elements.find((x) => x.id === elId);
  if (elId && elId !== ctx.store.selectedPartId) {
    ctx.store.selectedPartId = elId;
    renderOutliner(ctx);
    renderElementProps(ctx);
    rebuildMeshOnly(ctx);
    syncTransformGizmo(ctx);
    texCanvasOf(ctx).render();
  }
  if (el?.kind === 'cylinder' && (face === 'side' || face === 'top' || face === 'bottom')) {
    ctx.selectedCylSurface = face;
    syncUvEditBar(ctx);
    texCanvasOf(ctx).render();
  } else if (face && el?.kind === 'box') {
    selectFace(ctx, face as StudioFaceName);
  } else if (el?.kind === 'mesh') {
    syncUvEditBar(ctx);
    texCanvasOf(ctx).render();
  }
}

export function bindViewportToolbarAndGizmos(ctx: StudioContext, host: ParentNode): void {
  applyOrbitKeymap(ctx, false);
  ctx.unsubKeymap?.();
  ctx.unsubKeymap = onStudioKeymapChange((preset) => {
    ctx.keymapPreset = preset;
    if (ctx.modalTransform.active) cancelModalTransform(ctx);
    applyOrbitKeymap(ctx, false);
  });

  const rt = getStudioViewportRuntime(ctx);
  // The undo step is taken on the first movement, so a click on the gizmo that moves nothing leaves the history
  // (and the redo stack) alone.
  let undoPending = false;
  const onDragChanged = (ev: unknown) => {
    const dragging = Boolean((ev as { value?: unknown })?.value);
    ctx.orbit.enabled = !dragging;
    if (dragging) {
      undoPending = true;
      const el = selectedElement(ctx);
      ctx.dragStartPos.copy(ctx.transformProxy.position);
      ctx.dragBaseElement = el ? cloneElement(el) : null;
      ctx.dragStartSize = el ? getElementBounds(el).size : [0, 0, 0];
      ctx.dragPivotSnapshot = ctx.vpTool === 'pivot';
      ctx.transformProxy.scale.set(1, 1, 1);
      maybeShowSnapHint(ctx);
      requestStudioRender(ctx);
    } else {
      const moved = !undoPending;
      undoPending = false;
      ctx.dragBaseElement = null;
      ctx.dragPivotSnapshot = false;
      ctx.transformProxy.scale.set(1, 1, 1);
      syncTransformGizmo(ctx);
      renderElementProps(ctx);
      texCanvasOf(ctx).render();
      if (moved) emitStoreChange(ctx, 'paint');
      requestStudioRender(ctx);
    }
  };
  const onObjectChange = () => {
    if (undoPending) {
      undoPending = false;
      pushStudioUndo(ctx);
    }
    applyTransformDrag(ctx);
  };
  rt.onTransformDragChanged = onDragChanged;
  rt.onTransformObjectChange = onObjectChange;
  ctx.transform.addEventListener('dragging-changed', onDragChanged as never);
  ctx.transform.addEventListener('objectChange', onObjectChange);

  qIn(host, '#st-mode').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mode]');
    if (b) setEditMode(ctx, b.dataset.mode as 'edit' | 'paint');
  });
  qIn(host, '#st-grid-vis').addEventListener('click', (e) => {
    const on = !(e.currentTarget as HTMLElement).classList.contains('on');
    setPressed(e.currentTarget as HTMLElement, on);
    if (ctx.floorGrid) ctx.floorGrid.visible = on;
    requestStudioRender(ctx);
  });
  qIn(host, '#st-vp-tools').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-vptool]');
    if (btn) setViewportTool(ctx, btn.dataset.vptool as ViewportTool);
  });
  qIn(host, '#st-gizmo-space').addEventListener('click', () => toggleGizmoSpace(ctx));
  qIn(host, '#st-stick').addEventListener('click', (e) => {
    const on = !isStickToSurface();
    setStickToSurface(on);
    const b = e.currentTarget as HTMLButtonElement;
    setPressed(b, on);
    b.setAttribute('aria-pressed', String(on));
    if (!on) setPendingPlacement(ctx, null);
    ctx.cb.onStatus(on ? 'Stick to surface on: new parts are placed on the face you click' : 'Stick to surface off');
  });
  qIn(host, '#st-snap-grid').addEventListener('click', () => {
    ctx.snapGrid = !ctx.snapGrid;
    syncSnapControls(ctx);
    ctx.cb.onStatus(ctx.snapGrid ? `Snap on (${gridStepLabel(ctx.gridSteps)} block)` : 'Snap off');
  });
  qIn(host, '#st-snap-step').addEventListener('change', (e) => {
    const n = Number((e.target as HTMLSelectElement).value);
    if (!isGridSteps(n)) return;
    ctx.gridSteps = n;
    ctx.snapGrid = true;
    syncSnapControls(ctx);
    ctx.cb.onStatus(`Snap on, grid step ${gridStepLabel(n)} block`);
  });
  qIn(host, '#st-prev-state').addEventListener('click', (e) => {
    ctx.previewInactive = !ctx.previewInactive;
    const b = e.currentTarget as HTMLButtonElement;
    setPressed(b, ctx.previewInactive);
    b.textContent = ctx.previewInactive ? 'State: Inactive (Off)' : 'State: Active';
    syncMaterialPreview(ctx);
  });
  qIn(host, '#st-wire-vis').addEventListener('click', (e) => {
    ctx.showMeshWire = !ctx.showMeshWire;
    setPressed(e.currentTarget as HTMLButtonElement, ctx.showMeshWire);
    rebuildMeshOnly(ctx);
  });
  qIn(host, '#st-paint-grid').addEventListener('click', (e) => {
    ctx.showPaintGrid3d = !ctx.showPaintGrid3d;
    setPressed(e.currentTarget as HTMLButtonElement, ctx.showPaintGrid3d);
    syncPaintGrid(ctx);
    ctx.cb.onStatus(ctx.showPaintGrid3d ? 'Pixel grid on the model while painting' : 'Pixel grid off');
  });
  qIn(host, '#st-door-test').addEventListener('click', () => toggleDoorTest(ctx));
  qIn(host, '#st-auto-rot').addEventListener('click', (e) => {
    ctx.autoRotate = !ctx.autoRotate;
    ctx.orbit.autoRotate = ctx.autoRotate;
    setPressed(e.currentTarget as HTMLButtonElement, ctx.autoRotate);
    requestStudioRender(ctx);
  });
  qIn(host, '#st-cell-vis').addEventListener('click', (e) => {
    ctx.showCellBounds = !ctx.showCellBounds;
    // Only the 1x1x1 cell wireframe: the floor grid and origin axes have their own toggles.
    const cell = ctx.boundsGroup.getObjectByName('cell-bounds');
    if (cell) cell.visible = ctx.showCellBounds;
    setPressed(e.currentTarget as HTMLButtonElement, ctx.showCellBounds);
    requestStudioRender(ctx);
  });
  qIn(host, '#st-cam-btns').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-cam]');
    if (!btn) return;
    const c = btn.dataset.cam;
    if (c === 'fit') {
      frameSelectedPart(ctx);
      return;
    }
    if (c === 'front') ctx.camera.position.set(0, 0.08, 2.0);
    else if (c === 'top') ctx.camera.position.set(0, 2.1, 0.05);
    else if (c === 'side') ctx.camera.position.set(2.0, 0.08, 0);
    else ctx.camera.position.set(1.3, 1.05, 1.55);
    ctx.orbit.target.set(0, 0, 0);
    ctx.orbit.update();
    requestStudioRender(ctx);
  });
}
