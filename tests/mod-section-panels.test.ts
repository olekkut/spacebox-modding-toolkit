import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { modSectionPanels, sectionPanel, type SectionObject } from '../src/ui/mod/section-panels';
import { createModState } from '../src/ui/mod/mod-state';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, type MockElement } from './helpers/mock-dom';

const cb: ModHubCallbacks = { onStatus: () => {}, onError: () => {}, onOpenInStudio: () => {}, onOpenInShips: () => {} };

describe('Mod IDE sections as module panels', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('sectionPanel: first draw, refresh or reuse of the kept DOM, dispose', () => {
    const calls: string[] = [];
    let cached = false;
    const obj: SectionObject = {
      mount: () => calls.push('mount'),
      render: () => calls.push('render'),
      activateCached: () => cached,
      destroy: () => calls.push('destroy'),
    };
    const def = sectionPanel({ section: 'loot', title: 'Loot' }, () => obj, 'mount');
    expect(def.id).toBe('mod.loot');
    const host = (globalThis as any).document.createElement('div');
    const inst = def.mount(host);
    expect(calls).toEqual(['mount']);
    expect(inst.refresh(false)).toBe(false);
    cached = true;
    expect(inst.refresh(true)).toBe(true); // kept DOM reused, no redraw
    expect(inst.entryActions()).toBeNull();
    inst.dispose();
    expect(calls).toEqual(['mount', 'render', 'destroy']);
  });

  it('the hub mounts Sounds, Loot and Disassembly as panels on first visit and disposes them with the workspace', () => {
    const root = (globalThis as any).document.createElement('div') as MockElement;
    const hub = new ModPackHubPanel(root as any, new StudioStore(), cb);
    hub.mount('overview');
    expect(hub.sectionPanel('loot')).toBeNull(); // not visited yet
    for (const s of ['sounds', 'loot', 'disassembly'] as const) {
      hub.setSection(s);
      expect(hub.sectionPanel(s), s).not.toBeNull();
      expect(root.querySelector<MockElement>(`#mh-sec-${s}`)!.innerHTML.length, s).toBeGreaterThan(0);
    }
    const loot = hub.sectionPanel('loot')!;
    hub.setSection('loot');
    expect(hub.sectionPanel('loot')).toBe(loot); // revisits refresh the same panel
    let disposed = 0;
    const orig = loot.dispose;
    loot.dispose = () => { disposed++; orig(); };
    hub.destroy();
    expect(disposed).toBe(1);
    expect(hub.sectionPanel('loot')).toBeNull();
  });

  it('every section in the nav is a module panel', () => {
    const root = (globalThis as any).document.createElement('div') as MockElement;
    const store = new StudioStore();
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('overview');
    const navSections = root.querySelectorAll<MockElement>('#mh-nav [data-sec]').map((b) => b.dataset.sec!);
    const defs = modSectionPanels(store, cb, createModState()).map((d) => d.section);
    expect(navSections.length).toBeGreaterThan(10);
    expect([...defs].sort()).toEqual([...navSections].sort());
    hub.destroy();
  });

  it('a section whose first draw changes the store is mounted once', () => {
    const root = (globalThis as any).document.createElement('div') as MockElement;
    const store = new StudioStore();
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('overview');
    let mounts = 0;
    // Like Blocks filling in its initial data: the store change syncs the hub again before the panel is recorded.
    (hub as any).sectionDefs.set('loot', sectionPanel({ section: 'loot', title: 'Loot' }, () => ({
      mount: () => { mounts++; store.notify('block'); },
      render: () => {},
      destroy: () => {},
    }), 'mount'));
    hub.setSection('loot');
    expect(mounts).toBe(1);
    expect(hub.sectionPanel('loot')).not.toBeNull();
    hub.destroy();
  });
});
