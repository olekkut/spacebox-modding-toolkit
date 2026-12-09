// Shared 3D Design state that windows listen to (docs/architecture/ui-modules.md, section 3.2).
//
// Migration: the matching `StudioContext` fields are bridged to these slices, so the existing modules still read and
// write `ctx.colorHex` etc. while every change now reaches the slice's listeners.

import type { TextureLayer } from '../../core/model-studio';
import { bridgeField, createSlice, type Slice } from '../state/slice';
import type { DrawTool, ViewportTool } from './studio-state-and-shell';

export interface StudioToolState {
  editMode: 'edit' | 'paint';
  vpTool: ViewportTool;
  drawTool: DrawTool;
  brushSize: number;
  colorHex: string;
  /** Texture layer being painted (mirrors `store.activeLayer`). */
  layer: TextureLayer;
}

export interface StudioState {
  tool: Slice<StudioToolState>;
}

export function createStudioState(layer: TextureLayer = 'on'): StudioState {
  return {
    tool: createSlice<StudioToolState>({
      editMode: 'edit',
      vpTool: 'translate',
      drawTool: 'pencil',
      brushSize: 1,
      colorHex: '#e8a321',
      layer,
    }),
  };
}

/** Context fields that now live in `state.tool`. */
const BRIDGED: ReadonlyArray<keyof StudioToolState> = ['editMode', 'vpTool', 'drawTool', 'brushSize', 'colorHex'];

export function bridgeStudioState(ctx: object, state: StudioState): void {
  for (const f of BRIDGED) bridgeField(ctx, f, state.tool, f);
}
