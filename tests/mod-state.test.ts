import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPresetProject } from '../src/core/model-studio';
import { CommandRegistry } from '../src/ui/commands/registry';
import { ModPackHubPanel, type ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { GenerationPanel } from '../src/ui/panels/generation-panel';
import { RecipesPanel } from '../src/ui/panels/recipes-panel';
import { createModCommands, sectionAction } from '../src/ui/mod/mod-commands';
import type { EntryActionKind } from '../src/ui/mod/mod-state';
import { StudioStore } from '../src/ui/studio-store';
import { RawJsonEditorComponent } from '../src/ui/components/raw-json-editor';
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
    // Overview has no list (only Raw JSON): Duplicate falls back to the label search, which finds nothing here
    expect(sectionAction(hub.entryActions(), 'duplicate')).toBeNull();
    expect(reg.isEnabled('mod.entry.duplicate')).toBe(false);
  });

  const commandsFor = (hub: ModPackHubPanel, sectionHasLabels = false) => {
    const reg = new CommandRegistry();
    reg.register(createModCommands({
      action: () => {},
      scope: () => (sectionHasLabels ? (root as unknown as HTMLElement) : null),
      doc: () => ({ querySelector: () => null }),
      entryAction: (k: EntryActionKind) => sectionAction(hub.entryActions(), k),
    }));
    return reg;
  };

  it('Items list actions run directly and keep order.json and the selection in step', () => {
    const e = store.entities;
    for (const id of ['plate', 'rod', 'gear']) {
      e.items.set(id, { ID: id, Name: id, Type: 'item', Category: 'Materials' } as any);
      e.itemOrder.push(id);
    }
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('items');
    hub.state.selection.set({ itemId: 'rod' });
    const reg = commandsFor(hub);
    expect(reg.isEnabled('mod.entry.moveUp')).toBe(true);
    reg.run('mod.entry.moveUp');
    expect(e.itemOrder.slice(0, 3)).toEqual(['rod', 'plate', 'gear']);
    expect(reg.isEnabled('mod.entry.moveUp')).toBe(false); // now first
    reg.run('mod.entry.duplicate');
    const copy = hub.state.selection.get().itemId!;
    expect(copy).toMatch(/^rod_copy/);
    expect(e.items.has(copy)).toBe(true);
    reg.run('mod.entry.delete');
    expect(e.items.has(copy)).toBe(false);
  });

  it('Mobs offer New, Duplicate and Delete; Move Up / Down are greyed out there', () => {
    store.entities.mobs.set('slug', { Id: 'slug', Name: 'Slug' } as any);
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('mobs');
    hub.state.selection.set({ mobId: 'slug' });
    // Even with section buttons around, a section that offers list actions is not searched by label.
    const reg = commandsFor(hub, true);
    expect(reg.isEnabled('mod.entry.moveUp')).toBe(false);
    expect(reg.isEnabled('mod.entry.duplicate')).toBe(true);
    reg.run('mod.entry.new');
    const created = hub.state.selection.get().mobId!;
    expect(created).toMatch(/^new_mob/);
    expect(store.entities.mobs.has(created)).toBe(true);
  });

  it('Projectiles offer New, Duplicate and Delete, and share their selection', () => {
    store.entities.projectiles.set('bolt', { ID: 'bolt' } as any);
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('projectiles');
    hub.state.selection.set({ projectileId: 'bolt' });
    const reg = commandsFor(hub);
    expect(reg.isEnabled('mod.entry.moveDown')).toBe(false);
    reg.run('mod.entry.duplicate');
    const copy = hub.state.selection.get().projectileId!;
    expect(copy).toMatch(/^bolt_copy/);
    expect(store.entities.projectiles.has(copy)).toBe(true);
  });

  it('Disassembly offers all five list actions on the selected rule', () => {
    store.entities.disassemblyConfig = {
      DefaultReturnPercent: 50,
      DefaultDurationSec: 10,
      Items: [
        { Item: 'a', ReturnPercent: 50, DurationSec: 10, InputQuantity: 1 },
        { Item: 'b', ReturnPercent: 50, DurationSec: 10, InputQuantity: 1 },
      ],
    } as any;
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('disassembly');
    const reg = commandsFor(hub);
    const ids = () => store.entities.disassemblyConfig!.Items!.map((it) => it.Item);
    expect(reg.isEnabled('mod.entry.moveUp')).toBe(false); // first rule selected
    reg.run('mod.entry.moveDown');
    expect(ids()).toEqual(['b', 'a']);
    expect(reg.isEnabled('mod.entry.moveDown')).toBe(false); // 'a' is now last
    reg.run('mod.entry.duplicate');
    expect(ids()).toEqual(['b', 'a', 'a_copy']);
    reg.run('mod.entry.delete');
    expect(ids()).toEqual(['b', 'a']);
    reg.run('mod.entry.new');
    expect(ids()).toEqual(['b', 'a', 'new_item_1']);
  });

  it('Loot offers New, Duplicate and Delete on the selected table', () => {
    store.entities.lootTables.set('crate', [{ ID: 'scrap_metal', Probability: 50, MinCount: 1, MaxCount: 1 }] as any);
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('loot');
    const reg = commandsFor(hub);
    expect(reg.isEnabled('mod.entry.moveUp')).toBe(false);
    reg.run('mod.entry.duplicate');
    expect(store.entities.lootTables.has('crate_copy')).toBe(true);
    reg.run('mod.entry.delete'); // the copy is selected
    expect(store.entities.lootTables.has('crate_copy')).toBe(false);
    expect(store.entities.lootTables.has('crate')).toBe(true);
    reg.run('mod.entry.new');
    expect(store.entities.lootTables.has('new_loot_table_1')).toBe(true);
  });

  it('Player offers New, Duplicate and Delete for game modes, only on the Game Modes tab', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('player');
    const reg = commandsFor(hub);
    expect(reg.isEnabled('mod.entry.new')).toBe(false); // the spawn tab has no list
    root.querySelector<MockElement>('#pl-tab-modes')!.click();
    expect(reg.isEnabled('mod.entry.new')).toBe(true);
    expect(reg.isEnabled('mod.entry.delete')).toBe(false); // a built-in mode is selected
    const before = store.entities.gameModes.length;
    reg.run('mod.entry.duplicate');
    expect(store.entities.gameModes.length).toBe(before + 1);
    expect(reg.isEnabled('mod.entry.delete')).toBe(true); // the copy is selected
    reg.run('mod.entry.delete');
    expect(store.entities.gameModes.length).toBe(before);
  });

  it('Tutorials offer New, Duplicate and Delete on the selected track', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('tutorials');
    const reg = commandsFor(hub);
    reg.run('mod.entry.new');
    expect(store.entities.tutorials.has('new_tutorial_1')).toBe(true);
    reg.run('mod.entry.duplicate');
    expect(store.entities.tutorials.has('new_tutorial_1_copy')).toBe(true);
    reg.run('mod.entry.delete');
    expect(store.entities.tutorials.has('new_tutorial_1_copy')).toBe(false);
  });

  it('Generation list actions follow the open tab', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('generation');
    const reg = commandsFor(hub);
    const ast = store.entities.asteroids;
    const before = ast.size;
    expect(reg.isEnabled('mod.entry.duplicate')).toBe(true); // asteroids tab, one selected
    reg.run('mod.entry.duplicate');
    expect(ast.size).toBe(before + 1);
    reg.run('mod.entry.delete');
    expect(ast.size).toBe(before);
    reg.run('mod.entry.new');
    expect(ast.size).toBe(before + 1);
  });

  it('Generation offers biome and structure actions on those tabs, and none on the map or settings', () => {
    const host = (globalThis as any).document.createElement('div');
    const gen = new GenerationPanel(host, store, cb);
    gen.render();
    gen.setSubTab('biome_map');
    expect(gen.entryActions()).toEqual({});
    gen.setSubTab('generator_settings');
    expect(gen.entryActions()).toEqual({});
    gen.setSubTab('biomes');
    expect(Object.keys(gen.entryActions()).sort()).toEqual(['delete', 'new']);
    const biomes = store.entities.biomes.size;
    gen.entryActions().new!.run();
    expect(store.entities.biomes.size).toBe(biomes + 1);
    gen.setSubTab('structures');
    expect(Object.keys(gen.entryActions()).sort()).toEqual(['delete', 'new']);
    gen.destroy();
  });

  it('Recipes list actions follow the open tab, and deleting still asks first', () => {
    const host = (globalThis as any).document.createElement('div');
    const rcp = new RecipesPanel(host, store, cb);
    rcp.render();
    const g = globalThis as any;
    const prevConfirm = g.confirm;
    let answer = false;
    g.confirm = () => answer;
    try {
      rcp.setSubtab('crafting');
      expect(Object.keys(rcp.entryActions()).sort()).toEqual(['delete', 'new']);
      rcp.entryActions().new!.run();
      expect(store.entities.blueprints.has('new_recipe')).toBe(true);
      rcp.entryActions().delete!.run(); // declined
      expect(store.entities.blueprints.has('new_recipe')).toBe(true);
      answer = true;
      rcp.entryActions().delete!.run();
      expect(store.entities.blueprints.has('new_recipe')).toBe(false);
      rcp.setSubtab('processing');
      expect(Object.keys(rcp.entryActions()).sort()).toEqual(['delete', 'duplicate', 'new']);
      rcp.setSubtab('categories');
      expect(Object.keys(rcp.entryActions()).sort()).toEqual(['delete', 'new']);
    } finally {
      g.confirm = prevConfirm;
      rcp.destroy();
    }
  });

  it('Blocks run Edit 3D Mesh and the preview toggles directly; other sections still find those buttons by label', () => {
    const opened: number[] = [];
    const hub = new ModPackHubPanel(root as any, store, { ...cb, onOpenInStudio: (i) => opened.push(i) });
    hub.mount('blocks');
    const reg = commandsFor(hub);
    const wasWire = reg.isChecked('mod.preview.wireframe');
    reg.run('mod.preview.wireframe');
    expect(reg.isChecked('mod.preview.wireframe')).toBe(!wasWire);
    expect(root.querySelector<MockElement>('#blk-wireframe-toggle')?.checked).toBe(!wasWire);
    reg.run('mod.preview.wireframe');
    expect(reg.isChecked('mod.preview.wireframe')).toBe(wasWire);
    reg.run('mod.inspector.edit3d');
    expect(opened).toEqual([hub.state.selection.get().blockIndex]);
    // Items offer list actions but no preview toggles: those fall back to the label search, not greyed out.
    hub.setSection('items');
    expect(sectionAction(hub.entryActions(), 'wireframe')).toBeNull();
    expect(sectionAction(hub.entryActions(), 'moveUp')).not.toBeNull();
  });

  it('Player is a tab host: the game modes panel keeps its selection across a tab switch', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('player');
    const reg = commandsFor(hub);
    root.querySelector<MockElement>('#pl-tab-modes')!.click();
    reg.run('mod.entry.duplicate'); // selects the copy, which can be deleted
    expect(reg.isEnabled('mod.entry.delete')).toBe(true);
    root.querySelector<MockElement>('#pl-tab-spawn')!.click();
    expect(reg.isEnabled('mod.entry.delete')).toBe(false); // no list on the spawn tab
    expect(root.querySelector('.player-content-body #pl-mode-key')).toBeNull();
    root.querySelector<MockElement>('#pl-tab-modes')!.click();
    expect(reg.isEnabled('mod.entry.delete')).toBe(true); // still the copy
    reg.run('mod.entry.delete');
  });

  it('Raw JSON runs directly in every section that has an openRawJson, with no label search', () => {
    const open = vi.spyOn(RawJsonEditorComponent.prototype, 'open').mockImplementation(() => {});
    try {
      const hub = new ModPackHubPanel(root as any, store, cb);
      hub.mount('overview');
      const reg = commandsFor(hub); // the label search finds nothing here
      for (const section of ['overview', 'blocks', 'recipes', 'generation', 'player', 'tutorials'] as const) {
        hub.setSection(section);
        expect(reg.isEnabled('mod.inspector.rawJson'), section).toBe(true);
        const before = open.mock.calls.length;
        reg.run('mod.inspector.rawJson');
        expect(open.mock.calls.length, section).toBe(before + 1);
      }
    } finally {
      open.mockRestore();
    }
  });

  it('a section with no list keeps the label search for list commands; Reset and Test Door are direct', () => {
    const hub = new ModPackHubPanel(root as any, store, cb);
    hub.mount('overview');
    // Overview offers Raw JSON only: New is not greyed out, it is still looked up by label
    expect(sectionAction(hub.entryActions(), 'rawJson')).not.toBeNull();
    expect(sectionAction(hub.entryActions(), 'new')).toBeNull();
    hub.setSection('items');
    expect(sectionAction(hub.entryActions(), 'reset')).not.toBeNull();
    hub.setSection('blocks');
    // The preset block is no door: the door test is offered but greyed out
    const door = sectionAction(hub.entryActions(), 'doorTest');
    expect(door).not.toBeNull();
    expect(door!.enabled()).toBe(false);
  });
});
