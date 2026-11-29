// Small pixel-art icons for Start screen samples that have no icon.png of their own: a golden isometric
// supply crate (the base GameSet) and a top-down twin-nacelle corvette (the demo ship). Pure RGBA, encoded as PNG.

import { encode } from 'fast-png';

type RGB = [number, number, number];

class Px {
  readonly data: Uint8Array;
  constructor(readonly w: number, readonly h: number) { this.data = new Uint8Array(w * h * 4); }
  set(x: number, y: number, c: RGB, a = 255): void {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = a;
  }
  png(): Uint8Array {
    return encode({ width: this.w, height: this.h, data: this.data, channels: 4, depth: 8 });
  }
}

const shade = (c: RGB, f: number): RGB => [Math.min(255, Math.round(c[0] * f)), Math.min(255, Math.round(c[1] * f)), Math.min(255, Math.round(c[2] * f))];

/** 48x48 isometric golden crate with dark banding and a light top. */
export function defaultGameSetIconPng(): Uint8Array {
  const S = 48;
  const px = new Px(S, S);
  const gold: RGB = [214, 160, 58];
  const band: RGB = [70, 52, 30];
  const cx = 24, top = 6, half = 18, edge = 9, height = 20;
  // Iso diamond top: points (cx, top), (cx+half, top+edge), (cx, top+2edge), (cx-half, top+edge)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = x - cx;
      const ty = top + edge - Math.abs(dx) * (edge / half);
      const by = top + edge + Math.abs(dx) * (edge / half);
      if (Math.abs(dx) <= half && y >= ty && y <= by) {
        const stripe = (Math.floor((x + 2 * (y - top)) / 4) % 3 === 0);
        px.set(x, y, stripe ? shade(gold, 1.05) : shade(gold, 1.22));
        continue;
      }
      // Side faces: below the top edges, down `height` pixels.
      if (Math.abs(dx) <= half && y > by && y <= by + height) {
        const left = dx < 0;
        const depth = y - by;
        const base = left ? shade(gold, 0.82) : shade(gold, 0.62);
        const rim = depth <= 1 || depth >= height - 1 || Math.abs(dx) >= half - 1 || Math.abs(dx) <= 0;
        const strap = depth > height / 2 - 2 && depth < height / 2 + 2;
        const diag = Math.abs((depth - height / 2) - (Math.abs(dx) - half / 2) * 0.9) < 1.2;
        px.set(x, y, rim || strap ? band : diag ? shade(base, 0.8) : base);
      }
    }
  }
  // Outline of the top diamond
  for (let i = 0; i <= half; i++) {
    const o = Math.round(i * edge / half);
    px.set(cx - i, top + edge - o, band); px.set(cx + i, top + edge - o, band);
    px.set(cx - i, top + edge + o, band); px.set(cx + i, top + edge + o, band);
  }
  return px.png();
}

/** 48x48 top-down twin-nacelle corvette: titanium/silver delta hull, cyan canopy and engine glow. */
export function corvetteIconPng(): Uint8Array {
  const S = 48;
  const px = new Px(S, S);
  const hull: RGB = [192, 198, 208];
  const dark: RGB = [86, 94, 108];
  const trim: RGB = [126, 138, 158];
  const canopy: RGB = [110, 210, 240];
  const glow: RGB = [96, 205, 255];
  const cy = 24;
  // Swept delta wings (x = 12..30)
  for (let x = 12; x <= 30; x++) {
    const t = (x - 12) / 18;
    const span = Math.round(18 * (1 - t * 0.72));
    for (let dy = -span; dy <= span; dy++) {
      const edge = Math.abs(dy) >= span - 1 || x === 12;
      px.set(x, cy + dy, edge ? dark : (x + Math.abs(dy)) % 4 === 0 ? shade(hull, 0.9) : trim);
    }
  }
  // Central fuselage (x = 9..41)
  for (let x = 9; x <= 41; x++) {
    const hw = x < 14 ? 4 : x < 28 ? 6 : Math.max(1, Math.round(6 * (1 - (x - 28) / 14)));
    for (let dy = -hw; dy <= hw; dy++) {
      const edge = Math.abs(dy) === hw || x === 9 || x === 41;
      px.set(x, cy + dy, edge ? dark : Math.abs(dy) <= 1 ? shade(hull, 1.08) : hull);
    }
  }
  // Panoramic cockpit canopy (x = 27..35)
  for (let x = 27; x <= 35; x++) {
    const cw = x <= 31 ? 2 : 1;
    for (let dy = -cw; dy <= cw; dy++) px.set(x, cy + dy, x === 35 ? dark : canopy);
  }
  // Twin outboard engine nacelles (y = cy ± 11, x = 8..22) + cyan exhaust glow
  for (const s of [-1, 1]) {
    const ny = cy + s * 11;
    for (let x = 8; x <= 22; x++) {
      for (let dy = -2; dy <= 2; dy++) {
        px.set(x, ny + dy, Math.abs(dy) === 2 || x === 8 || x === 22 ? dark : trim);
      }
    }
    for (let x = 5; x <= 7; x++) for (let dy = -1; dy <= 1; dy++) px.set(x, ny + dy, glow);
  }
  // Center exhaust glow + port/starboard wingtip nav lights
  for (let x = 6; x <= 8; x++) for (let dy = -2; dy <= 2; dy++) px.set(x, cy + dy, glow);
  px.set(14, cy - 17, [235, 72, 72]);
  px.set(14, cy + 17, [76, 224, 112]);
  return px.png();
}
