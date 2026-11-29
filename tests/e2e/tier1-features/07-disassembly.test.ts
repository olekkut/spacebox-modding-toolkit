import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateDisassemblyConfig,
  calculateDisassemblyReturn,
  moveItemInArray,
  type DisassemblyConfig,
  type DisassemblyItemRule,
  type BlueprintItem,
} from '../helpers/fixtures';

describe('Tier 1: Feature 7 - Disassembly Configuration & Return Rules', () => {
  it('Test 1: Global disassembly defaults (disassembly.json: DefaultReturnPercent, DefaultDurationSec) and boundary validation', () => {
    // 1.1 Valid global config with comments and trailing commas
    const rawDisassemblyJson = `
      // Spacebox Global Disassembly Settings
      {
        "DefaultReturnPercent": 50,
        "DefaultDurationSec": 8.5,
        "Items": [
          { "Item": "hull_iron", "ReturnPercent": 60 }
        ]
      }
    `;

    const parsed = parseLooseJson(rawDisassemblyJson) as DisassemblyConfig;
    const validation = validateDisassemblyConfig(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(parsed.DefaultReturnPercent).toBe(50);
    expect(parsed.DefaultDurationSec).toBe(8.5);

    // 1.2 Boundary tests: Return percent exactly 0% and 100% are valid
    const minConfig: DisassemblyConfig = { DefaultReturnPercent: 0, DefaultDurationSec: 5 };
    const maxConfig: DisassemblyConfig = { DefaultReturnPercent: 100, DefaultDurationSec: 60 };
    expect(validateDisassemblyConfig(minConfig).valid).toBe(true);
    expect(validateDisassemblyConfig(maxConfig).valid).toBe(true);

    // 1.3 Out-of-bounds rejection: < 0% or > 100% or DurationSec <= 0
    const invalidConfigs = [
      { DefaultReturnPercent: -10, DefaultDurationSec: 10 },
      { DefaultReturnPercent: 150, DefaultDurationSec: 10 },
      { DefaultReturnPercent: 50, DefaultDurationSec: 0 },
      { DefaultReturnPercent: 50, DefaultDurationSec: -5 },
    ];

    for (const inv of invalidConfigs) {
      const v = validateDisassemblyConfig(inv);
      expect(v.valid).toBe(false);
      expect(v.errors.length).toBeGreaterThan(0);
    }
  });

  it('Test 2: Item-specific disassembly rules (Item, Disabled, ReturnPercent, DurationSec, InputQuantity, Products)', () => {
    const configWithRules: DisassemblyConfig = {
      DefaultReturnPercent: 40,
      DefaultDurationSec: 10.0,
      Items: [
        {
          Item: 'quantum_core',
          Disabled: true, // Blacklisted from disassembly
        },
        {
          Item: 'heavy_cannon',
          ReturnPercent: 75,
          DurationSec: 25.0,
          InputQuantity: 1,
        },
        {
          Item: 'salvaged_hull_plate',
          ReturnPercent: 30,
          InputQuantity: 2,
          Products: [
            { Item: 'iron_scrap', Quantity: 3 },
            { Item: 'titanium_fragment', Quantity: 1 },
          ],
        },
      ],
    };

    const validation = validateDisassemblyConfig(configWithRules);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    const items = configWithRules.Items!;
    expect(items[0]!.Item).toBe('quantum_core');
    expect(items[0]!.Disabled).toBe(true);

    expect(items[1]!.Item).toBe('heavy_cannon');
    expect(items[1]!.ReturnPercent).toBe(75);
    expect(items[1]!.DurationSec).toBe(25.0);

    expect(items[2]!.Item).toBe('salvaged_hull_plate');
    expect(items[2]!.Products).toHaveLength(2);

    // Rule validation failures: missing Item or invalid InputQuantity
    const badRules: DisassemblyConfig = {
      DefaultReturnPercent: 50,
      DefaultDurationSec: 10,
      Items: [
        { Item: '', ReturnPercent: 50 },
        { Item: 'laser_emitter', ReturnPercent: 120 },
        { Item: 'shield_generator', InputQuantity: 0 },
      ],
    };
    const vBad = validateDisassemblyConfig(badRules);
    expect(vBad.valid).toBe(false);
    expect(vBad.errors.some((e) => e.includes('Item must be a non-empty string'))).toBe(true);
    expect(vBad.errors.some((e) => e.includes('ReturnPercent must be between 0 and 100'))).toBe(true);
    expect(vBad.errors.some((e) => e.includes('InputQuantity must be between 1 and 255'))).toBe(true);
  });

  it('Test 3: Calculated return preview: returns floor(quantity * returnPercent / 100), excludes virtual items ($health, $power)', () => {
    // Formula under test:
    // For each ingredient: returnedQty = floor(Quantity * (returnPercent / 100))
    // Exclude virtual items ($health, $power) -> 0 return
    // Items with returnedQty == 0 are omitted

    const blueprintIngredients: BlueprintItem[] = [
      { Item: 'titanium_ingot', Quantity: 7 }, // 7 * 0.50 = 3.5 -> floor = 3
      { Item: 'copper_wire', Quantity: 3 },    // 3 * 0.50 = 1.5 -> floor = 1
      { Item: 'rare_crystal', Quantity: 1 },   // 1 * 0.50 = 0.5 -> floor = 0 (omitted)
      { Item: '$power', Quantity: 100 },       // virtual item -> excluded
      { Item: '$health', Quantity: 20 },       // virtual item -> excluded
    ];

    // Case 3.1: Standard 50% return calculation
    const ruleStandard: DisassemblyItemRule = {
      Item: 'scanner_module',
      ReturnPercent: 50,
      DurationSec: 12.0,
    };
    const resultStandard = calculateDisassemblyReturn(ruleStandard, 50, 10, blueprintIngredients);
    expect(resultStandard.disabled).toBe(false);
    expect(resultStandard.durationSec).toBe(12.0);
    expect(resultStandard.products).toEqual([
      { Item: 'titanium_ingot', Quantity: 3 },
      { Item: 'copper_wire', Quantity: 1 },
    ]);
    // rare_crystal rounded to 0 and is omitted; $power and $health are excluded
    expect(resultStandard.products.some((p) => p.Item === 'rare_crystal')).toBe(false);
    expect(resultStandard.products.some((p) => p.Item.startsWith('$'))).toBe(false);

    // Case 3.2: 100% return calculation: floor(7*1.0)=7, floor(3*1.0)=3, floor(1*1.0)=1
    const ruleFull: DisassemblyItemRule = {
      Item: 'scanner_module',
      ReturnPercent: 100,
    };
    const resultFull = calculateDisassemblyReturn(ruleFull, 50, 10, blueprintIngredients);
    expect(resultFull.products).toEqual([
      { Item: 'titanium_ingot', Quantity: 7 },
      { Item: 'copper_wire', Quantity: 3 },
      { Item: 'rare_crystal', Quantity: 1 },
    ]);

    // Case 3.3: 0% return -> returns empty products list
    const ruleZero: DisassemblyItemRule = {
      Item: 'scanner_module',
      ReturnPercent: 0,
    };
    const resultZero = calculateDisassemblyReturn(ruleZero, 50, 10, blueprintIngredients);
    expect(resultZero.products).toHaveLength(0);

    // Case 3.4: Explicit Products override in rule bypasses formula
    const ruleExplicitOverride: DisassemblyItemRule = {
      Item: 'scanner_module',
      Products: [{ Item: 'recycled_silicon', Quantity: 5 }],
    };
    const resultOverride = calculateDisassemblyReturn(ruleExplicitOverride, 50, 10, blueprintIngredients);
    expect(resultOverride.products).toEqual([{ Item: 'recycled_silicon', Quantity: 5 }]);
  });

  it('Test 4: Item ordering and reordering (Move up, Move down preserves list array sequence)', () => {
    const initialItems: DisassemblyItemRule[] = [
      { Item: 'item_alpha', ReturnPercent: 50 },
      { Item: 'item_beta', ReturnPercent: 60 },
      { Item: 'item_gamma', ReturnPercent: 70 },
      { Item: 'item_delta', ReturnPercent: 80 },
    ];

    // 4.1 Move item_gamma UP (from index 2 to index 1)
    const afterMoveUp = moveItemInArray(initialItems, 2, 'up');
    expect(afterMoveUp.map((i) => i.Item)).toEqual([
      'item_alpha',
      'item_gamma',
      'item_beta',
      'item_delta',
    ]);

    // 4.2 Move item_alpha DOWN (from index 0 to index 1)
    const afterMoveDown = moveItemInArray(initialItems, 0, 'down');
    expect(afterMoveDown.map((i) => i.Item)).toEqual([
      'item_beta',
      'item_alpha',
      'item_gamma',
      'item_delta',
    ]);

    // 4.3 Boundary: Move first item UP does not crash and preserves order
    const atTop = moveItemInArray(initialItems, 0, 'up');
    expect(atTop.map((i) => i.Item)).toEqual(['item_alpha', 'item_beta', 'item_gamma', 'item_delta']);

    // 4.4 Boundary: Move last item DOWN does not crash and preserves order
    const atBottom = moveItemInArray(initialItems, 3, 'down');
    expect(atBottom.map((i) => i.Item)).toEqual(['item_alpha', 'item_beta', 'item_gamma', 'item_delta']);

    // 4.5 Round-trip JSON serialization preserves custom sequence
    const config: DisassemblyConfig = {
      DefaultReturnPercent: 50,
      DefaultDurationSec: 10,
      Items: afterMoveUp,
    };
    const serialized = JSON.stringify(config, null, 2);
    const roundTripped = parseLooseJson(serialized) as DisassemblyConfig;
    expect(roundTripped.Items?.map((i) => i.Item)).toEqual([
      'item_alpha',
      'item_gamma',
      'item_beta',
      'item_delta',
    ]);
  });

  it('Test 5: Fallback behavior when item is not listed in disassembly.json (blueprint ingredients * defaults) or disabled', () => {
    // 5.1 Item NOT listed in disassembly.json
    // Fallback rule: queries blueprint, applies DefaultReturnPercent (60%) and DefaultDurationSec (15s)
    const unlistedBlueprintIngredients: BlueprintItem[] = [
      { Item: 'steel_bar', Quantity: 10 }, // floor(10 * 0.60) = 6
      { Item: 'gold_wire', Quantity: 4 },  // floor(4 * 0.60) = 2
    ];

    const unlistedResult = calculateDisassemblyReturn(
      undefined, // not in config
      60,        // default return 60%
      15.0,      // default duration 15s
      unlistedBlueprintIngredients
    );
    expect(unlistedResult.disabled).toBe(false);
    expect(unlistedResult.durationSec).toBe(15.0);
    expect(unlistedResult.products).toEqual([
      { Item: 'steel_bar', Quantity: 6 },
      { Item: 'gold_wire', Quantity: 2 },
    ]);

    // 5.2 Item listed with Disabled: true
    const disabledRule: DisassemblyItemRule = {
      Item: 'alien_artifact',
      Disabled: true,
      ReturnPercent: 100,
      DurationSec: 5.0,
    };
    const disabledResult = calculateDisassemblyReturn(
      disabledRule,
      50,
      10,
      [{ Item: 'alien_matter', Quantity: 1 }]
    );
    expect(disabledResult.disabled).toBe(true);
    expect(disabledResult.products).toHaveLength(0);

    // 5.3 Item has neither disassembly rule nor blueprint ingredients (cannot be disassembled)
    const noRecipeResult = calculateDisassemblyReturn(undefined, 50, 10, undefined);
    expect(noRecipeResult.disabled).toBe(false);
    expect(noRecipeResult.products).toHaveLength(0);
  });
});
