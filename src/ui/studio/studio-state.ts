// Shared 3D Design state that windows listen to (docs/architecture/ui-modules.md, section 3.2).
//
// Migration: the matching `StudioContext` fields are bridged to these slices, so the existing modules still read and
// write `ctx.colorHex` etc. while every change now reaches the slice's listeners.

import type { StudioFaceName, TextureLayer } from '../../core/model-studio';
import { bridgeField, createSlice, type Slice } from '../state/slice';
import type { DrawTool, ViewportTool } from './studio-state-and-shell';

export interface StudioToolState {
  editMode: 'edit' | 'paint';
  vpTool: ViewportTool;
  drawTool: DrawTool;
  brushSize: number;
  /** Brush opacity, 0.05 to 1 (mirrors `ctx.brushOpacity`). */
  opacity: number;
  colorHex: string;
  /** Texture layer being painted (mirrors `store.activeLayer`). */
  layer: TextureLayer;
}

export interface StudioSelectionState {
  /** Selected part (mirrors `store.selectedPartId`). */
  partId: string | null;
  /** Face picked in the texture editor (mirrors `ctx.selectedFace`). */
  face: StudioFaceName | null;
}

/** What the pointer is over. Changes on every pointer move: listeners coalesce their redraws. */
export interface StudioHoverState {
  /** Texel under the pointer on the texture canvas (mirrors `ctx.hover2dPx`). */
  texel2d: readonly [number, number] | null;
  /** Texel under the pointer on the model (mirrors `ctx.hover3dTexel`). */
  texel3d: { readonly slotId: string; readonly px: number; readonly py: number; readonly face: string; readonly elementId?: string } | null;
}

export interface StudioState {
  tool: Slice<StudioToolState>;
  selection: Slice<StudioSelectionState>;
  hover: Slice<StudioHoverState>;
}

export function createStudioState(layer: TextureLayer = 'on'): StudioState {
  return {
    tool: createSlice<StudioToolState>({
      editMode: 'edit',
      vpTool: 'translate',
      drawTool: 'pencil',
      brushSize: 1,
      opacity: 1,
      colorHex: '#e8a321',
      layer,
    }),
    selection: createSlice<StudioSelectionState>({ partId: null, face: null }),
    hover: createSlice<StudioHoverState>({ texel2d: null, texel3d: null }),
  };
}

/** Context fields that now live in `state.tool`. */
const BRIDGED: ReadonlyArray<keyof StudioToolState> = ['editMode', 'vpTool', 'drawTool', 'brushSize', 'colorHex'];

export function bridgeStudioState(ctx: { store?: object }, state: StudioState): void {
  for (const f of BRIDGED) bridgeField(ctx, f, state.tool, f);
  bridgeField(ctx, 'brushOpacity', state.tool, 'opacity');
  bridgeField(ctx, 'selectedFace', state.selection, 'face');
  bridgeField(ctx, 'hover2dPx', state.hover, 'texel2d');
  bridgeField(ctx, 'hover3dTexel', state.hover, 'texel3d');
  // The store outlives the 3D Design window; a later window simply takes the bridge over.
  if (ctx.store) bridgeField(ctx.store, 'selectedPartId', state.selection, 'partId');
}
