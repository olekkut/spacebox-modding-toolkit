// Pure TypeScript models and schemas for Tutorials (Chapters, Steps, 26 Task Types, Token substitution).
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

import type { EquipmentSlot } from './items';

export interface TutorialRewardJSON {
  Item: string;
  Count: number;
  [key: string]: unknown;
}

// All 26 specific task interfaces
export interface TaskPress { Type: 'press'; Action: string; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskHold { Type: 'hold'; Action: string; Seconds: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskWait { Type: 'wait'; Seconds: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskLook { Type: 'look'; Degrees: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskMove { Type: 'move'; Distance: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskShipTravel { Type: 'ship_travel'; Distance: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskStat { Type: 'stat'; Stat: string; Delta: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskPlaceBlock { Type: 'place_block'; Block?: string; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskDestroyBlock { Type: 'destroy_block'; Block?: string; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskPickup { Type: 'pickup'; Item?: string; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskCraft { Type: 'craft'; Item?: string; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskProcess { Type: 'process'; Machine?: string; Item?: string; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskUseItem { Type: 'use_item'; Item?: string; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskUseBlock { Type: 'use_block'; Block?: string; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskBindShipPart { Type: 'bind_ship_part'; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskCreateWaypoint { Type: 'create_waypoint'; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskHaveItem { Type: 'have_item'; Item?: string; Count?: number; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskEquip { Type: 'equip'; Item?: string; Slot?: EquipmentSlot | string; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskOpenUI { Type: 'open_ui'; Window: string; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskSelectHotbar { Type: 'select_hotbar'; Item: string; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskToggle { Type: 'toggle'; What: 'magnet' | 'flashlight' | string; State: boolean; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskPilot { Type: 'pilot'; Flight?: boolean; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskShipCamera { Type: 'ship_camera'; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskEnterGravity { Type: 'enter_gravity'; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskAllOf { Type: 'all_of'; Tasks: TutorialTaskJSON[]; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }
export interface TaskAnyOf { Type: 'any_of'; Tasks: TutorialTaskJSON[]; Label?: string; Optional?: boolean; Icon?: string; [key: string]: unknown; }

export type TutorialTaskJSON =
  | TaskPress
  | TaskHold
  | TaskWait
  | TaskLook
  | TaskMove
  | TaskShipTravel
  | TaskStat
  | TaskPlaceBlock
  | TaskDestroyBlock
  | TaskPickup
  | TaskCraft
  | TaskProcess
  | TaskUseItem
  | TaskUseBlock
  | TaskBindShipPart
  | TaskCreateWaypoint
  | TaskHaveItem
  | TaskEquip
  | TaskOpenUI
  | TaskSelectHotbar
  | TaskToggle
  | TaskPilot
  | TaskShipCamera
  | TaskEnterGravity
  | TaskAllOf
  | TaskAnyOf;

export interface TutorialStepJSON {
  Id: string;
  Title: string;
  Text: string;
  Hint?: string;
  Icon?: string;
  Skippable?: boolean;
  RequiresGameMode?: string;
  Delay?: number;
  ReadSeconds?: number;
  CompleteSound?: string;
  Reward?: TutorialRewardJSON[];
  Tasks: TutorialTaskJSON[];
  [key: string]: unknown;
}

export interface TutorialChapterJSON {
  Id: string;
  Title: string;
  Icon?: string;
  Optional?: boolean;
  Reward?: TutorialRewardJSON[];
  Steps: TutorialStepJSON[];
  [key: string]: unknown;
}

export interface TutorialJSON {
  Id: string;
  Name: string;
  Description?: string;
  GameModes?: string[];
  Order?: number;
  Chapters: TutorialChapterJSON[];
  [key: string]: unknown;
}

/**
 * Replaces tutorial tokens:
 * - {key:action} -> key binding human name in brackets, e.g. [Space]
 * - {item:id} -> item display name
 * - {block:id} -> block display name
 * - {target} -> target string ('Objective' or targetCount)
 * - {target:id} -> target display name
 */
export function substituteTutorialTokens(
  text: string,
  keyBindings: Record<string, string> | ((action: string) => string | undefined) = {},
  itemNames: Record<string, string> | Map<string, string> | ((id: string) => string | undefined) = {},
  blockNames: Record<string, string> | Map<string, string> | ((id: string) => string | undefined) = {},
  targets: Record<string, string> | Map<string, string> | ((id: string) => string | undefined) = {}
): string {
  const resolve = (source: unknown, key: string | undefined, fallback: string): string => {
    if (!key) return fallback;
    if (typeof source === 'function') {
      const res = source(key);
      return res !== undefined && res !== '' ? String(res) : fallback;
    }
    if (source instanceof Map) {
      const res = source.get(key);
      return res !== undefined && res !== '' ? String(res) : fallback;
    }
    if (source && typeof source === 'object') {
      const res = (source as Record<string, unknown>)[key];
      return res !== undefined && res !== '' ? String(res) : fallback;
    }
    return fallback;
  };

  return text.replace(/\{(\w+)(?::([^}]+))?\}/g, (match, type, arg) => {
    switch (type) {
      case 'key':
        return `[${resolve(keyBindings, arg, arg ?? 'Key')}]`;
      case 'item':
        return resolve(itemNames, arg, arg ?? 'Item');
      case 'block':
        return resolve(blockNames, arg, arg ?? 'Block');
      case 'target':
        return arg ? resolve(targets, arg, arg) : 'Objective';
      default:
        return match;
    }
  });
}

/**
 * Reorders a step within a tutorial chapter from fromIdx to toIdx.
 */
export function reorderTutorialSteps(
  chapter: TutorialChapterJSON,
  fromIdx: number,
  toIdx: number
): TutorialChapterJSON {
  if (fromIdx < 0 || fromIdx >= chapter.Steps.length || toIdx < 0 || toIdx >= chapter.Steps.length) {
    throw new Error(`Invalid step reorder indices: from ${fromIdx} to ${toIdx}`);
  }
  const newSteps = [...chapter.Steps];
  const [removed] = newSteps.splice(fromIdx, 1);
  newSteps.splice(toIdx, 0, removed!);
  return {
    ...chapter,
    Steps: newSteps,
  };
}
