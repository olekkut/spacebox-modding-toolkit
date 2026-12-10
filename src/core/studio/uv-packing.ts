// Auto-UV unwrapping, mesh UV island detection, UV wireframe extraction, and lossless part UV allocation.
// Zero DOM / Three.js imports.
import { AUTO_UV_DENSITY, FACE_ORDER, STUDIO_TEX_SIZES, clamp, round4, type StudioBox, type StudioElement, type StudioMesh, type StudioProject, type StudioUvRegion, type UVRectPx, type UvSegmentPx } from "./types";
import { activeTextureSlotId, blitIntoRect, findTextureSlot, growTextureCanvas } from "./texture-io";
import { uvCorners } from "./mesh-compiler";
import { boxFaceDims, unwrapSingleBoxNet } from "./cube-mapping";
import { referenceDensity } from './texel-density';

interface UvPackJob {
  /** Island size in pixels at the target density. */
  wPx: number;
  hPx: number;
  /** Where this part's pixels currently live (top-down pixels); used to carry the look over to the new island. */
  old?: UVRectPx;
  /** Writes the new rect; `W`/`H` is the (possibly grown) texture size. */
  apply: (rect: UVRectPx, W: number, H: number) => void;
}


/**
 * Lays out UV islands:
 * - a single box with texture slots keeps every face on its whole slot texture (`[0, 0, w, h]`);
 * - a single box without slots gets a clean pixel-aligned 6-face net (with `preservePixels`);
 * - multi-part models pack every part at {@link AUTO_UV_DENSITY} px per block, growing the texture to 64/128 when
 *   needed so faces are not shrunk; only parts on the edited texture slot are moved.
 */
export function autoUnwrapProject(project: StudioProject, opts: { preservePixels?: boolean } = {}): void {
  const preserve = opts.preservePixels === true;
  const single = project.elements.length === 1 && project.elements[0]!.kind === 'box';
  if (single && project.textures?.length) {
    const el = project.elements[0] as StudioBox;
    for (const face of FACE_ORDER) {
      const slot = findTextureSlot(project, el.faces[face].textureId);
      el.faces[face].uv = [0, 0, slot.width, slot.height];
      el.faces[face].rotation = 0;
    }
    return;
  }
  // A single box (block, door, frame): a clean pixel-aligned 6-face net that keeps every face's art in place.
  if (preserve && unwrapSingleBoxNet(project)) return;

  const W = project.texture.width;
  const H = project.texture.height;
  const activeId = activeTextureSlotId(project);
  const onActive = (id?: string) => !project.textures?.length || findTextureSlot(project, id).id === activeId;
  const jobs: UvPackJob[] = [];
  const D = AUTO_UV_DENSITY;

  for (const el of project.elements) {
    if (el.kind === 'box') {
      const dx = Math.max(0.0625, Math.abs(el.to[0] - el.from[0]));
      const dy = Math.max(0.0625, Math.abs(el.to[1] - el.from[1]));
      const dz = Math.max(0.0625, Math.abs(el.to[2] - el.from[2]));
      const dims = boxFaceDims([dx, dy, dz]);
      for (const face of FACE_ORDER) {
        const f = el.faces[face];
        if (f.hidden || !onActive(f.textureId)) continue;
        const [pw, ph] = dims[face];
        jobs.push({
          wPx: Math.max(1, Math.round(pw * D)),
          hPx: Math.max(1, Math.round(ph * D)),
          old: [...f.uv] as UVRectPx,
          apply: (rect) => { f.uv = rect; f.rotation = 0; delete f.repeat; },
        });
      }
    } else if (el.kind === 'cylinder') {
      if (!onActive(el.textureId)) continue;
      const circ = Math.max(0.15, Math.PI * (el.radiusTop + el.radiusBottom));
      const diam = Math.max(0.1, Math.max(el.radiusTop, el.radiusBottom) * 2);
      const side = el.uv.side, top = el.uv.top, bottom = el.uv.bottom;
      jobs.push({ wPx: Math.max(2, Math.round(circ * D)), hPx: Math.max(2, Math.round(Math.max(0.1, el.height) * D)), old: [...side] as UVRectPx, apply: (r) => { el.uv.side = r; } });
      jobs.push({ wPx: Math.max(2, Math.round(diam * D)), hPx: Math.max(2, Math.round(diam * D)), old: [...top] as UVRectPx, apply: (r) => { el.uv.top = r; } });
      jobs.push({ wPx: Math.max(2, Math.round(diam * D)), hPx: Math.max(2, Math.round(diam * D)), old: [...bottom] as UVRectPx, apply: (r) => { el.uv.bottom = r; } });
    } else if (el.kind === 'mesh' && el.uvs.length >= 2) {
      if (!onActive(el.textureId)) continue;
      // Each mesh part becomes its own island: the bounding box of its current UVs is moved as one, 1:1 in pixels.
      let ox0 = Infinity, oy0 = Infinity, ox1 = -Infinity, oy1 = -Infinity;
      for (let i = 0; i + 1 < el.uvs.length; i += 2) {
        const px = clamp(el.uvs[i]! * W, 0, W);
        const py = clamp((1 - el.uvs[i + 1]!) * H, 0, H);
        ox0 = Math.min(ox0, px); ox1 = Math.max(ox1, px);
        oy0 = Math.min(oy0, py); oy1 = Math.max(oy1, py);
      }
      const ow = Math.max(1, ox1 - ox0);
      const oh = Math.max(1, oy1 - oy0);
      jobs.push({
        wPx: Math.max(2, Math.round(ow)),
        hPx: Math.max(2, Math.round(oh)),
        old: [ox0, oy0, ox0 + ow, oy0 + oh],
        apply: (rect, NW, NH) => {
          const sx = (rect[2] - rect[0]) / ow;
          const sy = (rect[3] - rect[1]) / oh;
          for (let i = 0; i + 1 < el.uvs.length; i += 2) {
            const px = clamp(el.uvs[i]! * W, 0, W);
            const py = clamp((1 - el.uvs[i + 1]!) * H, 0, H);
            el.uvs[i] = (rect[0] + (px - ox0) * sx) / NW;
            el.uvs[i + 1] = 1 - (rect[1] + (py - oy0) * sy) / NH;
          }
        },
      });
    }
  }

  if (jobs.length === 0) return;

  const tryPack = (scale: number, pad: number, PW: number, PH: number): UVRectPx[] | null => {
    const ordered = jobs.map((j, idx) => ({
      idx,
      w: Math.max(1, Math.round(j.wPx * scale)),
      h: Math.max(1, Math.round(j.hPx * scale)),
    })).sort((a, b) => b.h - a.h || b.w - a.w);
    const out = new Array<UVRectPx>(jobs.length);
    let x = pad, y = pad, rowH = 0;
    for (const item of ordered) {
      if (item.w + pad > PW || item.h + pad > PH) return null;
      if (x + item.w + pad > PW) {
        x = pad;
        y += rowH + pad;
        rowH = 0;
      }
      if (y + item.h + pad > PH) return null;
      out[item.idx] = [x, y, x + item.w, y + item.h];
      x += item.w + pad;
      if (item.h > rowH) rowH = item.h;
    }
    return out;
  };

  // Same pixel density everywhere: the smallest square texture (never smaller than now) that fits at 1:1.
  // Only slotless standard sizes grow (up to 1024); a slot keeps its size and falls back to scaling.
  let NW = W, NH = H;
  let best: UVRectPx[] | null = null;
  // Growing is for the user's Auto-UV (pixels carried over); presets and internal re-packs keep their size.
  const canGrow = preserve && !project.textures?.length && W === H && (STUDIO_TEX_SIZES as readonly number[]).includes(W);
  for (const size of canGrow ? STUDIO_TEX_SIZES.filter((s) => s >= W) : [W]) {
    best = tryPack(1, 1, size, canGrow ? size : H);
    if (best) { NW = size; NH = canGrow ? size : H; break; }
  }
  if (!best) {
    if (canGrow) { const maxSz = STUDIO_TEX_SIZES[STUDIO_TEX_SIZES.length - 1]!; NW = maxSz; NH = maxSz; }
    let lo = 0.05, hi = 1.0;
    for (let step = 0; step < 14; step++) {
      const mid = (lo + hi) * 0.5;
      const packed = tryPack(mid, 1, NW, NH);
      if (packed) { best = packed; lo = mid; } else hi = mid;
    }
    if (!best) best = tryPack(0.12, 0, NW, NH);
  }
  if (!best) return;
  best.forEach((r, i) => jobs[i]!.apply(r, NW, NH));
  const grown = NW !== W || NH !== H;
  if (!preserve && !grown) return;

  // Carry the old pixels into each part's new island so the look is kept while parts become independent.
  const layers = ['on', 'off', 'em'] as const;
  const src = layers.map((l) => project.texture[l].slice());
  const dst = layers.map(() => new Uint8Array(NW * NH * 4));
  if (preserve) {
    best.forEach((r, i) => {
      const old = jobs[i]!.old;
      if (!old) return;
      const o: UVRectPx = [Math.min(old[0], old[2]), Math.min(old[1], old[3]), Math.max(old[0], old[2]), Math.max(old[1], old[3])];
      if (o[2] - o[0] <= 0 || o[3] - o[1] <= 0) return;
      layers.forEach((_, k) => blitIntoRect(dst[k]!, NW, r, src[k]!, W, H, 'fit', o));
    });
  } else {
    // Grown without carrying islands: keep the old pixels where they were.
    layers.forEach((_, k) => blitIntoRect(dst[k]!, NW, [0, 0, W, H], src[k]!, W, H, 'fit'));
  }
  if (grown) {
    project.texture.width = NW;
    project.texture.height = NH;
  }
  layers.forEach((l, k) => { project.texture[l] = dst[k]!; });
}

function meshUvIslands(el: StudioMesh, W: number, H: number): StudioUvRegion[] {
  const triCount = Math.floor(el.indices.length / 3);
  if (triCount <= 0) return [];
  const boxes: [number, number, number, number][] = [];
  const qKey = (px: number, py: number) => `${Math.round(px * 2)},${Math.round(py * 2)}`;
  const trisByVert = new Map<string, number[]>();
  const triKeys: [string, string, string][] = [];

  for (let t = 0; t < triCount; t++) {
    const ks: string[] = [];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const vi = el.indices[t * 3 + k]!;
      const px = clamp((el.uvs[vi * 2] ?? 0) * W, 0, W);
      const py = clamp((1 - (el.uvs[vi * 2 + 1] ?? 0)) * H, 0, H);
      u0 = Math.min(u0, px); u1 = Math.max(u1, px);
      v0 = Math.min(v0, py); v1 = Math.max(v1, py);
      const key = qKey(px, py);
      ks.push(key);
      let arr = trisByVert.get(key);
      if (!arr) { arr = []; trisByVert.set(key, arr); }
      arr.push(t);
    }
    triKeys.push([ks[0]!, ks[1]!, ks[2]!]);
    boxes.push([u0, v0, u1, v1]);
  }

  const visited = new Uint8Array(triCount);
  const islands: UVRectPx[] = [];
  for (let t = 0; t < triCount; t++) {
    if (visited[t]) continue;
    const stack = [t];
    visited[t] = 1;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const b = boxes[cur]!;
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]);
      x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
      for (const k of triKeys[cur]!) {
        for (const nb of trisByVert.get(k) ?? []) {
          if (!visited[nb]) { visited[nb] = 1; stack.push(nb); }
        }
      }
    }
    const rx0 = clamp(Math.floor(x0), 0, W);
    const ry0 = clamp(Math.floor(y0), 0, H);
    const rx1 = clamp(Math.ceil(x1), 0, W);
    const ry1 = clamp(Math.ceil(y1), 0, H);
    if (rx1 > rx0 && ry1 > ry0) islands.push([rx0, ry0, rx1, ry1]);
  }

  // Merge overlapping/touching UV islands cleanly so quad-splits on the same patch combine.
  const merged: UVRectPx[] = [];
  for (const r of islands) {
    const hit = merged.find((m) => r[0] <= m[2] && r[2] >= m[0] && r[1] <= m[3] && r[3] >= m[1]);
    if (hit) {
      hit[0] = Math.min(hit[0], r[0]);
      hit[1] = Math.min(hit[1], r[1]);
      hit[2] = Math.max(hit[2], r[2]);
      hit[3] = Math.max(hit[3], r[3]);
    } else {
      merged.push([...r] as UVRectPx);
    }
  }
  return merged.map((uv, i) => ({
    elementId: el.id,
    label: merged.length > 1 ? `${el.name} UV #${i + 1}` : el.name,
    uv,
  }));
}

/** Extracts exact deduplicated UV wireframe segments (in top-down pixels) for all visible elements. */
export function computeElementUvSegments(project: StudioProject): UvSegmentPx[] {
  const out: UvSegmentPx[] = [];
  const W = project.texture.width, H = project.texture.height;
  const seen = new Set<string>();
  const addSeg = (elementId: string, ax: number, ay: number, bx: number, by: number) => {
    const x0 = round4(clamp(ax, 0, W)), y0 = round4(clamp(ay, 0, H));
    const x1 = round4(clamp(bx, 0, W)), y1 = round4(clamp(by, 0, H));
    if (Math.hypot(x1 - x0, y1 - y0) < 0.05) return;
    const pA = `${x0},${y0}`, pB = `${x1},${y1}`;
    const k = pA < pB ? `${elementId}|${pA}|${pB}` : `${elementId}|${pB}|${pA}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ elementId, x0, y0, x1, y1 });
  };

  for (const el of project.elements) {
    if (el.visible === false) continue;
    if (el.kind === 'box') {
      for (const face of FACE_ORDER) {
        const f = el.faces[face];
        if (f.hidden) continue;
        const corners = uvCorners(f.uv, W, H, f.rotation ?? 0).map(([u, v]) => [u * W, (1 - v) * H] as const);
        for (let i = 0; i < 4; i++) {
          const a = corners[i]!, b = corners[(i + 1) & 3]!;
          addSeg(el.id, a[0], a[1], b[0], b[1]);
        }
      }
    } else if (el.kind === 'cylinder') {
      const [sx0, sy0, sx1, sy1] = el.uv.side;
      addSeg(el.id, sx0, sy0, sx1, sy0);
      addSeg(el.id, sx1, sy0, sx1, sy1);
      addSeg(el.id, sx1, sy1, sx0, sy1);
      addSeg(el.id, sx0, sy1, sx0, sy0);
      const seg = clamp(Math.round(el.segments), 6, 64);
      for (let i = 1; i < seg; i++) {
        const x = sx0 + ((sx1 - sx0) * i) / seg;
        addSeg(el.id, x, sy0, x, sy1);
      }
      for (const cap of [el.uv.top, el.uv.bottom]) {
        const cx = (cap[0] + cap[2]) * 0.5, cy = (cap[1] + cap[3]) * 0.5;
        const rx = Math.abs(cap[2] - cap[0]) * 0.5, ry = Math.abs(cap[3] - cap[1]) * 0.5;
        for (let i = 0; i < seg; i++) {
          const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
          addSeg(el.id, cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry, cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry);
        }
      }
    } else if (el.kind === 'mesh') {
      // Group coplanar/adjacent triangles forming a quad into boundary edges so diagonal splits don't clutter UI!
      const edgeCounts = new Map<string, { ax: number; ay: number; bx: number; by: number; count: number }>();
      for (let i = 0; i + 2 < el.indices.length; i += 3) {
        const idx = [el.indices[i]!, el.indices[i + 1]!, el.indices[i + 2]!] as const;
        const pts = idx.map((vi) => [
          round4(clamp((el.uvs[vi * 2] ?? 0) * W, 0, W)),
          round4(clamp((1 - (el.uvs[vi * 2 + 1] ?? 0)) * H, 0, H)),
        ] as const);
        for (let e = 0; e < 3; e++) {
          const a = pts[e]!, b = pts[(e + 1) % 3]!;
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
          const kA = `${Math.round(a[0] * 100)},${Math.round(a[1] * 100)}`;
          const kB = `${Math.round(b[0] * 100)},${Math.round(b[1] * 100)}`;
          const key = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
          const prev = edgeCounts.get(key);
          if (prev) prev.count++;
          else edgeCounts.set(key, { ax: a[0], ay: a[1], bx: b[0], by: b[1], count: 1 });
        }
      }
      // Show outer boundary segments (count === 1) strongly; internal seam lines if count === 1 too
      for (const edge of edgeCounts.values()) {
        if (edge.count === 1) addSeg(el.id, edge.ax, edge.ay, edge.bx, edge.by);
      }
      // Fallback if every edge was double-shared (closed UV shell): emit unique edges
      if (out.length === 0 || !out.some((s) => s.elementId === el.id)) {
        for (const edge of edgeCounts.values()) addSeg(el.id, edge.ax, edge.ay, edge.bx, edge.by);
      }
    }
  }
  return out;
}

export function elementUvRects(project: StudioProject): StudioUvRegion[] {
  const out: StudioUvRegion[] = [];
  const W = project.texture.width, H = project.texture.height;
  for (const el of project.elements) {
    if (el.kind === 'box') {
      for (const face of FACE_ORDER) {
        if (!el.faces[face].hidden) out.push({ elementId: el.id, label: `${el.name}:${face}`, uv: el.faces[face].uv });
      }
    } else if (el.kind === 'cylinder') {
      out.push(
        { elementId: el.id, label: `${el.name}:side`, uv: el.uv.side },
        { elementId: el.id, label: `${el.name}:top`, uv: el.uv.top },
        { elementId: el.id, label: `${el.name}:bottom`, uv: el.uv.bottom },
      );
    } else if (el.kind === 'mesh' && el.uvs.length >= 6) {
      out.push(...meshUvIslands(el, W, H));
    }
  }
  if (project.uvRegions) out.push(...project.uvRegions);
  return out;
}


/**
 * Allocates clean UV coordinates for a newly added box/cylinder while preserving existing elements' painted
 * pixels and UVs intact (grows canvas cleanly if needed instead of re-packing and losing artwork).
 */
export function allocateElementUv(project: StudioProject, newEl: StudioElement): void {
  if (project.elements.length > 1) project.meta.cubeMapping = 'custom';
  if (newEl.kind === 'mesh') return;

  const activeId = activeTextureSlotId(project);
  if (project.textures?.length) {
    if (newEl.kind === 'cylinder') newEl.textureId = activeId;
    else for (const f of FACE_ORDER) newEl.faces[f].textureId = activeId;
  }

  const occupied: UVRectPx[] = [];
  for (const el of project.elements) {
    if (el === newEl || el.visible === false) continue;
    if (el.kind === 'box') {
      for (const f of FACE_ORDER) {
        const fc = el.faces[f];
        if (fc.hidden || (project.textures?.length && findTextureSlot(project, fc.textureId).id !== activeId)) continue;
        occupied.push([Math.min(fc.uv[0], fc.uv[2]), Math.min(fc.uv[1], fc.uv[3]), Math.max(fc.uv[0], fc.uv[2]), Math.max(fc.uv[1], fc.uv[3])]);
      }
    } else if (el.kind === 'cylinder') {
      if (project.textures?.length && findTextureSlot(project, el.textureId).id !== activeId) continue;
      for (const r of [el.uv.side, el.uv.top, el.uv.bottom]) {
        occupied.push([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]);
      }
    } else if (el.uvs.length >= 6) {
      if (project.textures?.length && findTextureSlot(project, el.textureId).id !== activeId) continue;
      for (const island of meshUvIslands(el, project.texture.width, project.texture.height)) occupied.push(island.uv);
    }
  }

  // Match the texel density of the parts already in the model (16 px per block when there are none).
  const modelDensity = referenceDensity(project.elements.filter((e) => e !== newEl));
  const density = modelDensity ? Math.min(128, Math.max(4, Math.round(modelDensity))) : 16;
  const req: Array<{ w: number; h: number; apply: (uv: UVRectPx) => void }> = [];
  if (newEl.kind === 'box') {
    const dx = Math.max(0.0625, Math.abs(newEl.to[0] - newEl.from[0]));
    const dy = Math.max(0.0625, Math.abs(newEl.to[1] - newEl.from[1]));
    const dz = Math.max(0.0625, Math.abs(newEl.to[2] - newEl.from[2]));
    const dims = boxFaceDims([dx, dy, dz]);
    for (const face of FACE_ORDER) {
      const [bw, bh] = dims[face];
      req.push({ w: Math.max(2, Math.round(bw * density)), h: Math.max(2, Math.round(bh * density)), apply: (uv) => { newEl.faces[face].uv = uv; newEl.faces[face].rotation = 0; } });
    }
  } else {
    const circ = Math.max(0.25, Math.PI * (newEl.radiusTop + newEl.radiusBottom));
    const diam = Math.max(0.25, Math.max(newEl.radiusTop, newEl.radiusBottom) * 2);
    const sw = Math.max(4, Math.round(circ * density));
    const sh = Math.max(4, Math.round(Math.max(0.1, newEl.height) * density));
    const dw = Math.max(4, Math.round(diam * density));
    req.push(
      { w: sw, h: sh, apply: (uv) => { newEl.uv.side = uv; } },
      { w: dw, h: dw, apply: (uv) => { newEl.uv.top = uv; } },
      { w: dw, h: dw, apply: (uv) => { newEl.uv.bottom = uv; } },
    );
  }

  const overlapsAny = (list: readonly UVRectPx[], x: number, y: number, w: number, h: number) =>
    list.some((r) => x < r[2] && x + w > r[0] && y < r[3] && y + h > r[1]);

  const tryPlaceIn = (W: number, H: number): UVRectPx[] | null => {
    const placed: UVRectPx[] = [];
    const allOcc = [...occupied];
    const order = req.map((r, i) => ({ ...r, i })).sort((a, b) => b.h - a.h || b.w - a.w);
    const step = Math.max(1, Math.min(4, Math.floor(W / 32)));
    for (const item of order) {
      if (item.w + 2 > W || item.h + 2 > H) return null;
      let found: UVRectPx | null = null;
      for (let y = 1; y + item.h + 1 <= H && !found; y += step) {
        for (let x = 1; x + item.w + 1 <= W; x += step) {
          if (!overlapsAny(allOcc, x, y, item.w, item.h)) {
            found = [x, y, x + item.w, y + item.h];
            break;
          }
        }
      }
      if (!found) return null;
      placed[item.i] = found;
      allOcc.push([found[0] - 1, found[1] - 1, found[2] + 1, found[3] + 1]);
    }
    return placed;
  };

  const W0 = project.texture.width, H0 = project.texture.height;
  const square = W0 === H0 && (STUDIO_TEX_SIZES as readonly number[]).includes(W0);
  const trySizes = square ? STUDIO_TEX_SIZES.filter((s) => s >= W0) : [W0];
  for (const S of trySizes) {
    const H = square ? S : H0;
    const hit = tryPlaceIn(S, H);
    if (hit) {
      if (S !== W0 || H !== H0) growTextureCanvas(project, S, H);
      hit.forEach((uv, i) => req[i]!.apply(uv));
      return;
    }
  }
  autoUnwrapProject(project, { preservePixels: true });
}
