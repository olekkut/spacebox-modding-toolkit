import { describe, it, expect } from 'vitest';
import { encode } from 'fast-png';
import { decodePngToRgba } from '../src/core/model-studio';

describe('decodePngToRgba sub-byte depths', () => {
  it('unpacks a 4-bit indexed image to its palette colours', () => {
    // 3x2 image, indices: row0 = 0,1,2  row1 = 2,1,0 (rows padded to whole bytes)
    const data = Uint8Array.from([0x01, 0x20, 0x21, 0x00]);
    const png = encode({ width: 3, height: 2, data, depth: 4, channels: 1, palette: [[255, 0, 0], [0, 255, 0], [0, 0, 255]] } as never);
    const px = decodePngToRgba(png, 3, 2);
    const at = (x: number, y: number) => Array.from(px.slice((y * 3 + x) * 4, (y * 3 + x) * 4 + 4));
    expect(at(0, 0)).toEqual([255, 0, 0, 255]);
    expect(at(1, 0)).toEqual([0, 255, 0, 255]);
    expect(at(2, 0)).toEqual([0, 0, 255, 255]);
    expect(at(0, 1)).toEqual([0, 0, 255, 255]);
    expect(at(2, 1)).toEqual([255, 0, 0, 255]);
  });
});
