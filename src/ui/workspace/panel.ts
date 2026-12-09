// Panel contract: every tool window is a module that builds its own DOM inside a host element, reads shared state and
// runs commands, and never imports another panel. See docs/architecture/ui-modules.md, section 3.3.

export type PanelZone = 'left' | 'right' | 'bottom';

export interface PanelInstance {
  dispose(): void;
  /** The panel became visible again (tab switch, workspace shown). */
  onShow?(): void;
  /** The panel was hidden (workspace switched away): stop work that only matters while it is visible. */
  onHide?(): void;
}

export interface PanelDef {
  /** Dock id, also the key for the saved layout: `studio.palette`. */
  id: string;
  title: string;
  icon?: string;
  /** Column the panel docks to by default. */
  defaultZone?: PanelZone;
  /** Dock id of a window this panel shares tabs with by default. */
  defaultTabWith?: string;
  /** Builds the panel inside `host`. The workspace that creates the definition binds its own state in a closure. */
  mount(host: HTMLElement): PanelInstance;
}

/** Mounts a panel, keeping a failing panel from breaking the workspace. Returns null when `mount` throws. */
export function mountPanel(def: PanelDef, host: HTMLElement, onError?: (msg: string) => void): PanelInstance | null {
  try {
    return def.mount(host);
  } catch (err) {
    onError?.(`${def.title}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
