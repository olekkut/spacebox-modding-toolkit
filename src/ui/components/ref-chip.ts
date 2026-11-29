// Object reference chip: a small icon of the referenced block/item next to its display name and ID.
import type { StudioStore } from '../studio-store';
import { iconSvg } from './icons';

export type RefKind = 'item' | 'block' | 'item_or_block' | 'projectile' | 'sound' | 'loot';

function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** HTML for a chip showing a 16px icon (or a monochrome kind icon), the display name, and the ID. */
export function refChipHtml(store: StudioStore, kind: RefKind, id: string, opts: { size?: number; showId?: boolean } = {}): string {
  const size = opts.size ?? 16;
  let name = id;
  let url = '';
  let glyph = 'fileImage';
  if (kind === 'item' || kind === 'block' || kind === 'item_or_block') {
    const item = store.entities.items.get(id);
    const proj = store.workspace.projects.find((p) => p.meta.blockId === id);
    if (item?.Name) name = item.Name;
    else if (proj?.meta.name) name = proj.meta.name;
    url = store.getIconUrl(id);
    glyph = proj ? 'cube' : 'fileImage';
  } else if (kind === 'projectile') {
    const c = store.entities.projectiles.get(id)?.Color;
    if (c) return chipShell(`<span style="width:${size}px;height:${size}px;background:rgb(${c.r},${c.g},${c.b});border:1px solid var(--line2);flex-shrink:0;"></span>`, name, id, opts.showId);
    glyph = 'fileJson';
  } else if (kind === 'sound') {
    glyph = 'fileAudio';
  } else {
    glyph = 'fileJson';
  }
  const icon = url
    ? `<img src="${esc(url)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;image-rendering:pixelated;flex-shrink:0;" />`
    : `<span style="width:${size}px;height:${size}px;display:inline-flex;align-items:center;justify-content:center;color:var(--dim);flex-shrink:0;">${iconSvg(glyph as never, size - 2)}</span>`;
  return chipShell(icon, name, id, opts.showId);
}

function chipShell(icon: string, name: string, id: string, showId = true): string {
  const idPart = showId && name !== id ? ` <span class="mono" style="color:var(--dim);font-size:10px;">${esc(id)}</span>` : '';
  return `<span class="ref-chip" data-ref-id="${esc(id)}" style="display:inline-flex;align-items:center;gap:5px;min-width:0;">${icon}<span style="font-weight:600;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(name)}</span>${idPart}</span>`;
}
