import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateBlueprintJson,
  validateMachineRecipeFile,
  validateCraftingCategories,
  isVirtualItem,
  type BlueprintJSON,
  type BlueprintItem,
  type MachineRecipeFile,
  type CraftingCategoriesJSON,
  type CraftingCategory,
} from '../helpers/fixtures';

describe('Tier 1: Feature 6 - Crafting Blueprints & Machine Recipes', () => {
  it('Test 1: Blueprint crafting recipe schema (Product, Ingredients), loop prevention, and folder default fallback', () => {
    // 1.1 Valid blueprint with comments and trailing comma
    const rawBlueprintJson = `
      // Advanced Ion Thruster Blueprint
      {
        "Product": {
          "Item": "thruster_ion_tier2",
          "Quantity": 1
        },
        "Ingredients": [
          { "Item": "titanium_plate", "Quantity": 4 },
          { "Item": "ion_coil", "Quantity": 2 },
          { "Item": "microchip", "Quantity": 1 },
        ],
        "Category": "Propulsion"
      }
    `;

    const parsed = parseLooseJson(rawBlueprintJson) as BlueprintJSON;
    const validation = validateBlueprintJson(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(parsed.Product?.Item).toBe('thruster_ion_tier2');
    expect(parsed.Product?.Quantity).toBe(1);
    expect(parsed.Ingredients).toHaveLength(3);
    expect(parsed.Ingredients[0]).toEqual({ Item: 'titanium_plate', Quantity: 4 });

    // 1.2 Fallback default: when Product is omitted in an entry folder, default to folder item ID with Quantity 1
    const blueprintWithoutProduct = `
      {
        "Ingredients": [
          { "Item": "iron_plate", "Quantity": 3 }
        ]
      }
    `;
    const parsedNoProduct = parseLooseJson(blueprintWithoutProduct);
    const vFallback = validateBlueprintJson(parsedNoProduct, 'hull_reinforced');
    expect(vFallback.valid).toBe(true);
    expect(vFallback.data?.Product).toEqual({ Item: 'hull_reinforced', Quantity: 1 });

    // Missing Product without defaultProductId must fail
    const vNoProductNoDefault = validateBlueprintJson(parsedNoProduct);
    expect(vNoProductNoDefault.valid).toBe(false);
    expect(vNoProductNoDefault.errors.some((e) => e.includes('Product is required'))).toBe(true);

    // 1.3 Self-referential recipe loop rejection: Product cannot be in Ingredients
    const loopBlueprint = {
      Product: { Item: 'solar_panel', Quantity: 1 },
      Ingredients: [
        { Item: 'copper_wire', Quantity: 2 },
        { Item: 'solar_panel', Quantity: 1 }, // self-loop
      ],
    };
    const vLoop = validateBlueprintJson(loopBlueprint);
    expect(vLoop.valid).toBe(false);
    expect(vLoop.errors.some((e) => e.includes('Self-referential recipe loop detected'))).toBe(true);

    // 1.4 Product or ingredient quantity out of range (1-255)
    const invalidQuantities = {
      Product: { Item: 'gear', Quantity: 0 },
      Ingredients: [{ Item: 'metal_scrap', Quantity: 300 }],
    };
    const vQty = validateBlueprintJson(invalidQuantities);
    expect(vQty.valid).toBe(false);
    expect(vQty.errors.some((e) => e.includes('Product.Quantity must be an integer between 1 and 255'))).toBe(true);
    expect(vQty.errors.some((e) => e.includes('Ingredients[0].Quantity must be between 1 and 255'))).toBe(true);

    // 1.5 Round-trip serialization preserves custom parameters
    const customBlueprint = {
      ...parsed,
      RequiredTechLevel: 3,
      StationGridOnly: true,
    };
    const serialized = JSON.stringify(customBlueprint, null, 2);
    const roundTripped = parseLooseJson(serialized) as Record<string, unknown>;
    expect(roundTripped.RequiredTechLevel).toBe(3);
    expect(roundTripped.StationGridOnly).toBe(true);
  });

  it('Test 2: Support for virtual ingredients ($health, $power) and inventory/suit resource deduction', () => {
    const cyberneticBlueprint = {
      Product: { Item: 'cybernetic_stimpack', Quantity: 1 },
      Ingredients: [
        { Item: 'medical_gel', Quantity: 2 },
        { Item: '$power', Quantity: 35 },
        { Item: '$health', Quantity: 15 },
      ],
    };

    const validation = validateBlueprintJson(cyberneticBlueprint);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    // Verify virtual item helper detection
    expect(isVirtualItem('$health')).toBe(true);
    expect(isVirtualItem('$power')).toBe(true);
    expect(isVirtualItem('medical_gel')).toBe(false);

    // Crafting execution logic separating physical inventory vs player suit stats
    interface PlayerState {
      health: number;
      power: number;
      inventory: Record<string, number>;
    }

    const canCraft = (blueprint: BlueprintJSON, state: PlayerState): boolean => {
      for (const ing of blueprint.Ingredients) {
        if (ing.Item === '$health') {
          if (state.health <= ing.Quantity) return false; // crafting cannot kill player
        } else if (ing.Item === '$power') {
          if (state.power < ing.Quantity) return false;
        } else {
          const have = state.inventory[ing.Item] ?? 0;
          if (have < ing.Quantity) return false;
        }
      }
      return true;
    };

    const executeCraft = (blueprint: BlueprintJSON, state: PlayerState): PlayerState => {
      if (!canCraft(blueprint, state)) throw new Error('Insufficient resources to craft');
      const next: PlayerState = {
        health: state.health,
        power: state.power,
        inventory: { ...state.inventory },
      };

      for (const ing of blueprint.Ingredients) {
        if (ing.Item === '$health') {
          next.health -= ing.Quantity;
        } else if (ing.Item === '$power') {
          next.power -= ing.Quantity;
        } else {
          next.inventory[ing.Item] = (next.inventory[ing.Item] ?? 0) - ing.Quantity;
        }
      }

      const prod = blueprint.Product!;
      next.inventory[prod.Item] = (next.inventory[prod.Item] ?? 0) + prod.Quantity;
      return next;
    };

    // Scenario A: Player has sufficient materials and vitals
    const playerReady: PlayerState = {
      health: 80,
      power: 50,
      inventory: { medical_gel: 5 },
    };
    expect(canCraft(cyberneticBlueprint, playerReady)).toBe(true);
    const afterCraft = executeCraft(cyberneticBlueprint, playerReady);
    expect(afterCraft.health).toBe(65); // 80 - 15
    expect(afterCraft.power).toBe(15);  // 50 - 35
    expect(afterCraft.inventory.medical_gel).toBe(3); // 5 - 2
    expect(afterCraft.inventory.cybernetic_stimpack).toBe(1);

    // Scenario B: Insufficient power
    const playerLowPower: PlayerState = {
      health: 80,
      power: 20, // needs 35
      inventory: { medical_gel: 5 },
    };
    expect(canCraft(cyberneticBlueprint, playerLowPower)).toBe(false);

    // Scenario C: Insufficient health (crafting would reduce health <= 0)
    const playerLowHealth: PlayerState = {
      health: 10, // needs 15
      power: 60,
      inventory: { medical_gel: 5 },
    };
    expect(canCraft(cyberneticBlueprint, playerLowHealth)).toBe(false);
  });

  it('Test 3: Processing machine recipes (furnace.json, crusher.json) with duration, ingredient, product', () => {
    // 3.1 Furnace recipe file schema
    const furnaceJson = `
      // Smelting recipes for furnace
      {
        "Type": "furnace",
        "Recipes": [
          {
            "DurationSec": 4.5,
            "Ingredient": { "Item": "iron_ore", "Quantity": 1 },
            "Product": { "Item": "iron_ingot", "Quantity": 1 }
          },
          {
            "DurationSec": 6.0,
            "Ingredient": { "Item": "titanium_ore", "Quantity": 2 },
            "Product": { "Item": "titanium_ingot", "Quantity": 1 }
          }
        ]
      }
    `;

    const parsedFurnace = parseLooseJson(furnaceJson) as MachineRecipeFile;
    const vFurnace = validateMachineRecipeFile(parsedFurnace);
    expect(vFurnace.valid).toBe(true);
    expect(parsedFurnace.Type).toBe('furnace');
    expect(parsedFurnace.Recipes).toHaveLength(2);
    expect(parsedFurnace.Recipes[0]!.DurationSec).toBe(4.5);
    expect(parsedFurnace.Recipes[0]!.Ingredient).toEqual({ Item: 'iron_ore', Quantity: 1 });
    expect(parsedFurnace.Recipes[0]!.Product).toEqual({ Item: 'iron_ingot', Quantity: 1 });

    // 3.2 Crusher recipe file schema
    const crusherJson: MachineRecipeFile = {
      Type: 'crusher',
      Recipes: [
        {
          DurationSec: 3.0,
          Ingredient: { Item: 'stone', Quantity: 2 },
          Product: { Item: 'gravel', Quantity: 1 },
        },
        {
          DurationSec: 5.0,
          Ingredient: { Item: 'gravel', Quantity: 2 },
          Product: { Item: 'sand', Quantity: 1 },
        },
      ],
    };
    const vCrusher = validateMachineRecipeFile(crusherJson);
    expect(vCrusher.valid).toBe(true);

    // 3.3 Rejection of invalid machine recipes
    const invalidMachineFile = {
      Type: '', // empty type
      Recipes: [
        {
          DurationSec: -2.0, // negative duration
          Ingredient: { Item: 'ore', Quantity: 0 }, // invalid quantity
          Product: { Item: '', Quantity: 1 }, // empty product item
        },
      ],
    };
    const vBad = validateMachineRecipeFile(invalidMachineFile);
    expect(vBad.valid).toBe(false);
    expect(vBad.errors.some((e) => e.includes('Type is required'))).toBe(true);
    expect(vBad.errors.some((e) => e.includes('DurationSec must be a positive number'))).toBe(true);
    expect(vBad.errors.some((e) => e.includes('Ingredient must have non-empty Item'))).toBe(true);
    expect(vBad.errors.some((e) => e.includes('Product must have non-empty Item'))).toBe(true);
  });

  it('Test 4: Custom machine recipe types handling and multi-machine catalog grouping', () => {
    // Custom machine recipes: chemical_reactor and centrifuge
    const chemicalRecipes: MachineRecipeFile = {
      Type: 'chemical_reactor',
      Recipes: [
        {
          DurationSec: 10.0,
          Ingredient: { Item: 'hydrogen_gas', Quantity: 2 },
          Product: { Item: 'fuel_cell', Quantity: 1 },
        },
        {
          DurationSec: 8.0,
          Ingredient: { Item: 'crude_oil', Quantity: 1 },
          Product: { Item: 'synthetic_polymer', Quantity: 2 },
        },
      ],
    };

    const centrifugeRecipes: MachineRecipeFile = {
      Type: 'centrifuge',
      Recipes: [
        {
          DurationSec: 15.0,
          Ingredient: { Item: 'uranium_dust', Quantity: 4 },
          Product: { Item: 'enriched_uranium', Quantity: 1 },
        },
      ],
    };

    expect(validateMachineRecipeFile(chemicalRecipes).valid).toBe(true);
    expect(validateMachineRecipeFile(centrifugeRecipes).valid).toBe(true);

    // Multi-machine recipe registry catalog
    class RecipeCatalog {
      private machineMap = new Map<string, MachineRecipeFile>();

      registerMachine(file: MachineRecipeFile): void {
        this.machineMap.set(file.Type, file);
      }

      getMachineTypes(): string[] {
        return Array.from(this.machineMap.keys()).sort();
      }

      findRecipesByProduct(productId: string): Array<{ machine: string; duration: number; ingredient: BlueprintItem }> {
        const results: Array<{ machine: string; duration: number; ingredient: BlueprintItem }> = [];
        for (const [type, file] of this.machineMap) {
          for (const r of file.Recipes) {
            if (r.Product.Item === productId) {
              results.push({ machine: type, duration: r.DurationSec, ingredient: r.Ingredient });
            }
          }
        }
        return results;
      }

      findRecipesByIngredient(ingredientId: string): Array<{ machine: string; duration: number; product: BlueprintItem }> {
        const results: Array<{ machine: string; duration: number; product: BlueprintItem }> = [];
        for (const [type, file] of this.machineMap) {
          for (const r of file.Recipes) {
            if (r.Ingredient.Item === ingredientId) {
              results.push({ machine: type, duration: r.DurationSec, product: r.Product });
            }
          }
        }
        return results;
      }
    }

    const catalog = new RecipeCatalog();
    catalog.registerMachine(chemicalRecipes);
    catalog.registerMachine(centrifugeRecipes);

    // Verify catalog indexing
    expect(catalog.getMachineTypes()).toEqual(['centrifuge', 'chemical_reactor']);

    // Reverse search by product
    const fuelCellSources = catalog.findRecipesByProduct('fuel_cell');
    expect(fuelCellSources).toHaveLength(1);
    expect(fuelCellSources[0]!.machine).toBe('chemical_reactor');
    expect(fuelCellSources[0]!.ingredient).toEqual({ Item: 'hydrogen_gas', Quantity: 2 });

    // Reverse search by ingredient
    const oilUses = catalog.findRecipesByIngredient('crude_oil');
    expect(oilUses).toHaveLength(1);
    expect(oilUses[0]!.product).toEqual({ Item: 'synthetic_polymer', Quantity: 2 });
  });

  it('Test 5: Crafting categories schema (Crafting/categories.json: Id, Name, Icon, Row, Group) and UI tab layout', () => {
    const rawCategoriesJson = `
      // Spacebox Crafting Categories Layout
      {
        "Categories": [
          { "Id": "blocks_hull", "Name": "Hulls & Armor", "Icon": "icon_hull", "Row": 1, "Group": "Blocks" },
          { "Id": "blocks_tech", "Name": "Machinery & Power", "Icon": "icon_power", "Row": 1, "Group": "Blocks" },
          { "Id": "blocks_decor", "Name": "Interior & Lights", "Icon": "icon_light", "Row": 2, "Group": "Blocks" },
          { "Id": "items_weapons", "Name": "Weapons & Ammo", "Icon": "icon_gun", "Row": 1, "Group": "Items" },
          { "Id": "items_tools", "Name": "Drills & Tools", "Icon": "icon_drill", "Row": 2, "Group": "Items" },
          { "Id": "ships_shuttle", "Name": "Small Craft", "Icon": "icon_ship", "Row": 1, "Group": "Ships" }
        ]
      }
    `;

    const parsed = parseLooseJson(rawCategoriesJson) as CraftingCategoriesJSON;
    const validation = validateCraftingCategories(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(parsed.Categories).toHaveLength(6);

    // 5.1 Validation: Row must be strictly 1 or 2
    const invalidRowCategories: CraftingCategoriesJSON = {
      Categories: [
        { Id: 'cat_invalid', Name: 'Invalid Row Category', Icon: 'icon_x', Row: 3 as any, Group: 'Blocks' },
      ],
    };
    const vBadRow = validateCraftingCategories(invalidRowCategories);
    expect(vBadRow.valid).toBe(false);
    expect(vBadRow.errors.some((e) => e.includes('Row must be either 1 or 2'))).toBe(true);

    // 5.2 Simulating UI Crafting Window Layout (Grouping by Group -> Splitting Row 1 vs Row 2)
    interface GroupTabLayout {
      group: string;
      row1: CraftingCategory[];
      row2: CraftingCategory[];
    }

    const layoutGroups = (categories: CraftingCategory[]): Map<string, GroupTabLayout> => {
      const map = new Map<string, GroupTabLayout>();
      for (const cat of categories) {
        if (!map.has(cat.Group)) {
          map.set(cat.Group, { group: cat.Group, row1: [], row2: [] });
        }
        const g = map.get(cat.Group)!;
        if (cat.Row === 1) {
          g.row1.push(cat);
        } else {
          g.row2.push(cat);
        }
      }
      return map;
    };

    const tabs = layoutGroups(parsed.Categories);
    expect(Array.from(tabs.keys())).toEqual(['Blocks', 'Items', 'Ships']);

    const blocksTab = tabs.get('Blocks')!;
    expect(blocksTab.row1.map((c) => c.Id)).toEqual(['blocks_hull', 'blocks_tech']);
    expect(blocksTab.row2.map((c) => c.Id)).toEqual(['blocks_decor']);

    const itemsTab = tabs.get('Items')!;
    expect(itemsTab.row1.map((c) => c.Id)).toEqual(['items_weapons']);
    expect(itemsTab.row2.map((c) => c.Id)).toEqual(['items_tools']);
  });
});
