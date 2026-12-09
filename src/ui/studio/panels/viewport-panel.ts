// 3D viewport as a module panel (docs/architecture/ui-modules.md, step 6). It builds its bars and overlays inside its
// host (`#st-vp-wrap`, the workspace's centre), has the workspace create the 3D renderer and wire the controls there,
// and takes all of it down again on dispose. Picking, overlays and framing go through the viewport service.

import type { PanelDef } from '../../workspace/panel';
import { createWiredPanel, type WiredPanelDeps } from '../../workspace/wired-panel';

export type ViewportPanelDeps = WiredPanelDeps;

export function createViewportPanel(deps: ViewportPanelDeps): PanelDef {
  return createWiredPanel({ id: 'st-viewport', title: '3D View' }, deps);
}
