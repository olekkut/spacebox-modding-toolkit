// The Mod IDE side of the plugin API (docs/EXTENSIONS.md, section 4.7). Once the Mod IDE is open, plugins get
// `env.mod`: the open section and the shared selection as read-only views, a way to open a section, and the Mod IDE
// commands. Plugin layout presets for the Mod IDE become `Layout:` commands. Plugin commands, menus and panels for the
// Mod IDE already work through the plugin host and the command search.

import type { ModPluginApi, PluginRegistry, PluginStateView } from '../../core/plugins';
import { appCommands, type Command } from '../commands/registry';
import type { ToolkitPluginHost } from '../plugins/plugin-host';
import type { Slice } from '../state/slice';
import type { ModLayoutController } from './mod-layout';
import type { ModState } from './mod-state';

/** What the API needs from the Mod IDE hub. */
export interface ModPluginHub {
  readonly state: ModState;
  /** The section list's layout, once the hub is mounted. */
  readonly layout?: ModLayoutController | null;
  hasSection(section: string): boolean;
  setSection(section: never): void;
}

/** A view that reads the slice when it is used, so the API can be made before the hub's state is complete. */
function view<T extends object>(slice: () => Slice<T>): PluginStateView<T> {
  return {
    get: () => slice().get(),
    on: (fn) => slice().on(fn),
  };
}

export function createModPluginApi(hub: ModPluginHub): ModPluginApi {
  return {
    section: view(() => hub.state.section),
    selection: view(() => hub.state.selection),
    openSection(section) {
      if (!hub.hasSection(section)) return false;
      hub.setSection(section as never);
      return true;
    },
    runCommand: (id) => (id.startsWith('mod.') ? appCommands.run(id) : false),
    commandIds: () => appCommands.list('mod.').map((c) => c.id),
  };
}

/** `Layout: <label>` commands for the active plugins' Mod IDE layout presets. */
export function modLayoutPresetCommands(registry: PluginRegistry, hub: ModPluginHub): Command[] {
  return registry.getLayoutPresets('mod').map((preset) => ({
    id: `plugin.layout.${preset.id}`,
    label: `Layout: ${preset.label}`,
    title: `Layout preset from the ${preset.pluginId} plugin`,
    enabled: () => Boolean(hub.layout),
    run: () => {
      if (preset.nav) hub.layout?.setNav(preset.nav);
    },
  }));
}

/**
 * Gives plugins `env.mod` for this hub and keeps the plugins' Mod IDE layout presets registered as commands. Returns
 * the function that undoes both.
 */
export function bindModPlugins(hub: ModPluginHub, host: ToolkitPluginHost): () => void {
  const api = createModPluginApi(hub);
  host.setModApi(api);
  let unregister: (() => void) | null = null;
  const sync = () => {
    unregister?.();
    const cmds = modLayoutPresetCommands(host.registry, hub);
    unregister = cmds.length ? appCommands.register(cmds) : null;
  };
  sync();
  const offRegistry = host.registry.subscribe(sync);
  return () => {
    offRegistry();
    unregister?.();
    unregister = null;
    if (host.getModApi() === api) host.setModApi(null);
  };
}
