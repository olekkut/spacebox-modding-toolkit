// Mod IDE shared state (docs/architecture/ui-modules.md, Mod IDE step 2): the open section and the selected entry of
// the sections that have a list, as slices. The hub and the sections keep reading and writing their own fields; those
// fields are accessors over these slices (`bridgeField`), so every change reaches the listeners.

import { createSlice, type Slice } from '../state/slice';
import type { ModHubSection } from '../mod-hub-types';

export interface ModSectionState {
  section: ModHubSection;
}

export interface ModSelectionState {
  /** Index of the selected block in the workspace's block list. */
  blockIndex: number;
  /** Selected item id, or null. */
  itemId: string | null;
  /** Selected mob id, or null. */
  mobId: string | null;
  /** Selected projectile id, or null. */
  projectileId: string | null;
}

export interface ModState {
  section: Slice<ModSectionState>;
  selection: Slice<ModSelectionState>;
}

export function createModState(): ModState {
  return {
    section: createSlice<ModSectionState>({ section: 'overview' }),
    selection: createSlice<ModSelectionState>({ blockIndex: 0, itemId: null, mobId: null, projectileId: null }),
  };
}

/** One action of a section: whether it can run now, running it, and for a toggle whether it is on. */
export interface EntryAction {
  enabled(): boolean;
  run(): void;
  checked?(): boolean;
}

/**
 * The list actions a section offers to the Mod IDE commands (New, Duplicate, Delete, Move Up / Down). One the section
 * leaves out is greyed out in the ribbon while that section is open.
 */
export interface EntryActions {
  new?: EntryAction;
  duplicate?: EntryAction;
  delete?: EntryAction;
  moveUp?: EntryAction;
  moveDown?: EntryAction;
  /** Inspector and preview actions. Unlike the list actions, one a section leaves out is still found by its label. */
  edit3d?: EntryAction;
  inactive?: EntryAction;
  wireframe?: EntryAction;
  turntable?: EntryAction;
  rawJson?: EntryAction;
  reset?: EntryAction;
  doorTest?: EntryAction;
}

export type EntryActionKind = keyof EntryActions;

/** Just the list actions (New, Duplicate, Delete, Move Up / Down). */
export type ListActions = Pick<EntryActions, 'new' | 'duplicate' | 'delete' | 'moveUp' | 'moveDown'>;

/** The list actions: a section that offers list actions has the ones it leaves out greyed out. */
export const LIST_ACTION_KINDS: ReadonlySet<EntryActionKind> = new Set(['new', 'duplicate', 'delete', 'moveUp', 'moveDown']);
