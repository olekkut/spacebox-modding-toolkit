// Shared state of the Tutorials section's panels (docs/architecture/ui-modules.md, Mod IDE step 3: one panel per list).

import type { TutorialJSON, TutorialTaskJSON } from '../../../core/tutorials';
import type { StudioStore } from '../../studio-store';
import type { ModHubCallbacks } from '../../mod-hub-types';

/** Which tutorial, chapter and step are open. `stepIndex` null: the chapter itself is selected. */
export interface TutorialSelection {
  tutorialId: string | null;
  chapterIndex: number;
  stepIndex: number | null;
}

/** What the tree and the inspector share with the Tutorials tab host. */
export interface TutorialEditorContext {
  readonly store: StudioStore;
  readonly cb: ModHubCallbacks;
  readonly sel: TutorialSelection;
  /** Last saved copy of each tutorial: the `before` of its next undo entry. */
  readonly lastSaved: Map<string, TutorialJSON>;
  /** Records an undo entry for the tutorial's current state. */
  save(tutId: string, desc: string): void;
  /** Redraws the whole section (top bar, tree and inspector). */
  render(): void;
}

/** Ids of every step in a tutorial: steps are told apart by id across chapters. */
export function stepIdTaken(tut: TutorialJSON): (id: string) => boolean {
  const ids = new Set((tut.Chapters ?? []).flatMap((c) => (c.Steps ?? []).map((s) => s.Id)));
  return (id) => ids.has(id);
}

export const ALL_26_TASK_TYPES: string[] = [
  'press',
  'hold',
  'wait',
  'look',
  'move',
  'ship_travel',
  'stat',
  'place_block',
  'destroy_block',
  'pickup',
  'craft',
  'process',
  'use_item',
  'use_block',
  'bind_ship_part',
  'create_waypoint',
  'have_item',
  'equip',
  'open_ui',
  'select_hotbar',
  'toggle',
  'pilot',
  'ship_camera',
  'enter_gravity',
  'all_of',
  'any_of',
];

export function createDefaultTask(type: string): TutorialTaskJSON {
  switch (type) {
    case 'press':
      return { Type: 'press', Action: 'use' };
    case 'hold':
      return { Type: 'hold', Action: 'jump', Seconds: 2 };
    case 'wait':
      return { Type: 'wait', Seconds: 3 };
    case 'look':
      return { Type: 'look', Degrees: 90 };
    case 'move':
      return { Type: 'move', Distance: 10 };
    case 'ship_travel':
      return { Type: 'ship_travel', Distance: 50 };
    case 'stat':
      return { Type: 'stat', Stat: 'health', Delta: 10 };
    case 'place_block':
      return { Type: 'place_block', Block: 'hull_iron', Count: 1 };
    case 'destroy_block':
      return { Type: 'destroy_block', Block: 'hull_iron', Count: 1 };
    case 'pickup':
      return { Type: 'pickup', Item: 'iron_ore', Count: 1 };
    case 'craft':
      return { Type: 'craft', Item: 'iron_plate', Count: 1 };
    case 'process':
      return { Type: 'process', Machine: 'furnace', Item: 'iron_ingot', Count: 1 };
    case 'use_item':
      return { Type: 'use_item', Item: 'repair_kit', Count: 1 };
    case 'use_block':
      return { Type: 'use_block', Block: 'crafting_table', Count: 1 };
    case 'bind_ship_part':
      return { Type: 'bind_ship_part', Count: 1 };
    case 'create_waypoint':
      return { Type: 'create_waypoint', Label: 'New Waypoint' };
    case 'have_item':
      return { Type: 'have_item', Item: 'iron_plate', Count: 1 };
    case 'equip':
      return { Type: 'equip', Item: 'spacesuit_helmet', Slot: 'helmet' };
    case 'open_ui':
      return { Type: 'open_ui', Window: 'inventory' };
    case 'select_hotbar':
      return { Type: 'select_hotbar', Item: 'mining_drill' };
    case 'toggle':
      return { Type: 'toggle', What: 'flashlight', State: true };
    case 'pilot':
      return { Type: 'pilot', Flight: true };
    case 'ship_camera':
      return { Type: 'ship_camera' };
    case 'enter_gravity':
      return { Type: 'enter_gravity' };
    case 'all_of':
      return { Type: 'all_of', Tasks: [{ Type: 'press', Action: 'use' }] };
    case 'any_of':
      return { Type: 'any_of', Tasks: [{ Type: 'press', Action: 'use' }] };
    default:
      return { Type: 'press', Action: 'use' };
  }
}
