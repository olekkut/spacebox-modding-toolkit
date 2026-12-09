// Mod IDE sections as module panels (docs/architecture/ui-modules.md, Mod IDE step 3). Each section is a panel
// definition: the hub mounts it into the section's frame on the first visit, asks it to refresh on later visits, and
// disposes it with the workspace. Sections still built as one class (src/ui/panels/*) are wrapped by `sectionPanel`;
// as a section is split up, its definition is what changes, not the hub.

import { DisassemblyPanel } from '../panels/disassembly-panel';
import { LootPanel } from '../panels/loot-panel';
import { SoundsPanel } from '../panels/sounds-panel';
import { preserveRender } from '../components/render-preserve';
import type { ModHubCallbacks, ModHubSection } from '../mod-hub-types';
import type { StudioStore } from '../studio-store';
import type { PanelDef, PanelInstance } from '../workspace/panel';
import type { EntryActions } from './mod-state';

/** What a section class offers today (`src/ui/panels/*`). */
export interface SectionObject {
  render(): void;
  destroy(): void;
  /** First draw plus event wiring, for sections that have one. */
  mount?(): void;
  /** Shows the DOM kept from the last visit; false when it has to be drawn again. */
  activateCached?(): boolean;
  entryActions?(): EntryActions;
}

export interface SectionPanelInstance extends PanelInstance {
  /** Draws the section again, or shows its kept DOM on a tab switch. True when the kept DOM was reused. */
  refresh(fromTabSwitch: boolean): boolean;
  /** The section's list actions (New, Duplicate, ...), when it offers them. */
  entryActions(): EntryActions | null;
}

export interface SectionPanelDef extends PanelDef {
  section: ModHubSection;
  mount(host: HTMLElement): SectionPanelInstance;
}

/** Wraps a section class as a panel. `firstDraw`: `mount` for sections that wire themselves there, else `render`. */
export function sectionPanel(
  meta: { section: ModHubSection; title: string },
  create: (host: HTMLElement) => SectionObject,
  firstDraw: 'mount' | 'render',
): SectionPanelDef {
  return {
    id: `mod.${meta.section}`,
    title: meta.title,
    section: meta.section,
    mount(host) {
      const obj = create(host);
      // Redraws keep scroll positions, open boxes and focus (and skip while the frame is hidden).
      preserveRender(obj as never, host);
      if (firstDraw === 'mount' && obj.mount) obj.mount();
      else obj.render();
      return {
        refresh(fromTabSwitch) {
          if (fromTabSwitch && obj.activateCached?.()) return true;
          obj.render();
          return false;
        },
        entryActions: () => obj.entryActions?.() ?? null,
        dispose: () => obj.destroy(),
      };
    },
  };
}

/** Sections already mounted as panels. The others are still created by the hub directly. */
export function modSectionPanels(store: StudioStore, cb: ModHubCallbacks): SectionPanelDef[] {
  return [
    sectionPanel({ section: 'disassembly', title: 'Disassembly' }, (host) => new DisassemblyPanel(host, store, cb), 'mount'),
    sectionPanel({ section: 'loot', title: 'Loot' }, (host) => new LootPanel(host, store, cb), 'mount'),
    sectionPanel({ section: 'sounds', title: 'Sounds' }, (host) => new SoundsPanel(host, store, cb), 'render'),
  ];
}
