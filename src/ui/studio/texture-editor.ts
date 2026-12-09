// Binds the Texture & UV Editor panel (panels/texture-editor-panel.ts) to the 3D Design workspace: its markup, the
// control and canvas bindings of uv-editor-2d.ts and pixel-painter.ts, the one-row command toolbar and the canvas
// service's resize tracking.

import { STUDIO_TEX_SIZES } from '../../core/model-studio';
import { appCommands } from '../commands/registry';
import { mountCommandToolbar, type CommandToolbar } from '../commands/command-toolbar';
import { commandIconSvg } from '../components/icons';
import type { PanelDef } from '../workspace/panel';
import { createTextureEditorPanel } from './panels/texture-editor-panel';
import { bindTextureEditorEvents, syncBrushControls } from './pixel-painter';
import type { StudioContext } from './studio-state-and-shell';
import { onPluginToolbarChange, textureToolbarFor } from './studio-toolbars';
import { bindUvAndTextureSlotEvents } from './uv-editor-2d';
import { textureEditorHtml } from './views/texture-editor-view';

export function createStudioTextureEditorPanel(ctx: StudioContext): PanelDef {
  let toolbar: CommandToolbar | null = null;
  return createTextureEditorPanel({
    html: () => textureEditorHtml({
      sizeOptionsHtml: STUDIO_TEX_SIZES.map((s) => `<option value="${s}">${s}x${s}</option>`).join(''),
      colorHex: ctx.colorHex,
    }),
    wire(host) {
      bindUvAndTextureSlotEvents(ctx, host);
      bindTextureEditorEvents(ctx, host);
      const offs: Array<() => void> = [syncBrushControls(ctx, host)];
      const tbHost = host.querySelector<HTMLElement>('#st-tex-toolbar');
      if (tbHost) {
        toolbar = mountCommandToolbar(tbHost, {
          registry: appCommands,
          label: 'Texture tools',
          items: () => textureToolbarFor(ctx.editMode),
          icon: (name) => commandIconSvg(name, 13),
          changes: [(fn) => ctx.store.subscribe(fn), (fn) => ctx.state.selection.on(fn)],
        });
        // The rail and layer pills it replaces stay in the page (hidden) for the code that still reads them.
        host.querySelector('#st-pane-uv')?.classList.add('has-cmd-toolbar');
        // Plugins add or remove their toolbar buttons while the workspace is open.
        offs.push(onPluginToolbarChange(() => toolbar?.refresh()));
        offs.push(ctx.state.tool.on((next, prev) => {
          if (next.editMode !== prev.editMode || next.drawTool !== prev.drawTool || next.layer !== prev.layer) {
            toolbar?.refresh();
          }
        }));
      }
      const wrap = host.querySelector<HTMLElement>('#st-canvas-wrap');
      if (wrap && ctx.texCanvas) offs.push(ctx.texCanvas.attach(wrap));
      return () => {
        toolbar?.dispose();
        toolbar = null;
        for (const off of offs.splice(0)) off();
        ctx.colorPicker?.destroy();
        ctx.colorPicker = null;
      };
    },
    refresh() {
      toolbar?.refresh();
      ctx.texCanvas?.render();
    },
  });
}
