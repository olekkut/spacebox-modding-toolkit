// The Ship Builder side of the plugin API (docs/EXTENSIONS.md, section 4.8; docs/architecture/ui-modules.md, Ship
// Builder step 6). Plugins get `env.ships`: the tool, the selection and the view as read-only views, a way to pick the
// tool, and the Ship Builder commands. Plugin layout presets for the Ship Builder become `Layout:` commands.

import type { PluginRegistry, PluginStateView, ShipsPluginApi } from '../../core/plugins';
import { appCommands, type Command } from '../commands/registry';
import type { ToolkitPluginHost } from '../plugins/plugin-host';
import type { Slice } from '../state/slice';
import type { ShipLayout } from './ship-layout';
import type { ShipState } from './ship-state';

/** What the API needs from the Ship Builder. */
export interface ShipPluginBuilder {
  readonly shipState: ShipState;
  readonly layout: ShipLayout;
}

function view<T extends object>(slice: Slice<T>): PluginStateView<T> {
  return { get: () => slice.get(), on: (fn) => slice.on(fn) };
}

export function createShipsPluginApi(builder: ShipPluginBuilder): ShipsPluginApi {
  const st = builder.shipState;
  return {
    tool: view(st.tool),
    selection: view(st.selection),
    view: view(st.view),
    setTool: (tool) => {
      if (tool === 'remap' || tool === 'place' || tool === 'erase') st.tool.set({ tool });
    },
    runCommand: (id) => (id.startsWith('ships.') ? appCommands.run(id) : false),
    commandIds: () => appCommands.list('ships.').map((c) => c.id),
  };
}

/** `Layout: <label>` commands for the active plugins' Ship Builder layout presets. */
export function shipLayoutPresetCommands(registry: PluginRegistry, builder: ShipPluginBuilder): Command[] {
  return registry.getLayoutPresets('ships').map((preset) => ({
    id: `plugin.layout.${preset.id}`,
    label: `Layout: ${preset.label}`,
    title: `Layout preset from the ${preset.pluginId} plugin`,
    run: () => {
      if (preset.source) builder.layout.setOpen('source', preset.source === 'open');
      if (preset.settings) builder.layout.setOpen('settings', preset.settings === 'open');
    },
  }));
}

/**
 * Gives plugins `env.ships` for this builder and keeps the plugins' Ship Builder layout presets registered as
 * commands. Returns the function that undoes both.
 */
export function bindShipPlugins(builder: ShipPluginBuilder, host: ToolkitPluginHost): () => void {
  const api = createShipsPluginApi(builder);
  host.setShipsApi(api);
  let unregister: (() => void) | null = null;
  const sync = () => {
    unregister?.();
    const cmds = shipLayoutPresetCommands(host.registry, builder);
    unregister = cmds.length ? appCommands.register(cmds) : null;
  };
  sync();
  const offRegistry = host.registry.subscribe(sync);
  return () => {
    offRegistry();
    unregister?.();
    unregister = null;
    if (host.getShipsApi() === api) host.setShipsApi(null);
  };
}
