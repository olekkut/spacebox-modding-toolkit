import type { TextureLayer } from '../core/model-studio';

export type ModHubSection =
  | 'overview'
  | 'player'
  | 'blocks'
  | 'items'
  | 'projectiles'
  | 'recipes'
  | 'disassembly'
  | 'loot'
  | 'mobs'
  | 'ships'
  | 'generation'
  | 'tutorials'
  | 'sounds'
  | 'atlases'
  | 'files'
  | 'pack';

export interface ModHubCallbacks {
  onOpenInStudio: (blockIndex: number, layer?: TextureLayer, paintMode?: boolean) => void;
  onOpenInShips: () => void;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
}

export interface ModHubCacheablePanel {
  render(): void;
  /** Re-activates preserved DOM in O(1) when workspace/entity revision is unchanged; returns true on cache hit. */
  activateCached?(): boolean;
  destroy(): void;
}
