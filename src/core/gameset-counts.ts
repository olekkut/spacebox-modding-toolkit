// Exact workspace entity counts shared across Overview, Mod IDE sidebar badges, header, and status bar.
// Pure logic: no DOM, no Three.js.

import type { StudioWorkspace } from './workspace/workspace-types';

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
  /** Additional picture sprites when not already included inside `itemSprites`. */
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

export interface Workspace016Counts {
  structures: number;
  presets: number;
  languages: number;
  hasShipPhysics: boolean;
}

export interface FullWorkspaceCounts extends OverviewCounts, Workspace016Counts {}

/** Engine-internal built-in primitives/tools outside GameSet folders (kept as reference metadata only). */
export const BASE_GAMESET_CONTRIBUTION = {
  blocks: 2,
  /** Editor tool items (camera point, copy, eraser, fill). */
  toolItems: 4,
  sounds: 28,
  blockTextures: 1,
  toolSprites: 4,
} as const;

function nonNegInt(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

/**
 * Computes exact entity counts for the opened GameSet or Extension Mod so Overview,
 * sidebar badges, header pills, and status bar always report identical numbers.
 */
export function computeOverviewCounts(i: CountInputs): OverviewCounts {
  return {
    blocks: nonNegInt(i.blocks),
    items: nonNegInt(i.items),
    projectiles: nonNegInt(i.projectiles),
    blueprints: nonNegInt(i.blueprints),
    recipeTypes: nonNegInt(i.recipeTypes),
    mobs: nonNegInt(i.mobs),
    sounds: nonNegInt(i.sounds),
    blockTextures: nonNegInt(i.blockTextures),
    itemSprites: nonNegInt(i.itemSprites) + nonNegInt(i.pictureSprites ?? 0),
  };
}

function sizeOfCollection(col: unknown): number {
  if (!col) return 0;
  if (col instanceof Map) return col.size;
  if (Array.isArray(col)) return col.length;
  if (typeof col === 'object') return Object.keys(col as Record<string, unknown>).length;
  return 0;
}

/** Computes exact `OverviewCounts` directly from a `StudioWorkspace` snapshot. */
export function computeWorkspaceCounts(ws: StudioWorkspace): OverviewCounts {
  return computeOverviewCounts({
    extendsMod: ws.extendsMod ?? '',
    modId: ws.modId ?? '',
    blocks: Array.isArray(ws.projects) ? ws.projects.length : 0,
    items: sizeOfCollection(ws.items),
    projectiles: sizeOfCollection(ws.projectiles),
    blueprints: sizeOfCollection(ws.blueprints),
    recipeTypes: sizeOfCollection(ws.machineRecipes),
    mobs: sizeOfCollection(ws.mobs),
    sounds: sizeOfCollection(ws.soundFiles),
    blockTextures: sizeOfCollection(ws.blockTextures),
    itemSprites: sizeOfCollection(ws.itemSprites),
  });
}

/** Computes exact Spacebox `0.1.6` workspace entity counts (`Structures`, `Presets`, `Languages`, `ships.json`). */
export function computeWorkspace016Counts(ws: StudioWorkspace): Workspace016Counts {
  return {
    structures: sizeOfCollection(ws.structures),
    presets: sizeOfCollection(ws.presets),
    languages: sizeOfCollection(ws.languages),
    hasShipPhysics: Boolean(ws.shipPhysics && typeof ws.shipPhysics === 'object' && !Array.isArray(ws.shipPhysics)),
  };
}

/** Computes combined `OverviewCounts` + Spacebox `0.1.6` entity counts from a `StudioWorkspace` snapshot. */
export function computeFullWorkspaceCounts(ws: StudioWorkspace): FullWorkspaceCounts {
  return {
    ...computeWorkspaceCounts(ws),
    ...computeWorkspace016Counts(ws),
  };
}

