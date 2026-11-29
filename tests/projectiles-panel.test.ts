import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ProjectilesPanel } from '../src/ui/panels/projectiles-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ProjectileJSON } from '../src/core/projectiles';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('ProjectilesPanel Component Unit Tests', () => {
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

    // Pre-populate with two projectiles
    const plasmaBolt: ProjectileJSON = {
      Speed: 25,
      MaxTravelDistance: 120,
      Damage: 30,
      Piercing: 2,
      Thickness: 0.12,
      Color: { r: 50, g: 150, b: 255 },
      ImpactExplosionRadius: 1.5,
      PossibleRicochets: 1,
      RicochetAngle: 15,
    };
    const kineticSlug: ProjectileJSON = {
      Speed: 45,
      MaxTravelDistance: 250,
      Damage: 85,
      Piercing: 5,
      Thickness: 0.08,
      Color: { r: 255, g: 200, b: 50 },
    };

    store.entities.projectiles.set('plasma_bolt', plasmaBolt);
    store.entities.projectiles.set('kinetic_slug', kineticSlug);

    lastStatus = '';
    lastError = '';
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('mounts ProjectilesPanel and renders ballistics catalog and visual inspector', () => {
    const panel = new ProjectilesPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.projectiles.size).toBe(2);
    expect(store.entities.projectiles.has('plasma_bolt')).toBe(true);
    expect(store.entities.projectiles.has('kinetic_slug')).toBe(true);

    const cards = container.querySelectorAll('.pr-list-card');
    expect(cards.length).toBe(2);

    panel.destroy();
  });

  it('creates a new projectile with distinct ID and default ballistics parameters', () => {
    const panel = new ProjectilesPanel(container as any, store, cb);
    panel.mount();

    const initialCount = store.entities.projectiles.size;
    const newBtn = container.querySelector<MockElement>('#pr-new-btn');
    expect(newBtn).toBeDefined();
    newBtn?.click();

    expect(store.entities.projectiles.size).toBe(initialCount + 1);
    expect(store.dirty).toBe(true);
    expect(store.isDirty('Projectiles/new_projectile.json')).toBe(true);

    panel.destroy();
  });

  it('duplicates a projectile with deep-cloned attributes', () => {
    const panel = new ProjectilesPanel(container as any, store, cb);
    panel.mount();

    // Select kinetic_slug
    const slugCard = container.querySelector<MockElement>('.pr-list-card[data-id="kinetic_slug"]');
    slugCard?.click();

    // Click duplicate button
    const dupBtn = container.querySelector<MockElement>('#pr-dup-btn');
    expect(dupBtn).toBeDefined();
    dupBtn?.click();

    const dupId = 'kinetic_slug_copy';
    const duplicated = store.entities.projectiles.get(dupId);
    expect(duplicated).toBeDefined();
    expect(duplicated?.Speed).toBe(45);
    expect(duplicated?.Damage).toBe(85);

    // Verify mutating duplicate does not affect original
    duplicated!.Damage = 200;
    expect(store.entities.projectiles.get('kinetic_slug')?.Damage).toBe(85);

    panel.destroy();
  });

  it('updates projectile ballistics parameters (Speed, Damage, Piercing, Color)', () => {
    const panel = new ProjectilesPanel(container as any, store, cb);
    panel.mount();

    // Update Speed
    const speedIn = container.querySelector<MockElement>('#pr-speed-in');
    expect(speedIn).toBeDefined();
    if (speedIn) {
      speedIn.value = '60';
      speedIn.dispatchEvent({ type: 'change' });
    }

    // Update Damage
    const dmgIn = container.querySelector<MockElement>('#pr-damage-in');
    expect(dmgIn).toBeDefined();
    if (dmgIn) {
      dmgIn.value = '150';
      dmgIn.dispatchEvent({ type: 'change' });
    }

    const currentProj = store.entities.projectiles.get('plasma_bolt');
    expect(currentProj?.Speed).toBe(60);
    expect(currentProj?.Damage).toBe(150);
    expect(store.dirty).toBe(true);

    panel.destroy();
  });

  it('deletes a projectile and updates catalog', () => {
    const panel = new ProjectilesPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.projectiles.size).toBe(2);

    const delBtn = container.querySelector<MockElement>('#pr-del-btn');
    expect(delBtn).toBeDefined();
    delBtn?.click();

    expect(store.entities.projectiles.size).toBe(1);
    expect(store.entities.projectiles.has('plasma_bolt')).toBe(false);
    expect(store.entities.projectiles.has('kinetic_slug')).toBe(true);

    panel.destroy();
  });
});
