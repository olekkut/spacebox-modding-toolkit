import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { WeaponItemJSON, DrillItemJSON, ItemJSON } from '../src/core/items';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('ItemsPanel Component Unit Tests', () => {
  let cleanupDom: () => void;
  let container: MockElement;
  let store: StudioStore;
  let lastStatus = '';
  let lastError = '';

  const cb: ModHubCallbacks = {
    onStatus: (msg) => { lastStatus = msg; },
    onError: (msg) => { lastError = msg; },
    onOpenInStudio: () => {},
    onOpenInShips: () => {},
  };

  beforeEach(() => {
    cleanupDom = installMockDom();
    container = (globalThis as any).document.createElement('div');
    store = new StudioStore();

    // Pre-populate catalog with 3 items of various types
    const ironPlate: ItemJSON = {
      ID: 'iron_plate',
      Name: 'Iron Plate',
      Type: 'item',
      Category: 'Materials',
      MaxStack: 64,
    };
    const plasmaRifle: WeaponItemJSON = {
      ID: 'plasma_rifle',
      Name: 'Plasma Rifle',
      Type: 'weapon',
      Category: 'Weapons',
      Projectile: 'plasma_bolt',
      ReloadTime: 0.35,
      PowerUsage: 25,
      Spread: 5,
      Recoil: 12,
    };
    const miningDrill: DrillItemJSON = {
      ID: 'mining_drill_mk1',
      Name: 'Mining Drill MK1',
      Type: 'drill',
      Category: 'Tools',
      Tier: 1,
      PowerUsage: 15,
      Range: 6.0,
      Efficiency: 1.0,
    };

    store.entities.items.set('iron_plate', ironPlate);
    store.entities.items.set('plasma_rifle', plasmaRifle);
    store.entities.items.set('mining_drill_mk1', miningDrill);
    store.entities.itemOrder = ['iron_plate', 'plasma_rifle', 'mining_drill_mk1'];

    lastStatus = '';
    lastError = '';
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('mounts ItemsPanel and initializes items catalog and sequence order', () => {
    const panel = new ItemsPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.items.size).toBe(3);
    expect(store.entities.itemOrder).toHaveLength(3);
    expect(store.entities.items.has('iron_plate')).toBe(true);
    expect(store.entities.items.has('plasma_rifle')).toBe(true);
    expect(store.entities.items.has('mining_drill_mk1')).toBe(true);

    const cards = container.querySelectorAll('.it-list-card');
    expect(cards.length).toBe(3);

    panel.destroy();
  });

  it('creates a new item and adds it to the items catalog and order', () => {
    const panel = new ItemsPanel(container as any, store, cb);
    panel.mount();

    const initialCount = store.entities.items.size;
    const newBtn = container.querySelector<MockElement>('#it-new-item-btn');
    expect(newBtn).toBeDefined();
    newBtn?.click();

    expect(store.entities.items.size).toBe(initialCount + 1);
    expect(store.entities.itemOrder.length).toBe(initialCount + 1);
    expect(store.dirty).toBe(true);

    panel.destroy();
  });

  it('duplicates an item via deep copy without mutating the original', () => {
    const panel = new ItemsPanel(container as any, store, cb);
    panel.mount();

    const orig = store.entities.items.get('plasma_rifle') as WeaponItemJSON;
    expect(orig).toBeDefined();

    // Select plasma_rifle
    const rifleCard = container.querySelector<MockElement>('.it-list-card[data-id="plasma_rifle"]');
    expect(rifleCard).toBeDefined();
    rifleCard?.click();

    // Click duplicate button
    const dupBtn = container.querySelector<MockElement>('#it-dup-item-btn');
    expect(dupBtn).toBeDefined();
    dupBtn?.click();

    const dupId = 'plasma_rifle_copy';
    const duplicated = store.entities.items.get(dupId) as WeaponItemJSON;
    expect(duplicated).toBeDefined();
    expect(duplicated.ID).toBe(dupId);
    expect(duplicated.Type).toBe('weapon');

    // Mutating duplicate must NOT mutate original
    duplicated.ReloadTime = 0.99;
    expect(orig.ReloadTime).not.toBe(0.99);

    panel.destroy();
  });

  it('reorders item sequence via order buttons', () => {
    const panel = new ItemsPanel(container as any, store, cb);
    panel.mount();

    const firstId = store.entities.itemOrder[0]!;
    const secondId = store.entities.itemOrder[1]!;

    // Select first item and click move down
    const firstCard = container.querySelector<MockElement>(`.it-list-card[data-id="${firstId}"]`);
    firstCard?.click();

    const downBtn = container.querySelector<MockElement>('#it-move-down-btn');
    expect(downBtn).toBeDefined();
    downBtn?.click();

    expect(store.entities.itemOrder[0]).toBe(secondId);
    expect(store.entities.itemOrder[1]).toBe(firstId);

    panel.destroy();
  });

  it('enforces validation constraints (ReloadTime >= 0.05 on weapons, Tier <= 255 on drills)', () => {
    const panel = new ItemsPanel(container as any, store, cb);
    panel.mount();

    // Select plasma_rifle
    const rifleCard = container.querySelector<MockElement>('.it-list-card[data-id="plasma_rifle"]');
    rifleCard?.click();

    const reloadIn = container.querySelector<MockElement>('#it-w-reload-in');
    expect(reloadIn).toBeDefined();
    if (reloadIn) {
      reloadIn.value = '0.01'; // Below 0.05 limit
      reloadIn.dispatchEvent({ type: 'change' });
    }

    const weap = store.entities.items.get('plasma_rifle') as WeaponItemJSON;
    expect(weap.ReloadTime).toBeGreaterThanOrEqual(0.05);

    // Select mining_drill_mk1
    const drillCard = container.querySelector<MockElement>('.it-list-card[data-id="mining_drill_mk1"]');
    drillCard?.click();

    const tierIn = container.querySelector<MockElement>('#it-d-tier-in');
    expect(tierIn).toBeDefined();
    if (tierIn) {
      tierIn.value = '300'; // Above 255 limit
      tierIn.dispatchEvent({ type: 'change' });
    }

    const drill = store.entities.items.get('mining_drill_mk1') as DrillItemJSON;
    expect(drill.Tier).toBeLessThanOrEqual(255);

    panel.destroy();
  });
});
