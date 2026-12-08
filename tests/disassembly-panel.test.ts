import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DisassemblyPanel } from '../src/ui/panels/disassembly-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { DisassemblyConfig } from '../src/core/disassembly';
import type { BlueprintJSON } from '../src/core/recipes';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('DisassemblyPanel Component Unit Tests', () => {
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

    // Seed disassembly config
    const config: DisassemblyConfig = {
      DefaultReturnPercent: 50,
      DefaultDurationSec: 10,
      Items: [
        {
          Item: 'hull_iron',
          ReturnPercent: 50,
          DurationSec: 8,
          InputQuantity: 1,
        },
        {
          Item: 'basic_crate',
          ReturnPercent: 60,
          DurationSec: 12,
          InputQuantity: 1,
        },
      ],
    };
    store.entities.disassemblyConfig = config;

    // Seed blueprints for calculated return preview
    const hullBp: BlueprintJSON = {
      Product: { Item: 'hull_iron', Quantity: 1 },
      Ingredients: [
        { Item: 'iron_plate', Quantity: 4 },
        { Item: '$power', Quantity: 10 }, // virtual, excluded from return
      ],
      Category: 'Blocks',
    };
    store.entities.blueprints.set('hull_iron', hullBp);
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('mounts DisassemblyPanel and initializes items list and subtabs', () => {
    const panel = new DisassemblyPanel(container as any, store, cb);
    panel.mount();

    expect(panel.getSubtab()).toBe('items');

    // Cards list
    const cards = container.querySelectorAll('.dis-item-card');
    expect(cards.length).toBe(2);

    // Switch to Defaults subtab
    const defaultsTabBtn = container.querySelector<MockElement>('#dis-subtab-defaults');
    expect(defaultsTabBtn).not.toBeNull();
    defaultsTabBtn?.click();
    expect(panel.getSubtab()).toBe('defaults');

    const retIn = container.querySelector<MockElement>('#dis-default-return-in');
    const durIn = container.querySelector<MockElement>('#dis-default-duration-in');
    expect(retIn).not.toBeNull();
    expect(durIn).not.toBeNull();

    panel.destroy();
  });

  it('reorders disassembly item rules (move up / down)', () => {
    const panel = new DisassemblyPanel(container as any, store, cb);
    panel.mount();

    const items = store.entities.disassemblyConfig!.Items!;
    expect(items[0]!.Item).toBe('hull_iron');
    expect(items[1]!.Item).toBe('basic_crate');

    // Move first item down
    const downBtns = container.querySelectorAll<MockElement>('.dis-move-down-btn');
    expect(downBtns.length).toBeGreaterThan(0);
    downBtns[0]?.click();

    expect(items[0]!.Item).toBe('basic_crate');
    expect(items[1]!.Item).toBe('hull_iron');
    expect(store.dirty).toBe(true);

    // Move second item up
    const upBtns = container.querySelectorAll<MockElement>('.dis-move-up-btn');
    upBtns[upBtns.length - 1]?.click(); // the toolbar button acts on the selected (just moved) rule

    expect(items[0]!.Item).toBe('hull_iron');
    expect(items[1]!.Item).toBe('basic_crate');

    panel.destroy();
  });

  it('creates, duplicates, and deletes disassembly item rules', () => {
    const panel = new DisassemblyPanel(container as any, store, cb);
    panel.mount();

    const items = store.entities.disassemblyConfig!.Items!;
    const initialCount = items.length;

    // Create new rule
    const addBtn = container.querySelector<MockElement>('#dis-add-item-btn');
    expect(addBtn).not.toBeNull();
    addBtn?.click();

    expect(items.length).toBe(initialCount + 1);
    expect(store.dirty).toBe(true);

    // Duplicate rule: the toolbar acts on the selected rule, so select the first one
    container.querySelector<MockElement>('.dis-item-card')?.click();
    const dupBtns = container.querySelectorAll<MockElement>('.dis-dup-btn');
    dupBtns[0]?.click();

    expect(items.length).toBe(initialCount + 2);
    expect(items[1]!.Item).toContain('_copy');

    // Delete rule
    const delBtns = container.querySelectorAll<MockElement>('.dis-delete-btn');
    delBtns[0]?.click();

    expect(items.length).toBe(initialCount + 1);

    panel.destroy();
  });

  it('updates item-specific overrides and calculated return preview', () => {
    const panel = new DisassemblyPanel(container as any, store, cb);
    panel.mount();

    // Verify calculated return preview box exists
    const previewBox = container.querySelector<MockElement>('#dis-return-preview-box');
    expect(previewBox).not.toBeNull();
    expect(previewBox?.textContent).toContain('2x');
    expect(previewBox?.textContent).toContain('iron_plate');
    expect(previewBox?.textContent).not.toContain('$power'); // virtual item excluded

    // Toggle Disabled
    const disabledCb = container.querySelector<MockElement>('#dis-item-disabled-cb');
    expect(disabledCb).not.toBeNull();
    disabledCb!.checked = true;
    disabledCb?.dispatchEvent({ type: 'change' });

    expect(store.entities.disassemblyConfig!.Items![0]!.Disabled).toBe(true);

    // Add Explicit Product Override
    const addProdBtn = container.querySelector<MockElement>('#dis-add-product-btn');
    expect(addProdBtn).not.toBeNull();
    addProdBtn?.click();

    const firstItem = store.entities.disassemblyConfig!.Items![0]!;
    expect(firstItem.Products).toBeDefined();
    expect(firstItem.Products!.length).toBe(1);

    panel.destroy();
  });

  it('edits global defaults and boundary clamps values', () => {
    const panel = new DisassemblyPanel(container as any, store, cb);
    panel.mount();
    panel.setSubtab('defaults');

    const retIn = container.querySelector<MockElement>('#dis-default-return-in');
    const durIn = container.querySelector<MockElement>('#dis-default-duration-in');

    retIn!.value = '85';
    retIn?.dispatchEvent({ type: 'change' });
    expect(store.entities.disassemblyConfig!.DefaultReturnPercent).toBe(85);

    durIn!.value = '15.5';
    durIn?.dispatchEvent({ type: 'change' });
    expect(store.entities.disassemblyConfig!.DefaultDurationSec).toBe(15.5);

    // Undo goes through the shared history (title-bar Undo); the panel has no Undo button of its own.
    expect(container.querySelector<MockElement>('#dis-undo-btn')).toBeNull();
    store.undo();
    expect(store.entities.disassemblyConfig!.DefaultDurationSec).toBe(10);

    panel.destroy();
  });
});
