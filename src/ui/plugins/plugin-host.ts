// Strict leaf UI adapter binding `PluginRegistry` (`src/core/plugins/`) to `StudioStore`,
// entity context action toolbars, and injected workspace shell callbacks.
// ZERO imports from `workspace-shell.ts`, `app-menus-and-palette.ts`, or `src/ui/panels/*`.

import {
  globalPluginRegistry,
  type PluginEntityKind,
  type PluginEvalContext,
  type PluginRecordState,
  type PluginRegistry,
  type PluginRuntimeContext,
  type RegisteredPluginPanel,
  type ModPluginApi, type ShipsPluginApi,
  type StudioPluginApi,
} from '../../core/plugins';
import { TEXTURE_HELPERS_PLUGIN } from './texture-helpers-plugin';
import { escapeHtml } from '../../core/syntax-highlight';
import { RIBBON_ICON_NAMES, iconSvg, ribbonIconSvg, type StudioIconName } from '../components/icons';
import type { StudioStore } from '../studio-store';
import {
  MEDIAWIKI_PLUGIN,
  bindMediaWikiRegistryBridge,
  reconcileMediaWikiExternalStorage,
} from './mediawiki-plugin';

const BOUND_ENTITY_BUTTONS = new WeakSet<object>();

/**
 * Idempotently registers built-in plugins (`MEDIAWIKI_PLUGIN`) on `registry`
 * (defaults to `globalPluginRegistry`) and wires bidirectional legacy preference sync.
 */
export function ensureBuiltinPluginsRegistered(
  registry: PluginRegistry = globalPluginRegistry,
): PluginRegistry {
  if (!registry.getState(MEDIAWIKI_PLUGIN.manifest.id)) {
    registry.register(MEDIAWIKI_PLUGIN);
  }
  if (!registry.getState(TEXTURE_HELPERS_PLUGIN.manifest.id)) {
    registry.register(TEXTURE_HELPERS_PLUGIN);
  }
  bindMediaWikiRegistryBridge(registry);
  return registry;
}

/**
 * Synchronizes `registry`'s workspace evaluation context (`extendsMod`, `activeWorkspace`,
 * `activeSection`, `targetVersion`) with `store`, and reconciles external storage edits.
 */
export function syncRegistryWithStore(
  store: StudioStore,
  registry: PluginRegistry = globalPluginRegistry,
): PluginEvalContext {
  ensureBuiltinPluginsRegistered(registry);
  reconcileMediaWikiExternalStorage(registry);
  const rawExtends = store.workspace.config?.Extends;
  const evalCtx: PluginEvalContext = {
    extendsMod: typeof rawExtends === 'string' ? rawExtends : store.workspace.extendsMod ?? '',
    activeWorkspace: store.activeWorkspaceTab,
    activeSection: store.activeSection,
    targetVersion: store.targetVersion,
  };
  registry.setWorkspaceContext(evalCtx);
  return evalCtx;
}

export function createPluginRuntimeContext(
  store: StudioStore | undefined,
  pluginId: string,
  opts?: {
    registry?: PluginRegistry;
    onStatus?: (msg: string) => void;
    onError?: (msg: string) => void;
    /** The 3D Design API as it is when the plugin reads it (a panel mounted before 3D Design opened sees it later). */
    studio?: () => StudioPluginApi | null;
    /** The Mod IDE API, read the same way. */
    mod?: () => ModPluginApi | null;
    /** The Ship Builder API, read the same way. */
    ships?: () => ShipsPluginApi | null;
  },
): PluginRuntimeContext {
  const reg = opts?.registry ?? globalPluginRegistry;
  const evalCtx = store ? syncRegistryWithStore(store, reg) : reg.getWorkspaceContext();
  const state = reg.getState(pluginId);
  const studio = opts?.studio;
  const mod = opts?.mod;
  const ships = opts?.ships;
  return {
    ...evalCtx,
    store,
    settings: state ? { ...state.settings } : {},
    status: opts?.onStatus,
    error: opts?.onError,
    get studio() {
      return studio?.() ?? undefined;
    },
    get mod() {
      return mod?.() ?? undefined;
    },
    get ships() {
      return ships?.() ?? undefined;
    },
  };
}

export interface RenderEntityPluginActionsOptions {
  registry?: PluginRegistry;
  buttonClass?: string;
  style?: string;
}

/**
 * Renders HTML `<button>` controls for all active plugin entity actions matching `kind` and `entity`.
 */
export function renderEntityPluginActionsHtml(
  store: StudioStore,
  kind: PluginEntityKind,
  entity: unknown,
  opts?: RenderEntityPluginActionsOptions,
): string {
  const reg = ensureBuiltinPluginsRegistered(opts?.registry);
  const evalCtx = syncRegistryWithStore(store, reg);
  const actions = reg.getEntityActions(kind, evalCtx, entity);
  if (actions.length === 0) return '';

  return actions
    .map((act) => {
      const idAttr = act.buttonId ? ` id="${escapeHtml(act.buttonId)}"` : '';
      const cls = escapeHtml(act.className || opts?.buttonClass || 'dcc-icon-btn');
      const titleAttr = act.title ? ` title="${escapeHtml(act.title)}"` : '';
      const styleAttr = opts?.style ? ` style="${escapeHtml(opts.style)}"` : '';
      const iconHtml = act.icon
        ? `${RIBBON_ICON_NAMES.includes(act.icon) ? ribbonIconSvg(act.icon, 12) : iconSvg(act.icon as StudioIconName, 11)} `
        : '';
      return `<button type="button"${idAttr} class="${cls}" data-plugin-entity-act="${escapeHtml(act.id)}"${titleAttr}${styleAttr}>${iconHtml}${escapeHtml(act.label)}</button>`;
    })
    .join('');
}

export interface BindEntityPluginActionsOptions {
  registry?: PluginRegistry;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
}

/**
 * Wires click handlers onto buttons rendered by `renderEntityPluginActionsHtml` inside `root`.
 * Safe for both browser DOM and unit-test `MockElement` trees (uses `.dataset.pluginEntityAct`).
 */
export function bindEntityPluginActions(
  root: HTMLElement,
  store: StudioStore,
  kind: PluginEntityKind,
  getEntity: () => unknown | Promise<unknown>,
  opts?: BindEntityPluginActionsOptions,
): void {
  const buttons = Array.from(root.querySelectorAll<HTMLElement>('button'));
  for (const btn of buttons) {
    const actId = btn.dataset?.pluginEntityAct;
    if (!actId || BOUND_ENTITY_BUTTONS.has(btn)) continue;
    BOUND_ENTITY_BUTTONS.add(btn);
    btn.addEventListener('click', () => {
      void (async () => {
        try {
          const reg = ensureBuiltinPluginsRegistered(opts?.registry);
          const evalCtx = syncRegistryWithStore(store, reg);
          const entity = await getEntity();
          const actions = reg.getEntityActions(kind, evalCtx, entity);
          const match = actions.find((a) => a.id === actId);
          if (!match) return;
          const runtimeCtx = createPluginRuntimeContext(store, match.pluginId, opts);
          await match.run(runtimeCtx, entity);
        } catch (err) {
          opts?.onError?.(err instanceof Error ? err.message : String(err));
        }
      })();
    });
  }
}

export interface PluginHostCallbacks {
  /**
   * Mounts `panel` into the host UI. Return a cleanup function (or `void` if mounted with no disposer),
   * or return `false` if the target workspace container is not lazily initialized yet (will retry on `refreshPanels()`).
   */
  onMountPanel?: (
    panel: RegisteredPluginPanel,
    runtimeCtx: PluginRuntimeContext,
  ) => (() => void) | void | false;
  onUnmountPanel?: (panelId: string, workspace: 'mod' | 'studio' | 'ships') => void;
  onRefreshMenus?: (plugins: PluginRecordState[], evalCtx: PluginEvalContext) => void;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
}

interface MountedPanelRecord {
  panel: RegisteredPluginPanel;
  cleanup?: () => void;
}

export class ToolkitPluginHost {
  readonly registry: PluginRegistry;
  private store: StudioStore | null = null;
  private cb: PluginHostCallbacks = {};
  private unsubStore: (() => void) | null = null;
  private unsubSession: (() => void) | null = null;
  private unsubRegistry: (() => void) | null = null;
  private mountedPanels = new Map<string, MountedPanelRecord>();
  private studioApi: StudioPluginApi | null = null;
  private modApi: ModPluginApi | null = null;
  private shipsApi: ShipsPluginApi | null = null;

  constructor(registry: PluginRegistry = globalPluginRegistry) {
    this.registry = ensureBuiltinPluginsRegistered(registry);
  }

  bind(store: StudioStore, callbacks: PluginHostCallbacks = {}): () => void {
    this.unbind();
    this.store = store;
    this.cb = callbacks;
    ensureBuiltinPluginsRegistered(this.registry);
    syncRegistryWithStore(store, this.registry);

    this.unsubStore = store.subscribe(() => {
      if (!this.store) return;
      syncRegistryWithStore(this.store, this.registry);
    });
    this.unsubSession = store.onSessionChange(() => {
      if (!this.store) return;
      syncRegistryWithStore(this.store, this.registry);
    });
    this.unsubRegistry = this.registry.subscribe((plugins) => {
      this.reconcilePanels();
      this.cb.onRefreshMenus?.(plugins, this.getEvalContext());
    });

    this.reconcilePanels();
    this.cb.onRefreshMenus?.(this.registry.listPlugins(), this.getEvalContext());

    return () => this.unbind();
  }

  getEvalContext(): PluginEvalContext {
    if (this.store) {
      return syncRegistryWithStore(this.store, this.registry);
    }
    return this.registry.getWorkspaceContext();
  }

  /** Set by the 3D Design workspace when it opens (and cleared when it is destroyed); plugins read it as `env.studio`. */
  setStudioApi(api: StudioPluginApi | null): void {
    this.studioApi = api;
  }

  /** The 3D Design API, or null before the workspace has been opened. */
  getStudioApi(): StudioPluginApi | null {
    return this.studioApi;
  }

  /** Set by the Mod IDE when it opens; plugins read it as `env.mod`. */
  setModApi(api: ModPluginApi | null): void {
    this.modApi = api;
  }

  /** The Mod IDE API, or null before the Mod IDE has been opened. */
  getModApi(): ModPluginApi | null {
    return this.modApi;
  }

  /** Set by the Ship Builder; plugins read it as `env.ships`. */
  setShipsApi(api: ShipsPluginApi | null): void {
    this.shipsApi = api;
  }

  /** The Ship Builder API, or null before the builder exists. */
  getShipsApi(): ShipsPluginApi | null {
    return this.shipsApi;
  }

  refreshPanels(): void {
    this.reconcilePanels();
  }

  /** Runs a plugin command. `override` replaces parts of the workspace context (3D Design passes its workspace). */
  async runCommand(commandId: string, override?: Partial<PluginEvalContext>): Promise<boolean> {
    const evalCtx = { ...this.getEvalContext(), ...override };
    const cmd = this.registry.getCommands(evalCtx).find((c) => c.id === commandId);
    if (!cmd) return false;
    const runtimeCtx = createPluginRuntimeContext(this.store ?? undefined, cmd.pluginId, {
      registry: this.registry,
      onStatus: this.cb.onStatus,
      onError: this.cb.onError,
      studio: () => this.studioApi,
      mod: () => this.modApi,
      ships: () => this.shipsApi,
    });
    try {
      await cmd.run(runtimeCtx);
      return true;
    } catch (err) {
      this.cb.onError?.(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  async runExporter(exporterId: string): Promise<boolean> {
    const evalCtx = this.getEvalContext();
    const exp = this.registry.getExporters(evalCtx).find((e) => e.id === exporterId);
    if (!exp?.exportWorkspace) return false;
    const runtimeCtx = createPluginRuntimeContext(this.store ?? undefined, exp.pluginId, {
      registry: this.registry,
      onStatus: this.cb.onStatus,
      onError: this.cb.onError,
      studio: () => this.studioApi,
      mod: () => this.modApi,
      ships: () => this.shipsApi,
    });
    try {
      await exp.exportWorkspace(runtimeCtx);
      return true;
    } catch (err) {
      this.cb.onError?.(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  unbind(): void {
    this.unsubStore?.();
    this.unsubStore = null;
    this.unsubSession?.();
    this.unsubSession = null;
    this.unsubRegistry?.();
    this.unsubRegistry = null;

    for (const [key, rec] of Array.from(this.mountedPanels.entries())) {
      try {
        rec.cleanup?.();
      } catch {
        /* isolate panel unmount errors */
      }
      this.cb.onUnmountPanel?.(rec.panel.id, rec.panel.workspace);
      this.mountedPanels.delete(key);
    }
    this.store = null;
    this.cb = {};
  }

  destroy(): void {
    this.unbind();
  }

  private reconcilePanels(): void {
    const desired = this.registry.getPanels();
    const desiredKeys = new Set<string>();
    for (const panel of desired) {
      desiredKeys.add(`${panel.workspace}:${panel.id}`);
    }

    for (const [key, rec] of Array.from(this.mountedPanels.entries())) {
      if (!desiredKeys.has(key)) {
        try {
          rec.cleanup?.();
        } catch {
          /* isolate panel unmount errors */
        }
        this.cb.onUnmountPanel?.(rec.panel.id, rec.panel.workspace);
        this.mountedPanels.delete(key);
      }
    }

    if (!this.cb.onMountPanel) return;

    for (const panel of desired) {
      const key = `${panel.workspace}:${panel.id}`;
      if (this.mountedPanels.has(key)) continue;
      const runtimeCtx = createPluginRuntimeContext(this.store ?? undefined, panel.pluginId, {
        registry: this.registry,
        onStatus: this.cb.onStatus,
        onError: this.cb.onError,
        studio: () => this.studioApi,
        mod: () => this.modApi,
        ships: () => this.shipsApi,
      });
      try {
        const cleanup = this.cb.onMountPanel(panel, runtimeCtx);
        if (cleanup !== false) {
          this.mountedPanels.set(key, {
            panel,
            cleanup: typeof cleanup === 'function' ? cleanup : undefined,
          });
        }
      } catch (err) {
        this.cb.onError?.(err instanceof Error ? err.message : String(err));
      }
    }
  }
}

export const globalPluginHost = new ToolkitPluginHost(globalPluginRegistry);
