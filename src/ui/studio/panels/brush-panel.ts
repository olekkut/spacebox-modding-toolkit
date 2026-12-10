// Brush window: size, opacity and the options of the current paint tool (strength and direction for Shade and Noise,
// fill for shapes, symmetry, transparent-pixel lock, clip to face). One place for brush settings, docked on the right
// next to the Palette, so the texture editor keeps only its tools and canvas (docs/architecture/ui-modules.md, 3.3).
// It builds its own DOM, follows the shared tool state and changes settings only through the functions it is given.

import type { SymmetryMode } from '../../../core/pixel-paint';
import type { PanelDef } from '../../workspace/panel';
import type { StudioState } from '../studio-state';

export interface BrushOptions {
  /** Shade and Noise strength, 0.05 to 1. */
  strength: number;
  shadeDir: 'lighten' | 'darken';
  fillShapes: boolean;
  symmetry: SymmetryMode;
  lockAlpha: boolean;
  clipToFace: boolean;
}

export interface BrushDeps {
  state: StudioState;
  setSize(px: number): void;
  setOpacity(opacity: number): void;
  options(): BrushOptions;
  setOptions(patch: Partial<BrushOptions>): void;
}

export const BRUSH_PANEL_ID = 'studio.brush';

const QUICK_SIZES = [1, 2, 3, 5, 8] as const;

export function createBrushPanel(deps: BrushDeps): PanelDef {
  return {
    id: BRUSH_PANEL_ID,
    title: 'Brush',
    icon: 'brush',
    defaultZone: 'right',
    mount(host) {
      const o = deps.options();
      host.innerHTML = `
        <div class="brush-win" id="st-brush-win">
          <div class="brush-row">
            <span class="brush-lbl">Size</span>
            <div class="seg brush-sizes" id="st-brush-sizes" role="group" aria-label="Brush size">
              ${QUICK_SIZES.map((n) => `<button type="button" data-bsize="${n}" title="${n} px">${n}</button>`).join('')}
            </div>
            <input id="st-brush-px" type="number" min="1" max="16" value="1" aria-label="Brush size (1..16 px)" title="Brush size (1..16 px)" />
          </div>
          <label class="brush-row">
            <span class="brush-lbl">Opacity</span>
            <input id="st-opacity" type="range" min="5" max="100" step="5" value="100" aria-label="Opacity" />
            <span id="st-opacity-val" class="mono brush-val">100%</span>
          </label>
          <label class="brush-row" id="st-strength-wrap">
            <span class="brush-lbl">Strength</span>
            <input id="st-strength" type="range" min="5" max="100" step="5" value="${Math.round(o.strength * 100)}" aria-label="Strength" />
            <span id="st-strength-val" class="mono brush-val">${Math.round(o.strength * 100)}%</span>
          </label>
          <div class="brush-row" id="st-shade-wrap">
            <span class="brush-lbl">Shade</span>
            <div class="seg" id="st-shade-dir" role="group" aria-label="Shade direction">
              <button type="button" data-shade="lighten">Lighten</button>
              <button type="button" data-shade="darken">Darken</button>
            </div>
          </div>
          <label class="brush-row brush-check" id="st-shape-fill-wrap"><input id="st-shape-fill" type="checkbox" ${o.fillShapes ? 'checked' : ''} /> Filled shapes</label>
          <label class="brush-row">
            <span class="brush-lbl">Symmetry</span>
            <select id="st-sym-mode" title="Mirror strokes across the texture">
              <option value="off">Off</option><option value="h">Left and right</option><option value="v">Top and bottom</option><option value="quad">Four ways</option>
            </select>
          </label>
          <label class="brush-row brush-check" title="Paint only over pixels that are already there"><input id="st-lock-alpha" type="checkbox" ${o.lockAlpha ? 'checked' : ''} /> Keep transparent pixels</label>
          <label class="brush-row brush-check" id="st-clip-face-wrap" title="Strokes stay inside the face or UV rectangle they start in"><input id="st-clip-face" type="checkbox" ${o.clipToFace ? 'checked' : ''} /> Stay inside the face</label>
        </div>`;
      const q = <T extends HTMLElement>(sel: string) => host.querySelector<T>(sel)!;
      const sizeIn = q<HTMLInputElement>('#st-brush-px');
      const opIn = q<HTMLInputElement>('#st-opacity');
      const opVal = q<HTMLElement>('#st-opacity-val');
      const strIn = q<HTMLInputElement>('#st-strength');
      const strVal = q<HTMLElement>('#st-strength-val');
      const symSel = q<HTMLSelectElement>('#st-sym-mode');
      symSel.value = o.symmetry;

      const showSize = (size: number) => {
        if (sizeIn.ownerDocument?.activeElement !== sizeIn) sizeIn.value = String(size);
        host.querySelectorAll<HTMLElement>('button[data-bsize]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.bsize) === size)));
      };
      const showOpacity = (opacity: number) => {
        const pct = String(Math.round(opacity * 100));
        opIn.value = pct;
        opVal.textContent = `${pct}%`;
      };
      const showShade = () => {
        const dir = deps.options().shadeDir;
        host.querySelectorAll<HTMLElement>('button[data-shade]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.shade === dir)));
      };
      // Tool options show only for the tools that use them.
      const showToolRows = (tool: string) => {
        q('#st-strength-wrap').style.display = tool === 'shade' || tool === 'noise' ? '' : 'none';
        q('#st-shade-wrap').style.display = tool === 'shade' ? '' : 'none';
        q('#st-shape-fill-wrap').style.display = tool === 'rect' || tool === 'circle' ? '' : 'none';
      };

      const onClick = (e: Event) => {
        const t = e.target as HTMLElement;
        const size = t.closest?.<HTMLElement>('button[data-bsize]');
        if (size) deps.setSize(Number(size.dataset.bsize));
        const shade = t.closest?.<HTMLElement>('button[data-shade]');
        if (shade) {
          deps.setOptions({ shadeDir: shade.dataset.shade === 'darken' ? 'darken' : 'lighten' });
          showShade();
        }
      };
      const onInput = (e: Event) => {
        const t = e.target as HTMLInputElement;
        if (t === sizeIn) deps.setSize(Number(sizeIn.value) || 1);
        else if (t === opIn) deps.setOpacity(Math.max(5, Math.min(100, Number(opIn.value) || 100)) / 100);
        else if (t === strIn) {
          const pct = Math.max(5, Math.min(100, Number(strIn.value) || 25));
          strVal.textContent = `${pct}%`;
          deps.setOptions({ strength: pct / 100 });
        }
      };
      const onChange = (e: Event) => {
        const t = e.target as HTMLInputElement;
        if (t.id === 'st-sym-mode') deps.setOptions({ symmetry: symSel.value as SymmetryMode });
        else if (t.id === 'st-shape-fill') deps.setOptions({ fillShapes: t.checked });
        else if (t.id === 'st-lock-alpha') deps.setOptions({ lockAlpha: t.checked });
        else if (t.id === 'st-clip-face') deps.setOptions({ clipToFace: t.checked });
      };
      host.addEventListener('click', onClick);
      host.addEventListener('input', onInput);
      host.addEventListener('change', onChange);

      const showAll = () => {
        const t = deps.state.tool.get();
        showSize(t.brushSize);
        showOpacity(t.opacity);
        showToolRows(t.drawTool);
        showShade();
      };
      const off = deps.state.tool.on((next, prev) => {
        if (next.brushSize !== prev.brushSize) showSize(next.brushSize);
        if (next.opacity !== prev.opacity) showOpacity(next.opacity);
        if (next.drawTool !== prev.drawTool) showToolRows(next.drawTool);
      });
      showAll();
      return {
        onShow: showAll,
        dispose: () => {
          off();
          host.removeEventListener('click', onClick);
          host.removeEventListener('input', onInput);
          host.removeEventListener('change', onChange);
          host.innerHTML = '';
        },
      };
    },
  };
}
