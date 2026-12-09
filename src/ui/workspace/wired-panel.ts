// A panel whose markup comes from a view function and whose behaviour the workspace wires up (texture editor, 3D
// viewport). It builds the markup inside its host, calls `wire`, and on dispose calls the unwire function it got back
// and empties the host. See docs/architecture/ui-modules.md, section 3.3.

import type { PanelDef, PanelZone } from './panel';

export interface WiredPanelDeps {
  /** The panel's markup. */
  html(): string;
  /** Binds the controls inside `host`; returns the function that unbinds them. */
  wire(host: HTMLElement): () => void;
  /** Brings the panel up to date after it was shown. */
  refresh(): void;
  /** Stops work that only matters while the panel is visible. */
  hide?(): void;
}

export interface WiredPanelMeta {
  id: string;
  title: string;
  defaultZone?: PanelZone;
}

export function createWiredPanel(meta: WiredPanelMeta, deps: WiredPanelDeps): PanelDef {
  return {
    ...meta,
    mount(host) {
      host.innerHTML = deps.html();
      let unwire: (() => void) | null = deps.wire(host);
      return {
        onShow: () => deps.refresh(),
        onHide: () => deps.hide?.(),
        dispose() {
          unwire?.();
          unwire = null;
          host.replaceChildren();
        },
      };
    },
  };
}
