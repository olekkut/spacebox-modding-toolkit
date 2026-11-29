// Asteroid voxel generation that matches the game's GameSet editor preview: the same shape (lobes, craters, bite,
// warp, roughness), layers, worm tunnels, cavities, floating-block removal and ore veins, chunk by chunk, with
// 32-bit float steps so a given asteroid type, radius and seed gives the same blocks the editor shows.
// Pure logic: no DOM, no Three.js.

import { DotNetRandom } from './asteroid-shape';
import { openSimplex2D, openSimplex3D } from './fast-noise-simplex';

const f = Math.fround;
const F_PI = f(Math.PI);
const F_TWO_PI = f(F_PI * 2);
const F_HALF_PI = f(F_PI / 2);
const CHUNK = 32;
const PAD = 34;
const PAD2 = PAD * PAD;
const PAD3 = PAD2 * PAD;

// ---------------------------------------------------------------------------------------------------------------
// Settings (asteroid JSON with the game's defaults and clamping)
// ---------------------------------------------------------------------------------------------------------------

/** The asteroid JSON as stored in a GameSet (`Generation/Asteroids/*.json`); every field is optional. */
export interface AsteroidVoxelJson {
  Id?: string;
  MinRadius?: number;
  MaxRadius?: number;
  DensityThreshold?: number;
  NoiseOctaves?: number;
  NoiseScale?: number;
  HasCavities?: boolean;
  HasOreDeposits?: boolean;
  UsePerlinWorms?: boolean;
  HollowCorePercent?: number;
  WormSettings?: Record<string, unknown> | null;
  Cavities?: Record<string, unknown> | null;
  Shape?: Record<string, unknown> | null;
  Layers?: Array<Record<string, unknown>> | null;
  [key: string]: unknown;
}

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

interface VeinSpec { block: number; chance: number; min: number; max: number; nearVoid: boolean; minDepth: number; maxDepth: number; distMin: number; nearCavesOnly: boolean }
interface LayerSpec { fill: number; ratio: number; veins: VeinSpec[] }
interface WormSpec { minCount: number; maxCount: number; diameter: number; maxDistance: number; deviation: number; step: number }
interface CavitySpec { minCount: number; maxCount: number; minRadius: number; maxRadius: number }

class Palette {
  readonly names: string[] = [''];
  private readonly index = new Map<string, number>();
  constructor(private readonly resolve: (id: string) => string | null) {}
  id(raw: unknown): number {
    const name = this.resolve(typeof raw === 'string' ? raw : 'default');
    if (!name) return 0;
    let i = this.index.get(name);
    if (i === undefined) { i = this.names.length; this.names.push(name); this.index.set(name, i); }
    return i;
  }
}

/** Default block resolver: `void`/`air` are empty, ids without a namespace get `default:`. */
export function defaultAsteroidBlockResolver(id: string): string | null {
  const t = id.trim().toLowerCase();
  const local = t.includes(':') ? t.slice(t.indexOf(':') + 1) : t;
  if (!local || local === 'void' || local === 'air') return null;
  return t.includes(':') ? t : `default:${t}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Float vector helpers
// ---------------------------------------------------------------------------------------------------------------

type V3 = [number, number, number];
const len3 = (x: number, y: number, z: number): number => f(Math.sqrt(f(f(f(x * x) + f(y * y)) + f(z * z))));
const dot3 = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): number => f(f(f(ax * bx) + f(ay * by)) + f(az * bz));
const lerpF = (a: number, b: number, t: number): number => f(a + f(t * f(b - a)));
/** C# `MathF.Round` (round half to even). */
const roundEven = (v: number): number => {
  const r = Math.round(v);
  return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
};

// ---------------------------------------------------------------------------------------------------------------
// Signed distance pieces
// ---------------------------------------------------------------------------------------------------------------

function sdEllipsoid(px: number, py: number, pz: number, c: V3, r: V3): number {
  const dx = f(px - c[0]), dy = f(py - c[1]), dz = f(pz - c[2]);
  const k0 = len3(f(dx / r[0]), f(dy / r[1]), f(dz / r[2]));
  if (k0 < f(1e-5)) return -Math.min(r[0], Math.min(r[1], r[2]));
  const k1 = len3(f(dx / f(r[0] * r[0])), f(dy / f(r[1] * r[1])), f(dz / f(r[2] * r[2])));
  return f(f(k0 * f(k0 - 1)) / k1);
}

function sdTorus(px: number, py: number, pz: number, major: number, tube: number): number {
  const q = f(f(Math.sqrt(f(f(px * px) + f(pz * pz)))) - major);
  return f(f(Math.sqrt(f(f(q * q) + f(py * py)))) - tube);
}

function sdCapsule(px: number, py: number, pz: number, a: V3, b: V3, radius: number): number {
  const pax = f(px - a[0]), pay = f(py - a[1]), paz = f(pz - a[2]);
  const bax = f(b[0] - a[0]), bay = f(b[1] - a[1]), baz = f(b[2] - a[2]);
  const h = clamp(f(dot3(pax, pay, paz, bax, bay, baz) / dot3(bax, bay, baz, bax, bay, baz)), 0, 1);
  return f(len3(f(pax - f(bax * h)), f(pay - f(bay * h)), f(paz - f(baz * h))) - radius);
}

function sdCone(px: number, py: number, pz: number, axis: V3, halfAngle: number): number {
  const l = len3(px, py, pz);
  if (l < f(1e-5)) return 0;
  const a = f(Math.acos(clamp(dot3(f(px / l), f(py / l), f(pz / l), axis[0], axis[1], axis[2]), -1, 1)));
  const d = f(a - halfAngle);
  return d >= F_HALF_PI ? l : f(l * f(Math.sin(d)));
}

function smoothUnion(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = clamp(f(0.5 + f(f(0.5 * f(b - a)) / k)), 0, 1);
  return f(lerpF(b, a, h) - f(f(k * h) * f(1 - h)));
}

function smoothSubtract(shape: number, cutter: number, k: number): number {
  if (k <= 0) return Math.max(shape, -cutter);
  const h = clamp(f(0.5 - f(f(0.5 * f(shape + cutter)) / k)), 0, 1);
  return f(lerpF(shape, -cutter, h) + f(f(k * h) * f(1 - h)));
}

// ---------------------------------------------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------------------------------------------

type PartKind = 'ellipsoid' | 'capsule' | 'torus';
interface Part { kind: PartKind; a: V3; b: V3; radius: number; smoothing: number }
interface Cut { cone: boolean; center: V3; axis: V3; size: number; smoothing: number }

const sub = (o: Record<string, unknown> | null, key: string): Record<string, unknown> | null => obj(o?.[key]);

export type AsteroidVoxelShapeKind = 'Blob' | 'Double' | 'Torus';

/** The editor's procedural asteroid shape for one seed (signed distance in units of the radius). */
export class AsteroidVoxelShape {
  readonly kind: AsteroidVoxelShapeKind;
  readonly roughness: number;
  readonly removeFloatingBlocks: boolean;
  hasBite = false;
  craterCount = 0;
  lobeCount = 0;
  private readonly parts: Part[] = [];
  private readonly cuts: Cut[] = [];
  private readonly inv: [number, number, number, number];
  private readonly warpSeed: number;
  private readonly warp: number;
  private readonly maxInside: number;

  constructor(settings: Record<string, unknown> | null, seed: number) {
    const s = settings ?? {};
    const r = new DotNetRandom((seed ^ 0x3c6ef372) | 0);
    this.warp = clamp(f(num(s.Warp, 0.25)), 0, f(0.6));
    this.roughness = clamp(f(num(s.Roughness, 0.3)), 0, 1);
    this.removeFloatingBlocks = bool(s.RemoveFloatingBlocks, true);

    // Random rotation, inverted.
    const u = f(r.nextDouble());
    const a1 = f(f(r.nextDouble()) * F_TWO_PI);
    const a2 = f(f(r.nextDouble()) * F_TWO_PI);
    const s1 = f(Math.sqrt(f(1 - u)));
    const s2 = f(Math.sqrt(u));
    const qx = f(s1 * f(Math.sin(a1))), qy = f(s1 * f(Math.cos(a1))), qz = f(s2 * f(Math.sin(a2))), qw = f(s2 * f(Math.cos(a2)));
    const lsq = f(f(qw * qw) + f(f(f(qx * qx) + f(qy * qy)) + f(qz * qz)));
    const iv = f(1 / lsq);
    const ni = -iv;
    this.inv = [f(qx * ni), f(qy * ni), f(qz * ni), f(qw * iv)];

    this.warpSeed = (seed ^ 0x1b873593) | 0;
    const fit = f(f(1 - f(f(0.35) * this.warp)) - f(0.25 * this.roughness));

    const torus = sub(s, 'Torus'), dbl = sub(s, 'Double');
    if (r.next(100) < num(torus?.Chance, 0)) this.kind = 'Torus';
    else if (r.next(100) < num(dbl?.Chance, 0)) this.kind = 'Double';
    else this.kind = 'Blob';

    if (this.kind === 'Torus') this.buildTorus(torus, r, fit);
    else if (this.kind === 'Double') this.buildDouble(dbl, f(num(s.Stretch, 0.3)), r, fit);
    else this.buildBlob(s, r, fit);
    this.addBite(sub(s, 'Bite'), r);
    this.addCraters(sub(s, 'Craters'), r);
    this.maxInside = this.measureMaxInside();
  }

  get description(): string {
    let t = `Shape: ${this.kind}`;
    if (this.lobeCount > 0) t += `, ${this.lobeCount} lobes`;
    if (this.hasBite) t += ', bite';
    if (this.craterCount > 0) t += `, ${this.craterCount} craters`;
    return t;
  }

  private static count(r: DotNetRandom, min: number, max: number): number {
    return r.next(Math.min(min, max), Math.max(min, max) + 1);
  }
  private static axis(r: DotNetRandom, stretch: number): number {
    return f(1 + f(stretch * f(f(f(r.nextDouble()) * 2) - 1)));
  }
  private static lerp(r: DotNetRandom, min: number, max: number): number {
    min = f(min); max = f(max);
    if (max < min) { const t = max; max = min; min = t; }
    return f(min + f(f(r.nextDouble()) * f(max - min)));
  }
  private static direction(r: DotNetRandom): V3 {
    const z = f(f(f(r.nextDouble()) * 2) - 1);
    const a = f(f(r.nextDouble()) * F_TWO_PI);
    const s = f(Math.sqrt(Math.max(0, f(1 - f(z * z)))));
    return [f(s * f(Math.cos(a))), f(s * f(Math.sin(a))), z];
  }
  private static scale(v: V3, k: number): V3 { return [f(v[0] * k), f(v[1] * k), f(v[2] * k)]; }
  private static axes(r: DotNetRandom, stretch: number): V3 {
    const x = AsteroidVoxelShape.axis(r, stretch);
    const y = AsteroidVoxelShape.axis(r, stretch);
    const z = AsteroidVoxelShape.axis(r, stretch);
    return [x, y, z];
  }

  private buildBlob(s: Record<string, unknown>, r: DotNetRandom, fit: number): void {
    const S = AsteroidVoxelShape;
    const stretch = clamp(f(num(s.Stretch, 0.3)), 0, f(0.8));
    let body = S.axes(r, stretch);
    const m = Math.max(body[0], Math.max(body[1], body[2]));
    body = S.scale(body, f(f(f(0.78) * fit) / m));
    this.parts.push({ kind: 'ellipsoid', a: [0, 0, 0], b: body, radius: 0, smoothing: 0 });
    const lobes = sub(s, 'Lobes');
    if (r.next(100) < num(lobes?.Chance, 50)) {
      this.lobeCount = S.count(r, num(lobes?.MinCount, 1), num(lobes?.MaxCount, 3));
      for (let i = 0; i < this.lobeCount; i++) {
        const size = f(f(S.lerp(r, num(lobes?.MinSize, 0.3), num(lobes?.MaxSize, 0.6)) * f(0.6)) * fit);
        const a = S.scale(S.direction(r), f(f(f(0.88) * fit) - size));
        const b = S.scale(S.axes(r, stretch), size);
        this.parts.push({ kind: 'ellipsoid', a, b, radius: 0, smoothing: f(0.12) });
      }
    }
  }

  private buildDouble(d: Record<string, unknown> | null, stretch: number, r: DotNetRandom, fit: number): void {
    const S = AsteroidVoxelShape;
    stretch = clamp(stretch, 0, f(0.8));
    const minS = num(d?.MinSize, 0.5), maxS = num(d?.MaxSize, 0.9);
    const n1 = f(f(S.lerp(r, minS, maxS) * f(0.62)) * fit);
    const n2 = f(f(S.lerp(r, minS, maxS) * f(0.62)) * fit);
    const dir = S.direction(r);
    const a = S.scale([-dir[0], -dir[1], -dir[2]], f(f(f(0.92) * fit) - n1));
    const b = S.scale(dir, f(f(f(0.92) * fit) - n2));
    this.parts.push({ kind: 'ellipsoid', a, b: S.scale(S.axes(r, stretch), n1), radius: 0, smoothing: 0 });
    this.parts.push({ kind: 'ellipsoid', a: b, b: S.scale(S.axes(r, stretch), n2), radius: 0, smoothing: f(0.12) });
    const radius = f(clamp(f(num(d?.Neck, 0.5)), f(0.2), 1) * Math.min(n1, n2));
    this.parts.push({ kind: 'capsule', a, b, radius, smoothing: f(0.2) });
  }

  private buildTorus(t: Record<string, unknown> | null, r: DotNetRandom, fit: number): void {
    const major = f(f(0.6) * fit);
    const tube = Math.min(AsteroidVoxelShape.lerp(r, num(t?.MinTube, 0.25), num(t?.MaxTube, 0.4)), f(f(f(0.92) * fit) - major));
    this.parts.push({ kind: 'torus', a: [0, 0, 0], b: [tube, tube, tube], radius: major, smoothing: 0 });
  }

  private addBite(b: Record<string, unknown> | null, r: DotNetRandom): void {
    const S = AsteroidVoxelShape;
    if (r.next(100) >= num(b?.Chance, 0)) return;
    this.hasBite = true;
    const size = S.lerp(r, num(b?.MinSize, 0.3), num(b?.MaxSize, 0.6));
    const dir = S.direction(r);
    if (r.next(2) === 0) {
      this.cuts.push({ cone: true, center: S.scale([-dir[0], -dir[1], -dir[2]], f(0.12)), axis: dir, size: f(f(0.45) + f(size * f(0.8))), smoothing: f(0.06) });
      return;
    }
    const surface = this.surfaceAlong(dir);
    this.cuts.push({ cone: false, center: S.scale(dir, f(surface + f(size * f(0.15)))), axis: dir, size: f(size * f(1.25)), smoothing: f(0.06) });
  }

  private addCraters(c: Record<string, unknown> | null, r: DotNetRandom): void {
    const S = AsteroidVoxelShape;
    this.craterCount = S.count(r, num(c?.MinCount, 0), num(c?.MaxCount, 3));
    for (let i = 0; i < this.craterCount; i++) {
      const size = S.lerp(r, num(c?.MinSize, 0.1), num(c?.MaxSize, 0.25));
      const dir = S.direction(r);
      const surface = this.surfaceAlong(dir);
      this.cuts.push({ cone: false, center: S.scale(dir, f(surface + f(size * f(0.55)))), axis: dir, size, smoothing: f(0.04) });
    }
  }

  private evaluate(px: number, py: number, pz: number): number {
    let d = Number.MAX_VALUE;
    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i]!;
      const v = p.kind === 'ellipsoid' ? sdEllipsoid(px, py, pz, p.a, p.b)
        : p.kind === 'capsule' ? sdCapsule(px, py, pz, p.a, p.b, p.radius)
          : sdTorus(px, py, pz, p.radius, p.b[0]);
      d = i === 0 ? v : smoothUnion(d, v, p.smoothing);
    }
    for (const c of this.cuts) {
      const cutter = c.cone
        ? sdCone(f(px - c.center[0]), f(py - c.center[1]), f(pz - c.center[2]), c.axis, c.size)
        : f(len3(f(px - c.center[0]), f(py - c.center[1]), f(pz - c.center[2])) - c.size);
      d = smoothSubtract(d, cutter, c.smoothing);
    }
    return d;
  }

  private surfaceAlong(dir: V3): number {
    if (this.evaluate(0, 0, 0) > 0) return f(0.5);
    let lo = 0, hi = 1;
    for (let i = 0; i < 16; i++) {
      const mid = f(f(lo + hi) * 0.5);
      if (this.evaluate(f(dir[0] * mid), f(dir[1] * mid), f(dir[2] * mid)) <= 0) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  private measureMaxInside(): number {
    let m = 0;
    const c = (i: number): number => f(f(f(i / 15) * 2) - 1);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) for (let k = 0; k < 16; k++) m = Math.min(m, this.evaluate(c(i), c(j), c(k)));
    return Math.max(f(0.05), -m);
  }

  /** Signed distance of a block position (relative to the asteroid centre) for an asteroid of `radius` blocks. */
  distance(x: number, y: number, z: number, radius: number): number {
    const vx = f(x / radius), vy = f(y / radius), vz = f(z / radius);
    // Rotate by the inverse rotation: v + 2 * cross(q, cross(q, v) + w * v).
    const [qx, qy, qz, qw] = this.inv;
    let tx = f(f(qy * vz) - f(qz * vy)), ty = f(f(qz * vx) - f(qx * vz)), tz = f(f(qx * vy) - f(qy * vx));
    tx = f(tx + f(vx * qw)); ty = f(ty + f(vy * qw)); tz = f(tz + f(vz * qw));
    const cx = f(f(qy * tz) - f(qz * ty)), cy = f(f(qz * tx) - f(qx * tz)), cz = f(f(qx * ty) - f(qy * tx));
    let px = f(vx + f(cx * 2)), py = f(vy + f(cy * 2)), pz = f(vz + f(cz * 2));
    if (this.warp > 0) {
      const wx = f(px * f(1.6)), wy = f(py * f(1.6)), wz = f(pz * f(1.6));
      const s = this.warpSeed;
      const n1 = openSimplex3D(s, 1, wx, wy, wz);
      const n2 = openSimplex3D(s, 1, f(wx + f(31.7)), f(wy - f(12.3)), f(wz + f(5.1)));
      const n3 = openSimplex3D(s, 1, f(wx - f(8.9)), f(wy + f(44.2)), f(wz - f(27.5)));
      px = f(px + f(this.warp * n1));
      py = f(py + f(this.warp * n2));
      pz = f(pz + f(this.warp * n3));
    }
    return Math.max(this.evaluate(px, py, pz), f(len3(vx, vy, vz) - f(0.97)));
  }

  depthFromDistance(distance: number): number {
    return clamp(f(-distance / this.maxInside), 0, 1);
  }
}

/** The editor's shape roll: null when the asteroid has no Shape block or the shape chance fails (classic sphere noise). */
export function createAsteroidVoxelShape(shape: Record<string, unknown> | null | undefined, seed: number): AsteroidVoxelShape | null {
  const s = obj(shape);
  if (!s) return null;
  if (new DotNetRandom((seed ^ 0x6a09e667) | 0).next(100) >= num(s.Chance, 100)) return null;
  return new AsteroidVoxelShape(s, seed);
}

// ---------------------------------------------------------------------------------------------------------------
// Value noise used by the classic asteroid and the surface roughness
// ---------------------------------------------------------------------------------------------------------------

class ByteNoise {
  constructor(private readonly seed: number) {}

  private step(v: number): number {
    v = ((v << 13) ^ v) | 0;
    v = (Math.imul(v, (Math.imul(Math.imul(v, v), this.seed) + 789221) | 0) + 87461947) | 0;
    return v & 0x7fffffff;
  }

  private prng(x: number, y: number, z: number): number {
    x = (this.step(x) + y) | 0;
    x = (this.step(x) + z) | 0;
    return this.step(x) & 0xff;
  }

  private static floor(v: number): number { return v < 0 ? Math.trunc(v) - 1 : Math.trunc(v); }

  private static interp(a: number, b: number, t: number): number {
    const k = f(f(1 - f(Math.cos(f(t * F_PI)))) * 0.5);
    return Math.trunc(f(a + f((b - a) * k)));
  }

  private single(x: number, y: number, z: number): number {
    const ix = ByteNoise.floor(x), iy = ByteNoise.floor(y), iz = ByteNoise.floor(z);
    const tx = f(x - ix), ty = f(y - iy), tz = f(z - iz);
    const I = ByteNoise.interp;
    const a = I(this.prng(ix, iy, iz), this.prng(ix + 1, iy, iz), tx);
    const b = I(this.prng(ix, iy + 1, iz), this.prng(ix + 1, iy + 1, iz), tx);
    const c = I(this.prng(ix, iy, iz + 1), this.prng(ix + 1, iy, iz + 1), tx);
    const d = I(this.prng(ix, iy + 1, iz + 1), this.prng(ix + 1, iy + 1, iz + 1), tx);
    return I(I(a, b, ty), I(c, d, ty), tz);
  }

  octaves(x: number, y: number, z: number, octaves: number): number {
    octaves = Math.max(octaves, 1);
    let freq = octaves === 1 ? 1 : f(1 / (2 << (octaves - 1)));
    let amp = 0.5;
    let sum = 0;
    for (let i = 0; i < octaves; i++) {
      sum = f(sum + f(this.single(f(x * freq), f(y * freq), f(z * freq)) * amp));
      amp = f(amp * 0.5);
      freq = f(freq * 2);
    }
    return clamp(roundEven(sum), 0, 255);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Worm tunnels and cavities
// ---------------------------------------------------------------------------------------------------------------

interface WormNode { xs: Float32Array; ys: Float32Array; zs: Float32Array; min: V3; max: V3 }

const sbyte = (v: number): number => (v << 24) >> 24;

class Worms {
  private readonly nodes = new Map<string, WormNode>();
  readonly offsets: V3[] = [];

  constructor(private readonly seed: number, private readonly p: WormSpec) {
    const r = f(p.diameter * 0.5);
    const n = Math.ceil(r);
    const r2 = f(r * r);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) if (i * i + j * j + k * k <= r2) this.offsets.push([i, j, k]);
  }

  private node(ox: number, oy: number, oz: number): WormNode {
    const key = `${ox},${oy},${oz}`;
    let node = this.nodes.get(key);
    if (node) return node;
    let h = 17;
    h = (Math.imul(h, 31) + ox) | 0;
    h = (Math.imul(h, 31) + oy) | 0;
    h = (Math.imul(h, 31) + oz) | 0;
    h = (Math.imul(h, 31) + this.seed) | 0;
    const r = new DotNetRandom(h);
    const p = this.p;
    const count = r.next(p.minCount, p.maxCount + 1);
    const xs: number[] = [], ys: number[] = [], zs: number[] = [];
    const min: V3 = [3.4028234663852886e38, 3.4028234663852886e38, 3.4028234663852886e38];
    const max: V3 = [-3.4028234663852886e38, -3.4028234663852886e38, -3.4028234663852886e38];
    const tenth = f(0.1);
    for (let w = 0; w < count; w++) {
      let x = f(ox * 32 + f(r.nextSingle() * 32));
      let y = f(oy * 32 + f(r.nextSingle() * 32));
      let z = f(oz * 32 + f(r.nextSingle() * 32));
      const u = r.nextDouble(), v = r.nextDouble();
      const th = Math.PI * 2.0 * u, ph = Math.acos(2.0 * v - 1.0);
      let dx = f(Math.sin(ph) * Math.cos(th)), dy = f(Math.sin(ph) * Math.sin(th)), dz = f(Math.cos(ph));
      const limit = f(p.maxDistance / p.step);
      for (let t = 0; t < limit; t = f(t + p.step)) {
        xs.push(x); ys.push(y); zs.push(z);
        min[0] = Math.min(min[0], x); min[1] = Math.min(min[1], y); min[2] = Math.min(min[2], z);
        max[0] = Math.max(max[0], x); max[1] = Math.max(max[1], y); max[2] = Math.max(max[2], z);
        const nx = f(openSimplex2D(h, 0.01, f(y * tenth), f(z * tenth)) - 0.5);
        const ny = f(openSimplex2D(h, 0.01, f(x * tenth), f(z * tenth)) - 0.5);
        const nz = f(openSimplex2D(h, 0.01, f(x * tenth), f(y * tenth)) - 0.5);
        dx = f(dx + f(nx * p.deviation)); dy = f(dy + f(ny * p.deviation)); dz = f(dz + f(nz * p.deviation));
        const inv = f(1 / len3(dx, dy, dz));
        dx = f(dx * inv); dy = f(dy * inv); dz = f(dz * inv);
        x = f(x + f(dx * p.step)); y = f(y + f(dy * p.step)); z = f(z + f(dz * p.step));
      }
    }
    node = { xs: Float32Array.from(xs), ys: Float32Array.from(ys), zs: Float32Array.from(zs), min, max };
    this.nodes.set(key, node);
    return node;
  }

  carve(padded: Int32Array, cx: number, cy: number, cz: number): void {
    const p = this.p;
    const reach = Math.ceil(f(p.maxDistance / 32));
    const x0 = cx * 32 - 1 - p.diameter, x1 = cx * 32 + 32 + 1 + p.diameter;
    const y0 = cy * 32 - 1 - p.diameter, y1 = cy * 32 + 32 + 1 + p.diameter;
    const z0 = cz * 32 - 1 - p.diameter, z1 = cz * 32 + 32 + 1 + p.diameter;
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) for (let k = -reach; k <= reach; k++) {
      const node = this.node(sbyte(cx + i), sbyte(cy + j), sbyte(cz + k));
      if (node.max[0] < x0 || node.min[0] > x1 || node.max[1] < y0 || node.min[1] > y1 || node.max[2] < z0 || node.min[2] > z1) continue;
      for (let q = 0; q < node.xs.length; q++) {
        const x = node.xs[q]!, y = node.ys[q]!, z = node.zs[q]!;
        if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue;
        const rx = roundEven(x), ry = roundEven(y), rz = roundEven(z);
        for (const o of this.offsets) {
          const a = rx + o[0] - cx * 32 + 1, b = ry + o[1] - cy * 32 + 1, c = rz + o[2] - cz * 32 + 1;
          if (a >= 0 && a < PAD && b >= 0 && b < PAD && c >= 0 && c < PAD) padded[a * PAD2 + b * PAD + c] = 0;
        }
      }
    }
  }
}

interface Cavity { x: number; y: number; z: number; r: number }

function createCavities(seed: number, radius: number, s: CavitySpec | null): Cavity[] {
  const out: Cavity[] = [];
  if (!s || s.maxCount === 0) return out;
  const r = new DotNetRandom((seed ^ 0x51c4a7e3) | 0);
  const count = r.next(s.minCount, s.maxCount + 1);
  for (let i = 0; i < count; i++) {
    const cr = r.next(s.minRadius, s.maxRadius + 1);
    const reach = Math.max(0, f(f(radius * f(0.7)) - cr));
    let px: number, py: number, pz: number;
    do {
      px = f(f(f(r.nextDouble()) * 2) - 1);
      py = f(f(f(r.nextDouble()) * 2) - 1);
      pz = f(f(f(r.nextDouble()) * 2) - 1);
    } while (!(f(f(f(px * px) + f(py * py)) + f(pz * pz)) <= 1));
    out.push({ x: f(px * reach), y: f(py * reach), z: f(pz * reach), r: cr });
  }
  return out;
}

function carveCavities(padded: Int32Array, cx: number, cy: number, cz: number, cavities: Cavity[]): void {
  const ox = cx * 32 - 1, oy = cy * 32 - 1, oz = cz * 32 - 1;
  for (const c of cavities) {
    const lx = Math.max(f(f(c.x - c.r) - ox), 0), ly = Math.max(f(f(c.y - c.r) - oy), 0), lz = Math.max(f(f(c.z - c.r) - oz), 0);
    const hx = Math.min(f(f(c.x + c.r) - ox), PAD - 1), hy = Math.min(f(f(c.y + c.r) - oy), PAD - 1), hz = Math.min(f(f(c.z + c.r) - oz), PAD - 1);
    if (lx > hx || ly > hy || lz > hz) continue;
    const r2 = f(c.r * c.r);
    for (let i = Math.trunc(lx); i <= Math.trunc(hx); i++) for (let j = Math.trunc(ly); j <= Math.trunc(hy); j++) for (let k = Math.trunc(lz); k <= Math.trunc(hz); k++) {
      const dx = f(f(ox + i) - c.x), dy = f(f(oy + j) - c.y), dz = f(f(oz + k) - c.z);
      if (f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz)) <= r2) padded[i * PAD2 + j * PAD + k] = 0;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Chunk seeds and ore veins
// ---------------------------------------------------------------------------------------------------------------

const M64 = (1n << 64n) - 1n;
function mix64(x: bigint): bigint {
  x ^= x >> 30n;
  x = (x * 13787848793156543929n) & M64;
  x ^= x >> 27n;
  x = (x * 10723151780598845931n) & M64;
  x ^= x >> 31n;
  return x;
}

/** The per-chunk seed the editor uses for ore veins (`seed` doubles as the entity id in the preview). */
export function asteroidChunkSeed(entityId: number | bigint, cx: number, cy: number, cz: number): number {
  let x = BigInt.asUintN(64, BigInt(entityId));
  x = mix64(x ^ BigInt(cx & 0xff));
  x = mix64(x ^ BigInt(cy & 0xff));
  x = mix64(x ^ BigInt(cz & 0xff));
  return Number(BigInt.asIntN(32, mix64(x)));
}

const NEIGHBORS: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

function hasVoidNeighbor(v: Int32Array, x: number, y: number, z: number): boolean {
  for (const [a, b, c] of NEIGHBORS) {
    const i = x + a, j = y + b, k = z + c;
    if (i >= 0 && j >= 0 && k >= 0 && i < PAD && j < PAD && k < PAD && v[i * PAD2 + j * PAD + k] === 0) return true;
  }
  return false;
}

function hasVoidWithin(v: Int32Array, x: number, y: number, z: number, range: number): boolean {
  for (let a = -range; a <= range; a++) for (let b = -range; b <= range; b++) for (let c = -range; c <= range; c++) {
    const i = x + a, j = y + b, k = z + c;
    if (i >= 0 && j >= 0 && k >= 0 && i < PAD && j < PAD && k < PAD && v[i * PAD2 + j * PAD + k] === 0) return true;
  }
  return false;
}

function startVein(v: Int32Array, sx: number, sy: number, sz: number, target: number, ore: number, maxSize: number, r: DotNetRandom, seen: Uint8Array, touched: number[]): void {
  const queue: number[] = [];
  let head = 0;
  const list: number[] = [];
  const start = sx * PAD2 + sy * PAD + sz;
  queue.push(start);
  seen[start] = 1; touched.push(start);
  while (head < queue.length && list.length < maxSize) {
    const cur = queue[head++]!;
    if (v[cur] !== target) continue;
    list.push(cur);
    const x = Math.floor(cur / PAD2), y = Math.floor(cur / PAD) % PAD, z = cur % PAD;
    for (const [a, b, c] of NEIGHBORS) {
      const i = x + a, j = y + b, k = z + c;
      if (i < 0 || j < 0 || k < 0 || i >= PAD || j >= PAD || k >= PAD) continue;
      const n = i * PAD2 + j * PAD + k;
      if (seen[n] || v[n] !== target) continue;
      seen[n] = 1; touched.push(n);
      if (r.nextDouble() < 0.6) queue.push(n);
    }
  }
  for (const n of touched) seen[n] = 0;
  touched.length = 0;
  for (const n of list) v[n] = ore;
}

// ---------------------------------------------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------------------------------------------

export interface AsteroidBlocksResult {
  /** Radius in blocks actually used (at least 2). */
  radius: number;
  /** Editor summary such as "Shape: Blob, 2 lobes, 1 craters" or "Shape: classic (sphere noise)". */
  shapeDescription: string;
  /** Non-air block counts by full block id (for example `default:light_rock`). */
  counts: Map<string, number>;
  total: number;
  /** Inclusive min/max of non-air blocks, relative to the asteroid centre; null when empty. */
  bounds: { min: V3; max: V3 } | null;
  /** Dense block volume: cell (x, y, z) is `data[(x - min) + (y - min) * size + (z - min) * size * size]`, 0 = air. */
  volume: { min: number; size: number; palette: string[]; data: Uint16Array };
}

export interface AsteroidBlocksOptions {
  /** Maps a GameSet block id (`light_rock`, `void`) to a full id, or null for air/unknown. */
  resolveBlock?: (id: string) => string | null;
  /**
   * Entity id used for the per-chunk ore seeds. The editor preview uses the seed itself (the default); an asteroid in
   * a world uses its 64-bit entity id, and its seed is the low 32 bits of that id (see `asteroidSeedFromEntityId`).
   */
  entityId?: number | bigint;
}

/** The generation seed of a world asteroid: the low 32 bits of its entity id, as a signed integer. */
export function asteroidSeedFromEntityId(entityId: number | bigint): number {
  return Number(BigInt.asIntN(32, BigInt(entityId)));
}

/** Chunk index range the editor builds for an asteroid of `diameter` blocks. */
export function asteroidChunkRange(diameter: number): [number, number] {
  const half = f(diameter * 0.5);
  return [Math.floor(f(-half / 32)), Math.floor(f(half / 32))];
}

/**
 * Generates an asteroid of `asteroid` type with `radius` blocks and `seed` exactly the way the GameSet editor
 * preview does, and returns its blocks and counts.
 */
export function generateAsteroidBlocks(asteroid: AsteroidVoxelJson, radius: number, seed: number, options: AsteroidBlocksOptions = {}): AsteroidBlocksResult {
  seed |= 0;
  radius = Math.max(2, Math.trunc(radius));
  const pal = new Palette(options.resolveBlock ?? defaultAsteroidBlockResolver);

  // Asteroid data with defaults.
  const threshold = Math.trunc(num(asteroid.DensityThreshold, 33));
  const octaves = num(asteroid.NoiseOctaves, 3) & 0xff;
  const noiseScale = f(num(asteroid.NoiseScale, 1));
  const hasOres = bool(asteroid.HasOreDeposits, false);
  const hollowPct = Math.min(num(asteroid.HollowCorePercent, 0) & 0xff, 90);
  const layers: LayerSpec[] = (Array.isArray(asteroid.Layers) ? asteroid.Layers : []).map((l) => ({
    fill: pal.id(l.FillBlockID ?? 'default'),
    ratio: num(l.Ratio, 100) & 0xff,
    veins: (Array.isArray(l.Veins) ? (l.Veins as Array<Record<string, unknown>>) : []).map((v) => {
      const mn = num(v.MinVeinSize, 1), mx = num(v.MaxVeinSize, 5);
      const d0 = f(num(v.MinDepth, 0)), d1 = f(num(v.MaxDepth, 1));
      return {
        block: pal.id(v.BlockId ?? 'default'),
        chance: num(v.SpawnChance, 100000),
        min: Math.min(mn, mx), max: Math.max(mn, mx),
        nearVoid: bool(v.CanSpawnNearVoid, true),
        minDepth: clamp(Math.min(d0, d1), 0, 1), maxDepth: clamp(Math.max(d0, d1), 0, 1),
        distMin: Math.max(0, num(v.MinDistanceFromCenter, 0)),
        nearCavesOnly: bool(v.NearCavesOnly, false),
      };
    }),
  }));
  let worms: WormSpec | null = null;
  if (bool(asteroid.UsePerlinWorms, false)) {
    const w = obj(asteroid.WormSettings) ?? {};
    const a = num(w.MinCount, 1), b = num(w.MaxCount, 3);
    const diameter = num(w.DiameterInBlocks, 3) & 0xff;
    const stepK = f(num(w.StepSize, 1));
    const step = f(f(f(diameter) * 0.5) * stepK);
    worms = { minCount: Math.min(a, b), maxCount: Math.max(a, b), diameter, maxDistance: num(w.MaxTunnelLength, 3) & 0xff, deviation: f(num(w.PathDeviation, 1)), step: step < 1 ? 1 : step };
  }
  let cavities: CavitySpec | null = null;
  const cj = obj(asteroid.Cavities);
  if (cj) {
    const a = num(cj.MinCount, 1), b = num(cj.MaxCount, 3), c = num(cj.MinRadius, 3), d = num(cj.MaxRadius, 6);
    cavities = { minCount: Math.min(a, b), maxCount: Math.max(a, b), minRadius: Math.max(1, Math.min(c, d)), maxRadius: Math.max(1, Math.max(c, d)) };
  } else if (bool(asteroid.HasCavities, false)) {
    cavities = { minCount: 1, maxCount: 3, minRadius: 3, maxRadius: 6 };
  }

  // Layer thresholds.
  const total = layers.reduce((s, l) => s + l.ratio, 0);
  const thresholds: number[] = [];
  if (total > 0) { let acc = 0; for (const l of layers) { acc = f(acc + f(l.ratio / total)); thresholds.push(acc); } }
  const fallback = thresholds.length ? 0 : pal.id('default:1');
  const layerAt = (depth: number): number => {
    if (!thresholds.length) return fallback;
    for (let i = 0; i < thresholds.length; i++) if (depth <= thresholds[i]!) return layers[i]!.fill;
    return layers[layers.length - 1]!.fill;
  };

  const diameter = radius * 2;
  const D = f(diameter);
  const halfD = f(D * 0.5);
  const [minChunk, maxChunk] = asteroidChunkRange(diameter);
  const chunks = maxChunk - minChunk + 1;
  const shape = createAsteroidVoxelShape(obj(asteroid.Shape), seed);
  const noise = new ByteNoise(seed);
  const hollowRadius = f(f(f(halfD * hollowPct)) / 100);

  // Raw (uncarved) blocks for every cell any padded chunk reads: [lo, lo + G).
  const lo = minChunk * 32 - 1;
  const G = chunks * 32 + 2;
  const raw = new Int32Array(G * G * G);
  const dist = shape ? new Float32Array(G * G * G) : null;
  const gi = (x: number, y: number, z: number): number => ((x - lo) * G + (y - lo)) * G + (z - lo);
  if (shape) {
    const halfR = f(shape.roughness * 0.5);
    const bias = f((threshold - 35) / 255);
    const maxDepth = hollowPct > 0 && hollowRadius > 0 ? f(1 - f(hollowPct / 100)) : 2;
    for (let x = lo; x < lo + G; x++) for (let y = lo; y < lo + G; y++) for (let z = lo; z < lo + G; z++) {
      const d = shape.distance(x, y, z, halfD);
      const idx = gi(x, y, z);
      dist![idx] = d;
      const inside = f(f(-d) - bias);
      let solid = inside > halfR;
      if (!solid && inside > -halfR) {
        const n = f(noise.octaves(f(f(x + halfD) * noiseScale), f(f(y + halfD) * noiseScale), f(f(z + halfD) * noiseScale), octaves) / 255);
        solid = f(inside + f(shape.roughness * f(n - 0.5))) > 0;
      }
      if (solid) {
        const depth = shape.depthFromDistance(d);
        if (depth <= maxDepth) raw[idx] = layerAt(depth);
      }
    }
  } else {
    const falloff2 = f(halfD * halfD);
    for (let x = lo; x < lo + G; x++) for (let y = lo; y < lo + G; y++) for (let z = lo; z < lo + G; z++) {
      const px = f(f(x + halfD) * noiseScale), py = f(f(y + halfD) * noiseScale), pz = f(f(z + halfD) * noiseScale);
      let b = noise.octaves(px, py, pz, octaves);
      const ex = f(px - halfD), ey = f(py - halfD), ez = f(pz - halfD);
      const lsq = f(f(f(ex * ex) + f(ey * ey)) + f(ez * ez));
      if (lsq > falloff2) b = 0;
      else b = Math.trunc(f(b * clamp(f(1 - f(lsq / falloff2)), 0, 1)));
      if (b > threshold) {
        const l = len3(x, y, z);
        if (hollowRadius <= 0 || l >= hollowRadius) raw[gi(x, y, z)] = layerAt(clamp(f(1 - f(l / halfD)), 0, 1));
      }
    }
  }

  const wormCarver = worms ? new Worms(seed, worms) : null;
  const cavityList = createCavities(seed, radius, cavities);
  const padded = new Int32Array(PAD3);
  const loadRaw = (cx: number, cy: number, cz: number): void => {
    for (let i = 0; i < PAD; i++) for (let j = 0; j < PAD; j++) {
      const src = gi(cx * 32 + i - 1, cy * 32 + j - 1, cz * 32 - 1);
      padded.set(raw.subarray(src, src + PAD), i * PAD2 + j * PAD);
    }
  };
  const carve = (cx: number, cy: number, cz: number): void => {
    wormCarver?.carve(padded, cx, cy, cz);
    carveCavities(padded, cx, cy, cz, cavityList);
  };

  // Floating-block removal: solid mask of the carved asteroid, keeping only the largest connected piece.
  const maskSize = chunks * 32;
  const origin = minChunk * 32;
  let mask: Uint8Array | null = null;
  if (shape && shape.removeFloatingBlocks && maskSize <= 256) {
    mask = new Uint8Array(maskSize * maskSize * maskSize);
    const S = maskSize;
    for (let cx = minChunk; cx <= maxChunk; cx++) for (let cy = minChunk; cy <= maxChunk; cy++) for (let cz = minChunk; cz <= maxChunk; cz++) {
      loadRaw(cx, cy, cz);
      carve(cx, cy, cz);
      for (let i = 0; i < 32; i++) for (let j = 0; j < 32; j++) for (let k = 0; k < 32; k++) {
        if (padded[(i + 1) * PAD2 + (j + 1) * PAD + (k + 1)] !== 0) {
          const mx = cx * 32 + i - origin, my = cy * 32 + j - origin, mz = cz * 32 + k - origin;
          mask[mx + my * S + mz * S * S] = 1;
        }
      }
    }
    keepLargestComponent(mask, S);
  }

  // Final chunks: blocks, ore veins, counts.
  const volume = new Uint16Array(maskSize * maskSize * maskSize);
  const seen = new Uint8Array(PAD3);
  const touched: number[] = [];
  for (let cx = minChunk; cx <= maxChunk; cx++) for (let cy = minChunk; cy <= maxChunk; cy++) for (let cz = minChunk; cz <= maxChunk; cz++) {
    if (mask) {
      const S = maskSize;
      for (let i = 0; i < PAD; i++) for (let j = 0; j < PAD; j++) for (let k = 0; k < PAD; k++) {
        const x = cx * 32 + i - 1, y = cy * 32 + j - 1, z = cz * 32 + k - 1;
        const mx = x - origin, my = y - origin, mz = z - origin;
        const solid = mx >= 0 && my >= 0 && mz >= 0 && mx < S && my < S && mz < S && mask[mx + my * S + mz * S * S] === 1;
        padded[i * PAD2 + j * PAD + k] = solid ? layerAt(shape!.depthFromDistance(dist![gi(x, y, z)]!)) : 0;
      }
    } else {
      loadRaw(cx, cy, cz);
      carve(cx, cy, cz);
    }

    if (hasOres && layers.length > 0) {
      const r = new DotNetRandom(asteroidChunkSeed(options.entityId ?? seed, cx, cy, cz));
      const ox = cx * 32 - 1, oy = cy * 32 - 1, oz = cz * 32 - 1;
      for (let i = 0; i < PAD; i++) for (let j = 0; j < PAD; j++) for (let k = 0; k < PAD; k++) {
        const v = padded[i * PAD2 + j * PAD + k]!;
        if (v === 0) continue;
        const layer = layers.find((l) => l.fill === v);
        if (!layer) continue;
        const x = ox + i, y = oy + j, z = oz + k;
        const depth = shape
          ? shape.depthFromDistance(dist![gi(x, y, z)]!)
          : clamp(f(1 - f(len3(x, y, z) / radius)), 0, 1);
        for (const vein of layer.veins) {
          if (!(depth >= vein.minDepth && depth <= vein.maxDepth && vein.distMin <= 0)) continue;
          if (r.next(1000000) >= vein.chance) continue;
          if (!vein.nearVoid && hasVoidNeighbor(padded, i, j, k)) continue;
          if (vein.nearCavesOnly && !hasVoidWithin(padded, i, j, k, 2)) continue;
          const size = r.next(vein.min, vein.max + 1);
          if (size !== 0) {
            startVein(padded, i, j, k, layer.fill, vein.block, size, r, seen, touched);
            break;
          }
        }
      }
    }

    const S = maskSize;
    for (let i = 1; i <= 32; i++) for (let j = 1; j <= 32; j++) for (let k = 1; k <= 32; k++) {
      const v = padded[i * PAD2 + j * PAD + k]!;
      if (v === 0) continue;
      const mx = cx * 32 + i - 1 - origin, my = cy * 32 + j - 1 - origin, mz = cz * 32 + k - 1 - origin;
      volume[mx + my * S + mz * S * S] = v;
    }
  }

  // Counts and bounds.
  const byId = new Map<number, number>();
  let count = 0;
  const bmin: V3 = [Infinity, Infinity, Infinity];
  const bmax: V3 = [-Infinity, -Infinity, -Infinity];
  const S = maskSize;
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = volume[x + y * S + z * S * S]!;
    if (v === 0) continue;
    byId.set(v, (byId.get(v) ?? 0) + 1);
    count++;
    const p: V3 = [x + origin, y + origin, z + origin];
    for (let a = 0; a < 3; a++) { if (p[a]! < bmin[a]!) bmin[a] = p[a]!; if (p[a]! > bmax[a]!) bmax[a] = p[a]!; }
  }
  const counts = new Map<string, number>();
  for (const [id, n] of [...byId.entries()].sort((a, b) => b[1] - a[1])) counts.set(pal.names[id]!, n);
  return {
    radius,
    shapeDescription: shape ? shape.description : 'Shape: classic (sphere noise)',
    counts,
    total: count,
    bounds: count ? { min: bmin, max: bmax } : null,
    volume: { min: origin, size: S, palette: pal.names, data: volume },
  };
}

/** Keeps the largest 6-connected solid piece (the first one found on a tie), like the editor's floating-block removal. */
function keepLargestComponent(solid: Uint8Array, size: number): void {
  const n = size * size * size;
  const visited = new Uint8Array(n);
  const queue = new Int32Array(Math.max(1, n));
  const s2 = size * size;
  const flood = (start: number, seen: Uint8Array, mark: Uint8Array | null): number => {
    let head = 0, tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const c = queue[head++]!;
      if (mark) mark[c] = 1;
      const x = c % size, y = Math.floor(c / size) % size, z = Math.floor(c / s2);
      const visit = (m: number): void => { if (!seen[m] && solid[m]) { seen[m] = 1; queue[tail++] = m; } };
      if (x > 0) visit(c - 1);
      if (x < size - 1) visit(c + 1);
      if (y > 0) visit(c - size);
      if (y < size - 1) visit(c + size);
      if (z > 0) visit(c - s2);
      if (z < size - 1) visit(c + s2);
    }
    return tail;
  };
  let best = -1, bestSize = 0;
  for (let i = 0; i < n; i++) {
    if (solid[i] && !visited[i]) {
      const c = flood(i, visited, null);
      if (c > bestSize) { bestSize = c; best = i; }
    }
  }
  const keep = new Uint8Array(n);
  if (best >= 0) flood(best, new Uint8Array(n), keep);
  solid.set(keep);
}
