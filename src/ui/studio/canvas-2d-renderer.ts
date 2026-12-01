// 2D UV/pixel canvas rendering, 6-face unfolded cross compositing, compare snapshots,
// face clip-rect & active-slot UV queries, and 3D mini texture preview for ModelStudioPanel.

import type * as THREE from 'three';
import {
  CUBE_CROSS_LAYOUT, activeTextureSlotId, composeCubeCross, computeElementUvSegments,
  cubeCrossCellAt, detectCubeMapping, elementUvRects, findTextureSlot, isUnitCubicBox,
  type StudioBox, type StudioFaceName, type StudioProject, type StudioTextureSlot, type UVRectPx,
} from '../../core/model-studio';
import {
  CYLINDER_SURFACES, SPACEBOX_FACE_SHORT, UV_FACES, UV_FACE_LETTER, getMeshUvBoundsPx, normalizeUv,
} from '../../core/uv-edit';
import { previewShapePixels } from '../../core/pixel-paint';
import { isCrossMode, q, selectedElement, type StudioContext } from './studio-state-and-shell';

export function getCanvasTexDims(ctx: StudioContext): { width: number; height: number; crossFaceSize: number } {
  const proj = ctx.store.project;
  if (isCrossMode(ctx) && ctx.editMode === 'paint') {
    const faceSize = ctx.activeCrossSession?.faceSize ?? composeCubeCross(proj, ctx.store.activeLayer).faceSize;
    return { width: faceSize * 4, height: faceSize * 3, crossFaceSize: faceSize };
  }
  return { width: proj.texture.width, height: proj.texture.height, crossFaceSize: 0 };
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

export function slotThumbUrl(ctx: StudioContext, slot: StudioTextureSlot): string {
  const c = ctx.thumbBufferCanvas;
  c.width = slot.width;
  c.height = slot.height;
  const tctx = c.getContext('2d');
  if (!tctx) return '';
  const img = tctx.createImageData(slot.width, slot.height);
  img.data.set(slot.on);
  tctx.putImageData(img, 0, 0);
  return c.toDataURL();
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

export function syncCubeMapBar(ctx: StudioContext): void {
  const bar = ctx.root.querySelector<HTMLElement>('#st-cube-map-bar');
  if (!bar) return;
  const isUnitCube = isUnitCubicBox(ctx.store.project);
  bar.style.display = isUnitCube ? '' : 'none';
  if (!isUnitCube) return;
  const mode = detectCubeMapping(ctx.store.project);
  bar.querySelectorAll<HTMLButtonElement>('#st-cubemap-seg button[data-cubemap]').forEach((b) =>
    b.classList.toggle('on', b.dataset.cubemap === mode),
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
  let src: Uint8Array, width: number, height: number, faceSize = 0;
  if (cross) {
    const c = composeCubeCross(proj, layer);
    src = c.rgba; width = c.width; height = c.height; faceSize = c.faceSize;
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
    if (cross && faceSize > 0) {
      const cell = CUBE_CROSS_LAYOUT.find((c) => c.studioFace === ctx.hover3dTexel!.face);
      if (cell) { hx += cell.col * faceSize; hy += cell.row * faceSize; show = true; }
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
  const { width, height, crossFaceSize } = getCanvasTexDims(ctx);
  const z = effectiveZoom(ctx);
  const targetW = width * z;
  const targetH = height * z;
  if (c2d.width !== targetW) c2d.width = targetW;
  if (c2d.height !== targetH) c2d.height = targetH;

  const ctx2d = c2d.getContext('2d')!;
  let src: Uint8Array;
  if (crossFaceSize > 0) {
    if (ctx.compareHeld && ctx.compareCrossTex && ctx.compareCrossTex.width === width && ctx.compareCrossTex.height === height) {
      src = ctx.compareCrossTex[layer];
    } else if (ctx.activeCrossSession && ctx.activeCrossSession.faceSize === crossFaceSize) {
      src = ctx.activeCrossSession.tex[layer];
    } else {
      src = composeCubeCross(proj, layer).rgba;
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

  if (crossFaceSize > 0) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        if (!CUBE_CROSS_LAYOUT.some((x) => x.col === c && x.row === r)) {
          ctx2d.fillStyle = '#111114';
          ctx2d.fillRect(c * crossFaceSize * z, r * crossFaceSize * z, crossFaceSize * z, crossFaceSize * z);
        }
      }
    }
  }

  if (ctx.showPixelGrid && z >= 4) {
    ctx2d.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    for (let x = 0; x <= width; x++) { ctx2d.moveTo(x * z + 0.5, 0); ctx2d.lineTo(x * z + 0.5, height * z); }
    for (let y = 0; y <= height; y++) { ctx2d.moveTo(0, y * z + 0.5); ctx2d.lineTo(width * z, y * z + 0.5); }
    ctx2d.stroke();
  }

  if (crossFaceSize > 0) {
    ctx2d.font = '10px "Cascadia Mono", Consolas, monospace';
    ctx2d.textBaseline = 'top';
    const cw = crossFaceSize * z;
    for (const cell of CUBE_CROSS_LAYOUT) {
      const x0 = cell.col * cw, y0 = cell.row * cw;
      ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx2d.lineWidth = 1;
      ctx2d.strokeRect(x0 + 0.5, y0 + 0.5, cw - 1, cw - 1);
      if (cw >= 32) {
        const lbl = cell.spaceboxFace;
        const tw = lbl.length * 6 + 6;
        ctx2d.fillStyle = 'rgba(14, 14, 18, 0.72)';
        ctx2d.fillRect(x0 + 1, y0 + 1, Math.min(cw - 2, tw), 13);
        ctx2d.fillStyle = '#d9822b';
        ctx2d.fillText(lbl, x0 + 4, y0 + 2);
      }
    }
  }

  if (ctx.editMode === 'paint' && ctx.symmetryMode !== 'off') {
    const symRect: UVRectPx =
      crossFaceSize > 0 && ctx.hover2dPx
        ? cubeCrossCellAt(ctx.hover2dPx[0], ctx.hover2dPx[1], crossFaceSize)?.cellRect ?? [0, 0, width, height]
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

  if (crossFaceSize === 0 && ctx.showTileGuides && proj.uvRegions?.length) {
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
      const clipRect = crossFaceSize > 0
        ? (ctx.clipToFace ? cubeCrossCellAt(sx, sy, crossFaceSize)?.cellRect : undefined)
        : findFaceClipRect2d(ctx, sx, sy);
      const symBounds: UVRectPx = crossFaceSize > 0
        ? cubeCrossCellAt(sx, sy, crossFaceSize)?.cellRect ?? [0, 0, width, height]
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
      ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx2d.lineWidth = 1;
      ctx2d.strokeRect((hx + minOff) * z + 0.5, (hy + minOff) * z + 0.5, ctx.brushSize * z - 1, ctx.brushSize * z - 1);
    }
  }

  if (ctx.editMode === 'edit' && crossFaceSize === 0) {
    drawUvEditOverlay(ctx, ctx2d, z);
  } else if (ctx.editMode === 'paint' && crossFaceSize === 0 && ctx.showUvOverlay) {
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
