// Ship Builder mode line (docs/architecture/ui-modules.md, Ship Builder step 5): one thin status line along the bottom
// of the viewport with the exact current values, e.g.
// Remap | Source stone_bricks (3 ids) | 989 blocks | 23×9×29 | 4 chunks, or Place | Hull Block | Facing Up | Roll 90°.
// It only reads the shared slices and the builder's results.

import type { Tool } from '../../../viewer/viewer';
import type { PanelDef } from '../../workspace/panel';
import { setModeLineItems } from '../../workspace/mode-line-items';
import type { ShipState } from '../ship-state';

export const SHIP_MODE_LINE_ID = 'ships-mode-line';

const TOOL_LABEL: Record<Tool, string> = { remap: 'Remap', place: 'Place', erase: 'Erase' };

/** What the slices do not hold: the converted structure and the block to place. */
export interface ShipModeLineInfo {
  /** The converted structure, or null before one is open. */
  result: { blocks: number; size: readonly number[]; chunks: number } | null;
  /** Name of the block the Place tool attaches, its facing and roll. */
  place: { name: string; facing: string; roll: number } | null;
}

/** The mode line's items, in order. */
export function shipModeLineItems(state: ShipState, info: ShipModeLineInfo): string[] {
  const tool = state.tool.get().tool;
  const out = [TOOL_LABEL[tool] ?? tool];
  if (tool === 'remap') {
    const src = state.selection.get().source;
    if (src) {
      const name = src.key.replace(/^[a-z0-9_]+:/, '');
      const props = Object.entries(src.props).map(([k, v]) => `${k}=${v}`);
      out.push(`Source ${name}${src.ids.length > 1 ? ` (${src.ids.length} ids)` : ''}${props.length ? ` [${props.join(', ')}]` : ''}`);
    } else out.push('No source block picked');
  } else if (tool === 'place') {
    if (info.place) out.push(info.place.name, `Facing ${info.place.facing}`, `Roll ${info.place.roll}°`);
    else out.push('No block to place');
  }
  if (info.result) {
    out.push(`${info.result.blocks.toLocaleString('en-US')} blocks`, info.result.size.join('×'), `${info.result.chunks} chunk${info.result.chunks === 1 ? '' : 's'}`);
  } else out.push('No structure');
  return out;
}

export interface ShipModeLineDeps {
  state: ShipState;
  read(): ShipModeLineInfo;
  /** Other change sources (a new conversion result, a place facing change); each returns a remover. */
  changes: ReadonlyArray<(fn: () => void) => () => void>;
}

export function modeLinePanel(deps: ShipModeLineDeps): PanelDef {
  return {
    id: 'ships.modeLine',
    title: 'Mode line',
    mount(host) {
      const doc = host.ownerDocument ?? document;
      const line = doc.createElement('div');
      line.id = SHIP_MODE_LINE_ID;
      line.className = 'ships-mode-line mono';
      line.setAttribute('role', 'status');
      line.setAttribute('aria-live', 'off');
      host.appendChild(line);
      let shown = '';
      const render = () => {
        const items = shipModeLineItems(deps.state, deps.read());
        const text = items.join('\n');
        if (text === shown) return;
        shown = text;
        setModeLineItems(line, items);
      };
      const offs = [
        deps.state.tool.on(render),
        deps.state.selection.on(render),
        ...deps.changes.map((c) => c(render)),
      ];
      render();
      return {
        dispose() {
          for (const off of offs) off();
          line.remove();
        },
        onShow: render,
      };
    },
  };
}
