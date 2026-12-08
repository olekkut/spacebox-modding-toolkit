// Where an item id is still mentioned across a mod, so deleting an item can say what it leaves pointing at nothing.

/** The parts of the loaded mod that can name an item. */
export interface ItemUseSources {
  blueprints?: ReadonlyMap<string, unknown>;
  machineRecipes?: ReadonlyMap<string, unknown>;
  disassemblyItems?: ReadonlyMap<string, unknown>;
  lootTables?: ReadonlyMap<string, unknown>;
  mobs?: ReadonlyMap<string, unknown>;
  tutorials?: ReadonlyMap<string, unknown>;
  projectiles?: ReadonlyMap<string, unknown>;
  /** Blocks: their drop and recipe ingredients. */
  blocks?: ReadonlyArray<{ blockId: string; drop?: string; ingredients?: ReadonlyArray<{ item: string }> }>;
}

function mentions(value: unknown, id: string, depth = 0): boolean {
  if (value === id) return true;
  if (depth > 12 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((v) => mentions(v, id, depth + 1));
  return Object.values(value as Record<string, unknown>).some((v) => mentions(v, id, depth + 1));
}

/** Labels such as "recipe iron_plate" for every entry that names `id`, by key or anywhere in its JSON. */
export function findItemUses(src: ItemUseSources, id: string): string[] {
  const out: string[] = [];
  const scan = (label: string, map: ReadonlyMap<string, unknown> | undefined) => {
    for (const [key, v] of map ?? []) if (key === id || mentions(v, id)) out.push(`${label} ${key}`);
  };
  scan('recipe', src.blueprints);
  scan('machine recipes', src.machineRecipes);
  scan('disassembly', src.disassemblyItems);
  scan('loot table', src.lootTables);
  scan('mob', src.mobs);
  scan('tutorial', src.tutorials);
  scan('projectile', src.projectiles);
  for (const b of src.blocks ?? []) {
    if (b.drop === id || b.ingredients?.some((g) => g.item === id)) out.push(`block ${b.blockId}`);
  }
  return out;
}

/** "used by recipe a, loot table b and 3 more" for a status line. */
export function describeItemUses(uses: readonly string[], max = 4): string {
  if (!uses.length) return '';
  const shown = uses.slice(0, max);
  const more = uses.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0]!;
}
