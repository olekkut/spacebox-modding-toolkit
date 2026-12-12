// Pure TypeScript procedural .obj mesh builder for MechWorks Spacebox 0.1.6 mobs.
// Provides 3D chamfered armor blocks, layered bevel plates, recessed vent/light bezels,
// radiator fin banks, telescoping hydraulic pistons, and multi-segment limb primitives.
// Enforces MW1 single-tile UV density (24 px/blk, 2 px gutter, 7-decimal integer texels),
// repeats sub-panel tile patterns across broad surfaces, and emits unit-length vertex normals.

import {
  MECHWORKS_ATLAS_PX,
  MECHWORKS_TEXEL_DENSITY,
  MECHWORKS_TILE_GUTTER,
  type Rot3,
  type UVRect,
  type Vec3,
} from './mechworks-mesh';

export type { Rot3, UVRect, Vec3 };

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scaleV = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const distV = (a: Vec3, b: Vec3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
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
  const ox = rot.ox ?? 0;
  const oy = rot.oy ?? 0;
  const oz = rot.oz ?? 0;
  x -= ox;
  y -= oy;
  z -= oz;
  if (rot.rx) {
    const c = Math.cos(rot.rx);
    const s = Math.sin(rot.rx);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (rot.ry) {
    const c = Math.cos(rot.ry);
    const s = Math.sin(rot.ry);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rot.rz) {
    const c = Math.cos(rot.rz);
    const s = Math.sin(rot.rz);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x + ox, y + oy, z + oz];
}

const clampInt = (n: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, Math.round(n)));

/** Subdivide broad panels every 14 texels (0.583 m at 24 px/blk) so riveted sub-panels repeat crisply. */
const PANEL_REPEAT_PX = 14;

function safeTileWindow(tile: UVRect): UVRect {
  return [
    tile[0] + MECHWORKS_TILE_GUTTER,
    tile[1] + MECHWORKS_TILE_GUTTER,
    tile[2] - MECHWORKS_TILE_GUTTER,
    tile[3] - MECHWORKS_TILE_GUTTER,
  ];
}

function pxToUv(px: number, py: number): [number, number] {
  const ix = clampInt(px, 0, MECHWORKS_ATLAS_PX);
  const iy = clampInt(py, 0, MECHWORKS_ATLAS_PX);
  return [ix / MECHWORKS_ATLAS_PX, 1 - iy / MECHWORKS_ATLAS_PX];
}

const fmtCoord = (n: number): string => {
  const rounded = Math.round(n * 1e5) / 1e5;
  return Object.is(rounded, -0) ? '0' : `${rounded}`;
};

const fmtNorm = (n: number): string => {
  const rounded = Math.round(n * 1e6) / 1e6;
  return Object.is(rounded, -0) ? '0' : `${rounded}`;
};

const fmtUv = (n: number): string => {
  const rounded = Math.round(n * 1e7) / 1e7;
  return Object.is(rounded, -0) ? '0' : `${rounded}`;
};

function sanitizeGroupName(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!clean) return 'body_core';
  return /^[a-z]/.test(clean) ? clean : `g_${clean}`;
}

type TriFace = [[number, number, number], [number, number, number], [number, number, number]];

export interface LimbSegmentSpec {
  p0: Vec3;
  p1: Vec3;
  w0: number;
  h0: number;
  w1: number;
  h1: number;
  tile: UVRect;
  upHint?: Vec3;
}

export interface MobBounds {
  min: [number, number, number];
  max: [number, number, number];
}

export type BoxFaceDir = '+z' | '-z' | '+x' | '-x' | '+y' | '-y';

/**
 * Procedural triangle mesh builder for Spacebox 0.1.6 mob bodies, articulated parts, and glow slabs.
 * Consolidates faces by named `g <snake_case>` groups and guarantees single-tile UVs per group.
 */
export class MobMeshBuilder {
  private readonly verts: Vec3[] = [];
  private readonly uvs: [number, number][] = [];
  private readonly norms: Vec3[] = [];
  private readonly vertMap = new Map<string, number>();
  private readonly uvMap = new Map<string, number>();
  private readonly normMap = new Map<string, number>();
  private readonly groupOrder: string[] = [];
  private readonly groupFaces = new Map<string, TriFace[]>();
  private readonly groupTileKey = new Map<string, string>();
  private currentGroup = 'body_core';
  private quadCounter = 0;

  setGroup(name: string): this {
    this.currentGroup = sanitizeGroupName(name);
    return this;
  }

  private resolveGroupForTile(baseGroup: string, tile: UVRect): string {
    const clean = sanitizeGroupName(baseGroup);
    const tk = `${tile[0]}_${tile[1]}`;
    const existing = this.groupTileKey.get(clean);
    if (existing === undefined) {
      this.groupTileKey.set(clean, tk);
      return clean;
    }
    if (existing === tk) return clean;
    const subName = `${clean}_t${tile[0]}_${tile[1]}`;
    if (!this.groupTileKey.has(subName)) {
      this.groupTileKey.set(subName, tk);
    }
    return subName;
  }

  private pushFace(groupName: string, face: TriFace): void {
    let list = this.groupFaces.get(groupName);
    if (!list) {
      list = [];
      this.groupFaces.set(groupName, list);
      this.groupOrder.push(groupName);
    }
    list.push(face);
  }

  private addVert(p: Vec3, groupKey: string): number {
    const k = `${groupKey}|${fmtCoord(p[0])},${fmtCoord(p[1])},${fmtCoord(p[2])}`;
    const hit = this.vertMap.get(k);
    if (hit !== undefined) return hit;
    const clean: Vec3 = [
      Math.round(p[0] * 1e5) / 1e5,
      Math.round(p[1] * 1e5) / 1e5,
      Math.round(p[2] * 1e5) / 1e5,
    ];
    this.verts.push(clean);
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

  private addNorm(raw: Vec3): number {
    const u = normalize(raw);
    const len = Math.hypot(u[0], u[1], u[2]);
    const unit: Vec3 = len > 1e-8 ? [u[0] / len, u[1] / len, u[2] / len] : [0, 1, 0];
    const k = `${fmtNorm(unit[0])},${fmtNorm(unit[1])},${fmtNorm(unit[2])}`;
    const hit = this.normMap.get(k);
    if (hit !== undefined) return hit;
    this.norms.push(unit);
    const idx = this.norms.length;
    this.normMap.set(k, idx);
    return idx;
  }

  private emitTriPx(
    groupName: string,
    a: Vec3,
    b: Vec3,
    c: Vec3,
    paPx: [number, number],
    pbPx: [number, number],
    pcPx: [number, number],
    win: UVRect,
  ): void {
    const rawN = cross(sub(b, a), sub(c, a));
    if (Math.hypot(rawN[0], rawN[1], rawN[2]) < 1e-7) return;
    const va = this.addVert(a, groupName);
    const vb = this.addVert(b, groupName);
    const vc = this.addVert(c, groupName);
    if (va === vb || vb === vc || va === vc) return;

    const signedAreaPx2 = (q0: [number, number], q1: [number, number], q2: [number, number]): number =>
      (q1[0] - q0[0]) * (q0[1] - q2[1]) - (q2[0] - q0[0]) * (q0[1] - q1[1]);

    let qA: [number, number] = [paPx[0], paPx[1]];
    let qB: [number, number] = [pbPx[0], pbPx[1]];
    let qC: [number, number] = [pcPx[0], pcPx[1]];

    if (signedAreaPx2(qA, qB, qC) < 0) {
      [qB, qC] = [qC, qB];
    }

    if (signedAreaPx2(qA, qB, qC) === 0) {
      const inWin = (x: number, y: number): boolean =>
        x >= win[0] && x <= win[2] && y >= win[1] && y <= win[3];
      const deltas: ReadonlyArray<[number, number]> = [
        [1, 0],
        [-1, 0],
        [0, -1],
        [0, 1],
        [1, -1],
        [-1, 1],
      ];
      let fixed = false;
      for (const [dx, dy] of deltas) {
        const candC: [number, number] = [qC[0] + dx, qC[1] + dy];
        if (inWin(candC[0], candC[1]) && signedAreaPx2(qA, qB, candC) > 0) {
          qC = candC;
          fixed = true;
          break;
        }
        const candB: [number, number] = [qB[0] + dx, qB[1] + dy];
        if (inWin(candB[0], candB[1]) && signedAreaPx2(qA, candB, qC) > 0) {
          qB = candB;
          fixed = true;
          break;
        }
      }
      if (!fixed) {
        qA = [win[0], win[1] + 1];
        qB = [win[0] + 1, win[1] + 1];
        qC = [win[0], win[1]];
      }
    }

    const ua = pxToUv(qA[0], qA[1]);
    const ub = pxToUv(qB[0], qB[1]);
    const uc = pxToUv(qC[0], qC[1]);
    const ta = this.addUv(ua[0], ua[1]);
    const tb = this.addUv(ub[0], ub[1]);
    const tc = this.addUv(uc[0], uc[1]);
    const ni = this.addNorm(rawN);
    this.pushFace(groupName, [[va, ta, ni], [vb, tb, ni], [vc, tc, ni]]);
  }

  /**
   * Projects a planar quad onto an orthonormal 2D tangent frame `(eU, eV)` and maps it into
   * the safe 28x28 tile window anchored to sub-panel origins (0 or 9 px) at 24 px/blk density.
   */
  private emitSingleQuad(
    groupName: string,
    pa: Vec3,
    pb: Vec3,
    pc: Vec3,
    pd: Vec3,
    win: UVRect,
    cellIdx: number,
  ): void {
    const rawN = add(cross(sub(pb, pa), sub(pc, pa)), cross(sub(pc, pa), sub(pd, pa)));
    if (Math.hypot(rawN[0], rawN[1], rawN[2]) < 1e-8) return;
    const n = normalize(rawN);

    const edge0 =
      distV(pa, pb) >= distV(pd, pc) && distV(pa, pb) > 1e-6
        ? sub(pb, pa)
        : distV(pd, pc) > 1e-6
          ? sub(pc, pd)
          : sub(pc, pa);
    const eU = normalize(sub(edge0, scaleV(n, dot(edge0, n))));
    const eV = normalize(cross(n, eU));

    const pts: readonly [Vec3, Vec3, Vec3, Vec3] = [pa, pb, pc, pd];
    const s = pts.map((p) => dot(p, eU));
    const t = pts.map((p) => dot(p, eV));
    const sMin = Math.min(s[0]!, s[1]!, s[2]!, s[3]!);
    const sMax = Math.max(s[0]!, s[1]!, s[2]!, s[3]!);
    const tMin = Math.min(t[0]!, t[1]!, t[2]!, t[3]!);
    const tMax = Math.max(t[0]!, t[1]!, t[2]!, t[3]!);

    const maxW = Math.max(1, win[2] - win[0]);
    const maxH = Math.max(1, win[3] - win[1]);
    const D = MECHWORKS_TEXEL_DENSITY;

    const wWorld = sMax - sMin;
    const hWorld = tMax - tMin;
    const wPx = clampInt(wWorld * D, 1, maxW);
    const hPx = clampInt(hWorld * D, 1, maxH);

    // Anchor at top-left or 9 px sub-panel boundary inside [win[0]..win[2]] so edges catch bevels & rivets
    const slotX = wPx <= maxW - 9 && cellIdx % 2 === 1 ? 9 : 0;
    const slotY = hPx <= maxH - 9 && (cellIdx >> 1) % 2 === 1 ? 9 : 0;

    const baseX = win[0] + Math.min(slotX, maxW - wPx);
    const pyTop = win[1] + Math.min(slotY, maxH - hPx);
    const pyBot = pyTop + hPx;

    const mapCorner = (idx: number): [number, number] => [
      wWorld > 1e-6 ? clampInt(baseX + ((s[idx]! - sMin) / wWorld) * wPx, baseX, baseX + wPx) : baseX,
      hWorld > 1e-6 ? clampInt(pyBot - ((t[idx]! - tMin) / hWorld) * hPx, pyTop, pyBot) : pyBot,
    ];

    const qa = mapCorner(0);
    const qb = mapCorner(1);
    const qc = mapCorner(2);
    const qd = mapCorner(3);

    this.emitTriPx(groupName, pa, pb, pc, qa, qb, qc, win);
    this.emitTriPx(groupName, pa, pc, pd, qa, qc, qd, win);
  }

  /**
   * Emits a CCW quad a->b->c->d under `group`, repeating tile patterns every 14 px (0.58 m)
   * across large panels so broad surfaces tile crisply instead of stretching or flat-sampling.
   */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, tile: UVRect, rot?: Rot3, group = this.currentGroup): this {
    const g = this.resolveGroupForTile(group, tile);
    const pa = rotatePoint(a, rot);
    const pb = rotatePoint(b, rot);
    const pc = rotatePoint(c, rot);
    const pd = rotatePoint(d, rot);
    const win = safeTileWindow(tile);
    const repeatW = Math.min(PANEL_REPEAT_PX, Math.max(1, win[2] - win[0]));
    const repeatH = Math.min(PANEL_REPEAT_PX, Math.max(1, win[3] - win[1]));
    const D = MECHWORKS_TEXEL_DENSITY;

    const wMax = Math.max(distV(pa, pb), distV(pd, pc));
    const hMax = Math.max(distV(pa, pd), distV(pb, pc));
    const nx = Math.max(1, Math.ceil((wMax * D - 0.5) / repeatW));
    const ny = Math.max(1, Math.ceil((hMax * D - 0.5) / repeatH));

    const qIdx = this.quadCounter++;
    if (nx === 1 && ny === 1) {
      this.emitSingleQuad(g, pa, pb, pc, pd, win, qIdx);
      return this;
    }

    const ptAt = (tx: number, ty: number): Vec3 =>
      lerpV(lerpV(pa, pb, tx), lerpV(pd, pc, tx), ty);

    for (let iy = 0; iy < ny; iy++) {
      const ty0 = iy / ny;
      const ty1 = (iy + 1) / ny;
      for (let ix = 0; ix < nx; ix++) {
        const tx0 = ix / nx;
        const tx1 = (ix + 1) / nx;
        this.emitSingleQuad(
          g,
          ptAt(tx0, ty0),
          ptAt(tx1, ty0),
          ptAt(tx1, ty1),
          ptAt(tx0, ty1),
          win,
          qIdx + ix + iy * 2,
        );
      }
    }
    return this;
  }

  /** Emits a single-tile 6-face box under `group`. */
  box(
    group: string,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    tile: UVRect,
    rot?: Rot3,
  ): this {
    const lx = Math.min(x0, x1);
    const hx = Math.max(x0, x1);
    const ly = Math.min(y0, y1);
    const hy = Math.max(y0, y1);
    const lz = Math.min(z0, z1);
    const hz = Math.max(z0, z1);
    this.quad([lx, ly, hz], [hx, ly, hz], [hx, hy, hz], [lx, hy, hz], tile, rot, group);
    this.quad([hx, ly, lz], [lx, ly, lz], [lx, hy, lz], [hx, hy, lz], tile, rot, group);
    this.quad([hx, ly, hz], [hx, ly, lz], [hx, hy, lz], [hx, hy, hz], tile, rot, group);
    this.quad([lx, ly, lz], [lx, ly, hz], [lx, hy, hz], [lx, hy, lz], tile, rot, group);
    this.quad([lx, hy, hz], [hx, hy, hz], [hx, hy, lz], [lx, hy, lz], tile, rot, group);
    this.quad([lx, ly, lz], [hx, ly, lz], [hx, ly, hz], [lx, ly, hz], tile, rot, group);
    return this;
  }

  /**
   * Emits a 3D bevelled / chamfered armor block (18 quads / 36 tris) with 45-degree edge & corner chamfers.
   * When `bevelTile` is provided, the chamfer strips emit into `${group}_bevel` for crisp metallic edge contrast.
   */
  chamferBox(
    group: string,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    bevel: number,
    tile: UVRect,
    bevelTile?: UVRect,
    rot?: Rot3,
  ): this {
    const lx = Math.min(x0, x1);
    const hx = Math.max(x0, x1);
    const ly = Math.min(y0, y1);
    const hy = Math.max(y0, y1);
    const lz = Math.min(z0, z1);
    const hz = Math.max(z0, z1);
    const b = Math.min(
      Math.max(0.004, bevel),
      (hx - lx) * 0.32,
      (hy - ly) * 0.32,
      (hz - lz) * 0.32,
    );
    if (b < 0.003) {
      return this.box(group, lx, ly, lz, hx, hy, hz, tile, rot);
    }

    const ix0 = lx + b;
    const ix1 = hx - b;
    const iy0 = ly + b;
    const iy1 = hy - b;
    const iz0 = lz + b;
    const iz1 = hz - b;
    const bt = bevelTile ?? tile;
    const bg = bevelTile ? `${group}_bevel` : group;

    // 6 main inset faces
    this.quad([ix0, iy0, hz], [ix1, iy0, hz], [ix1, iy1, hz], [ix0, iy1, hz], tile, rot, group); // +Z
    this.quad([ix1, iy0, lz], [ix0, iy0, lz], [ix0, iy1, lz], [ix1, iy1, lz], tile, rot, group); // -Z
    this.quad([hx, iy0, iz1], [hx, iy0, iz0], [hx, iy1, iz0], [hx, iy1, iz1], tile, rot, group); // +X
    this.quad([lx, iy0, iz0], [lx, iy0, iz1], [lx, iy1, iz1], [lx, iy1, iz0], tile, rot, group); // -X
    this.quad([ix0, hy, iz1], [ix1, hy, iz1], [ix1, hy, iz0], [ix0, hy, iz0], tile, rot, group); // +Y
    this.quad([ix0, ly, iz0], [ix1, ly, iz0], [ix1, ly, iz1], [ix0, ly, iz1], tile, rot, group); // -Y

    // 4 vertical 45-degree corner chamfers
    this.quad([ix1, iy0, hz], [hx, iy0, iz1], [hx, iy1, iz1], [ix1, iy1, hz], bt, rot, bg); // +Z/+X
    this.quad([hx, iy0, iz0], [ix1, iy0, lz], [ix1, iy1, lz], [hx, iy1, iz0], bt, rot, bg); // +X/-Z
    this.quad([ix0, iy0, lz], [lx, iy0, iz0], [lx, iy1, iz0], [ix0, iy1, lz], bt, rot, bg); // -Z/-X
    this.quad([lx, iy0, iz1], [ix0, iy0, hz], [ix0, iy1, hz], [lx, iy1, iz1], bt, rot, bg); // -X/+Z

    // 4 upper 45-degree edge chamfers (connecting top +Y to 4 sides + corner triangles folded into trapezoidal bevels)
    this.quad([ix0, iy1, hz], [ix1, iy1, hz], [ix1, hy, iz1], [ix0, hy, iz1], bt, rot, bg); // top/+Z
    this.quad([ix1, iy1, lz], [ix0, iy1, lz], [ix0, hy, iz0], [ix1, hy, iz0], bt, rot, bg); // top/-Z
    this.quad([hx, iy1, iz1], [hx, iy1, iz0], [ix1, hy, iz0], [ix1, hy, iz1], bt, rot, bg); // top/+X
    this.quad([lx, iy1, iz0], [lx, iy1, iz1], [ix0, hy, iz1], [ix0, hy, iz0], bt, rot, bg); // top/-X

    // 4 lower 45-degree edge chamfers
    this.quad([ix0, ly, iz1], [ix1, ly, iz1], [ix1, iy0, hz], [ix0, iy0, hz], bt, rot, bg); // bot/+Z
    this.quad([ix1, ly, iz0], [ix0, ly, iz0], [ix0, iy0, lz], [ix1, iy0, lz], bt, rot, bg); // bot/-Z
    this.quad([ix1, ly, iz1], [ix1, ly, iz0], [hx, iy0, iz0], [hx, iy0, iz1], bt, rot, bg); // bot/+X
    this.quad([ix0, ly, iz0], [ix0, ly, iz1], [lx, iy0, iz1], [lx, iy0, iz0], bt, rot, bg); // bot/-X

    // 8 corner octant triangles closed as degenerate-safe corner quads
    this.quad([ix1, iy1, hz], [hx, iy1, iz1], [ix1, hy, iz1], [ix1, hy, iz1], bt, rot, bg);
    this.quad([hx, iy1, iz0], [ix1, iy1, lz], [ix1, hy, iz0], [ix1, hy, iz0], bt, rot, bg);
    this.quad([ix0, iy1, lz], [lx, iy1, iz0], [ix0, hy, iz0], [ix0, hy, iz0], bt, rot, bg);
    this.quad([lx, iy1, iz1], [ix0, iy1, hz], [ix0, hy, iz1], [ix0, hy, iz1], bt, rot, bg);
    this.quad([hx, iy0, iz1], [ix1, iy0, hz], [ix1, ly, iz1], [ix1, ly, iz1], bt, rot, bg);
    this.quad([ix1, iy0, lz], [hx, iy0, iz0], [ix1, ly, iz0], [ix1, ly, iz0], bt, rot, bg);
    this.quad([lx, iy0, iz0], [ix0, iy0, lz], [ix0, ly, iz0], [ix0, ly, iz0], bt, rot, bg);
    this.quad([ix0, iy0, hz], [lx, iy0, iz1], [ix0, ly, iz1], [ix0, ly, iz1], bt, rot, bg);

    return this;
  }

  /**
   * Emits a raised 4-rail armored bezel framing a recessed interior panel (vent grille, recessed light, or hazard badge).
   */
  insetPanel(
    group: string,
    face: BoxFaceDir,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    surfaceCoord: number,
    frameTile: UVRect,
    innerTile: UVRect,
    rim = 0.018,
    depth = 0.016,
  ): this {
    const lu = Math.min(u0, u1);
    const hu = Math.max(u0, u1);
    const lv = Math.min(v0, v1);
    const hv = Math.max(v0, v1);
    const r = Math.min(rim, (hu - lu) * 0.28, (hv - lv) * 0.28);
    const s = face.startsWith('+') ? 1 : -1;
    const cBack = surfaceCoord;
    const cFront = surfaceCoord + s * depth;
    const cInner = surfaceCoord + s * (depth * 0.35);

    const putBox = (g: string, a0: number, b0: number, a1: number, b1: number, n0: number, n1: number, t: UVRect) => {
      const nl = Math.min(n0, n1);
      const nh = Math.max(n0, n1);
      if (face === '+z' || face === '-z') this.box(g, a0, b0, nl, a1, b1, nh, t);
      else if (face === '+x' || face === '-x') this.box(g, nl, b0, a0, nh, b1, a1, t);
      else this.box(g, a0, nl, b0, a1, nh, b1, t);
    };

    // 4 raised bezel frame bars
    putBox(`${group}_frame`, lu, hv - r, hu, hv, cBack, cFront, frameTile);
    putBox(`${group}_frame`, lu, lv, hu, lv + r, cBack, cFront, frameTile);
    putBox(`${group}_frame`, lu, lv + r, lu + r, hv - r, cBack, cFront, frameTile);
    putBox(`${group}_frame`, hu - r, lv + r, hu, hv - r, cBack, cFront, frameTile);
    // Recessed inner panel floor
    putBox(`${group}_core`, lu + r, lv + r, hu - r, hv - r, cBack, cInner, innerTile);
    return this;
  }

  /**
   * Emits a physical 3D radiator fin array (recessed dark manifold + `finCount` stacked cooling blades).
   */
  radiatorBank(
    group: string,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    finCount: number,
    axis: 'y' | 'z',
    finTile: UVRect,
    baseTile: UVRect,
  ): this {
    const lx = Math.min(x0, x1);
    const hx = Math.max(x0, x1);
    const ly = Math.min(y0, y1);
    const hy = Math.max(y0, y1);
    const lz = Math.min(z0, z1);
    const hz = Math.max(z0, z1);
    const n = Math.max(2, Math.round(finCount));

    // Inner manifold core
    this.box(
      `${group}_manifold`,
      lx + (hx - lx) * 0.14,
      ly,
      lz + (hz - lz) * 0.08,
      hx - (hx - lx) * 0.14,
      ly + (hy - ly) * 0.45,
      hz - (hz - lz) * 0.08,
      baseTile,
    );

    if (axis === 'z') {
      const span = hz - lz;
      const step = span / n;
      const thick = Math.max(0.008, step * 0.42);
      for (let i = 0; i < n; i++) {
        const cz = lz + step * (i + 0.5);
        this.box(`${group}_fins`, lx, ly + (hy - ly) * 0.15, cz - thick * 0.5, hx, hy, cz + thick * 0.5, finTile);
      }
    } else {
      const span = hy - ly;
      const step = span / n;
      const thick = Math.max(0.008, step * 0.42);
      for (let i = 0; i < n; i++) {
        const cy = ly + step * (i + 0.5);
        this.box(`${group}_fins`, lx, cy - thick * 0.5, lz, hx, cy + thick * 0.5, hz, finTile);
      }
    }
    return this;
  }

  /**
   * Emits a telescoping two-stage hydraulic piston (outer cylinder barrel + collar + inner chrome piston rod + clevis).
   */
  piston(
    group: string,
    p0: Vec3,
    p1: Vec3,
    radius: number,
    barrelTile: UVRect,
    rodTile: UVRect,
    collarTile?: UVRect,
  ): this {
    const len = distV(p0, p1);
    if (len < 1e-4) return this;
    const pSplit = lerpV(p0, p1, 0.56);
    const pCollar0 = lerpV(p0, p1, 0.50);
    const pCollar1 = lerpV(p0, p1, 0.60);
    this.frustum(`${group}_barrel`, p0, pSplit, radius, radius, 6, barrelTile);
    this.frustum(`${group}_collar`, pCollar0, pCollar1, radius * 1.24, radius * 1.24, 6, collarTile ?? barrelTile);
    this.frustum(`${group}_rod`, lerpV(p0, p1, 0.52), p1, radius * 0.6, radius * 0.6, 6, rodTile);
    const c = radius * 1.15;
    this.box(`${group}_clevis`, p0[0] - c, p0[1] - c, p0[2] - c, p0[0] + c, p0[1] + c, p0[2] + c, collarTile ?? barrelTile);
    this.box(`${group}_clevis`, p1[0] - c * 0.9, p1[1] - c * 0.9, p1[2] - c * 0.9, p1[0] + c * 0.9, p1[1] + c * 0.9, p1[2] + c * 0.9, collarTile ?? barrelTile);
    return this;
  }

  /**
   * Emits an oriented tapered rectangular beam from `p0` (width `w0`, height `h0`) to `p1` (width `w1`, height `h1`).
   */
  taperBeam(
    group: string,
    p0: Vec3,
    p1: Vec3,
    w0: number,
    h0: number,
    w1: number,
    h1: number,
    tile: UVRect,
    upHint: Vec3 = [0, 1, 0],
    caps = true,
  ): this {
    const dirRaw = sub(p1, p0);
    if (Math.hypot(dirRaw[0], dirRaw[1], dirRaw[2]) < 1e-5) return this;
    const dir = normalize(dirRaw);
    let hint = upHint;
    if (Math.abs(dot(dir, normalize(hint))) > 0.94) {
      hint = Math.abs(dir[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0];
    }
    const right = normalize(cross(hint, dir));
    const up = normalize(cross(dir, right));

    const ring = (c: Vec3, hw: number, hh: number): [Vec3, Vec3, Vec3, Vec3] => [
      add(c, add(scaleV(right, -hw), scaleV(up, -hh))),
      add(c, add(scaleV(right, hw), scaleV(up, -hh))),
      add(c, add(scaleV(right, hw), scaleV(up, hh))),
      add(c, add(scaleV(right, -hw), scaleV(up, hh))),
    ];

    const a = ring(p0, w0 * 0.5, h0 * 0.5);
    const b = ring(p1, w1 * 0.5, h1 * 0.5);

    this.quad(a[1], a[2], b[2], b[1], tile, undefined, group);
    this.quad(a[3], a[0], b[0], b[3], tile, undefined, group);
    this.quad(a[2], a[3], b[3], b[2], tile, undefined, group);
    this.quad(a[0], a[1], b[1], b[0], tile, undefined, group);

    if (caps) {
      if (w0 > 1e-4 && h0 > 1e-4) {
        this.quad(a[1], a[0], a[3], a[2], tile, undefined, group);
      }
      if (w1 > 1e-4 && h1 > 1e-4) {
        this.quad(b[0], b[1], b[2], b[3], tile, undefined, group);
      }
    }
    return this;
  }

  /**
   * Emits an oriented octagonal-bevelled beam (8 side faces + end caps) from `p0` to `p1`
   * so chunky limb housings, armor spars, and claws have chamfered edges instead of boxy 90-degree corners.
   */
  chamferBeam(
    group: string,
    p0: Vec3,
    p1: Vec3,
    w0: number,
    h0: number,
    w1: number,
    h1: number,
    tile: UVRect,
    upHint: Vec3 = [0, 1, 0],
    bevelFrac = 0.24,
  ): this {
    const dirRaw = sub(p1, p0);
    if (Math.hypot(dirRaw[0], dirRaw[1], dirRaw[2]) < 1e-5) return this;
    const dir = normalize(dirRaw);
    let hint = upHint;
    if (Math.abs(dot(dir, normalize(hint))) > 0.94) {
      hint = Math.abs(dir[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0];
    }
    const right = normalize(cross(hint, dir));
    const up = normalize(cross(dir, right));
    const k = 1 - Math.max(0.08, Math.min(0.42, bevelFrac));

    const octRing = (c: Vec3, hw: number, hh: number): Vec3[] => [
      add(c, add(scaleV(right, hw), scaleV(up, -hh * k))),
      add(c, add(scaleV(right, hw), scaleV(up, hh * k))),
      add(c, add(scaleV(right, hw * k), scaleV(up, hh))),
      add(c, add(scaleV(right, -hw * k), scaleV(up, hh))),
      add(c, add(scaleV(right, -hw), scaleV(up, hh * k))),
      add(c, add(scaleV(right, -hw), scaleV(up, -hh * k))),
      add(c, add(scaleV(right, -hw * k), scaleV(up, -hh))),
      add(c, add(scaleV(right, hw * k), scaleV(up, -hh))),
    ];

    const rA = octRing(p0, w0 * 0.5, h0 * 0.5);
    const rB = octRing(p1, w1 * 0.5, h1 * 0.5);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      this.quad(rA[i]!, rA[j]!, rB[j]!, rB[i]!, tile, undefined, group);
    }
    if (w0 > 1e-4 && h0 > 1e-4) {
      this.quad(rA[0]!, rA[7]!, rA[6]!, rA[1]!, tile, undefined, group);
      this.quad(rA[1]!, rA[6]!, rA[5]!, rA[2]!, tile, undefined, group);
      this.quad(rA[2]!, rA[5]!, rA[4]!, rA[3]!, tile, undefined, group);
    }
    if (w1 > 1e-4 && h1 > 1e-4) {
      this.quad(rB[0]!, rB[1]!, rB[6]!, rB[7]!, tile, undefined, group);
      this.quad(rB[1]!, rB[2]!, rB[5]!, rB[6]!, tile, undefined, group);
      this.quad(rB[2]!, rB[3]!, rB[4]!, rB[5]!, tile, undefined, group);
    }
    return this;
  }

  /**
   * Emits an N-sided prism / frustum cylinder between `p0` (radius `r0`) and `p1` (radius `r1`).
   */
  frustum(
    group: string,
    p0: Vec3,
    p1: Vec3,
    r0: number,
    r1: number,
    sides: number,
    tile: UVRect,
    capTile?: UVRect,
  ): this {
    const n = Math.max(4, Math.round(sides));
    const dirRaw = sub(p1, p0);
    if (Math.hypot(dirRaw[0], dirRaw[1], dirRaw[2]) < 1e-5) return this;
    const dir = normalize(dirRaw);
    const hint: Vec3 = Math.abs(dir[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0];
    const u = normalize(cross(hint, dir));
    const v = normalize(cross(dir, u));

    const pt = (c: Vec3, r: number, ang: number): Vec3 =>
      add(c, add(scaleV(u, Math.cos(ang) * r), scaleV(v, Math.sin(ang) * r)));

    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const b0 = pt(p0, r0, a0);
      const b1 = pt(p0, r0, a1);
      const t1 = pt(p1, r1, a1);
      const t0 = pt(p1, r1, a0);
      if (r0 > 1e-4 || r1 > 1e-4) {
        this.quad(b0, b1, t1, t0, tile, undefined, group);
      }
    }

    const cTile = capTile ?? tile;
    const capGroup = capTile ? `${group}_caps` : group;
    if (r0 > 1e-4) {
      for (let i = 1; i + 1 < n; i += 2) {
        const pA = pt(p0, r0, 0);
        const pB = pt(p0, r0, ((i + 2 < n ? i + 2 : i + 1) / n) * Math.PI * 2);
        const pC = pt(p0, r0, ((i + 1) / n) * Math.PI * 2);
        const pD = pt(p0, r0, (i / n) * Math.PI * 2);
        if (i + 2 < n) {
          this.quad(pA, pB, pC, pD, cTile, undefined, capGroup);
        } else {
          this.quad(pA, pC, pC, pD, cTile, undefined, capGroup);
        }
      }
    }
    if (r1 > 1e-4) {
      for (let i = 1; i + 1 < n; i += 2) {
        const pA = pt(p1, r1, 0);
        const pB = pt(p1, r1, (i / n) * Math.PI * 2);
        const pC = pt(p1, r1, ((i + 1) / n) * Math.PI * 2);
        const pD = pt(p1, r1, ((i + 2 < n ? i + 2 : i + 1) / n) * Math.PI * 2);
        if (i + 2 < n) {
          this.quad(pA, pB, pC, pD, cTile, undefined, capGroup);
        } else {
          this.quad(pA, pB, pC, pC, cTile, undefined, capGroup);
        }
      }
    }
    return this;
  }

  /** Builds a multi-segment chamfered limb with octagonal servo drums at intermediate joints. */
  jointedLimb(prefix: string, segments: readonly LimbSegmentSpec[], jointTile?: UVRect): this {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      this.chamferBeam(
        `${prefix}_seg_${i + 1}`,
        seg.p0,
        seg.p1,
        seg.w0,
        seg.h0,
        seg.w1,
        seg.h1,
        seg.tile,
        seg.upHint ?? [0, 1, 0],
      );
      if (jointTile && i < segments.length - 1) {
        const jr = Math.max(seg.w1, seg.h1, segments[i + 1]!.w0) * 0.62;
        this.frustum(
          `${prefix}_joint_${i + 1}`,
          [seg.p1[0] - jr * 0.85, seg.p1[1], seg.p1[2]],
          [seg.p1[0] + jr * 0.85, seg.p1[1], seg.p1[2]],
          jr * 0.82,
          jr * 0.82,
          8,
          jointTile,
        );
      }
    }
    return this;
  }

  /**
   * Emits a 6 mm (0.006 m) thick anti-z-fighting Glow slab in mob-origin space,
   * starting at `surfaceCoord` and protruding outward by `thickness` along `axis * sign`.
   */
  glowSlab(
    group: string,
    axis: 'x' | 'y' | 'z',
    sign: 1 | -1,
    surfaceCoord: number,
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    tile: UVRect,
    thickness = 0.006,
  ): this {
    const c0 = surfaceCoord;
    const c1 = surfaceCoord + sign * thickness;
    if (axis === 'z') {
      return this.box(group, u0, v0, Math.min(c0, c1), u1, v1, Math.max(c0, c1), tile);
    }
    if (axis === 'y') {
      return this.box(group, u0, Math.min(c0, c1), v0, u1, Math.max(c0, c1), v1, tile);
    }
    return this.box(group, Math.min(c0, c1), u0, v0, Math.max(c0, c1), u1, v1, tile);
  }

  bounds(): MobBounds {
    if (this.verts.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
    let loX = Infinity;
    let loY = Infinity;
    let loZ = Infinity;
    let hiX = -Infinity;
    let hiY = -Infinity;
    let hiZ = -Infinity;
    for (const [x, y, z] of this.verts) {
      if (x < loX) loX = x;
      if (x > hiX) hiX = x;
      if (y < loY) loY = y;
      if (y > hiY) hiY = y;
      if (z < loZ) loZ = z;
      if (z > hiZ) hiZ = z;
    }
    return { min: [loX, loY, loZ], max: [hiX, hiY, hiZ] };
  }

  triangleCount(): number {
    let total = 0;
    for (const list of this.groupFaces.values()) total += list.length;
    return total;
  }

  groupNames(): string[] {
    return [...this.groupOrder];
  }

  /** Serializes to Spacebox 0.1.6 compliant .obj (ASCII spaces, unit normals, 7-decimal UVs, named g groups). */
  toObj(objectName: string): string {
    const lines: string[] = [
      `# olekkut's MechWorks procedural mob mesh (${objectName})`,
      `o ${objectName}`,
    ];
    for (const [x, y, z] of this.verts) {
      lines.push(`v ${fmtCoord(x)} ${fmtCoord(y)} ${fmtCoord(z)}`);
    }
    for (const [u, v] of this.uvs) {
      lines.push(`vt ${fmtUv(u)} ${fmtUv(v)}`);
    }
    for (const [nx, ny, nz] of this.norms) {
      lines.push(`vn ${fmtNorm(nx)} ${fmtNorm(ny)} ${fmtNorm(nz)}`);
    }
    for (const gName of this.groupOrder) {
      const faces = this.groupFaces.get(gName);
      if (!faces || faces.length === 0) continue;
      lines.push(`g ${gName}`);
      for (const [[va, ta, na], [vb, tb, nb], [vc, tc, nc]] of faces) {
        lines.push(`f ${va}/${ta}/${na} ${vb}/${tb}/${nb} ${vc}/${tc}/${nc}`);
      }
    }
    return lines.join('\n') + '\n';
  }
}
