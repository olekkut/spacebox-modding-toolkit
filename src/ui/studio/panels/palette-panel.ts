// Palette strip: the current colour with a hex field, the colours already in the texture, and presets. The first
// 3D Design window built as a module (docs/architecture/ui-modules.md, section 3.3): it builds its own DOM, listens to
// the shared tool state and the store, and changes the colour only through the function it is given.

import { extractTexturePalette } from '../../../core/pixel-paint';
import type { StoreListener } from '../../store/store-types-and-autosave';
import type { PanelDef } from '../../workspace/panel';
import type { StudioState } from '../studio-state';

export interface PaletteDeps {
  state: StudioState;
  store: { subscribe(fn: StoreListener): () => void };
  /** Pixels of the texture being painted (the active layer, or the 6-face cross). */
  textureRgba(): Uint8Array;
  /** Sets the paint colour everywhere (picker, quickbar, painter). */
  setColor(hex: string): void;
  /** Swatches always offered under the texture's own colours. */
  presets: readonly string[];
  /**
   * Mounts the full colour picker (colour field, hue, opacity, hex, RGB and HSL) at the top of the window and returns
   * its remover. Without it the window shows a colour chip and a hex field.
   */
  picker?(host: HTMLElement): () => void;
}

export const PALETTE_PANEL_ID = 'studio.palette';

const HEX = /^#?([0-9a-f]{6})$/i;

/** "#AbC123" or "abc123" -> "#abc123"; null when it is not a 6-digit hex colour. */
export function normalizeHex(v: string): string | null {
  const m = HEX.exec(v.trim());
  return m ? `#${m[1]!.toLowerCase()}` : null;
}

function swatches(cols: readonly string[], current: string): string {
  return cols
    .map((c) => `<button type="button" class="pal-sw" data-col="${c}" title="${c}" aria-pressed="${c === current}" style="background:${c}"></button>`)
    .join('');
}

export function createPalettePanel(deps: PaletteDeps): PanelDef {
  return {
    id: PALETTE_PANEL_ID,
    title: 'Palette',
    icon: 'paintMode',
    defaultZone: 'right',
    mount(host) {
      host.innerHTML = `
        <div class="pal-strip" id="st-pal">
          ${deps.picker ? '<div class="pal-picker" id="st-pal-picker"></div>' : ''}
          <div class="pal-cur"${deps.picker ? ' style="display:none"' : ''}>
            <span class="pal-chip" id="st-pal-chip"></span>
            <input id="st-pal-hex" type="text" spellcheck="false" maxlength="7" aria-label="Paint colour (hex)" />
          </div>
          <div class="pal-sec">This Texture</div>
          <div class="pal-grid" id="st-pal-tex" role="group" aria-label="Colours in this texture"></div>
          <div class="pal-sec">Presets</div>
          <div class="pal-grid" id="st-pal-presets" role="group" aria-label="Preset colours"></div>
        </div>`;
      const chip = host.querySelector<HTMLElement>('#st-pal-chip')!;
      const hexIn = host.querySelector<HTMLInputElement>('#st-pal-hex')!;
      const texGrid = host.querySelector<HTMLElement>('#st-pal-tex')!;
      const presetGrid = host.querySelector<HTMLElement>('#st-pal-presets')!;
      let texCols: string[] = [];
      const pickerHost = host.querySelector<HTMLElement>('#st-pal-picker');
      const offPicker = pickerHost && deps.picker ? deps.picker(pickerHost) : null;

      const showCurrent = () => {
        const cur = deps.state.tool.get().colorHex.toLowerCase();
        chip.style.background = cur;
        if (hexIn.ownerDocument?.activeElement !== hexIn) hexIn.value = cur;
        host.querySelectorAll<HTMLElement>('.pal-sw').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.col === cur)));
      };
      const renderTexture = () => {
        try {
          texCols = extractTexturePalette(deps.textureRgba(), 32);
        } catch {
          texCols = [];
        }
        const cur = deps.state.tool.get().colorHex.toLowerCase();
        texGrid.innerHTML = texCols.length ? swatches(texCols, cur) : '<small class="muted">No colours yet</small>';
      };
      presetGrid.innerHTML = swatches(deps.presets.map((c) => c.toLowerCase()), deps.state.tool.get().colorHex.toLowerCase());

      // Texture colours are recomputed at most once per frame, however many paint events arrive.
      let queued = 0;
      const queueTexture = () => {
        if (queued) return;
        const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f: () => void) => setTimeout(f, 16) as unknown as number;
        queued = raf(() => {
          queued = 0;
          renderTexture();
        });
      };

      const onClick = (e: Event) => {
        const b = (e.target as HTMLElement).closest?.<HTMLElement>('.pal-sw');
        if (b?.dataset.col) deps.setColor(b.dataset.col);
      };
      const onHex = () => {
        const hex = normalizeHex(hexIn.value);
        if (hex) deps.setColor(hex);
        else hexIn.value = deps.state.tool.get().colorHex.toLowerCase();
      };
      host.addEventListener('click', onClick);
      hexIn.addEventListener('change', onHex);
      const offTool = deps.state.tool.on((next, prev) => {
        if (next.colorHex !== prev.colorHex) showCurrent();
        if (next.layer !== prev.layer) queueTexture();
      });
      const offStore = deps.store.subscribe((kind) => {
        if (kind !== 'saved') queueTexture();
      });

      renderTexture();
      showCurrent();
      return {
        onShow: () => {
          renderTexture();
          showCurrent();
        },
        dispose: () => {
          offPicker?.();
          offTool();
          offStore();
          host.removeEventListener('click', onClick);
          hexIn.removeEventListener('change', onHex);
          host.innerHTML = '';
        },
      };
    },
  };
}
