// Mode line: one thin status line under the texture editor and the 3D view with the exact current values, e.g.
// Edit | Move | Part "Lid" | Face north | lid.png 32×32 | Texel 12, 7 | Grid 1/16 | Snap on.
// It only reads shared state (docs/architecture/ui-modules.md, sections 3.2 and 3.3).

import { STUDIO_TO_SPACEBOX_FACE, type StudioFaceName } from '../../../core/model-studio';
import type { PanelInstance } from '../../workspace/panel';
import { setModeLineItems } from '../../workspace/mode-line-items';
import type { StudioState, StudioToolState } from '../studio-state';

export const MODE_LINE_ID = 'st-mode-line';

const VP_TOOL_LABEL: Record<StudioToolState['vpTool'], string> = {
  translate: 'Move',
  scale: 'Resize',
  rotate: 'Rotate',
  pivot: 'Pivot',
  paint3d: 'Paint 3D',
};

const LAYER_LABEL: Record<string, string> = { on: 'Active', off: 'Inactive', em: 'Emissions' };

export interface ModeLineInfo {
  tool: Readonly<StudioToolState>;
  partName: string | null;
  face: string | null;
  texture: { name: string; width: number; height: number } | null;
  /** Texel under the pointer, from the texture editor or the model. */
  texel: { px: number; py: number; face?: string } | null;
  grid: string;
  snap: boolean;
}

/** Spacebox's face names ('Forward', 'Up'), as on the face buttons and in the texel readout. */
function spaceboxFaceName(face: string): string {
  return STUDIO_TO_SPACEBOX_FACE[face as StudioFaceName] ?? face;
}

function titleCase(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

/** The mode line's items, in order. */
export function modeLineItems(i: ModeLineInfo): string[] {
  const t = i.tool;
  const out: string[] = [];
  if (t.editMode === 'paint') {
    out.push('Paint', `${titleCase(t.drawTool)} ${t.brushSize} px`, t.colorHex.toLowerCase(), `${LAYER_LABEL[t.layer] ?? t.layer} layer`);
  } else {
    out.push('Edit', VP_TOOL_LABEL[t.vpTool] ?? t.vpTool);
  }
  out.push(i.partName ? `Part "${i.partName}"` : 'No part selected');
  if (i.face) out.push(`Face ${spaceboxFaceName(i.face)}`);
  if (i.texture) out.push(`${i.texture.name} ${i.texture.width}×${i.texture.height}`);
  if (i.texel) out.push(`Texel ${i.texel.px}, ${i.texel.py}${i.texel.face ? ` (${i.texel.face})` : ''}`);
  if (t.editMode === 'edit') out.push(`Grid ${i.grid}`, `Snap ${i.snap ? 'on' : 'off'}`);
  return out;
}

export interface ModeLineDeps {
  state: StudioState;
  /** Everything the slices do not hold yet (part name, texture, grid, snap). */
  read(): Pick<ModeLineInfo, 'partName' | 'texture' | 'grid' | 'snap'>;
  /** Texture-canvas pointer position to a texel (the canvas may show several faces). Default: as is. */
  texelAt?(px: number, py: number): ModeLineInfo['texel'];
  /** Other change sources (store edits, commands); each returns a remover. */
  changes: ReadonlyArray<(fn: () => void) => () => void>;
}

export function mountModeLine(host: HTMLElement, deps: ModeLineDeps): PanelInstance {
  const doc = host.ownerDocument ?? document;
  const line = doc.createElement('div');
  line.id = MODE_LINE_ID;
  line.className = 'st-mode-line mono';
  line.setAttribute('role', 'status');
  line.setAttribute('aria-live', 'off');
  host.appendChild(line);

  let shown = '';
  const render = () => {
    const s = deps.state;
    const hover = s.hover.get();
    const texel = hover.texel2d
      ? deps.texelAt
        ? deps.texelAt(hover.texel2d[0], hover.texel2d[1])
        : { px: hover.texel2d[0], py: hover.texel2d[1] }
      : hover.texel3d
        ? { px: hover.texel3d.px, py: hover.texel3d.py, face: spaceboxFaceName(hover.texel3d.face) }
        : null;
    const items = modeLineItems({ tool: s.tool.get(), face: s.selection.get().face, texel, ...deps.read() });
    const text = items.join('\n');
    if (text === shown) return;
    shown = text;
    setModeLineItems(line, items);
  };

  // Pointer moves change the hover slice many times a frame: update at most every 16 ms. A timer, not an animation
  // frame, so the 3D view's idle check (no frame requested while nothing moves) is not disturbed by a line of text.
  let timer: ReturnType<typeof setTimeout> | null = null;
  const queue = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      render();
    }, 16);
  };
  const offs = [
    deps.state.tool.on(queue),
    deps.state.selection.on(queue),
    deps.state.hover.on(queue),
    ...deps.changes.map((sub) => sub(queue)),
  ];
  render();

  return {
    onShow: render,
    dispose() {
      for (const off of offs) off();
      if (timer) clearTimeout(timer);
      line.remove();
    },
  };
}
