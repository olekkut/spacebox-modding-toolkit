// Entity counts shown on the Overview page. They describe the loaded game state, i.e. the opened GameSet
// plus what the base GameSet it extends already provides (Default extends Empty), not just the opened folder.
// Pure logic: no DOM, no Three.js.

export interface CountInputs {
  extendsMod: string;
  modId: string;
  blocks: number;
  items: number;
  projectiles: number;
  blueprints: number;
  recipeTypes: number;
  mobs: number;
  sounds: number;
  blockTextures: number;
  itemSprites: number;
  /** Item sprites that belong to the Pictures item group are already inside `itemSprites`. */
  pictureSprites?: number;
}

export interface OverviewCounts {
  blocks: number;
  items: number;
  projectiles: number;
  blueprints: number;
  recipeTypes: number;
  mobs: number;
  sounds: number;
  blockTextures: number;
  itemSprites: number;
}

/** What the base GameSet chain contributes on top of the opened folder (measured on Spacebox 0.1.5.1). */
export const BASE_GAMESET_CONTRIBUTION = {
  blocks: 2,
  /** Editor tool items (camera point, copy, eraser, fill). */
  toolItems: 4,
  sounds: 28,
  blockTextures: 1,
  toolSprites: 4,
} as const;

const NO_BASE = { blocks: 0, toolItems: 0, sounds: 0, blockTextures: 0, toolSprites: 0 };

/** Only a GameSet that extends the Empty base gets its contribution added; other chains are counted as opened. */
export function computeOverviewCounts(i: CountInputs): OverviewCounts {
  const b = i.extendsMod.toLowerCase() === 'empty' ? BASE_GAMESET_CONTRIBUTION : NO_BASE;
  const blocks = i.blocks + b.blocks;
  return {
    blocks,
    // Every block is also an inventory item; editor tools are items too.
    items: i.items + blocks + b.toolItems,
    projectiles: i.projectiles,
    blueprints: i.blueprints,
    recipeTypes: i.recipeTypes,
    mobs: i.mobs,
    sounds: i.sounds + b.sounds,
    blockTextures: i.blockTextures + b.blockTextures,
    itemSprites: i.itemSprites + blocks + (i.pictureSprites ?? 0) + b.toolSprites,
  };
}
