// 2D & 3D pixel painting, unfolded 6-face cross sessions, CompactColorPicker & brush/layer/cubemap
// controls, 2D canvas zoom/pan/stroke/shape/shift handlers, and procedural UV stamps.

import type * as THREE from 'three';
import {
  CUBE_CROSS_LAYOUT, activeTextureSlotId, applyCrossBufferToSlots, composeCubeCross, cubeCrossCellAt, cubeFaceTargets, cubeCrossTexelAt,
  detectCubeMapping, dimGlowColor, elementUvRects, facesDifferingFromForward, planCubeCross, readPixel,
  resizeProjectTexture, scaleCubeFaceTextures, stampBevel, stampHazardStripes, stampRivets, switchCubeMapping,
  type CubeMappingMode, type StudioFaceName, type StudioTexture, type TextureLayer, type UVRectPx,
} from '../../core/model-studio';
import {
  applyShapeTool, bucketFill, shiftTexturePixels, stampBrushDab, strokeBrushLine,
  type PixelPaintOpts, type PixelTool, type SymmetryMode,
} from '../../core/pixel-paint';
import { blockThumbCache } from '../block-thumb-renderer';
import { CompactColorPicker } from '../components/color-picker';
import {
  captureCompareSnap, effectiveZoom, ensureCompareSnap, findFaceClipRect2d,
  findFaceClipRect3d, getCanvasTexDims, getCurrentPaletteRgba, renderCanvas2d, renderMini3dCanvas,
  texSizeReference,
} from './canvas-2d-renderer';
import {
  ZOOM_STEPS, emitStoreChange, hexToRgba, isCrossMode, pushStudioUndo, q, qIn,
  refreshActiveBlockThumb, rgbaToHex, selectedElement, syncLayerButtons,
  type DrawTool, type StudioContext, type ViewLayoutMode,
} from './studio-state-and-shell';
import { selectTextureSlot, uvHoverCursor, uvPointerDown, uvPointerMove, uvPointerUp } from './uv-editor-2d';
import { setEditMode } from './viewport-gizmos';
import { setPressed } from './pressed';

import { viewportOf } from './services/viewport-service';
/** Edit mode that was on before the 3D layout switched to Paint, restored when leaving it. */
const EDIT_MODE_BEFORE_3D = new WeakMap<StudioContext, 'edit' | 'paint'>();

export function setViewLayout(ctx: StudioContext, mode: ViewLayoutMode): void {
  ctx.viewLayout = mode;
  const main = ctx.root.querySelector<HTMLElement>('.st-main');
  if (main) {
    main.classList.toggle('layout-2d', mode === '2d');
    main.classList.toggle('layout-3d', mode === '3d');
  }
  ctx.root.querySelectorAll('#st-view-layout button[data-view]').forEach((b) =>
    setPressed(b, (b as HTMLButtonElement).dataset.view === mode),
  );
  if (mode === '3d') {
    if (ctx.editMode !== 'paint') {
      EDIT_MODE_BEFORE_3D.set(ctx, ctx.editMode);
      setEditMode(ctx, 'paint');
    }
  } else {
    const before = EDIT_MODE_BEFORE_3D.get(ctx);
    EDIT_MODE_BEFORE_3D.delete(ctx);
    if (before && before !== ctx.editMode) setEditMode(ctx, before);
  }
  viewportOf(ctx).resize();
  renderCanvas2d(ctx);
  renderMini3dCanvas(ctx);
}

/** Eyedropper result: a fully transparent pixel keeps the current colour instead of picking black. */
function pickColor(ctx: StudioContext, rgba: readonly [number, number, number, number]): void {
  if (rgba[3] === 0) {
    ctx.cb.onStatus('Eyedropper: transparent pixel, colour unchanged');
    return;
  }
  setActiveColor(ctx, rgbaToHex([rgba[0], rgba[1], rgba[2], rgba[3]]));
}

export function setActiveColor(ctx: StudioContext, hex: string, opacity?: number): void {
  ctx.colorHex = hex;
  const colIn = ctx.root.querySelector<HTMLInputElement>('#st-color');
  if (colIn) colIn.value = hex;
  ctx.colorPicker?.setColor(hex, opacity, true);
  // Opacity is shared tool state: the texture editor's slider and the Paint 3D bar follow it (syncBrushControls).
  if (opacity !== undefined) ctx.brushOpacity = Math.max(0.05, Math.min(1, opacity));
}

export function setBrushSize(ctx: StudioContext, sz: number): void {
  // Brush size is shared tool state: the texture editor's inputs and the Paint 3D bar follow it (syncBrushControls).
  ctx.brushSize = Math.max(1, Math.min(16, Math.round(sz) || 1));
}

/**
 * Keeps one window's brush size and opacity controls in step with the shared tool state. `host` is the window; only
 * the controls it holds are touched (texture editor: size inputs, opacity slider and colour picker; 3D view: the
 * Paint 3D bar's size and opacity buttons). Returns the remover.
 */
export function syncBrushControls(ctx: StudioContext, host: ParentNode): () => void {
  const apply = (size: number, opacity: number, changed: { size: boolean; opacity: boolean }) => {
    if (changed.size) {
      const pxIn = host.querySelector<HTMLInputElement>('#st-brush-px');
      if (pxIn) pxIn.value = String(size);
      const sel = host.querySelector<HTMLSelectElement>('#st-brush');
      if (sel) sel.value = String(size);
      host.querySelectorAll<HTMLButtonElement>('button[data-qsize]').forEach((b) => setPressed(b, Number(b.dataset.qsize) === size));
    }
    if (changed.opacity) {
      const pct = String(Math.round(opacity * 100));
      const range = host.querySelector<HTMLInputElement>('#st-opacity');
      if (range) {
        range.value = pct;
        ctx.colorPicker?.setOpacity(opacity, true);
      }
      const lbl = host.querySelector<HTMLElement>('#st-opacity-val');
      if (lbl) lbl.textContent = `${pct}%`;
      host.querySelectorAll<HTMLButtonElement>('button[data-qop]').forEach((b) =>
        setPressed(b, Math.abs(Number(b.dataset.qop) - opacity) < 0.03),
      );
    }
  };
  const now = ctx.state.tool.get();
  apply(now.brushSize, now.opacity, { size: true, opacity: true });
  return ctx.state.tool.on((next, prev) => {
    const changed = { size: next.brushSize !== prev.brushSize, opacity: next.opacity !== prev.opacity };
    if (changed.size || changed.opacity) apply(next.brushSize, next.opacity, changed);
  });
}

export function paintOptsFor(
  ctx: StudioContext,
  tool: DrawTool,
  clipRect?: UVRectPx,
  symmetryBounds?: UVRectPx,
): PixelPaintOpts {
  const pxTool: PixelTool = tool === 'pencil' ? 'brush' : tool;
  return {
    tool: pxTool,
    color: hexToRgba(ctx.colorHex),
    size: ctx.brushSize,
    opacity: ctx.brushOpacity,
    strength: ctx.toolStrength,
    shadeDir: ctx.shadeDir,
    fillShapes: ctx.fillShapes,
    lockAlpha: ctx.lockAlpha,
    symmetry: ctx.symmetryMode,
    symmetryBounds,
    clipRect,
    layer: ctx.store.activeLayer,
    eraseAllLayers: tool === 'eraser',
  };
}

export function setDrawTool(ctx: StudioContext, tool: DrawTool): void {
  ctx.drawTool = tool;
  if (ctx.editMode === 'edit') setEditMode(ctx, 'paint');
  ctx.root.querySelectorAll('#st-draw-tools button').forEach((b) =>
    setPressed(b, (b as HTMLButtonElement).dataset.dtool === tool),
  );
  const strWrap = ctx.root.querySelector<HTMLElement>('#st-strength-wrap');
  if (strWrap) strWrap.style.display = tool === 'shade' || tool === 'noise' ? '' : 'none';
  const shadeBtn = ctx.root.querySelector<HTMLElement>('#st-shade-dir');
  if (shadeBtn) shadeBtn.style.display = tool === 'shade' ? '' : 'none';
  const fillWrap = ctx.root.querySelector<HTMLElement>('#st-shape-fill-wrap');
  if (fillWrap) fillWrap.style.display = tool === 'rect' || tool === 'circle' ? '' : 'none';
}

export function setActiveLayer(ctx: StudioContext, layer: TextureLayer): void {
  ctx.store.activeLayer = layer;
  ctx.state.tool.set({ layer });
  syncLayerButtons(ctx);
  ctx.colorPicker?.setCurrentTexture(getCurrentPaletteRgba(ctx));
  renderCanvas2d(ctx);
  renderMini3dCanvas(ctx);
}

export function openCrossSession(
  ctx: StudioContext,
  clipAt?: [number, number],
): NonNullable<StudioContext['activeCrossSession']> {
  const proj = ctx.store.project;
  const layout = planCubeCross(proj);
  const onC = composeCubeCross(proj, 'on', layout);
  const offC = composeCubeCross(proj, 'off', layout);
  const emC = composeCubeCross(proj, 'em', layout);
  const tex: StudioTexture = { width: onC.width, height: onC.height, on: onC.rgba, off: offC.rgba, em: emC.rgba };
  const base: StudioTexture = { width: tex.width, height: tex.height, on: tex.on.slice(), off: tex.off.slice(), em: tex.em.slice() };
  const clipRect = ctx.clipToFace && clipAt ? cubeCrossCellAt(clipAt[0], clipAt[1], layout)?.cellRect : undefined;
  ctx.activeCrossSession = { layout, tex, base, clipRect };
  return ctx.activeCrossSession;
}

export function flushCrossSession(ctx: StudioContext, allLayers: boolean): void {
  const sess = ctx.activeCrossSession;
  if (!sess) return;
  const layers: TextureLayer[] = allLayers ? ['on', 'off', 'em'] : [ctx.store.activeLayer];
  for (const l of layers) {
    applyCrossBufferToSlots(ctx.store.project, l, sess.tex[l], sess.layout, sess.base[l]);
    // Re-read the cross from the face textures: a face drawn larger than its texture shows the whole texel it
    // painted, and faces sharing the texture show the stroke right away.
    const fresh = composeCubeCross(ctx.store.project, l, sess.layout).rgba;
    sess.tex[l] = fresh;
    sess.base[l] = fresh.slice();
  }
  viewportOf(ctx).syncTextures();
  renderCanvas2d(ctx);
  renderMini3dCanvas(ctx);
}

export function paintAt3dEvent(ctx: StudioContext, e: PointerEvent, preHit?: THREE.Intersection | null): void {
  const hit = preHit ?? viewportOf(ctx).pick(e);
  if (!hit || !hit.uv) return;
  const proj = ctx.store.project;
  const triTex = hit.faceIndex != null ? ctx.triTextureIds[hit.faceIndex] : '';
  if (triTex && triTex !== activeTextureSlotId(proj)) {
    selectTextureSlot(ctx, triTex);
    ctx.last3dPx = null;
  }
  const u = hit.uv.x - Math.floor(hit.uv.x), v = hit.uv.y - Math.floor(hit.uv.y);
  const px = Math.min(proj.texture.width - 1, Math.max(0, Math.floor(u * proj.texture.width)));
  const py = Math.min(proj.texture.height - 1, Math.max(0, Math.floor((1 - v) * proj.texture.height)));
  if (ctx.drawTool === 'eyedropper') {
    pickColor(ctx, readPixel(proj.texture, ctx.store.activeLayer, px, py));
    return;
  }
  const clipRect = findFaceClipRect3d(ctx, hit);
  const symBounds: UVRectPx = clipRect ?? [0, 0, proj.texture.width, proj.texture.height];
  const toolFor3d: DrawTool =
    ctx.drawTool === 'shift' || ctx.drawTool === 'line' || ctx.drawTool === 'rect' || ctx.drawTool === 'circle'
      ? 'pencil'
      : ctx.drawTool;
  const opts = paintOptsFor(ctx, toolFor3d, clipRect, symBounds);
  if (ctx.drawTool === 'fill') {
    bucketFill(proj.texture, px, py, opts);
  } else {
    if (ctx.last3dPx && Math.hypot(px - ctx.last3dPx[0], py - ctx.last3dPx[1]) <= 24) {
      strokeBrushLine(proj.texture, ctx.last3dPx[0], ctx.last3dPx[1], px, py, opts, ctx.paintVisited ?? undefined);
    } else {
      stampBrushDab(proj.texture, px, py, opts, ctx.paintVisited ?? undefined);
    }
    ctx.last3dPx = [px, py];
  }
  viewportOf(ctx).syncTextures();
  renderCanvas2d(ctx);
  renderMini3dCanvas(ctx);
  q(ctx, '#st-px-readout').textContent = `3D Surface Px ${px}, ${py} (${ctx.store.activeLayer})`;
}

/**
 * The 3D view's paint controls: the Paint 3D quick bar (size, opacity, swatches) and the mini texture view's way back
 * to the split layout. Part of the viewport, not the texture editor.
 */
export function bindViewportPaintBar(ctx: StudioContext, host: ParentNode): void {
  qIn(host, '#st-3d-back-split').addEventListener('click', () => setViewLayout(ctx, 'split'));
  host.querySelectorAll<HTMLButtonElement>('#st-3d-quickbar .st-swatch').forEach((b) => {
    b.addEventListener('click', () => setActiveColor(ctx, b.dataset.col!));
  });
  qIn(host, '#st-3d-quickbar').addEventListener('click', (e) => {
    const sb = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-qsize]');
    if (sb) { setBrushSize(ctx, Number(sb.dataset.qsize) || 1); return; }
    const ob = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-qop]');
    if (ob) setActiveColor(ctx, ctx.colorHex, Number(ob.dataset.qop) || 1);
  });
}

/** The texture editor's controls and canvas input. Every element it binds lives inside the texture editor. */
export function bindTextureEditorEvents(ctx: StudioContext, host: ParentNode): void {
  qIn(host, '#st-view-layout').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-view]');
    if (btn) setViewLayout(ctx, btn.dataset.view as ViewLayoutMode);
  });

  ctx.colorPicker = new CompactColorPicker({
    host: qIn(host, '#st-color-picker-host'),
    initialColor: ctx.colorHex,
    initialOpacity: ctx.brushOpacity,
    onChange: (hex, op) => setActiveColor(ctx, hex, op),
    onPickTool: () => setDrawTool(ctx, 'eyedropper'),
  });

  qIn(host, '#st-cubemap-seg').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-cubemap]');
    if (!btn) return;
    const mode = btn.dataset.cubemap as CubeMappingMode;
    const proj = ctx.store.project;
    if (mode === detectCubeMapping(proj)) return;
    if (mode === 'single') {
      // Only the Forward face survives; say which faces would change before doing it.
      const differ = facesDifferingFromForward(proj);
      if (differ.length) {
        const names = differ.map((f) => CUBE_CROSS_LAYOUT.find((c) => c.studioFace === f)?.spaceboxFace ?? f).join(', ');
        const ok = typeof confirm !== 'function' || confirm(
          `1-Face (All) puts the Forward face's texture on all six faces.\n\n` +
          `${names} ${differ.length === 1 ? 'has' : 'have'} different art that will be replaced. Undo (Ctrl+Z) brings it back.\n\nContinue?`,
        );
        if (!ok) return;
      }
    }
    pushStudioUndo(ctx);
    ctx.activeCrossSession = null;
    if (mode === 'custom') {
      proj.meta.cubeMapping = 'custom';
    } else {
      switchCubeMapping(proj, mode);
    }
    captureCompareSnap(ctx, true);
    viewportOf(ctx).syncTextures(true);
    ctx.syncAll();
    refreshActiveBlockThumb(ctx);
    emitStoreChange(ctx, 'paint');
    ctx.cb.onStatus(
      mode === 'six_face'
        ? '6-Face Cross: every face now has its own texture, copied 1:1. Paint each face on the unfolded cross.'
        : mode === 'single'
        ? '1-Face (All): the Forward face texture is on all six faces.'
        : 'Custom UV: place each face rectangle freely on the texture.',
    );
  });

  qIn(host, '#st-tex-size').addEventListener('change', (e) => {
    const sel = e.target as HTMLSelectElement;
    const nextW = Number(sel.value);
    const proj = ctx.store.project;
    const cross = isCrossMode(ctx);
    // The select shows the width of the edited texture (the Forward face in 6-Face mode); height keeps its aspect.
    const ref = texSizeReference(ctx);
    if (!(nextW > 0) || nextW === ref.width) return;
    const factor = nextW / ref.width;
    const nextH = Math.max(1, Math.round(ref.height * factor));
    if (factor < 1) {
      const what = cross ? 'all six face textures' : 'the texture';
      const ok = typeof confirm !== 'function' || confirm(
        `Lower ${what} from ${ref.width}x${ref.height} to ${nextW}x${nextH}?\n\n` +
        `Pixels get merged, so fine detail is lost and the texture will look different. ` +
        `Going back up will not restore it; Undo (Ctrl+Z) will.`,
      );
      if (!ok) { sel.value = String(ref.width); return; }
    }
    pushStudioUndo(ctx);
    ctx.activeCrossSession = null;
    if (cross) scaleCubeFaceTextures(proj, factor);
    else resizeProjectTexture(proj, nextW, nextH);
    ctx.cb.onStatus(`Texture ${factor < 1 ? 'lowered' : 'raised'} to ${nextW}x${nextH}${cross ? ' (all faces scaled alike)' : ''}`);
    captureCompareSnap(ctx, true);
    blockThumbCache.invalidate(proj.meta.blockId);
    viewportOf(ctx).syncTextures(true);
    ctx.syncAll();
    emitStoreChange(ctx, 'paint');
  });

  for (const sel of ['#st-layers', '#st-uv-layer-pills']) {
    qIn(host, sel).addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-layer]');
      if (btn) setActiveLayer(ctx, btn.dataset.layer as TextureLayer);
    });
  }
  qIn(host, '#st-draw-tools').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-dtool]');
    if (btn) setDrawTool(ctx, btn.dataset.dtool as DrawTool);
  });
  qIn(host, '#st-color').addEventListener('input', (e) => setActiveColor(ctx, (e.target as HTMLInputElement).value));
  qIn(host, '#st-brush').addEventListener('change', (e) => setBrushSize(ctx, Number((e.target as HTMLSelectElement).value) || 1));
  qIn(host, '#st-brush-px').addEventListener('input', (e) => setBrushSize(ctx, Number((e.target as HTMLInputElement).value) || 1));
  qIn(host, '#st-opacity').addEventListener('input', (e) => {
    const pct = Math.max(5, Math.min(100, Number((e.target as HTMLInputElement).value) || 100));
    ctx.brushOpacity = pct / 100;
  });
  qIn(host, '#st-strength').addEventListener('input', (e) => {
    ctx.toolStrength = Math.max(0.05, Math.min(1, (Number((e.target as HTMLInputElement).value) || 25) / 100));
  });
  qIn(host, '#st-shade-dir').addEventListener('click', (e) => {
    ctx.shadeDir = ctx.shadeDir === 'lighten' ? 'darken' : 'lighten';
    (e.target as HTMLButtonElement).textContent = ctx.shadeDir === 'lighten' ? 'Lighten' : 'Darken';
  });
  qIn(host, '#st-shape-fill').addEventListener('change', (e) => { ctx.fillShapes = (e.target as HTMLInputElement).checked; });
  qIn(host, '#st-sym-mode').addEventListener('change', (e) => { ctx.symmetryMode = (e.target as HTMLSelectElement).value as SymmetryMode; renderCanvas2d(ctx); });
  qIn(host, '#st-lock-alpha').addEventListener('change', (e) => { ctx.lockAlpha = (e.target as HTMLInputElement).checked; });
  qIn(host, '#st-clip-face').addEventListener('change', (e) => { ctx.clipToFace = (e.target as HTMLInputElement).checked; });
  qIn(host, '#st-uv-vis').addEventListener('change', (e) => { ctx.showUvOverlay = (e.target as HTMLInputElement).checked; renderCanvas2d(ctx); });
  qIn(host, '#st-tiles-vis').addEventListener('change', (e) => { ctx.showTileGuides = (e.target as HTMLInputElement).checked; renderCanvas2d(ctx); });
  qIn(host, '#st-grid2d-toggle').addEventListener('change', (e) => { ctx.showPixelGrid = (e.target as HTMLInputElement).checked; renderCanvas2d(ctx); });

  const compareBtn = qIn(host, '#st-compare-btn');
  const endCompare = () => {
    if (!ctx.compareHeld) return;
    ctx.compareHeld = false;
    compareBtn.classList.remove('on');
    renderCanvas2d(ctx);
  };
  compareBtn.addEventListener('pointerdown', () => {
    ensureCompareSnap(ctx);
    ctx.compareHeld = true;
    compareBtn.classList.add('on');
    renderCanvas2d(ctx);
  });
  compareBtn.addEventListener('pointerup', endCompare);
  compareBtn.addEventListener('pointerleave', endCompare);
  compareBtn.addEventListener('pointercancel', endCompare);

  qIn(host, '#st-zoom').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    ctx.canvasZoom = v === 'fit' ? 'fit' : Number(v) || 3;
    renderCanvas2d(ctx);
  });

  qIn(host, '#st-auto-off').addEventListener('click', () => {
    const proj = ctx.store.project;
    ensureCompareSnap(ctx);
    pushStudioUndo(ctx);
    const targets = isCrossMode(ctx) && proj.textures?.length ? proj.textures : [proj.texture];
    for (const tex of targets) {
      const { width, height, on, off } = tex;
      for (let i = 0; i < width * height * 4; i += 4) {
        const a = on[i + 3]!;
        if (a === 0) {
          off[i] = off[i + 1] = off[i + 2] = off[i + 3] = 0;
        } else {
          const d = dimGlowColor([on[i]!, on[i + 1]!, on[i + 2]!, a]);
          off[i] = d[0]; off[i + 1] = d[1]; off[i + 2] = d[2]; off[i + 3] = d[3];
        }
      }
    }
    viewportOf(ctx).syncTextures();
    renderCanvas2d(ctx);
    renderMini3dCanvas(ctx);
    refreshActiveBlockThumb(ctx);
    emitStoreChange(ctx, 'paint');
    ctx.cb.onStatus('Generated dimmed Inactive texture from Active layer');
  });

  const c2dWrap = qIn<HTMLElement>(host, '#st-canvas-wrap');
  c2dWrap.addEventListener('pointerdown', (e) => {
    if (e.button === 1 || (e.button === 0 && ctx.spaceHeld)) {
      e.preventDefault();
      ctx.panning2d = { startX: e.clientX, startY: e.clientY, scrollLeft: c2dWrap.scrollLeft, scrollTop: c2dWrap.scrollTop };
      c2dWrap.style.cursor = 'grabbing';
    }
  });

  const c2d = qIn<HTMLCanvasElement>(host, '#st-canvas');
  c2d.addEventListener('wheel', (e) => {
    e.preventDefault();
    const cur = effectiveZoom(ctx);
    const idx = ZOOM_STEPS.findIndex((z) => z >= cur);
    const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, (idx < 0 ? 1 : idx) + (e.deltaY < 0 ? 1 : -1)));
    ctx.canvasZoom = ZOOM_STEPS[nextIdx]!;
    qIn<HTMLSelectElement>(host, '#st-zoom').value = String(ctx.canvasZoom);
    renderCanvas2d(ctx);
  }, { passive: false });

  const pxAt = (ev: PointerEvent): [number, number] => {
    const dims = getCanvasTexDims(ctx);
    const r = c2d.getBoundingClientRect();
    const x = Math.floor(((ev.clientX - r.left) / Math.max(1, r.width)) * dims.width);
    const y = Math.floor(((ev.clientY - r.top) / Math.max(1, r.height)) * dims.height);
    return [Math.max(0, Math.min(dims.width - 1, x)), Math.max(0, Math.min(dims.height - 1, y))];
  };
  const isStrokeTool = (t: DrawTool): boolean => t === 'pencil' || t === 'glow' || t === 'eraser' || t === 'shade' || t === 'noise';
  const isShapeTool = (t: DrawTool): boolean => t === 'line' || t === 'rect' || t === 'circle';

  c2d.addEventListener('pointerdown', (e) => {
    if (e.button === 1 || (e.button === 0 && ctx.spaceHeld) || e.button !== 0) return;
    if (ctx.editMode === 'edit') { uvPointerDown(ctx, e); return; }
    const [px, py] = pxAt(e);
    const proj = ctx.store.project;
    const crossMode = isCrossMode(ctx);
    if (ctx.drawTool === 'eyedropper') {
      if (crossMode) {
        const cross = composeCubeCross(proj, ctx.store.activeLayer);
        const idx = (py * cross.width + px) * 4;
        pickColor(ctx, [cross.rgba[idx]!, cross.rgba[idx + 1]!, cross.rgba[idx + 2]!, cross.rgba[idx + 3]!]);
      } else {
        pickColor(ctx, readPixel(proj.texture, ctx.store.activeLayer, px, py));
      }
      return;
    }
    ensureCompareSnap(ctx);
    pushStudioUndo(ctx);
    ctx.pendingPaintUndo = true;
    ctx.paintVisited = new Set();

    if (crossMode) {
      const sess = openCrossSession(ctx, [px, py]);
      const cell = cubeCrossCellAt(px, py, sess.layout);
      const symBounds: UVRectPx = cell?.cellRect ?? [0, 0, sess.tex.width, sess.tex.height];
      if (ctx.drawTool === 'fill') {
        if (cell) bucketFill(sess.tex, px, py, paintOptsFor(ctx, 'fill', cell.cellRect, symBounds));
        flushCrossSession(ctx, false);
        return;
      }
      ctx.painting2d = true;
      ctx.shapeStartPx = [px, py];
      ctx.lastPaintPx = [px, py];
      if (isStrokeTool(ctx.drawTool)) {
        stampBrushDab(sess.tex, px, py, paintOptsFor(ctx, ctx.drawTool, sess.clipRect, symBounds), ctx.paintVisited);
        flushCrossSession(ctx, ctx.drawTool === 'glow' || ctx.drawTool === 'eraser');
      }
      return;
    }

    const clipRect = findFaceClipRect2d(ctx, px, py);
    const symBounds: UVRectPx = clipRect ?? [0, 0, proj.texture.width, proj.texture.height];
    if (ctx.drawTool === 'fill') {
      bucketFill(proj.texture, px, py, paintOptsFor(ctx, 'fill', clipRect, symBounds));
      viewportOf(ctx).syncTextures();
      renderCanvas2d(ctx);
      renderMini3dCanvas(ctx);
      return;
    }
    ctx.painting2d = true;
    ctx.shapeStartPx = [px, py];
    ctx.lastPaintPx = [px, py];
    if (isStrokeTool(ctx.drawTool)) {
      stampBrushDab(proj.texture, px, py, paintOptsFor(ctx, ctx.drawTool, clipRect, symBounds), ctx.paintVisited);
      viewportOf(ctx).syncTextures();
      renderCanvas2d(ctx);
      renderMini3dCanvas(ctx);
    }
  });

  c2d.addEventListener('pointermove', (e) => {
    const [px, py] = pxAt(e);
    const prevHover = ctx.hover2dPx;
    const hoverChanged = !prevHover || prevHover[0] !== px || prevHover[1] !== py;
    ctx.hover2dPx = [px, py];
    const proj = ctx.store.project;
    const layer = ctx.store.activeLayer;
    if (hoverChanged) {
      const dims = getCanvasTexDims(ctx);
      if (dims.cross) {
        const hit = cubeCrossTexelAt(proj, dims.cross, px, py);
        qIn(host, '#st-px-readout').textContent = hit
          ? `${hit.spaceboxFace}: px ${hit.x}, ${hit.y} (${layer})${hit.texture ? ` in ${hit.texture}` : ''}`
          : 'Outside the six faces';
      } else {
        const regions = elementUvRects(proj);
        const tileHit = regions.find(
          (r) => r.elementId.startsWith('atlas_') &&
            px >= Math.min(r.uv[0], r.uv[2]) && px < Math.max(r.uv[0], r.uv[2]) &&
            py >= Math.min(r.uv[1], r.uv[3]) && py < Math.max(r.uv[1], r.uv[3]),
        );
        const elHit = regions.find(
          (r) => !r.elementId.startsWith('atlas_') &&
            px >= Math.min(r.uv[0], r.uv[2]) && px < Math.max(r.uv[0], r.uv[2]) &&
            py >= Math.min(r.uv[1], r.uv[3]) && py < Math.max(r.uv[1], r.uv[3]),
        );
        const tag = [tileHit?.label, elHit?.label].filter(Boolean).join(', ');
        qIn(host, '#st-px-readout').textContent = `Px ${px}, ${py} (${layer})${tag ? `, ${tag}` : ''}`;
      }
    }

    if (ctx.editMode === 'edit') {
      if (ctx.uvDrag) uvPointerMove(ctx, e);
      else c2d.style.cursor = uvHoverCursor(ctx, e);
      return;
    }
    c2d.style.cursor = ctx.spaceHeld ? 'grab' : 'crosshair';
    if (!ctx.painting2d) {
      if (hoverChanged) renderCanvas2d(ctx);
      return;
    }

    if (ctx.drawTool === 'shift' && ctx.shapeStartPx) {
      const dx = px - ctx.shapeStartPx[0], dy = py - ctx.shapeStartPx[1];
      if (dx !== 0 || dy !== 0) {
        ctx.shapeStartPx = [px, py];
        if (ctx.activeCrossSession) {
          const cell = cubeCrossCellAt(px, py, ctx.activeCrossSession.layout);
          if (cell) shiftTexturePixels(ctx.activeCrossSession.tex, dx, dy, 'all', cell.cellRect, true);
          flushCrossSession(ctx, true);
        } else {
          shiftTexturePixels(proj.texture, dx, dy, 'all', findFaceClipRect2d(ctx, px, py), true);
          viewportOf(ctx).syncTextures();
          renderCanvas2d(ctx);
          renderMini3dCanvas(ctx);
        }
      }
      return;
    }

    if (isShapeTool(ctx.drawTool)) { ctx.lastPaintPx = [px, py]; renderCanvas2d(ctx); return; }

    if (isStrokeTool(ctx.drawTool)) {
      const [lx, ly] = ctx.lastPaintPx ?? [px, py];
      if (ctx.activeCrossSession) {
        const sess = ctx.activeCrossSession;
        const cell = cubeCrossCellAt(px, py, sess.layout);
        const symBounds: UVRectPx = cell?.cellRect ?? [0, 0, sess.tex.width, sess.tex.height];
        strokeBrushLine(sess.tex, lx, ly, px, py, paintOptsFor(ctx, ctx.drawTool, sess.clipRect, symBounds), ctx.paintVisited ?? undefined);
        ctx.lastPaintPx = [px, py];
        flushCrossSession(ctx, ctx.drawTool === 'glow' || ctx.drawTool === 'eraser');
      } else {
        const clipRect = findFaceClipRect2d(ctx, px, py);
        const symBounds: UVRectPx = clipRect ?? [0, 0, proj.texture.width, proj.texture.height];
        strokeBrushLine(proj.texture, lx, ly, px, py, paintOptsFor(ctx, ctx.drawTool, clipRect, symBounds), ctx.paintVisited ?? undefined);
        ctx.lastPaintPx = [px, py];
        viewportOf(ctx).syncTextures();
        renderCanvas2d(ctx);
        renderMini3dCanvas(ctx);
      }
    }
  });
  c2d.addEventListener('pointerleave', () => {
    ctx.hover2dPx = null;
    qIn(host, '#st-px-readout').textContent = '';
    if (!ctx.painting2d && ctx.editMode === 'paint') renderCanvas2d(ctx);
  });
  c2d.addEventListener('pointerup', (e) => {
    if (ctx.uvDrag) { uvPointerUp(ctx); return; }
    if (!ctx.painting2d || !ctx.shapeStartPx) return;
    const [px, py] = pxAt(e);
    const [sx, sy] = ctx.shapeStartPx;
    const proj = ctx.store.project;
    if (ctx.drawTool === 'line' || ctx.drawTool === 'rect' || ctx.drawTool === 'circle') {
      if (ctx.activeCrossSession) {
        const sess = ctx.activeCrossSession;
        const cell = cubeCrossCellAt(sx, sy, sess.layout);
        const symBounds: UVRectPx = cell?.cellRect ?? [0, 0, sess.tex.width, sess.tex.height];
        applyShapeTool(sess.tex, ctx.drawTool, sx, sy, px, py, paintOptsFor(ctx, ctx.drawTool, sess.clipRect, symBounds));
        flushCrossSession(ctx, false);
      } else {
        const clipRect = findFaceClipRect2d(ctx, sx, sy);
        const symBounds: UVRectPx = clipRect ?? [0, 0, proj.texture.width, proj.texture.height];
        applyShapeTool(proj.texture, ctx.drawTool, sx, sy, px, py, paintOptsFor(ctx, ctx.drawTool, clipRect, symBounds));
        viewportOf(ctx).syncTextures();
        renderCanvas2d(ctx);
        renderMini3dCanvas(ctx);
      }
    }
    ctx.painting2d = false;
    ctx.activeCrossSession = null;
    ctx.paintVisited = null;
    ctx.shapeStartPx = null;
    ctx.lastPaintPx = null;
  });

  const applyStamp = (fn: (tex: StudioTexture, rect?: UVRectPx) => void, label: string) => {
    const proj = ctx.store.project;
    ensureCompareSnap(ctx);
    pushStudioUndo(ctx);
    if (isCrossMode(ctx) && proj.textures?.length) {
      const face = ctx.selectedFace;
      const { slots, faces } = cubeFaceTargets(proj, face);
      for (const slot of slots) fn(slot, [0, 0, slot.width, slot.height]);
      viewportOf(ctx).syncTextures();
      renderCanvas2d(ctx);
      renderMini3dCanvas(ctx);
      refreshActiveBlockThumb(ctx);
      emitStoreChange(ctx, 'paint');
      const sbName = (f: StudioFaceName) => CUBE_CROSS_LAYOUT.find((c) => c.studioFace === f)?.spaceboxFace ?? f;
      if (face) {
        const others = faces.filter((f) => f !== face).map(sbName);
        const file = slots[0]?.name ? ` (${slots[0].name})` : '';
        ctx.cb.onStatus(`Stamped ${label} on ${sbName(face)}${file}${others.length ? `, shared with ${others.join(', ')}` : ''}`);
      } else {
        ctx.cb.onStatus(`Stamped ${label} on all ${faces.length} faces (${slots.length} texture${slots.length === 1 ? '' : 's'}). Select a face to stamp only that one.`);
      }
      return;
    }
    const sel = selectedElement(ctx);
    const rects = sel ? elementUvRects({ ...proj, uvRegions: undefined, elements: [sel] }).map((r) => r.uv) : [undefined];
    const targets = rects.length ? rects : [undefined];
    for (const r of targets) fn(proj.texture, r);
    viewportOf(ctx).syncTextures();
    renderCanvas2d(ctx);
    renderMini3dCanvas(ctx);
    refreshActiveBlockThumb(ctx);
    emitStoreChange(ctx, 'paint');
    ctx.cb.onStatus(`Stamped ${label} (${targets.length} UV region${targets.length === 1 ? '' : 's'})`);
  };
  qIn(host, '#st-stamp-bevel').addEventListener('click', () => applyStamp((t, r) => stampBevel(t, r, ctx.store.activeLayer), 'Bevel'));
  qIn(host, '#st-stamp-rivets').addEventListener('click', () => applyStamp((t, r) => stampRivets(t, r, hexToRgba(ctx.colorHex), ctx.store.activeLayer), 'Rivets'));
  qIn(host, '#st-stamp-hazard').addEventListener('click', () => applyStamp((t, r) => stampHazardStripes(t, r, [242, 186, 28, 255], [32, 34, 40, 255], ctx.store.activeLayer), 'Hazard Stripes'));
}
