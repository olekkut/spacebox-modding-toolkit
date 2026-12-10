// Shared by the Recipes section's tab panels (docs/architecture/ui-modules.md, Mod IDE step 3: one panel per list).

import { escapeHtml } from '../../../core/syntax-highlight';
import type { StudioStore } from '../../studio-store';
import type { ModHubCallbacks } from '../../mod-hub-types';
import type { ProgressiveBatchHandle } from '../../components/progress-bar';

export const INITIAL_RECIPE_BATCH = 56;
export const RECIPE_CHUNK_SIZE = 64;

/** What a Recipes tab panel shares with the tab host. */
export interface RecipesContext {
  readonly store: StudioStore;
  readonly cb: ModHubCallbacks;
  /** The long list still loading in batches: the host cancels it on the next render. */
  readonly progress: { handle: ProgressiveBatchHandle | null; complete: boolean };
  readonly destroyed: boolean;
  /** Bumped on every store change: keys the blueprint search index. */
  readonly storeRev: number;
  /** Fills a lazy icon slot once it scrolls into view. */
  observeIcon(slot: HTMLElement): void;
  /** The tab is fully drawn: switching back to the section can reuse it. */
  markRendered(): void;
  /** Redraws the section. */
  render(): void;
}

/** What the Raw JSON button opens for the open tab. */
export interface RawJsonTarget {
  filePath: string;
  value: unknown;
  apply(parsed: object): void;
}

/** Fast non-blocking icon slot: uses store.iconCache when warm, otherwise defers WebGL/PNG decode to IntersectionObserver. */
export function iconHtml(store: StudioStore, id: string, size = 20): string {
  if (!id) {
    return `<span style="display:inline-block;width:${size}px;height:${size}px;background:var(--panel3);border:1px solid var(--line2);flex-shrink:0;"></span>`;
  }
  const cachedItem = store.iconCache.get(`i:${id}`);
  const cachedBlock = store.iconCache.get(`b:${id}`);
  const hit = cachedItem || cachedBlock || '';
  if (hit) {
    return `<img src="${escapeHtml(hit)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;image-rendering:pixelated;flex-shrink:0;" />`;
  }
  return `<span class="rcp-lazy-icon" data-icon-id="${escapeHtml(id)}" data-icon-size="${size}" style="display:inline-block;width:${size}px;height:${size}px;background:var(--panel3);border:1px solid var(--line2);flex-shrink:0;"></span>`;
}

/** Visual equation bar: [icon] xN [icon] xM -> [icon] xK, with an optional trailing time. */
export function eqHtml(store: StudioStore, inputs: Array<{ Item?: string; Quantity?: number }>, output: { Item?: string; Quantity?: number } | undefined, seconds?: number): string {
  const part = (e: { Item?: string; Quantity?: number }) =>
    `<span style="display:inline-flex;align-items:center;gap:4px;">${iconHtml(store, e.Item ?? '', 28)}<span class="mono" style="color:var(--dim);">x${escapeHtml(e.Quantity ?? 1)}</span></span>`;
  return `<div class="rcp-eq" style="display:flex;align-items:center;gap:10px;padding:6px 8px;flex-wrap:wrap;">${inputs.map(part).join('')}<span style="color:var(--dim);">-&gt;</span>${output ? part(output) : ''}${seconds !== undefined ? `<span class="mono" style="color:var(--dim);">${seconds}s</span>` : ''}</div>`;
}
