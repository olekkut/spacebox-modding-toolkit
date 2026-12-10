import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommandRegistry } from '../src/ui/commands/registry';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { createModCommands } from '../src/ui/mod/mod-commands';
import {
  MOD_LAYOUT_STORAGE_KEY, ModLayoutController, NAV_FOLD_BELOW_PX, isNavFolded, loadModLayout, normalizeModLayout,
} from '../src/ui/mod/mod-layout';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, type MockElement } from './helpers/mock-dom';

const cb: ModHubCallbacks = { onStatus: () => {}, onError: () => {}, onOpenInStudio: () => {}, onOpenInShips: () => {} };

function memoryStorage(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

describe('Mod IDE layout: the section list', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('reads saved settings, falling back to automatic', () => {
    expect(normalizeModLayout(null)).toEqual({ nav: 'auto' });
    expect(normalizeModLayout({ nav: 'folded' })).toEqual({ nav: 'folded' });
    expect(normalizeModLayout({ nav: 'sideways' })).toEqual({ nav: 'auto' });
    expect(loadModLayout(memoryStorage({ [MOD_LAYOUT_STORAGE_KEY]: '{not json' }))).toEqual({ nav: 'auto' });
  });

  it('automatic folds only on narrow windows', () => {
    expect(isNavFolded('auto', NAV_FOLD_BELOW_PX - 1)).toBe(true);
    expect(isNavFolded('auto', NAV_FOLD_BELOW_PX)).toBe(false);
    expect(isNavFolded('auto', 0)).toBe(false); // not laid out yet
    expect(isNavFolded('open', 300)).toBe(false);
    expect(isNavFolded('folded', 3000)).toBe(true);
  });

  it('the Section List command folds and opens the list, names move to tooltips, and the choice is saved', () => {
    const root = (globalThis as any).document.createElement('div') as MockElement;
    const hub = new ModPackHubPanel(root as any, new StudioStore(), cb);
    hub.mount('overview');
    const store = memoryStorage();
    (root as any).clientWidth = 1400; // wide: automatic leaves the list open
    hub.layout?.dispose();
    hub.layout = new ModLayoutController(root as unknown as HTMLElement, store);
    const reg = new CommandRegistry();
    reg.register(createModCommands({
      action: () => {}, scope: () => null, doc: () => ({ querySelector: () => null }), layout: () => hub.layout,
    }));
    const body = root.querySelector<MockElement>('.mh-body')!;
    const blocksBtn = root.querySelector<MockElement>('#mh-nav [data-sec="blocks"]')!;
    expect(reg.isChecked('mod.layout.nav')).toBe(true); // open
    reg.run('mod.layout.nav');
    expect(body.classList.contains('nav-folded')).toBe(true);
    expect(blocksBtn.getAttribute('title')).toBe('Blocks');
    expect(reg.isChecked('mod.layout.nav')).toBe(false);
    expect(JSON.parse(store.data.get(MOD_LAYOUT_STORAGE_KEY)!)).toEqual({ nav: 'folded' });
    reg.run('mod.layout.nav');
    expect(body.classList.contains('nav-folded')).toBe(false);
    expect(blocksBtn.getAttribute('title')).toBeNull();
    hub.layout!.setNav('auto');
    (root as any).clientWidth = 700; // narrow: automatic folds it
    hub.layout!.apply();
    expect(body.classList.contains('nav-folded')).toBe(true);
    hub.destroy();
    expect(hub.layout).toBeNull();
  });

  it('the command is greyed out without an open Mod IDE', () => {
    const reg = new CommandRegistry();
    reg.register(createModCommands({ action: () => {}, scope: () => null, doc: () => ({ querySelector: () => null }), layout: () => null }));
    expect(reg.isEnabled('mod.layout.nav')).toBe(false);
  });
});
