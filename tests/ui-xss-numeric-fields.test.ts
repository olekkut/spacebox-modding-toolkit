// Mod files are untrusted and their JSON is not type-checked on import, so a field the editor expects to be a number
// can hold any string. Every panel must escape such values like any other text.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installMockDom } from './helpers/mock-dom';
import { StudioStore } from '../src/ui/studio-store';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';
import { ProjectilesPanel } from '../src/ui/panels/projectiles-panel';
import { RecipesPanel } from '../src/ui/panels/recipes-panel';
import { DisassemblyPanel } from '../src/ui/panels/disassembly-panel';
import { LootPanel } from '../src/ui/panels/loot-panel';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { MobsPanel } from '../src/ui/panels/mobs-panel';
import { PlayerPanel } from '../src/ui/panels/player-panel';
import { GenerationPanel } from '../src/ui/panels/generation-panel';
import { ShipsConfigPanel } from '../src/ui/panels/ships-config-panel';
import { DEFAULT_SHIP_PHYSICS } from '../src/core/ships-config';

const XSS = '"><img class="xss-injected-probe" src="x" onerror="window.__xss=1">\'';

/** Keys whose value selects which editor section renders; they keep their real value so that section is tested. */
const KEEP = new Set(['Type']);

/** Replaces every string and number in `value` with the probe, keeping structure, booleans and `KEEP` keys. */
function poison<T>(value: T): T {
  const walk = (v: unknown, key?: string): unknown => {
    if (key !== undefined && KEEP.has(key)) return v;
    if (typeof v === 'string' || typeof v === 'number') return XSS;
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = walk(x, k);
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

const rgb = { r: 1, g: 2, b: 3 };
const callbacks: ModHubCallbacks = { onOpenInStudio: () => {}, onOpenInShips: () => {}, onStatus: () => {}, onError: () => {} };

function assertNoInjectedDom(root: HTMLElement, label: string): void {
  expect(root.querySelectorAll('.xss-injected-probe').length, `${label}: injected element`).toBe(0);
  expect(root.querySelectorAll('[onerror], [onload]').length, `${label}: injected event handler`).toBe(0);
}

function host(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

describe('numeric JSON fields holding markup are escaped', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('Projectiles panel', () => {
    const store = new StudioStore();
    store.entities.projectiles.set('evil', poison({
      Speed: 1, Damage: 1, DamageBlocks: true, DropBlock: 'x', ImpactExplosionRadius: 1, ImpactSphere: 1, Length: 1,
      MaxTravelDistance: 1, MaximumBlocksCanDestroy: 1, Penetration: 1, PossibleRicochets: 1, RicochetAngle: 1, Thickness: 1,
      Color: rgb,
    }) as never);
    const el = host();
    const panel = new ProjectilesPanel(el, store, callbacks);
    panel.mount();
    assertNoInjectedDom(el, 'Projectiles');
    panel.destroy();
  });

  it('Recipes panel (blueprints and machine recipes)', () => {
    const store = new StudioStore();
    store.entities.blueprints.set('evil', poison({
      Product: { Item: 'x', Quantity: 1 }, Ingredients: [{ Item: 'y', Quantity: 2 }], Category: 'c', Group: 'g', Row: 1, DurationSec: 1,
    }) as never);
    store.entities.machineRecipes.set('furnace', { Type: 'furnace', Recipes: [poison({ DurationSec: 1, Ingredient: { Item: 'a', Quantity: 1 }, Product: { Item: 'b', Quantity: 2 } })] } as never);
    store.entities.categories = poison({ Categories: [{ Id: 'c', Name: 'n', Icon: 'i' }] }) as never;
    const el = host();
    const panel = new RecipesPanel(el, store, callbacks);
    panel.mount();
    assertNoInjectedDom(el, 'Recipes');
    for (const tab of Array.from(el.querySelectorAll('[data-tab], [data-subtab], [data-mode]'))) {
      (tab as HTMLElement).click();
      assertNoInjectedDom(el, `Recipes after clicking ${(tab as HTMLElement).dataset.tab ?? (tab as HTMLElement).dataset.subtab ?? (tab as HTMLElement).dataset.mode}`);
    }
    panel.destroy();
  });

  it('Disassembly panel', () => {
    const store = new StudioStore();
    store.entities.disassemblyConfig = poison({
      DefaultReturnPercent: 50, DefaultDurationSec: 5,
      Items: [{ Item: 'a', InputQuantity: 1, ReturnPercent: 50, DurationSec: 2, Disabled: false, Products: [{ Item: 'b', Quantity: 2 }] }],
    }) as never;
    const el = host();
    const panel = new DisassemblyPanel(el, store, callbacks);
    panel.mount();
    assertNoInjectedDom(el, 'Disassembly');
    panel.destroy();
  });

  it('Loot panel', () => {
    const store = new StudioStore();
    store.entities.lootTables.set('evil', poison([{ ID: 'a', Probability: 50, MinCount: 1, MaxCount: 2 }]) as never);
    const el = host();
    const panel = new LootPanel(el, store, callbacks);
    panel.mount();
    assertNoInjectedDom(el, 'Loot');
    (el.querySelector('#lt-sim-roll-btn') as HTMLElement | null)?.click();
    (el.querySelector('#lt-sim-multitrial-btn') as HTMLElement | null)?.click();
    assertNoInjectedDom(el, 'Loot simulator');
    panel.destroy();
  });

  it.each([
    ['item', {}],
    ['weapon', { Ammo: 'a', AnimationPushback: 1, AnimationSpeed: 1, PowerUsage: 1, Projectile: 'p', Recoil: 1, ReloadTime: 1, ShotSound: 's', Spread: 1 }],
    ['drill', { Damage: 1, DrillColor: rgb, PowerUsage: 1, Range: 1, Sound: 's', Tier: 1 }],
    ['consumable', { HealAmount: 1, OxygenAmount: 1, PowerAmount: 1, Sound: 's', UseCooldown: 1 }],
    ['equipment', { ArmorModel: 'm', ArmorTexture: 't', ExplosionProtection: 1, Health: 1, Power: 1, Slot: 'Chest' }],
    ['mob_spawner', { Mob: 'm', UseCooldown: 1 }],
    ['repair_tool', { PowerPerSecond: 1, Range: 1, RepairTime: 1 }],
    ['picture', { Height: 1, Picture: 'p', Width: 1 }],
  ])('Items panel, %s item', (type, extra) => {
    const store = new StudioStore();
    const item = poison({ ID: 'evil', Name: 'n', Description: 'd', Category: 'c', Sprite: 's', MaxStack: 1, ModelDepth: 1, GlowColor: rgb, Type: type, ...extra });
    item.ID = 'evil';
    store.entities.items.set('evil', item as never);
    store.entities.itemOrder = ['evil'];
    const el = host();
    const panel = new ItemsPanel(el, store, callbacks);
    panel.mount();
    assertNoInjectedDom(el, `Items (${type})`);
    panel.destroy();
  });

  it('Mobs panel', () => {
    const store = new StudioStore();
    store.entities.mobs.set('evil', poison({
      Id: 'evil', Name: 'n', Behaviour: 'parasite', Model: 'm', Texture: 't', Scale: 1, Radius: 1, Health: 1, MinDamage: 1, MaxDamage: 1,
      AttackRange: 1, AttackCooldown: 1, Speed: 1, ChaseSpeed: 1, FleeSpeed: 1, TurnSpeed: 1, SightRange: 1, FieldOfView: 1,
      HearingRange: 1, ForgetTime: 1, FleeChance: 1, DarkSightRange: 1, ReturnDistance: 1, EatTime: 1, FoodSearchRadius: 1,
      EdibleBlocks: ['b'], Loot: 'l',
      Sounds: { Idle: 'i', Alert: 'a', Bite: 'b', Hurt: 'h', Death: 'd', Eat: 'e', Volume: 1 },
      DeathParticles: { Color: rgb, Count: 1, Speed: 1, Size: 1, Life: 1, Radius: 1 },
      Spawn: { Enabled: true, MaxTotal: 1, MaxLightLevel: 1, Chance: 1 },
    }) as never);
    const el = host();
    const panel = new MobsPanel(el, store, callbacks);
    panel.mount();
    assertNoInjectedDom(el, 'Mobs');
    panel.destroy();
  });

  it('Player panel', () => {
    const store = new StudioStore();
    store.entities.player = poison({
      GiveItemsOnStart: [{ ID: 'a', Count: 1, PutIn: 'Inventory', SlotId: 1 }],
      SpawnSettings: {
        PreferredSpawnBiome: 'b', MinDistanceFromCenter: 1, MaxDistanceFromCenter: 1, MinAsteroidRadius: 1,
        ExcludedAsteroids: ['x'], HealthOnSpawn: 1, PowerOnSpawn: 1, OxygenOnSpawn: 1,
      },
    }) as never;
    store.entities.gameModes = [poison({ Id: 0, Key: 'k', Name: 'n', Base: 'Survival', Tag: 't', TagColor: '#ffffff', Rules: { HotbarSlots: 1, HotbarRows: 1, BreakBlocks: true } })] as never;
    const el = host();
    const panel = new PlayerPanel(el, store, callbacks);
    panel.mount();
    assertNoInjectedDom(el, 'Player');
    for (const tab of Array.from(el.querySelectorAll('[data-tab], [data-subtab]'))) {
      (tab as HTMLElement).click();
      assertNoInjectedDom(el, 'Player sub-tab');
    }
    panel.destroy();
  });

  it('Generation panel', () => {
    const store = new StudioStore();
    store.entities.asteroids.set('evil', poison({
      Id: 'evil', Name: 'n', MinRadius: 1, MaxRadius: 2, DensityThreshold: 1, NoiseOctaves: 1, NoiseScale: 1, HollowCorePercent: 1,
      OreMultiplier: 1, HasCavities: true, HasOreDeposits: true, UsePerlinWorms: true, Density: 1,
      Layers: [{ Name: 'l', FillBlockID: 'f', Ratio: 1, Veins: [{ BlockId: 'b', SpawnChance: 1, MinVeinSize: 1, MaxVeinSize: 2 }] }],
    }) as never);
    store.entities.biomes.set('evil', poison({ Id: 'evil', Name: 'n', SpawnChance: 1, DebugColor: '#ffffff', MinDistanceFromCenter: 1, MaxDistanceFromCenter: 1, Asteroids: { evil: 1 } }) as never);
    store.entities.generatorSettings = poison({
      MinAsteroidsInSector: 1, MaxAsteroidsInSector: 2, RejectionSamples: 1, MinDistanceBetweenAsteroids: 1,
      BiomesMapNoiseFrequency: 1, Biomes: ['evil'], FallbackBiome: 'evil',
    }) as never;
    const el = host();
    const panel = new GenerationPanel(el, store, callbacks);
    panel.render();
    assertNoInjectedDom(el, 'Generation asteroids');
    for (const sub of ['biome_map', 'biomes', 'generator_settings'] as const) {
      panel.setSubTab(sub);
      assertNoInjectedDom(el, `Generation ${sub}`);
    }
    panel.destroy();
  });

  it('Ships config panel (ships.json)', () => {
    const store = new StudioStore();
    (store.entities as unknown as { shipPhysics: unknown }).shipPhysics = poison({ ...DEFAULT_SHIP_PHYSICS });
    const el = host();
    const panel = new ShipsConfigPanel(el, store, callbacks);
    panel.mount();
    assertNoInjectedDom(el, 'Ships config');
  });
});
