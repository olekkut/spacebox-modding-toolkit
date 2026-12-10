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

/** Toolbars plugins can add buttons to (core/plugins/types.ts, `PluginToolbarSlot`). */
export type TextureToolbarSlot = 'studio.texture.paint' | 'studio.texture.edit';

const pluginItems = new Map<TextureToolbarSlot, readonly string[]>();
const pluginListeners = new Set<() => void>();

/** Sets the plugin command ids shown on a toolbar (the 3D Design plugin bridge calls this). */
export function setPluginToolbarItems(slot: TextureToolbarSlot, ids: readonly string[]): void {
  const prev = pluginItems.get(slot) ?? [];
  if (prev.length === ids.length && prev.every((id, i) => id === ids[i])) return;
  if (ids.length) pluginItems.set(slot, [...ids]);
  else pluginItems.delete(slot);
  for (const fn of [...pluginListeners]) fn();
}

/** Runs `fn` when plugins change a toolbar's buttons. Returns the remover. */
export function onPluginToolbarChange(fn: () => void): () => void {
  pluginListeners.add(fn);
  return () => pluginListeners.delete(fn);
}

/** The texture toolbar for a mode. Plugin buttons come right after the first group, so they stay in the row. */
export function textureToolbarFor(mode: 'edit' | 'paint'): readonly ToolbarItem[] {
  const base = mode === 'paint' ? PAINT_TOOLBAR : EDIT_TOOLBAR;
  const extra = pluginItems.get(mode === 'paint' ? 'studio.texture.paint' : 'studio.texture.edit') ?? [];
  if (!extra.length) return base;
  const cut = base.indexOf('|') + 1;
  return [...base.slice(0, cut), ...extra, '|', ...base.slice(cut)];
}
