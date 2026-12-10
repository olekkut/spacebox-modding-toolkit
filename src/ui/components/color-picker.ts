// Docked inline HSV Color Picker + Hex/RGB/HSL + Contextual ("This Texture / Recent / Presets") swatches.
import { extractTexturePalette, hsvToRgb, rgbToHsv } from '../../core/pixel-paint';

export const PRESET_COLORS: readonly string[] = [
  '#1b1e26', '#2b303a', '#434a57', '#677182', '#94a0b2', '#cfd8e3', '#f2f5fa', '#7a4b31',
  '#b86f43', '#e8a321', '#f5d24c', '#d95b2b', '#e04850', '#5ec27a', '#68f848', '#30e0ff',
  '#2f7fd1', '#7866e8', '#c66bf2', '#ff8c24', '#0e4f66', '#4a2323', '#3b4a26', '#ffffff',
];

const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);
const toHex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

const parseHex = (hex: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** RGB 0-255 to HSL with hue 0-360 and saturation/lightness 0-100. */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === rn ? ((gn - bn) / d) % 6 : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s * 100, l * 100];
}

/** HSL (hue 0-360, saturation/lightness 0-100) to RGB 0-255. */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const hn = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  const [r1, g1, b1] =
    hn < 60 ? [c, x, 0] : hn < 120 ? [x, c, 0] : hn < 180 ? [0, c, x] : hn < 240 ? [0, x, c] : hn < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
}

export interface CompactColorPickerOptions {
  host: HTMLElement;
  initialColor?: string;
  initialOpacity?: number;
  onChange: (hex: string, opacity: number) => void;
  onPickTool?: () => void;
  /** Show the This Texture / Recent / Palette swatch tabs (default true). Off where a window lists swatches itself. */
  swatches?: boolean;
}

export class CompactColorPicker {
  private host: HTMLElement;
  private onChange: (hex: string, opacity: number) => void;
  private onPickTool?: () => void;
  private h = 38;
  private s = 0.85;
  private v = 0.91;
  private opacity = 1;
  private hex = '#e8a321';
  private activeTab: 'current' | 'recent' | 'presets' = 'current';
  private currentPaletteCache: string[] | null = [];
  private currentRgba: Uint8Array | null = null;
  /** Colours of the texture being edited, worked out only when the "This Texture" tab shows them (a 2048 px texture is 4 million pixels). */
  private get currentPalette(): string[] {
    this.currentPaletteCache ??= this.currentRgba ? extractTexturePalette(this.currentRgba, 20) : [];
    return this.currentPaletteCache;
  }
  private recent: string[] = ['#e8a321', '#30e0ff', '#cfd8e3', '#2b303a', '#e04850', '#68f848'];
  private svCanvas!: HTMLCanvasElement;
  private hueInput!: HTMLInputElement;
  private alphaInput!: HTMLInputElement;
  private hexInput!: HTMLInputElement;
  private rgbInputs: HTMLInputElement[] = [];
  private hslInputs: HTMLInputElement[] = [];
  private previewChip!: HTMLElement;
  private svMarker!: HTMLElement;
  private swatchBox!: HTMLElement;
  private draggingSv = false;
  private showSwatches: boolean;

  constructor(opts: CompactColorPickerOptions) {
    this.host = opts.host;
    this.showSwatches = opts.swatches !== false;
    this.onChange = opts.onChange;
    this.onPickTool = opts.onPickTool;
    this.opacity = clamp(opts.initialOpacity ?? 1, 0, 1);
    this.setColor(opts.initialColor ?? '#e8a321', this.opacity, true);
    this.render();
  }

  public getHex(): string {
    return this.hex;
  }

  public getOpacity(): number {
    return this.opacity;
  }

  public setColor(hex: string, opacity?: number, silent = false): void {
    const rgb = parseHex(hex);
    if (!rgb) return;
    const [nh, ns, nv] = rgbToHsv(rgb[0], rgb[1], rgb[2]);
    if (ns > 0.01) this.h = nh;
    else if (nv > 0.01 && this.h === 0) this.h = nh;
    this.s = ns;
    this.v = nv;
    this.hex = toHex(rgb[0], rgb[1], rgb[2]);
    if (opacity !== undefined) this.opacity = clamp(opacity, 0, 1);
    this.syncUi();
    if (!silent) this.onChange(this.hex, this.opacity);
  }

  public setOpacity(opacity: number, silent = false): void {
    this.opacity = clamp(opacity, 0, 1);
    this.syncUi();
    if (!silent) this.onChange(this.hex, this.opacity);
  }

  public recordRecent(hex: string): void {
    const rgb = parseHex(hex);
    if (!rgb) return;
    const clean = toHex(rgb[0], rgb[1], rgb[2]);
    this.recent = [clean, ...this.recent.filter((c) => c !== clean)].slice(0, 16);
    if (this.activeTab === 'recent') this.renderSwatches();
  }

  public setCurrentTexture(rgba: Uint8Array | null | undefined): void {
    this.currentRgba = rgba ?? null;
    this.currentPaletteCache = null;
    if (this.activeTab === 'current') this.renderSwatches();
  }

  private render(): void {
    this.host.innerHTML = `
      <div class="cp-wrap">
        <div class="cp-sv-box">
          <canvas class="cp-sv" width="180" height="92"></canvas>
          <div class="cp-sv-dot"></div>
        </div>
        <div class="cp-bars">
          <div class="cp-chip" title="Current color"></div>
          <div class="cp-sliders">
            <input type="range" class="cp-hue" min="0" max="360" step="1" title="Hue" />
            <input type="range" class="cp-alpha" min="1" max="100" step="1" title="Opacity %" />
          </div>
          ${this.onPickTool ? '<button type="button" class="cp-eye-btn" title="Eyedropper [I]">Pick</button>' : ''}
        </div>
        <div class="cp-inputs">
          <label class="cp-hex-wrap"><span>Hex</span><input type="text" class="cp-hex mono" maxlength="7" /></label>
          <label class="st-axis ax"><span>R</span><input type="number" class="cp-r" min="0" max="255" /></label>
          <label class="st-axis ay"><span>G</span><input type="number" class="cp-g" min="0" max="255" /></label>
          <label class="st-axis az"><span>B</span><input type="number" class="cp-b" min="0" max="255" /></label>
        </div>
        <div class="cp-inputs cp-hsl">
          <span class="cp-row-tag" title="Hue in degrees, saturation and lightness in %">HSL</span>
          <label class="st-axis" title="Hue (0-360)"><span>H</span><input type="number" class="cp-h" min="0" max="360" /></label>
          <label class="st-axis" title="Saturation (0-100%)"><span>S</span><input type="number" class="cp-s" min="0" max="100" /></label>
          <label class="st-axis" title="Lightness (0-100%)"><span>L</span><input type="number" class="cp-l" min="0" max="100" /></label>
        </div>
        <div class="cp-tabs"${this.showSwatches ? '' : ' style="display:none"'}>
          <button type="button" data-cptab="current" class="on">This Texture</button>
          <button type="button" data-cptab="recent">Recent</button>
          <button type="button" data-cptab="presets">Palette</button>
        </div>
        <div class="cp-swatches"${this.showSwatches ? '' : ' style="display:none"'}></div>
      </div>
    `;

    this.svCanvas = this.host.querySelector('.cp-sv') as HTMLCanvasElement;
    this.svMarker = this.host.querySelector('.cp-sv-dot') as HTMLElement;
    this.hueInput = this.host.querySelector('.cp-hue') as HTMLInputElement;
    this.alphaInput = this.host.querySelector('.cp-alpha') as HTMLInputElement;
    this.hexInput = this.host.querySelector('.cp-hex') as HTMLInputElement;
    this.rgbInputs = ['.cp-r', '.cp-g', '.cp-b'].map((sel) => this.host.querySelector(sel) as HTMLInputElement);
    this.hslInputs = ['.cp-h', '.cp-s', '.cp-l'].map((sel) => this.host.querySelector(sel) as HTMLInputElement);
    this.previewChip = this.host.querySelector('.cp-chip') as HTMLElement;
    this.swatchBox = this.host.querySelector('.cp-swatches') as HTMLElement;

    const updateSvFromPointer = (ev: PointerEvent) => {
      const r = this.svCanvas.getBoundingClientRect();
      this.s = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
      this.v = clamp(1 - (ev.clientY - r.top) / Math.max(1, r.height), 0, 1);
      const [cr, cg, cb] = hsvToRgb(this.h, this.s, this.v);
      this.hex = toHex(cr, cg, cb);
      this.syncUi();
      this.onChange(this.hex, this.opacity);
    };

    this.svCanvas.addEventListener('pointerdown', (e) => {
      this.draggingSv = true;
      (e.target as Element).setPointerCapture?.(e.pointerId);
      updateSvFromPointer(e);
    });
    this.svCanvas.addEventListener('pointermove', (e) => {
      if (this.draggingSv) updateSvFromPointer(e);
    });
    this.svCanvas.addEventListener('pointerup', () => {
      if (this.draggingSv) {
        this.draggingSv = false;
        this.recordRecent(this.hex);
      }
    });

    this.hueInput.addEventListener('input', () => {
      this.h = Number(this.hueInput.value) || 0;
      const [cr, cg, cb] = hsvToRgb(this.h, this.s, this.v);
      this.hex = toHex(cr, cg, cb);
      this.syncUi();
      this.onChange(this.hex, this.opacity);
    });

    this.alphaInput.addEventListener('input', () => {
      this.opacity = clamp((Number(this.alphaInput.value) || 100) / 100, 0.01, 1);
      this.syncUi();
      this.onChange(this.hex, this.opacity);
    });

    this.hexInput.addEventListener('change', () => {
      const rgb = parseHex(this.hexInput.value);
      if (rgb) {
        this.setColor(toHex(rgb[0], rgb[1], rgb[2]), this.opacity);
        this.recordRecent(this.hex);
      } else {
        this.hexInput.value = this.hex;
      }
    });

    const onRgb = () => {
      const r = clamp(Number(this.rgbInputs[0]!.value) || 0, 0, 255);
      const g = clamp(Number(this.rgbInputs[1]!.value) || 0, 0, 255);
      const b = clamp(Number(this.rgbInputs[2]!.value) || 0, 0, 255);
      this.setColor(toHex(r, g, b), this.opacity);
      this.recordRecent(this.hex);
    };
    this.rgbInputs.forEach((inp) => inp.addEventListener('change', onRgb));

    const onHsl = () => {
      const hh = clamp(Number(this.hslInputs[0]?.value) || 0, 0, 360);
      const ss = clamp(Number(this.hslInputs[1]?.value) || 0, 0, 100);
      const ll = clamp(Number(this.hslInputs[2]?.value) || 0, 0, 100);
      const [r, g, b] = hslToRgb(hh, ss, ll);
      this.setColor(toHex(r, g, b), this.opacity);
      // Greys carry no hue in RGB; keep the one that was typed.
      if (ss === 0 || ll === 0 || ll === 100) {
        this.h = hh % 360;
        this.syncUi();
      }
      this.recordRecent(this.hex);
    };
    this.hslInputs.forEach((inp) => inp?.addEventListener('change', onHsl));

    this.host.querySelector('.cp-eye-btn')?.addEventListener('click', () => this.onPickTool?.());

    this.host.querySelectorAll<HTMLButtonElement>('[data-cptab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.cptab as 'current' | 'recent' | 'presets';
        if (!tab) return;
        this.activeTab = tab;
        this.host.querySelectorAll('[data-cptab]').forEach((b) => b.classList.toggle('on', b === btn));
        this.renderSwatches();
      });
    });

    this.swatchBox.addEventListener('click', (e) => {
      const sw = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cpcol]');
      if (!sw?.dataset.cpcol) return;
      this.setColor(sw.dataset.cpcol, this.opacity);
    });

    this.syncUi();
    this.renderSwatches();
  }

  private drawSvCanvas(): void {
    if (!this.svCanvas || typeof this.svCanvas.getContext !== 'function') return;
    const ctx = this.svCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.svCanvas.width;
    const h = this.svCanvas.height;
    const [hr, hg, hb] = hsvToRgb(this.h, 1, 1);
    ctx.fillStyle = `rgb(${hr},${hg},${hb})`;
    ctx.fillRect(0, 0, w, h);

    const gW = ctx.createLinearGradient(0, 0, w, 0);
    gW.addColorStop(0, '#ffffff');
    gW.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gW;
    ctx.fillRect(0, 0, w, h);

    const gB = ctx.createLinearGradient(0, 0, 0, h);
    gB.addColorStop(0, 'rgba(0,0,0,0)');
    gB.addColorStop(1, '#000000');
    ctx.fillStyle = gB;
    ctx.fillRect(0, 0, w, h);
  }

  private renderSwatches(): void {
    if (!this.swatchBox) return;
    const list =
      this.activeTab === 'current'
        ? this.currentPalette.length
          ? this.currentPalette
          : this.recent
        : this.activeTab === 'recent'
        ? this.recent
        : PRESET_COLORS;
    this.swatchBox.innerHTML = list
      .map(
        (c) =>
          `<button type="button" class="cp-sw${c === this.hex ? ' on' : ''}" data-cpcol="${c}" style="background:${c}" title="${c}"></button>`,
      )
      .join('');
  }

  private syncUi(): void {
    if (!this.svCanvas) return;
    this.drawSvCanvas();
    const [r, g, b] = hsvToRgb(this.h, this.s, this.v);
    this.hex = toHex(r, g, b);
    this.svMarker.style.left = `${(this.s * 100).toFixed(1)}%`;
    this.svMarker.style.top = `${((1 - this.v) * 100).toFixed(1)}%`;
    this.hueInput.value = String(Math.round(this.h));
    this.alphaInput.value = String(Math.round(this.opacity * 100));
    this.hexInput.value = this.hex;
    if (this.rgbInputs[0]) this.rgbInputs[0].value = String(r);
    if (this.rgbInputs[1]) this.rgbInputs[1].value = String(g);
    if (this.rgbInputs[2]) this.rgbInputs[2].value = String(b);
    const [hh, ss, ll] = rgbToHsl(r, g, b);
    const hueOut = ss > 0 ? hh : this.h;
    if (this.hslInputs[0]) this.hslInputs[0].value = String(Math.round(hueOut) % 360);
    if (this.hslInputs[1]) this.hslInputs[1].value = String(Math.round(ss));
    if (this.hslInputs[2]) this.hslInputs[2].value = String(Math.round(ll));
    this.previewChip.style.background = `rgba(${r},${g},${b},${this.opacity.toFixed(2)})`;
  }

  public destroy(): void {
    this.host.innerHTML = '';
  }
}
