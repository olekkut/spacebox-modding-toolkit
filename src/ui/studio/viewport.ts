// Binds the 3D viewport panel (panels/viewport-panel.ts) to the 3D Design workspace: its markup, the 3D renderer
// (viewport-3d.ts), the bars and gizmos (viewport-gizmos.ts), the Paint 3D quick bar and the pointer input on the model (viewport-input.ts).
// Disposing the panel disposes the renderer.

import { GRID_STEP_OPTIONS, gridStepLabel } from '../../core/model-studio';
import type { PanelDef } from '../workspace/panel';
import { createViewportPanel } from './panels/viewport-panel';
import { bindViewportPaintBar, syncBrushControls } from './pixel-painter';
import { QUICK_PALETTE, snapButtonTitle, type StudioContext } from './studio-state-and-shell';
import { isStickToSurface } from './surface-placement';
import { disposeThreeViewport, initThreeViewport, requestStudioRender, resizeViewport } from './viewport-3d';
import { bindViewportToolbarAndGizmos } from './viewport-gizmos';
import { bindViewportPointer, type ViewportPointerInput } from './viewport-input';
import { viewportHtml } from './views/viewport-view';

export function createStudioViewportPanel(ctx: StudioContext): PanelDef {
  let input: ViewportPointerInput | null = null;
  return createViewportPanel({
    html: () => viewportHtml({
      snapOn: ctx.snapGrid,
      snapTitle: snapButtonTitle(ctx.snapGrid, ctx.gridSteps),
      gridStepOptionsHtml: GRID_STEP_OPTIONS
        .map((n) => `<option value="${n}"${n === ctx.gridSteps ? ' selected' : ''}>${gridStepLabel(n)}</option>`)
        .join(''),
      stickOn: isStickToSurface(),
      swatchesHtml: QUICK_PALETTE
        .map((c) => `<button type="button" class="st-swatch" data-col="${c}" style="background:${c}" title="${c}"></button>`)
        .join(''),
    }),
    wire(host) {
      initThreeViewport(ctx);
      bindViewportToolbarAndGizmos(ctx, host);
      bindViewportPaintBar(ctx, host);
      const offBrush = syncBrushControls(ctx, host);
      input = bindViewportPointer(ctx, host);
      return () => {
        offBrush();
        input?.dispose();
        input = null;
        ctx.resizeObs?.disconnect();
        ctx.resizeObs = null;
        disposeThreeViewport(ctx);
      };
    },
    refresh() {
      resizeViewport(ctx);
      requestStudioRender(ctx);
    },
    hide: () => input?.cancelHover(),
  });
}
