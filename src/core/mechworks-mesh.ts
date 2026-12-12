// Procedural volumetric .obj mesh builder for olekkut's MechWorks (128x128 UV atlas).
// Spacebox block coordinates: x, z in [-0.5, 0.5], y in [0, 1] (resting on y = 0).
// OpenGL UVs: u in [0, 1] left-to-right, v in [0, 1] bottom-to-top (row 0 = v 1, row H = v 0).

export type Vec3 = readonly [number, number, number];
/** Pixel rectangle [x0, y0, x1, y1] in top-down 128x128 coordinates. */
export type UVRect = readonly [number, number, number, number];

export interface BoxTiles {
  all?: UVRect;
  top?: UVRect;
  bottom?: UVRect;
  front?: UVRect; // +Z
  back?: UVRect;  // -Z
  right?: UVRect; // +X
  left?: UVRect;  // -X
  fit?: boolean;
  parts?: Partial<Record<'top' | 'bottom' | 'front' | 'back' | 'right' | 'left', string>>;
}

export interface Rot3 {
  rx?: number;
  ry?: number;
  rz?: number;
  ox?: number;
  oy?: number;
  oz?: number;
}

export const MECHWORKS_ATLAS_PX = 128;
export const MECHWORKS_TILE_PX = 32;
export const MECHWORKS_TILE_GUTTER = 2;
export const MECHWORKS_TILE_SPAN = MECHWORKS_TILE_PX - MECHWORKS_TILE_GUTTER * 2; // 28 whole texels
/** Uniform texel density in pixels per 1.0 Spacebox block across all generated meshes. */
export const MECHWORKS_TEXEL_DENSITY = 24;

/** Microscopic tangential seam separation (> 1e-4 splitMeshComponents grid) isolating distinct-tile parts. */
const TILE_SEAM = 0.00025;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scaleV = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  return len > 1e-8 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 1, 0];
}

function rotatePoint(p: Vec3, rot?: Rot3): Vec3 {
  if (!rot) return p;
  let [x, y, z] = p;
  const ox = rot.ox ?? 0, oy = rot.oy ?? 0, oz = rot.oz ?? 0;
  x -= ox; y -= oy; z -= oz;
  if (rot.rx) {
    const c = Math.cos(rot.rx), s = Math.sin(rot.rx);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (rot.ry) {
    const c = Math.cos(rot.ry), s = Math.sin(rot.ry);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rot.rz) {
    const c = Math.cos(rot.rz), s = Math.sin(rot.rz);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x + ox, y + oy, z + oz];
}

function clampCell(p: Vec3): Vec3 {
  return [
    Math.max(-0.5, Math.min(0.5, p[0])),
    Math.max(0.0, Math.min(1.0, p[1])),
    Math.max(-0.5, Math.min(0.5, p[2])),
  ];
}

const clampInt = (n: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, Math.round(n)));

const tileKeyOf = (r: UVRect): string => `${r[0]},${r[1]},${r[2]},${r[3]}`;

function safeTileWindow(tile: UVRect, subWin?: UVRect): UVRect {
  const gx0 = tile[0] + MECHWORKS_TILE_GUTTER;
  const gy0 = tile[1] + MECHWORKS_TILE_GUTTER;
  const gx1 = tile[2] - MECHWORKS_TILE_GUTTER;
  const gy1 = tile[3] - MECHWORKS_TILE_GUTTER;
  if (!subWin) return [gx0, gy0, gx1, gy1];
  return [
    clampInt(subWin[0], gx0, gx1 - 1),
    clampInt(subWin[1], gy0, gy1 - 1),
    clampInt(subWin[2], gx0 + 1, gx1),
    clampInt(subWin[3], gy0 + 1, gy1),
  ];
}

/** Converts integer top-down pixel coordinates (px, py) to exact OpenGL normalized UVs. */
function pxToUv(px: number, py: number): [number, number] {
  const ix = clampInt(px, 0, MECHWORKS_ATLAS_PX);
  const iy = clampInt(py, 0, MECHWORKS_ATLAS_PX);
  return [ix / MECHWORKS_ATLAS_PX, 1 - iy / MECHWORKS_ATLAS_PX];
}

function uvSignedArea2(ua: [number, number], ub: [number, number], uc: [number, number]): number {
  return (ub[0] - ua[0]) * (uc[1] - ua[1]) - (uc[0] - ua[0]) * (ub[1] - ua[1]);
}

function insetQuadCorners(a: Vec3, b: Vec3, c: Vec3, d: Vec3, eps = TILE_SEAM): [Vec3, Vec3, Vec3, Vec3] {
  const center: Vec3 = [
    (a[0] + b[0] + c[0] + d[0]) * 0.25,
    (a[1] + b[1] + c[1] + d[1]) * 0.25,
    (a[2] + b[2] + c[2] + d[2]) * 0.25,
  ];
  const pull = (p: Vec3): Vec3 => {
    const dv = sub(center, p);
    const len = Math.hypot(dv[0], dv[1], dv[2]);
    if (len <= eps * 2) return p;
    const step = Math.min(eps * 1.5, len * 0.2);
    return add(p, scaleV(dv, step / len));
  };
  return [pull(a), pull(b), pull(c), pull(d)];
}

/** Canonical right-handed basis (U, V, D) with U x V = +D for cylinder/ring axes. */
function axisBasis(axis: 'x' | 'y' | 'z'): { u: Vec3; v: Vec3; d: Vec3 } {
  if (axis === 'y') return { u: [1, 0, 0], v: [0, 0, -1], d: [0, 1, 0] }; // (+X) x (-Z) = +Y
  if (axis === 'x') return { u: [0, 1, 0], v: [0, 0, 1], d: [1, 0, 0] };  // (+Y) x (+Z) = +X
  return { u: [1, 0, 0], v: [0, 1, 0], d: [0, 0, 1] };                      // (+X) x (+Y) = +Z
}

const fmt = (n: number): string => {
  const rounded = Math.round(n * 1e5) / 1e5;
  return Object.is(rounded, -0) ? '0' : `${rounded}`;
};

/** 7 decimal places represents every integer texel k / 128 (0.0078125 * k) with zero rounding error. */
const fmtUv = (n: number): string => {
  const rounded = Math.round(n * 1e7) / 1e7;
  return Object.is(rounded, -0) ? '0' : `${rounded}`;
};

type TriFace = [[number, number, number], [number, number, number], [number, number, number]];

export interface MeshStats {
  vertices: number;
  triangles: number;
}

/** Mutable volumetric triangle mesh collector inside one 1x1x1 Spacebox block cell. */
export class MeshBuilder {
  private readonly verts: Vec3[] = [];
  private readonly uvs: [number, number][] = [];
  private readonly norms: Vec3[] = [];
  private readonly opaqueFaces: TriFace[] = [];
  private readonly glassFaces: TriFace[] = [];
  private readonly vertMap = new Map<string, number>();
  private readonly uvMap = new Map<string, number>();
  private readonly normMap = new Map<string, number>();
  /** Tracks 1e-4 quantized 3D positions so distinct tiles never weld in splitMeshComponents. */
  private readonly qPosOwner = new Map<string, string>();
  private readonly nudgedPosCache = new Map<string, Vec3>();

  /** Tile reference considered translucent so its faces sort after all opaque parts. */
  private glassTileKey = '';
  private cellScale: Vec3 = [1, 1, 1];
  private currentPart = '';
  private hasNamedParts = false;
  private readonly partTileOwner = new Map<string, string>();
  private readonly partBuckets = new Map<string, { glass: boolean; faces: TriFace[] }>();

  constructor(cellScale: Vec3 = [1, 1, 1]) {
    this.cellScale = cellScale;
  }

  /** Sets multi-cell world dimensions [sx, sy, sz] so unit-cell meshes pack UVs at 24 px/world-block. */
  setCellScale(sx: number, sy: number, sz: number): this {
    this.cellScale = [sx, sy, sz];
    return this;
  }

  private worldDist(a: Vec3, b: Vec3): number {
    const [sx, sy, sz] = this.cellScale;
    return Math.hypot((b[0] - a[0]) * sx, (b[1] - a[1]) * sy, (b[2] - a[2]) * sz);
  }

  /** Sets the active lowercase snake_case OBJ group name (`g <name>`) for subsequent geometry. */
  part(name: string): this {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      throw new Error(`Invalid OBJ part name "${name}": expected lowercase snake_case`);
    }
    this.currentPart = name;
    this.hasNamedParts = true;
    return this;
  }

  private withSubPart(subName: string, fn: () => void): void {
    if (!this.hasNamedParts || !subName || subName === this.currentPart) {
      fn();
      return;
    }
    if (!/^[a-z][a-z0-9_]*$/.test(subName)) {
      throw new Error(`Invalid OBJ sub-part name "${subName}": expected lowercase snake_case`);
    }
    const prev = this.currentPart;
    this.currentPart = subName;
    try {
      fn();
    } finally {
      this.currentPart = prev;
    }
  }

  setGlassTile(rect: UVRect): void {
    this.glassTileKey = tileKeyOf(rect);
  }

  private isGlass(rect: UVRect): boolean {
    return this.glassTileKey !== '' && tileKeyOf(rect) === this.glassTileKey;
  }

  private resolveTileSafePos(raw: Vec3, tileKey: string): Vec3 {
    const c0 = clampCell(raw);
    if (!tileKey) return c0;
    const rawKey = `${tileKey}|${fmt(c0[0])},${fmt(c0[1])},${fmt(c0[2])}`;
    const cached = this.nudgedPosCache.get(rawKey);
    if (cached) return cached;

    const qKeyOf = (p: Vec3): string =>
      `${Math.round(p[0] * 10000)},${Math.round((p[1] - 0.5) * 10000)},${Math.round(p[2] * 10000)}`;

    let cand = c0;
    for (let attempt = 0; attempt < 16; attempt++) {
      const qk = qKeyOf(cand);
      const owner = this.qPosOwner.get(qk);
      if (owner === undefined || owner === tileKey) {
        this.qPosOwner.set(qk, tileKey);
        this.nudgedPosCache.set(rawKey, cand);
        return cand;
      }
      // Nudge microscopically toward cell interior (0, 0.5, 0) to claim a free 1e-4 slot.
      const dir: Vec3 = [0 - c0[0], 0.5 - c0[1], 0 - c0[2]];
      const dLen = Math.hypot(dir[0], dir[1], dir[2]);
      const unit: Vec3 = dLen > 1e-5 ? [dir[0] / dLen, dir[1] / dLen, dir[2] / dLen] : [0.57735, 0.57735, 0.57735];
      const step = 0.00018 * (attempt + 1);
      cand = clampCell([c0[0] + unit[0] * step, c0[1] + unit[1] * step, c0[2] + unit[2] * step]);
    }
    this.nudgedPosCache.set(rawKey, cand);
    return cand;
  }

  private addVert(p: Vec3, tileKey = ''): number {
    const c = this.resolveTileSafePos(p, tileKey);
    const k = `${tileKey}|${fmt(c[0])},${fmt(c[1])},${fmt(c[2])}`;
    const hit = this.vertMap.get(k);
    if (hit !== undefined) return hit;
    this.verts.push(c);
    const idx = this.verts.length;
    this.vertMap.set(k, idx);
    return idx;
  }

  private addUv(u: number, v: number): number {
    const cu = Math.max(0, Math.min(1, Math.round(u * MECHWORKS_ATLAS_PX) / MECHWORKS_ATLAS_PX));
    const cv = Math.max(0, Math.min(1, Math.round(v * MECHWORKS_ATLAS_PX) / MECHWORKS_ATLAS_PX));
    const k = `${fmtUv(cu)},${fmtUv(cv)}`;
    const hit = this.uvMap.get(k);
    if (hit !== undefined) return hit;
    this.uvs.push([cu, cv]);
    const idx = this.uvs.length;
    this.uvMap.set(k, idx);
    return idx;
  }

  private addNorm(n: Vec3): number {
    const u = normalize(n);
    const k = `${fmt(u[0])},${fmt(u[1])},${fmt(u[2])}`;
    const hit = this.normMap.get(k);
    if (hit !== undefined) return hit;
    this.norms.push(u);
    const idx = this.norms.length;
    this.normMap.set(k, idx);
    return idx;
  }

  /** Emits a CCW outward-facing triangle; skips degenerate triangles cleanly. */
  tri(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    glass = false,
    tileKey = '',
  ): void {
    const rawN = cross(sub(b, a), sub(c, a));
    if (Math.hypot(rawN[0], rawN[1], rawN[2]) < 1e-7) return;
    const va = this.addVert(a, tileKey), vb = this.addVert(b, tileKey), vc = this.addVert(c, tileKey);
    if (va === vb || vb === vc || va === vc) return;
    let tua = ua, tub = ub, tuc = uc;
    if (uvSignedArea2(tua, tub, tuc) < -1e-9) {
      // Ensure UV winding is never accidentally mirrored relative to CCW 3D face winding.
      [tub, tuc] = [tuc, tub];
    }
    const ta = this.addUv(tua[0], tua[1]), tb = this.addUv(tub[0], tub[1]), tc = this.addUv(tuc[0], tuc[1]);
    const ni = this.addNorm(rawN);
    const face: TriFace = [[va, ta, ni], [vb, tb, ni], [vc, tc, ni]];
    if (this.hasNamedParts) {
      if (!this.currentPart) {
        throw new Error('Named MeshBuilder requires part(name) before emitting faces');
      }
      if (tileKey) {
        const prevTile = this.partTileOwner.get(this.currentPart);
        if (prevTile !== undefined && prevTile !== tileKey) {
          throw new Error(`Part "${this.currentPart}" mixes multiple atlas tiles (${prevTile} vs ${tileKey})`);
        }
        this.partTileOwner.set(this.currentPart, tileKey);
      }
      let bucket = this.partBuckets.get(this.currentPart);
      if (!bucket) {
        bucket = { glass, faces: [] };
        this.partBuckets.set(this.currentPart, bucket);
      } else if (glass) {
        bucket.glass = true;
      }
      bucket.faces.push(face);
    }
    if (glass) this.glassFaces.push(face);
    else this.opaqueFaces.push(face);
  }

  /** Emits one integer-snapped trapezoidal/rectangular quad inside `win` (already subdivided to fit). */
  private emitSingleQuad(pa: Vec3, pb: Vec3, pc: Vec3, pd: Vec3, tile: UVRect, win: UVRect): void {
    const isG = this.isGlass(tile);
    const tk = tileKeyOf(tile);
    const maxW = Math.max(1, win[2] - win[0]);
    const maxH = Math.max(1, win[3] - win[1]);
    const D = MECHWORKS_TEXEL_DENSITY;

    const wBot = this.worldDist(pa, pb);
    const wTop = this.worldDist(pd, pc);
    const hAvg = 0.5 * (this.worldDist(pa, pd) + this.worldDist(pb, pc));

    const wBotPx = clampInt(wBot * D, 1, maxW);
    const wTopPx = clampInt(wTop * D, 1, maxW);
    const hPx = clampInt(hAvg * D, 1, maxH);

    const bx0 = win[0] + Math.floor((maxW - wBotPx) * 0.5);
    const bx1 = bx0 + wBotPx;
    const tx0 = win[0] + Math.floor((maxW - wTopPx) * 0.5);
    const tx1 = tx0 + wTopPx;
    const pyTop = win[1] + Math.floor((maxH - hPx) * 0.5);
    const pyBot = pyTop + hPx;

    const ua = pxToUv(bx0, pyBot);
    const ub = pxToUv(bx1, pyBot);
    const uc = pxToUv(tx1, pyTop);
    const ud = pxToUv(tx0, pyTop);

    this.tri(pa, pb, pc, ua, ub, uc, isG, tk);
    this.tri(pa, pc, pd, ua, uc, ud, isG, tk);
  }

  /**
   * Emits a CCW quad a->b->c->d (Viewed from front: a BL, b BR, c TR, d TL).
   * Automatically subdivides faces exceeding the tile's safe inner span so texel density stays uniform.
   */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, tile: UVRect, rot?: Rot3, _fit = false, subWin?: UVRect): void {
    const pa = rotatePoint(a, rot), pb = rotatePoint(b, rot);
    const pc = rotatePoint(c, rot), pd = rotatePoint(d, rot);
    const win = safeTileWindow(tile, subWin);
    const maxW = Math.max(1, win[2] - win[0]);
    const maxH = Math.max(1, win[3] - win[1]);
    const D = MECHWORKS_TEXEL_DENSITY;

    const wMax = Math.max(this.worldDist(pa, pb), this.worldDist(pd, pc));
    const hMax = Math.max(this.worldDist(pa, pd), this.worldDist(pb, pc));
    const nx = Math.max(1, Math.ceil((wMax * D - 0.5) / maxW));
    const ny = Math.max(1, Math.ceil((hMax * D - 0.5) / maxH));

    if (nx === 1 && ny === 1) {
      this.emitSingleQuad(pa, pb, pc, pd, tile, win);
      return;
    }

    const ptAt = (tx: number, ty: number): Vec3 => {
      const bot = lerpV(pa, pb, tx);
      const top = lerpV(pd, pc, tx);
      return lerpV(bot, top, ty);
    };

    for (let iy = 0; iy < ny; iy++) {
      const ty0 = iy / ny, ty1 = (iy + 1) / ny;
      for (let ix = 0; ix < nx; ix++) {
        const tx0 = ix / nx, tx1 = (ix + 1) / nx;
        this.emitSingleQuad(
          ptAt(tx0, ty0),
          ptAt(tx1, ty0),
          ptAt(tx1, ty1),
          ptAt(tx0, ty1),
          tile,
          win,
        );
      }
    }
  }

  /** Emits a planar disc wedge (cCenter, pA, pB) snapped to whole texels with non-degenerate CCW UV area. */
  private emitDiscWedge(
    cCenter: Vec3,
    pA: Vec3,
    pB: Vec3,
    tile: UVRect,
    win: UVRect,
    r: number,
    angA: number,
    angB: number,
  ): void {
    const isG = this.isGlass(tile);
    const tk = tileKeyOf(tile);
    const D = MECHWORKS_TEXEL_DENSITY;
    const maxW = Math.max(1, win[2] - win[0]);
    const maxH = Math.max(1, win[3] - win[1]);
    const maxR = Math.floor(Math.min(maxW, maxH) * 0.5);
    const [sx, sy, sz] = this.cellScale;
    const isotropic = sx === sy && sy === sz;
    const rWorld = r * sx;
    const chord = this.worldDist(pA, pB);
    const alt = 0.5 * (this.worldDist(cCenter, pA) + this.worldDist(cCenter, pB));

    if (chord * D > maxW + 0.5 || alt * D > maxH + 0.5) {
      const midA = lerpV(cCenter, pA, 0.5);
      const midB = lerpV(cCenter, pB, 0.5);
      this.emitDiscWedge(cCenter, midA, midB, tile, win, r * 0.5, angA, angB);
      this.quad(midA, pA, pB, midB, tile, undefined, false, win);
      return;
    }

    if (isotropic && rWorld * D <= maxR + 0.5 && rWorld * D >= 3.5 && chord * D >= 2.0) {
      const rPx = Math.min(maxR, rWorld * D);
      const cxPx = win[0] + Math.floor(maxW * 0.5);
      const cyPx = win[1] + Math.floor(maxH * 0.5);
      const uc = pxToUv(cxPx, cyPx);
      const uA = pxToUv(
        clampInt(cxPx + Math.cos(angA) * rPx, win[0], win[2]),
        clampInt(cyPx - Math.sin(angA) * rPx, win[1], win[3]),
      );
      const uB = pxToUv(
        clampInt(cxPx + Math.cos(angB) * rPx, win[0], win[2]),
        clampInt(cyPx - Math.sin(angB) * rPx, win[1], win[3]),
      );
      if (uvSignedArea2(uc, uA, uB) > 1e-8) {
        this.tri(cCenter, pA, pB, uc, uA, uB, isG, tk);
        return;
      }
    }

    // Small or stretched cap fallback: crisp integer-snapped wedge sized from real world-space chord and slant radius.
    const wPx = clampInt(chord * D, 1, maxW);
    const hPx = clampInt(alt * D, 1, maxH);
    const x0 = win[0] + Math.floor((maxW - wPx) * 0.5);
    const yTop = win[1] + Math.floor((maxH - hPx) * 0.5);
    const yBot = yTop + hPx;
    this.tri(cCenter, pA, pB, pxToUv(x0, yTop), pxToUv(x0, yBot), pxToUv(x0 + wPx, yBot), isG, tk);
  }

  /** Emits a planar annular quad (pIn0, pOut0, pOut1, pIn1) with integer-snapped UVs and non-degenerate fallback. */
  private emitAnnularQuad(
    pIn0: Vec3,
    pOut0: Vec3,
    pOut1: Vec3,
    pIn1: Vec3,
    tile: UVRect,
    win: UVRect,
    rIn: number,
    rOut: number,
    ang0: number,
    ang1: number,
  ): void {
    const isG = this.isGlass(tile);
    const tk = tileKeyOf(tile);
    const D = MECHWORKS_TEXEL_DENSITY;
    const maxW = Math.max(1, win[2] - win[0]);
    const maxH = Math.max(1, win[3] - win[1]);
    const maxR = Math.floor(Math.min(maxW, maxH) * 0.5);
    const [sx, sy, sz] = this.cellScale;
    const isotropic = sx === sy && sy === sz;

    if (isotropic && rOut * sx * D <= maxR + 0.5 && (rOut - rIn) * sx * D >= 2.0 && this.worldDist(pOut0, pOut1) * D >= 2.0) {
      const cxPx = win[0] + Math.floor(maxW * 0.5);
      const cyPx = win[1] + Math.floor(maxH * 0.5);
      const rOutPx = Math.min(maxR, rOut * sx * D);
      const rInPx = Math.min(rOutPx - 1, Math.max(0.5, rIn * sx * D));
      const ptUv = (ang: number, rp: number): [number, number] =>
        pxToUv(
          clampInt(cxPx + Math.cos(ang) * rp, win[0], win[2]),
          clampInt(cyPx - Math.sin(ang) * rp, win[1], win[3]),
        );
      const uIn0 = ptUv(ang0, rInPx);
      const uOut0 = ptUv(ang0, rOutPx);
      const uOut1 = ptUv(ang1, rOutPx);
      const uIn1 = ptUv(ang1, rInPx);
      if (uvSignedArea2(uIn0, uOut0, uOut1) > 1e-8 && uvSignedArea2(uIn0, uOut1, uIn1) > 1e-8) {
        this.tri(pIn0, pOut0, pOut1, uIn0, uOut0, uOut1, isG, tk);
        this.tri(pIn0, pOut1, pIn1, uIn0, uOut1, uIn1, isG, tk);
        return;
      }
    }

    this.quad(pIn0, pOut0, pOut1, pIn1, tile, undefined, false, win);
  }

  /** Axis-aligned box centered at (cx, cy, cz) with size (sx, sy, sz). */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, tiles: UVRect | BoxTiles, rot?: Rot3): void {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const isRect = Array.isArray(tiles);
    const t: BoxTiles = isRect ? { all: tiles as UVRect } : (tiles as BoxTiles);
    const fallback = t.all ?? t.front ?? t.top ?? ([0, 0, 32, 32] as const);
    const baseKey = tileKeyOf(fallback);
    const pivot: Rot3 | undefined = rot ? { ...rot, ox: rot.ox ?? cx, oy: rot.oy ?? cy, oz: rot.oz ?? cz } : undefined;

    const p000: Vec3 = [cx - hx, cy - hy, cz - hz];
    const p100: Vec3 = [cx + hx, cy - hy, cz - hz];
    const p110: Vec3 = [cx + hx, cy + hy, cz - hz];
    const p010: Vec3 = [cx - hx, cy + hy, cz - hz];
    const p001: Vec3 = [cx - hx, cy - hy, cz + hz];
    const p101: Vec3 = [cx + hx, cy - hy, cz + hz];
    const p111: Vec3 = [cx + hx, cy + hy, cz + hz];
    const p011: Vec3 = [cx - hx, cy + hy, cz + hz];

    const basePart = this.currentPart;
    const emitFace = (
      dir: 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom',
      a: Vec3,
      b: Vec3,
      c: Vec3,
      d: Vec3,
      faceTile: UVRect,
    ): void => {
      if (tileKeyOf(faceTile) !== baseKey) {
        const [ia, ib, ic, id] = insetQuadCorners(a, b, c, d);
        const subName = t.parts?.[dir] ?? (basePart ? `${basePart}_${dir}` : '');
        this.withSubPart(subName, () => this.quad(ia, ib, ic, id, faceTile, pivot));
      } else {
        this.withSubPart(t.parts?.[dir] ?? basePart, () => this.quad(a, b, c, d, faceTile, pivot));
      }
    };

    emitFace('front', p001, p101, p111, p011, t.front ?? fallback);
    emitFace('back', p100, p000, p010, p110, t.back ?? fallback);
    emitFace('right', p101, p100, p110, p111, t.right ?? fallback);
    emitFace('left', p000, p001, p011, p010, t.left ?? fallback);
    emitFace('top', p011, p111, p110, p010, t.top ?? fallback);
    emitFace('bottom', p000, p100, p101, p001, t.bottom ?? fallback);
  }

  /** Solid structural rectangular beam connecting exact 3D points `a` and `b` with zero floating gaps. */
  strut(a: Vec3, b: Vec3, width: number, depth: number, tile: UVRect): void {
    const diff = sub(b, a);
    const len = Math.hypot(diff[0], diff[1], diff[2]);
    if (len < 1e-5) return;
    const dir = normalize(diff);
    const upHint: Vec3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const hw = width * 0.5, hd = depth * 0.5;

    const rFix = normalize(cross(upHint, dir));
    const uFix = normalize(cross(dir, rFix)); // (rFix, uFix, dir) is strictly right-handed: rFix x uFix = +dir
    const q = (p: Vec3, sx: number, sy: number): Vec3 =>
      add(p, add(scaleV(rFix, sx), scaleV(uFix, sy)));

    const qA0 = q(a, -hw, -hd), qA1 = q(a, hw, -hd), qA2 = q(a, hw, hd), qA3 = q(a, -hw, hd);
    const qB0 = q(b, -hw, -hd), qB1 = q(b, hw, -hd), qB2 = q(b, hw, hd), qB3 = q(b, -hw, hd);

    // Side faces along beam
    this.quad(qA1, qA2, qB2, qB1, tile); // +rFix
    this.quad(qA3, qA0, qB0, qB3, tile); // -rFix
    this.quad(qA2, qA3, qB3, qB2, tile); // +uFix
    this.quad(qA0, qA1, qB1, qB0, tile); // -uFix
    // End caps
    this.quad(qA3, qA2, qA1, qA0, tile); // -dir
    this.quad(qB0, qB1, qB2, qB3, tile); // +dir
  }

  /** Rectangular frustum (hopper, console pedestal, sloped cowl) from y0 to y0+h. */
  frustum(
    cx: number, y0: number, cz: number,
    hx0: number, hz0: number, hx1: number, hz1: number, h: number,
    sideTile: UVRect, capTop?: UVRect, capBot?: UVRect, rot?: Rot3,
    capParts?: { top?: string; bottom?: string },
  ): void {
    const y1 = y0 + h;
    const basePart = this.currentPart;
    const sideKey = tileKeyOf(sideTile);
    const pivot: Rot3 | undefined = rot ? { ...rot, ox: rot.ox ?? cx, oy: rot.oy ?? (y0 + h * 0.5), oz: rot.oz ?? cz } : undefined;
    const b0: Vec3 = [cx - hx0, y0, cz + hz0], b1: Vec3 = [cx + hx0, y0, cz + hz0];
    const b2: Vec3 = [cx + hx0, y0, cz - hz0], b3: Vec3 = [cx - hx0, y0, cz - hz0];
    const t0: Vec3 = [cx - hx1, y1, cz + hz1], t1: Vec3 = [cx + hx1, y1, cz + hz1];
    const t2: Vec3 = [cx + hx1, y1, cz - hz1], t3: Vec3 = [cx - hx1, y1, cz - hz1];

    this.quad(b0, b1, t1, t0, sideTile, pivot);
    this.quad(b1, b2, t2, t1, sideTile, pivot);
    this.quad(b2, b3, t3, t2, sideTile, pivot);
    this.quad(b3, b0, t0, t3, sideTile, pivot);
    if (capTop) {
      const sameTop = tileKeyOf(capTop) === sideKey;
      const [ct0, ct1, ct2, ct3] = sameTop ? [t0, t1, t2, t3] : insetQuadCorners(t0, t1, t2, t3);
      const topPart = sameTop ? (capParts?.top ?? basePart) : (capParts?.top ?? (basePart ? `${basePart}_top` : ''));
      this.withSubPart(topPart, () => this.quad(ct0, ct1, ct2, ct3, capTop, pivot));
    }
    if (capBot) {
      const sameBot = tileKeyOf(capBot) === sideKey;
      const [cb3, cb2, cb1, cb0] = sameBot ? [b3, b2, b1, b0] : insetQuadCorners(b3, b2, b1, b0);
      const botPart = sameBot ? (capParts?.bottom ?? basePart) : (capParts?.bottom ?? (basePart ? `${basePart}_base` : ''));
      this.withSubPart(botPart, () => this.quad(cb3, cb2, cb1, cb0, capBot, pivot));
    }
  }

  /** True thick-walled hollow rectangular hopper chute with inward lining and solid top/bottom rims. */
  hollowFrustum(
    cx: number, y0: number, cz: number,
    hx0: number, hz0: number, hx1: number, hz1: number, h: number, wall: number,
    outerTile: UVRect, innerTile: UVRect, rimTile: UVRect,
    subParts?: { inner?: string; rim?: string },
  ): void {
    const y1 = y0 + h;
    const basePart = this.currentPart;
    const outKey = tileKeyOf(outerTile), inKey = tileKeyOf(innerTile), rimKey = tileKeyOf(rimTile);
    const innerPart = inKey === outKey ? (subParts?.inner ?? basePart) : (subParts?.inner ?? (basePart ? `${basePart}_liner` : ''));
    const rimPart = rimKey === outKey
      ? (subParts?.rim ?? basePart)
      : rimKey === inKey
        ? (subParts?.rim ?? innerPart)
        : (subParts?.rim ?? (basePart ? `${basePart}_rim` : ''));
    const ob = [[cx - hx0, y0, cz + hz0], [cx + hx0, y0, cz + hz0], [cx + hx0, y0, cz - hz0], [cx - hx0, y0, cz - hz0]] as Vec3[];
    const ot = [[cx - hx1, y1, cz + hz1], [cx + hx1, y1, cz + hz1], [cx + hx1, y1, cz - hz1], [cx - hx1, y1, cz - hz1]] as Vec3[];
    const ix0 = Math.max(0.02, hx0 - wall), iz0 = Math.max(0.02, hz0 - wall);
    const ix1 = Math.max(0.02, hx1 - wall), iz1 = Math.max(0.02, hz1 - wall);
    const ib = [[cx - ix0, y0, cz + iz0], [cx + ix0, y0, cz + iz0], [cx + ix0, y0, cz - iz0], [cx - ix0, y0, cz - iz0]] as Vec3[];
    const it = [[cx - ix1, y1, cz + iz1], [cx + ix1, y1, cz + iz1], [cx + ix1, y1, cz - iz1], [cx - ix1, y1, cz - iz1]] as Vec3[];

    const roTopX = rimKey === outKey ? hx1 : Math.max(ix1 + 0.002, hx1 - TILE_SEAM);
    const roTopZ = rimKey === outKey ? hz1 : Math.max(iz1 + 0.002, hz1 - TILE_SEAM);
    const riTopX = rimKey === inKey ? ix1 : Math.min(roTopX - 0.002, ix1 + TILE_SEAM);
    const riTopZ = rimKey === inKey ? iz1 : Math.min(roTopZ - 0.002, iz1 + TILE_SEAM);
    const roBotX = rimKey === outKey ? hx0 : Math.max(ix0 + 0.002, hx0 - TILE_SEAM);
    const roBotZ = rimKey === outKey ? hz0 : Math.max(iz0 + 0.002, hz0 - TILE_SEAM);
    const riBotX = rimKey === inKey ? ix0 : Math.min(roBotX - 0.002, ix0 + TILE_SEAM);
    const riBotZ = rimKey === inKey ? iz0 : Math.min(roBotZ - 0.002, iz0 + TILE_SEAM);

    const rotTopO = [[cx - roTopX, y1, cz + roTopZ], [cx + roTopX, y1, cz + roTopZ], [cx + roTopX, y1, cz - roTopZ], [cx - roTopX, y1, cz - roTopZ]] as Vec3[];
    const rotTopI = [[cx - riTopX, y1, cz + riTopZ], [cx + riTopX, y1, cz + riTopZ], [cx + riTopX, y1, cz - riTopZ], [cx - riTopX, y1, cz - riTopZ]] as Vec3[];
    const rotBotO = [[cx - roBotX, y0, cz + roBotZ], [cx + roBotX, y0, cz + roBotZ], [cx + roBotX, y0, cz - roBotZ], [cx - roBotX, y0, cz - roBotZ]] as Vec3[];
    const rotBotI = [[cx - riBotX, y0, cz + riBotZ], [cx + riBotX, y0, cz + riBotZ], [cx + riBotX, y0, cz - riBotZ], [cx - riBotX, y0, cz - riBotZ]] as Vec3[];

    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      this.quad(ob[i]!, ob[n]!, ot[n]!, ot[i]!, outerTile);
      this.withSubPart(innerPart, () => this.quad(ib[n]!, ib[i]!, it[i]!, it[n]!, innerTile));
      this.withSubPart(rimPart, () => {
        this.quad(rotTopI[i]!, rotTopO[i]!, rotTopO[n]!, rotTopI[n]!, rimTile);
        this.quad(rotBotO[i]!, rotBotI[i]!, rotBotI[n]!, rotBotO[n]!, rimTile);
      });
    }
  }

  /** Emits wrapped cylinder/cone side facets inside `win` at uniform texel density. */
  private emitCylWall(
    ringPt: (ang: number, r: number, dist: number) => Vec3,
    r0: number,
    r1: number,
    d0: number,
    d1: number,
    segs: number,
    phase: number,
    tile: UVRect,
    win: UVRect,
    inward = false,
  ): void {
    const isG = this.isGlass(tile);
    const tk = tileKeyOf(tile);
    const D = MECHWORKS_TEXEL_DENSITY;
    const maxW = Math.max(1, win[2] - win[0]);
    const maxH = Math.max(1, win[3] - win[1]);

    let maxSlant = 0;
    for (let i = 0; i < segs; i++) {
      const ang = phase + (i / segs) * Math.PI * 2;
      maxSlant = Math.max(maxSlant, this.worldDist(ringPt(ang, r0, d0), ringPt(ang, r1, d1)));
    }
    const ny = Math.max(1, Math.ceil((maxSlant * D - 0.5) / maxH));

    for (let iy = 0; iy < ny; iy++) {
      const t0 = iy / ny, t1 = (iy + 1) / ny;
      const ra = r0 + (r1 - r0) * t0;
      const rb = r0 + (r1 - r0) * t1;
      const za = d0 + (d1 - d0) * t0;
      const zb = d0 + (d1 - d0) * t1;

      let curX = win[0];
      for (let i = 0; i < segs; i++) {
        const a0 = phase + (i / segs) * Math.PI * 2;
        const a1 = phase + ((i + 1) / segs) * Math.PI * 2;
        const p0 = ringPt(a0, ra, za), p1 = ringPt(a1, ra, za);
        const p2 = ringPt(a1, rb, zb), p3 = ringPt(a0, rb, zb);
        const chordA = this.worldDist(p0, p1);
        const chordB = this.worldDist(p3, p2);
        const slantI = 0.5 * (this.worldDist(p0, p3) + this.worldDist(p1, p2));
        const segWAvgPx = clampInt(0.5 * (chordA + chordB) * D, 1, maxW);
        const hPx = clampInt(slantI * D, 1, maxH);
        const pyTop = win[1] + Math.floor((maxH - hPx) * 0.5);
        const pyBot = pyTop + hPx;
        const tapered =
          Math.max(chordA, chordB) > 1.75 * Math.max(1e-4, Math.min(chordA, chordB)) ||
          Math.max(chordA, chordB) * D > maxW + 0.5;

        if (tapered) {
          if (inward) this.quad(p1, p0, p3, p2, tile, undefined, false, win);
          else this.quad(p0, p1, p2, p3, tile, undefined, false, win);
        } else {
          if (curX + segWAvgPx > win[2]) curX = win[0];
          const xL = curX;
          const xR = curX + segWAvgPx;
          curX = xR;
          const uBL = pxToUv(xL, pyBot), uBR = pxToUv(xR, pyBot);
          const uTR = pxToUv(xR, pyTop), uTL = pxToUv(xL, pyTop);
          if (inward) {
            this.tri(p1, p0, p3, uBL, uBR, uTR, isG, tk);
            this.tri(p1, p3, p2, uBL, uTR, uTL, isG, tk);
          } else {
            this.tri(p0, p1, p2, uBL, uBR, uTR, isG, tk);
            this.tri(p0, p2, p3, uBL, uTR, uTL, isG, tk);
          }
        }
      }
    }
  }

  /** Cylinder or frustum-cone along `axis` with guaranteed outward normals across all 3 axes. */
  cylinder(
    cx: number, cy: number, cz: number,
    r0: number, r1: number, len: number, segs: number,
    sideTile: UVRect, capTile?: UVRect, axis: 'y' | 'x' | 'z' = 'y', phase = 0, rot?: Rot3, _fitSide = false,
    capPart?: string,
  ): void {
    const half = len * 0.5;
    const basePart = this.currentPart;
    const { u: bu, v: bv, d: bd } = axisBasis(axis);
    const pivot: Rot3 | undefined = rot ? { ...rot, ox: rot.ox ?? cx, oy: rot.oy ?? cy, oz: rot.oz ?? cz } : undefined;
    const center: Vec3 = [cx, cy, cz];

    const ringPt = (ang: number, r: number, dist: number): Vec3 => {
      const ca = Math.cos(ang) * r, sa = Math.sin(ang) * r;
      const p: Vec3 = [
        center[0] + bu[0] * ca + bv[0] * sa + bd[0] * dist,
        center[1] + bu[1] * ca + bv[1] * sa + bd[1] * dist,
        center[2] + bu[2] * ca + bv[2] * sa + bd[2] * dist,
      ];
      return rotatePoint(p, pivot);
    };

    const sameCapTile = Boolean(capTile && tileKeyOf(capTile) === tileKeyOf(sideTile));
    const maxScale = Math.max(this.cellScale[0], this.cellScale[1], this.cellScale[2]);
    const splitSubIslands = sameCapTile && Math.max(r0, r1) * maxScale * MECHWORKS_TEXEL_DENSITY <= 1.5;
    const sideWin = splitSubIslands
      ? safeTileWindow(sideTile, [sideTile[0] + 2, sideTile[1] + 2, sideTile[2] - 2, sideTile[1] + 15])
      : safeTileWindow(sideTile);

    this.emitCylWall(ringPt, r0, r1, -half, half, segs, phase, sideTile, sideWin, false);

    if (capTile) {
      const capWin = splitSubIslands
        ? safeTileWindow(capTile, [capTile[0] + 2, capTile[1] + 18, capTile[2] - 2, capTile[3] - 2])
        : safeTileWindow(capTile);
      const rTopCap = sameCapTile ? r1 : (r1 > 1e-5 ? Math.max(0.001, r1 - TILE_SEAM) : 0);
      const rBotCap = sameCapTile ? r0 : (r0 > 1e-5 ? Math.max(0.001, r0 - TILE_SEAM) : 0);
      const cBot = rotatePoint(add(center, scaleV(bd, -half)), pivot);
      const cTop = rotatePoint(add(center, scaleV(bd, half)), pivot);
      const targetCapPart = sameCapTile ? (capPart ?? basePart) : (capPart ?? (basePart ? `${basePart}_caps` : ''));

      this.withSubPart(targetCapPart, () => {
        for (let i = 0; i < segs; i++) {
          const a0 = phase + (i / segs) * Math.PI * 2;
          const a1 = phase + ((i + 1) / segs) * Math.PI * 2;
          if (rTopCap > 1e-5) {
            this.emitDiscWedge(cTop, ringPt(a0, rTopCap, half), ringPt(a1, rTopCap, half), capTile, capWin, rTopCap, a0, a1);
          }
          if (rBotCap > 1e-5) {
            this.emitDiscWedge(cBot, ringPt(a1, rBotCap, -half), ringPt(a0, rBotCap, -half), capTile, capWin, rBotCap, -a1, -a0);
          }
        }
      });
    }
  }

  /**
   * True hollow cylindrical collar / fan shroud / gimbal ring / nozzle wall with guaranteed
   * outward-facing outer/inner/rim normals across all 3 axes and integer-snapped UVs.
   */
  hollowRing(
    cx: number, cy: number, cz: number,
    rOut: number, rIn: number, depth: number, segs: number,
    outerTile: UVRect, innerTile: UVRect = outerTile, capTile: UVRect = outerTile,
    axis: 'y' | 'x' | 'z' = 'y', rot?: Rot3, rOut2 = rOut, rIn2 = rIn, phase = 0,
    subParts?: { inner?: string; cap?: string },
  ): void {
    const half = depth * 0.5;
    const basePart = this.currentPart;
    const { u: bu, v: bv, d: bd } = axisBasis(axis);
    const pivot: Rot3 | undefined = rot ? { ...rot, ox: rot.ox ?? cx, oy: rot.oy ?? cy, oz: rot.oz ?? cz } : undefined;
    const center: Vec3 = [cx, cy, cz];
    const outKey = tileKeyOf(outerTile), inKey = tileKeyOf(innerTile), capKey = tileKeyOf(capTile);
    const innerPart = inKey === outKey ? (subParts?.inner ?? basePart) : (subParts?.inner ?? (basePart ? `${basePart}_bore` : ''));
    const capPart = capKey === outKey
      ? (subParts?.cap ?? basePart)
      : capKey === inKey
        ? (subParts?.cap ?? innerPart)
        : (subParts?.cap ?? (basePart ? `${basePart}_rim` : ''));

    const ringPt = (ang: number, r: number, dist: number): Vec3 => {
      const ca = Math.cos(ang) * r, sa = Math.sin(ang) * r;
      const p: Vec3 = [
        center[0] + bu[0] * ca + bv[0] * sa + bd[0] * dist,
        center[1] + bu[1] * ca + bv[1] * sa + bd[1] * dist,
        center[2] + bu[2] * ca + bv[2] * sa + bd[2] * dist,
      ];
      return rotatePoint(p, pivot);
    };

    const outWin = safeTileWindow(outerTile);
    const inWin = safeTileWindow(innerTile);
    const capWin = safeTileWindow(capTile);

    this.emitCylWall(ringPt, rOut, rOut2, -half, half, segs, phase, outerTile, outWin, false);
    this.withSubPart(innerPart, () => {
      this.emitCylWall(ringPt, rIn, rIn2, -half, half, segs, phase, innerTile, inWin, true);
    });

    const rimOutBot = capKey === outKey ? rOut : Math.max(rIn + 0.002, rOut - TILE_SEAM);
    const rimInBot = capKey === inKey ? rIn : Math.min(rimOutBot - 0.002, rIn + TILE_SEAM);
    const rimOutTop = capKey === outKey ? rOut2 : Math.max(rIn2 + 0.002, rOut2 - TILE_SEAM);
    const rimInTop = capKey === inKey ? rIn2 : Math.min(rimOutTop - 0.002, rIn2 + TILE_SEAM);

    this.withSubPart(capPart, () => {
      for (let i = 0; i < segs; i++) {
        const a0 = phase + (i / segs) * Math.PI * 2;
        const a1 = phase + ((i + 1) / segs) * Math.PI * 2;

        const ob0 = ringPt(a0, rimOutBot, -half), ob1 = ringPt(a1, rimOutBot, -half);
        const ot0 = ringPt(a0, rimOutTop, half), ot1 = ringPt(a1, rimOutTop, half);
        const ib0 = ringPt(a0, rimInBot, -half), ib1 = ringPt(a1, rimInBot, -half);
        const it0 = ringPt(a0, rimInTop, half), it1 = ringPt(a1, rimInTop, half);

        // +D rim
        this.emitAnnularQuad(it0, ot0, ot1, it1, capTile, capWin, rimInTop, rimOutTop, a0, a1);
        // -D rim (reversed angle keeps CCW positive UV orientation)
        this.emitAnnularQuad(ib1, ob1, ob0, ib0, capTile, capWin, rimInBot, rimOutBot, -a1, -a0);
      }
    });
  }

  /**
   * Swept circular pipe with multi-step rounded elbow fillets (never pinches at corners) and
   * solid capped ends + optional end collar flanges.
   */
  pipePath(pts: readonly Vec3[], radius: number, segs: number, tile: UVRect, flangeTile?: UVRect, flangePart?: string): void {
    if (pts.length < 2) return;
    const D = MECHWORKS_TEXEL_DENSITY;
    const win = safeTileWindow(tile);
    const maxW = Math.max(1, win[2] - win[0]);
    const maxH = Math.max(1, win[3] - win[1]);
    const tk = tileKeyOf(tile);
    const isG = this.isGlass(tile);

    // Subdivide sharp corners into smooth 3-point curved fillets so cross-sections stay circular.
    const rawSmooth: Vec3[] = [pts[0]!];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1]!, cur = pts[i]!, next = pts[i + 1]!;
      const dIn = sub(cur, prev), dOut = sub(next, cur);
      const lenIn = Math.hypot(dIn[0], dIn[1], dIn[2]);
      const lenOut = Math.hypot(dOut[0], dOut[1], dOut[2]);
      const rBend = Math.min(lenIn, lenOut) * 0.36;
      if (rBend > Math.max(0.015, radius * 1.15)) {
        const uIn = normalize(dIn), uOut = normalize(dOut);
        const pEnter = sub(cur, scaleV(uIn, rBend));
        const pExit = add(cur, scaleV(uOut, rBend));
        const pMid = add(scaleV(pEnter, 0.25), add(scaleV(cur, 0.5), scaleV(pExit, 0.25)));
        rawSmooth.push(pEnter, pMid, pExit);
      } else {
        rawSmooth.push(cur);
      }
    }
    rawSmooth.push(pts[pts.length - 1]!);

    // Subdivide any straight pipe run longer than maxH / D so UVs tile without squashing.
    const smooth: Vec3[] = [rawSmooth[0]!];
    for (let i = 0; i < rawSmooth.length - 1; i++) {
      const a = rawSmooth[i]!, b = rawSmooth[i + 1]!;
      const segLen = this.worldDist(a, b);
      const nSub = Math.max(1, Math.ceil((segLen * D - 0.5) / maxH));
      for (let s = 1; s <= nSub; s++) {
        smooth.push(lerpV(a, b, s / nSub));
      }
    }

    const rings: Vec3[][] = [];
    const tangents: Vec3[] = [];
    for (let i = 0; i < smooth.length; i++) {
      let dir: Vec3;
      if (i === 0) dir = normalize(sub(smooth[1]!, smooth[0]!));
      else if (i === smooth.length - 1) dir = normalize(sub(smooth[i]!, smooth[i - 1]!));
      else dir = normalize(add(normalize(sub(smooth[i]!, smooth[i - 1]!)), normalize(sub(smooth[i + 1]!, smooth[i]!))));
      tangents.push(dir);
    }

    const firstD = tangents[0]!;
    const upHint: Vec3 = Math.abs(firstD[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let frameU = normalize(cross(upHint, firstD));
    let frameV = normalize(cross(firstD, frameU));

    for (let i = 0; i < smooth.length; i++) {
      const d = tangents[i]!;
      frameU = normalize(sub(frameU, scaleV(d, dot(frameU, d))));
      frameV = normalize(cross(d, frameU));

      const c = smooth[i]!;
      const ring: Vec3[] = [];
      for (let j = 0; j < segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        const ca = Math.cos(a) * radius, sa = Math.sin(a) * radius;
        ring.push([
          c[0] + frameU[0] * ca + frameV[0] * sa,
          c[1] + frameU[1] * ca + frameV[1] * sa,
          c[2] + frameU[2] * ca + frameV[2] * sa,
        ]);
      }
      rings.push(ring);
    }

    let curY = win[1];

    for (let i = 0; i < rings.length - 1; i++) {
      const rA = rings[i]!, rB = rings[i + 1]!;
      const stepLen = this.worldDist(smooth[i]!, smooth[i + 1]!);
      const stepHPx = clampInt(stepLen * D, 1, maxH);
      if (curY + stepHPx > win[3]) curY = win[1];
      const pyTop = curY;
      const pyBot = curY + stepHPx;
      curY = pyBot;

      let curX = win[0];
      for (let j = 0; j < segs; j++) {
        const jn = (j + 1) % segs;
        const chordJ = 0.5 * (this.worldDist(rA[j]!, rA[jn]!) + this.worldDist(rB[j]!, rB[jn]!));
        const segWPx = clampInt(chordJ * D, 1, maxW);
        if (curX + segWPx > win[2]) curX = win[0];
        const xL = curX;
        const xR = curX + segWPx;
        curX = xR;
        const uBL = pxToUv(xL, pyBot), uBR = pxToUv(xR, pyBot);
        const uTR = pxToUv(xR, pyTop), uTL = pxToUv(xL, pyTop);
        this.tri(rA[j]!, rA[jn]!, rB[jn]!, uBL, uBR, uTR, isG, tk);
        this.tri(rA[j]!, rB[jn]!, rB[j]!, uBL, uTR, uTL, isG, tk);
      }
    }

    // Solid watertight end caps with real disc wedge UVs
    const startR = rings[0]!, endR = rings[rings.length - 1]!;
    const pStart = smooth[0]!, pEnd = smooth[smooth.length - 1]!;
    for (let j = 0; j < segs; j++) {
      const jn = (j + 1) % segs;
      const a0 = (j / segs) * Math.PI * 2;
      const a1 = ((j + 1) / segs) * Math.PI * 2;
      this.emitDiscWedge(pStart, startR[jn]!, startR[j]!, tile, win, radius, -a1, -a0);
      this.emitDiscWedge(pEnd, endR[j]!, endR[jn]!, tile, win, radius, a0, a1);
    }

    if (flangeTile) {
      const endAxis = (d: Vec3): 'x' | 'y' | 'z' =>
        Math.abs(d[0]) > 0.7 ? 'x' : Math.abs(d[1]) > 0.7 ? 'y' : 'z';
      const p0 = pts[0]!, pn = pts[pts.length - 1]!;
      const fPart = tileKeyOf(flangeTile) === tk
        ? (flangePart ?? this.currentPart)
        : (flangePart ?? (this.currentPart ? `${this.currentPart}_flanges` : ''));
      this.withSubPart(fPart, () => {
        this.cylinder(p0[0], p0[1], p0[2], radius * 1.42, radius * 1.42, radius * 0.85, segs + 4, flangeTile, flangeTile, endAxis(tangents[0]!));
        this.cylinder(pn[0], pn[1], pn[2], radius * 1.42, radius * 1.42, radius * 0.85, segs + 4, flangeTile, flangeTile, endAxis(tangents[tangents.length - 1]!));
      });
    }
  }

  /** Open 12-strut exoskeleton frame cage with proud non-coplanar corner collar blocks. */
  cage(
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
    thick: number, frameTile: UVRect, collarTile?: UVRect,
    collarPart?: string,
  ): void {
    const basePart = this.currentPart;
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
    const sx = maxX - minX, sy = maxY - minY, sz = maxZ - minZ;
    const ht = thick * 0.5;
    for (const sxSign of [-1, 1]) for (const szSign of [-1, 1]) {
      this.box(
        sxSign > 0 ? maxX - ht : minX + ht,
        cy,
        szSign > 0 ? maxZ - ht : minZ + ht,
        thick, sy, thick, frameTile,
      );
    }
    const innerX = Math.max(0.01, sx - thick * 2);
    const innerZ = Math.max(0.01, sz - thick * 2);
    for (const yPos of [minY + ht, maxY - ht]) {
      for (const zPos of [minZ + ht, maxZ - ht]) this.box(cx, yPos, zPos, innerX, thick, thick, frameTile);
      for (const xPos of [minX + ht, maxX - ht]) this.box(xPos, yPos, cz, thick, thick, innerZ, frameTile);
    }
    if (collarTile) {
      const colName = tileKeyOf(collarTile) === tileKeyOf(frameTile)
        ? (collarPart ?? basePart)
        : (collarPart ?? (basePart ? `${basePart}_collars` : ''));
      const cSize = thick + 0.028;
      const cHalf = cSize * 0.5;
      const cH = thick * 0.85;
      const yBotC = minY + thick * 1.75;
      const yTopC = maxY - thick * 1.75;
      const yBot2 = yBotC + cH * 0.5;
      const yTop1 = yTopC - cH * 0.5;
      this.withSubPart(colName, () => {
        for (const sxSign of [-1, 1]) {
          const xPos = sxSign > 0 ? maxX - ht : minX + ht;
          for (const szSign of [-1, 1]) {
            const zPos = szSign > 0 ? maxZ - ht : minZ + ht;
            this.box(xPos, yBotC, zPos, cSize, cH, cSize, collarTile);
            this.box(xPos, yTopC, zPos, cSize, cH, cSize, collarTile);
            if (yTop1 > yBot2 + 0.01) {
              const xOut = xPos + sxSign * cHalf;
              const zOut = zPos + szSign * cHalf;
              const xIn = xOut - sxSign * 0.009;
              const zIn = zOut - szSign * 0.009;
              const xl = Math.min(xIn, xOut), xh = Math.max(xIn, xOut);
              const zl = Math.min(zIn, zOut), zh = Math.max(zIn, zOut);
              this.quad([xl, yBot2, zh], [xh, yBot2, zh], [xh, yTop1, zh], [xl, yTop1, zh], collarTile);
              this.quad([xh, yBot2, zl], [xl, yBot2, zl], [xl, yTop1, zl], [xh, yTop1, zl], collarTile);
              this.quad([xh, yBot2, zh], [xh, yBot2, zl], [xh, yTop1, zl], [xh, yTop1, zh], collarTile);
              this.quad([xl, yBot2, zl], [xl, yBot2, zh], [xl, yTop1, zh], [xl, yTop1, zl], collarTile);
            }
          }
        }
      });
    }
  }

  /** Concave parabolic faceted radar dish opening along local +Z, solid thick rim and back. */
  parabolicDish(
    cx: number, cy: number, cz: number,
    radius: number, depth: number, segs: number,
    dishTile: UVRect, backTile: UVRect, rot?: Rot3,
    backPart?: string,
  ): void {
    const basePart = this.currentPart;
    const pivot: Rot3 | undefined = rot ? { ...rot, ox: rot.ox ?? cx, oy: rot.oy ?? cy, oz: rot.oz ?? cz } : undefined;
    const sameBack = tileKeyOf(dishTile) === tileKeyOf(backTile);
    const backSub = sameBack ? (backPart ?? basePart) : (backPart ?? (basePart ? `${basePart}_shell` : ''));
    const thick = 0.045;
    const rMid = radius * 0.56, dMid = depth * 0.34;
    const cFront = rotatePoint([cx, cy, cz], pivot);
    const cBack = rotatePoint([cx, cy, cz - thick], pivot);
    const dishWin = safeTileWindow(dishTile);
    const backWin = safeTileWindow(backTile);
    const backOuterR = sameBack ? radius : Math.max(rMid + 0.01, radius - TILE_SEAM);
    const backOuterD = sameBack ? depth : depth - TILE_SEAM;

    const ring = (r: number, zOff: number, i: number): Vec3 => {
      const a = (i / segs) * Math.PI * 2;
      return rotatePoint([cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz + zOff], pivot);
    };

    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const m0 = ring(rMid, dMid, i), m1 = ring(rMid, dMid, i + 1);
      const o0 = ring(radius, depth, i), o1 = ring(radius, depth, i + 1);
      const bo0 = ring(backOuterR, backOuterD, i), bo1 = ring(backOuterR, backOuterD, i + 1);
      const om0 = ring(backOuterR, depth - thick, i), om1 = ring(backOuterR, depth - thick, i + 1);
      const mm0 = ring(rMid, dMid - thick, i), mm1 = ring(rMid, dMid - thick, i + 1);

      // Front concave dish faces (+Z)
      this.emitDiscWedge(cFront, m0, m1, dishTile, dishWin, Math.hypot(rMid, dMid), a0, a1);
      this.emitAnnularQuad(m0, o0, o1, m1, dishTile, dishWin, rMid, radius, a0, a1);
      // Back convex shell (-Z) + outer bevel rim
      this.withSubPart(backSub, () => {
        this.emitDiscWedge(cBack, mm1, mm0, backTile, backWin, Math.hypot(rMid, dMid), -a1, -a0);
        this.emitAnnularQuad(mm1, om1, om0, mm0, backTile, backWin, rMid, backOuterR, -a1, -a0);
        this.quad(bo0, om0, om1, bo1, backTile);
      });
    }
  }

  stats(): MeshStats {
    return { vertices: this.verts.length, triangles: this.opaqueFaces.length + this.glassFaces.length };
  }

  toObj(objectName: string): string {
    const out: string[] = [
      `# olekkut's MechWorks - ${objectName}`,
      `o ${objectName}`,
    ];
    for (const v of this.verts) out.push(`v ${fmt(v[0])} ${fmt(v[1])} ${fmt(v[2])}`);
    for (const vt of this.uvs) out.push(`vt ${fmtUv(vt[0])} ${fmtUv(vt[1])}`);
    for (const vn of this.norms) out.push(`vn ${fmt(vn[0])} ${fmt(vn[1])} ${fmt(vn[2])}`);
    // Always write opaque faces before translucent glass faces so depth-tested interiors show cleanly.
    if (this.hasNamedParts) {
      for (const passGlass of [false, true]) {
        for (const [groupName, bucket] of this.partBuckets) {
          if (bucket.glass !== passGlass || bucket.faces.length === 0) continue;
          out.push(`g ${groupName}`);
          for (const [a, b, c] of bucket.faces) {
            out.push(`f ${a[0]}/${a[1]}/${a[2]} ${b[0]}/${b[1]}/${b[2]} ${c[0]}/${c[1]}/${c[2]}`);
          }
        }
      }
    } else {
      for (const [a, b, c] of [...this.opaqueFaces, ...this.glassFaces]) {
        out.push(`f ${a[0]}/${a[1]}/${a[2]} ${b[0]}/${b[1]}/${b[2]} ${c[0]}/${c[1]}/${c[2]}`);
      }
    }
    return out.join('\n') + '\n';
  }
}
