// The Mod IDE side of the plugin API (docs/EXTENSIONS.md, section 4.7). Once the Mod IDE is open, plugins get
// `env.mod`: the open section and the shared selection as read-only views, a way to open a section, and the Mod IDE
// commands. Plugin commands, menus and panels for the Mod IDE already work through the plugin host and the command
// search; this adds what they need to follow and drive the workspace.

import type { ModPluginApi, PluginStateView } from '../../core/plugins';
import { appCommands } from '../commands/registry';
import type { ToolkitPluginHost } from '../plugins/plugin-host';
import type { Slice } from '../state/slice';
import type { ModState } from './mod-state';

/** What the API needs from the Mod IDE hub. */
export interface ModPluginHub {
  readonly state: ModState;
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

/** Gives plugins `env.mod` for this hub. Returns the function that takes it away again. */
export function bindModPlugins(hub: ModPluginHub, host: ToolkitPluginHost): () => void {
  const api = createModPluginApi(hub);
  host.setModApi(api);
  return () => {
    if (host.getModApi() === api) host.setModApi(null);
  };
}
