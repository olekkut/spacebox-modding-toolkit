// 2D UV/pixel canvas rendering, 6-face unfolded cross compositing, compare snapshots,
// face clip-rect & active-slot UV queries, and 3D mini texture preview for ModelStudioPanel.

import type * as THREE from 'three';
import {
  activeTextureSlotId, composeCubeCross, computeElementUvSegments,
  cubeCrossCellAt, detectCubeMapping, elementUvRects, faceNativeSize, findTextureSlot, isUnitCubicBox, planCubeCross,
  type CubeCrossLayout, type StudioBox, type StudioFaceName, type StudioProject, type StudioTextureSlot, type UVRectPx,
} from '../../core/model-studio';
import {
  CYLINDER_SURFACES, SPACEBOX_FACE_SHORT, UV_FACES, UV_FACE_LETTER, getMeshUvBoundsPx, normalizeUv,
} from '../../core/uv-edit';
import { previewShapePixels } from '../../core/pixel-paint';
import { isCrossMode, q, selectedElement, type StudioContext } from './studio-state-and-shell';
import { setPressed } from './pressed';

export function getCanvasTexDims(ctx: StudioContext): { width: number; height: number; cross: CubeCrossLayout | null } {
  const proj = ctx.store.project;
  if (isCrossMode(ctx)) {
    const cross = ctx.activeCrossSession?.layout ?? planCubeCross(proj);
    return { width: cross.width, height: cross.height, cross };
  }
  return { width: proj.texture.width, height: proj.texture.height, cross: null };
}

export function effectiveZoom(ctx: StudioContext): number {
  if (ctx.canvasZoom !== 'fit') return ctx.canvasZoom;
  const dims = getCanvasTexDims(ctx);
  const wrap = q<HTMLElement>(ctx, '#st-canvas-wrap');
  const availW = Math.max(128, (wrap?.clientWidth || 280) - 24);
  const availH = Math.max(128, (wrap?.clientHeight || 280) - 28);
  const zw = Math.floor(availW / dims.width);
  const zh = Math.floor(availH / dims.height);
  return Math.max(1, Math.min(16, Math.min(zw, zh) || 2));
}

export function facesOnActiveSlot(ctx: StudioContext, el: StudioBox): StudioFaceName[] {
  const proj = ctx.store.project;
  const active = activeTextureSlotId(proj);
  return UV_FACES.filter((f) => !el.faces[f].hidden && (!proj.textures?.length || findTextureSlot(proj, el.faces[f].textureId).id === active));
}

/**
 * The part and face whose texture rectangle holds texture-canvas pixel `(px, py)`: the face cell in the 6-face cross,
 * otherwise the selected part's faces first, then the other visible boxes. Null over empty texture.
 */
export function faceAtTexturePx(ctx: StudioContext, px: number, py: number): { elementId: string; face: StudioFaceName } | null {
  const proj = ctx.store.project;
  const cross = getCanvasTexDims(ctx).cross;
  if (cross) {
    const box = proj.elements.find((e) => e.kind === 'box');
    const cell = cubeCrossCellAt(px, py, cross);
    return box && cell ? { elementId: box.id, face: cell.studioFace } : null;
  }
  const sel = selectedElement(ctx);
  const boxes = proj.elements.filter((e): e is StudioBox => e.kind === 'box' && e.visible !== false);
  boxes.sort((a, b) => Number(b === sel) - Number(a === sel));
  for (const el of boxes) {
    if (!ctx.showAllUvs && el !== sel) continue;
    for (const face of facesOnActiveSlot(ctx, el)) {
      const [x0, y0, x1, y1] = normalizeUv(el.faces[face].uv).rect;
      if (px >= x0 && px < x1 && py >= y0 && py < y1) return { elementId: el.id, face };
    }
  }
  return null;
}

export function projectOnActiveSlot(ctx: StudioContext): StudioProject {
  const proj = ctx.store.project;
  if (!proj.textures?.length) return proj;
  const active = activeTextureSlotId(proj);
  const elements = proj.elements
    .filter((e) => e.kind === 'box' || findTextureSlot(proj, e.textureId).id === active)
    .map((e) => {
      if (e.kind !== 'box') return e;
      const faces = { ...e.faces };
      for (const f of UV_FACES) if (findTextureSlot(proj, e.faces[f].textureId).id !== active) faces[f] = { ...faces[f], hidden: true };
      return { ...e, faces };
    });
  return { ...proj, elements };
}

/** Longest side of a texture's list icon; bigger textures are scaled down before encoding. */
const SLOT_THUMB_MAX = 48;

/** Encoded icons by their pixels, so redrawing the lists encodes only icons that changed. */
const slotThumbUrls = new Map<string, string>();

export function slotThumbUrl(ctx: StudioContext, slot: StudioTextureSlot): string {
  // A big texture is sampled straight to icon size: copying and encoding a 2048 px texture as PNG for a 24 px icon took
  // about 80 ms, twice per edit (outliner and Textures list). Encoding even small icons was most of a list redraw.
  const scale = Math.min(1, SLOT_THUMB_MAX / Math.max(slot.width, slot.height));
  const w = Math.max(1, Math.round(slot.width * scale));
  const h = Math.max(1, Math.round(slot.height * scale));
  let px: Uint8Array;
  if (scale === 1) {
    px = slot.on.subarray(0, w * h * 4);
  } else {
    px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(slot.height - 1, Math.floor((y + 0.5) / scale));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(slot.width - 1, Math.floor((x + 0.5) / scale));
        const s = (sy * slot.width + sx) * 4;
        const d = (y * w + x) * 4;
        px[d] = slot.on[s]!;
        px[d + 1] = slot.on[s + 1]!;
        px[d + 2] = slot.on[s + 2]!;
        px[d + 3] = slot.on[s + 3]!;
      }
    }
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < px.length; i++) {
    h1 = Math.imul(h1 ^ px[i]!, 0x01000193);
    h2 = Math.imul(h2 + px[i]!, 0x5bd1e995) ^ (h2 >>> 15);
  }
  const key = `${w}x${h}:${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}`;
  const hit = slotThumbUrls.get(key);
  if (hit) return hit;
  const c = ctx.thumbBufferCanvas;
  c.width = w;
  c.height = h;
  const tctx = c.getContext('2d');
  if (!tctx) return '';
  const img = tctx.createImageData(w, h);
  img.data.set(px);
  tctx.putImageData(img, 0, 0);
  const url = c.toDataURL();
  if (slotThumbUrls.size >= 256) slotThumbUrls.delete(slotThumbUrls.keys().next().value!);
  slotThumbUrls.set(key, url);
  return url;
}

export function getCurrentPaletteRgba(ctx: StudioContext): Uint8Array {
  if (isCrossMode(ctx)) return composeCubeCross(ctx.store.project, ctx.store.activeLayer).rgba;
  return ctx.store.project.texture[ctx.store.activeLayer];
}

export function captureCompareSnap(ctx: StudioContext, force = false): void {
  const proj = ctx.store.project;
  const slotId = activeTextureSlotId(proj);
  const t = proj.texture;
  if (
    force ||
    !ctx.compareSnap ||
    ctx.compareSnap.blockIdx !== ctx.store.activeBlockIndex ||
    ctx.compareSnap.slotId !== slotId
  ) {
    ctx.compareSnap = {
      blockIdx: ctx.store.activeBlockIndex,
      slotId,
      tex: { width: t.width, height: t.height, on: t.on.slice(), off: t.off.slice(), em: t.em.slice() },
    };
    if (isCrossMode(ctx)) {
      const onC = composeCubeCross(proj, 'on');
      const offC = composeCubeCross(proj, 'off');
      const emC = composeCubeCross(proj, 'em');
      ctx.compareCrossTex = { width: onC.width, height: onC.height, on: onC.rgba.slice(), off: offC.rgba.slice(), em: emC.rgba.slice() };
    } else {
      ctx.compareCrossTex = null;
    }
  }
}

export function ensureCompareSnap(ctx: StudioContext): void {
  captureCompareSnap(ctx, false);
}

/** Texture the resolution select describes: the Forward face's texture in 6-Face mode, else the edited one. */
export function texSizeReference(ctx: StudioContext): { width: number; height: number } {
  const proj = ctx.store.project;
  if (isCrossMode(ctx)) {
    const box = proj.elements[0] as StudioBox;
    return findTextureSlot(proj, box.faces.south.textureId);
  }
  return proj.texture;
}

/** Labels the resolution options with the real aspect (32x64, not 32x32) and selects the current width. */
export function syncTexSizeSelect(ctx: StudioContext): void {
  const sel = ctx.root.querySelector<HTMLSelectElement>('#st-tex-size');
  if (!sel) return;
  const ref = texSizeReference(ctx);
  const aspect = ref.height / Math.max(1, ref.width);
  sel.querySelector('option[data-custom]')?.remove();
  const opts = () => Array.from(sel.querySelectorAll<HTMLOptionElement>('option') ?? []);
  for (const o of opts()) {
    const w = Number(o.value);
    o.textContent = `${w}x${Math.max(1, Math.round(w * aspect))}`;
  }
  const list = opts();
  if (list.length && !list.some((o) => Number(o.value) === ref.width)) {
    // Odd sizes (48x96 from a game file) still show as the current value instead of a blank select.
    const o = document.createElement('option');
    o.value = String(ref.width);
    o.dataset.custom = '1';
    o.textContent = `${ref.width}x${ref.height}`;
    sel.insertBefore(o, list.find((x) => Number(x.value) > ref.width) ?? null);
  }
  sel.value = String(ref.width);
}

/** UV outlines and tile guides mean nothing on the 6-Face cross (each face fills its own texture): grey them out. */
function syncOverlayToggles(ctx: StudioContext): void {
  const cross = isCrossMode(ctx);
  for (const id of ['#st-uv-vis', '#st-tiles-vis']) {
    const inp = ctx.root.querySelector<HTMLInputElement>(id);
    const lbl = inp?.closest('label');
    if (!inp || !lbl) continue;
    inp.disabled = cross;
    lbl.style.opacity = cross ? '0.45' : '';
    if (!lbl.dataset.titleOn) lbl.dataset.titleOn = lbl.title;
    lbl.title = cross ? 'Not used on the 6-Face cross: each face fills its own texture' : lbl.dataset.titleOn;
  }
}

export function syncCubeMapBar(ctx: StudioContext): void {
  syncTexSizeSelect(ctx);
  syncOverlayToggles(ctx);
  const bar = ctx.root.querySelector<HTMLElement>('#st-cube-map-bar');
  if (!bar) return;
  const isUnitCube = isUnitCubicBox(ctx.store.project);
  bar.style.display = isUnitCube ? '' : 'none';
  if (!isUnitCube) return;
  const mode = detectCubeMapping(ctx.store.project);
  bar.querySelectorAll<HTMLButtonElement>('#st-cubemap-seg button[data-cubemap]').forEach((b) =>
    setPressed(b, b.dataset.cubemap === mode),
  );
}

export function findFaceClipRect2d(ctx: StudioContext, px: number, py: number): UVRectPx | undefined {
  if (!ctx.clipToFace) return undefined;
  const regions = elementUvRects(ctx.store.project).filter((r) => !r.elementId.startsWith('atlas_'));
  const preferSel = regions.find(
    (r) =>
      r.elementId === ctx.store.selectedPartId &&
      px >= Math.min(r.uv[0], r.uv[2]) && px < Math.max(r.uv[0], r.uv[2]) &&
      py >= Math.min(r.uv[1], r.uv[3]) && py < Math.max(r.uv[1], r.uv[3]),
  );
  const anyHit = preferSel ?? regions.find(
    (r) =>
      px >= Math.min(r.uv[0], r.uv[2]) && px < Math.max(r.uv[0], r.uv[2]) &&
      py >= Math.min(r.uv[1], r.uv[3]) && py < Math.max(r.uv[1], r.uv[3]),
  );
  return anyHit?.uv;
}

export function findFaceClipRect3d(ctx: StudioContext, hit: THREE.Intersection): UVRectPx | undefined {
  if (!ctx.clipToFace || hit.faceIndex == null) return undefined;
  const proj = ctx.store.project;
  const elId = ctx.triElementIds[hit.faceIndex];
  const faceName = ctx.triFaceNames[hit.faceIndex] ?? '';
  const el = proj.elements.find((x) => x.id === elId);
  if (!el) return undefined;
  if (el.kind === 'box' && faceName && faceName in el.faces) return normalizeUv(el.faces[faceName as StudioFaceName].uv).rect;
  if (el.kind === 'cylinder') return el.uv[faceName === 'top' || faceName === 'bottom' ? faceName : 'side'];
  if (el.kind === 'mesh') {
    const slotId = ctx.triTextureIds[hit.faceIndex] ?? activeTextureSlotId(proj);
    const slot = findTextureSlot(proj, slotId);
    return getMeshUvBoundsPx(el, slot.width, slot.height);
  }
  return undefined;
}

/** Dashed accent outline for a face hovered in the other view (pixel coordinates on the canvas). */
function drawHoverOutline(ctx2d: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx2d.save();
  ctx2d.setLineDash([4, 3]);
  ctx2d.lineWidth = 1.5;
  ctx2d.strokeStyle = '#ffb35c';
  ctx2d.strokeRect(x + 1.5, y + 1.5, Math.max(1, w - 3), Math.max(1, h - 3));
  ctx2d.restore();
}

export function drawUvEditOverlay(ctx: StudioContext, ctx2d: CanvasRenderingContext2D, z: number): void {
  const proj = ctx.store.project;
  const sel = selectedElement(ctx);
  const activeSlot = activeTextureSlotId(proj);
  const drawRectOverlay = (rect: UVRectPx, label: string, isSel: boolean, active: boolean) => {
    const [x0, y0, x1, y1] = rect;
    ctx2d.fillStyle = active ? 'rgba(217,130,43,0.20)' : isSel ? 'rgba(255,207,92,0.08)' : 'rgba(89,194,255,0.06)';
    ctx2d.fillRect(x0 * z, y0 * z, (x1 - x0) * z, (y1 - y0) * z);
    ctx2d.lineWidth = active ? 2 : 1;
    ctx2d.strokeStyle = active ? '#d9822b' : isSel ? '#ffcf5c' : 'rgba(89,194,255,0.55)';
    ctx2d.strokeRect(x0 * z + 0.5, y0 * z + 0.5, Math.max(1, (x1 - x0) * z - 1), Math.max(1, (y1 - y0) * z - 1));
    if ((x1 - x0) * z >= 12 && (y1 - y0) * z >= 12) {
      ctx2d.fillStyle = active ? '#d9822b' : 'rgba(220,220,224,0.85)';
      ctx2d.fillText(label, x0 * z + 3, y0 * z + 2);
    }
    if (active) {
      ctx2d.fillStyle = '#d9822b';
      for (const [hx, hy] of [
        [x0, y0], [x1, y0], [x0, y1], [x1, y1],
        [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1],
        [x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2],
      ] as const) {
        ctx2d.fillRect(hx * z - 3, hy * z - 3, 6, 6);
      }
    }
  };

  ctx2d.font = '10px "Cascadia Mono", Consolas, monospace';
  ctx2d.textBaseline = 'top';
  for (const el of proj.elements) {
    if (el.visible === false || (!ctx.showAllUvs && el !== sel)) continue;
    const isSel = el === sel;
    if (el.kind === 'box') {
      for (const face of facesOnActiveSlot(ctx, el)) {
        const r = normalizeUv(el.faces[face].uv).rect;
        drawRectOverlay(r, SPACEBOX_FACE_SHORT[face] ?? UV_FACE_LETTER[face], isSel, isSel && face === ctx.selectedFace);
      }
    } else if (el.kind === 'cylinder') {
      if (proj.textures?.length && findTextureSlot(proj, el.textureId).id !== activeSlot) continue;
      for (const s of CYLINDER_SURFACES) {
        const r = normalizeUv(el.uv[s]).rect;
        drawRectOverlay(r, `${s[0]!.toUpperCase()}${s.slice(1)}`, isSel, isSel && s === ctx.selectedCylSurface);
      }
    } else {
      if (proj.textures?.length && findTextureSlot(proj, el.textureId).id !== activeSlot) continue;
      const r = getMeshUvBoundsPx(el, proj.texture.width, proj.texture.height);
      drawRectOverlay(r, 'Mesh', isSel, isSel);
    }
  }

  // Linked highlight: the face under the pointer in the 3D view, dashed.
  const hov = ctx.hover3dTexel;
  const hovEl = hov?.elementId ? proj.elements.find((e) => e.id === hov.elementId) : undefined;
  if (hov && hovEl?.kind === 'box' && hovEl.visible !== false && facesOnActiveSlot(ctx, hovEl).includes(hov.face as StudioFaceName)) {
    const [x0, y0, x1, y1] = normalizeUv(hovEl.faces[hov.face as StudioFaceName].uv).rect;
    drawHoverOutline(ctx2d, x0 * z, y0 * z, (x1 - x0) * z, (y1 - y0) * z);
  }
}

interface Canvas2dBlitCache {
  width: number;
  height: number;
  srcSnapshot: Uint8Array;
  imgData: ImageData;
}

const BLIT_CACHE = new WeakMap<StudioContext, Canvas2dBlitCache>();

function bytesEqualFast(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  if (a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0 && a.length % 4 === 0) {
    const wa = new Uint32Array(a.buffer, a.byteOffset, a.length >>> 2);
    const wb = new Uint32Array(b.buffer, b.byteOffset, b.length >>> 2);
    for (let i = 0; i < wa.length; i++) {
      if (wa[i] !== wb[i]) return false;
    }
    return true;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function compositeRgbaToCtx(
  ctx: StudioContext,
  dstCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  src: Uint8Array,
): void {
  const bctx = ctx.pxBufferCanvas.getContext('2d')!;
  let cache = BLIT_CACHE.get(ctx);
  const sameSize =
    cache !== undefined &&
    cache.width === width &&
    cache.height === height &&
    ctx.pxBufferCanvas.width === width &&
    ctx.pxBufferCanvas.height === height;

  if (!sameSize || !bytesEqualFast(cache!.srcSnapshot, src)) {
    if (ctx.pxBufferCanvas.width !== width) ctx.pxBufferCanvas.width = width;
    if (ctx.pxBufferCanvas.height !== height) ctx.pxBufferCanvas.height = height;
    if (!cache || cache.width !== width || cache.height !== height) {
      cache = {
        width,
        height,
        srcSnapshot: new Uint8Array(src.length),
        imgData: bctx.createImageData(width, height),
      };
      BLIT_CACHE.set(ctx, cache);
    } else if (cache.srcSnapshot.length !== src.length) {
      cache.srcSnapshot = new Uint8Array(src.length);
    }
    cache.srcSnapshot.set(src);
    const dst = cache.imgData.data;
    for (let y = 0; y < height; y++) {
      const rowOffset = y * width * 4;
      for (let x = 0; x < width; x++) {
        const i = rowOffset + (x << 2);
        const a = src[i + 3]!;
        const cBg = ((x + y) & 1) === 0 ? 28 : 20;
        if (a === 255) {
          dst[i] = src[i]!;
          dst[i + 1] = src[i + 1]!;
          dst[i + 2] = src[i + 2]!;
          dst[i + 3] = 255;
        } else if (a === 0) {
          dst[i] = cBg;
          dst[i + 1] = cBg;
          dst[i + 2] = cBg + 2;
          dst[i + 3] = 255;
        } else {
          const invA = 255 - a;
          dst[i] = ((src[i]! * a + cBg * invA + 127) / 255) | 0;
          dst[i + 1] = ((src[i + 1]! * a + cBg * invA + 127) / 255) | 0;
          dst[i + 2] = ((src[i + 2]! * a + (cBg + 2) * invA + 127) / 255) | 0;
          dst[i + 3] = 255;
        }
      }
    }
    bctx.putImageData(cache.imgData, 0, 0);
  }
  dstCtx.imageSmoothingEnabled = false;
  dstCtx.drawImage(ctx.pxBufferCanvas, 0, 0, dstCtx.canvas.width, dstCtx.canvas.height);
}

export function renderMini3dCanvas(ctx: StudioContext): void {
  const mini = ctx.root.querySelector<HTMLCanvasElement>('#st-mini-canvas');
  if (!mini || ctx.viewLayout !== '3d') return;
  const mctx = mini.getContext('2d');
  if (!mctx) return;
  const proj = ctx.store.project;
  const layer = ctx.store.activeLayer;
  const cross = isCrossMode(ctx);
  let src: Uint8Array, width: number, height: number, layout: CubeCrossLayout | null = null;
  if (cross) {
    const c = composeCubeCross(proj, layer);
    src = c.rgba; width = c.width; height = c.height; layout = c.layout;
  } else {
    src = proj.texture[layer]; width = proj.texture.width; height = proj.texture.height;
  }
  mctx.clearRect(0, 0, mini.width, mini.height);
  ctx.pxBufferCanvas.width = width;
  ctx.pxBufferCanvas.height = height;
  const bctx = ctx.pxBufferCanvas.getContext('2d')!;
  const img = bctx.createImageData(width, height);
  img.data.set(src);
  bctx.putImageData(img, 0, 0);
  mctx.imageSmoothingEnabled = false;
  const scale = Math.min(mini.width / width, mini.height / height);
  const dw = width * scale, dh = height * scale;
  const ox = (mini.width - dw) / 2, oy = (mini.height - dh) / 2;
  mctx.fillStyle = '#141416';
  mctx.fillRect(0, 0, mini.width, mini.height);
  mctx.drawImage(ctx.pxBufferCanvas, ox, oy, dw, dh);

  if (ctx.hover3dTexel) {
    let hx = ctx.hover3dTexel.px, hy = ctx.hover3dTexel.py;
    let show = ctx.hover3dTexel.slotId === activeTextureSlotId(proj);
    if (layout) {
      const cell = layout.cells.find((c) => c.studioFace === ctx.hover3dTexel!.face);
      if (cell) {
        // The hover texel is in the face's own texture; scale it into the face's cross cell.
        const uv = (proj.elements[0] as StudioBox).faces[cell.studioFace].uv;
        const fw = Math.max(1, Math.abs(uv[2] - uv[0])), fh = Math.max(1, Math.abs(uv[3] - uv[1]));
        hx = cell.rect[0] + ((hx - Math.min(uv[0], uv[2])) * (cell.rect[2] - cell.rect[0])) / fw;
        hy = cell.rect[1] + ((hy - Math.min(uv[1], uv[3])) * (cell.rect[3] - cell.rect[1])) / fh;
        show = true;
      }
    }
    if (show) {
      mctx.strokeStyle = '#ffffff';
      mctx.lineWidth = 1.5;
      mctx.strokeRect(ox + hx * scale, oy + hy * scale, Math.max(2, scale), Math.max(2, scale));
    }
  }
}

export function renderCanvas2d(ctx: StudioContext): void {
  const c2d = q<HTMLCanvasElement>(ctx, '#st-canvas');
  const proj = ctx.store.project;
  const layer = ctx.store.activeLayer;
  const { width, height, cross } = getCanvasTexDims(ctx);
  const z = effectiveZoom(ctx);
  const targetW = width * z;
  const targetH = height * z;
  if (c2d.width !== targetW) c2d.width = targetW;
  if (c2d.height !== targetH) c2d.height = targetH;

  const ctx2d = c2d.getContext('2d')!;
  let src: Uint8Array;
  if (cross) {
    if (ctx.compareHeld && ctx.compareCrossTex && ctx.compareCrossTex.width === width && ctx.compareCrossTex.height === height) {
      src = ctx.compareCrossTex[layer];
    } else if (ctx.activeCrossSession && ctx.activeCrossSession.layout === cross) {
      src = ctx.activeCrossSession.tex[layer];
    } else {
      src = composeCubeCross(proj, layer, cross).rgba;
    }
  } else if (
    ctx.compareHeld && ctx.compareSnap && ctx.compareSnap.slotId === activeTextureSlotId(proj) &&
    ctx.compareSnap.tex.width === width && ctx.compareSnap.tex.height === height
  ) {
    src = ctx.compareSnap.tex[layer];
  } else {
    src = proj.texture[layer];
  }

  compositeRgbaToCtx(ctx, ctx2d, width, height, src);

  if (cross) {
    // The margins around the cross belong to no face: shade them so only the six faces read as paintable.
    ctx2d.save();
    // A shade darker than the canvas background, so the faces stand out on the grey or the dark setting alike.
    const bg = typeof document !== 'undefined' ? document.documentElement?.style?.getPropertyValue?.('--canvas-bg')?.trim() : '';
    ctx2d.fillStyle = bg && bg !== '#141416' ? '#2c2c31' : '#111114';
    ctx2d.beginPath();
    ctx2d.rect(0, 0, width * z, height * z);
    for (const cell of cross.cells) {
      const [x0, y0, x1, y1] = cell.rect;
      ctx2d.rect(x0 * z, y0 * z, (x1 - x0) * z, (y1 - y0) * z);
    }
    ctx2d.fill('evenodd');
    ctx2d.restore();
  }

  if (ctx.showPixelGrid && z >= 4) {
    ctx2d.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    for (let x = 0; x <= width; x++) { ctx2d.moveTo(x * z + 0.5, 0); ctx2d.lineTo(x * z + 0.5, height * z); }
    for (let y = 0; y <= height; y++) { ctx2d.moveTo(0, y * z + 0.5); ctx2d.lineTo(width * z, y * z + 0.5); }
    ctx2d.stroke();
  }

  if (cross) {
    ctx2d.font = '10px "Cascadia Mono", Consolas, monospace';
    ctx2d.textBaseline = 'top';
    const box = proj.elements.find((e) => e.kind === 'box') as StudioBox | undefined;
    // While painting, the face under the cursor drops its name tag so it never hides the pixels being edited.
    const hoverCell = ctx.editMode === 'paint' && ctx.hover2dPx ? cubeCrossCellAt(ctx.hover2dPx[0], ctx.hover2dPx[1], cross) : null;
    for (const cell of cross.cells) {
      const x0 = cell.rect[0] * z, y0 = cell.rect[1] * z;
      const cw = (cell.rect[2] - cell.rect[0]) * z, ch = (cell.rect[3] - cell.rect[1]) * z;
      const selected = ctx.editMode === 'edit' && ctx.selectedFace === cell.studioFace;
      ctx2d.strokeStyle = selected ? '#d9822b' : 'rgba(255, 255, 255, 0.25)';
      ctx2d.lineWidth = selected ? 2 : 1;
      ctx2d.strokeRect(x0 + 0.5, y0 + 0.5, cw - 1, ch - 1);
      // Linked highlight: the face under the pointer in the 3D view, dashed.
      if (ctx.hover3dTexel?.face === cell.studioFace) drawHoverOutline(ctx2d, x0, y0, cw, ch);
      if (cw >= 32 && ch >= 14 && hoverCell?.studioFace !== cell.studioFace) {
        // Face name, the face's own texture size, and a link mark when other faces paint the same pixels.
        const uv = box?.faces[cell.studioFace].uv;
        const res = uv ? `${Math.round(Math.abs(uv[2] - uv[0]))}x${Math.round(Math.abs(uv[3] - uv[1]))}` : '';
        const parts: string[] = [cell.spaceboxFace];
        if (cw >= 90 && res) parts.push(res);
        if (cell.sharedWith.length) parts.push(cw >= 130 ? `shared x${cell.sharedWith.length + 1}` : '\u21c4');
        const lbl = parts.join(' \u00b7 ');
        const tw = Math.min(cw - 2, lbl.length * 6 + 6);
        ctx2d.fillStyle = 'rgba(14, 14, 18, 0.72)';
        ctx2d.fillRect(x0 + 1, y0 + 1, tw, 13);
        ctx2d.fillStyle = cell.sharedWith.length ? '#9fc5eb' : '#d9822b';
        ctx2d.fillText(lbl, x0 + 4, y0 + 2, Math.max(1, tw - 4));
      }
    }
  }

  if (ctx.editMode === 'paint' && ctx.symmetryMode !== 'off') {
    const symRect: UVRectPx =
      cross && ctx.hover2dPx
        ? cubeCrossCellAt(ctx.hover2dPx[0], ctx.hover2dPx[1], cross)?.cellRect ?? [0, 0, width, height]
        : ctx.hover2dPx
        ? findFaceClipRect2d(ctx, ctx.hover2dPx[0], ctx.hover2dPx[1]) ?? [0, 0, width, height]
        : [0, 0, width, height];
    const cx = ((symRect[0] + symRect[2]) / 2) * z;
    const cy = ((symRect[1] + symRect[3]) / 2) * z;
    ctx2d.save();
    ctx2d.strokeStyle = 'rgba(48, 224, 255, 0.55)';
    ctx2d.setLineDash([4, 3]);
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    if (ctx.symmetryMode === 'h' || ctx.symmetryMode === 'quad') { ctx2d.moveTo(cx, symRect[1] * z); ctx2d.lineTo(cx, symRect[3] * z); }
    if (ctx.symmetryMode === 'v' || ctx.symmetryMode === 'quad') { ctx2d.moveTo(symRect[0] * z, cy); ctx2d.lineTo(symRect[2] * z, cy); }
    ctx2d.stroke();
    ctx2d.restore();
  }

  if (!cross && ctx.showTileGuides && proj.uvRegions?.length) {
    ctx2d.font = '10px "Cascadia Mono", Consolas, monospace';
    ctx2d.textBaseline = 'top';
    for (const r of proj.uvRegions) {
      const x = r.uv[0] * z, y = r.uv[1] * z;
      const w = (r.uv[2] - r.uv[0]) * z, h = (r.uv[3] - r.uv[1]) * z;
      ctx2d.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx2d.lineWidth = 1;
      ctx2d.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
      if (w >= 38 && h >= 16) {
        const tw = Math.min(w - 2, r.label.length * 6 + 6);
        ctx2d.fillStyle = 'rgba(11, 14, 20, 0.72)';
        ctx2d.fillRect(x + 1, y + 1, tw, 12);
        ctx2d.fillStyle = '#9fc5eb';
        ctx2d.fillText(r.label, x + 4, y + 2);
      }
    }
  }

  if (ctx.editMode === 'paint') {
    if (ctx.painting2d && ctx.shapeStartPx && ctx.lastPaintPx && (ctx.drawTool === 'line' || ctx.drawTool === 'rect' || ctx.drawTool === 'circle')) {
      const [sx, sy] = ctx.shapeStartPx;
      const [ex, ey] = ctx.lastPaintPx;
      const clipRect = cross
        ? (ctx.clipToFace ? cubeCrossCellAt(sx, sy, cross)?.cellRect : undefined)
        : findFaceClipRect2d(ctx, sx, sy);
      const symBounds: UVRectPx = cross
        ? cubeCrossCellAt(sx, sy, cross)?.cellRect ?? [0, 0, width, height]
        : clipRect ?? [0, 0, width, height];
      const pts = previewShapePixels(ctx.drawTool, sx, sy, ex, ey, {
        fillShapes: ctx.fillShapes, symmetry: ctx.symmetryMode, symmetryBounds: symBounds, clipRect,
      });
      ctx2d.fillStyle = ctx.colorHex;
      ctx2d.globalAlpha = Math.max(0.35, ctx.brushOpacity * 0.75);
      for (const [px, py] of pts) {
        if (px >= 0 && py >= 0 && px < width && py < height) ctx2d.fillRect(px * z, py * z, z, z);
      }
      ctx2d.globalAlpha = 1;
    } else if (
      ctx.hover2dPx && !ctx.painting2d &&
      (ctx.drawTool === 'pencil' || ctx.drawTool === 'glow' || ctx.drawTool === 'eraser' || ctx.drawTool === 'shade' || ctx.drawTool === 'noise')
    ) {
      const [hx, hy] = ctx.hover2dPx;
      const minOff = -Math.floor((ctx.brushSize - 1) / 2);
      let bx = hx + minOff, by = hy + minOff, bw = ctx.brushSize, bh = ctx.brushSize;
      const cell = cross ? cubeCrossCellAt(hx, hy, cross) : null;
      const box = cell ? (proj.elements.find((e) => e.kind === 'box') as StudioBox | undefined) : undefined;
      if (cell && box) {
        // A face drawn larger than its texture paints whole texels: outline the texels the brush will change.
        const [nw, nh] = faceNativeSize(box.faces[cell.studioFace].uv, box.faces[cell.studioFace].rotation);
        const kx = (cell.rect[2] - cell.rect[0]) / nw, ky = (cell.rect[3] - cell.rect[1]) / nh;
        if (kx > 1 || ky > 1) {
          bx = cell.rect[0] + (Math.floor((hx - cell.rect[0]) / kx) + minOff) * kx;
          by = cell.rect[1] + (Math.floor((hy - cell.rect[1]) / ky) + minOff) * ky;
          bw = ctx.brushSize * kx;
          bh = ctx.brushSize * ky;
        }
      }
      ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx2d.lineWidth = 1;
      ctx2d.strokeRect(bx * z + 0.5, by * z + 0.5, bw * z - 1, bh * z - 1);
    }
  }

  if (ctx.editMode === 'edit' && !cross) {
    drawUvEditOverlay(ctx, ctx2d, z);
  } else if (ctx.editMode === 'paint' && !cross && ctx.showUvOverlay) {
    const segs = computeElementUvSegments(projectOnActiveSlot(ctx));
    ctx2d.lineWidth = 1;
    ctx2d.strokeStyle = 'rgba(89, 194, 255, 0.50)';
    ctx2d.beginPath();
    for (const s of segs) {
      if (s.elementId === ctx.store.selectedPartId) continue;
      ctx2d.moveTo(s.x0 * z, s.y0 * z);
      ctx2d.lineTo(s.x1 * z, s.y1 * z);
    }
    ctx2d.stroke();

    ctx2d.lineWidth = 1.6;
    ctx2d.strokeStyle = '#ffcf5c';
    ctx2d.beginPath();
    for (const s of segs) {
      if (s.elementId !== ctx.store.selectedPartId) continue;
      ctx2d.moveTo(s.x0 * z, s.y0 * z);
      ctx2d.lineTo(s.x1 * z, s.y1 * z);
    }
    ctx2d.stroke();
  }
}
