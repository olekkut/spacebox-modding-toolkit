import { describe, expect, it } from 'vitest';
import { PluginRegistry, type ToolkitPlugin } from '../src/core/plugins';
import { appCommands } from '../src/ui/commands/registry';
import { ToolkitPluginHost, createPluginRuntimeContext } from '../src/ui/plugins';
import { createShipCommands } from '../src/ui/ships/ship-commands';
import type { ShipColumn, ShipLayout } from '../src/ui/ships/ship-layout';
import { bindShipPlugins, createShipsPluginApi } from '../src/ui/ships/ship-plugins';
import { createShipState } from '../src/ui/ships/ship-state';

function fakeBuilder() {
  const open: Record<ShipColumn, boolean> = { source: true, settings: true };
  const layout: ShipLayout = { isOpen: (c) => open[c], setOpen: (c, o) => { open[c] = o; } };
  return { builder: { shipState: createShipState(), layout }, open };
}

describe('Ship Builder plugin API (env.ships)', () => {
  it('shows the tool, selection and view, and picks the tool', () => {
    const { builder } = fakeBuilder();
    const api = createShipsPluginApi(builder);
    expect(api.tool.get().tool).toBe('remap');
    const seen: string[] = [];
    const off = api.tool.on((next) => seen.push(next.tool));
    api.setTool('place');
    expect(builder.shipState.tool.get().tool).toBe('place');
    api.setTool('lasso' as never);
    expect(builder.shipState.tool.get().tool).toBe('place');
    off();
    api.setTool('erase');
    expect(seen).toEqual(['place']);
    builder.shipState.selection.set({ placeId: 'default:hull' });
    expect(api.selection.get().placeId).toBe('default:hull');
    builder.shipState.view.set({ autoRotate: true });
    expect(api.view.get().autoRotate).toBe(true);
  });

  it('runs only Ship Builder commands and lists them', () => {
    const { builder } = fakeBuilder();
    const api = createShipsPluginApi(builder);
    const off = appCommands.register(createShipCommands(() => null));
    try {
      expect(api.commandIds()).toContain('ships.export.sbs');
      for (const id of api.commandIds()) expect(id.startsWith('ships.')).toBe(true);
      expect(api.runCommand('mod.entry.new')).toBe(false);
      expect(api.runCommand('ships.export.sbs')).toBe(false); // greyed out: no builder
    } finally {
      off();
    }
  });

  it('reaches plugins as env.ships through the host, and goes away when unbound', () => {
    const { builder } = fakeBuilder();
    const host = new ToolkitPluginHost(new PluginRegistry());
    const ctx = createPluginRuntimeContext(undefined, 'x', { ships: () => host.getShipsApi() });
    expect(ctx.ships).toBeUndefined();
    const unbind = bindShipPlugins(builder, host);
    expect(ctx.ships?.tool.get().tool).toBe('remap');
    unbind();
    expect(host.getShipsApi()).toBeNull();
    expect(ctx.ships).toBeUndefined();
  });

  it('shows plugin Ship Builder layout presets as Layout: commands that set the columns', () => {
    const { builder, open } = fakeBuilder();
    const registry = new PluginRegistry();
    const host = new ToolkitPluginHost(registry);
    const unbind = bindShipPlugins(builder, host);
    const plugin: ToolkitPlugin = {
      manifest: {
        id: 'test.ship-layouts', name: 'Ship layouts', version: '1.0.0', description: '', category: 'tool', scope: 'all',
        defaultEnabled: true, capabilities: { layoutPresets: true },
      },
      activate: (p) => {
        p.registerLayoutPreset({ id: 'pick-only', label: 'Picker Only', workspace: 'ships', source: 'folded' });
        p.registerLayoutPreset({ id: 'mod-roomy', label: 'Roomy', workspace: 'mod', nav: 'folded' });
      },
    };
    registry.register(plugin);
    try {
      expect(appCommands.get('plugin.layout.pick-only')?.label).toBe('Layout: Picker Only');
      expect(appCommands.has('plugin.layout.mod-roomy')).toBe(false); // that one is for the Mod IDE
      appCommands.run('plugin.layout.pick-only');
      expect(open).toEqual({ source: false, settings: true }); // settings left as it was
      registry.disable('test.ship-layouts');
      expect(appCommands.has('plugin.layout.pick-only')).toBe(false);
    } finally {
      unbind();
    }
  });
});
