// Procedural volumetric .obj mesh builder for olekkut's MechWorks (128x128 UV atlas).
// Spacebox block coordinates: x, z in [-0.5, 0.5], y in [0, 1] (resting on y = 0).
// OpenGL UVs: u in [0, 1] left-to-right, v in [0, 1] bottom-to-top (row 0 = v 1, row H = v 0).

export type Vec3 = readonly [number, number, number];
/** Pixel rectangle [x0, y0, x1, y1] in top-down 128x128 coordinates (already gutter-safe). */
export type UVRect = readonly [number, number, number, number];

export interface BoxTiles {
  all?: UVRect;
  top?: UVRect;
  bottom?: UVRect;
  front?: UVRect; // +Z
  back?: UVRect;  // -Z
  right?: UVRect; // +X
  left?: UVRect;  // -X
  fit?: boolean;  // true = map full tile bounds regardless of face dimensions
}

export interface Rot3 {
  rx?: number;
  ry?: number;
  rz?: number;
  ox?: number;
  oy?: number;
  oz?: number;
}

const ATLAS_PX = 128;
const UV_PAD = 1.25; // Safe margin inside each 32x32 cell to avoid mipmap/filter bleed.

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scaleV = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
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

/**
 * Returns OpenGL UV bounds [u0, v0, u1, v1] for a tile, cropped symmetrically when
 * physW/physH < 1.0 so thin struts and narrow plates retain 1:1 square texel density.
 */
function uvBounds(rect: UVRect, physW = 1, physH = 1, fit = false): [number, number, number, number] {
  const fullU0 = (rect[0] + UV_PAD) / ATLAS_PX;
  const fullU1 = (rect[2] - UV_PAD) / ATLAS_PX;
  const fullV0 = 1 - (rect[3] - UV_PAD) / ATLAS_PX;
  const fullV1 = 1 - (rect[1] + UV_PAD) / ATLAS_PX;
  if (fit) return [fullU0, fullV0, fullU1, fullV1];

  const fw = Math.max(0.08, Math.min(1.0, physW));
  const fh = Math.max(0.08, Math.min(1.0, physH));
  const mu = (fullU0 + fullU1) * 0.5, hu = (fullU1 - fullU0) * 0.5 * fw;
  const mv = (fullV0 + fullV1) * 0.5, hv = (fullV1 - fullV0) * 0.5 * fh;
  return [mu - hu, mv - hv, mu + hu, mv + hv];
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

  /** Tile reference considered translucent so its faces sort after all opaque parts. */
  private glassTileKey = '';

  setGlassTile(rect: UVRect): void {
    this.glassTileKey = rect.join(',');
  }

  private isGlass(rect: UVRect): boolean {
    return this.glassTileKey !== '' && rect.join(',') === this.glassTileKey;
  }

  private addVert(p: Vec3): number {
    const c = clampCell(p);
    const k = `${fmt(c[0])},${fmt(c[1])},${fmt(c[2])}`;
    const hit = this.vertMap.get(k);
    if (hit !== undefined) return hit;
    this.verts.push(c);
    const idx = this.verts.length;
    this.vertMap.set(k, idx);
    return idx;
  }

  private addUv(u: number, v: number): number {
    const cu = Math.max(0, Math.min(1, u));
    const cv = Math.max(0, Math.min(1, v));
    const k = `${fmt(cu)},${fmt(cv)}`;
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
  tri(a: Vec3, b: Vec3, c: Vec3, ua: [number, number], ub: [number, number], uc: [number, number], glass = false): void {
    const rawN = cross(sub(b, a), sub(c, a));
    if (Math.hypot(rawN[0], rawN[1], rawN[2]) < 1e-7) return;
    const va = this.addVert(a), vb = this.addVert(b), vc = this.addVert(c);
    if (va === vb || vb === vc || va === vc) return;
    const ta = this.addUv(ua[0], ua[1]), tb = this.addUv(ub[0], ub[1]), tc = this.addUv(uc[0], uc[1]);
    const ni = this.addNorm(rawN);
    const face: TriFace = [[va, ta, ni], [vb, tb, ni], [vc, tc, ni]];
    if (glass) this.glassFaces.push(face);
    else this.opaqueFaces.push(face);
  }

  /** Emits a CCW quad a->b->c->d (Viewed from front: a BL, b BR, c TR, d TL). */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, tile: UVRect, rot?: Rot3, fit = false): void {
    const pa = rotatePoint(a, rot), pb = rotatePoint(b, rot);
    const pc = rotatePoint(c, rot), pd = rotatePoint(d, rot);
    const physW = Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
    const physH = Math.hypot(pd[0] - pa[0], pd[1] - pa[1], pd[2] - pa[2]);
    const isG = this.isGlass(tile);
    const [u0, v0, u1, v1] = uvBounds(tile, physW, physH, fit || isG);
    this.tri(pa, pb, pc, [u0, v0], [u1, v0], [u1, v1], isG);
    this.tri(pa, pc, pd, [u0, v0], [u1, v1], [u0, v1], isG);
  }

  /** Axis-aligned box centered at (cx, cy, cz) with size (sx, sy, sz). */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, tiles: UVRect | BoxTiles, rot?: Rot3): void {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const isRect = Array.isArray(tiles);
    const t: BoxTiles = isRect ? { all: tiles as UVRect } : (tiles as BoxTiles);
    const fallback = t.all ?? t.front ?? t.top ?? ([0, 0, 32, 32] as const);
    const fitAll = t.fit === true;
    const pivot: Rot3 | undefined = rot ? { ...rot, ox: rot.ox ?? cx, oy: rot.oy ?? cy, oz: rot.oz ?? cz } : undefined;

    const p000: Vec3 = [cx - hx, cy - hy, cz - hz];
    const p100: Vec3 = [cx + hx, cy - hy, cz - hz];
    const p110: Vec3 = [cx + hx, cy + hy, cz - hz];
    const p010: Vec3 = [cx - hx, cy + hy, cz - hz];
    const p001: Vec3 = [cx - hx, cy - hy, cz + hz];
    const p101: Vec3 = [cx + hx, cy - hy, cz + hz];
    const p111: Vec3 = [cx + hx, cy + hy, cz + hz];
    const p011: Vec3 = [cx - hx, cy + hy, cz + hz];

    const fTile = t.front ?? fallback;
    const bTile = t.back ?? fallback;
    const rTile = t.right ?? fallback;
    const lTile = t.left ?? fallback;
    const tTile = t.top ?? fallback;
    const dTile = t.bottom ?? fallback;

    this.quad(p001, p101, p111, p011, fTile, pivot, fitAll || Boolean(t.front && t.front !== t.all));
    this.quad(p100, p000, p010, p110, bTile, pivot, fitAll || Boolean(t.back && t.back !== t.all));
    this.quad(p101, p100, p110, p111, rTile, pivot, fitAll || Boolean(t.right && t.right !== t.all));
    this.quad(p000, p001, p011, p010, lTile, pivot, fitAll || Boolean(t.left && t.left !== t.all));
    this.quad(p011, p111, p110, p010, tTile, pivot, fitAll || Boolean(t.top && t.top !== t.all));
    this.quad(p000, p100, p101, p001, dTile, pivot, fitAll || Boolean(t.bottom && t.bottom !== t.all));
  }

  /** Solid structural rectangular beam connecting exact 3D points `a` and `b` with zero floating gaps. */
  strut(a: Vec3, b: Vec3, width: number, depth: number, tile: UVRect): void {
    const diff = sub(b, a);
    const len = Math.hypot(diff[0], diff[1], diff[2]);
    if (len < 1e-5) return;
    const dir = normalize(diff);
    const upHint: Vec3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const right = normalize(cross(dir, upHint));
    const up = normalize(cross(right, dir)); // right x dir = up -> right x up = -dir; ensure (right, up, dir)
    const hw = width * 0.5, hd = depth * 0.5;

    const pt = (p: Vec3, sx: number, sy: number): Vec3 =>
      add(p, add(scaleV(right, sx), scaleV(up, sy)));

    const a0 = pt(a, -hw, -hd), a1 = pt(a, hw, -hd), a2 = pt(a, hw, hd), a3 = pt(a, -hw, hd);
    const b0 = pt(b, -hw, -hd), b1 = pt(b, hw, -hd), b2 = pt(b, hw, hd), b3 = pt(b, -hw, hd);

    // Compute exact outward winding from (a -> b along dir, right, up where right x up = dir):
    // Actually check: cross(dir, upHint) = right, cross(right, dir) = up -> (right, up, dir):
    // right x up = dir? wait: let dir = +Z, upHint = +Y -> dir x upHint = Z x Y = -X = right!
    // (-X) x (+Z) = +Y = up! Now (-X) x (+Y) = -Z (OPPOSITE dir) -> fix sign of right:
    // Use right = normalize(cross(upHint, dir)) so right x up = +dir!
    const rFix = normalize(cross(upHint, dir));
    const uFix = normalize(cross(dir, rFix)); // (rFix, uFix, dir) is strictly right-handed: rFix x uFix = +dir!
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
    void a0; void a1; void a2; void a3; void b0; void b1; void b2; void b3;
  }

  /** Rectangular frustum (hopper, console pedestal, sloped cowl) from y0 to y0+h. */
  frustum(
    cx: number, y0: number, cz: number,
    hx0: number, hz0: number, hx1: number, hz1: number, h: number,
    sideTile: UVRect, capTop?: UVRect, capBot?: UVRect, rot?: Rot3,
  ): void {
    const y1 = y0 + h;
    const pivot: Rot3 | undefined = rot ? { ...rot, ox: rot.ox ?? cx, oy: rot.oy ?? (y0 + h * 0.5), oz: rot.oz ?? cz } : undefined;
    const b0: Vec3 = [cx - hx0, y0, cz + hz0], b1: Vec3 = [cx + hx0, y0, cz + hz0];
    const b2: Vec3 = [cx + hx0, y0, cz - hz0], b3: Vec3 = [cx - hx0, y0, cz - hz0];
    const t0: Vec3 = [cx - hx1, y1, cz + hz1], t1: Vec3 = [cx + hx1, y1, cz + hz1];
    const t2: Vec3 = [cx + hx1, y1, cz - hz1], t3: Vec3 = [cx - hx1, y1, cz - hz1];

    this.quad(b0, b1, t1, t0, sideTile, pivot);
    this.quad(b1, b2, t2, t1, sideTile, pivot);
    this.quad(b2, b3, t3, t2, sideTile, pivot);
    this.quad(b3, b0, t0, t3, sideTile, pivot);
    if (capTop) this.quad(t0, t1, t2, t3, capTop, pivot);
    if (capBot) this.quad(b3, b2, b1, b0, capBot, pivot);
  }

  /** True thick-walled hollow rectangular hopper chute with inward lining & solid top/bottom rims. */
  hollowFrustum(
    cx: number, y0: number, cz: number,
    hx0: number, hz0: number, hx1: number, hz1: number, h: number, wall: number,
    outerTile: UVRect, innerTile: UVRect, rimTile: UVRect,
  ): void {
    const y1 = y0 + h;
    const ob = [[cx - hx0, y0, cz + hz0], [cx + hx0, y0, cz + hz0], [cx + hx0, y0, cz - hz0], [cx - hx0, y0, cz - hz0]] as Vec3[];
    const ot = [[cx - hx1, y1, cz + hz1], [cx + hx1, y1, cz + hz1], [cx + hx1, y1, cz - hz1], [cx - hx1, y1, cz - hz1]] as Vec3[];
    const ix0 = Math.max(0.02, hx0 - wall), iz0 = Math.max(0.02, hz0 - wall);
    const ix1 = Math.max(0.02, hx1 - wall), iz1 = Math.max(0.02, hz1 - wall);
    const ib = [[cx - ix0, y0, cz + iz0], [cx + ix0, y0, cz + iz0], [cx + ix0, y0, cz - iz0], [cx - ix0, y0, cz - iz0]] as Vec3[];
    const it = [[cx - ix1, y1, cz + iz1], [cx + ix1, y1, cz + iz1], [cx + ix1, y1, cz - iz1], [cx - ix1, y1, cz - iz1]] as Vec3[];

    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      this.quad(ob[i]!, ob[n]!, ot[n]!, ot[i]!, outerTile);
      this.quad(ib[n]!, ib[i]!, it[i]!, it[n]!, innerTile);
      this.quad(it[i]!, ot[i]!, ot[n]!, it[n]!, rimTile);
      this.quad(ob[i]!, ib[i]!, ib[n]!, ob[n]!, rimTile);
    }
  }

  /** Cylinder or frustum-cone along `axis` with guaranteed outward normals across all 3 axes. */
  cylinder(
    cx: number, cy: number, cz: number,
    r0: number, r1: number, len: number, segs: number,
    sideTile: UVRect, capTile?: UVRect, axis: 'y' | 'x' | 'z' = 'y', phase = 0, rot?: Rot3, fitSide = false,
  ): void {
    const half = len * 0.5;
    const { u: bu, v: bv, d: bd } = axisBasis(axis);
    const isG = this.isGlass(sideTile);
    const [u0, v0, u1, v1] = uvBounds(sideTile, 1, Math.min(1, len), fitSide || isG);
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

    for (let i = 0; i < segs; i++) {
      const a0 = phase + (i / segs) * Math.PI * 2;
      const a1 = phase + ((i + 1) / segs) * Math.PI * 2;
      const su0 = u0 + (i / segs) * (u1 - u0);
      const su1 = u0 + ((i + 1) / segs) * (u1 - u0);
      const p0 = ringPt(a0, r0, -half), p1 = ringPt(a1, r0, -half);
      const p2 = ringPt(a1, r1, half), p3 = ringPt(a0, r1, half);
      this.tri(p0, p1, p2, [su0, v0], [su1, v0], [su1, v1], isG);
      this.tri(p0, p2, p3, [su0, v0], [su1, v1], [su0, v1], isG);
    }

    if (capTile) {
      const capGlass = this.isGlass(capTile);
      const rMax = Math.max(r0, r1);
      const [cu0, cv0, cu1, cv1] = uvBounds(capTile, rMax * 2, rMax * 2, capGlass);
      const cuM = (cu0 + cu1) * 0.5, cvM = (cv0 + cv1) * 0.5;
      const crU = (cu1 - cu0) * 0.48, crV = (cv1 - cv0) * 0.48;
      const cBot = rotatePoint(add(center, scaleV(bd, -half)), pivot);
      const cTop = rotatePoint(add(center, scaleV(bd, half)), pivot);

      for (let i = 0; i < segs; i++) {
        const a0 = phase + (i / segs) * Math.PI * 2;
        const a1 = phase + ((i + 1) / segs) * Math.PI * 2;
        const t0u = cuM + Math.cos(a0) * crU, t0v = cvM + Math.sin(a0) * crV;
        const t1u = cuM + Math.cos(a1) * crU, t1v = cvM + Math.sin(a1) * crV;
        if (r1 > 1e-5) this.tri(cTop, ringPt(a0, r1, half), ringPt(a1, r1, half), [cuM, cvM], [t0u, t0v], [t1u, t1v], capGlass);
        if (r0 > 1e-5) this.tri(cBot, ringPt(a1, r0, -half), ringPt(a0, r0, -half), [cuM, cvM], [t1u, t1v], [t0u, t0v], capGlass);
      }
    }
  }

  /**
   * True hollow cylindrical collar / fan shroud / gimbal ring / nozzle wall with guaranteed
   * outward-facing outer/inner/rim normals across all 3 axes and planar rim UVs (zero pie-stretch).
   */
  hollowRing(
    cx: number, cy: number, cz: number,
    rOut: number, rIn: number, depth: number, segs: number,
    outerTile: UVRect, innerTile: UVRect = outerTile, capTile: UVRect = outerTile,
    axis: 'y' | 'x' | 'z' = 'y', rot?: Rot3, rOut2 = rOut, rIn2 = rIn, phase = 0,
  ): void {
    const half = depth * 0.5;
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

    const outG = this.isGlass(outerTile), inG = this.isGlass(innerTile), capG = this.isGlass(capTile);
    const [ou0, ov0, ou1, ov1] = uvBounds(outerTile, Math.min(1, rOut * 4), Math.min(1, depth), outG);
    const [iu0, iv0, iu1, iv1] = uvBounds(innerTile, Math.min(1, rIn * 4), Math.min(1, depth), inG);
    const [cu0, cv0, cu1, cv1] = uvBounds(capTile, Math.min(1, rOut * 2), Math.min(1, rOut * 2), capG);
    const cMidU = (cu0 + cu1) * 0.5, cMidV = (cv0 + cv1) * 0.5;
    const cRadU = (cu1 - cu0) * 0.48, cRadV = (cv1 - cv0) * 0.48;

    const rimUv = (ang: number, rNorm: number): [number, number] => [
      cMidU + Math.cos(ang) * rNorm * cRadU,
      cMidV + Math.sin(ang) * rNorm * cRadV,
    ];
    const maxRim = Math.max(rOut, rOut2, 1e-4);

    for (let i = 0; i < segs; i++) {
      const a0 = phase + (i / segs) * Math.PI * 2;
      const a1 = phase + ((i + 1) / segs) * Math.PI * 2;
      const uA = ou0 + (i / segs) * (ou1 - ou0), uB = ou0 + ((i + 1) / segs) * (ou1 - ou0);
      const iuA = iu0 + (i / segs) * (iu1 - iu0), iuB = iu0 + ((i + 1) / segs) * (iu1 - iu0);

      const ob0 = ringPt(a0, rOut, -half), ob1 = ringPt(a1, rOut, -half);
      const ot0 = ringPt(a0, rOut2, half), ot1 = ringPt(a1, rOut2, half);
      const ib0 = ringPt(a0, rIn, -half), ib1 = ringPt(a1, rIn, -half);
      const it0 = ringPt(a0, rIn2, half), it1 = ringPt(a1, rIn2, half);

      // Outer wall (outward)
      this.tri(ob0, ob1, ot1, [uA, ov0], [uB, ov0], [uB, ov1], outG);
      this.tri(ob0, ot1, ot0, [uA, ov0], [uB, ov1], [uA, ov1], outG);
      // Inner bore wall (inward toward hole axis)
      this.tri(ib1, ib0, it0, [iuB, iv0], [iuA, iv0], [iuA, iv1], inG);
      this.tri(ib1, it0, it1, [iuB, iv0], [iuA, iv1], [iuB, iv1], inG);
      // +D rim (planar UVs!)
      const ut0i = rimUv(a0, rIn2 / maxRim), ut1i = rimUv(a1, rIn2 / maxRim);
      const ut0o = rimUv(a0, rOut2 / maxRim), ut1o = rimUv(a1, rOut2 / maxRim);
      this.tri(it0, ot0, ot1, ut0i, ut0o, ut1o, capG);
      this.tri(it0, ot1, it1, ut0i, ut1o, ut1i, capG);
      // -D rim (planar UVs!)
      const ub0i = rimUv(a0, rIn / maxRim), ub1i = rimUv(a1, rIn / maxRim);
      const ub0o = rimUv(a0, rOut / maxRim), ub1o = rimUv(a1, rOut / maxRim);
      this.tri(ob0, ib0, ib1, ub0o, ub0i, ub1i, capG);
      this.tri(ob0, ib1, ob1, ub0o, ub1i, ub1o, capG);
    }
  }

  /**
   * Swept circular pipe with multi-step rounded elbow fillets (never pinches at corners) and
   * solid capped ends + optional end collar flanges.
   */
  pipePath(pts: readonly Vec3[], radius: number, segs: number, tile: UVRect, flangeTile?: UVRect): void {
    if (pts.length < 2) return;
    // Subdivide sharp corners into smooth 3-point curved fillets so cross-sections stay circular!
    const smooth: Vec3[] = [pts[0]!];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1]!, cur = pts[i]!, next = pts[i + 1]!;
      const dIn = sub(cur, prev), dOut = sub(next, cur);
      const lenIn = Math.hypot(dIn[0], dIn[1], dIn[2]);
      const lenOut = Math.hypot(dOut[0], dOut[1], dOut[2]);
      const rBend = Math.min(lenIn, lenOut) * 0.36;
      // Avoid tight elbow folding when segment stubs are shorter than the pipe diameter.
      if (rBend > Math.max(0.015, radius * 1.15)) {
        const uIn = normalize(dIn), uOut = normalize(dOut);
        const pEnter = sub(cur, scaleV(uIn, rBend));
        const pExit = add(cur, scaleV(uOut, rBend));
        const pMid = add(scaleV(pEnter, 0.25), add(scaleV(cur, 0.5), scaleV(pExit, 0.25)));
        smooth.push(pEnter, pMid, pExit);
      } else {
        smooth.push(cur);
      }
    }
    smooth.push(pts[pts.length - 1]!);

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
      // Parallel-transport (frameU, frameV) cleanly onto normal plane of d (zero torsion!)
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

    const [u0, v0, u1, v1] = uvBounds(tile, radius * 6, 0.35);
    for (let i = 0; i < rings.length - 1; i++) {
      const rA = rings[i]!, rB = rings[i + 1]!;
      for (let j = 0; j < segs; j++) {
        const jn = (j + 1) % segs;
        const uA = u0 + (j / segs) * (u1 - u0), uB = u0 + ((j + 1) / segs) * (u1 - u0);
        this.tri(rA[j]!, rA[jn]!, rB[jn]!, [uA, v0], [uB, v0], [uB, v1]);
        this.tri(rA[j]!, rB[jn]!, rB[j]!, [uA, v0], [uB, v1], [uA, v1]);
      }
    }

    // Solid watertight end caps (never open pipe holes!)
    const startR = rings[0]!, endR = rings[rings.length - 1]!;
    const pStart = smooth[0]!, pEnd = smooth[smooth.length - 1]!;
    for (let j = 0; j < segs; j++) {
      const jn = (j + 1) % segs;
      this.tri(pStart, startR[jn]!, startR[j]!, [u0, v0], [u1, v0], [u1, v1]);
      this.tri(pEnd, endR[j]!, endR[jn]!, [u0, v0], [u1, v0], [u1, v1]);
    }

    if (flangeTile) {
      const endAxis = (d: Vec3): 'x' | 'y' | 'z' =>
        Math.abs(d[0]) > 0.7 ? 'x' : Math.abs(d[1]) > 0.7 ? 'y' : 'z';
      const p0 = pts[0]!, pn = pts[pts.length - 1]!;
      this.cylinder(p0[0], p0[1], p0[2], radius * 1.42, radius * 1.42, radius * 0.85, segs + 4, flangeTile, flangeTile, endAxis(tangents[0]!));
      this.cylinder(pn[0], pn[1], pn[2], radius * 1.42, radius * 1.42, radius * 0.85, segs + 4, flangeTile, flangeTile, endAxis(tangents[tangents.length - 1]!));
    }
  }

  /** Open 12-strut exoskeleton frame cage with proud non-coplanar corner collar blocks. */
  cage(
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
    thick: number, frameTile: UVRect, collarTile?: UVRect,
  ): void {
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
      const cSize = thick + 0.024;
      for (const xPos of [minX + ht, maxX - ht]) {
        for (const zPos of [minZ + ht, maxZ - ht]) {
          this.box(xPos, minY + thick * 1.75, zPos, cSize, thick * 0.85, cSize, collarTile);
          this.box(xPos, maxY - thick * 1.75, zPos, cSize, thick * 0.85, cSize, collarTile);
        }
      }
    }
  }

  /** Concave parabolic faceted radar dish opening along local +Z, solid thick rim & back. */
  parabolicDish(cx: number, cy: number, cz: number, radius: number, depth: number, segs: number, dishTile: UVRect, backTile: UVRect, rot?: Rot3): void {
    const pivot: Rot3 | undefined = rot ? { ...rot, ox: rot.ox ?? cx, oy: rot.oy ?? cy, oz: rot.oz ?? cz } : undefined;
    const thick = 0.045;
    const rMid = radius * 0.56, dMid = depth * 0.34;
    const cFront = rotatePoint([cx, cy, cz], pivot);
    const cBack = rotatePoint([cx, cy, cz - thick], pivot);
    const [du0, dv0, du1, dv1] = uvBounds(dishTile, radius * 2, radius * 2);
    const [bu0, bv0, bu1, bv1] = uvBounds(backTile, radius * 2, radius * 2);
    const dmu = (du0 + du1) * 0.5, dmv = (dv0 + dv1) * 0.5, dru = (du1 - du0) * 0.45, drv = (dv1 - dv0) * 0.45;
    const bmu = (bu0 + bu1) * 0.5, bmv = (bv0 + bv1) * 0.5, bru = (bu1 - bu0) * 0.45, brv = (bv1 - bv0) * 0.45;

    const ring = (r: number, zOff: number, i: number): Vec3 => {
      const a = (i / segs) * Math.PI * 2;
      return rotatePoint([cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz + zOff], pivot);
    };

    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const m0 = ring(rMid, dMid, i), m1 = ring(rMid, dMid, i + 1);
      const o0 = ring(radius, depth, i), o1 = ring(radius, depth, i + 1);
      const om0 = ring(radius, depth - thick, i), om1 = ring(radius, depth - thick, i + 1);
      const mm0 = ring(rMid, dMid - thick, i), mm1 = ring(rMid, dMid - thick, i + 1);

      const udM0: [number, number] = [dmu + Math.cos(a0) * dru * 0.56, dmv + Math.sin(a0) * drv * 0.56];
      const udM1: [number, number] = [dmu + Math.cos(a1) * dru * 0.56, dmv + Math.sin(a1) * drv * 0.56];
      const udO0: [number, number] = [dmu + Math.cos(a0) * dru, dmv + Math.sin(a0) * drv];
      const udO1: [number, number] = [dmu + Math.cos(a1) * dru, dmv + Math.sin(a1) * drv];

      const ubM0: [number, number] = [bmu + Math.cos(a0) * bru * 0.56, bmv + Math.sin(a0) * brv * 0.56];
      const ubM1: [number, number] = [bmu + Math.cos(a1) * bru * 0.56, bmv + Math.sin(a1) * brv * 0.56];
      const ubO0: [number, number] = [bmu + Math.cos(a0) * bru, bmv + Math.sin(a0) * brv];
      const ubO1: [number, number] = [bmu + Math.cos(a1) * bru, bmv + Math.sin(a1) * brv];

      // Front concave dish faces (+Z)
      this.tri(cFront, m0, m1, [dmu, dmv], udM0, udM1);
      this.tri(m0, o0, o1, udM0, udO0, udO1);
      this.tri(m0, o1, m1, udM0, udO1, udM1);
      // Back convex shell (-Z)
      this.tri(cBack, mm1, mm0, [bmu, bmv], ubM1, ubM0);
      this.tri(mm1, om1, om0, ubM1, ubO1, ubO0);
      this.tri(mm1, om0, mm0, ubM1, ubO0, ubM0);
      // Solid outer bevel rim connecting front & back rims
      this.tri(o0, om0, om1, ubO0, ubM0, ubM1);
      this.tri(o0, om1, o1, ubO0, ubM1, ubO1);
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
    for (const vt of this.uvs) out.push(`vt ${fmt(vt[0])} ${fmt(vt[1])}`);
    for (const vn of this.norms) out.push(`vn ${fmt(vn[0])} ${fmt(vn[1])} ${fmt(vn[2])}`);
    // Always write opaque faces before translucent glass faces so depth-tested interiors show cleanly.
    for (const [a, b, c] of [...this.opaqueFaces, ...this.glassFaces]) {
      out.push(`f ${a[0]}/${a[1]}/${a[2]} ${b[0]}/${b[1]}/${b[2]} ${c[0]}/${c[1]}/${c[2]}`);
    }
    return out.join('\n') + '\n';
  }
}
