// Pure TypeScript models and schemas for Blueprints, Processing Recipes, and Crafting Categories.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

export interface RecipeItem {
  Item: string; // item/block ID or virtual $health, $power
  Quantity: number; // 1-255
  [key: string]: unknown;
}

export interface BlueprintJSON {
  Product: RecipeItem;
  Ingredients: RecipeItem[];
  [key: string]: unknown;
}

export interface ProcessingRecipe {
  DurationSec: number;
  Ingredient: RecipeItem;
  Product: RecipeItem;
  [key: string]: unknown;
}

export interface MachineRecipeCatalog {
  Type: string; // 'furnace' | 'crusher' | string
  Recipes: ProcessingRecipe[];
  [key: string]: unknown;
}

export type MachineRecipeGroup = MachineRecipeCatalog;

export interface CraftingCategory {
  Id: string;
  Name: string;
  Icon: string;
  Row?: number; // 0 = auto
  Group?: string; // 'Blocks' | 'Items' | 'Ships'
  [key: string]: unknown;
}

export interface CraftingCategories {
  Categories: CraftingCategory[];
  [key: string]: unknown;
}

export type CraftingCategoriesJSON = CraftingCategories;
