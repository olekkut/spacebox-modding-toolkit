import { describe, it, expect } from 'vitest';
import { decode as decodePng, encode as encodePng } from 'fast-png';
import {
  SPACEBOX_WIKI_LINKS,
  buildMediaWikiImportXml,
  buildWikiExportFiles,
  generateBlockWiki,
  generateBlocksIndexWiki,
  generateItemWiki,
  generateItemsIndexWiki,
  generateMobWiki,
  generateMobsIndexWiki,
  upscalePixelPngNearest,
  wikiImageFilename,
  wikiPageUrl,
  type WikiEntityContext,
} from '../src/core/wiki-export';
import { highlightJsonHtml, highlightWikitextHtml } from '../src/core/syntax-highlight';
import {
  BUILTIN_WIKI_PRESETS,
  DEFAULT_WIKI_ADDON_PREFS,
  createCustomWikiPreset,
  getActiveWikiPreset,
  getAllWikiPresets,
  isWikiAddonActiveForWorkspace,
  normalizeWikiImageSize,
} from '../src/core/wiki-prefs';
import { detectReleaseChannel } from '../src/core/brand';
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
    expect(out.wikitext).toContain('| Health = 8\n');
    expect(wikiPageUrl('Dense Ice Rock')).toBe('https://spacebox.miraheze.org/wiki/Dense_Ice_Rock');
    expect(wikiPageUrl('Mineral Parasite')).toBe('https://spacebox.miraheze.org/wiki/Mineral_Parasite');
    expect(SPACEBOX_WIKI_LINKS.templateBlockInfobox).toBe('https://spacebox.miraheze.org/wiki/Template:BlockInfobox');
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
    expect(files['templates/Template_BlockInfobox.wikitext']).toBeDefined();
    expect(files['templates/Template_ItemInfobox.wikitext']).toBeDefined();
    expect(files['templates/Template_MobInfobox.wikitext']).toBeDefined();
    expect(files['mediawiki_import.xml']).toBeDefined();
  });

  it('syntax-highlights JSON and MediaWiki wikitext cleanly without leaking raw HTML', () => {
    const jHtml = highlightJsonHtml('{\n  "ID": "iron_ore",\n  "Mass": 2,\n  "Glow": true\n}');
    expect(jHtml).toContain('class="hl-key"');
    expect(jHtml).toContain('class="hl-str"');
    expect(jHtml).toContain('class="hl-num"');
    expect(jHtml).toContain('class="hl-bool"');

    const wHtml = highlightWikitextHtml('{{BlockInfobox\n| Mass = 2\n}}\n== Usage ==\n* [[Iron Ingot]]\n[[Category:Blocks]]\n<infobox theme="spacebox-block">');
    expect(wHtml).toContain('class="hl-tpl"');
    expect(wHtml).toContain('class="hl-key"');
    expect(wHtml).toContain('class="hl-hdr"');
    expect(wHtml).toContain('class="hl-lnk"');
    expect(wHtml).toContain('class="hl-cat"');
    expect(wHtml).toContain('class="hl-tag"');
    expect(wHtml).not.toContain('<infobox theme="spacebox-block">');
  });

  it('supports configurable Wiki Add-on scope gating (All, GameSets Only, Mods Only) and custom parser presets', () => {
    expect(isWikiAddonActiveForWorkspace({ ...DEFAULT_WIKI_ADDON_PREFS, enabled: false }, 'empty')).toBe(false);
    expect(isWikiAddonActiveForWorkspace({ ...DEFAULT_WIKI_ADDON_PREFS, scope: 'all' }, 'empty')).toBe(true);
    expect(isWikiAddonActiveForWorkspace({ ...DEFAULT_WIKI_ADDON_PREFS, scope: 'all' }, 'default')).toBe(true);
    expect(isWikiAddonActiveForWorkspace({ ...DEFAULT_WIKI_ADDON_PREFS, scope: 'gamesets' }, 'empty')).toBe(true);
    expect(isWikiAddonActiveForWorkspace({ ...DEFAULT_WIKI_ADDON_PREFS, scope: 'gamesets' }, 'default')).toBe(false);
    expect(isWikiAddonActiveForWorkspace({ ...DEFAULT_WIKI_ADDON_PREFS, scope: 'mods' }, 'empty')).toBe(false);
    expect(isWikiAddonActiveForWorkspace({ ...DEFAULT_WIKI_ADDON_PREFS, scope: 'mods' }, 'default')).toBe(true);

    const custom = createCustomWikiPreset('My Mod Wiki', BUILTIN_WIKI_PRESETS[0]);
    custom.baseUrl = 'https://wiki.example.org/wiki';
    custom.blockTemplate = 'ModBlockBox';
    custom.itemTemplate = 'ModItemBox';
    custom.mobTemplate = 'ModMobBox';
    custom.imageSyntax = 'file-thumb';
    custom.includeSpecs = false;
    custom.includeUsage = false;
    custom.includeMobDrops = false;
    custom.blockCategory = 'Custom Blocks';
    custom.itemCategory = 'Custom Items';
    custom.mobCategory = 'Custom Mobs';

    const prefs = { ...DEFAULT_WIKI_ADDON_PREFS, activePresetId: custom.id, customPresets: [custom] };
    expect(getAllWikiPresets(prefs).length).toBe(BUILTIN_WIKI_PRESETS.length + 1);
    const active = getActiveWikiPreset(prefs);
    expect(active.id).toBe(custom.id);
    expect(wikiPageUrl('Iron Ore', active.baseUrl)).toBe('https://wiki.example.org/wiki/Iron_Ore');

    const ctx = { ...makeContext(), preset: active };
    const blk = generateBlockWiki(ctx, ctx.blocks[0]!);
    expect(blk.wikitext).toContain('{{ModBlockBox');
    expect(blk.wikitext).toContain('| image = [[File:Iron_ore.png|thumb]]');
    expect(blk.wikitext).not.toContain('== Specifications ==');
    expect(blk.wikitext).not.toContain('== Usage ==');
    expect(blk.wikitext).not.toContain('=== Mob Drops ===');
    expect(blk.wikitext).toContain('[[Category:Custom Blocks]]');

    const item = generateItemWiki(ctx, 'cobalt_drill', ctx.items.get('cobalt_drill')!);
    expect(item.wikitext).toContain('{{ModItemBox');
    expect(item.wikitext).toContain('| image = [[File:Cobalt_drill.png|thumb]]');
    expect(item.wikitext).toContain('[[Category:Custom Items]]');

    const mob = generateMobWiki(ctx, 'mineral_parasite', ctx.mobs.get('mineral_parasite')!);
    expect(mob.wikitext).toContain('{{ModMobBox');
    expect(mob.wikitext).toContain('| image = [[File:Mineral_parasite.png|thumb]]');
    expect(mob.wikitext).not.toContain('== Drops ==');
    expect(mob.wikitext).toContain('[[Category:Custom Mobs]]');
  });

  it('detects dev vs main release channels from hostname, query override, and build channel', () => {
    expect(detectReleaseChannel({ hostname: 'dev.spacebox-modding-toolkit.pages.dev', search: '', buildChannel: 'main' })).toBe('dev');
    expect(detectReleaseChannel({ hostname: 'olekkut.github.io', search: '', buildChannel: 'dev' })).toBe('main');
    expect(detectReleaseChannel({ hostname: 'olekkut.github.io', search: '?channel=dev', buildChannel: 'main' })).toBe('dev');
    expect(detectReleaseChannel({ hostname: 'dev.spacebox-modding-toolkit.pages.dev', search: '?channel=main', buildChannel: 'dev' })).toBe('main');
    expect(detectReleaseChannel({ hostname: 'localhost', search: '', buildChannel: 'dev' })).toBe('dev');
    expect(detectReleaseChannel({ hostname: 'localhost', search: '', buildChannel: 'main' })).toBe('main');
  });

  it('upscales tiny pixel-art item PNGs using exact integer nearest-neighbor replication with zero blurring', () => {
    expect(normalizeWikiImageSize(1024)).toBe(1024);
    expect(normalizeWikiImageSize(256)).toBe(256);
    expect(normalizeWikiImageSize(999)).toBe(512);

    // Build a 16x16 RGBA sprite with 2 distinct solid pixel colors + transparent background
    const src = new Uint8Array(16 * 16 * 4);
    // Pixel (0, 0) = magenta (210, 40, 200, 255)
    src[0] = 210; src[1] = 40; src[2] = 200; src[3] = 255;
    // Pixel (1, 0) = steel gray (120, 125, 130, 255)
    src[4] = 120; src[5] = 125; src[6] = 130; src[7] = 255;
    const rawPng = new Uint8Array(encodePng({ width: 16, height: 16, data: src, channels: 4, depth: 8 }));

    // Upscale to 512 -> exact 32x integer multiplier -> 512x512
    const up512 = upscalePixelPngNearest(rawPng, 512);
    const dec512 = decodePng(up512);
    expect(dec512.width).toBe(512);
    expect(dec512.height).toBe(512);
    // Check crisp boundary between (0,0) block [0..31] and (1,0) block [32..63] with zero color blending
    const pLeft = (31 * 512 + 31) * 4;
    const pRight = (0 * 512 + 32) * 4;
    const pEmpty = (32 * 512 + 0) * 4;
    expect(Array.from(dec512.data.slice(pLeft, pLeft + 4))).toEqual([210, 40, 200, 255]);
    expect(Array.from(dec512.data.slice(pRight, pRight + 4))).toEqual([120, 125, 130, 255]);
    expect(Array.from(dec512.data.slice(pEmpty, pEmpty + 4))).toEqual([0, 0, 0, 0]);

    // Upscale to 1024 -> exact 64x integer multiplier -> 1024x1024
    const dec1024 = decodePng(upscalePixelPngNearest(rawPng, 1024));
    expect(dec1024.width).toBe(1024);
    expect(dec1024.height).toBe(1024);

    // Non-square 24x16 sprite at 512 -> floor(512/24) = 21x -> 504x336
    const rectPng = new Uint8Array(encodePng({ width: 24, height: 16, data: new Uint8Array(24 * 16 * 4), channels: 4, depth: 8 }));
    const decRect = decodePng(upscalePixelPngNearest(rectPng, 512));
    expect(decRect.width).toBe(504);
    expect(decRect.height).toBe(336);
  });
});
