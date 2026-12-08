// Pixel painting, procedural stamps, PNG codecs, canvas resizing, and multi-texture slot management.
// Zero DOM / Three.js imports.
import { decode, encode } from "fast-png";
import { FACE_ORDER, clamp, nextTextureSlotId, type PaintMode, type RGBA, type StudioBox, type StudioElement, type StudioFaceName, type StudioFaceUv, type StudioProject, type StudioTexSize, type StudioTexture, type StudioTextureSlot, type TextureLayer, type UVRectPx } from "./types";

export function createStudioTexture(size: StudioTexSize = 64): StudioTexture {
  const len = size * size * 4;
  return {
    width: size,
    height: size,
    on: new Uint8Array(len),
    off: new Uint8Array(len),
    em: new Uint8Array(len),
  };
}

export function cloneStudioTexture(src: StudioTexture): StudioTexture {
  return {
    width: src.width,
    height: src.height,
    on: src.on.slice(),
    off: src.off.slice(),
    em: src.em.slice(),
  };
}

export function dimGlowColor(c: readonly [number, number, number, number?]): RGBA {
  return [
    clamp(Math.round(0.2 * c[0] + 10), 0, 255),
    clamp(Math.round(0.2 * c[1] + 10), 0, 255),
    clamp(Math.round(0.2 * c[2] + 10), 0, 255),
    c[3] ?? 255,
  ];
}

function writeRawPixel(buf: Uint8Array, width: number, height: number, x: number, y: number, c: RGBA): void {
  const ix = Math.floor(x), iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= width || iy >= height) return;
  const i = (iy * width + ix) * 4;
  buf[i] = clamp(Math.round(c[0]), 0, 255);
  buf[i + 1] = clamp(Math.round(c[1]), 0, 255);
  buf[i + 2] = clamp(Math.round(c[2]), 0, 255);
  buf[i + 3] = clamp(Math.round(c[3]), 0, 255);
}

export function readPixel(tex: StudioTexture, layer: TextureLayer, x: number, y: number): RGBA {
  const ix = clamp(Math.floor(x), 0, tex.width - 1);
  const iy = clamp(Math.floor(y), 0, tex.height - 1);
  const i = (iy * tex.width + ix) * 4;
  const buf = tex[layer];
  return [buf[i]!, buf[i + 1]!, buf[i + 2]!, buf[i + 3]!];
}

export function paintPixel(
  tex: StudioTexture,
  x: number,
  y: number,
  color: RGBA,
  mode: PaintMode = 'on',
  eraseTarget: TextureLayer | 'all' = 'all',
): void {
  const { width, height } = tex;
  if (mode === 'glow') {
    const bright: RGBA = [color[0], color[1], color[2], 255];
    writeRawPixel(tex.on, width, height, x, y, bright);
    writeRawPixel(tex.off, width, height, x, y, dimGlowColor(bright));
    writeRawPixel(tex.em, width, height, x, y, bright);
    return;
  }
  if (mode === 'erase') {
    const clear: RGBA = [0, 0, 0, 0];
    if (eraseTarget === 'all' || eraseTarget === 'on') writeRawPixel(tex.on, width, height, x, y, clear);
    if (eraseTarget === 'all' || eraseTarget === 'off') writeRawPixel(tex.off, width, height, x, y, clear);
    if (eraseTarget === 'all' || eraseTarget === 'em') writeRawPixel(tex.em, width, height, x, y, clear);
    return;
  }
  writeRawPixel(tex[mode], width, height, x, y, color);
}

export function drawLine(
  tex: StudioTexture,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: RGBA,
  mode: PaintMode = 'on',
  eraseTarget: TextureLayer | 'all' = 'all',
): void {
  let cx = Math.floor(x0), cy = Math.floor(y0);
  const tx = Math.floor(x1), ty = Math.floor(y1);
  const dx = Math.abs(tx - cx), sx = cx < tx ? 1 : -1;
  const dy = -Math.abs(ty - cy), sy = cy < ty ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    paintPixel(tex, cx, cy, color, mode, eraseTarget);
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; cx += sx; }
    if (e2 <= dx) { err += dx; cy += sy; }
  }
}

export function drawRect(
  tex: StudioTexture,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: RGBA,
  mode: PaintMode = 'on',
  filled = true,
  eraseTarget: TextureLayer | 'all' = 'all',
): void {
  const lx = clamp(Math.min(Math.floor(x0), Math.floor(x1)), 0, tex.width - 1);
  const rx = clamp(Math.max(Math.floor(x0), Math.floor(x1)), 0, tex.width - 1);
  const ty = clamp(Math.min(Math.floor(y0), Math.floor(y1)), 0, tex.height - 1);
  const by = clamp(Math.max(Math.floor(y0), Math.floor(y1)), 0, tex.height - 1);
  for (let y = ty; y <= by; y++) {
    for (let x = lx; x <= rx; x++) {
      if (filled || x === lx || x === rx || y === ty || y === by) {
        paintPixel(tex, x, y, color, mode, eraseTarget);
      }
    }
  }
}

export function floodFill(
  tex: StudioTexture,
  startX: number,
  startY: number,
  color: RGBA,
  mode: PaintMode = 'on',
  eraseTarget: TextureLayer | 'all' = 'all',
): void {
  const sx = Math.floor(startX), sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= tex.width || sy >= tex.height) return;
  const checkLayer: TextureLayer =
    mode === 'off' ? 'off' : mode === 'em' ? 'em' : mode === 'erase' && eraseTarget !== 'all' ? eraseTarget : 'on';
  const target = readPixel(tex, checkLayer, sx, sy);
  const fillCol = mode === 'erase' ? ([0, 0, 0, 0] as RGBA) : mode === 'glow' ? ([color[0], color[1], color[2], 255] as RGBA) : color;
  if (target[0] === fillCol[0] && target[1] === fillCol[1] && target[2] === fillCol[2] && target[3] === fillCol[3]) {
    return;
  }

  const visited = new Uint8Array(tex.width * tex.height);
  const queue: number[] = [sx, sy];
  visited[sy * tex.width + sx] = 1;
  while (queue.length > 0) {
    const y = queue.pop()!;
    const x = queue.pop()!;
    paintPixel(tex, x, y, color, mode, eraseTarget);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    for (const [dx, dy] of dirs) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= tex.width || ny >= tex.height) continue;
      const idx = ny * tex.width + nx;
      if (visited[idx]) continue;
      const cur = readPixel(tex, checkLayer, nx, ny);
      if (cur[0] === target[0] && cur[1] === target[1] && cur[2] === target[2] && cur[3] === target[3]) {
        visited[idx] = 1;
        queue.push(nx, ny);
      }
    }
  }
}

function clampRect(tex: StudioTexture, rect?: UVRectPx): [number, number, number, number] {
  const x0 = clamp(Math.floor(rect ? Math.min(rect[0], rect[2]) : 0), 0, tex.width - 1);
  const y0 = clamp(Math.floor(rect ? Math.min(rect[1], rect[3]) : 0), 0, tex.height - 1);
  const x1 = clamp(Math.ceil(rect ? Math.max(rect[0], rect[2]) : tex.width) - 1, x0, tex.width - 1);
  const y1 = clamp(Math.ceil(rect ? Math.max(rect[1], rect[3]) : tex.height) - 1, y0, tex.height - 1);
  return [x0, y0, x1, y1];
}

export function stampBevel(
  tex: StudioTexture,
  rect?: UVRectPx,
  layer: TextureLayer = 'on',
  strength = 36,
): void {
  const [x0, y0, x1, y1] = clampRect(tex, rect);
  if (x1 - x0 < 2 || y1 - y0 < 2) return;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const topOrLeft = y === y0 || x === x0;
      const botOrRight = y === y1 || x === x1;
      if (!topOrLeft && !botOrRight) continue;
      const cur = readPixel(tex, layer, x, y);
      const base: RGBA = cur[3] === 0 ? [92, 98, 108, 255] : cur;
      const d = topOrLeft && !botOrRight ? strength : -strength;
      paintPixel(tex, x, y, [clamp(base[0] + d, 0, 255), clamp(base[1] + d, 0, 255), clamp(base[2] + d, 0, 255), base[3]], layer);
    }
  }
}

export function stampRivets(
  tex: StudioTexture,
  rect?: UVRectPx,
  color: RGBA = [165, 174, 188, 255],
  layer: TextureLayer = 'on',
): void {
  const [x0, y0, x1, y1] = clampRect(tex, rect);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const inset = w >= 8 && h >= 8 ? 2 : 1;
  const pts: [number, number][] = [
    [x0 + inset, y0 + inset],
    [x1 - inset, y0 + inset],
    [x0 + inset, y1 - inset],
    [x1 - inset, y1 - inset],
  ];
  const shadow: RGBA = [clamp(Math.round(color[0] * 0.45), 0, 255), clamp(Math.round(color[1] * 0.45), 0, 255), clamp(Math.round(color[2] * 0.45), 0, 255), 255];
  for (const [rx, ry] of pts) {
    paintPixel(tex, rx, ry, color, layer);
    if (rx + 1 <= x1 && ry + 1 <= y1 && w >= 6 && h >= 6) paintPixel(tex, rx + 1, ry + 1, shadow, layer);
  }
}

export function stampHazardStripes(
  tex: StudioTexture,
  rect?: UVRectPx,
  colA: RGBA = [242, 186, 28, 255],
  colB: RGBA = [32, 34, 40, 255],
  layer: TextureLayer = 'on',
  stripeWidth = 4,
): void {
  const [x0, y0, x1, y1] = clampRect(tex, rect);
  const period = Math.max(2, Math.floor(stripeWidth) * 2);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const band = Math.floor(((x - x0) + (y - y0)) / Math.max(1, Math.floor(stripeWidth)));
      paintPixel(tex, x, y, band % 2 === 0 ? colA : colB, layer);
      void period;
    }
  }
}

export function layerHasPixels(tex: StudioTexture, layer: TextureLayer): boolean {
  const buf = tex[layer];
  for (let i = 3; i < buf.length; i += 4) if (buf[i]! > 0) return true;
  return false;
}

export function encodeLayerPng(tex: StudioTexture, layer: TextureLayer): Uint8Array {
  return encode({ width: tex.width, height: tex.height, data: tex[layer], channels: 4, depth: 8 });
}

export function decodePngToRgba(bytes: Uint8Array, targetW: number, targetH: number): Uint8Array {
  const img = decode(bytes);
  const srcW = img.width, srcH = img.height;
  const ch = img.channels, shift = img.depth === 16 ? 8 : 0;
  const data = img.data as ArrayLike<number>;
  const palette = (img as { palette?: number[][] }).palette;
  const out = new Uint8Array(targetW * targetH * 4);
  // 1/2/4-bit images arrive packed (several pixels per byte, rows padded to a byte); unpack to one value per pixel.
  const packed = ch === 1 && img.depth < 8;
  const mask = (1 << img.depth) - 1;
  const rowBytes = Math.ceil((srcW * img.depth) / 8);
  const packedValue = (sx: number, sy: number): number => {
    const bit = sx * img.depth;
    const byte = data[sy * rowBytes + (bit >> 3)]!;
    return (byte >> (8 - img.depth - (bit & 7))) & mask;
  };
  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / targetH));
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / targetW));
      const si = sy * srcW + sx;
      const di = (y * targetW + x) * 4;
      if (packed) {
        const v = packedValue(sx, sy);
        if (palette) {
          const p = palette[v] ?? [0, 0, 0, 255];
          out[di] = p[0]!; out[di + 1] = p[1]!; out[di + 2] = p[2]!; out[di + 3] = p[3] ?? 255;
        } else {
          const g = Math.round((v * 255) / mask);
          out[di] = g; out[di + 1] = g; out[di + 2] = g; out[di + 3] = 255;
        }
      } else if (palette && ch === 1) {
        const p = palette[data[si]!] ?? [0, 0, 0, 255];
        out[di] = p[0]!; out[di + 1] = p[1]!; out[di + 2] = p[2]!; out[di + 3] = p[3] ?? 255;
      } else if (ch >= 3) {
        out[di] = data[si * ch]! >> shift;
        out[di + 1] = data[si * ch + 1]! >> shift;
        out[di + 2] = data[si * ch + 2]! >> shift;
        out[di + 3] = ch === 4 ? (data[si * ch + 3]! >> shift) : 255;
      } else {
        const v = data[si * ch]! >> shift;
        out[di] = v; out[di + 1] = v; out[di + 2] = v;
        out[di + 3] = ch === 2 ? (data[si * ch + 1]! >> shift) : 255;
      }
    }
  }
  return out;
}


/**
 * Copies `src` (srcW x srcH RGBA, optionally a sub-rect) into `dstRect` of `dst` (dstW wide).
 * `tile` repeats the source at its native pixel size (Spacebox behaviour without `TextureFit`);
 * `fit` resamples nearest-neighbour to the rect. A source exactly the rect size is copied 1:1 either way.
 */
export function blitIntoRect(
  dst: Uint8Array, dstW: number, dstRect: UVRectPx,
  src: Uint8Array, srcW: number, srcH: number,
  mode: 'tile' | 'fit', srcRect: UVRectPx = [0, 0, srcW, srcH],
): void {
  const [dx0, dy0, dx1, dy1] = dstRect;
  const rw = dx1 - dx0, rh = dy1 - dy0;
  const sx0 = Math.max(0, Math.floor(srcRect[0])), sy0 = Math.max(0, Math.floor(srcRect[1]));
  const sw = Math.max(1, Math.min(srcW, Math.round(srcRect[2])) - sx0);
  const sh = Math.max(1, Math.min(srcH, Math.round(srcRect[3])) - sy0);
  for (let y = 0; y < rh; y++) {
    const sy = sy0 + (mode === 'tile' ? y % sh : Math.min(sh - 1, Math.floor((y * sh) / rh)));
    for (let x = 0; x < rw; x++) {
      const sx = sx0 + (mode === 'tile' ? x % sw : Math.min(sw - 1, Math.floor((x * sw) / rw)));
      const si = (sy * srcW + sx) * 4;
      const di = ((dy0 + y) * dstW + dx0 + x) * 4;
      dst[di] = src[si]!; dst[di + 1] = src[si + 1]!; dst[di + 2] = src[si + 2]!; dst[di + 3] = src[si + 3]!;
    }
  }
}

/** Nearest-neighbour resample of one RGBA layer. */
export function resampleLayer(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array {
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / dw));
      const si = (sy * sw + sx) * 4, di = (y * dw + x) * 4;
      out[di] = src[si]!; out[di + 1] = src[si + 1]!; out[di + 2] = src[si + 2]!; out[di + 3] = src[si + 3]!;
    }
  }
  return out;
}

const scaleRect = (r: UVRectPx, sx: number, sy: number): UVRectPx =>
  [Math.round(r[0] * sx), Math.round(r[1] * sy), Math.round(r[2] * sx), Math.round(r[3] * sy)];

/**
 * Changes the resolution of the edited texture (`project.texture`, which is the active slot when there are slots)
 * without changing how the model looks: every layer is resampled nearest-neighbour and every pixel UV on that texture
 * (box faces, Box UV nets, cylinders, UV regions) is scaled by the same factor. Mesh UVs are normalized and stay.
 * Never re-unwraps.
 */
export function resizeProjectTexture(project: StudioProject, newWidth: number, newHeight: number): void {
  const tex = project.texture;
  const W = tex.width, H = tex.height;
  const NW = Math.max(1, Math.round(newWidth)), NH = Math.max(1, Math.round(newHeight));
  if (NW === W && NH === H) return;
  const sx = NW / W, sy = NH / H;
  for (const layer of ['on', 'off', 'em'] as const) tex[layer] = resampleLayer(tex[layer], W, H, NW, NH);
  // Mutated in place: with slots, `project.texture` is the slot object itself, so the TEXTURES list stays in sync.
  tex.width = NW;
  tex.height = NH;
  const slotted = Boolean(project.textures?.length);
  const activeId = activeTextureSlotId(project);
  const onTex = (id?: string) => !slotted || findTextureSlot(project, id).id === activeId;
  for (const el of project.elements) {
    if (el.kind === 'box') {
      for (const f of FACE_ORDER) {
        const face = el.faces[f];
        if (onTex(face.textureId)) face.uv = scaleRect(face.uv, sx, sy);
      }
      if (el.uvMode === 'box' && onTex(el.faces.north.textureId)) {
        if (el.boxUvOffset) el.boxUvOffset = [Math.round(el.boxUvOffset[0] * sx), Math.round(el.boxUvOffset[1] * sy)];
        el.boxUvDensity = (el.boxUvDensity ?? 16) * sx;
      }
    } else if (el.kind === 'cylinder' && onTex(el.textureId)) {
      el.uv.side = scaleRect(el.uv.side, sx, sy);
      el.uv.top = scaleRect(el.uv.top, sx, sy);
      el.uv.bottom = scaleRect(el.uv.bottom, sx, sy);
    }
  }
  if (project.uvRegions) {
    for (const r of project.uvRegions) {
      const el = project.elements.find((e) => e.id === r.elementId);
      if (!el || el.kind === 'mesh' || !slotted || onTex(el.kind === 'box' ? el.faces.north.textureId : el.textureId)) r.uv = scaleRect(r.uv, sx, sy);
    }
  }
}

/**
 * Grows the edited texture canvas to NW x NH, keeping every pixel where it was (pixel UVs stay valid); normalized UVs of
 * meshes on it are rescaled so they keep sampling the same pixels.
 */
export function growTextureCanvas(project: StudioProject, NW: number, NH: number): void {
  const tex = project.texture;
  const W = tex.width, H = tex.height;
  if (NW === W && NH === H) return;
  for (const layer of ['on', 'off', 'em'] as const) {
    const dst = new Uint8Array(NW * NH * 4);
    for (let y = 0; y < Math.min(H, NH); y++) dst.set(tex[layer].subarray(y * W * 4, y * W * 4 + Math.min(W, NW) * 4), y * NW * 4);
    tex[layer] = dst;
  }
  const slotted = Boolean(project.textures?.length);
  const activeId = activeTextureSlotId(project);
  for (const el of project.elements) {
    if (el.kind !== 'mesh' || (slotted && findTextureSlot(project, el.textureId).id !== activeId)) continue;
    for (let i = 0; i + 1 < el.uvs.length; i += 2) {
      el.uvs[i] = (el.uvs[i]! * W) / NW;
      el.uvs[i + 1] = 1 - ((1 - el.uvs[i + 1]!) * H) / NH;
    }
  }
  tex.width = NW;
  tex.height = NH;
}

/** Creates an empty slot of any size. */
export function createTextureSlot(name: string, width: number, height: number, id = nextTextureSlotId()): StudioTextureSlot {
  const len = width * height * 4;
  return { id, name, width, height, on: new Uint8Array(len), off: new Uint8Array(len), em: new Uint8Array(len) };
}

/** The slot a face/element samples: its `textureId`, else the first slot, else `project.texture` itself. */
export function findTextureSlot(project: StudioProject, id?: string): StudioTextureSlot {
  const list = project.textures;
  if (list?.length) return (id ? list.find((t) => t.id === id) : undefined) ?? list[0]!;
  return project.texture as StudioTextureSlot;
}

/** Id of the slot `project.texture` points at ('' without slots). */
export function activeTextureSlotId(project: StudioProject): string {
  return project.textures?.find((t) => t === project.texture)?.id ?? project.textures?.[0]?.id ?? '';
}

/** Makes slot `id` the edited texture (`project.texture`). Returns false when there is no such slot. */
export function setActiveTextureSlot(project: StudioProject, id: string): boolean {
  const slot = project.textures?.find((t) => t.id === id);
  if (!slot) return false;
  project.texture = slot;
  return true;
}

/**
 * Turns a single-texture project into a slotted one (the current texture becomes the first slot) so more textures
 * can be added. Returns the slot list.
 */
export function ensureTextureSlots(project: StudioProject, name = `${project.meta.blockId}.png`): StudioTextureSlot[] {
  if (project.textures?.length) return project.textures;
  const t = project.texture as Partial<StudioTextureSlot> & StudioTexture;
  const slot = Object.assign(t, { id: t.id ?? nextTextureSlotId(), name: t.name ?? name }) as StudioTextureSlot;
  project.textures = [slot];
  project.texture = slot;
  return project.textures;
}

/** Adds a slot (optionally with RGBA pixels for the Active layer) and makes it the edited texture. */
export function addTextureSlot(project: StudioProject, name: string, width: number, height: number, onPixels?: Uint8Array): StudioTextureSlot {
  ensureTextureSlots(project);
  let id = nextTextureSlotId();
  while (project.textures!.some((t) => t.id === id)) id = nextTextureSlotId();
  const slot = createTextureSlot(uniqueSlotName(project, name) ?? name, width, height, id);
  if (onPixels && onPixels.length === slot.on.length) slot.on.set(onPixels);
  project.textures!.push(slot);
  project.texture = slot;
  return slot;
}

/**
 * Gives a new id to every slot whose id an earlier slot already has (saved by older versions, whose ids restarted
 * after a reload). Faces always found the first slot with an id, so nothing changes on screen. Returns how many
 * slots got a new id.
 */
export function repairDuplicateSlotIds(project: StudioProject): number {
  const seen = new Set<string>();
  let fixed = 0;
  for (const slot of project.textures ?? []) {
    if (seen.has(slot.id)) {
      let id = nextTextureSlotId();
      while (seen.has(id) || project.textures!.some((t) => t.id === id)) id = nextTextureSlotId();
      slot.id = id;
      fixed++;
    }
    seen.add(slot.id);
  }
  return fixed;
}

/** A part (and, for a box, the face) that shows a texture slot. */
export interface TextureSlotUse {
  elementId: string;
  elementName: string;
  face?: StudioFaceName;
}

/** Every visible face or part that samples slot `slotId` (faces without a `textureId` sample the first slot). */
export function textureSlotUses(project: StudioProject, slotId: string): TextureSlotUse[] {
  const slot = project.textures?.find((t) => t.id === slotId);
  if (!slot) return [];
  const out: TextureSlotUse[] = [];
  for (const el of project.elements) {
    if (el.kind === 'box') {
      for (const face of FACE_ORDER) {
        if (!el.faces[face].hidden && findTextureSlot(project, el.faces[face].textureId) === slot) {
          out.push({ elementId: el.id, elementName: el.name, face });
        }
      }
    } else if (findTextureSlot(project, el.textureId) === slot) {
      out.push({ elementId: el.id, elementName: el.name });
    }
  }
  return out;
}

/**
 * Removes slot `slotId` when nothing visible uses it and another slot is left. Hidden faces that still point at it
 * move to the first remaining slot. Returns false (and changes nothing) otherwise.
 */
export function removeTextureSlot(project: StudioProject, slotId: string): boolean {
  const slots = project.textures;
  if (!slots || slots.length < 2) return false;
  const idx = slots.findIndex((t) => t.id === slotId);
  if (idx < 0 || textureSlotUses(project, slotId).length) return false;
  const [removed] = slots.splice(idx, 1);
  const fallback = slots[0]!;
  for (const el of project.elements) {
    if (el.kind === 'box') {
      for (const face of FACE_ORDER) if (el.faces[face].textureId === slotId) el.faces[face].textureId = fallback.id;
    } else if (el.textureId === slotId) {
      el.textureId = fallback.id;
    }
  }
  if (project.texture === removed) project.texture = slots[Math.min(idx, slots.length - 1)]!;
  return true;
}

/**
 * Renames slot `slotId`. The name is trimmed, path separators and characters Windows refuses become `_`, `.png` is
 * added when missing, and a name another slot already has (ignoring case) gets `_2`, `_3`... Returns the name used,
 * or null when the slot does not exist or the name is empty.
 */
export function renameTextureSlot(project: StudioProject, slotId: string, name: string): string | null {
  const slot = project.textures?.find((t) => t.id === slotId);
  if (!slot) return null;
  const candidate = uniqueSlotName(project, name, slot);
  if (!candidate) return null;
  slot.name = candidate;
  return candidate;
}

/** `name` cleaned for a file name, ending in .png, and not used by another slot (ignoring case); null when empty. */
function uniqueSlotName(project: StudioProject, name: string, except?: StudioTextureSlot): string | null {
  const base = name.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\.png$/i, '').trim();
  if (!base || /^\.+$/.test(base)) return null;
  const taken = new Set((project.textures ?? []).filter((t) => t !== except).map((t) => t.name.toLowerCase()));
  let candidate = `${base}.png`;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${base}_${n}.png`;
  return candidate;
}

/** Deep copy of the texture(s); `texture` stays on the same slot index. */
export function cloneTextureSlots(project: StudioProject): { textures?: StudioTextureSlot[]; texture: StudioTexture } {
  const copyTex = <T extends StudioTexture>(t: T): T => ({ ...t, on: t.on.slice(), off: t.off.slice(), em: t.em.slice() });
  if (!project.textures?.length) return { texture: copyTex(project.texture) };
  const idx = Math.max(0, project.textures.indexOf(project.texture as StudioTextureSlot));
  const textures = project.textures.map((t) => copyTex(t));
  return { textures, texture: textures[idx]! };
}

const hasRepeat = (f: StudioFaceUv): boolean => Boolean(f.repeat && (f.repeat[0] !== 1 || f.repeat[1] !== 1));

const needsFlatten = (project: StudioProject): boolean =>
  Boolean(project.textures?.length) ||
  project.elements.some((e) => e.kind === 'box' && FACE_ORDER.some((f) => hasRepeat(e.faces[f])));

/** Skyline bottom-left packing of arbitrary rects into the smallest square of `sizes`. */
function packAtlas(items: ReadonlyArray<{ key: string; w: number; h: number }>, sizes: readonly number[]): { size: number; at: Map<string, [number, number]> } | null {
  const order = [...items].sort((a, b) => b.h - a.h || b.w - a.w);
  for (const size of sizes) {
    const sky = new Array<number>(size).fill(0);
    const at = new Map<string, [number, number]>();
    let ok = true;
    for (const it of order) {
      if (it.w > size || it.h > size) { ok = false; break; }
      let bx = -1, by = Infinity;
      for (let x = 0; x + it.w <= size; x++) {
        let y = 0;
        for (let k = x; k < x + it.w; k++) if (sky[k]! > y) y = sky[k]!;
        if (y < by) { by = y; bx = x; }
      }
      if (bx < 0 || by + it.h > size) { ok = false; break; }
      for (let k = bx; k < bx + it.w; k++) sky[k] = by + it.h;
      at.set(it.key, [bx, by]);
    }
    if (ok) return { size, at };
  }
  return null;
}

/**
 * Bakes texture slots and repeated faces into one atlas texture: the single-texture project that exports, thumbnails,
 * the block preview and the ship viewer use. Projects without slots or repeats are returned unchanged.
 */
export function flattenTextureSlots(project: StudioProject): StudioProject {
  if (!needsFlatten(project)) return project;
  const multi = Boolean(project.textures?.length);
  const slots: StudioTextureSlot[] = multi ? project.textures! : [findTextureSlot(project)];
  const slotOf = (id?: string) => (multi ? findTextureSlot(project, id) : slots[0]!);
  const slotKey = (slot: StudioTextureSlot) => `slot:${slots.indexOf(slot)}`;
  const items: Array<{ key: string; w: number; h: number }> = [];
  const usedSlots = new Set<StudioTextureSlot>();
  const repeatFaces: Array<{ elId: string; face: StudioFaceName; key: string; slot: StudioTextureSlot; w: number; h: number; uv: UVRectPx }> = [];
  for (const el of project.elements) {
    if (el.kind !== 'box') { usedSlots.add(slotOf(el.textureId)); continue; }
    for (const face of FACE_ORDER) {
      const f = el.faces[face];
      if (f.hidden) continue;
      const slot = slotOf(f.textureId);
      if (hasRepeat(f)) {
        const w = Math.max(1, Math.round(Math.abs(f.uv[2] - f.uv[0]) * f.repeat![0]));
        const h = Math.max(1, Math.round(Math.abs(f.uv[3] - f.uv[1]) * f.repeat![1]));
        const key = `face:${el.id}:${face}`;
        repeatFaces.push({ elId: el.id, face, key, slot, w, h, uv: [...f.uv] as UVRectPx });
        items.push({ key, w, h });
      } else usedSlots.add(slot);
    }
  }
  for (const slot of usedSlots) items.push({ key: slotKey(slot), w: slot.width, h: slot.height });
  const packed = packAtlas(items, [32, 64, 128, 256, 512, 1024, 2048, 4096]);
  if (!packed) return project;
  const A = packed.size;
  const atlas: StudioTexture = { width: A, height: A, on: new Uint8Array(A * A * 4), off: new Uint8Array(A * A * 4), em: new Uint8Array(A * A * 4) };
  const layers = ['on', 'off', 'em'] as const;
  for (const slot of usedSlots) {
    const [ox, oy] = packed.at.get(slotKey(slot))!;
    for (const l of layers) blitIntoRect(atlas[l], A, [ox, oy, ox + slot.width, oy + slot.height], slot[l], slot.width, slot.height, 'fit');
  }
  const elements = JSON.parse(JSON.stringify(project.elements)) as StudioElement[];
  const done = new Set<string>();
  for (const rf of repeatFaces) {
    const [ox, oy] = packed.at.get(rf.key)!;
    const src: UVRectPx = [Math.min(rf.uv[0], rf.uv[2]), Math.min(rf.uv[1], rf.uv[3]), Math.max(rf.uv[0], rf.uv[2]), Math.max(rf.uv[1], rf.uv[3])];
    for (const l of layers) blitIntoRect(atlas[l], A, [ox, oy, ox + rf.w, oy + rf.h], rf.slot[l], rf.slot.width, rf.slot.height, 'tile', src);
    const out = (elements.find((e) => e.id === rf.elId) as StudioBox).faces[rf.face];
    const fx = rf.uv[2] < rf.uv[0], fy = rf.uv[3] < rf.uv[1];
    out.uv = [fx ? ox + rf.w : ox, fy ? oy + rf.h : oy, fx ? ox : ox + rf.w, fy ? oy : oy + rf.h];
    delete out.repeat;
    delete out.textureId;
    done.add(rf.key);
  }
  for (const e of elements) {
    if (e.kind === 'box') {
      for (const face of FACE_ORDER) {
        const f = e.faces[face];
        if (done.has(`face:${e.id}:${face}`)) continue;
        const slot = slotOf(f.textureId);
        const [ox, oy] = packed.at.get(slotKey(slot)) ?? [0, 0];
        f.uv = [f.uv[0] + ox, f.uv[1] + oy, f.uv[2] + ox, f.uv[3] + oy];
        delete f.textureId;
        delete f.repeat;
      }
    } else if (e.kind === 'cylinder') {
      const [ox, oy] = packed.at.get(slotKey(slotOf(e.textureId))) ?? [0, 0];
      const sh = (r: UVRectPx): UVRectPx => [r[0] + ox, r[1] + oy, r[2] + ox, r[3] + oy];
      e.uv = { side: sh(e.uv.side), top: sh(e.uv.top), bottom: sh(e.uv.bottom) };
      delete e.textureId;
    } else {
      const slot = slotOf(e.textureId);
      const [ox, oy] = packed.at.get(slotKey(slot)) ?? [0, 0];
      for (let i = 0; i + 1 < e.uvs.length; i += 2) {
        e.uvs[i] = (ox + e.uvs[i]! * slot.width) / A;
        e.uvs[i + 1] = 1 - (oy + (1 - e.uvs[i + 1]!) * slot.height) / A;
      }
      delete e.textureId;
    }
  }
  return { ...project, elements, texture: atlas, textures: undefined, uvRegions: multi ? undefined : project.uvRegions };
}
