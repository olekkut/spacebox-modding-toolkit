// Asteroid shape roll: which shape an asteroid gets for a seed, and how many lobes and craters. Pure logic (no DOM,
// no Three.js). The roll follows the game's own order of random draws, so the same seed gives the same summary.

/** .NET `System.Random(seed)` (the seeded, reproducible generator: subtractive Knuth algorithm). */
export class DotNetRandom {
  private readonly seedArray = new Int32Array(56);
  private inext = 0;
  private inextp = 21;

  constructor(seed: number) {
    const s = seed | 0;
    const subtraction = s === -2147483648 ? 2147483647 : Math.abs(s);
    let mj = 161803398 - subtraction;
    this.seedArray[55] = mj;
    let mk = 1;
    let ii = 0;
    for (let i = 1; i < 55; i++) {
      ii += 21;
      if (ii >= 55) ii -= 55;
      this.seedArray[ii] = mk;
      mk = mj - mk;
      if (mk < 0) mk += 2147483647;
      mj = this.seedArray[ii]!;
    }
    for (let k = 1; k < 5; k++) {
      for (let i = 1; i < 56; i++) {
        let n = i + 30;
        if (n >= 55) n -= 55;
        this.seedArray[i] = (this.seedArray[i]! - this.seedArray[1 + n]!) | 0;
        if (this.seedArray[i]! < 0) this.seedArray[i] = (this.seedArray[i]! + 2147483647) | 0;
      }
    }
  }

  private internalSample(): number {
    let a = this.inext;
    let b = this.inextp;
    if (++a >= 56) a = 1;
    if (++b >= 56) b = 1;
    let r = (this.seedArray[a]! - this.seedArray[b]!) | 0;
    if (r === 2147483647) r--;
    if (r < 0) r = (r + 2147483647) | 0;
    this.seedArray[a] = r;
    this.inext = a;
    this.inextp = b;
    return r;
  }

  private sample(): number {
    return this.internalSample() * (1.0 / 2147483647);
  }

  /** Random integer in [0, maxValue). */
  next(maxValue: number): number;
  /** Random integer in [minValue, maxValue). */
  next(minValue: number, maxValue: number): number;
  next(a: number, b?: number): number {
    if (b === undefined) return Math.floor(this.sample() * a);
    return Math.floor(this.sample() * (b - a)) + a;
  }

  nextDouble(): number {
    return this.sample();
  }

  /** Random 32-bit float in [0, 1). */
  nextSingle(): number {
    return Math.fround(this.sample());
  }
}

export type AsteroidShapeKind = 'Blob' | 'Double' | 'Torus';

/** Shape block of an asteroid JSON; every field is optional and falls back to the game's defaults. */
export interface AsteroidShapeSettings {
  Chance?: number;
  Lobes?: { Chance?: number; MinCount?: number; MaxCount?: number };
  Double?: { Chance?: number };
  Torus?: { Chance?: number };
  Bite?: { Chance?: number };
  Craters?: { MinCount?: number; MaxCount?: number };
  [key: string]: unknown;
}

export interface AsteroidShapeSummary {
  /** null = the classic sphere-noise asteroid (no Shape block, or the chance roll failed). */
  kind: AsteroidShapeKind | null;
  lobes: number;
  bite: boolean;
  craters: number;
  /** The text the editor shows under the preview, e.g. "Shape: Blob, 2 lobes, 1 craters". */
  description: string;
}

const CLASSIC: AsteroidShapeSummary = { kind: null, lobes: 0, bite: false, craters: 0, description: 'Shape: classic (sphere noise)' };

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const count = (r: DotNetRandom, min: number, max: number): number => r.next(Math.min(min, max), Math.max(min, max) + 1);
const dir = (r: DotNetRandom): void => { r.nextDouble(); r.nextDouble(); };

/** Rolls the shape of an asteroid for a seed and returns what the game reports about it. */
export function rollAsteroidShape(shape: AsteroidShapeSettings | null | undefined, seed: number): AsteroidShapeSummary {
  if (!shape || typeof shape !== 'object') return CLASSIC;
  if (new DotNetRandom((seed ^ 0x6a09e667) | 0).next(100) >= num(shape.Chance, 100)) return CLASSIC;

  const r = new DotNetRandom((seed ^ 0x3c6ef372) | 0);
  r.nextDouble(); r.nextDouble(); r.nextDouble(); // random rotation

  let kind: AsteroidShapeKind;
  if (r.next(100) < num(shape.Torus?.Chance, 0)) kind = 'Torus';
  else if (r.next(100) < num(shape.Double?.Chance, 0)) kind = 'Double';
  else kind = 'Blob';

  let lobes = 0;
  if (kind === 'Torus') {
    r.nextDouble(); // tube size
  } else if (kind === 'Double') {
    r.nextDouble(); r.nextDouble(); // two body sizes
    dir(r);
    for (let i = 0; i < 6; i++) r.nextDouble(); // axis stretch of both bodies
  } else {
    for (let i = 0; i < 3; i++) r.nextDouble(); // body stretch
    if (r.next(100) < num(shape.Lobes?.Chance, 50)) {
      lobes = count(r, num(shape.Lobes?.MinCount, 1), num(shape.Lobes?.MaxCount, 3));
      for (let i = 0; i < lobes; i++) {
        r.nextDouble(); // size
        dir(r);
        for (let k = 0; k < 3; k++) r.nextDouble(); // stretch
      }
    }
  }

  let bite = false;
  if (r.next(100) < num(shape.Bite?.Chance, 0)) {
    bite = true;
    r.nextDouble(); // size
    dir(r);
    r.next(2); // cone or sphere cut
  }

  const craters = count(r, num(shape.Craters?.MinCount, 0), num(shape.Craters?.MaxCount, 3));
  for (let i = 0; i < craters; i++) {
    r.nextDouble(); // size
    dir(r);
  }

  let description = `Shape: ${kind}`;
  if (lobes > 0) description += `, ${lobes} lobes`;
  if (bite) description += ', bite';
  if (craters > 0) description += `, ${craters} craters`;
  return { kind, lobes, bite, craters, description };
}
