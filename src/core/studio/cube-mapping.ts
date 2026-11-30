// Box UV nets, pixel-aligned multi-cell box nets, and 1-Face <-> 6-Face Unfolded Cube Cross mapping.
// Zero DOM / Three.js imports.
import { CUBE_CROSS_LAYOUT, FACE_ORDER, STUDIO_TEX_SIZES, clamp, createBoxElement, nearestStudioTexSize, nextTextureSlotId, round4, type CubeCrossCell, type CubeMappingMode, type NetFaceRequest, type StudioBox, type StudioFaceName, type StudioProject, type StudioTexSize, type StudioTexture, type StudioTextureSlot, type TextureLayer, type UVRectPx, type V3 } from "./types";
import { activeTextureSlotId, blitIntoRect, createStudioTexture, createTextureSlot, findTextureSlot, growTextureCanvas, resampleLayer, resizeProjectTexture } from "./texture-io";

/**
 * Box UV: lays the six faces of `el` out as one classic unfolded net at `el.boxUvOffset`, `pxPerBlock` pixels per
 * block (16 = Blockbench's default). Row 1: up, down; row 2: east, north, west, south.
 */
export function applyBoxUv(el: StudioBox, pxPerBlock: number = el.boxUvDensity ?? 16): void {
  const [u, v] = el.boxUvOffset ?? [0, 0];
  const w = Math.abs(el.to[0] - el.from[0]) * pxPerBlock;
  const h = Math.abs(el.to[1] - el.from[1]) * pxPerBlock;
  const d = Math.abs(el.to[2] - el.from[2]) * pxPerBlock;
  const r = (x0: number, y0: number, x1: number, y1: number): UVRectPx => [round4(u + x0), round4(v + y0), round4(u + x1), round4(v + y1)];
  const set = (f: StudioFaceName, uv: UVRectPx) => { el.faces[f].uv = uv; el.faces[f].rotation = 0; };
  set('up', r(d, 0, d + w, d));
  set('down', r(d + w, d, d + 2 * w, 0));
  set('east', r(0, d, d, d + h));
  set('north', r(d, d, d + w, d + h));
  set('west', r(d + w, d, 2 * d + w, d + h));
  set('south', r(2 * d + w, d, 2 * d + 2 * w, d + h));
}


/**
 * Packs face rects into the smallest square studio texture (32/64/128) with a skyline bottom-left packer.
 * Returns null when they do not fit in 128x128.
 */
export function packFaceRects(faces: readonly NetFaceRequest[]): { size: StudioTexSize; rects: Partial<Record<StudioFaceName, UVRectPx>> } | null {
  const order = faces.map((f, i) => ({ ...f, i })).sort((a, b) => b.h - a.h || b.w - a.w || a.i - b.i);
  for (const size of STUDIO_TEX_SIZES) {
    const sky = new Array<number>(size).fill(0);
    const rects: Partial<Record<StudioFaceName, UVRectPx>> = {};
    let ok = true;
    for (const f of order) {
      if (f.w > size || f.h > size) { ok = false; break; }
      let bestX = -1, bestY = Infinity;
      for (let x = 0; x + f.w <= size; x++) {
        let y = 0;
        for (let k = x; k < x + f.w; k++) if (sky[k]! > y) y = sky[k]!;
        if (y < bestY) { bestY = y; bestX = x; }
      }
      if (bestX < 0 || bestY + f.h > size) { ok = false; break; }
      for (let k = bestX; k < bestX + f.w; k++) sky[k] = bestY + f.h;
      rects[f.face] = [bestX, bestY, bestX + f.w, bestY + f.h];
    }
    if (ok) return { size, rects };
  }
  return null;
}


/** Face size of a box in blocks: [width, height] as the face is seen from outside. */
export function boxFaceDims(size: V3): Record<StudioFaceName, [number, number]> {
  const [dx, dy, dz] = size;
  return { north: [dx, dy], south: [dx, dy], east: [dz, dy], west: [dz, dy], up: [dx, dz], down: [dx, dz] };
}

/**
 * Lays out a pixel-aligned net for one box: every face rect is round(blocks * cellPx) pixels, halving cellPx until
 * the net fits a 128x128 texture. Thin faces (frames, signs) get at least 2 px.
 */
export function planBoxNet(size: V3, cellPx: number): { cellPx: number; size: StudioTexSize; rects: Record<StudioFaceName, UVRectPx> } | null {
  const dims = boxFaceDims(size);
  for (let cp = Math.max(4, Math.round(cellPx)); cp >= 4; cp = Math.floor(cp / 2)) {
    const req = FACE_ORDER.map((face) => ({
      face,
      w: Math.max(2, Math.round(dims[face][0] * cp)),
      h: Math.max(2, Math.round(dims[face][1] * cp)),
    }));
    const packed = packFaceRects(req);
    if (packed) return { cellPx: cp, size: packed.size, rects: packed.rects as Record<StudioFaceName, UVRectPx> };
  }
  return null;
}

/**
 * Auto-UV for a single box (blocks, doors, frames): a clean 6-face net at the box's current pixel density. Each
 * face's current art is moved into its new rect (copied 1:1 when the size matches, otherwise resampled), faces are
 * never swapped. Returns false when the project is not a single box or the net does not fit.
 */
export function unwrapSingleBoxNet(project: StudioProject): boolean {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return false;
  const el = project.elements[0] as StudioBox;
  const size: V3 = [0, 1, 2].map((a) => Math.max(1 / 64, Math.abs(el.to[a]! - el.from[a]!))) as V3;
  const dims = boxFaceDims(size);
  // Current pixel density: the densest face decides (a 64px face on 2 blocks = 32 px per block).
  let density = 0;
  for (const f of FACE_ORDER) {
    const uv = el.faces[f].uv;
    const [bw, bh] = dims[f];
    if (bw >= 0.5) density = Math.max(density, Math.abs(uv[2] - uv[0]) / bw);
    if (bh >= 0.5) density = Math.max(density, Math.abs(uv[3] - uv[1]) / bh);
  }
  const pow2 = [8, 16, 32, 64, 128, 256].reduce((best, v) => (Math.abs(v - density) < Math.abs(best - density) ? v : best), 32);
  const plan = planBoxNet(size, pow2);
  if (!plan) return false;
  const old = project.texture;
  const next = createStudioTexture(plan.size);
  for (const f of FACE_ORDER) {
    const src = [...el.faces[f].uv] as UVRectPx;
    const flipX = src[2] < src[0], flipY = src[3] < src[1];
    const sRect: UVRectPx = [Math.min(src[0], src[2]), Math.min(src[1], src[3]), Math.max(src[0], src[2]), Math.max(src[1], src[3])];
    const dRect = plan.rects[f];
    for (const layer of ['on', 'off', 'em'] as const) {
      blitIntoRect(next[layer], plan.size, dRect, old[layer], old.width, old.height, 'fit', sRect);
    }
    el.faces[f].uv = [flipX ? dRect[2] : dRect[0], flipY ? dRect[3] : dRect[1], flipX ? dRect[0] : dRect[2], flipY ? dRect[1] : dRect[3]];
  }
  project.texture = next;
  return true;
}

/**
 * Texture pixel (fractional, top-down) that face point (s, t) samples, with s left to right and t top to bottom as the
 * face is seen. Follows the face's UV rect, flips and rotation exactly like the mesh compiler.
 */
export function faceTexelAt(uv: UVRectPx, rotation: 0 | 90 | 180 | 270 | undefined, s: number, t: number): [number, number] {
  // Image corners in the compiler's order: bottom-left, bottom-right, top-right, top-left.
  const img: [number, number][] = [[uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]], [uv[0], uv[1]]];
  const shift = (((rotation ?? 0) / 90) | 0) & 3;
  const at = (i: number) => img[(i + shift) & 3]!;
  const bl = at(0), br = at(1), tr = at(2), tl = at(3);
  const x = tl[0] * (1 - s) * (1 - t) + tr[0] * s * (1 - t) + bl[0] * (1 - s) * t + br[0] * s * t;
  const y = tl[1] * (1 - s) * (1 - t) + tr[1] * s * (1 - t) + bl[1] * (1 - s) * t + br[1] * s * t;
  return [x, y];
}

/**
 * Box Net: switches a box to classic Box UV (one unfolded net) and bakes each face's current art into its new rect, so
 * the model looks the same. The net keeps the box's pixel density (snapped to 8/16/32/64/128 px per block); a square
 * 32/64/128 edited texture grows when the net does not fit, otherwise the density is halved until it fits. With texture
 * slots, every face's art is read from its own slot and the box ends up on the edited slot.
 * Returns false when there is no such box.
 */
export function applyBoxNetUnwrap(project: StudioProject, elementId?: string): boolean {
  const el = (elementId
    ? project.elements.find((e) => e.id === elementId)
    : project.elements.find((e) => e.kind === 'box')) as StudioBox | undefined;
  if (!el || el.kind !== 'box') return false;
  const tex = project.texture;
  const W0 = tex.width, H0 = tex.height;
  // Each face's art comes from its own texture slot; the net is baked into the edited texture (the active slot).
  const snaps = new Map<StudioTexture, FaceArtSource>();
  const snap = (t: StudioTexture): FaceArtSource => {
    let v = snaps.get(t);
    if (!v) { v = { on: t.on.slice(), off: t.off.slice(), em: t.em.slice(), w: t.width, h: t.height }; snaps.set(t, v); }
    return v;
  };
  const slotted = Boolean(project.textures?.length);
  const oldFaces = FACE_ORDER.map((f) => ({
    f,
    uv: [...el.faces[f].uv] as UVRectPx,
    rot: el.faces[f].rotation,
    src: snap(slotted ? findTextureSlot(project, el.faces[f].textureId) : tex),
  }));
  const size: V3 = [0, 1, 2].map((a) => Math.max(1 / 64, Math.abs(el.to[a]! - el.from[a]!))) as V3;
  const dims = boxFaceDims(size);
  let density = 0;
  for (const { f, uv } of oldFaces) {
    const [bw, bh] = dims[f];
    if (bw >= 0.5) density = Math.max(density, Math.abs(uv[2] - uv[0]) / bw);
    if (bh >= 0.5) density = Math.max(density, Math.abs(uv[3] - uv[1]) / bh);
  }
  if (!(density > 0)) density = 16;
  let cp = [8, 16, 32, 64, 128, 256].reduce((best, v) => (Math.abs(v - density) < Math.abs(best - density) ? v : best), 16);
  const netOf = (p: number) => ({
    w: Math.round(2 * size[2] * p + 2 * size[0] * p),
    h: Math.round(size[2] * p + size[1] * p),
  });
  const single = project.elements.length === 1;
  // The edited texture (or slot) grows up to 1024 when the net needs it; pixel UVs keep pointing at the same pixels.
  const canGrow = W0 === H0 && (STUDIO_TEX_SIZES as readonly number[]).includes(W0);
  let NW = W0, NH = H0;
  for (;;) {
    const net = netOf(cp);
    const fitSize = canGrow ? STUDIO_TEX_SIZES.find((s) => s >= W0 && s >= net.w && s >= net.h) : undefined;
    if (fitSize !== undefined) { NW = fitSize; NH = fitSize; break; }
    if (net.w <= W0 && net.h <= H0) break;
    if (cp <= 2) break;
    cp = cp / 2;
  }
  if (NW !== W0 || NH !== H0) growTextureCanvas(project, NW, NH);
  const net = netOf(cp);
  let ox = 0, oy = 0;
  if (!single) {
    // Other parts keep their islands: the net starts where this box's faces were, pulled back inside the texture.
    ox = Infinity; oy = Infinity;
    for (const { uv } of oldFaces) { ox = Math.min(ox, uv[0], uv[2]); oy = Math.min(oy, uv[1], uv[3]); }
    ox = clamp(Math.round(Number.isFinite(ox) ? ox : 0), 0, Math.max(0, NW - net.w));
    oy = clamp(Math.round(Number.isFinite(oy) ? oy : 0), 0, Math.max(0, NH - net.h));
  }
  el.uvMode = 'box';
  el.boxUvOffset = [ox, oy];
  el.boxUvDensity = cp;
  applyBoxUv(el, cp);
  bakeFaceArt(project, el, oldFaces);
  if (slotted) {
    const activeId = activeTextureSlotId(project);
    for (const f of FACE_ORDER) el.faces[f].textureId = activeId;
  }
  return true;
}

interface FaceArtSource { on: Uint8Array; off: Uint8Array; em: Uint8Array; w: number; h: number }

/** Copies each face's old art (old rect, rotation, flips) into its current rect, nearest-neighbour. */
function bakeFaceArt(
  project: StudioProject,
  el: StudioBox,
  oldFaces: ReadonlyArray<{ f: StudioFaceName; uv: UVRectPx; rot?: 0 | 90 | 180 | 270; src: FaceArtSource }>,
): void {
  const tex = project.texture;
  const NW = tex.width, NH = tex.height;
  for (const { f, uv, rot, src } of oldFaces) {
    const face = el.faces[f];
    const W0 = src.w, H0 = src.h;
    if (face.hidden) continue;
    const dst = face.uv;
    const x0 = Math.round(Math.min(dst[0], dst[2])), x1 = Math.round(Math.max(dst[0], dst[2]));
    const y0 = Math.round(Math.min(dst[1], dst[3])), y1 = Math.round(Math.max(dst[1], dst[3]));
    const rw = x1 - x0, rh = y1 - y0;
    if (rw <= 0 || rh <= 0) continue;
    for (let y = Math.max(0, y0); y < Math.min(NH, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(NW, x1); x++) {
        // Where this destination pixel sits on the face now, then which old texel showed there.
        const [s, t] = faceCoordOf(dst, face.rotation, x + 0.5, y + 0.5);
        const [ox, oy] = faceTexelAt(uv, rot, s, t);
        const sxp = clamp(Math.floor(ox), 0, W0 - 1), syp = clamp(Math.floor(oy), 0, H0 - 1);
        const si = (syp * W0 + sxp) * 4, di = (y * NW + x) * 4;
        for (const layer of ['on', 'off', 'em'] as const) {
          const d = tex[layer], s0 = src[layer];
          d[di] = s0[si]!; d[di + 1] = s0[si + 1]!; d[di + 2] = s0[si + 2]!; d[di + 3] = s0[si + 3]!;
        }
      }
    }
  }
}

/** Inverse of {@link faceTexelAt} for a face's current rect: face point (s, t) shown at texture pixel (px, py). */
function faceCoordOf(uv: UVRectPx, rotation: 0 | 90 | 180 | 270 | undefined, px: number, py: number): [number, number] {
  // The map is affine: solve with the three corners (s,t) = (0,0), (1,0), (0,1).
  const o = faceTexelAt(uv, rotation, 0, 0);
  const a = faceTexelAt(uv, rotation, 1, 0);
  const b = faceTexelAt(uv, rotation, 0, 1);
  const ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1];
  const det = ax * by - ay * bx;
  if (Math.abs(det) < 1e-9) return [0, 0];
  const dx = px - o[0], dy = py - o[1];
  return [clamp((dx * by - dy * bx) / det, 0, 1), clamp((ax * dy - ay * dx) / det, 0, 1)];
}



/** Returns true when this project is a single axis-aligned box without a locked .obj model. */
export function isUnitCubicBox(project: StudioProject): boolean {
  if (project.meta.modelObj || project.elements.length !== 1) return false;
  const el = project.elements[0]!;
  if (el.kind !== 'box') return false;
  return el.rotation[0] === 0 && el.rotation[1] === 0 && el.rotation[2] === 0;
}

/** Detects whether a project currently behaves as 1-Face (All), 6-Face (Unfolded), or Custom UV model. */
export function detectCubeMapping(project: StudioProject): CubeMappingMode {
  if (!isUnitCubicBox(project)) return 'custom';
  if (project.meta.cubeMapping === 'single' || project.meta.cubeMapping === 'six_face' || project.meta.cubeMapping === 'custom') {
    return project.meta.cubeMapping;
  }
  const box = project.elements[0] as StudioBox;
  if (box.uvMode === 'box') return 'custom';
  const multi = Boolean(project.textures?.length);
  if (multi) {
    const ids = new Set<string>();
    for (const f of FACE_ORDER) {
      const fc = box.faces[f];
      if (fc.hidden || fc.rotation) return 'custom';
      const slot = findTextureSlot(project, fc.textureId);
      if (fc.uv[0] !== 0 || fc.uv[1] !== 0 || fc.uv[2] !== slot.width || fc.uv[3] !== slot.height) return 'custom';
      ids.add(slot.id);
    }
    return ids.size <= 1 ? 'single' : 'six_face';
  }
  const W = project.texture.width, H = project.texture.height;
  const allFull = FACE_ORDER.every((f) => {
    const fc = box.faces[f];
    return !fc.hidden && !fc.rotation && fc.uv[0] === 0 && fc.uv[1] === 0 && fc.uv[2] === W && fc.uv[3] === H;
  });
  return allFull ? 'single' : 'custom';
}

function readFaceSampleBuffer(project: StudioProject, box: StudioBox, sf: StudioFaceName, size: number): StudioTexture {
  const slot = findTextureSlot(project, box.faces[sf].textureId);
  const uv = box.faces[sf].uv;
  const rot = box.faces[sf].rotation ?? 0;
  const out = createStudioTexture(clamp(size, 16, 1024) as StudioTexSize);
  out.width = size;
  out.height = size;
  const len = size * size * 4;
  out.on = new Uint8Array(len);
  out.off = new Uint8Array(len);
  out.em = new Uint8Array(len);
  if (rot === 0 && uv[0] === 0 && uv[1] === 0 && uv[2] === slot.width && uv[3] === slot.height && slot.width === size && slot.height === size) {
    out.on.set(slot.on);
    out.off.set(slot.off);
    out.em.set(slot.em);
    return out;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [ox, oy] = faceTexelAt(uv, rot, (x + 0.5) / size, (y + 0.5) / size);
      const sxp = clamp(Math.floor(ox), 0, slot.width - 1);
      const syp = clamp(Math.floor(oy), 0, slot.height - 1);
      const si = (syp * slot.width + sxp) * 4;
      const di = (y * size + x) * 4;
      for (const l of ['on', 'off', 'em'] as const) {
        out[l][di] = slot[l][si]!;
        out[l][di + 1] = slot[l][si + 1]!;
        out[l][di + 2] = slot[l][si + 2]!;
        out[l][di + 3] = slot[l][si + 3]!;
      }
    }
  }
  return out;
}

/**
 * Switches a single-box project between `1-Face (All)` and `6-Face (Unfolded Cube)` mapping while preserving
 * existing face pixel art.
 */
export function switchCubeMapping(project: StudioProject, mode: 'single' | 'six_face', faceSize?: StudioTexSize): boolean {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return false;
  const box = project.elements[0] as StudioBox;
  const fwdSlot = findTextureSlot(project, box.faces.south.textureId);
  const targetSize = faceSize ?? nearestStudioTexSize(
    Math.max(16, Math.round(Math.abs(box.faces.south.uv[2] - box.faces.south.uv[0])) || fwdSlot.width),
    Math.max(16, Math.round(Math.abs(box.faces.south.uv[3] - box.faces.south.uv[1])) || fwdSlot.height),
  );

  if (mode === 'single') {
    const baked = readFaceSampleBuffer(project, box, 'south', targetSize);
    project.textures = undefined;
    project.texture = baked;
    box.uvMode = 'face';
    delete box.boxUvOffset;
    for (const f of FACE_ORDER) {
      box.faces[f].uv = [0, 0, targetSize, targetSize];
      box.faces[f].rotation = 0;
      delete box.faces[f].textureId;
      delete box.faces[f].repeat;
      delete box.faces[f].hidden;
    }
    project.meta.cubeMapping = 'single';
    return true;
  }

  const faceBufs = new Map<StudioFaceName, StudioTexture>();
  for (const cell of CUBE_CROSS_LAYOUT) {
    faceBufs.set(cell.studioFace, readFaceSampleBuffer(project, box, cell.studioFace, targetSize));
  }
  const slots: StudioTextureSlot[] = [];
  for (const cell of CUBE_CROSS_LAYOUT) {
    const art = faceBufs.get(cell.studioFace)!;
    const slot: StudioTextureSlot = {
      id: nextTextureSlotId(),
      name: `${project.meta.blockId || 'block'}_${cell.spaceboxFace.toLowerCase()}.png`,
      width: targetSize,
      height: targetSize,
      on: art.on,
      off: art.off,
      em: art.em,
    };
    slots.push(slot);
    box.faces[cell.studioFace].textureId = slot.id;
    box.faces[cell.studioFace].uv = [0, 0, targetSize, targetSize];
    box.faces[cell.studioFace].rotation = 0;
    delete box.faces[cell.studioFace].repeat;
    delete box.faces[cell.studioFace].hidden;
  }
  box.uvMode = 'face';
  delete box.boxUvOffset;
  project.textures = slots;
  const fwdIdx = CUBE_CROSS_LAYOUT.findIndex((c) => c.studioFace === 'south');
  project.texture = slots[fwdIdx >= 0 ? fwdIdx : 0]!;
  project.meta.cubeMapping = 'six_face';
  return true;
}

/** Composes the 4x3 unfolded cube cross RGBA buffer from the project's 6 faces on `layer`. */
export function composeCubeCross(
  project: StudioProject,
  layer: TextureLayer,
): { width: number; height: number; faceSize: number; rgba: Uint8Array; cellRects: Record<StudioFaceName, UVRectPx> } {
  const box = (project.elements.find((e) => e.kind === 'box') as StudioBox | undefined) ?? createBoxElement();
  let faceSize = 0;
  for (const cell of CUBE_CROSS_LAYOUT) {
    const slot = findTextureSlot(project, box.faces[cell.studioFace].textureId);
    const span = Math.max(Math.round(Math.abs(box.faces[cell.studioFace].uv[2] - box.faces[cell.studioFace].uv[0])), slot.width);
    if (span > faceSize) faceSize = span;
  }
  if (faceSize <= 0) faceSize = 32;
  faceSize = nearestStudioTexSize(faceSize, faceSize);
  const width = faceSize * 4;
  const height = faceSize * 3;
  const rgba = new Uint8Array(width * height * 4);
  const cellRects = {} as Record<StudioFaceName, UVRectPx>;

  for (const cell of CUBE_CROSS_LAYOUT) {
    const buf = readFaceSampleBuffer(project, box, cell.studioFace, faceSize);
    const x0 = cell.col * faceSize;
    const y0 = cell.row * faceSize;
    cellRects[cell.studioFace] = [x0, y0, x0 + faceSize, y0 + faceSize];
    const src = buf[layer];
    for (let y = 0; y < faceSize; y++) {
      const si = y * faceSize * 4;
      const di = ((y0 + y) * width + x0) * 4;
      rgba.set(src.subarray(si, si + faceSize * 4), di);
    }
  }
  return { width, height, faceSize, rgba, cellRects };
}

/** Maps a pixel `(px, py)` on the 4x3 unfolded cross to its Spacebox face cell + local pixel coords. */
export function cubeCrossCellAt(
  px: number,
  py: number,
  faceSize: number,
): (CubeCrossCell & { localX: number; localY: number; cellRect: UVRectPx }) | null {
  if (px < 0 || py < 0 || px >= faceSize * 4 || py >= faceSize * 3) return null;
  const col = Math.floor(px / faceSize);
  const row = Math.floor(py / faceSize);
  const hit = CUBE_CROSS_LAYOUT.find((c) => c.col === col && c.row === row);
  if (!hit) return null;
  return {
    ...hit,
    localX: clamp(Math.floor(px - col * faceSize), 0, faceSize - 1),
    localY: clamp(Math.floor(py - row * faceSize), 0, faceSize - 1),
    cellRect: [col * faceSize, row * faceSize, (col + 1) * faceSize, (row + 1) * faceSize],
  };
}

/** Writes edited 4x3 unfolded cube cross pixels cleanly back into the 6 face slots. */
export function applyCrossBufferToSlots(
  project: StudioProject,
  layer: TextureLayer,
  crossRgba: Uint8Array,
  faceSize: number,
): void {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return;
  const box = project.elements[0] as StudioBox;
  const multi = Boolean(project.textures?.length);
  const seenSlots = new Set<string>();
  let needsSplit = !multi;
  if (multi) {
    for (const cell of CUBE_CROSS_LAYOUT) {
      const id = findTextureSlot(project, box.faces[cell.studioFace].textureId).id;
      if (seenSlots.has(id)) { needsSplit = true; break; }
      seenSlots.add(id);
    }
  }
  if (needsSplit) {
    switchCubeMapping(project, 'six_face', faceSize as StudioTexSize);
  }
  const crossW = faceSize * 4;
  for (const cell of CUBE_CROSS_LAYOUT) {
    const slot = findTextureSlot(project, box.faces[cell.studioFace].textureId);
    if (slot.width !== faceSize || slot.height !== faceSize) {
      const prev = project.texture;
      project.texture = slot;
      resizeProjectTexture(project, faceSize, faceSize);
      project.texture = prev;
    }
    const x0 = cell.col * faceSize;
    const y0 = cell.row * faceSize;
    const dst = slot[layer];
    for (let y = 0; y < faceSize; y++) {
      const si = ((y0 + y) * crossW + x0) * 4;
      dst.set(crossRgba.subarray(si, si + faceSize * 4), y * faceSize * 4);
    }
  }
}
