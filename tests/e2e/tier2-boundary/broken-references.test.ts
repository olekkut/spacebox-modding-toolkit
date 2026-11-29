import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import type { FileSource } from '../../../src/core/gameset';
import {
  MockFileSource,
  createSyntheticGameSet,
  validateBlueprintJson,
  isVirtualItem,
  type BlueprintItem,
  type BlueprintJSON,
} from '../helpers/fixtures';

export interface BrokenReference {
  category:
    | 'projectile'
    | 'loot_table'
    | 'sound'
    | 'recipe_item'
    | 'disassembly_item'
    | 'asteroid_block'
    | 'asteroid_mob'
    | 'recipe_cycle';
  sourceFile: string;
  sourceEntityId?: string;
  field: string;
  targetId: string;
  message: string;
}

export interface GameSetReferenceAudit {
  valid: boolean;
  brokenReferences: BrokenReference[];
  knownBlocks: Set<string>;
  knownItems: Set<string>;
  knownProjectiles: Set<string>;
  knownLootTables: Set<string>;
  knownMobs: Set<string>;
  knownSounds: Set<string>;
}

/**
 * Case-insensitive property lookup helper.
 */
function prop<T = unknown>(obj: unknown, key: string): T | undefined {
  if (!obj || typeof obj !== 'object') return undefined;
  const lk = key.toLowerCase();
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k.toLowerCase() === lk) return v as T;
  }
  return undefined;
}

/**
 * Normalizes a sound file path to its canonical sound key.
 */
function normalizeSoundKey(path: string): string {
  let s = path.replace(/\\/g, '/').trim();
  s = s.replace(/\.(ogg|wav|mp3)$/i, '');
  if (s.toLowerCase().startsWith('sounds/')) {
    s = s.substring(7);
  }
  return s.toLowerCase();
}

/**
 * Detects circular dependency loops across recipes using Depth-First Search.
 * Maps: product -> list of required ingredient items.
 */
export function detectRecipeCycles(
  recipes: Array<{ product: string; ingredients: string[] }>
): string[][] {
  const adjList = new Map<string, Set<string>>();

  for (const r of recipes) {
    if (!adjList.has(r.product)) {
      adjList.set(r.product, new Set());
    }
    for (const ing of r.ingredients) {
      if (!isVirtualItem(ing)) {
        adjList.get(r.product)!.add(ing);
      }
    }
  }

  const cycles: string[][] = [];
  const visited = new Set<string>();
  const recursionStack = new Set<string>();
  const currentPath: string[] = [];

  function dfs(node: string) {
    visited.add(node);
    recursionStack.add(node);
    currentPath.push(node);

    const neighbors = adjList.get(node) ?? new Set();
    for (const neighbor of neighbors) {
      if (!visited.has(neighbor)) {
        dfs(neighbor);
      } else if (recursionStack.has(neighbor)) {
        // Cycle detected: extract the cycle slice
        const cycleStartIndex = currentPath.indexOf(neighbor);
        if (cycleStartIndex !== -1) {
          const cycle = currentPath.slice(cycleStartIndex).concat(neighbor);
          cycles.push(cycle);
        }
      }
    }

    currentPath.pop();
    recursionStack.delete(node);
  }

  for (const node of adjList.keys()) {
    if (!visited.has(node)) {
      dfs(node);
    }
  }

  return cycles;
}

/**
 * Performs a comprehensive opaque-box cross-reference audit across an entire GameSet FileSource.
 */
export async function auditGameSetCrossReferences(source: FileSource): Promise<GameSetReferenceAudit> {
  const rawList = await source.list();
  const files = rawList.map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''));

  const knownBlocks = new Set<string>();
  const knownItems = new Set<string>();
  const knownProjectiles = new Set<string>();
  const knownLootTables = new Set<string>();
  const knownMobs = new Set<string>();
  const knownSounds = new Set<string>();

  const dec = new TextDecoder();

  // Helper to safely read and parse JSON from FileSource
  const readParsedJson = async (path: string): Promise<Record<string, unknown> | null> => {
    try {
      const data = await source.read(path);
      const text = dec.decode(data);
      return parseLooseJson(text) as Record<string, unknown>;
    } catch {
      return null;
    }
  };

  // 1. Index all defined entities
  for (const f of files) {
    const parts = f.split('/');
    const fileName = parts[parts.length - 1]!;
    const lowerName = fileName.toLowerCase();

    // 1.1 Blocks
    if (f.startsWith('Blocks/') && lowerName.endsWith('.json')) {
      if (lowerName !== 'order.json' && lowerName !== 'blueprint.json' && lowerName !== 'recipes.json' && !lowerName.startsWith('_')) {
        const folder = parts[parts.length - 2]!;
        const json = await readParsedJson(f);
        const id = (prop<string>(json, 'ID') ?? folder).trim();
        knownBlocks.add(id);
        knownBlocks.add(folder);
      }
    }

    // 1.2 Items
    else if (f.startsWith('Items/') && lowerName.endsWith('.json')) {
      if (lowerName !== 'order.json' && lowerName !== 'blueprint.json' && !lowerName.startsWith('_')) {
        const folder = parts[parts.length - 2]!;
        const json = await readParsedJson(f);
        const id = (prop<string>(json, 'ID') ?? folder).trim();
        knownItems.add(id);
        knownItems.add(folder);
      }
    }

    // 1.3 Projectiles
    else if (f.startsWith('Projectiles/') && lowerName.endsWith('.json')) {
      const projId = fileName.replace(/\.json$/i, '');
      knownProjectiles.add(projId);
    }

    // 1.4 Loot Tables
    else if (f.startsWith('Generation/Loot/') && lowerName.endsWith('.json')) {
      const lootId = fileName.replace(/\.json$/i, '');
      knownLootTables.add(lootId);
    }

    // 1.5 Mobs
    else if (f.startsWith('Mobs/') && lowerName.endsWith('.json')) {
      const mobIdFromFileName = fileName.replace(/\.json$/i, '');
      const json = await readParsedJson(f);
      const mobId = (prop<string>(json, 'Id') ?? mobIdFromFileName).trim();
      knownMobs.add(mobId);
      knownMobs.add(mobIdFromFileName);
    }

    // 1.6 Audio / Sounds
    else if (f.startsWith('Sounds/') && /\.(ogg|wav|mp3)$/i.test(fileName)) {
      const fullKey = normalizeSoundKey(f);
      knownSounds.add(fullKey);
      const baseKey = normalizeSoundKey(fileName);
      knownSounds.add(baseKey);
    }
  }

  const brokenReferences: BrokenReference[] = [];
  const knownItemsAndBlocks = new Set([...knownItems, ...knownBlocks]);
  const recipePairs: Array<{ product: string; ingredients: string[] }> = [];

  // 2. Audit Cross References
  for (const f of files) {
    const parts = f.split('/');
    const fileName = parts[parts.length - 1]!;
    const lowerName = fileName.toLowerCase();

    // 2.1 Audit Weapons & Items
    if (f.startsWith('Items/') && lowerName.endsWith('.json') && lowerName !== 'order.json' && lowerName !== 'blueprint.json') {
      const json = await readParsedJson(f);
      if (!json) continue;
      const itemId = prop<string>(json, 'ID') ?? parts[parts.length - 2]!;
      const itemType = prop<string>(json, 'Type');

      if (itemType === 'weapon') {
        const projId = prop<string>(json, 'Projectile');
        if (projId && projId.trim() !== '' && !knownProjectiles.has(projId)) {
          brokenReferences.push({
            category: 'projectile',
            sourceFile: f,
            sourceEntityId: itemId,
            field: 'Projectile',
            targetId: projId,
            message: `Weapon item '${itemId}' references non-existent projectile ID '${projId}'`,
          });
        }
      }
    }

    // 2.2 Audit Cannon Blocks
    if (f.startsWith('Blocks/') && lowerName.endsWith('.json') && lowerName !== 'order.json' && lowerName !== 'blueprint.json' && lowerName !== 'recipes.json') {
      const json = await readParsedJson(f);
      if (!json) continue;
      const blockId = prop<string>(json, 'ID') ?? parts[parts.length - 2]!;
      const cannon = prop<Record<string, unknown>>(json, 'Cannon');
      if (cannon) {
        const projId = prop<string>(cannon, 'Projectile');
        if (projId && projId.trim() !== '' && !knownProjectiles.has(projId)) {
          brokenReferences.push({
            category: 'projectile',
            sourceFile: f,
            sourceEntityId: blockId,
            field: 'Cannon.Projectile',
            targetId: projId,
            message: `Cannon block '${blockId}' references non-existent projectile ID '${projId}'`,
          });
        }
      }
    }

    // 2.3 Audit Mobs (Loot tables and Sounds)
    if (f.startsWith('Mobs/') && lowerName.endsWith('.json')) {
      const json = await readParsedJson(f);
      if (!json) continue;
      const mobId = prop<string>(json, 'Id') ?? fileName.replace(/\.json$/i, '');

      // Loot reference
      const lootTable = prop<string>(json, 'Loot');
      if (lootTable && lootTable.trim() !== '' && !knownLootTables.has(lootTable)) {
        brokenReferences.push({
          category: 'loot_table',
          sourceFile: f,
          sourceEntityId: mobId,
          field: 'Loot',
          targetId: lootTable,
          message: `Mob '${mobId}' references non-existent loot table ID '${lootTable}'`,
        });
      }

      // Sound references
      const sounds = prop<Record<string, unknown>>(json, 'Sounds');
      if (sounds) {
        const soundKeys = ['Idle', 'Alert', 'Bite', 'Hurt', 'Death', 'Eat'];
        for (const sk of soundKeys) {
          const soundVal = prop<string>(sounds, sk);
          if (soundVal && typeof soundVal === 'string' && soundVal.trim() !== '') {
            const norm = normalizeSoundKey(soundVal);
            const base = norm.split('/').pop()!;
            if (!knownSounds.has(norm) && !knownSounds.has(base)) {
              brokenReferences.push({
                category: 'sound',
                sourceFile: f,
                sourceEntityId: mobId,
                field: `Sounds.${sk}`,
                targetId: soundVal,
                message: `Mob '${mobId}' references missing sound file '${soundVal}'`,
              });
            }
          }
        }
      }
    }

    // 2.4 Audit Crafting Blueprints
    if (lowerName === 'blueprint.json' || (f.startsWith('Crafting/') && lowerName.endsWith('.json') && lowerName !== 'categories.json')) {
      const json = await readParsedJson(f);
      if (json) {
        const prod = prop<Record<string, unknown>>(json, 'Product');
        const prodItem = prop<string>(prod, 'Item');
        const ingredients = prop<Array<Record<string, unknown>>>(json, 'Ingredients') ?? [];

        if (prodItem && prodItem.trim() !== '') {
          if (!knownItemsAndBlocks.has(prodItem) && !isVirtualItem(prodItem)) {
            brokenReferences.push({
              category: 'recipe_item',
              sourceFile: f,
              field: 'Product.Item',
              targetId: prodItem,
              message: `Blueprint in '${f}' produces non-existent item or block ID '${prodItem}'`,
            });
          }
        }

        const ingList: string[] = [];
        for (let i = 0; i < ingredients.length; i++) {
          const ing = ingredients[i]!;
          const ingItem = prop<string>(ing, 'Item');
          if (ingItem && ingItem.trim() !== '') {
            ingList.push(ingItem);
            if (!knownItemsAndBlocks.has(ingItem) && !isVirtualItem(ingItem)) {
              brokenReferences.push({
                category: 'recipe_item',
                sourceFile: f,
                field: `Ingredients[${i}].Item`,
                targetId: ingItem,
                message: `Blueprint in '${f}' requires non-existent ingredient item or block ID '${ingItem}'`,
              });
            }
          }
        }

        if (prodItem) {
          recipePairs.push({ product: prodItem, ingredients: ingList });
        }
      }
    }

    // 2.5 Audit Machine Recipes (Recipes/*.json)
    if (f.startsWith('Recipes/') && lowerName.endsWith('.json')) {
      const json = await readParsedJson(f);
      if (json) {
        const recipesList = prop<Array<Record<string, unknown>>>(json, 'Recipes') ?? [];
        recipesList.forEach((r, idx) => {
          const ing = prop<Record<string, unknown>>(r, 'Ingredient');
          const ingItem = prop<string>(ing, 'Item');
          if (ingItem && !knownItemsAndBlocks.has(ingItem) && !isVirtualItem(ingItem)) {
            brokenReferences.push({
              category: 'recipe_item',
              sourceFile: f,
              field: `Recipes[${idx}].Ingredient.Item`,
              targetId: ingItem,
              message: `Machine recipe in '${f}' requires non-existent ingredient '${ingItem}'`,
            });
          }

          const prod = prop<Record<string, unknown>>(r, 'Product');
          const prodItem = prop<string>(prod, 'Item');
          if (prodItem && !knownItemsAndBlocks.has(prodItem) && !isVirtualItem(prodItem)) {
            brokenReferences.push({
              category: 'recipe_item',
              sourceFile: f,
              field: `Recipes[${idx}].Product.Item`,
              targetId: prodItem,
              message: `Machine recipe in '${f}' produces non-existent product '${prodItem}'`,
            });
          }

          if (prodItem && ingItem) {
            recipePairs.push({ product: prodItem, ingredients: [ingItem] });
          }
        });
      }
    }

    // 2.6 Audit Disassembly Rules (disassembly.json)
    if (lowerName === 'disassembly.json') {
      const json = await readParsedJson(f);
      if (json) {
        const itemsList = prop<Array<Record<string, unknown>>>(json, 'Items') ?? [];
        itemsList.forEach((rule, idx) => {
          const ruleItem = prop<string>(rule, 'Item');
          if (ruleItem && !knownItemsAndBlocks.has(ruleItem)) {
            brokenReferences.push({
              category: 'disassembly_item',
              sourceFile: f,
              field: `Items[${idx}].Item`,
              targetId: ruleItem,
              message: `Disassembly rule in '${f}' references unknown item or block ID '${ruleItem}'`,
            });
          }

          const customProducts = prop<Array<Record<string, unknown>>>(rule, 'Products') ?? [];
          customProducts.forEach((cp, cpIdx) => {
            const cpItem = prop<string>(cp, 'Item');
            if (cpItem && !knownItemsAndBlocks.has(cpItem) && !isVirtualItem(cpItem)) {
              brokenReferences.push({
                category: 'disassembly_item',
                sourceFile: f,
                field: `Items[${idx}].Products[${cpIdx}].Item`,
                targetId: cpItem,
                message: `Disassembly rule in '${f}' outputs non-existent product ID '${cpItem}'`,
              });
            }
          });
        });
      }
    }

    // 2.7 Audit Asteroid Definitions (Generation/Asteroids/*.json)
    if (f.startsWith('Generation/Asteroids/') && lowerName.endsWith('.json')) {
      const json = await readParsedJson(f);
      if (json) {
        const asteroidId = prop<string>(json, 'Id') ?? fileName.replace(/\.json$/i, '');
        const layers = prop<Array<Record<string, unknown>>>(json, 'Layers') ?? [];

        layers.forEach((layer, lIdx) => {
          const fillBlock = prop<string>(layer, 'FillBlockID');
          if (fillBlock && !knownBlocks.has(fillBlock)) {
            brokenReferences.push({
              category: 'asteroid_block',
              sourceFile: f,
              sourceEntityId: asteroidId,
              field: `Layers[${lIdx}].FillBlockID`,
              targetId: fillBlock,
              message: `Asteroid '${asteroidId}' layer '${prop<string>(layer, 'Name') ?? lIdx}' references non-existent fill block '${fillBlock}'`,
            });
          }

          const veins = prop<Array<Record<string, unknown>>>(layer, 'Veins') ?? [];
          veins.forEach((vein, vIdx) => {
            const veinBlock = prop<string>(vein, 'BlockId');
            if (veinBlock && !knownBlocks.has(veinBlock)) {
              brokenReferences.push({
                category: 'asteroid_block',
                sourceFile: f,
                sourceEntityId: asteroidId,
                field: `Layers[${lIdx}].Veins[${vIdx}].BlockId`,
                targetId: veinBlock,
                message: `Asteroid '${asteroidId}' vein references non-existent ore block '${veinBlock}'`,
              });
            }
          });
        });

        const mobs = prop<Array<Record<string, unknown>>>(json, 'Mobs') ?? [];
        mobs.forEach((mRule, mIdx) => {
          const mobId = prop<string>(mRule, 'Mob');
          if (mobId && !knownMobs.has(mobId)) {
            brokenReferences.push({
              category: 'asteroid_mob',
              sourceFile: f,
              sourceEntityId: asteroidId,
              field: `Mobs[${mIdx}].Mob`,
              targetId: mobId,
              message: `Asteroid '${asteroidId}' mob spawn references non-existent mob ID '${mobId}'`,
            });
          }
        });
      }
    }
  }

  // 2.8 Check for Circular Blueprint / Recipe Loops
  const cycles = detectRecipeCycles(recipePairs);
  for (const cycle of cycles) {
    brokenReferences.push({
      category: 'recipe_cycle',
      sourceFile: 'Recipes/Blueprints',
      field: 'DependencyGraph',
      targetId: cycle.join(' -> '),
      message: `Circular recipe dependency loop detected: ${cycle.join(' -> ')}`,
    });
  }

  return {
    valid: brokenReferences.length === 0,
    brokenReferences,
    knownBlocks,
    knownItems,
    knownProjectiles,
    knownLootTables,
    knownMobs,
    knownSounds,
  };
}

describe('Tier 2: Broken Reference Detection & Integrity', () => {
  // ==========================================================================
  // Test 1: Weapon item referencing non-existent projectile ID
  // ==========================================================================
  describe('Test 1: Weapon item referencing non-existent projectile ID', () => {
    it('detects and reports broken reference when a weapon item references a missing projectile ID', async () => {
      const source = createSyntheticGameSet();

      // Invalidate the weapon: make it reference 'hyper_antimatter_slug' (which does NOT exist in Projectiles/)
      source.writeJson('Items/Weapons/sniper_rifle/sniper_rifle.json', {
        ID: 'sniper_rifle',
        Name: 'Heavy Sniper Rifle',
        Type: 'weapon',
        Category: 'Weapons',
        Projectile: 'hyper_antimatter_slug', // BROKEN: projectile does not exist
        ReloadTime: 1.5,
      });

      const audit = await auditGameSetCrossReferences(source);
      expect(audit.valid).toBe(false);

      const brokenProj = audit.brokenReferences.filter((r) => r.category === 'projectile');
      expect(brokenProj.length).toBeGreaterThanOrEqual(1);

      const targetRef = brokenProj.find((r) => r.targetId === 'hyper_antimatter_slug');
      expect(targetRef).toBeDefined();
      expect(targetRef?.field).toBe('Projectile');
      expect(targetRef?.sourceEntityId).toBe('sniper_rifle');
      expect(targetRef?.message).toContain('hyper_antimatter_slug');
    });

    it('detects broken projectile reference on cannon blocks', async () => {
      const source = createSyntheticGameSet();

      // Add a cannon block referencing a non-existent projectile
      source.writeJson('Blocks/Weapons/flak_cannon/flak_cannon.json', {
        ID: 'flak_cannon',
        Name: 'Flak Cannon',
        Type: 'block',
        Cannon: {
          Projectile: 'missing_flak_shell', // BROKEN
          ReloadTime: 0.5,
        },
      });

      const audit = await auditGameSetCrossReferences(source);
      const cannonBroken = audit.brokenReferences.find(
        (r) => r.category === 'projectile' && r.sourceEntityId === 'flak_cannon'
      );
      expect(cannonBroken).toBeDefined();
      expect(cannonBroken?.targetId).toBe('missing_flak_shell');
      expect(cannonBroken?.field).toBe('Cannon.Projectile');
    });

    it('passes cleanly when weapon references an existing projectile', async () => {
      const source = createSyntheticGameSet({
        projectileId: 'plasma_bolt',
      });

      // Weapon references the valid existing plasma_bolt
      source.writeJson('Items/Weapons/plasma_gun/plasma_gun.json', {
        ID: 'plasma_gun',
        Name: 'Plasma Gun',
        Type: 'weapon',
        Category: 'Weapons',
        Projectile: 'plasma_bolt', // VALID
        ReloadTime: 0.3,
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenProj = audit.brokenReferences.filter((r) => r.category === 'projectile');
      expect(brokenProj).toHaveLength(0);
    });
  });

  // ==========================================================================
  // Test 2: Mob referencing non-existent loot table ID or missing sound file
  // ==========================================================================
  describe('Test 2: Mob referencing non-existent loot table ID or missing sound file', () => {
    it('detects broken loot table reference when a mob references a non-existent loot drop table', async () => {
      const source = createSyntheticGameSet();

      // Mob references a non-existent loot table
      source.writeJson('Mobs/space_wasp.json', {
        Id: 'space_wasp',
        Name: 'Space Wasp',
        Health: 25,
        Loot: 'missing_wasp_loot', // BROKEN: does not exist in Generation/Loot/
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenLoot = audit.brokenReferences.find(
        (r) => r.category === 'loot_table' && r.sourceEntityId === 'space_wasp'
      );

      expect(brokenLoot).toBeDefined();
      expect(brokenLoot?.targetId).toBe('missing_wasp_loot');
      expect(brokenLoot?.field).toBe('Loot');
      expect(brokenLoot?.message).toContain('missing_wasp_loot');
    });

    it('detects missing audio references when mob sound mappings point to non-existent sound files', async () => {
      const source = createSyntheticGameSet();

      source.writeJson('Mobs/shadow_stalker.json', {
        Id: 'shadow_stalker',
        Name: 'Shadow Stalker',
        Health: 60,
        Sounds: {
          Idle: 'mobs/stalker_whisper', // BROKEN: file not in Sounds/
          Bite: 'mobs/stalker_snap.ogg', // BROKEN: file not in Sounds/
        },
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenSounds = audit.brokenReferences.filter(
        (r) => r.category === 'sound' && r.sourceEntityId === 'shadow_stalker'
      );

      expect(brokenSounds.length).toBeGreaterThanOrEqual(2);
      expect(brokenSounds.some((r) => r.targetId === 'mobs/stalker_whisper')).toBe(true);
      expect(brokenSounds.some((r) => r.targetId === 'mobs/stalker_snap.ogg')).toBe(true);
    });

    it('passes cleanly when mob references an existing loot table and valid audio files', async () => {
      const source = createSyntheticGameSet();

      // Write valid loot table
      source.writeJson('Generation/Loot/crawler_loot.json', [
        { ID: 'scrap_metal', Probability: 80, MinCount: 1, MaxCount: 3 },
      ]);

      // Write valid sound file
      source.write('Sounds/Mobs/crawler_hiss.ogg', new Uint8Array([79, 103, 103, 83, 0, 2]));

      source.writeJson('Mobs/crawler_valid.json', {
        Id: 'crawler_valid',
        Name: 'Valid Crawler',
        Health: 30,
        Loot: 'crawler_loot', // VALID
        Sounds: {
          Idle: 'mobs/crawler_hiss', // VALID
        },
      });

      const audit = await auditGameSetCrossReferences(source);
      const mobIssues = audit.brokenReferences.filter(
        (r) => r.sourceEntityId === 'crawler_valid' && (r.category === 'loot_table' || r.category === 'sound')
      );
      expect(mobIssues).toHaveLength(0);
    });
  });

  // ==========================================================================
  // Test 3: Recipe product/ingredient referencing non-existent block or item ID
  // ==========================================================================
  describe('Test 3: Recipe product/ingredient referencing non-existent block or item ID', () => {
    it('detects broken recipe reference when blueprint ingredient references a non-existent item or block ID', async () => {
      const source = createSyntheticGameSet();

      // Blueprint requires a non-existent material
      source.writeJson('Crafting/unobtainium_hull_bp.json', {
        Product: { Item: 'hull_iron', Quantity: 1 },
        Ingredients: [
          { Item: 'unobtainium_ore', Quantity: 2 }, // BROKEN: neither item nor block
        ],
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenIng = audit.brokenReferences.find(
        (r) => r.category === 'recipe_item' && r.targetId === 'unobtainium_ore'
      );

      expect(brokenIng).toBeDefined();
      expect(brokenIng?.field).toContain('Ingredients');
      expect(brokenIng?.message).toContain('unobtainium_ore');
    });

    it('detects broken recipe reference when blueprint produces a non-existent item or block ID', async () => {
      const source = createSyntheticGameSet();

      // Blueprint produces a non-existent block
      source.writeJson('Crafting/dark_matter_core_bp.json', {
        Product: { Item: 'dark_matter_core', Quantity: 1 }, // BROKEN: not in Items or Blocks
        Ingredients: [{ Item: 'iron_plate', Quantity: 4 }],
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenProd = audit.brokenReferences.find(
        (r) => r.category === 'recipe_item' && r.targetId === 'dark_matter_core'
      );

      expect(brokenProd).toBeDefined();
      expect(brokenProd?.field).toBe('Product.Item');
      expect(brokenProd?.message).toContain('dark_matter_core');
    });

    it('detects broken references in machine recipes (Recipes/furnace.json)', async () => {
      const source = createSyntheticGameSet();

      source.writeJson('Recipes/crusher.json', {
        Type: 'crusher',
        Recipes: [
          {
            DurationSec: 4.0,
            Ingredient: { Item: 'alien_rubble', Quantity: 1 }, // BROKEN
            Product: { Item: 'iron_plate', Quantity: 2 },
          },
        ],
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenMachineRec = audit.brokenReferences.find(
        (r) => r.category === 'recipe_item' && r.targetId === 'alien_rubble'
      );

      expect(brokenMachineRec).toBeDefined();
      expect(brokenMachineRec?.sourceFile).toBe('Recipes/crusher.json');
    });

    it('treats virtual ingredients ($health, $power) as valid without flagging them as broken references', async () => {
      const source = createSyntheticGameSet();

      // Virtual blueprint requiring player power to craft
      source.writeJson('Crafting/energy_repair_bp.json', {
        Product: { Item: 'iron_plate', Quantity: 1 },
        Ingredients: [
          { Item: '$power', Quantity: 50 }, // VALID virtual item
          { Item: '$health', Quantity: 10 }, // VALID virtual item
        ],
      });

      const audit = await auditGameSetCrossReferences(source);
      const virtualIssues = audit.brokenReferences.filter(
        (r) => r.sourceFile === 'Crafting/energy_repair_bp.json'
      );
      expect(virtualIssues).toHaveLength(0);
    });
  });

  // ==========================================================================
  // Test 4: Disassembly rule referencing unknown item ID or circular blueprint loops
  // ==========================================================================
  describe('Test 4: Disassembly rule referencing unknown item ID or circular blueprint loops', () => {
    it('detects broken reference when disassembly rule specifies an unknown item or block ID', async () => {
      const source = createSyntheticGameSet();

      source.writeJson('disassembly.json', {
        DefaultReturnPercent: 50,
        DefaultDurationSec: 10,
        Items: [
          {
            Item: 'ghost_nanite_core', // BROKEN: unknown entity
            ReturnPercent: 75,
          },
        ],
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenDisassembly = audit.brokenReferences.find(
        (r) => r.category === 'disassembly_item' && r.targetId === 'ghost_nanite_core'
      );

      expect(brokenDisassembly).toBeDefined();
      expect(brokenDisassembly?.sourceFile).toBe('disassembly.json');
      expect(brokenDisassembly?.message).toContain('ghost_nanite_core');
    });

    it('detects direct self-referential blueprint loops (Product.Item === Ingredient.Item)', () => {
      const selfLoopBp: BlueprintJSON = {
        Product: { Item: 'iron_plate', Quantity: 1 },
        Ingredients: [
          { Item: 'iron_plate', Quantity: 2 }, // DIRECT LOOP
        ],
      };

      const result = validateBlueprintJson(selfLoopBp);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('Self-referential recipe loop detected'))).toBe(true);
    });

    it('detects indirect/transitive circular blueprint loops (A -> B -> C -> A)', async () => {
      // Setup cyclic recipes:
      // Recipe 1: alloy_alpha requires alloy_beta
      // Recipe 2: alloy_beta requires alloy_gamma
      // Recipe 3: alloy_gamma requires alloy_alpha
      const cyclicRecipes = [
        { product: 'alloy_alpha', ingredients: ['alloy_beta'] },
        { product: 'alloy_beta', ingredients: ['alloy_gamma'] },
        { product: 'alloy_gamma', ingredients: ['alloy_alpha'] },
      ];

      const detectedCycles = detectRecipeCycles(cyclicRecipes);
      expect(detectedCycles.length).toBeGreaterThanOrEqual(1);

      const cycleStr = detectedCycles[0]!.join(' -> ');
      expect(cycleStr).toContain('alloy_alpha');
      expect(cycleStr).toContain('alloy_beta');
      expect(cycleStr).toContain('alloy_gamma');

      // Verify integration with full cross-reference audit
      const source = createSyntheticGameSet();
      // Add items
      source.writeJson('Items/Materials/alloy_alpha/alloy_alpha.json', { ID: 'alloy_alpha', Type: 'item' });
      source.writeJson('Items/Materials/alloy_beta/alloy_beta.json', { ID: 'alloy_beta', Type: 'item' });
      source.writeJson('Items/Materials/alloy_gamma/alloy_gamma.json', { ID: 'alloy_gamma', Type: 'item' });

      source.writeJson('Crafting/bp_alpha.json', {
        Product: { Item: 'alloy_alpha', Quantity: 1 },
        Ingredients: [{ Item: 'alloy_beta', Quantity: 1 }],
      });
      source.writeJson('Crafting/bp_beta.json', {
        Product: { Item: 'alloy_beta', Quantity: 1 },
        Ingredients: [{ Item: 'alloy_gamma', Quantity: 1 }],
      });
      source.writeJson('Crafting/bp_gamma.json', {
        Product: { Item: 'alloy_gamma', Quantity: 1 },
        Ingredients: [{ Item: 'alloy_alpha', Quantity: 1 }],
      });

      const audit = await auditGameSetCrossReferences(source);
      const cycleRef = audit.brokenReferences.find((r) => r.category === 'recipe_cycle');
      expect(cycleRef).toBeDefined();
      expect(cycleRef?.message).toContain('Circular recipe dependency loop detected');
    });

    it('passes linear non-cyclic recipes without flagging false cycles', () => {
      // Linear chain: raw_ore -> ingot -> plate -> hull_block
      const linearRecipes = [
        { product: 'iron_ingot', ingredients: ['iron_ore'] },
        { product: 'iron_plate', ingredients: ['iron_ingot'] },
        { product: 'hull_iron', ingredients: ['iron_plate'] },
      ];

      const detected = detectRecipeCycles(linearRecipes);
      expect(detected).toHaveLength(0);
    });
  });

  // ==========================================================================
  // Test 5: Asteroid layer / vein referencing non-existent block ID
  // ==========================================================================
  describe('Test 5: Asteroid layer / vein referencing non-existent block ID', () => {
    it('detects broken reference when asteroid layer FillBlockID points to a missing block', async () => {
      const source = createSyntheticGameSet();

      source.writeJson('Generation/Asteroids/crystal_asteroid.json', {
        Id: 'crystal_asteroid',
        Name: 'Crystal Asteroid',
        MinRadius: 20,
        MaxRadius: 60,
        Layers: [
          {
            Name: 'Mantle',
            FillBlockID: 'non_existent_mantle_rock', // BROKEN
            Ratio: 1.0,
          },
        ],
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenFill = audit.brokenReferences.find(
        (r) => r.category === 'asteroid_block' && r.targetId === 'non_existent_mantle_rock'
      );

      expect(brokenFill).toBeDefined();
      expect(brokenFill?.sourceEntityId).toBe('crystal_asteroid');
      expect(brokenFill?.field).toContain('FillBlockID');
    });

    it('detects broken reference when asteroid vein BlockId points to a missing ore block', async () => {
      const source = createSyntheticGameSet();

      source.writeJson('Generation/Asteroids/ore_asteroid.json', {
        Id: 'ore_asteroid',
        Name: 'Rich Ore Asteroid',
        MinRadius: 30,
        MaxRadius: 80,
        Layers: [
          {
            Name: 'Crust',
            FillBlockID: 'hull_iron', // Known block
            Ratio: 1.0,
            Veins: [
              {
                BlockId: 'missing_diamond_ore', // BROKEN: non-existent block
                SpawnChance: 20,
                MinVeinSize: 2,
                MaxVeinSize: 5,
              },
            ],
          },
        ],
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenVein = audit.brokenReferences.find(
        (r) => r.category === 'asteroid_block' && r.targetId === 'missing_diamond_ore'
      );

      expect(brokenVein).toBeDefined();
      expect(brokenVein?.field).toContain('Veins');
      expect(brokenVein?.message).toContain('missing_diamond_ore');
    });

    it('detects broken reference when asteroid mob spawn references a non-existent mob ID', async () => {
      const source = createSyntheticGameSet();

      source.writeJson('Generation/Asteroids/infested_asteroid.json', {
        Id: 'infested_asteroid',
        Name: 'Infested Asteroid',
        MinRadius: 40,
        MaxRadius: 90,
        Layers: [{ Name: 'Rock', FillBlockID: 'hull_iron', Ratio: 1.0 }],
        Mobs: [
          {
            Mob: 'non_existent_hive_queen', // BROKEN: mob does not exist in Mobs/
            Chance: 15,
          },
        ],
      });

      const audit = await auditGameSetCrossReferences(source);
      const brokenMob = audit.brokenReferences.find(
        (r) => r.category === 'asteroid_mob' && r.targetId === 'non_existent_hive_queen'
      );

      expect(brokenMob).toBeDefined();
      expect(brokenMob?.field).toContain('Mobs');
      expect(brokenMob?.message).toContain('non_existent_hive_queen');
    });

    it('passes cleanly when asteroid layers, veins, and mobs all reference existing GameSet entities', async () => {
      const source = createSyntheticGameSet({
        blockId: 'hull_iron',
      });

      // Add a valid vein block and mob
      source.writeJson('Blocks/Ores/ore_gold/ore_gold.json', { ID: 'ore_gold', Type: 'block' });
      source.writeJson('Mobs/space_crawler.json', { Id: 'space_crawler', Health: 50 });

      source.writeJson('Generation/Asteroids/valid_asteroid.json', {
        Id: 'valid_asteroid',
        Name: 'Valid Asteroid',
        MinRadius: 20,
        MaxRadius: 50,
        Layers: [
          {
            Name: 'Shell',
            FillBlockID: 'hull_iron', // VALID
            Ratio: 0.8,
            Veins: [
              {
                BlockId: 'ore_gold', // VALID
                SpawnChance: 15,
                MinVeinSize: 1,
                MaxVeinSize: 4,
              },
            ],
          },
        ],
        Mobs: [
          {
            Mob: 'space_crawler', // VALID
            Chance: 10,
          },
        ],
      });

      const audit = await auditGameSetCrossReferences(source);
      const astIssues = audit.brokenReferences.filter(
        (r) => r.sourceEntityId === 'valid_asteroid'
      );
      expect(astIssues).toHaveLength(0);
    });
  });

  // ==========================================================================
  // Test 6: Comprehensive GameSet Integrity Cross-Reference Audit runner
  // ==========================================================================
  describe('Test 6: Full GameSet Cross-Reference Integrity Audit Runner', () => {
    it('verifies that the base synthetic GameSet passes 100% with zero broken references', async () => {
      // In base synthetic GameSet, add the iron_ore referenced by Recipes/furnace.json
      const baseSource = createSyntheticGameSet({
        extraFiles: {
          'Items/Materials/iron_ore/iron_ore.json': JSON.stringify({ ID: 'iron_ore', Type: 'item', Name: 'Iron Ore' }),
        },
      });
      const audit = await auditGameSetCrossReferences(baseSource);

      expect(audit.brokenReferences).toEqual([]);
      expect(audit.valid).toBe(true);
      expect(audit.knownBlocks.has('hull_iron')).toBe(true);
      expect(audit.knownItems.has('iron_plate')).toBe(true);
      expect(audit.knownProjectiles.has('plasma_bolt')).toBe(true);
      expect(audit.knownMobs.has('crawler')).toBe(true);
    });

    it('captures, categorizes, and reports multiple simultaneous broken references across distinct systems', async () => {
      const brokenSource = createSyntheticGameSet();

      // 1. Broken Weapon -> Projectile
      brokenSource.writeJson('Items/Weapons/rail_cannon/rail_cannon.json', {
        ID: 'rail_cannon',
        Type: 'weapon',
        Projectile: 'missing_slug',
      });

      // 2. Broken Mob -> Loot
      brokenSource.writeJson('Mobs/phantom.json', {
        Id: 'phantom',
        Loot: 'missing_phantom_loot',
      });

      // 3. Broken Recipe -> Ingredient
      brokenSource.writeJson('Crafting/broken_shield_bp.json', {
        Product: { Item: 'hull_iron', Quantity: 1 },
        Ingredients: [{ Item: 'missing_energy_crystal', Quantity: 5 }],
      });

      // 4. Broken Disassembly
      brokenSource.writeJson('disassembly.json', {
        DefaultReturnPercent: 50,
        DefaultDurationSec: 10,
        Items: [{ Item: 'missing_artifact', ReturnPercent: 20 }],
      });

      // 5. Broken Asteroid Fill Block
      brokenSource.writeJson('Generation/Asteroids/broken_ast.json', {
        Id: 'broken_ast',
        MinRadius: 10,
        MaxRadius: 30,
        Layers: [{ Name: 'Core', FillBlockID: 'missing_core_block', Ratio: 1.0 }],
      });

      const audit = await auditGameSetCrossReferences(brokenSource);
      expect(audit.valid).toBe(false);
      expect(audit.brokenReferences.length).toBeGreaterThanOrEqual(5);

      const categoriesFound = new Set(audit.brokenReferences.map((r) => r.category));
      expect(categoriesFound.has('projectile')).toBe(true);
      expect(categoriesFound.has('loot_table')).toBe(true);
      expect(categoriesFound.has('recipe_item')).toBe(true);
      expect(categoriesFound.has('disassembly_item')).toBe(true);
      expect(categoriesFound.has('asteroid_block')).toBe(true);
    });
  });
});
