import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginRegistry, type ToolkitPlugin } from '../src/core/plugins';
import { createPresetProject } from '../src/core/model-studio';
import { appCommands } from '../src/ui/commands/registry';
import {
  TEXTURE_HELPERS_PLUGIN_ID,
  ToolkitPluginHost,
  createPluginRuntimeContext,
  mirrorRgbaHorizontally,
} from '../src/ui/plugins';
import { StudioStore } from '../src/ui/studio-store';
import type { StudioLayoutController } from '../src/ui/studio/studio-layout';
import { bindStudioPlugins } from '../src/ui/studio/studio-plugins';
import { createStudioContext, type StudioContext } from '../src/ui/studio/studio-state-and-shell';
import { onPluginToolbarChange, textureToolbarFor } from '../src/ui/studio/studio-toolbars';
import { installMockDom } from './helpers/mock-dom';

function plugin(id: string, activate: ToolkitPlugin['activate']): ToolkitPlugin {
  return {
    manifest: {
      id, name: id, version: '1.0.0', description: '', category: 'tool', scope: 'all', defaultEnabled: true,
      capabilities: { commands: true, layoutPresets: true },
    },
    activate,
  };
}

describe('3D Design plugin API', () => {
  let cleanup: () => void = () => {};
  let ctx: StudioContext;
  let store: StudioStore;
  let registry: PluginRegistry;
  let host: ToolkitPluginHost;
  let layout: { applyPreset: ReturnType<typeof vi.fn> };
  let unbind: () => void = () => {};

  beforeEach(() => {
    cleanup = installMockDom();
    store = new StudioStore();
    store.workspace.projects = [createPresetProject()];
    ctx = createStudioContext((globalThis as any).document.createElement('div'), store, {
      onOpenModPack: () => {}, onAddToPalette: () => {}, onStatus: () => {}, onError: () => {}, onClose: () => {},
    });
    registry = new PluginRegistry({ storage: null, initialContext: { activeWorkspace: 'studio' } });
    host = new ToolkitPluginHost(registry);
    layout = { applyPreset: vi.fn() };
    unbind = bindStudioPlugins(ctx, { host, layout: () => layout as unknown as StudioLayoutController });
  });
  afterEach(() => {
    unbind();
    cleanup();
  });

  it('gives plugins env.studio while the workspace is open: shared state, commands, undo', () => {
    const env = createPluginRuntimeContext(store, 'x', { registry, studio: () => host.getStudioApi() });
    const studio = env.studio!;
    expect(studio.tool.get().brushSize).toBe(ctx.brushSize);
    const seen: number[] = [];
    const off = studio.tool.on((t) => seen.push(t.opacity));
    ctx.brushOpacity = 0.5;
    off();
    ctx.brushOpacity = 0.25;
    expect(seen).toEqual([0.5]);
    expect(studio.selection.get()).toHaveProperty('partId');
    expect(studio.commandIds()).toEqual(appCommands.list('studio.').map((c) => c.id));
    const pushUndo = vi.spyOn(store, 'pushUndo');
    studio.pushUndo();
    expect(pushUndo).toHaveBeenCalledTimes(1);
    unbind();
    unbind = () => {};
    expect(env.studio).toBeUndefined();
  });

  it('turns plugin commands into workspace commands with toolbar buttons, and removes them again', () => {
    const ran = vi.fn();
    let ready = false;
    let toolbarChanges = 0;
    const offToolbar = onPluginToolbarChange(() => toolbarChanges++);
    const offBuiltIn = appCommands.register({ id: 'studio.undo', label: 'Undo', run: () => {} });
    registry.register(plugin('test.stamp', (p) => {
      p.registerCommand({
        id: 'test.stamp.star', label: 'Star', category: 'Texture', workspace: 'studio',
        toolbar: ['studio.texture.paint'], when: () => ready, run: ran,
      });
      // A plugin cannot take over a built-in id.
      p.registerCommand({ id: 'studio.undo', label: 'Hijack', category: 'Edit', workspace: 'studio', run: ran });
    }));
    expect(appCommands.has('test.stamp.star')).toBe(true);
    expect(textureToolbarFor('paint')).toContain('test.stamp.star');
    expect(textureToolbarFor('edit')).not.toContain('test.stamp.star');
    expect(toolbarChanges).toBeGreaterThan(0);
    // `when` greys the button out instead of removing it.
    expect(appCommands.isEnabled('test.stamp.star')).toBe(false);
    ready = true;
    expect(appCommands.run('test.stamp.star')).toBe(true);
    return Promise.resolve().then(() => {
      expect(ran).toHaveBeenCalledTimes(1);
      expect(appCommands.get('studio.undo')?.label).not.toBe('Hijack');
      registry.disable('test.stamp');
      expect(appCommands.has('test.stamp.star')).toBe(false);
      expect(textureToolbarFor('paint')).not.toContain('test.stamp.star');
      offToolbar();
      offBuiltIn();
    });
  });

  it('shows plugin layout presets as Layout: commands', () => {
    registry.register(plugin('test.layouts', (p) => {
      p.registerLayoutPreset({ id: 'wide', label: 'Wide texture', workspace: 'studio', uvShare: 0.7, left: 'folded' });
    }));
    expect(registry.getLayoutPresets('studio').map((l) => l.id)).toEqual(['wide']);
    const cmd = appCommands.get('plugin.layout.wide');
    expect(cmd?.label).toBe('Layout: Wide texture');
    appCommands.run('plugin.layout.wide');
    expect(layout.applyPreset).toHaveBeenCalledWith({ center: undefined, uvShare: 0.7, left: 'folded', right: undefined });
    registry.disable('test.layouts');
    expect(appCommands.has('plugin.layout.wide')).toBe(false);
  });

  it('example plugin: Mirror layer flips the layer being painted, with one undo step', async () => {
    registry.enable(TEXTURE_HELPERS_PLUGIN_ID);
    host.bind(store);
    expect(textureToolbarFor('paint')).toContain('texture-helpers.mirror');
    expect(appCommands.has('plugin.layout.texture-helpers.paint-focus')).toBe(true);
    const tex = store.project.texture;
    tex.on.fill(0);
    tex.on.set([255, 0, 0, 255], 0); // top-left pixel red
    const pushUndo = vi.spyOn(store, 'pushUndo');
    expect(appCommands.run('texture-helpers.mirror')).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    const right = (tex.width - 1) * 4;
    expect([...tex.on.slice(right, right + 4)]).toEqual([255, 0, 0, 255]);
    expect(tex.on[0]).toBe(0);
    expect(pushUndo).toHaveBeenCalledTimes(1);
    host.unbind();
  });
});

describe('mirrorRgbaHorizontally', () => {
  it('flips each row and keeps an odd middle column', () => {
    const px = new Uint8Array([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
    mirrorRgbaHorizontally(px, 3, 1);
    expect([...px]).toEqual([3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1]);
  });
});
