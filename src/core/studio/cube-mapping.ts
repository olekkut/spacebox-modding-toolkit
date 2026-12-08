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

/** Native pixel size of a face's art as the face is seen: its UV rect, width/height swapped for 90/270 rotation. */
export function faceNativeSize(uv: UVRectPx, rotation: 0 | 90 | 180 | 270 | undefined): [number, number] {
  const w = Math.max(1, Math.round(Math.abs(uv[2] - uv[0])));
  const h = Math.max(1, Math.round(Math.abs(uv[3] - uv[1])));
  return rotation === 90 || rotation === 270 ? [h, w] : [w, h];
}

/** Copies one face's art out at its native size (rotation and flips baked in), nearest-neighbour. */
function extractFaceArt(project: StudioProject, box: StudioBox, sf: StudioFaceName, size?: [number, number]): StudioTexture {
  const slot = findTextureSlot(project, box.faces[sf].textureId);
  const uv = box.faces[sf].uv;
  const rot = box.faces[sf].rotation ?? 0;
  const [w, h] = size ?? faceNativeSize(uv, rot);
  const len = w * h * 4;
  const out: StudioTexture = { width: w, height: h, on: new Uint8Array(len), off: new Uint8Array(len), em: new Uint8Array(len) };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [ox, oy] = faceTexelAt(uv, rot, (x + 0.5) / w, (y + 0.5) / h);
      const si = (clamp(Math.floor(oy), 0, slot.height - 1) * slot.width + clamp(Math.floor(ox), 0, slot.width - 1)) * 4;
      const di = (y * w + x) * 4;
      for (const l of ['on', 'off', 'em'] as const) {
        out[l][di] = slot[l][si]!; out[l][di + 1] = slot[l][si + 1]!; out[l][di + 2] = slot[l][si + 2]!; out[l][di + 3] = slot[l][si + 3]!;
      }
    }
  }
  return out;
}

function sameArt(a: StudioTexture, b: StudioTexture): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (const l of ['on', 'off', 'em'] as const) {
    const x = a[l], y = b[l];
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  }
  return true;
}

/** Faces whose art differs from the Forward face (what `1-Face (All)` would discard). Empty when not a single box. */
export function facesDifferingFromForward(project: StudioProject): StudioFaceName[] {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return [];
  const box = project.elements[0] as StudioBox;
  const fwd = extractFaceArt(project, box, 'south');
  return FACE_ORDER.filter((f) => f !== 'south' && !sameArt(extractFaceArt(project, box, f, [fwd.width, fwd.height]), fwd));
}

/**
 * Textures a whole-face tool (the stamps) changes on a 6-Face cube: the selected face's texture, or every visible
 * face's texture when no face is selected. `faces` lists every visible face that shows one of them, since a texture
 * can be shared by several faces.
 */
export function cubeFaceTargets(
  project: StudioProject,
  face: StudioFaceName | null,
): { slots: StudioTextureSlot[]; faces: StudioFaceName[] } {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return { slots: [], faces: [] };
  const box = project.elements[0] as StudioBox;
  const visible = FACE_ORDER.filter((f) => !box.faces[f].hidden);
  const slots: StudioTextureSlot[] = [];
  for (const f of face ? [face] : visible) {
    const slot = findTextureSlot(project, box.faces[f].textureId);
    if (!slots.includes(slot)) slots.push(slot);
  }
  const faces = visible.filter((f) => slots.includes(findTextureSlot(project, box.faces[f].textureId)));
  return { slots, faces };
}

/**
 * Switches a single-box project between `1-Face (All)` and `6-Face (Unfolded Cube)` mapping. Art is never resampled:
 * - `six_face`: every face gets its own texture, a 1:1 copy of what it shows now at its native size (a 32x64 face
 *   stays 32x64). Switching back without edits gives back the exact same texture.
 * - `single`: the Forward face's art goes on all six faces at its native size; the other faces' art is dropped (check
 *   {@link facesDifferingFromForward} first and ask).
 * `faceSize` (optional) resamples each face to that width, keeping its aspect.
 */
export function switchCubeMapping(project: StudioProject, mode: 'single' | 'six_face', faceSize?: number): boolean {
  if (project.elements.length !== 1 || project.elements[0]!.kind !== 'box') return false;
  const box = project.elements[0] as StudioBox;
  const sizeFor = (f: StudioFaceName): [number, number] | undefined => {
    if (!faceSize) return undefined;
    const [w, h] = faceNativeSize(box.faces[f].uv, box.faces[f].rotation);
    return [Math.max(1, Math.round(faceSize)), Math.max(1, Math.round((faceSize * h) / w))];
  };

  if (mode === 'single') {
    const art = extractFaceArt(project, box, 'south', sizeFor('south'));
    project.textures = undefined;
    project.texture = art;
    box.uvMode = 'face';
    delete box.boxUvOffset;
    for (const f of FACE_ORDER) {
      box.faces[f].uv = [0, 0, art.width, art.height];
      box.faces[f].rotation = 0;
      delete box.faces[f].textureId;
      delete box.faces[f].repeat;
      delete box.faces[f].hidden;
    }
    project.meta.cubeMapping = 'single';
    return true;
  }

  const arts = new Map<StudioFaceName, StudioTexture>();
  for (const cell of CUBE_CROSS_LAYOUT) arts.set(cell.studioFace, extractFaceArt(project, box, cell.studioFace, sizeFor(cell.studioFace)));
  const slots: StudioTextureSlot[] = [];
  for (const cell of CUBE_CROSS_LAYOUT) {
    const art = arts.get(cell.studioFace)!;
    const slot: StudioTextureSlot = {
      id: nextTextureSlotId(),
      name: `${project.meta.blockId || 'block'}_${cell.spaceboxFace.toLowerCase()}.png`,
      width: art.width,
      height: art.height,
      on: art.on,
      off: art.off,
      em: art.em,
    };
    slots.push(slot);
    const face = box.faces[cell.studioFace];
    face.textureId = slot.id;
    face.uv = [0, 0, art.width, art.height];
    face.rotation = 0;
    delete face.repeat;
    delete face.hidden;
  }
  box.uvMode = 'face';
  delete box.boxUvOffset;
  project.textures = slots;
  const fwdIdx = CUBE_CROSS_LAYOUT.findIndex((c) => c.studioFace === 'south');
  project.texture = slots[fwdIdx >= 0 ? fwdIdx : 0]!;
  project.meta.cubeMapping = 'six_face';
  return true;
}

/** One face of the unfolded cross: where it sits on the cross canvas and which faces share its pixels. */
export interface CubeCrossCellRect extends CubeCrossCell {
  rect: UVRectPx;
  /** Faces that paint into the same texture pixels (e.g. Left/Right/Back sharing one side texture). */
  sharedWith: StudioFaceName[];
}

/** Proportional layout of the 4x3 cross: every cell is the face's size in blocks times `density` cross pixels. */
export interface CubeCrossLayout {
  width: number;
  height: number;
  /** Cross pixels per block (the densest face, so no face loses pixels). */
  density: number;
  cells: CubeCrossCellRect[];
}

const MAX_CROSS_EDGE = 2048;

function rectsOverlap(a: UVRectPx, b: UVRectPx): boolean {
  const ax0 = Math.min(a[0], a[2]), ax1 = Math.max(a[0], a[2]), ay0 = Math.min(a[1], a[3]), ay1 = Math.max(a[1], a[3]);
  const bx0 = Math.min(b[0], b[2]), bx1 = Math.max(b[0], b[2]), by0 = Math.min(b[1], b[3]), by1 = Math.max(b[1], b[3]);
  return ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1;
}

/** Plans the unfolded cross for the project's (first) box. Faces keep the box's proportions, never squared. */
export function planCubeCross(project: StudioProject): CubeCrossLayout {
  const box = (project.elements.find((e) => e.kind === 'box') as StudioBox | undefined) ?? createBoxElement();
  const size: V3 = [0, 1, 2].map((a) => Math.max(1 / 16, Math.abs(box.to[a]! - box.from[a]!))) as V3;
  const dims = boxFaceDims(size);
  let density = 0;
  for (const f of FACE_ORDER) {
    const [nw, nh] = faceNativeSize(box.faces[f].uv, box.faces[f].rotation);
    density = Math.max(density, nw / dims[f][0], nh / dims[f][1]);
  }
  density = Math.max(1, Math.ceil(density - 1e-6));
  if ((2 * size[0] + 2 * size[2]) * density > MAX_CROSS_EDGE) {
    density = Math.max(1, Math.floor(MAX_CROSS_EDGE / (2 * size[0] + 2 * size[2])));
  }
  const X = Math.max(1, Math.round(size[0] * density));
  const Y = Math.max(1, Math.round(size[1] * density));
  const Z = Math.max(1, Math.round(size[2] * density));
  const colX = [0, Z, Z + X, 2 * Z + X];
  const colW = [Z, X, Z, X];
  const rowY = [0, Z, Z + Y];
  const rowH = [Z, Y, Z];
  const slotOf = (f: StudioFaceName) => findTextureSlot(project, box.faces[f].textureId);
  const cells = CUBE_CROSS_LAYOUT.map((c) => {
    const slot = slotOf(c.studioFace);
    const uv = box.faces[c.studioFace].uv;
    const sharedWith = CUBE_CROSS_LAYOUT
      .filter((o) => o.studioFace !== c.studioFace && slotOf(o.studioFace) === slot && rectsOverlap(uv, box.faces[o.studioFace].uv))
      .map((o) => o.studioFace);
    const x0 = colX[c.col]!, y0 = rowY[c.row]!;
    return { ...c, rect: [x0, y0, x0 + colW[c.col]!, y0 + rowH[c.row]!] as UVRectPx, sharedWith };
  });
  return { width: 2 * Z + 2 * X, height: 2 * Z + Y, density, cells };
}

/** Texture slot pixel that cross pixel (x, y) inside `cell` shows. */
function crossTexel(project: StudioProject, box: StudioBox, cell: CubeCrossCellRect, x: number, y: number): { slot: StudioTextureSlot; i: number } {
  const face = box.faces[cell.studioFace];
  const slot = findTextureSlot(project, face.textureId);
  const [r0, r1, r2, r3] = cell.rect;
  const [ox, oy] = faceTexelAt(face.uv, face.rotation, (x - r0 + 0.5) / (r2 - r0), (y - r1 + 0.5) / (r3 - r1));
  const i = (clamp(Math.floor(oy), 0, slot.height - 1) * slot.width + clamp(Math.floor(ox), 0, slot.width - 1)) * 4;
  return { slot, i };
}

/** Composes the unfolded cross RGBA buffer from the project's 6 faces on `layer`, faces in their real proportions. */
export function composeCubeCross(
  project: StudioProject,
  layer: TextureLayer,
  layout: CubeCrossLayout = planCubeCross(project),
): { width: number; height: number; layout: CubeCrossLayout; rgba: Uint8Array; cellRects: Record<StudioFaceName, UVRectPx> } {
  const box = (project.elements.find((e) => e.kind === 'box') as StudioBox | undefined) ?? createBoxElement();
  const { width, height } = layout;
  const rgba = new Uint8Array(width * height * 4);
  const cellRects = {} as Record<StudioFaceName, UVRectPx>;
  for (const cell of layout.cells) {
    cellRects[cell.studioFace] = cell.rect;
    for (let y = cell.rect[1]; y < cell.rect[3]; y++) {
      for (let x = cell.rect[0]; x < cell.rect[2]; x++) {
        const { slot, i } = crossTexel(project, box, cell, x, y);
        const s = slot[layer], di = (y * width + x) * 4;
        rgba[di] = s[i]!; rgba[di + 1] = s[i + 1]!; rgba[di + 2] = s[i + 2]!; rgba[di + 3] = s[i + 3]!;
      }
    }
  }
  return { width, height, layout, rgba, cellRects };
}

/** The face texture pixel shown at cross pixel `(px, py)`: texture name and pixel coords, or null off the cross. */
export function cubeCrossTexelAt(
  project: StudioProject,
  layout: CubeCrossLayout,
  px: number,
  py: number,
): { face: StudioFaceName; spaceboxFace: string; texture: string; x: number; y: number } | null {
  const box = project.elements.find((e) => e.kind === 'box') as StudioBox | undefined;
  const cell = layout.cells.find((c) => px >= c.rect[0] && px < c.rect[2] && py >= c.rect[1] && py < c.rect[3]);
  if (!box || !cell) return null;
  const { slot, i } = crossTexel(project, box, cell, Math.floor(px), Math.floor(py));
  const p = i / 4;
  return { face: cell.studioFace, spaceboxFace: cell.spaceboxFace, texture: slot.name ?? '', x: p % slot.width, y: Math.floor(p / slot.width) };
}

/** Maps a pixel `(px, py)` on the unfolded cross to its face cell + local pixel coords, or null off the cross. */
export function cubeCrossCellAt(
  px: number,
  py: number,
  layout: CubeCrossLayout,
): (CubeCrossCellRect & { localX: number; localY: number; cellRect: UVRectPx }) | null {
  const cell = layout.cells.find((c) => px >= c.rect[0] && px < c.rect[2] && py >= c.rect[1] && py < c.rect[3]);
  if (!cell) return null;
  return { ...cell, localX: Math.floor(px - cell.rect[0]), localY: Math.floor(py - cell.rect[1]), cellRect: cell.rect };
}

/**
 * Writes edited cross pixels back into the faces' own textures at their native resolution (no resizing). With `base`
 * (the cross as it was composed before editing) only changed pixels are written, so faces that share a texture do
 * not overwrite each other's edits.
 */
export function applyCrossBufferToSlots(
  project: StudioProject,
  layer: TextureLayer,
  crossRgba: Uint8Array,
  layout: CubeCrossLayout,
  base?: Uint8Array,
): void {
  const box = project.elements.find((e) => e.kind === 'box') as StudioBox | undefined;
  if (!box) return;
  const W = layout.width;
  for (const cell of layout.cells) {
    for (let y = cell.rect[1]; y < cell.rect[3]; y++) {
      for (let x = cell.rect[0]; x < cell.rect[2]; x++) {
        const si = (y * W + x) * 4;
        if (base && base[si] === crossRgba[si] && base[si + 1] === crossRgba[si + 1] && base[si + 2] === crossRgba[si + 2] && base[si + 3] === crossRgba[si + 3]) continue;
        const { slot, i } = crossTexel(project, box, cell, x, y);
        const d = slot[layer];
        d[i] = crossRgba[si]!; d[i + 1] = crossRgba[si + 1]!; d[i + 2] = crossRgba[si + 2]!; d[i + 3] = crossRgba[si + 3]!;
      }
    }
  }
}

/**
 * Rescales every texture the box's faces use by `factor` (UV rects follow), so the six faces keep their relative
 * resolution. Returns the new width of the Forward face's texture.
 */
export function scaleCubeFaceTextures(project: StudioProject, factor: number): number {
  const box = project.elements.find((e) => e.kind === 'box') as StudioBox | undefined;
  if (!box || !(factor > 0)) return project.texture.width;
  const prev = project.texture;
  const seen = new Set<StudioTexture>();
  for (const f of FACE_ORDER) {
    const slot = findTextureSlot(project, box.faces[f].textureId);
    if (seen.has(slot)) continue;
    seen.add(slot);
    project.texture = slot;
    resizeProjectTexture(project, Math.max(1, Math.round(slot.width * factor)), Math.max(1, Math.round(slot.height * factor)));
  }
  project.texture = prev;
  return findTextureSlot(project, box.faces.south.textureId).width;
}
