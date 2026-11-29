// Interactive UV editing for boxes, cylinders, and mesh islands: hit-testing rectangles on the texture,
// moving/resizing them with 1 px snapping, rotating/flipping, and Box UV nets. Pure logic: no DOM, no Three.js.

import {
  applyBoxUv,
  type StudioBox,
  type StudioCylinder,
  type StudioFaceName,
  type StudioMesh,
  type UVRectPx,
} from './model-studio';

export const UV_FACES: readonly StudioFaceName[] = ['north', 'south', 'east', 'west', 'up', 'down'];
export const UV_FACE_LETTER: Record<StudioFaceName, string> = { north: 'N', south: 'S', east: 'E', west: 'W', up: 'U', down: 'D' };
export const SPACEBOX_FACE_LABEL: Record<StudioFaceName, string> = {
  up: 'Up',
  down: 'Down',
  west: 'Left',
  east: 'Right',
  south: 'Forward',
  north: 'Back',
};
export const SPACEBOX_FACE_SHORT: Record<StudioFaceName, string> = {
  up: 'Up',
  down: 'Dn',
  west: 'L',
  east: 'R',
  south: 'Fwd',
  north: 'Bk',
};

export type CylinderSurface = 'side' | 'top' | 'bottom';
export const CYLINDER_SURFACES: readonly CylinderSurface[] = ['side', 'top', 'bottom'];

/** Which part of a face rectangle the pointer grabbed. */
export type UvHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface UvHit {
  face: StudioFaceName;
  handle: UvHandle;
}

/** Rect with x0 <= x1 and y0 <= y1, plus whether the stored rect was flipped on each axis. */
export function normalizeUv(uv: UVRectPx): { rect: UVRectPx; flipU: boolean; flipV: boolean } {
  return {
    rect: [Math.min(uv[0], uv[2]), Math.min(uv[1], uv[3]), Math.max(uv[0], uv[2]), Math.max(uv[1], uv[3])],
    flipU: uv[2] < uv[0],
    flipV: uv[3] < uv[1],
  };
}

const denormalize = (r: UVRectPx, flipU: boolean, flipV: boolean): UVRectPx =>
  [flipU ? r[2] : r[0], flipV ? r[3] : r[1], flipU ? r[0] : r[2], flipV ? r[1] : r[3]];

/**
 * Finds the face rectangle (and handle) under texture pixel (px, py). `grab` is the edge/corner tolerance in texture
 * pixels. Faces listed first win; the selected face should be passed first.
 */
export function hitTestUv(el: StudioBox, faces: readonly StudioFaceName[], px: number, py: number, grab = 1.5): UvHit | null {
  for (const face of faces) {
    const f = el.faces[face];
    if (f.hidden) continue;
    const [x0, y0, x1, y1] = normalizeUv(f.uv).rect;
    if (px < x0 - grab || px > x1 + grab || py < y0 - grab || py > y1 + grab) continue;
    const nearW = Math.abs(px - x0) <= grab, nearE = Math.abs(px - x1) <= grab;
    const nearN = Math.abs(py - y0) <= grab, nearS = Math.abs(py - y1) <= grab;
    // Small rects: prefer moving unless the pointer is clearly on an edge.
    const small = x1 - x0 < grab * 4 || y1 - y0 < grab * 4;
    let handle: UvHandle = 'move';
    if (!small || !(px > x0 && px < x1 && py > y0 && py < y1)) {
      const v = nearN ? 'n' : nearS ? 's' : '';
      const h = nearW ? 'w' : nearE ? 'e' : '';
      if (v || h) handle = (v + h) as UvHandle;
    }
    return { face, handle };
  }
  return null;
}

/**
 * New UV for a drag of (dx, dy) texture pixels from `start` with `handle`. Values snap to whole pixels, stay inside the
 * texture, keep at least 1 px, and a flipped rect stays flipped.
 */
export function dragUv(start: UVRectPx, handle: UvHandle, dx: number, dy: number, texW: number, texH: number): UVRectPx {
  const { rect, flipU, flipV } = normalizeUv(start);
  let [x0, y0, x1, y1] = rect;
  const sx = Math.round(dx), sy = Math.round(dy);
  if (handle === 'move') {
    const w = x1 - x0, h = y1 - y0;
    const nx = Math.min(Math.max(0, Math.round(x0 + sx)), Math.max(0, texW - w));
    const ny = Math.min(Math.max(0, Math.round(y0 + sy)), Math.max(0, texH - h));
    return denormalize([nx, ny, nx + w, ny + h], flipU, flipV);
  }
  if (handle.includes('w')) x0 = Math.min(Math.max(0, Math.round(x0 + sx)), x1 - 1);
  if (handle.includes('e')) x1 = Math.max(Math.min(texW, Math.round(x1 + sx)), x0 + 1);
  if (handle.includes('n')) y0 = Math.min(Math.max(0, Math.round(y0 + sy)), y1 - 1);
  if (handle.includes('s')) y1 = Math.max(Math.min(texH, Math.round(y1 + sy)), y0 + 1);
  return denormalize([x0, y0, x1, y1], flipU, flipV);
}

/** Rotates the face's UV by 90 degrees clockwise. */
export function rotateFaceUv(el: StudioBox, face: StudioFaceName): void {
  const f = el.faces[face];
  f.rotation = (((f.rotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270;
}

/** Mirrors the face's UV horizontally (`u`) or vertically (`v`). */
export function flipFaceUv(el: StudioBox, face: StudioFaceName, axis: 'u' | 'v'): void {
  const uv = el.faces[face].uv;
  el.faces[face].uv = axis === 'u' ? [uv[2], uv[1], uv[0], uv[3]] : [uv[0], uv[3], uv[2], uv[1]];
}

/**
 * Applies a drag to one face of `el`. In Box UV mode every handle moves the whole net (the offset); otherwise only
 * that face's rectangle changes. `startEl` is the element as it was when the drag began.
 */
export function applyUvDrag(el: StudioBox, startEl: StudioBox, face: StudioFaceName, handle: UvHandle, dx: number, dy: number, texW: number, texH: number, pxPerBlock?: number): void {
  if (el.uvMode === 'box') {
    const [u, v] = startEl.boxUvOffset ?? [0, 0];
    el.boxUvOffset = [Math.max(0, Math.round(u + dx)), Math.max(0, Math.round(v + dy))];
    applyBoxUv(el, pxPerBlock);
    return;
  }
  el.faces[face].uv = dragUv(startEl.faces[face].uv, handle, dx, dy, texW, texH);
}

/** Switches a box between per-face UV and Box UV; Box UV starts at the top-left of the current face rectangles. */
export function setBoxUvMode(el: StudioBox, mode: 'box' | 'face', pxPerBlock?: number): void {
  if (mode === 'face') {
    el.uvMode = 'face';
    return;
  }
  let u = Infinity, v = Infinity;
  for (const f of UV_FACES) {
    const r = normalizeUv(el.faces[f].uv).rect;
    u = Math.min(u, r[0]);
    v = Math.min(v, r[1]);
  }
  el.uvMode = 'box';
  el.boxUvOffset = [Number.isFinite(u) ? Math.round(u) : 0, Number.isFinite(v) ? Math.round(v) : 0];
  applyBoxUv(el, pxPerBlock);
}

const hitTestRect = (rect: UVRectPx, px: number, py: number, grab: number): UvHandle | null => {
  const [x0, y0, x1, y1] = normalizeUv(rect).rect;
  if (px < x0 - grab || px > x1 + grab || py < y0 - grab || py > y1 + grab) return null;
  const nearW = Math.abs(px - x0) <= grab, nearE = Math.abs(px - x1) <= grab;
  const nearN = Math.abs(py - y0) <= grab, nearS = Math.abs(py - y1) <= grab;
  const small = x1 - x0 < grab * 4 || y1 - y0 < grab * 4;
  if (!small || !(px > x0 && px < x1 && py > y0 && py < y1)) {
    const v = nearN ? 'n' : nearS ? 's' : '';
    const h = nearW ? 'w' : nearE ? 'e' : '';
    if (v || h) return (v + h) as UvHandle;
  }
  return 'move';
};

/** Hit-tests cylinder surface UV rectangles (`side`, `top`, `bottom`). */
export function hitTestCylinderUv(
  el: StudioCylinder,
  surfaces: readonly CylinderSurface[],
  px: number,
  py: number,
  grab = 1.5,
): { surface: CylinderSurface; handle: UvHandle } | null {
  for (const s of surfaces) {
    const handle = hitTestRect(el.uv[s], px, py, grab);
    if (handle) return { surface: s, handle };
  }
  return null;
}

/** Applies a UV drag to one cylinder surface (`side`, `top`, `bottom`). */
export function applyCylinderUvDrag(
  el: StudioCylinder,
  startEl: StudioCylinder,
  surface: CylinderSurface,
  handle: UvHandle,
  dx: number,
  dy: number,
  texW: number,
  texH: number,
): void {
  el.uv[surface] = dragUv(startEl.uv[surface], handle, dx, dy, texW, texH);
}

/** Returns top-down pixel bounding box `[x0, y0, x1, y1]` of a `StudioMesh`'s normalized UVs. */
export function getMeshUvBoundsPx(el: StudioMesh, texW: number, texH: number): UVRectPx {
  if (el.uvs.length < 2) return [0, 0, texW, texH];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < el.uvs.length; i += 2) {
    const px = Math.max(0, Math.min(texW, el.uvs[i]! * texW));
    const py = Math.max(0, Math.min(texH, (1 - el.uvs[i + 1]!) * texH));
    if (px < x0) x0 = px;
    if (px > x1) x1 = px;
    if (py < y0) y0 = py;
    if (py > y1) y1 = py;
  }
  if (!Number.isFinite(x0)) return [0, 0, texW, texH];
  return [Math.floor(x0), Math.floor(y0), Math.max(Math.floor(x0) + 1, Math.ceil(x1)), Math.max(Math.floor(y0) + 1, Math.ceil(y1))];
}

/** Hit-tests the bounding UV island of a `StudioMesh`. */
export function hitTestMeshUv(el: StudioMesh, px: number, py: number, texW: number, texH: number, grab = 1.5): UvHandle | null {
  return hitTestRect(getMeshUvBoundsPx(el, texW, texH), px, py, grab);
}

/** Remaps all normalized UVs of `el` linearly from `startEl`'s bounding rect onto `targetRect`. */
export function remapMeshUvToRect(
  el: StudioMesh,
  startEl: StudioMesh,
  targetRect: UVRectPx,
  texW: number,
  texH: number,
): void {
  const src = getMeshUvBoundsPx(startEl, texW, texH);
  const sw = Math.max(1e-6, src[2] - src[0]);
  const sh = Math.max(1e-6, src[3] - src[1]);
  const dw = Math.max(1, targetRect[2] - targetRect[0]);
  const dh = Math.max(1, targetRect[3] - targetRect[1]);
  for (let i = 0; i + 1 < startEl.uvs.length; i += 2) {
    const px = startEl.uvs[i]! * texW;
    const py = (1 - startEl.uvs[i + 1]!) * texH;
    const nx = targetRect[0] + ((px - src[0]) / sw) * dw;
    const ny = targetRect[1] + ((py - src[1]) / sh) * dh;
    el.uvs[i] = nx / texW;
    el.uvs[i + 1] = 1 - ny / texH;
  }
}

/** Translates or resizes a `StudioMesh` UV island in top-down pixels. */
export function applyMeshUvDrag(
  el: StudioMesh,
  startEl: StudioMesh,
  handle: UvHandle,
  dx: number,
  dy: number,
  texW: number,
  texH: number,
): void {
  const startRect = getMeshUvBoundsPx(startEl, texW, texH);
  const nextRect = dragUv(startRect, handle, dx, dy, texW, texH);
  remapMeshUvToRect(el, startEl, nextRect, texW, texH);
}
