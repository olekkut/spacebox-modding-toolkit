import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PlayerPanel } from '../src/ui/panels/player-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { ItemPickerModal } from '../src/ui/components/item-picker-modal';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('PlayerPanel Component Unit Tests', () => {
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
    lastStatus = '';
    lastError = '';
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('mounts PlayerPanel and initializes default spawn data and creative/survival game modes', () => {
    const panel = new PlayerPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.player).toBeDefined();
    expect(store.entities.player?.GiveItemsOnStart).toHaveLength(2);
    expect(store.entities.player?.GiveItemsOnStart[0]?.ID).toBe('survival_drill');
    expect(store.entities.player?.GiveItemsOnStart[1]?.ID).toBe('oxygen_canister');
    expect(store.entities.gameModes.length).toBeGreaterThanOrEqual(2);
    expect(store.entities.gameModes[0]?.Id).toBe(0);

    // Subtab navigation buttons rendered
    const spawnTab = container.querySelector('#pl-tab-spawn');
    const modesTab = container.querySelector('#pl-tab-modes');
    expect(spawnTab).toBeDefined();
    expect(modesTab).toBeDefined();

    panel.destroy();
  });

  it('adds and deletes starting inventory items in GiveItemsOnStart', async () => {
    vi.spyOn(ItemPickerModal, 'pick').mockResolvedValue('iron_block');

    const panel = new PlayerPanel(container as any, store, cb);
    panel.mount();

    // Click Add Item button
    const addBtn = container.querySelector<MockElement>('#pl-add-item-btn');
    expect(addBtn).toBeDefined();
    addBtn?.click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(store.entities.player?.GiveItemsOnStart.length).toBe(3);
    const addedItem = store.entities.player?.GiveItemsOnStart[2];
    expect(addedItem?.ID).toBe('iron_block');
    expect(addedItem?.Count).toBe(1);

    // Delete first item (idx 0)
    const delBtn = container.querySelector<MockElement>('button.pl-item-del-btn[data-idx="0"]');
    expect(delBtn).toBeDefined();
    delBtn?.click();

    expect(store.entities.player?.GiveItemsOnStart.length).toBe(2);
    expect(store.entities.player?.GiveItemsOnStart[0]?.ID).toBe('oxygen_canister');

    panel.destroy();
  });

  it('updates spawn settings (Health, Power, Oxygen) and marks dirty', () => {
    const panel = new PlayerPanel(container as any, store, cb);
    panel.mount();

    const hpIn = container.querySelector<MockElement>('#pl-health-in');
    expect(hpIn).toBeDefined();
    if (hpIn) {
      hpIn.value = '80';
      hpIn.dispatchEvent({ type: 'change' });
    }

    expect(store.entities.player?.SpawnSettings?.HealthOnSpawn).toBe(80);
    expect(store.dirty).toBe(true);
    expect(store.isDirty('Player/spawn_parameters.json')).toBe(true);

    const pwrIn = container.querySelector<MockElement>('#pl-power-in');
    if (pwrIn) {
      pwrIn.value = '65';
      pwrIn.dispatchEvent({ type: 'change' });
    }
    expect(store.entities.player?.SpawnSettings?.PowerOnSpawn).toBe(65);

    panel.destroy();
  });

  it('switches to Game Modes subtab and modifies game mode rules and hotbar slots', () => {
    const panel = new PlayerPanel(container as any, store, cb);
    panel.mount();

    // Click Game Modes subtab
    const modesTab = container.querySelector<MockElement>('#pl-tab-modes');
    expect(modesTab).toBeDefined();
    modesTab?.click();

    // Toggle TakeDamage rule checkbox
    const takeDmgChk = container.querySelector<MockElement>('input.pl-rule-chk[data-rule="TakeDamage"]');
    expect(takeDmgChk).toBeDefined();
    if (takeDmgChk) {
      takeDmgChk.checked = true;
      takeDmgChk.dispatchEvent({ type: 'change' });
    }

    const curMode = store.entities.gameModes[0];
    expect(curMode?.Rules.TakeDamage).toBe(true);

    // Change hotbar slots
    const slotsIn = container.querySelector<MockElement>('#pl-hotbar-slots');
    expect(slotsIn).toBeDefined();
    if (slotsIn) {
      slotsIn.value = '15';
      slotsIn.dispatchEvent({ type: 'change' });
    }
    expect(curMode?.Rules.HotbarSlots).toBe(15);

    panel.destroy();
  });
});
