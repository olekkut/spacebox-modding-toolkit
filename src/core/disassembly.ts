// Pure TypeScript models and algorithms for Disassembly configuration and returns.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

import type { BlueprintJSON, ProcessingRecipe, RecipeItem } from './recipes';

export interface DisassemblyProductJSON {
  Item: string;
  Quantity: number; // 1-255
}

export interface DisassemblyItemJSON {
  Item: string;
  Disabled?: boolean;
  ReturnPercent?: number; // 0-100
  DurationSec?: number;
  InputQuantity?: number;
  Products?: DisassemblyProductJSON[];
  [key: string]: unknown;
}

export interface DisassemblyConfig {
  DefaultReturnPercent: number; // default 50
  DefaultDurationSec: number;   // default 10
  Items?: DisassemblyItemJSON[];
  [key: string]: unknown;
}

export interface CalculatedDisassemblyReturn {
  disabled: boolean;
  inputQuantity: number;
  durationSec: number;
  returnPercent: number;
  products: DisassemblyProductJSON[];
}

export interface BlueprintLookup {
  getBlueprint(itemId: string): BlueprintJSON | ProcessingRecipe | null | undefined;
}

export type RecipeLookupFn = (itemId: string) => BlueprintJSON | ProcessingRecipe | null | undefined;

/**
 * Calculates disassembly return for a given item:
 * 1. Checks item-specific override in DisassemblyConfig.
 * 2. If Disabled is true, returns { disabled: true, products: [] }.
 * 3. If explicit Products[] are specified, returns explicit products.
 * 4. Otherwise resolves source recipe (Blueprint or MachineRecipe):
 *    - Excludes virtual ingredients (names starting with '$', e.g. $health, $power).
 *    - Scales ingredient quantity by return percent with Math.floor.
 *    - Omits ingredients whose calculated quantity is 0.
 *    - If all ingredients round down to 0, marks disabled: true with empty products.
 */
export function calculateDisassemblyReturn(
  itemId: string,
  config: DisassemblyConfig,
  lookup: BlueprintLookup | RecipeLookupFn
): CalculatedDisassemblyReturn | null {
  const itemConfig = (config.Items ?? []).find((i) => i.Item === itemId);
  const defaultPercent = config.DefaultReturnPercent ?? 50;
  const defaultDuration = config.DefaultDurationSec ?? 10;

  // 1. Explicitly disabled in config
  if (itemConfig?.Disabled) {
    return {
      disabled: true,
      inputQuantity: itemConfig.InputQuantity ?? 1,
      durationSec: itemConfig.DurationSec ?? defaultDuration,
      returnPercent: itemConfig.ReturnPercent ?? defaultPercent,
      products: [],
    };
  }

  // 2. Explicit Products override in config
  if (itemConfig?.Products && itemConfig.Products.length > 0) {
    const products = itemConfig.Products.filter((p) => p.Quantity > 0);
    return {
      disabled: false,
      inputQuantity: itemConfig.InputQuantity ?? 1,
      durationSec: itemConfig.DurationSec ?? defaultDuration,
      returnPercent: itemConfig.ReturnPercent ?? 100,
      products,
    };
  }

  // 3. Recipe lookup
  const getRecipe = typeof lookup === 'function' ? lookup : (id: string) => lookup.getBlueprint(id);
  const recipe = getRecipe(itemId);
  if (!recipe) {
    if (itemConfig) {
      return {
        disabled: itemConfig.Disabled ?? true,
        inputQuantity: itemConfig.InputQuantity ?? 1,
        durationSec: itemConfig.DurationSec ?? defaultDuration,
        returnPercent: itemConfig.ReturnPercent ?? defaultPercent,
        products: [],
      };
    }
    return null;
  }

  const returnPercent = itemConfig?.ReturnPercent ?? defaultPercent;
  const durationSec =
    itemConfig?.DurationSec ?? ('DurationSec' in recipe && typeof recipe.DurationSec === 'number' ? recipe.DurationSec : defaultDuration);

  let inputQuantity = itemConfig?.InputQuantity ?? 1;
  const rawIngredients: RecipeItem[] = [];

  if ('Ingredients' in recipe && Array.isArray((recipe as BlueprintJSON).Ingredients)) {
    // BlueprintJSON
    const bp = recipe as BlueprintJSON;
    inputQuantity = itemConfig?.InputQuantity ?? bp.Product?.Quantity ?? 1;
    rawIngredients.push(...bp.Ingredients);
  } else if ('Ingredient' in recipe && (recipe as ProcessingRecipe).Ingredient) {
    // ProcessingRecipe
    const proc = recipe as ProcessingRecipe;
    inputQuantity = itemConfig?.InputQuantity ?? proc.Product?.Quantity ?? 1;
    rawIngredients.push(proc.Ingredient);
  }

  const products: DisassemblyProductJSON[] = [];
  for (const ing of rawIngredients) {
    if (ing.Item.startsWith('$')) {
      // Exclude virtual items like $health, $power
      continue;
    }
    const qty = Math.floor(ing.Quantity * (returnPercent / 100));
    if (qty > 0) {
      products.push({ Item: ing.Item, Quantity: qty });
    }
  }

  const disabled = products.length === 0;

  return {
    disabled,
    inputQuantity,
    durationSec,
    returnPercent,
    products,
  };
}
