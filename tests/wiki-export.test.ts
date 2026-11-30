import { describe, it, expect } from 'vitest';
import {
  buildMediaWikiImportXml,
  buildWikiExportFiles,
  generateBlockWiki,
  generateBlocksIndexWiki,
  generateItemWiki,
  generateItemsIndexWiki,
  generateMobWiki,
  generateMobsIndexWiki,
  wikiImageFilename,
  type WikiEntityContext,
} from '../src/core/wiki-export';
import { createPresetProject } from '../src/core/model-studio';
import type { ItemJSON } from '../src/core/items';
import type { MobJSON } from '../src/core/mobs';
import type { AsteroidConfig } from '../src/core/generation';
import type { LootTable } from '../src/core/loot';

function makeContext(): WikiEntityContext {
  const ore = createPresetProject('hull_wedge');
  ore.meta.blockId = 'iron_ore';
  ore.meta.name = 'Iron Ore';
  ore.meta.description = 'Common metal ore for building';
  ore.meta.rawType = 'mineral';
  ore.meta.category = '';
  ore.meta.mass = 2;
  ore.meta.durability = 8;
  ore.meta.powerToDrill = 2;
  ore.meta.ingredients = [];

  const items = new Map<string, ItemJSON>([
    ['cobalt_drill', { ID: 'cobalt_drill', Name: 'Cobalt Drill', Type: 'drill', Category: 'drills', Tier: 2, PowerUsage: 8, Range: 2.5, Damage: 12, MaxStack: 1 } as unknown as ItemJSON],
    ['iron_ingot', { ID: 'iron_ingot', Name: 'Iron Ingot', Type: 'item', Category: 'items', Description: 'Refined iron bar', MaxStack: 64 } as unknown as ItemJSON],
    ['iron_dust', { ID: 'iron_dust', Name: 'Iron Dust', Type: 'item', Category: 'items', MaxStack: 64 } as unknown as ItemJSON],
  ]);

  const mobs = new Map<string, MobJSON>([
    ['mineral_parasite', {
      ID: 'mineral_parasite',
      Name: 'Mineral Parasite',
      Behaviour: 'parasite',
      MaxHealth: 40,
      Damage: 8,
      MoveSpeed: 3.5,
      SightRange: 14,
      HearingRange: 10,
      AttackRange: 1.8,
      EdibleBlocks: ['iron_ore'],
    } as unknown as MobJSON],
  ]);

  const lootTables = new Map<string, LootTable>([
    ['mineral_parasite', [{ ID: 'iron_ore', Probability: 15, MinCount: 1, MaxCount: 2 }] as unknown as LootTable],
  ]);

  const asteroids = new Map<string, AsteroidConfig>([
    ['asteroid_icy', {
      Id: 'asteroid_icy',
      Name: 'Icy asteroid',
      Layers: [{ Name: 'Core', FillBlockID: 'dense_ice_rock', Ratio: 50, Veins: [{ BlockId: 'iron_ore', SpawnChance: 2000, MinVeinSize: 2, MaxVeinSize: 5 }] }],
      Mobs: [{ Mob: 'mineral_parasite', Chance: 50, MaxPerEntity: 2 }],
    } as unknown as AsteroidConfig],
  ]);

  return {
    modName: 'Default',
    modId: 'default',
    blocks: [ore],
    items,
    itemOrder: ['cobalt_drill', 'iron_ingot', 'iron_dust'],
    mobs,
    blueprints: new Map([
      ['cobalt_drill', { Product: { Item: 'cobalt_drill', Quantity: 1 }, Ingredients: [{ Item: 'iron_ingot', Quantity: 4 }] }],
    ]),
    machineRecipes: new Map([
      ['furnace', { Type: 'furnace', Recipes: [{ DurationSec: 15.5, Ingredient: { Item: 'iron_ore', Quantity: 1 }, Product: { Item: 'iron_ingot', Quantity: 1 } }] }],
      ['crusher', { Type: 'crusher', Recipes: [{ DurationSec: 12.5, Ingredient: { Item: 'iron_ore', Quantity: 1 }, Product: { Item: 'iron_dust', Quantity: 2 } }] }],
    ]),
    categories: { Categories: [{ Id: 'drills', Name: 'Drills', Icon: 'cobalt_drill', Row: 2, Group: 'Items' }] },
    lootTables,
    asteroids,
  };
}

describe('MediaWiki Page & Special:Import XML Generator (Blocks, Items, Mobs)', () => {
  it('formats canonical Spacebox Wiki image filenames', () => {
    expect(wikiImageFilename('Iron Ore')).toBe('Iron_ore.png');
    expect(wikiImageFilename('Heavy Rock')).toBe('Heavy_rock.png');
    expect(wikiImageFilename('DNA Reconstructor')).toBe('Dna_reconstructor.png');
  });

  it('generates exact BlockInfobox wikitext with numeric Mass/Power, drill tier, spawns, mob drops, smelting & crushing', () => {
    const ctx = makeContext();
    const out = generateBlockWiki(ctx, ctx.blocks[0]!);
    expect(out.title).toBe('Iron Ore');
    expect(out.imageFilename).toBe('Iron_ore.png');
    expect(out.wikitext).toContain('{{BlockInfobox');
    expect(out.wikitext).toContain('| image = Iron_ore.png');
    expect(out.wikitext).toContain('| Mass = 2\n');
    expect(out.wikitext).toContain('| Power = 2\n');
    expect(out.wikitext).toContain('[[Cobalt Drill]]');
    expect(out.wikitext).toContain("'''Icy asteroid'''");
    expect(out.wikitext).toContain("=== Mob Drops ===");
    expect(out.wikitext).toContain("A '''Mineral Parasite''' has a 15% chance to drop 1-2 Iron Ore on death.");
    expect(out.wikitext).toContain('1x Iron Ore -> 1x [[Iron Ingot]] (15.5s)');
    expect(out.wikitext).toContain('1x Iron Ore -> 2x [[Iron Dust]] (12.5s)');
    expect(out.wikitext).toContain('[[Category:Blocks]]');
  });

  it('generates ItemInfobox and MobInfobox wikitext with full recipes, stats, spawns, and drops', () => {
    const ctx = makeContext();
    const drill = generateItemWiki(ctx, 'cobalt_drill', ctx.items.get('cobalt_drill')!);
    expect(drill.wikitext).toContain('{{ItemInfobox');
    expect(drill.wikitext).toContain('| Tier = 2');
    expect(drill.wikitext).toContain('4x [[Iron Ingot]]');
    expect(drill.wikitext).toContain('[[Category:Items]]');

    const ingot = generateItemWiki(ctx, 'iron_ingot', ctx.items.get('iron_ingot')!);
    expect(ingot.wikitext).toContain("'''Furnace:''' 1x [[Iron Ore]] -> 1x Iron Ingot");
    expect(ingot.wikitext).toContain('Used to craft [[Cobalt Drill]]');

    const mob = generateMobWiki(ctx, 'mineral_parasite', ctx.mobs.get('mineral_parasite')!);
    expect(mob.wikitext).toContain('{{MobInfobox');
    expect(mob.wikitext).toContain('| Health = 40');
    expect(mob.wikitext).toContain("'''Sight range:''' 14 blocks");
    expect(mob.wikitext).toContain("'''Icy asteroid''': 50% chance");
    expect(mob.wikitext).toContain('[[Iron Ore]]: 15% chance (1-2).');
    expect(mob.wikitext).toContain('[[Category:Mobs]]');
  });

  it('generates overview index tables, escaped Special:Import XML, and full wiki zip file map', () => {
    const ctx = makeContext();
    expect(generateBlocksIndexWiki(ctx).wikitext).toContain('| [[Iron Ore]] || mineral || 2 || 2 || 8');
    expect(generateItemsIndexWiki(ctx).wikitext).toContain('| [[Cobalt Drill]] || drill');
    expect(generateMobsIndexWiki(ctx).wikitext).toContain('| [[Mineral Parasite]] || parasite || 40 || 8');

    const xml = buildMediaWikiImportXml([{ title: 'A & B', wikitext: '1 < 2 && "ok"' }], { siteName: 'Spacebox & Wiki' });
    expect(xml).toContain('<sitename>Spacebox &amp; Wiki</sitename>');
    expect(xml).toContain('<title>A &amp; B</title>');
    expect(xml).toContain('1 &lt; 2 &amp;&amp; &quot;ok&quot;');

    const files = buildWikiExportFiles(ctx);
    expect(files['index/Blocks_index.wikitext']).toBeDefined();
    expect(files['index/Items_index.wikitext']).toBeDefined();
    expect(files['index/Mobs_index.wikitext']).toBeDefined();
    expect(files['blocks/Iron_Ore.wikitext']).toBeDefined();
    expect(files['items/Cobalt_Drill.wikitext']).toBeDefined();
    expect(files['mobs/Mineral_Parasite.wikitext']).toBeDefined();
    expect(files['mediawiki_import.xml']).toBeDefined();
  });
});
