// Mod IDE sections as module panels (docs/architecture/ui-modules.md, Mod IDE step 3). Each section is a panel
// definition: the hub mounts it into the section's frame on the first visit, asks it to refresh on later visits, and
// disposes it with the workspace. Sections still built as one class (src/ui/panels/*) are wrapped by `sectionPanel`;
// as a section is split up, its definition is what changes, not the hub.

import { AtlasesPanel } from '../panels/atlases-panel';
import { DisassemblyPanel } from '../panels/disassembly-panel';
import { GenerationPanel } from '../panels/generation-panel';
import { LootPanel } from '../panels/loot-panel';
import { PlayerPanel } from '../panels/player-panel';
import { ProjectilesPanel } from '../panels/projectiles-panel';
import { RecipesPanel } from '../panels/recipes-panel';
import { ShipsConfigPanel } from '../panels/ships-config-panel';
import { SoundsPanel } from '../panels/sounds-panel';
import { TexturePackPanel } from '../panels/texture-pack-panel';
import { TutorialsPanel } from '../panels/tutorials-panel';
import { bridgeField } from '../state/slice';
import { preserveRender } from '../components/render-preserve';
import type { ModHubCallbacks, ModHubSection } from '../mod-hub-types';
import type { StudioStore } from '../studio-store';
import type { PanelDef, PanelInstance } from '../workspace/panel';
import type { EntryActions, ModState } from './mod-state';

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

/** Sections mounted as panels. The others (Overview, Blocks, Items, Mobs, All Files) are still created by the hub. */
export function modSectionPanels(store: StudioStore, cb: ModHubCallbacks, state: ModState): SectionPanelDef[] {
  return [
    sectionPanel({ section: 'player', title: 'Player' }, (host) => new PlayerPanel(host, store, cb), 'mount'),
    sectionPanel({ section: 'projectiles', title: 'Projectiles' }, (host) => {
      const panel = new ProjectilesPanel(host, store, cb);
      // Its selection is shared state (selection.projectileId).
      bridgeField(panel, 'selectedId', state.selection, 'projectileId');
      return panel;
    }, 'mount'),
    sectionPanel({ section: 'ships', title: 'Ships' }, (host) => new ShipsConfigPanel(host, store, cb), 'mount'),
    sectionPanel({ section: 'recipes', title: 'Recipes' }, (host) => new RecipesPanel(host, store, cb), 'mount'),
    sectionPanel({ section: 'disassembly', title: 'Disassembly' }, (host) => new DisassemblyPanel(host, store, cb), 'mount'),
    sectionPanel({ section: 'loot', title: 'Loot' }, (host) => new LootPanel(host, store, cb), 'mount'),
    sectionPanel({ section: 'generation', title: 'Generation' }, (host) => new GenerationPanel(host, store, cb), 'render'),
    sectionPanel({ section: 'tutorials', title: 'Tutorials' }, (host) => new TutorialsPanel(host, store, cb), 'mount'),
    sectionPanel({ section: 'sounds', title: 'Sounds' }, (host) => new SoundsPanel(host, store, cb), 'render'),
    sectionPanel({ section: 'atlases', title: 'Atlases' }, (host) => new AtlasesPanel(host, store, cb), 'render'),
    sectionPanel({ section: 'pack', title: 'Texture Pack' }, (host) => new TexturePackPanel(host, store, cb), 'render'),
  ];
}
