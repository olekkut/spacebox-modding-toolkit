// Ship Builder shared state (docs/architecture/ui-modules.md, Ship Builder step 2): the tool, the selection and the
// view, as slices. The builder keeps reading and writing its own state fields (`S.tool`, `S.placeId`, `S.selection`);
// those fields are accessors over these slices (`bridgeField`), so every change reaches the listeners.

import { bridgeField, createSlice, type Slice } from '../state/slice';
import type { Tool } from '../../viewer/viewer';

export interface ShipToolState {
  tool: Tool;
}

/** The picked source row (`key` is a block id or a material family; `ids` the Minecraft ids it covers). */
export interface ShipSourceSelection {
  key: string;
  ids: string[];
  props: Record<string, string>;
}

export interface ShipSelectionState {
  /** The picked source row, or null. */
  source: ShipSourceSelection | null;
  /** The Spacebox block the Place tool attaches, or null. */
  placeId: string | null;
  /** Its facing (index into `DIR_NAMES`: Down, Up, Left, Right, Back, Forward) and roll (quarter turns). */
  placeDir: number;
  placeRot: number;
}

export interface ShipViewState {
  /** The viewport turntable. */
  autoRotate: boolean;
}

export interface ShipState {
  tool: Slice<ShipToolState>;
  selection: Slice<ShipSelectionState>;
  view: Slice<ShipViewState>;
}

export function createShipState(): ShipState {
  return {
    tool: createSlice<ShipToolState>({ tool: 'remap' }),
    selection: createSlice<ShipSelectionState>({ source: null, placeId: null, placeDir: 5, placeRot: 0 }),
    view: createSlice<ShipViewState>({ autoRotate: false }),
  };
}

/** Turns the builder's own `tool`, `placeId`, `placeDir`, `placeRot` and `selection` fields into accessors over the slices. */
export function bridgeShipState(builderState: object, state: ShipState): void {
  bridgeField(builderState, 'tool', state.tool, 'tool');
  bridgeField(builderState, 'placeId', state.selection, 'placeId');
  bridgeField(builderState, 'placeDir', state.selection, 'placeDir');
  bridgeField(builderState, 'placeRot', state.selection, 'placeRot');
  bridgeField(builderState, 'selection', state.selection, 'source');
}
