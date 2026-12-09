// Texture & UV Editor window as a module panel (docs/architecture/ui-modules.md, step 6). It builds its markup inside
// its host, has the workspace wire its controls and canvas there, and takes all of it down again on dispose. Drawing
// and hit testing go through the texture canvas service; the workspace passes what the panel needs as deps.

import type { PanelDef } from '../../workspace/panel';
import { createWiredPanel, type WiredPanelDeps } from '../../workspace/wired-panel';

export type TextureEditorPanelDeps = WiredPanelDeps;

export function createTextureEditorPanel(deps: TextureEditorPanelDeps): PanelDef {
  return createWiredPanel({ id: 'st-uv', title: 'Texture & UV Editor', defaultZone: 'left' }, deps);
}
