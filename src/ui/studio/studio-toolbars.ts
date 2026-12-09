// The texture editor's one-row toolbar for each mode, as lists of command ids (docs/architecture/ui-modules.md,
// section 3.5). What does not fit the row goes into its More menu. The ribbon uses the same commands, so a button
// here and its ribbon twin always agree.

import type { ToolbarItem } from '../commands/command-toolbar';

export const PAINT_TOOLBAR: readonly ToolbarItem[] = [
  'studio.draw.pencil', 'studio.draw.glow', 'studio.draw.eraser', 'studio.draw.fill', 'studio.draw.eyedropper', '|',
  // Layers come before the shape tools so they stay in the row on narrow windows.
  'studio.layer.active', 'studio.layer.inactive', 'studio.layer.emissions', '|',
  'studio.draw.line', 'studio.draw.rect', 'studio.draw.circle', 'studio.draw.shade', 'studio.draw.noise',
  'studio.draw.shift', '|',
  'studio.brush.smaller', 'studio.brush.larger', '|',
  'studio.stamp.bevel', 'studio.stamp.rivets', 'studio.stamp.hazard', 'studio.layer.generateInactive',
];

export const EDIT_TOOLBAR: readonly ToolbarItem[] = [
  'studio.uv.auto', 'studio.uv.boxNet', '|',
  'studio.layer.active', 'studio.layer.inactive', 'studio.layer.emissions', '|',
  'studio.stamp.bevel', 'studio.stamp.rivets', 'studio.stamp.hazard', 'studio.layer.generateInactive',
];

export function textureToolbarFor(mode: 'edit' | 'paint'): readonly ToolbarItem[] {
  return mode === 'paint' ? PAINT_TOOLBAR : EDIT_TOOLBAR;
}
