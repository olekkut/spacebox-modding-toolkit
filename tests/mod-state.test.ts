import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPresetProject } from '../src/core/model-studio';
import { CommandRegistry } from '../src/ui/commands/registry';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { createModCommands } from '../src/ui/mod/mod-commands';
import type { EntryActionKind } from '../src/ui/mod/mod-state';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, type MockElement } from './helpers/mock-dom';

const cb: ModHubCallbacks = { onStatus: () => {}, onError: () => {}, onOpenInStudio: () => {}, onOpenInShips: () => {} };

describe('Mod IDE shared state', () => {
  let cleanup: () => void = () => {};
  let root: MockElement;
  let store: StudioStore;
  beforeEach(() => {
    cleanup = installMockDom();
    root = (globalThis as any).document.createElement('div');
    store = new StudioStore();
    const a = createPresetProject();
    a.meta.blockId = 'alpha';
    const b = createPresetProject();
    b.meta.blockId = 'beta';
    store.workspace.projects = [a, b];
  });
  afterEach(() => cleanup());

  it('the open section is a slice the nav follows', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('overview');
    const seen: string[] = [];
    hub.state.section.on((s) => seen.push(s.section));
    hub.setSection('blocks');
    expect(hub.state.section.get().section).toBe('blocks');
    expect(seen).toEqual(['blocks']);
    expect(root.querySelector<MockElement>('#mh-nav [data-sec="blocks"]')!.className).toContain('on');
    // Writing the slice moves the nav too.
    hub.state.section.set({ section: 'overview' });
    expect(root.querySelector<MockElement>('#mh-nav [data-sec="overview"]')!.className).toContain('on');
    expect(root.querySelector<MockElement>('#mh-nav [data-sec="blocks"]')!.className).not.toContain('on');
  });

  it('Blocks list actions run directly from the Mod IDE commands and move the shared selection', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('blocks');
    const reg = new CommandRegistry();
    reg.register(createModCommands({
      action: () => {},
      scope: () => null, // no label search: only the direct actions can run
      doc: () => ({ querySelector: () => null }),
      entryAction: (k: EntryActionKind) => hub.entryActions()?.[k] ?? null,
    }));
    expect(hub.state.selection.get().blockIndex).toBe(0);
    expect(reg.isEnabled('mod.entry.moveUp')).toBe(false); // first block
    expect(reg.run('mod.entry.moveDown')).toBe(true);
    expect(store.workspace.projects.map((p) => p.meta.blockId)).toEqual(['beta', 'alpha']);
    expect(hub.state.selection.get().blockIndex).toBe(1);
    expect(reg.isEnabled('mod.entry.moveDown')).toBe(false); // now last
    expect(reg.run('mod.entry.duplicate')).toBe(true);
    expect(store.workspace.projects).toHaveLength(3);
    expect(store.workspace.projects[hub.state.selection.get().blockIndex]!.meta.blockId).toMatch(/^alpha_copy/);
    hub.setSection('overview');
    expect(hub.entryActions()).toBeNull();
    expect(reg.isEnabled('mod.entry.duplicate')).toBe(false);
  });
});
