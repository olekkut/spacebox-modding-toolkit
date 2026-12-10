// Ship Builder layout (docs/architecture/ui-modules.md, Ship Builder step 4): the source list (left) and the settings
// column (right) are open or folded, one at a time or by a preset. The column splitters keep the choice and the widths
// in the saved window layout, so the layout comes back on the next visit.

import type { Command } from '../commands/registry';

export type ShipColumn = 'source' | 'settings';

/** The builder's two side columns. */
export interface ShipLayout {
  isOpen(column: ShipColumn): boolean;
  setOpen(column: ShipColumn, open: boolean): void;
}

export interface ShipLayoutPreset {
  id: string;
  label: string;
  title: string;
  source: 'open' | 'folded';
  settings: 'open' | 'folded';
}

export const SHIP_LAYOUT_PRESETS: readonly ShipLayoutPreset[] = [
  { id: 'ships.layout.all', label: 'Layout: All Columns', title: 'Show the source list and the settings column', source: 'open', settings: 'open' },
  { id: 'ships.layout.source', label: 'Layout: Source and View', title: 'Show the source list, fold the settings column', source: 'open', settings: 'folded' },
  { id: 'ships.layout.viewport', label: 'Layout: Viewport Only', title: 'Fold both side columns', source: 'folded', settings: 'folded' },
];

/** Applies a preset's columns. */
export function applyShipLayout(layout: ShipLayout, preset: Pick<ShipLayoutPreset, 'source' | 'settings'>): void {
  layout.setOpen('source', preset.source === 'open');
  layout.setOpen('settings', preset.settings === 'open');
}

/** The column toggles and the built-in layout presets, as commands. `layout()` is null until the builder exists. */
export function createShipLayoutCommands(layout: () => ShipLayout | null): Command[] {
  const toggle = (column: ShipColumn, id: string, label: string, title: string): Command => ({
    id,
    label,
    title,
    enabled: () => Boolean(layout()),
    checked: () => Boolean(layout()?.isOpen(column)),
    run: () => {
      const l = layout();
      l?.setOpen(column, !l.isOpen(column));
    },
  });
  return [
    toggle('source', 'ships.layout.sourceList', 'Source List', 'Show or fold the list of blocks in the structure'),
    toggle('settings', 'ships.layout.settings', 'Settings Column', 'Show or fold the block picker and settings column'),
    ...SHIP_LAYOUT_PRESETS.map((p): Command => ({
      id: p.id,
      label: p.label,
      title: p.title,
      enabled: () => Boolean(layout()),
      checked: () => {
        const l = layout();
        return Boolean(l && l.isOpen('source') === (p.source === 'open') && l.isOpen('settings') === (p.settings === 'open'));
      },
      run: () => {
        const l = layout();
        if (l) applyShipLayout(l, p);
      },
    })),
  ];
}
