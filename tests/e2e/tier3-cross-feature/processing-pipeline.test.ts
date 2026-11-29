import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateBlockJson,
  validateMachineRecipeFile,
  validateBlueprintJson,
  validateDisassemblyConfig,
  calculateDisassemblyReturn,
  isVirtualItem,
  type BlockJSON,
  type MachineRecipeFile,
  type BlueprintJSON,
  type DisassemblyConfig,
  type DisassemblyItemRule,
} from '../helpers/fixtures';

describe('Tier 3: Processing & Economy Pipeline Cross-Feature Integration', () => {
  it('Test 1: Full cyclical processing pipeline from mined ore to crushed dust, smelted ingot, crafted machine, and disassembly recycling', () => {
    // 1. Mined Ore Block Definition
    const oreBlock: BlockJSON = {
      ID: 'titanium_ore_vein',
      Name: 'Titanium Ore Vein',
      Category: 'Ores',
      Type: 'block',
      Durability: 90,
      PowerToDrill: 3,
      Drop: 'raw_titanium_ore',
      DropQuantity: 2,
    };
    const vOre = validateBlockJson(oreBlock);
    expect(vOre.valid).toBe(true);

    // Mining simulation: Drill meets PowerToDrill requirement (e.g. tier 3 drill)
    const playerDrillPower = 4;
    expect(playerDrillPower).toBeGreaterThanOrEqual(oreBlock.PowerToDrill ?? 0);
    const minedDrop = {
      item: oreBlock.Drop ?? oreBlock.ID,
      count: oreBlock.DropQuantity ?? 1,
    };
    expect(minedDrop).toEqual({ item: 'raw_titanium_ore', count: 2 });

    // 2. Crusher Machine Recipe Catalog
    const crusherFile: MachineRecipeFile = {
      Type: 'crusher',
      Recipes: [
        {
          DurationSec: 4.0,
          Ingredient: { Item: 'raw_titanium_ore', Quantity: 1 },
          Product: { Item: 'titanium_dust', Quantity: 2 },
        },
      ],
    };
    const vCrusher = validateMachineRecipeFile(crusherFile);
    expect(vCrusher.valid).toBe(true);

    // Execute crushing: 2 raw ores crushed (2 cycles of 1 -> 2)
    const crusherRecipe = crusherFile.Recipes[0]!;
    const crushBatches = Math.floor(minedDrop.count / crusherRecipe.Ingredient.Quantity);
    expect(crushBatches).toBe(2);
    const totalCrushDuration = crushBatches * crusherRecipe.DurationSec;
    expect(totalCrushDuration).toBe(8.0);
    const totalDustProduced = crushBatches * crusherRecipe.Product.Quantity;
    expect(totalDustProduced).toBe(4);

    // 3. Furnace Smelting Recipe Catalog
    const furnaceFile: MachineRecipeFile = {
      Type: 'furnace',
      Recipes: [
        {
          DurationSec: 6.0,
          Ingredient: { Item: 'titanium_dust', Quantity: 2 },
          Product: { Item: 'titanium_ingot', Quantity: 1 },
        },
      ],
    };
    const vFurnace = validateMachineRecipeFile(furnaceFile);
    expect(vFurnace.valid).toBe(true);

    // Execute smelting: 4 titanium dusts smelted into ingots (2 dust -> 1 ingot)
    const furnaceRecipe = furnaceFile.Recipes[0]!;
    const smeltBatches = Math.floor(totalDustProduced / furnaceRecipe.Ingredient.Quantity);
    expect(smeltBatches).toBe(2);
    const totalSmeltDuration = smeltBatches * furnaceRecipe.DurationSec;
    expect(totalSmeltDuration).toBe(12.0);
    const totalIngotsProduced = smeltBatches * furnaceRecipe.Product.Quantity;
    expect(totalIngotsProduced).toBe(2);

    // 4. Blueprint Crafting: Assembling Machine Block
    const machineBlockId = 'advanced_crusher_block';
    const machineBlueprint: BlueprintJSON = {
      Product: { Item: machineBlockId, Quantity: 1 },
      Ingredients: [
        { Item: 'titanium_ingot', Quantity: 2 },
        { Item: 'copper_wire', Quantity: 4 },
      ],
    };
    const vBlueprint = validateBlueprintJson(machineBlueprint);
    expect(vBlueprint.valid).toBe(true);

    // Verify player has sufficient ingots to craft
    expect(totalIngotsProduced).toBeGreaterThanOrEqual(machineBlueprint.Ingredients[0]!.Quantity);

    // Machine block is crafted
    const assembledBlock: BlockJSON = {
      ID: machineBlockId,
      Name: 'Advanced Crusher',
      Category: 'Machines',
      Type: 'crusher',
      Durability: 150,
      Mass: 20,
      Components: ['processing', 'consumer'],
    };
    const vMachine = validateBlockJson(assembledBlock);
    expect(vMachine.valid).toBe(true);

    // 5. Disassembly Recycling: Return percentage calculation
    const disassemblyConfig: DisassemblyConfig = {
      DefaultReturnPercent: 50, // 50% global return
      DefaultDurationSec: 10.0,
    };
    const vDisasm = validateDisassemblyConfig(disassemblyConfig);
    expect(vDisasm.valid).toBe(true);

    // Calculate disassembly recycling of the crafted machine
    const returnResult = calculateDisassemblyReturn(
      undefined, // Use default global rules
      disassemblyConfig.DefaultReturnPercent,
      disassemblyConfig.DefaultDurationSec,
      machineBlueprint.Ingredients
    );

    expect(returnResult.disabled).toBe(false);
    expect(returnResult.durationSec).toBe(10.0);
    expect(returnResult.inputQuantity).toBe(1);

    // Ingredients were: 2 titanium ingots (50% = 1), 4 copper wires (50% = 2)
    expect(returnResult.products).toEqual([
      { Item: 'titanium_ingot', Quantity: 1 },
      { Item: 'copper_wire', Quantity: 2 },
    ]);
  });

  it('Test 2: Custom disassembly overrides, fixed return products, and disabled recycling rules', () => {
    const defaultReturnPercent = 50;
    const defaultDuration = 10.0;

    // Case A: High-tier machine with custom return percent (75%) and custom duration (25s)
    const customRule: DisassemblyItemRule = {
      Item: 'quantum_fabricator',
      ReturnPercent: 75,
      DurationSec: 25.0,
      InputQuantity: 1,
    };
    const fabricatorIngredients = [
      { Item: 'quantum_core', Quantity: 2 },
      { Item: 'reinforced_plating', Quantity: 8 },
    ];

    const resA = calculateDisassemblyReturn(
      customRule,
      defaultReturnPercent,
      defaultDuration,
      fabricatorIngredients
    );
    expect(resA.disabled).toBe(false);
    expect(resA.durationSec).toBe(25.0);
    // 75% of 2 quantum cores = floor(1.5) = 1
    // 75% of 8 reinforced platings = 6
    expect(resA.products).toEqual([
      { Item: 'quantum_core', Quantity: 1 },
      { Item: 'reinforced_plating', Quantity: 6 },
    ]);

    // Case B: Explicit Products override ignoring blueprint ingredients
    const fixedProductRule: DisassemblyItemRule = {
      Item: 'emergency_beacon',
      Products: [
        { Item: 'emergency_battery', Quantity: 1 },
        { Item: 'scrap_electronics', Quantity: 2 },
      ],
    };
    const dummyIngredients = [{ Item: 'beacon_casing', Quantity: 1 }];
    const resB = calculateDisassemblyReturn(
      fixedProductRule,
      defaultReturnPercent,
      defaultDuration,
      dummyIngredients
    );
    expect(resB.disabled).toBe(false);
    expect(resB.products).toEqual([
      { Item: 'emergency_battery', Quantity: 1 },
      { Item: 'scrap_electronics', Quantity: 2 },
    ]);

    // Case C: Disabled recycling rule
    const disabledRule: DisassemblyItemRule = {
      Item: 'radioactive_warhead',
      Disabled: true,
      DurationSec: 5.0,
    };
    const resC = calculateDisassemblyReturn(
      disabledRule,
      defaultReturnPercent,
      defaultDuration,
      [{ Item: 'enriched_uranium', Quantity: 4 }]
    );
    expect(resC.disabled).toBe(true);
    expect(resC.products).toHaveLength(0);
  });

  it('Test 3: Virtual ingredients filtering and self-referential loop detection in recipe validation', () => {
    // 1. Virtual items check
    expect(isVirtualItem('$health')).toBe(true);
    expect(isVirtualItem('$power')).toBe(true);
    expect(isVirtualItem('$virtual_xp')).toBe(true);
    expect(isVirtualItem('iron_plate')).toBe(false);

    // 2. Blueprint with virtual ingredients (power & health)
    const hybridBlueprint: BlueprintJSON = {
      Product: { Item: 'cybernetic_implant', Quantity: 1 },
      Ingredients: [
        { Item: 'bio_nanites', Quantity: 4 },
        { Item: '$power', Quantity: 150 },
        { Item: '$health', Quantity: 25 },
      ],
    };
    const vHybrid = validateBlueprintJson(hybridBlueprint);
    expect(vHybrid.valid).toBe(true);

    // 3. Disassembly MUST filter out virtual ingredients: returning 0 $power and 0 $health
    const disasmResult = calculateDisassemblyReturn(
      undefined,
      50,
      10.0,
      hybridBlueprint.Ingredients
    );
    expect(disasmResult.products).toHaveLength(1);
    expect(disasmResult.products[0]).toEqual({ Item: 'bio_nanites', Quantity: 2 });
    expect(disasmResult.products.some((p) => p.Item.startsWith('$'))).toBe(false);

    // 4. Circular recipe detection: Product cannot be an ingredient in its own recipe
    const circularBlueprint = {
      Product: { Item: 'endless_gear', Quantity: 1 },
      Ingredients: [
        { Item: 'iron_ingot', Quantity: 2 },
        { Item: 'endless_gear', Quantity: 1 }, // Loop!
      ],
    };
    const vCircular = validateBlueprintJson(circularBlueprint);
    expect(vCircular.valid).toBe(false);
    expect(vCircular.errors.some((e) => e.includes('Self-referential recipe loop'))).toBe(true);
  });
});
