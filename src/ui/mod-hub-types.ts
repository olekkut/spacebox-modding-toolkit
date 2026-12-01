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
