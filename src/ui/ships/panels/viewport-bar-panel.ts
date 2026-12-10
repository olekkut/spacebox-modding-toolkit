// Ship Builder viewport bar (docs/architecture/ui-modules.md, Ship Builder step 3): the tool and camera buttons over the
// viewport, and the block counts beside them. It builds its own DOM, runs the builder's actions and lights its buttons
// from the shared slices, so a tool or turntable change from a command or a plugin shows here too.

import type { Tool } from '../../../viewer/viewer';
import type { PanelDef } from '../../workspace/panel';
import type { ShipActions, ShipView } from '../ship-builder-panel';
import type { ShipState } from '../ship-state';

const TOOL_BUTTONS: ReadonlyArray<readonly [Tool, string, string]> = [
  ['remap', 'Remap', 'Click a block to select its Minecraft type'],
  ['place', 'Place', 'Click a face to attach the selected Spacebox block'],
  ['erase', 'Erase', 'Click a block to remove it'],
];
const VIEW_BUTTONS: ReadonlyArray<readonly [ShipView, string]> = [
  ['fit', 'Fit'], ['front', 'Front'], ['top', 'Top'], ['side', 'Side'], ['iso', 'Iso'],
];

function markup(tool: Tool, autoRotate: boolean): string {
  const tools = TOOL_BUTTONS.map(([t, label, title]) => `<button data-tool="${t}"${t === tool ? ' class="on"' : ''} title="${title}">${label}</button>`).join('');
  const views = VIEW_BUTTONS.map(([v, label]) => `<button data-view="${v}">${label}</button>`).join('');
  return `<div class="toolbar rb-hook">
  <div class="seg" id="tools">${tools}</div>
  <div class="seg" id="cams"><button id="cam-rotate"${autoRotate ? ' class="on"' : ''} title="Turntable">Auto-Rotate</button>${views}</div>
</div>
<div id="stats"></div>`;
}

/** The viewport bar. `actions()` is the builder's, read when a button is clicked. */
export function viewportBarPanel(state: ShipState, actions: () => ShipActions): PanelDef {
  return {
    id: 'ships.viewportBar',
    title: 'Viewport tools',
    mount(host) {
      host.innerHTML = markup(state.tool.get().tool, state.view.get().autoRotate);
      const q = (id: string) => host.querySelector(`#${id}`) as HTMLElement | null;
      q('tools')!.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-tool]');
        if (b) actions().setTool(b.dataset.tool as Tool);
      });
      q('cams')!.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-view]');
        if (b) actions().view(b.dataset.view as ShipView);
      });
      q('cam-rotate')!.addEventListener('click', () => {
        const a = actions();
        a.setAutoRotate(!a.autoRotate());
      });
      const offTool = state.tool.on((next) => {
        q('tools')?.querySelectorAll<HTMLElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.tool === next.tool));
      });
      const offView = state.view.on((next) => q('cam-rotate')?.classList.toggle('on', next.autoRotate));
      return {
        dispose() {
          offTool();
          offView();
          host.innerHTML = '';
        },
      };
    },
  };
}
