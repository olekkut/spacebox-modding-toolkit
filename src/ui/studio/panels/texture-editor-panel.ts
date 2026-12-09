// Texture & UV Editor window as a module panel (docs/architecture/ui-modules.md, step 6). It builds its markup inside
// its host, has the workspace wire its controls and canvas there, and takes all of it down again on dispose. Drawing
// and hit testing go through the texture canvas service; the workspace passes what the panel needs as deps.

import type { PanelDef } from '../../workspace/panel';

export interface TextureEditorPanelDeps {
  /** The editor's markup (views/texture-editor-view.ts). */
  html(): string;
  /** Binds the controls, the toolbar and the canvas inside `host`; returns the function that unbinds them. */
  wire(host: HTMLElement): () => void;
  /** Brings the toolbar and canvas up to date (the panel was shown, or the commands it lists were registered). */
  refresh(): void;
}

export function createTextureEditorPanel(deps: TextureEditorPanelDeps): PanelDef {
  return {
    id: 'st-uv',
    title: 'Texture & UV Editor',
    defaultZone: 'left',
    mount(host) {
      host.innerHTML = deps.html();
      let unwire: (() => void) | null = deps.wire(host);
      return {
        onShow: () => deps.refresh(),
        dispose() {
          unwire?.();
          unwire = null;
          host.replaceChildren();
        },
      };
    },
  };
}
