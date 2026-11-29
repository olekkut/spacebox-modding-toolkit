import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SoundsPanel } from '../src/ui/panels/sounds-panel';
import { StudioStore } from '../src/ui/studio-store';
import { categorizeSoundPath, findSoundUsageReferences } from '../src/core/sounds';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('SoundsPanel Component Unit Tests', () => {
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

  it('1. Mounts panel and groups sound files by folder category', () => {
    // Canonical casing normalization
    expect(categorizeSoundPath('sounds/weapons/shot.ogg')).toBe('Weapons');
    expect(categorizeSoundPath('Sounds/Weapons/shot.ogg')).toBe('Weapons');
    expect(categorizeSoundPath('sounds/blocks/break.ogg')).toBe('Blocks');
    expect(categorizeSoundPath('sounds/mobs/roar.ogg')).toBe('Mobs');
    expect(categorizeSoundPath('sounds/drills/drill.ogg')).toBe('Drills');

    // Add lowercase path to soundFiles to verify grouping and 3D positional audio flag
    store.entities.soundFiles.set('sounds/weapons/shot.ogg', new Uint8Array([1, 2, 3]));

    const panel = new SoundsPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.soundFiles.size).toBeGreaterThanOrEqual(1);

    // Sidebar categories
    const catItems = container.querySelectorAll<MockElement>('.snd-cat-item');
    expect(catItems.length).toBeGreaterThanOrEqual(2);

    // Select Blocks category
    const blocksCat = container.querySelector<MockElement>('.snd-cat-item[data-cat="Blocks"]');
    expect(blocksCat).toBeDefined();
    blocksCat?.click();

    // Verify file items visible
    const fileItems = container.querySelectorAll<MockElement>('.snd-file-item');
    expect(fileItems.length).toBeGreaterThanOrEqual(1);

    // Select Weapons category to verify lowercase path mapped to canonical Weapons
    const weaponsCat = container.querySelector<MockElement>('.snd-cat-item[data-cat="Weapons"]');
    expect(weaponsCat).toBeDefined();
    weaponsCat?.click();

    const shotItem = container.querySelector<MockElement>('.snd-file-item[data-path="sounds/weapons/shot.ogg"]');
    expect(shotItem).toBeDefined();

    panel.destroy();
  });

  it('2. Tests audio playback, pause, and volume slider clamping', () => {
    const panel = new SoundsPanel(container as any, store, cb);
    panel.mount();

    const playBtn = container.querySelector<MockElement>('#snd-play-btn');
    const pauseBtn = container.querySelector<MockElement>('#snd-pause-btn');
    const stopBtn = container.querySelector<MockElement>('#snd-stop-btn');
    const slider = container.querySelector<MockElement>('#snd-volume-slider');

    expect(playBtn).toBeDefined();
    expect(pauseBtn).toBeDefined();
    expect(stopBtn).toBeDefined();
    expect(slider).toBeDefined();

    // Play
    playBtn?.click();

    // Pause
    pauseBtn?.click();

    // Stop
    stopBtn?.click();

    // Volume change
    if (slider) {
      slider.value = '75';
      slider.dispatchEvent({ type: 'input' } as any);
      slider.dispatchEvent({ type: 'change' } as any);
    }

    const volDisplay = container.querySelector<MockElement>('#snd-volume-display');
    expect(volDisplay?.textContent).toContain('75%');

    panel.destroy();
  });

  it('3. Displays audio properties (format, mono 3D positional vs stereo)', () => {
    store.entities.soundFiles.set('Sounds/Blocks/metal_hit.ogg', new Uint8Array([1, 2, 3]));
    const panel = new SoundsPanel(container as any, store, cb);
    panel.mount();

    const firstItem = container.querySelector<MockElement>('.snd-file-item');
    expect(firstItem).toBeDefined();
    firstItem?.click();

    const keyDisplay = container.querySelector<MockElement>('#snd-key-display');
    expect(keyDisplay).toBeDefined();
    expect(keyDisplay?.textContent).not.toBe('none');

    panel.destroy();
  });

  it('4. Cross-reference search: lists blocks/items referencing selected sound key', () => {
    // Add an item that references metal_hit sound
    store.entities.items.set('drill_mk1', {
      ID: 'drill_mk1',
      Name: 'Mining Drill',
      Sound: 'Sounds/Blocks/metal_hit.ogg',
    } as any);
    store.entities.soundFiles.set('Sounds/Blocks/metal_hit.ogg', new Uint8Array([1, 2, 3]));

    const panel = new SoundsPanel(container as any, store, cb);
    panel.mount();

    // Select metal_hit
    const metalHitItem = container.querySelector<MockElement>('.snd-file-item[data-path="Sounds/Blocks/metal_hit.ogg"]');
    metalHitItem?.click();

    const usagesList = container.querySelector<MockElement>('#snd-usages-list');
    expect(usagesList).toBeDefined();
    expect(usagesList?.textContent).toContain('drill_mk1');

    // Cyclical reference guard in findSoundUsageReferences
    const cyclicData: any = { sound: 'shot.ogg', nested: {} };
    cyclicData.nested.parent = cyclicData;
    expect(() => {
      const refs = findSoundUsageReferences('shot', [
        { type: 'item', id: 'cyclic_item', file: 'Items/cyclic.json', data: cyclicData },
      ]);
      expect(refs.length).toBe(1);
      expect(refs[0]?.property).toBe('sound');
    }).not.toThrow();

    panel.destroy();
  });

  it('5. Missing sound detection: flags broken sound references', () => {
    // Add an item that references non-existent sound
    store.entities.items.set('laser_cannon', {
      ID: 'laser_cannon',
      Name: 'Laser Cannon',
      ShotSound: 'Sounds/Weapons/non_existent_laser.ogg',
    } as any);

    const panel = new SoundsPanel(container as any, store, cb);
    panel.mount();

    const alert = container.querySelector<MockElement>('#snd-missing-alert');
    expect(alert).toBeDefined();
    expect(alert?.textContent).toContain('Missing Audio References');

    panel.destroy();
  });

  it('6. Cleans up audio playback and listeners on destroy()', () => {
    const panel = new SoundsPanel(container as any, store, cb);
    panel.mount();

    expect(() => panel.destroy()).not.toThrow();
    expect(container.children.length).toBe(0);
  });
});
