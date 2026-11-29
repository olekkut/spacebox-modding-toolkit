import { describe, it, expect } from 'vitest';
import { loadGameSet } from '../../../src/core/gameset';
import {
  MockFileSource,
  createDummyPng,
  calculateGameSetCounts,
  scanSoundCrossReferences,
  type BlockJSON,
  type ItemJSON,
  type ProjectileJSON,
  type MobJSON,
  type LootEntry,
} from '../helpers/fixtures';

/**
 * Builds a realistic, massive synthetic GameSet containing 90 blocks, 110 items,
 * 20 projectiles, recipes, loot tables, mobs, and audio references.
 */
function buildLargeSyntheticGameSet(): MockFileSource {
  const source = new MockFileSource();

  // Root configuration
  source.writeJson('config.json', {
    ModId: 'spacebox_large_universe',
    ModName: 'Spacebox Large Universe',
    Version: '1.5.0',
    Extends: 'empty',
    Author: 'Galactic Foundry',
    Description: 'Massive synthetic workload with full item and block catalogs',
    OxygenConsumeInterval: 10,
  });
  source.write('icon.png', createDummyPng(32, 32, [50, 100, 200, 255]));

  // Player & GameModes
  source.writeJson('Player/spawn_parameters.json', {
    GiveItemsOnStart: [
      { ID: 'drill_tier_1', Count: 1, PutIn: 'hand', SlotId: 0 },
      { ID: 'iron_ingot_0', Count: 16, PutIn: 'inventory', SlotId: -1 },
    ],
    SpawnSettings: {
      PreferredSpawnBiome: 'dense_core',
      MinDistanceFromCenter: 100,
      MaxDistanceFromCenter: 3000,
      HealthOnSpawn: 100,
    },
  });

  // 1. Generate 90 Blocks (Hull, Armor, Machines)
  const blockCategories = ['Hull', 'Armor', 'Machines'];
  const blockIds: string[] = [];
  const dummyTexPng = createDummyPng(16, 16, [120, 130, 140, 255]);

  for (let i = 0; i < 90; i++) {
    const cat = blockCategories[i % blockCategories.length]!;
    const id = `block_entity_${i}`;
    blockIds.push(id);

    const blockData: BlockJSON = {
      ID: id,
      Name: `Block Entity ${i}`,
      Category: cat,
      Type: i % 5 === 0 ? 'generator' : i % 7 === 0 ? 'storage' : 'block',
      Mass: 5 + (i % 20),
      Durability: 50 + (i % 150),
      PowerToDrill: 1 + (i % 5),
      Textures: {
        Active: { All: `${id}_tex` },
        Inactive: { All: `${id}_off` },
      },
      Sounds: {
        Place: 'Sounds/Blocks/place_metal.ogg',
        Destroy: 'Sounds/Blocks/destroy_metal.ogg',
      },
      Drop: i % 3 === 0 ? `item_drop_${i % 10}` : '$self',
      DropQuantity: 1,
    };

    source.writeJson(`Blocks/${cat}/${id}/${id}.json`, blockData);
    source.write(`Blocks/${cat}/${id}/${id}_tex.png`, dummyTexPng);
    source.write(`Blocks/${cat}/${id}/${id}_off.png`, dummyTexPng);

    // Add blueprints for half of the blocks
    if (i % 2 === 0) {
      source.writeJson(`Blocks/${cat}/${id}/blueprint.json`, {
        Product: { Item: id, Quantity: 1 },
        Ingredients: [{ Item: `item_craft_${i % 20}`, Quantity: 2 }],
      });
    }
  }
  source.writeJson('Blocks/order.json', blockIds);

  // 2. Generate 110 Items across 8 types
  const itemTypes: ItemJSON['Type'][] = [
    'item', 'weapon', 'drill', 'consumable', 'equipment', 'repair_tool', 'mob_spawner', 'picture'
  ];
  const dummySpritePng = createDummyPng(16, 16, [200, 150, 100, 255]);
  const itemOrderIds: string[] = [];

  for (let i = 0; i < 110; i++) {
    const id = `item_entity_${i}`;
    itemOrderIds.push(id);
    const type = itemTypes[i % itemTypes.length]!;

    const itemData: ItemJSON = {
      ID: id,
      Name: `Item Entity ${i}`,
      Type: type,
      Category: 'General',
      Sprite: `${id}_sprite`,
      MaxStack: 64,
      ModelDepth: 0.5,
    };

    if (type === 'weapon') {
      itemData.Projectile = `proj_bolt_${i % 20}`;
      itemData.ReloadTime = 0.5;
      itemData.ShotSound = 'Sounds/Weapons/laser_shot.ogg';
    } else if (type === 'drill') {
      itemData.Tier = 2;
      itemData.PowerUsage = 15;
    } else if (type === 'consumable') {
      itemData.HealAmount = 30;
      itemData.UseCooldown = 1.0;
    }

    source.writeJson(`Items/Catalog/${id}/${id}.json`, itemData);
    source.write(`Items/Catalog/${id}/${id}_sprite.png`, dummySpritePng);
  }
  source.writeJson('Items/order.json', itemOrderIds);

  // 3. Generate 20 Projectiles
  for (let i = 0; i < 20; i++) {
    const pId = `proj_bolt_${i}`;
    const projData: ProjectileJSON = {
      Speed: 20 + i,
      MaxTravelDistance: 100 + i * 10,
      Damage: 30 + i * 5,
      DamageBlocks: 40 + i * 5,
      Penetration: 20 + i * 4,
      Length: 1.5,
      Thickness: 0.25,
      Color: { r: 50, g: 150, b: 250 },
    };
    source.writeJson(`Projectiles/${pId}.json`, projData);
  }

  // 4. Generate Machine Recipes
  source.writeJson('Recipes/furnace.json', {
    Type: 'furnace',
    Recipes: Array.from({ length: 15 }, (_, i) => ({
      DurationSec: 5,
      Ingredient: { Item: `raw_ore_${i}`, Quantity: 1 },
      Product: { Item: `smelted_ingot_${i}`, Quantity: 1 },
    })),
  });

  source.writeJson('Recipes/crusher.json', {
    Type: 'crusher',
    Recipes: Array.from({ length: 15 }, (_, i) => ({
      DurationSec: 4,
      Ingredient: { Item: `chunk_rock_${i}`, Quantity: 1 },
      Product: { Item: `crushed_powder_${i}`, Quantity: 2 },
    })),
  });

  // 5. Generate 12 Mobs & 15 Loot Tables
  for (let i = 0; i < 15; i++) {
    const lootId = `loot_table_${i}`;
    const lootEntries: LootEntry[] = [
      { ID: `item_entity_${i}`, Probability: 90, MinCount: 1, MaxCount: 3 },
      { ID: `item_entity_${(i + 1) % 110}`, Probability: 50, MinCount: 1, MaxCount: 2 },
    ];
    source.writeJson(`Generation/Loot/${lootId}.json`, lootEntries);
  }

  for (let i = 0; i < 12; i++) {
    const mobId = `alien_mob_${i}`;
    const mobData: MobJSON = {
      Id: mobId,
      Name: `Alien Specimen ${i}`,
      Behaviour: 'parasite',
      Health: 50 + i * 10,
      MinDamage: 5 + i,
      MaxDamage: 12 + i * 2,
      Speed: 3.5,
      Loot: `loot_table_${i}`,
      Sounds: {
        Alert: 'Sounds/Mobs/mob_alert.ogg',
        Hurt: 'Sounds/Mobs/mob_hurt.ogg',
        Death: 'Sounds/Mobs/mob_death.ogg',
      },
    };
    source.writeJson(`Mobs/${mobId}.json`, mobData);
  }

  // 6. Audio Files
  const dummyAudio = new Uint8Array([79, 103, 103, 83, 0, 2, 0, 0]);
  source.write('Sounds/Blocks/place_metal.ogg', dummyAudio);
  source.write('Sounds/Blocks/destroy_metal.ogg', dummyAudio);
  source.write('Sounds/Weapons/laser_shot.ogg', dummyAudio);
  source.write('Sounds/Mobs/mob_alert.ogg', dummyAudio);
  source.write('Sounds/Mobs/mob_hurt.ogg', dummyAudio);
  source.write('Sounds/Mobs/mob_death.ogg', dummyAudio);

  return source;
}

describe('Tier 4: Default GameSet Full Workload Loading & Validation Benchmark', () => {
  it('Test 1: Full GameSet loading, cross-indexing, and entity count verification (85+ blocks, 100+ items, projectiles, mobs, recipes)', async () => {
    const source = buildLargeSyntheticGameSet();

    // 1. Load GameSet via core loader
    const loaded = await loadGameSet(source);
    expect(loaded.modId).toBe('spacebox_large_universe');
    expect(loaded.blocks.length).toBeGreaterThanOrEqual(85);
    expect(loaded.byId.size).toBeGreaterThanOrEqual(85);
    expect(loaded.categories).toContain('Hull');
    expect(loaded.categories).toContain('Armor');
    expect(loaded.categories).toContain('Machines');

    // 2. Validate Asset & Entity Counts
    const counts = await calculateGameSetCounts(source);
    expect(counts.blocks).toBe(90);
    expect(counts.items).toBe(110);
    expect(counts.projectiles).toBe(20);
    expect(counts.recipes).toBe(2); // 2 machine recipe catalogs
    expect(counts.blueprints).toBeGreaterThanOrEqual(45); // 45 block blueprints
    expect(counts.mobs).toBe(12);
    expect(counts.blockTextures).toBe(180); // 90 active + 90 inactive
    expect(counts.itemSprites).toBe(110);
    expect(counts.sounds).toBe(6);

    // 3. Validate every block in registry has valid metadata
    for (let i = 0; i < 90; i++) {
      const id = `${loaded.modId}:block_entity_${i}`;
      const block = loaded.byId.get(id);
      expect(block).toBeDefined();
      expect(block?.name).toBe(`Block Entity ${i}`);
      expect(block?.color).not.toBeNull();
      expect(block?.textures['All']).toBeDefined();
    }

    // 4. Cross-Reference AST Sound Validation
    const soundRefs = await scanSoundCrossReferences(source);
    expect(soundRefs.size).toBeGreaterThan(0);
    expect(soundRefs.has('blocks/place_metal')).toBe(true);
    expect(soundRefs.has('weapons/laser_shot')).toBe(true);
    expect(soundRefs.has('mobs/mob_death')).toBe(true);
  });

  it('Test 2: High-throughput benchmark: loads and cross-indexes full GameSet within 250ms limit', async () => {
    const source = buildLargeSyntheticGameSet();

    // Warm-up run
    await loadGameSet(source);

    // Timed Benchmark Execution
    const start = performance.now();
    const gameSet = await loadGameSet(source);
    const counts = await calculateGameSetCounts(source);
    const soundRefs = await scanSoundCrossReferences(source);
    const elapsedMs = performance.now() - start;

    expect(gameSet.blocks.length).toBe(90);
    expect(counts.items).toBe(110);
    expect(soundRefs.size).toBeGreaterThan(0);

    // Benchmark requirement: must execute under 250ms
    expect(elapsedMs).toBeLessThan(250);
  });
});
