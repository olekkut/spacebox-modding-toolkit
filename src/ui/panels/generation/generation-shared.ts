// Shared by the World Generation section's tab panels (docs/architecture/ui-modules.md, Mod IDE step 3).

import type { StudioStore } from '../../studio-store';
import type { EntryActions } from '../../mod/mod-state';
import type { ModHubCallbacks } from '../../mod-hub-types';
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from '../../../core/generation';

export type GenerationSubTab =
  | 'asteroids'
  | 'biome_map'
  | 'biomes'
  | 'generator_settings'
  | 'structures';

/** What a Generation tab panel shares with the tab host. */
export interface GenerationContext {
  readonly store: StudioStore;
  readonly callbacks?: ModHubCallbacks;
  readonly activeSubTab: GenerationSubTab;
  readonly destroyed: boolean;
  /** Another section is open: the Generation section is hidden. */
  hidden(): boolean;
  /** Redraws the section. */
  render(): void;
}

/** What the Raw JSON button opens for the open tab. */
export interface GenRawJsonTarget {
  title: string;
  filePath: string;
  value: unknown;
  apply(parsed: object): void;
}

/** One tab of the Generation section. */
export interface GenerationTab {
  domKey(): string;
  html(): string;
  mount(stage: HTMLElement): void;
  entryActions(): EntryActions;
  /** Null: Raw JSON opens the generator settings. */
  rawJson(): GenRawJsonTarget | null;
}

export function saveAsteroidChange(store: StudioStore, id: string, description: string): void {
  const ast = store.entities.asteroids.get(id);
  if (!ast) return;
  const snap = JSON.parse(JSON.stringify(ast)) as AsteroidConfig;
  store.pushEntityChange({
    kind: 'generation',
    entityId: id,
    filePath: `Generation/Asteroids/${id}.json`,
    description,
    before: snap,
    after: JSON.parse(JSON.stringify(ast)) as AsteroidConfig,
  });
}

export function saveBiomeChange(store: StudioStore, id: string, description: string): void {
  const bio = store.entities.biomes.get(id);
  if (!bio) return;
  const snap = JSON.parse(JSON.stringify(bio)) as BiomeConfig;
  store.pushEntityChange({
    kind: 'generation',
    entityId: `biome:${id}`,
    filePath: `Generation/Biomes/${id}.json`,
    description,
    before: snap,
    after: JSON.parse(JSON.stringify(bio)) as BiomeConfig,
  });
}

export function saveGeneratorChange(store: StudioStore, description: string): void {
  const gen = store.entities.generatorSettings;
  if (!gen) return;
  const snap = JSON.parse(JSON.stringify(gen)) as GeneratorSettings;
  store.pushEntityChange({
    kind: 'generation',
    entityId: 'generator',
    filePath: 'Generation/generator.json',
    description,
    before: snap,
    after: JSON.parse(JSON.stringify(gen)) as GeneratorSettings,
  });
}
