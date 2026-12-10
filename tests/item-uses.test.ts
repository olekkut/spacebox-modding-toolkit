import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { describeItemUses, findItemUses } from '../src/core/item-uses';
import { StudioStore } from '../src/ui/studio-store';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { installMockDom, MockElement } from './helpers/mock-dom';

describe('where an item is still named', () => {
  it('finds recipes, loot tables, disassembly rules and blocks that name the item', () => {
    const uses = findItemUses({
      blueprints: new Map<string, unknown>([['plate_bp', { Makes: 'iron_plate', Ingredients: [{ Item: 'iron_ore', Count: 2 }] }], ['other', { Makes: 'x' }]]),
      lootTables: new Map<string, unknown>([['chest', [{ ID: 'iron_ore', Probability: 50 }]]]),
      disassemblyItems: new Map<string, unknown>([['iron_ore', { Item: 'iron_ore' }]]),
      blocks: [{ blockId: 'ore_rock', drop: 'iron_ore', ingredients: [] }, { blockId: 'crate', ingredients: [{ item: 'wood' }] }],
    }, 'iron_ore');
    expect(uses).toEqual(['recipe plate_bp', 'disassembly iron_ore', 'loot table chest', 'block ore_rock']);
    expect(describeItemUses(uses, 2)).toBe('recipe plate_bp, disassembly iron_ore and 2 more');
    expect(describeItemUses(['a', 'b'])).toBe('a and b');
  });
});

describe('deleting an item', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('says what still names it', () => {
    const store = new StudioStore();
    store.entities.items.set('iron_ore', { ID: 'iron_ore', Name: 'Iron Ore' } as any);
    store.entities.itemOrder.push('iron_ore');
    store.entities.lootTables.set('chest', [{ ID: 'iron_ore', Probability: 50, MinCount: 1, MaxCount: 1 }]);
    const statuses: string[] = [];
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const panel = new ItemsPanel(host as any, store, { onStatus: (m: string) => statuses.push(m), onError: () => {}, onOpenInStudio: () => {}, onOpenInShips: () => {} } as any);
    panel.mount();
    (panel as any).selectedId = 'iron_ore';
    panel.render();
    host.querySelector<MockElement>('#it-del-item-btn')!.click();
    expect(store.entities.items.has('iron_ore')).toBe(false);
    expect(statuses.at(-1)).toContain('Still named by loot table chest');
    panel.destroy();
  });
});
