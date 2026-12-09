import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginRegistry } from '../src/core/plugins';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { bindModPlugins, createModPluginApi } from '../src/ui/mod/mod-plugins';
import { ToolkitPluginHost, createPluginRuntimeContext } from '../src/ui/plugins';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, type MockElement } from './helpers/mock-dom';

const cb: ModHubCallbacks = { onStatus: () => {}, onError: () => {}, onOpenInStudio: () => {}, onOpenInShips: () => {} };

describe('Mod IDE plugin API (env.mod)', () => {
  let cleanup: () => void = () => {};
  let hub: ModPackHubPanel;
  beforeEach(() => {
    cleanup = installMockDom();
    const root = (globalThis as any).document.createElement('div') as MockElement;
    hub = new ModPackHubPanel(root as any, new StudioStore(), cb);
    hub.mount('overview');
  });
  afterEach(() => {
    hub.destroy();
    cleanup();
  });

  it('follows and opens sections, and shows the shared selection', () => {
    const api = createModPluginApi(hub);
    expect(api.section.get().section).toBe('overview');
    const seen: string[] = [];
    const off = api.section.on((next) => seen.push(next.section));
    expect(api.openSection('items')).toBe(true);
    expect(hub.state.section.get().section).toBe('items');
    expect(api.openSection('no-such-section')).toBe(false);
    expect(hub.state.section.get().section).toBe('items');
    off();
    api.openSection('mobs');
    expect(seen).toEqual(['items']);
    hub.state.selection.set({ mobId: 'drone' });
    expect(api.selection.get().mobId).toBe('drone');
  });

  it('runs only Mod IDE commands and lists them', () => {
    const api = createModPluginApi(hub);
    expect(api.runCommand('studio.part.addBox')).toBe(false);
    for (const id of api.commandIds()) expect(id.startsWith('mod.')).toBe(true);
  });

  it('reaches plugins as env.mod through the host, and goes away when unbound', () => {
    const host = new ToolkitPluginHost(new PluginRegistry());
    const ctx = createPluginRuntimeContext(undefined, 'x', { mod: () => host.getModApi() });
    expect(ctx.mod).toBeUndefined();
    const unbind = bindModPlugins(hub, host);
    expect(ctx.mod?.section.get().section).toBe('overview'); // a context made earlier sees it too
    unbind();
    expect(host.getModApi()).toBeNull();
    expect(ctx.mod).toBeUndefined();
  });
});
