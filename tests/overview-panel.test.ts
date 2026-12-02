import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OverviewPanel } from '../src/ui/panels/overview-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('OverviewPanel Component Unit Tests', () => {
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
    store.workspace.modId = 'deep_space_miners';
    store.workspace.modName = 'Deep Space Miners';
    store.workspace.version = '1.0.0';
    store.workspace.author = 'AstroDev';
    store.workspace.description = 'Advanced asteroid mining drill pack.';
    store.workspace.extendsMod = 'default';
    store.workspace.config = {
      ModId: 'deep_space_miners',
      ModName: 'Deep Space Miners',
      Version: '1.0.0',
      Author: 'AstroDev',
      Description: 'Advanced asteroid mining drill pack.',
      Extends: 'default',
      OxygenConsumeInterval: 4.5,
      CustomDifficultyMultiplier: 1.5,
    };
  });

  afterEach(() => {
    cleanupDom();
  });

  it('1. Mounts panel and renders config.json metadata form fields and icon preview', () => {
    const panel = new OverviewPanel(container as any, store, cb);
    panel.render();

    const modIdInput = container.querySelector('#ov-mod-id') as HTMLInputElement | null;
    const modNameInput = container.querySelector('#ov-mod-name') as HTMLInputElement | null;
    const versionInput = container.querySelector('#ov-version') as HTMLInputElement | null;
    const authorInput = container.querySelector('#ov-author') as HTMLInputElement | null;
    const descInput = container.querySelector('#ov-description') as HTMLTextAreaElement | null;
    const extendsInput = container.querySelector('#ov-extends') as HTMLInputElement | null;
    const oxygenInput = container.querySelector('#ov-oxygen-interval') as HTMLInputElement | null;

    expect(modIdInput).toBeDefined();
    expect(modIdInput?.value).toBe('deep_space_miners');
    expect(modNameInput?.value).toBe('Deep Space Miners');
    expect(versionInput?.value).toBe('1.0.0');
    expect(authorInput?.value).toBe('AstroDev');
    expect(descInput?.value).toBe('Advanced asteroid mining drill pack.');
    expect(extendsInput?.value).toBe('default');
    expect(oxygenInput?.value).toBe('4.5');

    panel.destroy();
  });

  it('2. Edits config values and asserts dirty tracking lifecycle', () => {
    const panel = new OverviewPanel(container as any, store, cb);
    panel.render();

    expect(store.isDirty('config.json')).toBe(false);

    const modNameInput = container.querySelector('#ov-mod-name') as HTMLInputElement | null;
    expect(modNameInput).toBeDefined();
    if (modNameInput) {
      modNameInput.value = 'Deep Space Miners v2';
      modNameInput.dispatchEvent({ type: 'input' } as any);
    }

    expect(store.workspace.modName).toBe('Deep Space Miners v2');
    expect(store.dirty).toBe(true);
    expect(store.isDirty('config.json')).toBe(true);

    const oxygenInput = container.querySelector('#ov-oxygen-interval') as HTMLInputElement | null;
    if (oxygenInput) {
      oxygenInput.value = '6.2';
      oxygenInput.dispatchEvent({ type: 'input' } as any);
    }

    expect(store.workspace.config?.OxygenConsumeInterval).toBe(6.2);
    expect(store.isDirty('config.json')).toBe(true);

    panel.destroy();
  });

  it('3. Renders dynamic metrics cards for all entity categories', () => {
    store.entities.items.set('iron_pick', { ID: 'iron_pick', Name: 'Iron Pick' });
    store.entities.projectiles.set('plasma_shot', { ID: 'plasma_shot', Speed: 20, MaxTravelDistance: 100, Damage: 50 });
    store.entities.mobs.set('crawler', { Id: 'crawler', Name: 'Crawler', Behaviour: 'hostile', Model: 'crawler.obj', Texture: 'crawler.png', Health: 100 });
    store.entities.asteroids.set('ast1', { Id: 'ast1', Name: 'Ast 1', MinRadius: 10, MaxRadius: 20, DensityThreshold: 128, NoiseOctaves: 4, NoiseScale: 0.1, Layers: [] });
    store.entities.soundFiles.set('Sounds/hit.ogg', new Uint8Array([1, 2, 3]));

    const panel = new OverviewPanel(container as any, store, cb);
    panel.render();

    const blocksCard = container.querySelector('#ov-metric-blocks');
    const itemsCard = container.querySelector('#ov-metric-items');
    const projCard = container.querySelector('#ov-metric-projectiles');
    const mobsCard = container.querySelector('#ov-metric-mobs');
    const genCard = container.querySelector('#ov-metric-blueprints');
    const soundsCard = container.querySelector('#ov-metric-sounds');

    expect(blocksCard?.textContent).toBe(String(store.workspace.projects.length));
    expect(itemsCard?.textContent).toBe('1');
    expect(projCard?.textContent).toBe('1');
    expect(mobsCard?.textContent).toBe('1');
    expect(genCard?.textContent).toBe('0');
    expect(soundsCard?.textContent).toBe('1');

    panel.destroy();
  });

  it('4. Supports dynamic parameters editor embedding and value editing', () => {
    const panel = new OverviewPanel(container as any, store, cb);
    panel.render();

    const dynContainer = container.querySelector('#ov-dynamic-params-container');
    expect(dynContainer).toBeDefined();
    expect(dynContainer?.children.length).toBeGreaterThan(0);

    panel.destroy();
  });

  it('5. Opens Raw JSON modal and cleans up lifecycle properly in destroy()', () => {
    const panel = new OverviewPanel(container as any, store, cb);
    panel.render();

    const rawBtn = container.querySelector('#ov-raw-json-btn') as HTMLButtonElement | null;
    expect(rawBtn).toBeDefined();
    rawBtn?.click();

    // Verify modal element was created in document
    const modal = (globalThis as any).document.querySelector('.st-modal');
    expect(modal).toBeDefined();

    panel.destroy();
    expect(container.innerHTML).toBe('');
  });

  it('6. Renders Migrate Mod to Spacebox 0.1.6 button on 0.1.5.1, hides on 0.1.6, and cleans up modal on destroy()', () => {
    const panel = new OverviewPanel(container as unknown as HTMLElement, store, cb);
    panel.render();

    const migBtn = container.querySelector('#ov-migrate-016-btn');
    const targetMigBtn = container.querySelector('#ov-target-migrate-btn');
    expect(migBtn).not.toBeNull();
    expect(targetMigBtn).not.toBeNull();
    expect(migBtn?.textContent).toContain('Migrate Mod to Spacebox 0.1.6');

    migBtn?.click();
    expect(document.querySelector('#app-migration-modal')).not.toBeNull();

    document.querySelector<HTMLElement>('#mig-cancel-btn')?.click();
    expect(document.querySelector('#app-migration-modal')).toBeNull();

    store.setTargetVersion('0.1.6');
    panel.render();
    expect(container.querySelector('#ov-migrate-016-btn')).toBeNull();
    expect(container.querySelector('#ov-target-migrate-btn')).toBeNull();

    store.setTargetVersion('0.1.5.1');
    panel.render();
    container.querySelector('#ov-target-migrate-btn')?.click();
    expect(document.querySelector('#app-migration-modal')).not.toBeNull();

    panel.destroy();
    expect(document.querySelector('#app-migration-modal')).toBeNull();
  });

  it('7. Surfaces Spacebox 0.1.6 Start Presets and Localization Packs cleanly when present', () => {
    const enc = new TextEncoder();
    store.setRawFile(
      'Presets/ship_start/ship_start.json',
      enc.encode(JSON.stringify({ Id: 'ship_start', Name: 'Ship Start', GameMode: 'survival', Start: 'ship' })),
      { markDirty: false },
    );
    store.setRawFile(
      'Languages/es/mod.json',
      enc.encode(JSON.stringify({ title: 'Conjunto Base' })),
      { markDirty: false },
    );
    const panel = new OverviewPanel(container as unknown as HTMLElement, store, cb);
    panel.render();

    expect(container.querySelector('#ov-metric-presets')?.textContent).toBe('1');
    expect(container.querySelector('#ov-metric-languages')?.textContent).toBe('1');
    expect(container.querySelector('#ov-presets-section')?.textContent).toContain('Ship Start');
    expect(container.querySelector('#ov-languages-section')?.textContent).toContain('mod.json');

    panel.destroy();
  });
});

describe('OverviewPanel config handling', () => {
  it('does not invent OxygenConsumeInterval or mark config.json dirty on open', () => {
    const cleanup = installMockDom();
    const container = new MockElement('div');
    const store = new StudioStore();
    store.replaceWorkspace({ ...store.workspace, config: { ModId: 'm', ModName: 'M' } } as any);
    const panel = new OverviewPanel(container as any, store, { onStatus: () => {} } as any);
    panel.render();
    expect((store.workspace.config as Record<string, unknown>).OxygenConsumeInterval).toBeUndefined();
    expect(store.getDirtyFiles()).toEqual([]);
    panel.destroy();
    cleanup();
  });
});
