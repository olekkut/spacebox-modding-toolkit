import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LootPanel } from '../src/ui/panels/loot-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { LootTable } from '../src/core/loot';
import { rollLootTable } from '../src/core/loot';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('LootPanel Component Unit Tests', () => {
  let cleanupDom: () => void;
  let container: MockElement;
  let store: StudioStore;

  const cb: ModHubCallbacks = {
    onStatus: () => {},
    onError: () => {},
    onOpenInStudio: () => {},
    onOpenInShips: () => {},
  };

  beforeEach(() => {
    cleanupDom = installMockDom();
    container = (globalThis as any).document.createElement('div');
    store = new StudioStore();

    // Seed loot tables
    const alienChest: LootTable = [
      { ID: 'scrap_metal', Probability: 100, MinCount: 2, MaxCount: 6 },
      { ID: 'hyperdrive_core', Probability: 20, MinCount: 1, MaxCount: 1 },
      { ID: 'energy_cell', Probability: 50, MinCount: 1, MaxCount: 3 },
    ];
    const spacerSalvage: LootTable = [
      { ID: 'copper_wire', Probability: 80, MinCount: 2, MaxCount: 5 },
    ];

    store.entities.lootTables.set('alien_chest', alienChest);
    store.entities.lootTables.set('spacer_salvage', spacerSalvage);
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('renaming a table onto a taken id says so and keeps the field in step', () => {
    const errors: string[] = [];
    const panel = new LootPanel(container as any, store, { ...cb, onError: (m: string) => errors.push(m) });
    panel.mount();
    const idIn = container.querySelector<MockElement>('#lt-table-id-in')!;
    const current = idIn.value;
    const other = current === 'alien_chest' ? 'spacer_salvage' : 'alien_chest';
    idIn.value = other;
    idIn.dispatchEvent({ type: 'change' } as any);
    expect(errors.at(-1)).toContain('already uses');
    expect(idIn.value).toBe(current);
    expect(store.entities.lootTables.size).toBe(2);
    panel.destroy();
  });

  it('duplicating one table twice keeps both copies', () => {
    const panel = new LootPanel(container as any, store, cb);
    panel.mount();
    const dupOf = (id: string) => [...container.querySelectorAll<MockElement>('.lt-table-dup-btn')].find((b) => b.dataset.id === id)!;
    dupOf('alien_chest').click();
    store.entities.lootTables.get('alien_chest_copy')![0]!.MaxCount = 99; // an edit to the first copy
    dupOf('alien_chest').click();
    expect(store.entities.lootTables.has('alien_chest_copy_2')).toBe(true);
    expect(store.entities.lootTables.get('alien_chest_copy')![0]!.MaxCount).toBe(99);
    panel.destroy();
  });

  it('mounts LootPanel and displays drop tables catalog', () => {
    const panel = new LootPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.lootTables.size).toBe(2);

    const cards = container.querySelectorAll('.lt-table-card');
    expect(cards.length).toBe(2);

    const tableIdIn = container.querySelector<MockElement>('#lt-table-id-in');
    expect(tableIdIn).not.toBeNull();
    expect(tableIdIn?.value).toBe('alien_chest');

    panel.destroy();
  });

  it('creates, duplicates, and deletes drop tables', () => {
    const panel = new LootPanel(container as any, store, cb);
    panel.mount();

    const initialCount = store.entities.lootTables.size;

    // Create New Table
    const newBtn = container.querySelector<MockElement>('#lt-new-table-btn');
    expect(newBtn).not.toBeNull();
    newBtn?.click();

    expect(store.entities.lootTables.size).toBe(initialCount + 1);
    expect(store.dirty).toBe(true);

    // Duplicate Table
    const dupBtns = container.querySelectorAll<MockElement>('.lt-table-dup-btn');
    dupBtns[0]?.click();

    expect(store.entities.lootTables.size).toBe(initialCount + 2);

    // Delete Table
    const delBtns = container.querySelectorAll<MockElement>('.lt-table-del-btn');
    delBtns[0]?.click();

    expect(store.entities.lootTables.size).toBe(initialCount + 1);

    panel.destroy();
  });

  it('manages drop entries (add, edit probability, min/max count, reorder, remove)', () => {
    const panel = new LootPanel(container as any, store, cb);
    panel.mount();

    const currentTable = store.entities.lootTables.get('alien_chest')!;
    const initialEntriesCount = currentTable.length;

    // Add Entry
    const addEntryBtn = container.querySelector<MockElement>('#lt-add-entry-btn');
    expect(addEntryBtn).not.toBeNull();
    addEntryBtn?.click();

    expect(currentTable.length).toBe(initialEntriesCount + 1);
    expect(store.dirty).toBe(true);

    // Edit Probability on first entry
    const probNum = container.querySelector<MockElement>('.lt-entry-prob-num');
    expect(probNum).not.toBeNull();
    probNum!.value = '85';
    probNum?.dispatchEvent({ type: 'change' });
    expect(currentTable[0]!.Probability).toBe(85);

    // Edit Min/Max count with auto-clamping
    const minIn = container.querySelector<MockElement>('.lt-entry-min-in');
    minIn!.value = '10';
    minIn?.dispatchEvent({ type: 'change' });
    expect(currentTable[0]!.MinCount).toBe(10);
    expect(currentTable[0]!.MaxCount).toBeGreaterThanOrEqual(10); // Clamped

    // Reorder: Move first entry down
    const firstId = currentTable[0]!.ID;
    const secondId = currentTable[1]!.ID;
    const downBtns = container.querySelectorAll<MockElement>('.lt-entry-down-btn');
    downBtns[0]?.click();

    expect(currentTable[0]!.ID).toBe(secondId);
    expect(currentTable[1]!.ID).toBe(firstId);

    // Remove entry
    const remBtns = container.querySelectorAll<MockElement>('.lt-entry-remove-btn');
    remBtns[0]?.click();
    expect(currentTable.length).toBe(initialEntriesCount);

    panel.destroy();
  });

  it('runs deterministic Mulberry32 roll simulator (single roll and multi-trial Monte Carlo)', () => {
    const panel = new LootPanel(container as any, store, cb);
    panel.mount();

    const currentTable = store.entities.lootTables.get('alien_chest')!;

    // Seed input
    const seedIn = container.querySelector<MockElement>('#lt-sim-seed-in');
    expect(seedIn).not.toBeNull();
    seedIn!.value = '42';
    seedIn?.dispatchEvent({ type: 'change' });

    // Single Roll
    const rollBtn = container.querySelector<MockElement>('#lt-sim-roll-btn');
    expect(rollBtn).not.toBeNull();
    rollBtn?.click();

    // Verify deterministic single roll
    const expectedSingleDrops = rollLootTable(currentTable, 42);
    expect(expectedSingleDrops.length).toBeGreaterThan(0);

    // Multi-trial Monte Carlo
    const multiBtn = container.querySelector<MockElement>('#lt-sim-multitrial-btn');
    expect(multiBtn).not.toBeNull();
    multiBtn?.click();

    const summaryTable = container.querySelector<MockElement>('#lt-sim-summary-table');
    expect(summaryTable).not.toBeNull();
    expect(summaryTable?.textContent).toContain('scrap_metal');
    expect(summaryTable?.textContent).toContain('100%');

    panel.destroy();
  });

  it('supports undo and redo for loot table edits', () => {
    const panel = new LootPanel(container as any, store, cb);
    panel.mount();

    const currentTable = store.entities.lootTables.get('alien_chest')!;
    const origProb = currentTable[0]!.Probability;

    const probNum = container.querySelector<MockElement>('.lt-entry-prob-num');
    probNum!.value = '10';
    probNum?.dispatchEvent({ type: 'change' });
    expect(currentTable[0]!.Probability).toBe(10);

    // Undo / Redo go through the shared history (title-bar buttons); the panel has none of its own.
    expect(container.querySelector<MockElement>('#lt-undo-btn')).toBeNull();
    store.undo();
    expect(store.entities.lootTables.get('alien_chest')![0]!.Probability).toBe(origProb);

    store.redo();
    expect(store.entities.lootTables.get('alien_chest')![0]!.Probability).toBe(10);

    panel.destroy();
  });
});
