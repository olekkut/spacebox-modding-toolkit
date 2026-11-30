import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MobsPanel } from '../src/ui/panels/mobs-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { ItemPickerModal } from '../src/ui/components/item-picker-modal';
import type { MobJSON } from '../src/core/mobs';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('MobsPanel Component Unit Tests', () => {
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

    // Pre-populate with two mobs
    const crawlerDrone: MobJSON = {
      Id: 'crawler_drone',
      Name: 'Crawler Drone',
      Behaviour: 'parasite',
      Health: 50,
      Model: 'crawler_drone',
      Texture: 'crawler_droneTex',
      MinDamage: 10,
      MaxDamage: 15,
      AttackCooldown: 1.2,
      AttackRange: 2.0,
      SightRange: 20,
      HearingRange: 15,
      FieldOfView: 90,
      Speed: 3.5,
      ChaseSpeed: 6.0,
      EdibleBlocks: ['iron_block', 'copper_block'],
      Spawn: {
        Enabled: true,
        MaxTotal: 4,
        Chance: 25,
      },
    };
    const sentinelMech: MobJSON = {
      Id: 'sentinel_mech',
      Name: 'Sentinel Mech',
      Behaviour: 'parasite',
      Health: 250,
      Model: 'sentinel_mech',
      Texture: 'sentinel_mechTex',
      MinDamage: 30,
      MaxDamage: 45,
      AttackCooldown: 0.8,
      AttackRange: 18.0,
      SightRange: 40,
      HearingRange: 25,
      FieldOfView: 120,
    };

    store.entities.mobs.set('crawler_drone', crawlerDrone);
    store.entities.mobs.set('sentinel_mech', sentinelMech);

    lastStatus = '';
    lastError = '';
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('mounts MobsPanel and displays mobs catalog and attributes inspector', () => {
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.mobs.size).toBe(2);
    expect(store.entities.mobs.has('crawler_drone')).toBe(true);
    expect(store.entities.mobs.has('sentinel_mech')).toBe(true);

    const cards = container.querySelectorAll('.mo-list-card');
    expect(cards.length).toBe(2);

    panel.destroy();
  });

  it('creates a new mob and adds it to the catalog', () => {
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    const initialCount = store.entities.mobs.size;
    const newBtn = container.querySelector<MockElement>('#mo-new-btn');
    expect(newBtn).toBeDefined();
    newBtn?.click();

    expect(store.entities.mobs.size).toBe(initialCount + 1);
    expect(store.dirty).toBe(true);
    expect(store.isDirty('Mobs/new_mob.json')).toBe(true);

    panel.destroy();
  });

  it('duplicates a mob with deep-copied attributes', () => {
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    // Select sentinel_mech
    const mechCard = container.querySelector<MockElement>('.mo-list-card[data-id="sentinel_mech"]');
    mechCard?.click();

    // Click duplicate button
    const dupBtn = container.querySelector<MockElement>('#mo-dup-btn');
    expect(dupBtn).toBeDefined();
    dupBtn?.click();

    const dupId = 'sentinel_mech_copy';
    const duplicated = store.entities.mobs.get(dupId);
    expect(duplicated).toBeDefined();
    expect(duplicated?.Name).toContain('Copy');
    expect(duplicated?.Health).toBe(250);
    expect(duplicated?.MaxDamage).toBe(45);

    // Verify mutating duplicate does not affect original
    duplicated!.Health = 500;
    expect(store.entities.mobs.get('sentinel_mech')?.Health).toBe(250);

    panel.destroy();
  });

  it('adds and removes edible blocks using block picker', async () => {
    vi.spyOn(ItemPickerModal, 'pick').mockResolvedValue('gold_block');

    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    const addEdibleBtn = container.querySelector<MockElement>('#mo-add-edible-btn');
    expect(addEdibleBtn).toBeDefined();
    addEdibleBtn?.click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const mob = store.entities.mobs.get('crawler_drone');
    expect(mob?.EdibleBlocks).toContain('gold_block');

    // Remove first edible block
    const delBtn = container.querySelector<MockElement>('button.mo-del-edible-btn[data-idx="0"]');
    expect(delBtn).toBeDefined();
    delBtn?.click();

    expect(mob?.EdibleBlocks).not.toContain('iron_block');
    expect(mob?.EdibleBlocks).toContain('copper_block');
    expect(mob?.EdibleBlocks).toContain('gold_block');

    panel.destroy();
  });

  it('updates combat, sensing, and spawn attributes', () => {
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    // Update Health
    const hpIn = container.querySelector<MockElement>('#mo-health-in');
    if (hpIn) {
      hpIn.value = '75';
      hpIn.dispatchEvent({ type: 'change' });
    }

    // Update Max Damage
    const dmgIn = container.querySelector<MockElement>('#mo-maxdmg-in');
    if (dmgIn) {
      dmgIn.value = '25';
      dmgIn.dispatchEvent({ type: 'change' });
    }

    // Update Sight Range
    const sightIn = container.querySelector<MockElement>('#mo-sight-in');
    if (sightIn) {
      sightIn.value = '35';
      sightIn.dispatchEvent({ type: 'change' });
    }

    const mob = store.entities.mobs.get('crawler_drone');
    expect(mob?.Health).toBe(75);
    expect(mob?.MaxDamage).toBe(25);
    expect(mob?.SightRange).toBe(35);
    expect(store.dirty).toBe(true);

    panel.destroy();
  });

  it('renders structured DeathParticles fieldset and inspector controls with defaults', () => {
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    const fieldset = container.querySelector<MockElement>('fieldset.form-fieldset');
    expect(fieldset).toBeDefined();

    const legend = container.querySelector<MockElement>('legend');
    expect(legend?.text).toContain('Death Particles');

    const countIn = container.querySelector<MockElement>('#mo-dp-count-in');
    const speedIn = container.querySelector<MockElement>('#mo-dp-speed-in');
    const sizeIn = container.querySelector<MockElement>('#mo-dp-size-in');
    const lifeIn = container.querySelector<MockElement>('#mo-dp-life-in');
    const radiusIn = container.querySelector<MockElement>('#mo-dp-radius-in');
    const colorPicker = container.querySelector<MockElement>('#mo-dp-color-picker');
    const colorR = container.querySelector<MockElement>('#mo-dp-color-r');
    const colorG = container.querySelector<MockElement>('#mo-dp-color-g');
    const colorB = container.querySelector<MockElement>('#mo-dp-color-b');

    expect(countIn).toBeDefined();
    expect(speedIn).toBeDefined();
    expect(sizeIn).toBeDefined();
    expect(lifeIn).toBeDefined();
    expect(radiusIn).toBeDefined();
    expect(colorPicker).toBeDefined();
    expect(colorR).toBeDefined();
    expect(colorG).toBeDefined();
    expect(colorB).toBeDefined();

    // Default values when crawler_drone has no DeathParticles initialized
    expect(countIn?.value).toBe('0');
    expect(speedIn?.value).toBe('2.5');
    expect(sizeIn?.value).toBe('0.12');
    expect(lifeIn?.value).toBe('0.9');
    expect(radiusIn?.value).toBe('0.3');
    expect(colorR?.value).toBe('255');
    expect(colorG?.value).toBe('255');
    expect(colorB?.value).toBe('255');

    panel.destroy();
  });

  it('edits DeathParticles properties, clamps values, updates color, and marks store dirty', () => {
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    const countIn = container.querySelector<MockElement>('#mo-dp-count-in');
    if (countIn) {
      countIn.value = '50';
      countIn.dispatchEvent({ type: 'change' });
    }

    const speedIn = container.querySelector<MockElement>('#mo-dp-speed-in');
    if (speedIn) {
      speedIn.value = '8.5';
      speedIn.dispatchEvent({ type: 'change' });
    }

    const sizeIn = container.querySelector<MockElement>('#mo-dp-size-in');
    if (sizeIn) {
      sizeIn.value = '0.5';
      sizeIn.dispatchEvent({ type: 'change' });
    }

    const lifeIn = container.querySelector<MockElement>('#mo-dp-life-in');
    if (lifeIn) {
      lifeIn.value = '2.4';
      lifeIn.dispatchEvent({ type: 'change' });
    }

    const radiusIn = container.querySelector<MockElement>('#mo-dp-radius-in');
    if (radiusIn) {
      radiusIn.value = '1.8';
      radiusIn.dispatchEvent({ type: 'change' });
    }

    const colorR = container.querySelector<MockElement>('#mo-dp-color-r');
    const colorG = container.querySelector<MockElement>('#mo-dp-color-g');
    const colorB = container.querySelector<MockElement>('#mo-dp-color-b');
    if (colorR && colorG && colorB) {
      colorR.value = '240';
      colorG.value = '80';
      colorB.value = '20';
      colorR.dispatchEvent({ type: 'change' });
    }

    const mob = store.entities.mobs.get('crawler_drone');
    expect(mob?.DeathParticles).toBeDefined();
    expect(mob?.DeathParticles?.Count).toBe(50);
    expect(mob?.DeathParticles?.Speed).toBe(8.5);
    expect(mob?.DeathParticles?.Size).toBe(0.5);
    expect(mob?.DeathParticles?.Life).toBe(2.4);
    expect(mob?.DeathParticles?.Radius).toBe(1.8);
    expect(mob?.DeathParticles?.Color).toEqual({ r: 240, g: 80, b: 20 });

    expect(store.dirty).toBe(true);
    expect(store.isDirty('Mobs/crawler_drone.json')).toBe(true);

    panel.destroy();
  });

  it('enforces strict boundary clamping on DeathParticles attributes (min/max limits)', () => {
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    const countIn = container.querySelector<MockElement>('#mo-dp-count-in');
    const speedIn = container.querySelector<MockElement>('#mo-dp-speed-in');
    const sizeIn = container.querySelector<MockElement>('#mo-dp-size-in');
    const lifeIn = container.querySelector<MockElement>('#mo-dp-life-in');
    const radiusIn = container.querySelector<MockElement>('#mo-dp-radius-in');
    const colorR = container.querySelector<MockElement>('#mo-dp-color-r');
    const colorG = container.querySelector<MockElement>('#mo-dp-color-g');
    const colorB = container.querySelector<MockElement>('#mo-dp-color-b');

    // Test exceeding maximums
    if (countIn) { countIn.value = '999'; countIn.dispatchEvent({ type: 'change' }); }
    if (speedIn) { speedIn.value = '100'; speedIn.dispatchEvent({ type: 'change' }); }
    if (sizeIn) { sizeIn.value = '10'; sizeIn.dispatchEvent({ type: 'change' }); }
    if (lifeIn) { lifeIn.value = '25'; lifeIn.dispatchEvent({ type: 'change' }); }
    if (radiusIn) { radiusIn.value = '50'; radiusIn.dispatchEvent({ type: 'change' }); }
    if (colorR && colorG && colorB) {
      colorR.value = '300';
      colorG.value = '500';
      colorB.value = '999';
      colorR.dispatchEvent({ type: 'change' });
    }

    let mob = store.entities.mobs.get('crawler_drone');
    expect(mob?.DeathParticles?.Count).toBe(200); // max 200
    expect(mob?.DeathParticles?.Speed).toBe(20);  // max 20
    expect(mob?.DeathParticles?.Size).toBe(2);    // max 2
    expect(mob?.DeathParticles?.Life).toBe(5);    // max 5
    expect(mob?.DeathParticles?.Radius).toBe(4);  // max 4
    expect(mob?.DeathParticles?.Color).toEqual({ r: 255, g: 255, b: 255 }); // max 255

    // Test below minimums
    if (countIn) { countIn.value = '-50'; countIn.dispatchEvent({ type: 'change' }); }
    if (speedIn) { speedIn.value = '-10'; speedIn.dispatchEvent({ type: 'change' }); }
    if (sizeIn) { sizeIn.value = '-2'; sizeIn.dispatchEvent({ type: 'change' }); }
    if (lifeIn) { lifeIn.value = '-1'; lifeIn.dispatchEvent({ type: 'change' }); }
    if (radiusIn) { radiusIn.value = '-5'; radiusIn.dispatchEvent({ type: 'change' }); }
    if (colorR && colorG && colorB) {
      colorR.value = '-20';
      colorG.value = '-50';
      colorB.value = '-100';
      colorR.dispatchEvent({ type: 'change' });
    }

    mob = store.entities.mobs.get('crawler_drone');
    expect(mob?.DeathParticles?.Count).toBe(0);      // min 0
    expect(mob?.DeathParticles?.Speed).toBe(0);      // min 0
    expect(mob?.DeathParticles?.Size).toBe(0.01);   // min 0.01
    expect(mob?.DeathParticles?.Life).toBe(0.1);    // min 0.1
    expect(mob?.DeathParticles?.Radius).toBe(0);    // min 0
    expect(mob?.DeathParticles?.Color).toEqual({ r: 0, g: 0, b: 0 }); // min 0

    panel.destroy();
  });

  it('syncs hex color picker to RGB inputs and mob DeathParticles Color', () => {
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();

    const colorPicker = container.querySelector<MockElement>('#mo-dp-color-picker');
    const colorR = container.querySelector<MockElement>('#mo-dp-color-r');
    const colorG = container.querySelector<MockElement>('#mo-dp-color-g');
    const colorB = container.querySelector<MockElement>('#mo-dp-color-b');

    if (colorPicker) {
      colorPicker.value = '#102030';
      colorPicker.dispatchEvent({ type: 'input' });
    }

    const mob = store.entities.mobs.get('crawler_drone');
    expect(mob?.DeathParticles?.Color).toEqual({ r: 16, g: 32, b: 48 });
    expect(colorR?.value).toBe('16');
    expect(colorG?.value).toBe('32');
    expect(colorB?.value).toBe('48');

    panel.destroy();
  });

  it('falls back to full procedural mob rig (with head & legs attached) when OBJ is missing or HTML fallback', async () => {
    const { MobPreview } = await import('../src/ui/preview/mob-preview');
    const preview = new MobPreview(container as any);
    const mob = store.entities.mobs.get('crawler_drone')!;

    // Simulate SPA host (Cloudflare Pages) returning index.html for /__dev/file
    preview.setMob(mob, '<!doctype html><html><body>SPA fallback</body></html>');
    const internal = preview as unknown as {
      modelRoot: unknown;
      bodyGroup: { children: unknown[] };
      headGroup: { parent: unknown; children: unknown[] };
      limbsGroup: { parent: unknown; children: unknown[] };
    };
    expect(internal.modelRoot).toBeNull();
    expect(internal.headGroup.parent).toBe(internal.bodyGroup);
    expect(internal.limbsGroup.parent).toBe(internal.bodyGroup);
    expect(internal.headGroup.children.length).toBeGreaterThan(0);
    expect(internal.limbsGroup.children.length).toBe(6);

    preview.dispose();
  });

  it('preserves sibling Resources/ mob models & textures when opening the Spacebox install root and toggles the missing-assets prompt', async () => {
    const { importWorkspaceFromFiles, buildWorkspaceFiles } = await import('../src/core/studio-workspace');
    const { normalizeInstallResourcePath } = await import('../src/ui/install-resources-cache');
    const enc = new TextEncoder();
    const fakeObj = enc.encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    expect(normalizeInstallResourcePath('Spacebox_v0.1.5.1/Resources/Models/Mobs/mineral_parasite.obj')).toBe(
      'Resources/Models/Mobs/mineral_parasite.obj',
    );
    expect(normalizeInstallResourcePath('Resources/Textures/Mobs/mineral_parasite.png')).toBe(
      'Resources/Textures/Mobs/mineral_parasite.png',
    );
    expect(normalizeInstallResourcePath('Models/Mobs/mineral_parasite.obj')).toBe(
      'Resources/Models/Mobs/mineral_parasite.obj',
    );

    const ws = importWorkspaceFromFiles({
      'Mods/GameSets/Default/config.json': enc.encode(JSON.stringify({ ModId: 'default', ModName: 'Default', Extends: 'empty' })),
      'Mods/GameSets/Default/Mobs/mineral_parasite.json': enc.encode(
        JSON.stringify({
          Id: 'mineral_parasite',
          Name: 'Mineral Parasite',
          Behaviour: 'parasite',
          Model: 'Resources/Models/Mobs/mineral_parasite.obj',
          Texture: 'Resources/Textures/Mobs/mineral_parasite.png',
          Health: 50,
        }),
      ),
      'Resources/Models/Mobs/mineral_parasite.obj': fakeObj,
      'Resources/Textures/Mobs/mineral_parasite.png': fakePng,
    });

    const assets = ws.mobAssets instanceof Map ? ws.mobAssets : new Map(Object.entries(ws.mobAssets ?? {}));
    expect(assets.get('Resources/Models/Mobs/mineral_parasite.obj')).toBeDefined();
    expect(assets.get('Resources/Textures/Mobs/mineral_parasite.png')).toBeDefined();

    // Saving/exporting the mod must NOT copy external Resources/ install files into Mobs/Resources/...
    const exported = buildWorkspaceFiles(ws);
    expect(Object.keys(exported).some((k) => k.includes('Resources/Models/Mobs'))).toBe(false);

    // MobsPanel shows missing-assets prompt when real model/texture are absent and hides it once present
    const panel = new MobsPanel(container as any, store, cb);
    panel.mount();
    expect(container.querySelector('#mo-missing-assets-bar')).toBeTruthy();

    store.entities.mobAssets.set('Resources/Models/Mobs/crawler_drone.obj', fakeObj);
    store.entities.mobAssets.set('Resources/Textures/Mobs/crawler_droneTex.png', fakePng);
    panel.render();
    expect(Boolean(container.querySelector('#mo-missing-assets-bar'))).toBe(false);

    panel.destroy();
  });
});
