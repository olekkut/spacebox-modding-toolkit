import { describe, it, expect, afterEach } from 'vitest';
import { CompactColorPicker, hslToRgb, rgbToHsl } from '../src/ui/components/color-picker';
import { installMockDom } from './helpers/mock-dom';

describe('colour picker HSL', () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => { cleanup?.(); cleanup = null; });

  it('converts between RGB and HSL', () => {
    expect(rgbToHsl(255, 0, 0)).toEqual([0, 100, 50]);
    expect(rgbToHsl(128, 128, 128).slice(0, 2)).toEqual([0, 0]);
    expect(hslToRgb(120, 100, 50)).toEqual([0, 255, 0]);
    expect(hslToRgb(240, 100, 25)).toEqual([0, 0, 128]);
    for (const rgb of [[232, 163, 33], [48, 224, 255], [27, 30, 38]] as Array<[number, number, number]>) {
      const [h, s, l] = rgbToHsl(...rgb);
      const back = hslToRgb(h, s, l);
      back.forEach((v, i) => expect(Math.abs(v - rgb[i]!)).toBeLessThanOrEqual(1));
    }
  });

  it('shows HSL for the current colour and applies typed HSL values', () => {
    cleanup = installMockDom();
    const doc = (globalThis as any).document;
    const host = doc.createElement('div');
    const changes: string[] = [];
    const picker = new CompactColorPicker({ host, initialColor: '#ff0000', onChange: (hex) => changes.push(hex) });
    const [h, s, l] = ['.cp-h', '.cp-s', '.cp-l'].map((sel) => host.querySelector(sel) as HTMLInputElement);
    expect([h!.value, s!.value, l!.value]).toEqual(['0', '100', '50']);

    h!.value = '240';
    h!.dispatchEvent({ type: 'change' } as any);
    expect(picker.getHex()).toBe('#0000ff');
    expect(changes.at(-1)).toBe('#0000ff');
    expect((host.querySelector('.cp-hex') as HTMLInputElement).value).toBe('#0000ff');

    l!.value = '75';
    l!.dispatchEvent({ type: 'change' } as any);
    expect(picker.getHex()).toBe('#8080ff');
  });
});
