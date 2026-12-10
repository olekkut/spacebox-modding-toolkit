// Formats a world position (1 unit = 1 block) as texel coordinates, 16 per block,
// in the same units the inspector uses for position.

const texel = (n: number): string => {
  const r = Math.round(n * 160) / 10;
  return Object.is(r, -0) ? '0' : String(r);
};

/** "x 4, y -8, z 2.5"; pass y = null for a floor point. */
export function formatTexelPoint(x: number, y: number | null, z: number): string {
  return y === null ? `x ${texel(x)}, z ${texel(z)}` : `x ${texel(x)}, y ${texel(y)}, z ${texel(z)}`;
}
