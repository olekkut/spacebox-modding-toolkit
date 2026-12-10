// The 3D Design side of the plugin API (docs/EXTENSIONS.md, section 4.6). While the workspace is open it:
// - gives plugins `env.studio`: the shared tool / selection / hover state, the workspace's commands, undo, and a way to
//   show project changes;
// - turns plugin commands for 3D Design into workspace commands, so they run from the command search and, when they
//   ask for it, from the texture toolbar;
// - turns plugin layout presets into `Layout:` commands.
// Plugin panels for 3D Design are docked by the workspace shell like every plugin panel.

import type {
  PluginEvalContext, PluginRegistry, PluginToolbarSlot, RegisteredPluginCommand, StudioPluginApi,
} from '../../core/plugins';
import { appCommands, type Command } from '../commands/registry';
import type { ToolkitPluginHost } from '../plugins/plugin-host';
import { texCanvasOf } from './services/texture-canvas-service';
import { viewportOf } from './services/viewport-service';
import type { StudioLayoutController } from './studio-layout';
import { emitStoreChange, pushStudioUndo, type StudioContext } from './studio-state-and-shell';
import { setPluginToolbarItems } from './studio-toolbars';

export function createStudioPluginApi(ctx: StudioContext): StudioPluginApi {
  const view = <T extends object>(slice: { get(): Readonly<T>; on(fn: (n: Readonly<T>, p: Readonly<T>) => void): () => void }) => ({
    get: () => slice.get(),
    on: (fn: (n: Readonly<T>, p: Readonly<T>) => void) => slice.on(fn),
  });
  return {
    tool: view(ctx.state.tool),
    selection: view(ctx.state.selection),
    hover: view(ctx.state.hover),
    runCommand: (id) => appCommands.run(id),
    commandIds: () => appCommands.list('studio.').map((c) => c.id),
    pushUndo: () => pushStudioUndo(ctx),
    projectChanged(kind = 'paint') {
      if (kind === 'block') {
        ctx.syncAll();
        emitStoreChange(ctx, 'block');
        return;
      }
      viewportOf(ctx).syncTextures();
      texCanvasOf(ctx).render();
      texCanvasOf(ctx).renderMini();
      emitStoreChange(ctx, 'paint');
    },
  };
}

export interface StudioPluginBridgeDeps {
  host: ToolkitPluginHost;
  /** The workspace's layout controller, for layout presets. */
  layout(): StudioLayoutController | null;
}

const SLOTS: readonly PluginToolbarSlot[] = ['studio.texture.paint', 'studio.texture.edit'];

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** Connects the plugin system to an open 3D Design workspace. Returns the function that disconnects it. */
export function bindStudioPlugins(ctx: StudioContext, deps: StudioPluginBridgeDeps): () => void {
  const { host } = deps;
  const registry: PluginRegistry = host.registry;
  host.setStudioApi(createStudioPluginApi(ctx));
  const studioEnv = (): PluginEvalContext => ({ ...host.getEvalContext(), activeWorkspace: 'studio' });

  let unregister: (() => void) | null = null;
  const sync = () => {
    unregister?.();
    unregister = null;
    // `when` is checked when the button is drawn (greyed out), not here, so buttons do not come and go.
    const pluginCmds = registry
      .listActiveCommands()
      .filter((c) => c.workspace === 'studio' || Boolean(c.toolbar?.length));
    const cmds: Command[] = [];
    const toolbar = new Map<PluginToolbarSlot, string[]>(SLOTS.map((s) => [s, []]));
    for (const pc of pluginCmds) {
      // Built-in commands keep their ids; a plugin cannot replace one.
      const existing = appCommands.get(pc.id) as (Command & { pluginId?: string }) | undefined;
      if (existing && !existing.pluginId) continue;
      cmds.push(toCommand(pc));
      for (const slot of pc.toolbar ?? []) toolbar.get(slot)?.push(pc.id);
    }
    for (const preset of registry.getLayoutPresets('studio')) {
      cmds.push({
        id: `plugin.layout.${preset.id}`,
        label: `Layout: ${preset.label}`,
        title: `Layout preset from the ${preset.pluginId} plugin`,
        run: () => {
          deps.layout()?.applyPreset({
            center: preset.center,
            uvShare: preset.uvShare,
            left: preset.left,
            right: preset.right,
          });
        },
      });
    }
    unregister = cmds.length ? appCommands.register(cmds) : null;
    for (const slot of SLOTS) setPluginToolbarItems(slot, toolbar.get(slot) ?? []);
  };

  const toCommand = (pc: RegisteredPluginCommand): Command & { pluginId: string } => ({
    id: pc.id,
    pluginId: pc.pluginId,
    label: pc.label,
    icon: pc.icon,
    title: pc.hint ?? pc.label,
    enabled: () => (pc.when ? safe(() => pc.when!(studioEnv()), false) : true),
    checked: pc.checked ? () => safe(() => pc.checked!(studioEnv()), false) : undefined,
    run: () => {
      void host.runCommand(pc.id, { activeWorkspace: 'studio' });
    },
  });

  sync();
  const offRegistry = registry.subscribe(() => sync());
  return () => {
    offRegistry();
    unregister?.();
    unregister = null;
    for (const slot of SLOTS) setPluginToolbarItems(slot, []);
    if (host.getStudioApi()) host.setStudioApi(null);
  };
}
