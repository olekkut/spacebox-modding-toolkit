// OpenSimplex2 noise (2D and 3D, single octave, default domain transforms) matching FastNoiseLite (MIT License,
// Copyright (c) 2023 Jordan Peck, Copyright (c) 2023 Contributors), computed with 32-bit float steps so the
// values agree with the C# implementation. Pure logic: no DOM, no Three.js.

const f = Math.fround;
const PRIME_X = 501125321;
const PRIME_Y = 1136930381;
const PRIME_Z = 1720413743;

/* eslint-disable */
const GRADIENTS_2D = new Float32Array([
  0.13052619, 0.9914449, 0.38268343, 0.9238795, 0.6087614, 0.7933533, 0.7933533, 0.6087614, 0.9238795, 0.38268343,
  0.9914449, 0.13052619, 0.9914449, -0.13052619, 0.9238795, -0.38268343, 0.7933533, -0.6087614, 0.6087614, -0.7933533,
  0.38268343, -0.9238795, 0.13052619, -0.9914449, -0.13052619, -0.9914449, -0.38268343, -0.9238795, -0.6087614, -0.7933533,
  -0.7933533, -0.6087614, -0.9238795, -0.38268343, -0.9914449, -0.13052619, -0.9914449, 0.13052619, -0.9238795, 0.38268343,
  -0.7933533, 0.6087614, -0.6087614, 0.7933533, -0.38268343, 0.9238795, -0.13052619, 0.9914449, 0.13052619, 0.9914449,
  0.38268343, 0.9238795, 0.6087614, 0.7933533, 0.7933533, 0.6087614, 0.9238795, 0.38268343, 0.9914449, 0.13052619,
  0.9914449, -0.13052619, 0.9238795, -0.38268343, 0.7933533, -0.6087614, 0.6087614, -0.7933533, 0.38268343, -0.9238795,
  0.13052619, -0.9914449, -0.13052619, -0.9914449, -0.38268343, -0.9238795, -0.6087614, -0.7933533, -0.7933533, -0.6087614,
  -0.9238795, -0.38268343, -0.9914449, -0.13052619, -0.9914449, 0.13052619, -0.9238795, 0.38268343, -0.7933533, 0.6087614,
  -0.6087614, 0.7933533, -0.38268343, 0.9238795, -0.13052619, 0.9914449, 0.13052619, 0.9914449, 0.38268343, 0.9238795,
  0.6087614, 0.7933533, 0.7933533, 0.6087614, 0.9238795, 0.38268343, 0.9914449, 0.13052619, 0.9914449, -0.13052619,
  0.9238795, -0.38268343, 0.7933533, -0.6087614, 0.6087614, -0.7933533, 0.38268343, -0.9238795, 0.13052619, -0.9914449,
  -0.13052619, -0.9914449, -0.38268343, -0.9238795, -0.6087614, -0.7933533, -0.7933533, -0.6087614, -0.9238795, -0.38268343,
  -0.9914449, -0.13052619, -0.9914449, 0.13052619, -0.9238795, 0.38268343, -0.7933533, 0.6087614, -0.6087614, 0.7933533,
  -0.38268343, 0.9238795, -0.13052619, 0.9914449, 0.13052619, 0.9914449, 0.38268343, 0.9238795, 0.6087614, 0.7933533,
  0.7933533, 0.6087614, 0.9238795, 0.38268343, 0.9914449, 0.13052619, 0.9914449, -0.13052619, 0.9238795, -0.38268343,
  0.7933533, -0.6087614, 0.6087614, -0.7933533, 0.38268343, -0.9238795, 0.13052619, -0.9914449, -0.13052619, -0.9914449,
  -0.38268343, -0.9238795, -0.6087614, -0.7933533, -0.7933533, -0.6087614, -0.9238795, -0.38268343, -0.9914449, -0.13052619,
  -0.9914449, 0.13052619, -0.9238795, 0.38268343, -0.7933533, 0.6087614, -0.6087614, 0.7933533, -0.38268343, 0.9238795,
  -0.13052619, 0.9914449, 0.13052619, 0.9914449, 0.38268343, 0.9238795, 0.6087614, 0.7933533, 0.7933533, 0.6087614,
  0.9238795, 0.38268343, 0.9914449, 0.13052619, 0.9914449, -0.13052619, 0.9238795, -0.38268343, 0.7933533, -0.6087614,
  0.6087614, -0.7933533, 0.38268343, -0.9238795, 0.13052619, -0.9914449, -0.13052619, -0.9914449, -0.38268343, -0.9238795,
  -0.6087614, -0.7933533, -0.7933533, -0.6087614, -0.9238795, -0.38268343, -0.9914449, -0.13052619, -0.9914449, 0.13052619,
  -0.9238795, 0.38268343, -0.7933533, 0.6087614, -0.6087614, 0.7933533, -0.38268343, 0.9238795, -0.13052619, 0.9914449,
  0.38268343, 0.9238795, 0.9238795, 0.38268343, 0.9238795, -0.38268343, 0.38268343, -0.9238795, -0.38268343, -0.9238795,
  -0.9238795, -0.38268343, -0.9238795, 0.38268343, -0.38268343, 0.9238795
]);
const GRADIENTS_3D = new Float32Array([
  0, 1, 1, 0, 0, -1, 1, 0, 0, 1,
  -1, 0, 0, -1, -1, 0, 1, 0, 1, 0,
  -1, 0, 1, 0, 1, 0, -1, 0, -1, 0,
  -1, 0, 1, 1, 0, 0, -1, 1, 0, 0,
  1, -1, 0, 0, -1, -1, 0, 0, 0, 1,
  1, 0, 0, -1, 1, 0, 0, 1, -1, 0,
  0, -1, -1, 0, 1, 0, 1, 0, -1, 0,
  1, 0, 1, 0, -1, 0, -1, 0, -1, 0,
  1, 1, 0, 0, -1, 1, 0, 0, 1, -1,
  0, 0, -1, -1, 0, 0, 0, 1, 1, 0,
  0, -1, 1, 0, 0, 1, -1, 0, 0, -1,
  -1, 0, 1, 0, 1, 0, -1, 0, 1, 0,
  1, 0, -1, 0, -1, 0, -1, 0, 1, 1,
  0, 0, -1, 1, 0, 0, 1, -1, 0, 0,
  -1, -1, 0, 0, 0, 1, 1, 0, 0, -1,
  1, 0, 0, 1, -1, 0, 0, -1, -1, 0,
  1, 0, 1, 0, -1, 0, 1, 0, 1, 0,
  -1, 0, -1, 0, -1, 0, 1, 1, 0, 0,
  -1, 1, 0, 0, 1, -1, 0, 0, -1, -1,
  0, 0, 0, 1, 1, 0, 0, -1, 1, 0,
  0, 1, -1, 0, 0, -1, -1, 0, 1, 0,
  1, 0, -1, 0, 1, 0, 1, 0, -1, 0,
  -1, 0, -1, 0, 1, 1, 0, 0, -1, 1,
  0, 0, 1, -1, 0, 0, -1, -1, 0, 0,
  1, 1, 0, 0, 0, -1, 1, 0, -1, 1,
  0, 0, 0, -1, -1, 0
]);
/* eslint-enable */

const F2 = f(0.3660254);
const G2 = f(0.21132487);
const G2_3 = f(3.1547005);
const N2_A = f(-0.6666666);
const N2_B = f(-0.57735026);
const N2_C = f(-0.7886751);
const N2_SCALE = f(99.83685);
const R3 = f(2 / 3);
const N3_SCALE = f(32.694283);

const fastFloor = (v: number): number => (v >= 0 ? Math.trunc(v) : Math.trunc(v) - 1);
const fastRound = (v: number): number => (v >= 0 ? Math.trunc(f(v + 0.5)) : Math.trunc(f(v - 0.5)));

function grad2(seed: number, xp: number, yp: number, xd: number, yd: number): number {
  let h = Math.imul(seed ^ xp ^ yp, 668265261);
  h ^= h >> 15;
  h &= 0xfe;
  return f(f(xd * GRADIENTS_2D[h]!) + f(yd * GRADIENTS_2D[h | 1]!));
}

function grad3(seed: number, xp: number, yp: number, zp: number, xd: number, yd: number, zd: number): number {
  let h = Math.imul(seed ^ xp ^ yp ^ zp, 668265261);
  h ^= h >> 15;
  h &= 0xfc;
  return f(f(f(xd * GRADIENTS_3D[h]!) + f(yd * GRADIENTS_3D[h | 1]!)) + f(zd * GRADIENTS_3D[h | 2]!));
}

const pow4 = (a: number): number => { const s = f(a * a); return f(s * s); };

/** FastNoiseLite `GetNoise(x, y)` with NoiseType.OpenSimplex2 and no fractal. Returns a value in about [-1, 1]. */
export function openSimplex2D(seed: number, frequency: number, x: number, y: number): number {
  const fr = f(frequency);
  x = f(f(x) * fr);
  y = f(f(y) * fr);
  const t0 = f(f(x + y) * F2);
  x = f(x + t0);
  y = f(y + t0);

  let i = fastFloor(x);
  let j = fastFloor(y);
  const xi = f(x - i);
  const yi = f(y - j);
  const t = f(f(xi + yi) * G2);
  const x0 = f(xi - t);
  const y0 = f(yi - t);
  i = Math.imul(i, PRIME_X);
  j = Math.imul(j, PRIME_Y);
  seed |= 0;

  const a = f(f(0.5 - f(x0 * x0)) - f(y0 * y0));
  const n0 = a <= 0 ? 0 : f(pow4(a) * grad2(seed, i, j, x0, y0));

  const c = f(f(G2_3 * t) + f(N2_A + a));
  let n2 = 0;
  if (c > 0) {
    const x2 = f(x0 + N2_B);
    const y2 = f(y0 + N2_B);
    n2 = f(pow4(c) * grad2(seed, (i + PRIME_X) | 0, (j + PRIME_Y) | 0, x2, y2));
  }

  let n1: number;
  if (y0 > x0) {
    const x1 = f(x0 + G2);
    const y1 = f(y0 + N2_C);
    const b = f(f(0.5 - f(x1 * x1)) - f(y1 * y1));
    n1 = b <= 0 ? 0 : f(pow4(b) * grad2(seed, i, (j + PRIME_Y) | 0, x1, y1));
  } else {
    const x1 = f(x0 + N2_C);
    const y1 = f(y0 + G2);
    const b = f(f(0.5 - f(x1 * x1)) - f(y1 * y1));
    n1 = b <= 0 ? 0 : f(pow4(b) * grad2(seed, (i + PRIME_X) | 0, j, x1, y1));
  }
  return f(f(f(n0 + n1) + n2) * N2_SCALE);
}

/** FastNoiseLite `GetNoise(x, y, z)` with NoiseType.OpenSimplex2, no rotation and no fractal. */
export function openSimplex3D(seed: number, frequency: number, x: number, y: number, z: number): number {
  const fr = f(frequency);
  x = f(f(x) * fr);
  y = f(f(y) * fr);
  z = f(f(z) * fr);
  const r = f(f(f(x + y) + z) * R3);
  x = f(r - x);
  y = f(r - y);
  z = f(r - z);

  let i = fastRound(x);
  let j = fastRound(y);
  let k = fastRound(z);
  let x0 = f(x - i);
  let y0 = f(y - j);
  let z0 = f(z - k);
  let xs = Math.trunc(f(-1 - x0)) | 1;
  let ys = Math.trunc(f(-1 - y0)) | 1;
  let zs = Math.trunc(f(-1 - z0)) | 1;
  let ax0 = f(xs * -x0);
  let ay0 = f(ys * -y0);
  let az0 = f(zs * -z0);
  i = Math.imul(i, PRIME_X);
  j = Math.imul(j, PRIME_Y);
  k = Math.imul(k, PRIME_Z);
  seed |= 0;

  let value = 0;
  let a = f(f(0.6 - f(x0 * x0)) - f(f(y0 * y0) + f(z0 * z0)));
  for (let l = 0; ; l++) {
    if (a > 0) value = f(value + f(pow4(a) * grad3(seed, i, j, k, x0, y0, z0)));
    if (ax0 >= ay0 && ax0 >= az0) {
      let b = f(f(a + ax0) + ax0);
      if (b > 1) {
        b = f(b - 1);
        value = f(value + f(pow4(b) * grad3(seed, (i - Math.imul(xs, PRIME_X)) | 0, j, k, f(x0 + xs), y0, z0)));
      }
    } else if (ay0 > ax0 && ay0 >= az0) {
      let b = f(f(a + ay0) + ay0);
      if (b > 1) {
        b = f(b - 1);
        value = f(value + f(pow4(b) * grad3(seed, i, (j - Math.imul(ys, PRIME_Y)) | 0, k, x0, f(y0 + ys), z0)));
      }
    } else {
      let b = f(f(a + az0) + az0);
      if (b > 1) {
        b = f(b - 1);
        value = f(value + f(pow4(b) * grad3(seed, i, j, (k - Math.imul(zs, PRIME_Z)) | 0, x0, y0, f(z0 + zs))));
      }
    }
    if (l === 1) break;
    ax0 = f(0.5 - ax0);
    ay0 = f(0.5 - ay0);
    az0 = f(0.5 - az0);
    x0 = f(xs * ax0);
    y0 = f(ys * ay0);
    z0 = f(zs * az0);
    a = f(a + f(f(0.75 - ax0) - f(ay0 + az0)));
    i = (i + ((xs >> 1) & 0x1dde90c9)) | 0;
    j = (j + ((ys >> 1) & 0x43c42e4d)) | 0;
    k = (k + ((zs >> 1) & 0x668b6e2f)) | 0;
    xs = -xs;
    ys = -ys;
    zs = -zs;
    seed = ~seed;
  }
  return f(value * N3_SCALE);
}
