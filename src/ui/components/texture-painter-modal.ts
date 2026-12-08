// 2D Pixel Texture Painter Modal for Items & Texture Pack overrides.
import { escapeHtml } from '../../core/syntax-highlight';
import {
  STUDIO_TEX_SIZES,
  encodeLayerPng,
  layerHasPixels,
  readPixel,
  resizeProjectTexture,
  type RGBA,
  type StudioTexSize,
  type StudioTexture,
  type TextureLayer,
} from '../../core/model-studio';
import {
  applyShapeTool,
  bucketFill,
  previewShapePixels,
  recolorRgba,
  shiftTexturePixels,
  stampBrushDab,
  strokeBrushLine,
  type PixelPaintOpts,
  type PixelTool,
  type SymmetryMode,
} from '../../core/pixel-paint';
import type { ItemJSON } from '../../core/items';
import { ItemPreview } from '../preview/item-preview';
import { CompactColorPicker } from './color-picker';
import { iconSvg } from './icons';

export interface TexturePainterOptions {
  title: string;
  subtitle?: string;
  width: number;
  height: number;
  initialOn: Uint8Array;
  initialEm?: Uint8Array;
  allowEmissionLayer?: boolean;
  /** Optional item metadata to show a live 3D rotating item sprite preview in the right dock. */
  itemPreview?: ItemJSON;
  onSave?: (res: TexturePainterResult) => void;
}

export interface TexturePainterResult {
  width: number;
  height: number;
  on: Uint8Array;
  em?: Uint8Array;
  pngBytes: Uint8Array;
  emPngBytes?: Uint8Array;
}

interface PaintSnapshot {
  width: number;
  height: number;
  on: Uint8Array;
  em: Uint8Array;
}

const ZOOM_STEPS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32] as const;


const hexToRgba = (hex: string): RGBA => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [232, 163, 33, 255];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
};

const rgbaToHex = (c: RGBA): string =>
  '#' + [c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, '0')).join('');

function cloneBuffer(src: Uint8Array | undefined, len: number): Uint8Array {
  const out = new Uint8Array(len);
  if (src) out.set(src.subarray(0, len));
  return out;
}

export class TexturePainterModal {
  static open(opts: TexturePainterOptions): Promise<TexturePainterResult | null> {
    return new Promise((resolve) => {
      const modal = new TexturePainterModal(opts, resolve);
      modal.mount();
    });
  }

  private backdrop: HTMLElement | null = null;
  private tex: StudioTexture;
  private initialSnap: PaintSnapshot;
  private undoStack: PaintSnapshot[] = [];
  private redoStack: PaintSnapshot[] = [];
  private activeLayer: TextureLayer = 'on';
  private tool: PixelTool = 'brush';
  private brushSize = 1;
  private opacity = 1;
  private strength = 0.25;
  private shadeDir: 'lighten' | 'darken' = 'lighten';
  private fillShapes = false;
  private symmetry: SymmetryMode = 'off';
  private lockAlpha = false;
  private showGrid = true;
  private zoom: number | 'fit' = 'fit';
  private compareHeld = false;
  private colorHex = '#e8a321';
  private colorPicker: CompactColorPicker | null = null;
  private itemPreview: ItemPreview | null = null;
  private pxBuffer = document.createElement('canvas');

  private painting = false;
  private visited: Set<number> | null = null;
  private startPx: [number, number] | null = null;
  private lastPx: [number, number] | null = null;
  private hoverPx: [number, number] | null = null;
  private panning: { startX: number; startY: number; scrollLeft: number; scrollTop: number } | null = null;
  private spaceHeld = false;
  private recolorOpen = false;
  private recolorBase: PaintSnapshot | null = null;
  private liveTimer = 0;
  private cleanupWindow: Array<() => void> = [];

  private constructor(
    private opts: TexturePainterOptions,
    private resolve: (res: TexturePainterResult | null) => void,
  ) {
    const w = Math.max(8, Math.round(opts.width || 16));
    const h = Math.max(8, Math.round(opts.height || 16));
    const byteLen = w * h * 4;
    const on = cloneBuffer(opts.initialOn, byteLen);
    const em = cloneBuffer(opts.initialEm, byteLen);
    this.tex = {
      width: w,
      height: h,
      on,
      off: on.slice(),
      em,
    };
    this.initialSnap = { width: w, height: h, on: on.slice(), em: em.slice() };
  }

  private snap(): PaintSnapshot {
    return { width: this.tex.width, height: this.tex.height, on: this.tex.on.slice(), em: this.tex.em.slice() };
  }

  private restoreSnap(s: PaintSnapshot): void {
    this.tex.width = s.width;
    this.tex.height = s.height;
    this.tex.on = s.on.slice();
    this.tex.off = s.on.slice();
    this.tex.em = s.em.slice();
    const sel = this.q<HTMLSelectElement>('#tpm-size');
    if (sel) sel.value = String(s.width);
  }

  private pushUndo(): void {
    this.undoStack.push(this.snap());
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack.length = 0;
    this.updateUndoButtons();
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.snap());
    this.restoreSnap(prev);
    this.refreshAfterChange();
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.snap());
    this.restoreSnap(next);
    this.refreshAfterChange();
  }

  private updateUndoButtons(): void {
    const u = this.q<HTMLButtonElement>('#tpm-undo');
    const r = this.q<HTMLButtonElement>('#tpm-redo');
    if (u) u.disabled = this.undoStack.length === 0;
    if (r) r.disabled = this.redoStack.length === 0;
  }

  private q<T extends HTMLElement>(sel: string): T | null {
    return this.backdrop?.querySelector(sel) as T | null;
  }

  private mount(): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'tp-modal-backdrop';
    this.backdrop = backdrop;

    const sizes = new Set<number>(STUDIO_TEX_SIZES);
    sizes.add(this.tex.width);
    const sortedSizes = Array.from(sizes).sort((a, b) => a - b);
    const sizeOpts = sortedSizes
      .map((s) => `<option value="${s}" ${s === this.tex.width ? 'selected' : ''}>${s}x${s}</option>`)
      .join('');

    const layerHtml = this.opts.allowEmissionLayer
      ? `<div class="seg" id="tpm-layers">
          <button type="button" data-layer="on" class="on">Active</button>
          <button type="button" data-layer="em">Emissions</button>
        </div>`
      : '';

    backdrop.innerHTML = `
      <div class="tp-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(this.opts.title)}">
        <div class="dcc-pane-hdr" style="padding:4px 10px;gap:8px;min-height:32px;background:var(--panel2);border-bottom:1px solid var(--line);">
          <div style="display:flex;align-items:baseline;gap:8px;min-width:0;">
            <span style="font-size:12px;font-weight:600;color:var(--text);text-transform:none;">${escapeHtml(this.opts.title)}</span>
            ${this.opts.subtitle ? `<span class="mono" style="font-size:10.5px;color:var(--dim);text-transform:none;font-weight:400;">${escapeHtml(this.opts.subtitle)}</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:6px;margin-left:auto;text-transform:none;font-weight:400;">
            ${layerHtml}
            <label style="font-size:10.5px;color:var(--dim);display:inline-flex;align-items:center;gap:4px;">Res
              <select id="tpm-size" class="dcc-input" style="width:auto;height:22px;font-size:10.5px;padding:0 4px;">${sizeOpts}</select>
            </label>
            <button type="button" id="tpm-undo" class="dcc-icon-btn" disabled>Undo</button>
            <button type="button" id="tpm-redo" class="dcc-icon-btn" disabled>Redo</button>
            <button type="button" id="tpm-recolor-btn" class="dcc-icon-btn">Recolor</button>
            <button type="button" id="tpm-compare" class="dcc-icon-btn" title="Hold to compare against original">${iconSvg('compare', 11)} Compare</button>
            <button type="button" id="tpm-cancel" class="dcc-icon-btn">Cancel</button>
            <button type="button" id="tpm-save" class="dcc-icon-btn primary">Apply &amp; Save</button>
          </div>
        </div>

        <div id="tpm-recolor-bar" style="display:none;align-items:center;gap:10px;padding:5px 10px;background:var(--panel2);border-bottom:1px solid var(--line);font-size:11px;color:var(--dim);">
          <span>Recolor Layer:</span>
          <label>Hue <input id="tpm-rc-h" type="range" min="-180" max="180" value="0" style="width:90px;accent-color:var(--accent);" /><span id="tpm-rc-hv" class="mono">0°</span></label>
          <label>Sat <input id="tpm-rc-s" type="range" min="-100" max="100" value="0" style="width:80px;accent-color:var(--accent);" /><span id="tpm-rc-sv" class="mono">0%</span></label>
          <label>Val <input id="tpm-rc-v" type="range" min="-100" max="100" value="0" style="width:80px;accent-color:var(--accent);" /><span id="tpm-rc-vv" class="mono">0%</span></label>
          <button type="button" id="tpm-rc-apply" class="dcc-icon-btn primary">Commit</button>
          <button type="button" id="tpm-rc-reset" class="dcc-icon-btn">Reset</button>
        </div>

        <div style="flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 275px;">
          <div style="display:flex;flex-direction:column;min-width:0;min-height:0;border-right:1px solid var(--line);">
            <div class="tp-opts">
              <label>Px <input id="tpm-px" type="number" min="1" max="16" value="1" style="width:36px;" /></label>
              <label>Op <input id="tpm-op" type="range" min="5" max="100" step="5" value="100" /><span id="tpm-op-val" class="mono">100%</span></label>
              <label id="tpm-str-wrap" style="display:none">Str <input id="tpm-str" type="range" min="5" max="100" step="5" value="25" /></label>
              <button type="button" id="tpm-shade-dir" style="display:none">Lighten</button>
              <label id="tpm-fill-wrap" style="display:none"><input id="tpm-shape-fill" type="checkbox" /> Fill</label>
              <label>Sym
                <select id="tpm-sym">
                  <option value="off">Off</option>
                  <option value="h">H</option>
                  <option value="v">V</option>
                  <option value="quad">Quad</option>
                </select>
              </label>
              <label><input id="tpm-lock" type="checkbox" /> Lock α</label>
              <label><input id="tpm-grid" type="checkbox" checked /> Grid</label>
              <label style="margin-left:auto;">Zoom
                <select id="tpm-zoom">
                  <option value="fit" selected>Fit</option>
                  ${ZOOM_STEPS.map((z) => `<option value="${z}">${z}x</option>`).join('')}
                </select>
              </label>
            </div>
            <div class="tp-split" style="flex:1;min-height:0;">
              <div class="tp-rail" id="tpm-tools">
                <button type="button" data-tool="brush" class="on" title="Brush [B]">${iconSvg('brush', 13)}</button>
                ${this.opts.allowEmissionLayer ? `<button type="button" data-tool="glow" title="Glow Pen [G]">${iconSvg('glow', 13)}</button>` : ''}
                <button type="button" data-tool="eraser" title="Eraser [E]">${iconSvg('eraser', 13)}</button>
                <button type="button" data-tool="fill" title="Bucket Fill [F]">${iconSvg('fill', 13)}</button>
                <button type="button" data-tool="line" title="Line [L]">${iconSvg('lineTool', 13)}</button>
                <button type="button" data-tool="rect" title="Rectangle [R]">${iconSvg('rectTool', 13)}</button>
                <button type="button" data-tool="circle" title="Circle / Ellipse [O]">${iconSvg('circleTool', 13)}</button>
                <button type="button" data-tool="shade" title="Lighten / Darken Brush [S]">${iconSvg('shade', 13)}</button>
                <button type="button" data-tool="noise" title="Noise / Texturize Brush [N]">${iconSvg('noise', 13)}</button>
                <button type="button" data-tool="eyedropper" title="Eyedropper [I]">${iconSvg('eyedropper', 13)}</button>
                <button type="button" data-tool="shift" title="Drag to shift/wrap texture pixels">${iconSvg('shift', 13)}</button>
              </div>
              <div class="tp-stage-col" style="background:#111114;">
                <div id="tpm-canvas-wrap" style="flex:1;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:12px;">
                  <canvas id="tpm-canvas" style="image-rendering:pixelated;border:1px solid var(--line2);cursor:crosshair;"></canvas>
                  <div id="tpm-readout" class="muted mono" style="font-size:11px;margin-top:6px;min-height:15px;"></div>
                </div>
              </div>
            </div>
          </div>

          <aside style="display:flex;flex-direction:column;min-width:0;min-height:0;overflow-y:auto;background:var(--panel);">
            <div style="border-bottom:1px solid var(--line);background:#141416;">
              <div class="dcc-pane-hdr" style="min-height:22px;padding:1px 8px;">
                <span>${this.opts.itemPreview ? 'Live 3D Preview' : 'Tile Seam Preview'}</span>
              </div>
              <div id="tpm-preview-host" style="height:150px;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;">
                ${this.opts.itemPreview ? '' : '<canvas id="tpm-tile-preview" width="132" height="132" style="image-rendering:pixelated;border:1px solid var(--line2);background:#141416;"></canvas>'}
              </div>
            </div>
            <div id="tpm-cp-host" style="flex:1;min-height:0;"></div>
          </aside>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const cpHost = this.q('#tpm-cp-host');
    if (cpHost) {
      this.colorPicker = new CompactColorPicker({
        host: cpHost,
        initialColor: this.colorHex,
        initialOpacity: this.opacity,
        onChange: (hex, op) => {
          this.colorHex = hex;
          this.opacity = Math.max(0.05, Math.min(1, op));
          const opRange = this.q<HTMLInputElement>('#tpm-op');
          const opVal = this.q('#tpm-op-val');
          const pct = String(Math.round(this.opacity * 100));
          if (opRange) opRange.value = pct;
          if (opVal) opVal.textContent = `${pct}%`;
        },
        onPickTool: () => this.setTool('eyedropper'),
      });
      this.colorPicker.setCurrentTexture(this.tex[this.activeLayer]);
    }

    if (this.opts.itemPreview) {
      const prevHost = this.q('#tpm-preview-host');
      if (prevHost) {
        this.itemPreview = new ItemPreview(prevHost, { autoRotate: true });
        this.syncLivePreview();
      }
    }

    this.bindEvents();
    this.renderCanvas();
    this.renderTilePreview();
  }

  private setTool(tool: PixelTool): void {
    this.tool = tool;
    this.backdrop?.querySelectorAll<HTMLButtonElement>('#tpm-tools button[data-tool]').forEach((b) =>
      b.classList.toggle('on', b.dataset.tool === tool),
    );
    const sw = this.q('#tpm-str-wrap');
    if (sw) sw.style.display = tool === 'shade' || tool === 'noise' ? '' : 'none';
    const sd = this.q('#tpm-shade-dir');
    if (sd) sd.style.display = tool === 'shade' ? '' : 'none';
    const fw = this.q('#tpm-fill-wrap');
    if (fw) fw.style.display = tool === 'rect' || tool === 'circle' ? '' : 'none';
  }

  private paintOpts(): PixelPaintOpts {
    return {
      tool: this.tool,
      color: hexToRgba(this.colorHex),
      size: this.brushSize,
      opacity: this.opacity,
      strength: this.strength,
      shadeDir: this.shadeDir,
      fillShapes: this.fillShapes,
      lockAlpha: this.lockAlpha,
      symmetry: this.symmetry,
      symmetryBounds: [0, 0, this.tex.width, this.tex.height],
      layer: this.activeLayer,
      eraseAllLayers: this.tool === 'eraser',
    };
  }

  private effectiveZoom(): number {
    if (this.zoom !== 'fit') return this.zoom;
    const wrap = this.q('#tpm-canvas-wrap');
    const aw = Math.max(160, (wrap?.clientWidth || 440) - 28);
    const ah = Math.max(160, (wrap?.clientHeight || 420) - 34);
    const z = Math.min(Math.floor(aw / this.tex.width), Math.floor(ah / this.tex.height));
    return Math.max(1, Math.min(24, z || 4));
  }

  private renderCanvas(): void {
    const c2d = this.q<HTMLCanvasElement>('#tpm-canvas');
    if (!c2d) return;
    const { width, height } = this.tex;
    const z = this.effectiveZoom();
    c2d.width = width * z;
    c2d.height = height * z;

    const src =
      this.compareHeld && this.initialSnap.width === width && this.initialSnap.height === height
        ? this.activeLayer === 'em'
          ? this.initialSnap.em
          : this.initialSnap.on
        : this.tex[this.activeLayer];

    this.pxBuffer.width = width;
    this.pxBuffer.height = height;
    const bctx = this.pxBuffer.getContext('2d');
    const ctx = c2d.getContext('2d');
    if (!bctx || !ctx) return;

    const img = bctx.createImageData(width, height);
    const dst = img.data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const a = src[i + 3]!;
        const cBg = ((x + y) & 1) === 0 ? 28 : 20;
        if (a === 255) {
          dst[i] = src[i]!; dst[i + 1] = src[i + 1]!; dst[i + 2] = src[i + 2]!; dst[i + 3] = 255;
        } else if (a === 0) {
          dst[i] = cBg; dst[i + 1] = cBg; dst[i + 2] = cBg + 2; dst[i + 3] = 255;
        } else {
          const al = a / 255;
          dst[i] = Math.round(src[i]! * al + cBg * (1 - al));
          dst[i + 1] = Math.round(src[i + 1]! * al + cBg * (1 - al));
          dst[i + 2] = Math.round(src[i + 2]! * al + (cBg + 2) * (1 - al));
          dst[i + 3] = 255;
        }
      }
    }
    bctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.pxBuffer, 0, 0, width * z, height * z);

    if (this.showGrid && z >= 4) {
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= width; x++) { ctx.moveTo(x * z + 0.5, 0); ctx.lineTo(x * z + 0.5, height * z); }
      for (let y = 0; y <= height; y++) { ctx.moveTo(0, y * z + 0.5); ctx.lineTo(width * z, y * z + 0.5); }
      ctx.stroke();
    }

    if (this.symmetry !== 'off') {
      ctx.save();
      ctx.strokeStyle = 'rgba(48, 224, 255, 0.5)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (this.symmetry === 'h' || this.symmetry === 'quad') {
        ctx.moveTo((width / 2) * z, 0);
        ctx.lineTo((width / 2) * z, height * z);
      }
      if (this.symmetry === 'v' || this.symmetry === 'quad') {
        ctx.moveTo(0, (height / 2) * z);
        ctx.lineTo(width * z, (height / 2) * z);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (this.painting && this.startPx && this.lastPx && (this.tool === 'line' || this.tool === 'rect' || this.tool === 'circle')) {
      const pts = previewShapePixels(this.tool, this.startPx[0], this.startPx[1], this.lastPx[0], this.lastPx[1], {
        fillShapes: this.fillShapes,
        symmetry: this.symmetry,
        symmetryBounds: [0, 0, width, height],
      });
      ctx.fillStyle = this.colorHex;
      ctx.globalAlpha = Math.max(0.35, this.opacity * 0.75);
      for (const [px, py] of pts) {
        if (px >= 0 && py >= 0 && px < width && py < height) ctx.fillRect(px * z, py * z, z, z);
      }
      ctx.globalAlpha = 1;
    } else if (this.hoverPx && !this.painting && (this.tool === 'brush' || this.tool === 'glow' || this.tool === 'eraser' || this.tool === 'shade' || this.tool === 'noise')) {
      const minOff = -Math.floor((this.brushSize - 1) / 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect((this.hoverPx[0] + minOff) * z + 0.5, (this.hoverPx[1] + minOff) * z + 0.5, this.brushSize * z - 1, this.brushSize * z - 1);
    }
  }

  private renderTilePreview(): void {
    const tile = this.q<HTMLCanvasElement>('#tpm-tile-preview');
    if (!tile) return;
    const ctx = tile.getContext('2d');
    if (!ctx) return;
    this.pxBuffer.width = this.tex.width;
    this.pxBuffer.height = this.tex.height;
    const bctx = this.pxBuffer.getContext('2d');
    if (!bctx) return;
    const img = bctx.createImageData(this.tex.width, this.tex.height);
    img.data.set(this.tex[this.activeLayer]);
    bctx.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, tile.width, tile.height);
    ctx.imageSmoothingEnabled = false;
    const cellW = tile.width / 3;
    const cellH = tile.height / 3;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        ctx.drawImage(this.pxBuffer, c * cellW, r * cellH, cellW, cellH);
      }
    }
  }

  private scheduleLivePreview(): void {
    this.renderTilePreview();
    if (!this.itemPreview || !this.opts.itemPreview) return;
    if (this.liveTimer) return;
    this.liveTimer = window.setTimeout(() => {
      this.liveTimer = 0;
      this.syncLivePreview();
    }, 90);
  }

  private syncLivePreview(): void {
    if (!this.itemPreview || !this.opts.itemPreview) return;
    try {
      const png = encodeLayerPng(this.tex, 'on');
      this.itemPreview.setItem(this.opts.itemPreview, png);
    } catch {
      /* ignore headless encode issues */
    }
  }

  private refreshAfterChange(): void {
    this.updateUndoButtons();
    this.colorPicker?.setCurrentTexture(this.tex[this.activeLayer]);
    this.renderCanvas();
    this.scheduleLivePreview();
  }

  private bindEvents(): void {
    this.q('#tpm-cancel')?.addEventListener('click', () => this.close(null));
    this.backdrop?.addEventListener('mousedown', (e) => {
      if (e.target === this.backdrop) this.close(null);
    });
    this.q('#tpm-save')?.addEventListener('click', () => {
      const pngBytes = encodeLayerPng(this.tex, 'on');
      const hasEm = this.opts.allowEmissionLayer && layerHasPixels(this.tex, 'em');
      const res: TexturePainterResult = {
        width: this.tex.width,
        height: this.tex.height,
        on: this.tex.on.slice(),
        em: hasEm ? this.tex.em.slice() : undefined,
        pngBytes,
        emPngBytes: hasEm ? encodeLayerPng(this.tex, 'em') : undefined,
      };
      this.opts.onSave?.(res);
      this.close(res);
    });

    this.q('#tpm-undo')?.addEventListener('click', () => this.undo());
    this.q('#tpm-redo')?.addEventListener('click', () => this.redo());

    this.q('#tpm-layers')?.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-layer]');
      if (!b) return;
      this.activeLayer = b.dataset.layer as TextureLayer;
      this.backdrop?.querySelectorAll('#tpm-layers button').forEach((x) =>
        x.classList.toggle('on', (x as HTMLButtonElement).dataset.layer === this.activeLayer),
      );
      this.colorPicker?.setCurrentTexture(this.tex[this.activeLayer]);
      this.renderCanvas();
      this.renderTilePreview();
    });

    this.q('#tpm-size')?.addEventListener('change', (e) => {
      const next = Number((e.target as HTMLSelectElement).value) as StudioTexSize;
      if (!next || next === this.tex.width) return;
      this.pushUndo();
      resizeProjectTexture({ texture: this.tex, elements: [] } as never, next, next);
      this.refreshAfterChange();
    });

    // Recolor popover
    const rcBar = this.q<HTMLElement>('#tpm-recolor-bar');
    const rcH = this.q<HTMLInputElement>('#tpm-rc-h');
    const rcS = this.q<HTMLInputElement>('#tpm-rc-s');
    const rcV = this.q<HTMLInputElement>('#tpm-rc-v');
    const applyRecolorPreview = () => {
      if (!this.recolorBase || !rcH || !rcS || !rcV) return;
      const h = Number(rcH.value) || 0;
      const s = (Number(rcS.value) || 0) / 100;
      const v = (Number(rcV.value) || 0) / 100;
      const hv = this.q('#tpm-rc-hv'), sv = this.q('#tpm-rc-sv'), vv = this.q('#tpm-rc-vv');
      if (hv) hv.textContent = `${h}°`;
      if (sv) sv.textContent = `${Math.round(s * 100)}%`;
      if (vv) vv.textContent = `${Math.round(v * 100)}%`;
      const baseBuf = this.activeLayer === 'em' ? this.recolorBase.em : this.recolorBase.on;
      this.tex[this.activeLayer] = recolorRgba(baseBuf, h, s, v);
      this.renderCanvas();
      this.scheduleLivePreview();
    };
    this.q('#tpm-recolor-btn')?.addEventListener('click', () => {
      this.recolorOpen = !this.recolorOpen;
      if (rcBar) rcBar.style.display = this.recolorOpen ? 'flex' : 'none';
      if (this.recolorOpen) {
        this.recolorBase = this.snap();
        if (rcH) rcH.value = '0';
        if (rcS) rcS.value = '0';
        if (rcV) rcV.value = '0';
        applyRecolorPreview();
      } else if (this.recolorBase) {
        this.restoreSnap(this.recolorBase);
        this.recolorBase = null;
        this.refreshAfterChange();
      }
    });
    for (const inp of [rcH, rcS, rcV]) inp?.addEventListener('input', applyRecolorPreview);
    this.q('#tpm-rc-reset')?.addEventListener('click', () => {
      if (rcH) rcH.value = '0';
      if (rcS) rcS.value = '0';
      if (rcV) rcV.value = '0';
      applyRecolorPreview();
    });
    this.q('#tpm-rc-apply')?.addEventListener('click', () => {
      if (this.recolorBase) {
        this.undoStack.push(this.recolorBase);
        if (this.undoStack.length > 50) this.undoStack.shift();
        this.redoStack.length = 0;
        this.recolorBase = null;
      }
      this.recolorOpen = false;
      if (rcBar) rcBar.style.display = 'none';
      this.refreshAfterChange();
    });

    const cmp = this.q('#tpm-compare');
    const stopCmp = () => {
      if (!this.compareHeld) return;
      this.compareHeld = false;
      cmp?.classList.remove('on');
      this.renderCanvas();
    };
    cmp?.addEventListener('pointerdown', () => {
      this.compareHeld = true;
      cmp.classList.add('on');
      this.renderCanvas();
    });
    cmp?.addEventListener('pointerup', stopCmp);
    cmp?.addEventListener('pointerleave', stopCmp);
    cmp?.addEventListener('pointercancel', stopCmp);

    this.q('#tpm-tools')?.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tool]');
      if (b) this.setTool(b.dataset.tool as PixelTool);
    });
    this.q('#tpm-px')?.addEventListener('input', (e) => {
      this.brushSize = Math.max(1, Math.min(16, Number((e.target as HTMLInputElement).value) || 1));
    });
    this.q('#tpm-op')?.addEventListener('input', (e) => {
      const pct = Math.max(5, Math.min(100, Number((e.target as HTMLInputElement).value) || 100));
      this.opacity = pct / 100;
      const v = this.q('#tpm-op-val');
      if (v) v.textContent = `${pct}%`;
      this.colorPicker?.setOpacity(this.opacity, true);
    });
    this.q('#tpm-str')?.addEventListener('input', (e) => {
      this.strength = Math.max(0.05, Math.min(1, (Number((e.target as HTMLInputElement).value) || 25) / 100));
    });
    this.q('#tpm-shade-dir')?.addEventListener('click', (e) => {
      this.shadeDir = this.shadeDir === 'lighten' ? 'darken' : 'lighten';
      (e.target as HTMLButtonElement).textContent = this.shadeDir === 'lighten' ? 'Lighten' : 'Darken';
    });
    this.q('#tpm-shape-fill')?.addEventListener('change', (e) => {
      this.fillShapes = (e.target as HTMLInputElement).checked;
    });
    this.q('#tpm-sym')?.addEventListener('change', (e) => {
      this.symmetry = (e.target as HTMLSelectElement).value as SymmetryMode;
      this.renderCanvas();
    });
    this.q('#tpm-lock')?.addEventListener('change', (e) => {
      this.lockAlpha = (e.target as HTMLInputElement).checked;
    });
    this.q('#tpm-grid')?.addEventListener('change', (e) => {
      this.showGrid = (e.target as HTMLInputElement).checked;
      this.renderCanvas();
    });
    this.q('#tpm-zoom')?.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      this.zoom = v === 'fit' ? 'fit' : Number(v) || 4;
      this.renderCanvas();
    });

    const wrap = this.q<HTMLElement>('#tpm-canvas-wrap');
    const c2d = this.q<HTMLCanvasElement>('#tpm-canvas');
    c2d?.addEventListener('wheel', (e) => {
      e.preventDefault();
      const cur = this.effectiveZoom();
      const idx = ZOOM_STEPS.findIndex((z) => z >= cur);
      const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, (idx < 0 ? 1 : idx) + (e.deltaY < 0 ? 1 : -1)));
      this.zoom = ZOOM_STEPS[nextIdx]!;
      const zSel = this.q<HTMLSelectElement>('#tpm-zoom');
      if (zSel) zSel.value = String(this.zoom);
      this.renderCanvas();
    }, { passive: false });

    wrap?.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || (e.button === 0 && this.spaceHeld)) {
        e.preventDefault();
        this.panning = { startX: e.clientX, startY: e.clientY, scrollLeft: wrap.scrollLeft, scrollTop: wrap.scrollTop };
        wrap.style.cursor = 'grabbing';
      }
    });

    const pxAt = (ev: PointerEvent): [number, number] => {
      const r = c2d!.getBoundingClientRect();
      const x = Math.floor(((ev.clientX - r.left) / Math.max(1, r.width)) * this.tex.width);
      const y = Math.floor(((ev.clientY - r.top) / Math.max(1, r.height)) * this.tex.height);
      return [Math.max(0, Math.min(this.tex.width - 1, x)), Math.max(0, Math.min(this.tex.height - 1, y))];
    };
    const isStroke = (t: PixelTool) => t === 'brush' || t === 'glow' || t === 'eraser' || t === 'shade' || t === 'noise';

    c2d?.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || (e.button === 0 && this.spaceHeld)) return;
      if (e.button !== 0) return;
      const [px, py] = pxAt(e);
      if (this.tool === 'eyedropper') {
        const c = readPixel(this.tex, this.activeLayer, px, py);
        // A fully transparent pixel keeps the current colour instead of picking black.
        if (c[3] === 0) return;
        this.colorHex = rgbaToHex(c);
        this.colorPicker?.setColor(this.colorHex, undefined, true);
        return;
      }
      this.pushUndo();
      this.visited = new Set();
      if (this.tool === 'fill') {
        bucketFill(this.tex, px, py, this.paintOpts());
        this.refreshAfterChange();
        return;
      }
      this.painting = true;
      this.startPx = [px, py];
      this.lastPx = [px, py];
      if (isStroke(this.tool)) {
        stampBrushDab(this.tex, px, py, this.paintOpts(), this.visited);
        this.renderCanvas();
        this.scheduleLivePreview();
      }
    });

    c2d?.addEventListener('pointermove', (e) => {
      const [px, py] = pxAt(e);
      this.hoverPx = [px, py];
      const ro = this.q('#tpm-readout');
      if (ro) ro.textContent = `Px ${px}, ${py} (${this.activeLayer})`;
      c2d.style.cursor = this.spaceHeld ? 'grab' : 'crosshair';
      if (!this.painting) {
        this.renderCanvas();
        return;
      }
      if (this.tool === 'shift' && this.startPx) {
        const dx = px - this.startPx[0], dy = py - this.startPx[1];
        if (dx !== 0 || dy !== 0) {
          this.startPx = [px, py];
          shiftTexturePixels(this.tex, dx, dy, 'all', undefined, true);
          this.renderCanvas();
          this.scheduleLivePreview();
        }
        return;
      }
      if (this.tool === 'line' || this.tool === 'rect' || this.tool === 'circle') {
        this.lastPx = [px, py];
        this.renderCanvas();
        return;
      }
      if (isStroke(this.tool)) {
        const [lx, ly] = this.lastPx ?? [px, py];
        strokeBrushLine(this.tex, lx, ly, px, py, this.paintOpts(), this.visited ?? undefined);
        this.lastPx = [px, py];
        this.renderCanvas();
        this.scheduleLivePreview();
      }
    });

    c2d?.addEventListener('pointerleave', () => {
      this.hoverPx = null;
      const ro = this.q('#tpm-readout');
      if (ro) ro.textContent = '';
      if (!this.painting) this.renderCanvas();
    });

    const onWinMove = (e: PointerEvent) => {
      if (!this.panning || !wrap) return;
      wrap.scrollLeft = this.panning.scrollLeft - (e.clientX - this.panning.startX);
      wrap.scrollTop = this.panning.scrollTop - (e.clientY - this.panning.startY);
    };
    const onWinUp = (e: PointerEvent) => {
      if (this.panning && wrap) {
        this.panning = null;
        wrap.style.cursor = this.spaceHeld ? 'grab' : '';
      }
      if (!this.painting) return;
      if ((this.tool === 'line' || this.tool === 'rect' || this.tool === 'circle') && this.startPx && c2d) {
        const [px, py] = pxAt(e);
        applyShapeTool(this.tex, this.tool, this.startPx[0], this.startPx[1], px, py, this.paintOpts());
      }
      if (this.tool !== 'eraser' && this.tool !== 'eyedropper' && this.tool !== 'shift') {
        this.colorPicker?.recordRecent(this.colorHex);
      }
      this.painting = false;
      this.visited = null;
      this.startPx = null;
      this.lastPx = null;
      this.refreshAfterChange();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); this.close(null); return; }
      if (e.code === 'Space') {
        const tag = document.activeElement?.tagName;
        if (tag !== 'INPUT' && tag !== 'SELECT') {
          this.spaceHeld = true;
          if (wrap) wrap.style.cursor = 'grab';
          e.preventDefault();
        }
      }
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.redo(); else this.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.redo();
      } else if (e.key.toLowerCase() === 'b') this.setTool('brush');
      else if (e.key.toLowerCase() === 'g' && this.opts.allowEmissionLayer) this.setTool('glow');
      else if (e.key.toLowerCase() === 'e') this.setTool('eraser');
      else if (e.key.toLowerCase() === 'f') this.setTool('fill');
      else if (e.key.toLowerCase() === 'l') this.setTool('line');
      else if (e.key.toLowerCase() === 'r') this.setTool('rect');
      else if (e.key.toLowerCase() === 'o') this.setTool('circle');
      else if (e.key.toLowerCase() === 's') this.setTool('shade');
      else if (e.key.toLowerCase() === 'n') this.setTool('noise');
      else if (e.key.toLowerCase() === 'i') this.setTool('eyedropper');
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && this.spaceHeld) {
        this.spaceHeld = false;
        if (wrap) wrap.style.cursor = '';
      }
    };

    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    this.cleanupWindow.push(
      () => window.removeEventListener('pointermove', onWinMove),
      () => window.removeEventListener('pointerup', onWinUp),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
    );
  }

  private close(res: TexturePainterResult | null): void {
    if (this.liveTimer) {
      clearTimeout(this.liveTimer);
      this.liveTimer = 0;
    }
    for (const off of this.cleanupWindow) off();
    this.cleanupWindow.length = 0;
    this.colorPicker?.destroy();
    this.colorPicker = null;
    this.itemPreview?.dispose();
    this.itemPreview = null;
    this.backdrop?.remove();
    this.backdrop = null;
    this.resolve(res);
  }
}
