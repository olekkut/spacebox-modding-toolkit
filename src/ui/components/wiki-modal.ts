// Compact MediaWiki export modal & bulk Wiki Pack (.zip) exporter for Blocks, Items, and Mobs.

import { zipSync } from 'fflate';
import {
  buildWikiExportFiles,
  generateBlockWiki,
  generateItemWiki,
  generateMobWiki,
  type WikiEntityContext,
  type WikiPageOutput,
} from '../../core/wiki-export';
import type { StudioProject } from '../../core/model-studio';
import type { ItemJSON } from '../../core/items';
import type { MobJSON } from '../../core/mobs';
import type { StudioStore } from '../studio-store';
import { blockThumbCache } from '../block-thumb-renderer';
import { findTextureBytes } from '../preview/preview-utils';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return null;
  try {
    const bin = atob(dataUrl.slice(idx + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function buildWikiContextFromStore(store: StudioStore): WikiEntityContext {
  return {
    modName: store.workspace.modName || store.workspace.modId || 'Spacebox',
    modId: store.workspace.modId || 'spacebox',
    blocks: store.workspace.projects,
    items: store.entities.items,
    itemOrder: store.entities.itemOrder,
    mobs: store.entities.mobs,
    blueprints: store.entities.blueprints,
    machineRecipes: store.entities.machineRecipes,
    categories: store.entities.categories,
    lootTables: store.entities.lootTables,
    asteroids: store.entities.asteroids,
  };
}

/** Resolves an item's PNG bytes from the store's item sprite bank. */
function findItemSpriteBytes(store: StudioStore, itemId: string, item: ItemJSON): Uint8Array | null {
  const rec = item as unknown as Record<string, unknown>;
  const spriteStem = String(rec.Sprite ?? store.entities.itemSpriteByItem[itemId] ?? itemId);
  return findTextureBytes(store.entities.itemSprites, spriteStem) ?? findTextureBytes(store.entities.itemSprites, itemId);
}

/** Exports all Blocks, Items, and Mobs wikitext + overview index pages + Special:Import XML + PNG images as one .zip. */
export function exportWikiPackZip(store: StudioStore, includeBlockRenders = true): string {
  const ctx = buildWikiContextFromStore(store);
  const files = buildWikiExportFiles(ctx);

  let imgCount = 0;
  if (includeBlockRenders) {
    blockThumbCache.setTextureBank(store.entities.blockTextures, store.entities.emissionTextures);
    for (const p of ctx.blocks) {
      const page = generateBlockWiki(ctx, p);
      try {
        const dataUrl = blockThumbCache.renderHighResPng(p, 600);
        const bytes = dataUrl ? dataUrlToBytes(dataUrl) : null;
        if (bytes && bytes.length > 0) {
          files[`images/blocks/${page.imageFilename}`] = bytes;
          imgCount++;
        }
      } catch {
        /* ignore WebGL fallback failures */
      }
    }
  }

  for (const [id, item] of ctx.items) {
    const page = generateItemWiki(ctx, id, item);
    const bytes = findItemSpriteBytes(store, id, item);
    if (bytes && bytes.length > 0) {
      files[`images/items/${page.imageFilename}`] = bytes;
      imgCount++;
    }
  }

  const zipBytes = zipSync(files, { level: 6 });
  const slug = (ctx.modId || 'spacebox').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
  downloadBlob(new Blob([zipBytes as BlobPart], { type: 'application/zip' }), `${slug}_wiki_pack.zip`);
  return `Exported Wiki Pack (${ctx.blocks.length} blocks, ${ctx.items.size} items, ${ctx.mobs.size} mobs, ${imgCount} PNGs + Special:Import XML)`;
}

interface WikiModalOptions {
  kindLabel: 'Block' | 'Item' | 'Mob';
  page: WikiPageOutput;
  previewSrc?: string | null;
  pngBytes?: Uint8Array | null;
  store: StudioStore;
  onStatus?: (msg: string) => void;
}

function showWikiModal(opts: WikiModalOptions): void {
  const existing = document.getElementById('app-wiki-modal');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'app-wiki-modal';
  overlay.style.cssText =
    'position:fixed;inset:0;background:rgba(10,10,12,0.78);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;';

  const hasPng = Boolean(opts.pngBytes && opts.pngBytes.length > 0);
  const previewBlock = opts.previewSrc
    ? `<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px;padding:8px;background:var(--panel2);border:1px solid var(--line);">
         <img src="${opts.previewSrc}" alt="" width="88" height="88" style="width:88px;height:88px;object-fit:contain;image-rendering:pixelated;background:repeating-conic-gradient(#262830 0% 25%, #1c1d24 0% 50%) 50% / 14px 14px;border:1px solid var(--line2);flex-shrink:0;" />
         <div style="min-width:0;display:flex;flex-direction:column;gap:4px;">
           <strong style="font-size:12px;">${esc(opts.page.title)}</strong>
           <div style="font-size:11px;color:var(--dim);">Wiki image filename: <code>${esc(opts.page.imageFilename)}</code></div>
           <div style="font-size:10.5px;color:var(--dim);">Upload via <code>Tools &gt; Upload file</code> keeping this filename, or paste the uploaded <code>[[File:...]]</code> tag into <code>| image =</code>.</div>
         </div>
       </div>`
    : `<div style="margin-bottom:10px;font-size:11px;color:var(--dim);">Wiki image filename: <code>${esc(opts.page.imageFilename)}</code></div>`;

  overlay.innerHTML = `
    <div style="background:var(--panel);border:1px solid var(--line2);max-width:680px;width:100%;box-shadow:0 12px 32px rgba(0,0,0,0.65);overflow:hidden;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:var(--panel2);border-bottom:1px solid var(--line);">
        <strong style="font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--text);">MediaWiki Export (${esc(opts.kindLabel)}: ${esc(opts.page.title)})</strong>
        <button type="button" id="app-wiki-close" style="padding:1px 6px;font-size:11px;">X</button>
      </div>
      <div style="padding:12px 14px;font-size:11.5px;color:var(--text);">
        ${previewBlock}
        <textarea id="app-wiki-ta" readonly class="mono" style="width:100%;height:310px;resize:vertical;background:var(--bg);color:var(--text);border:1px solid var(--line2);padding:8px;font-size:11px;line-height:1.45;box-sizing:border-box;">${esc(opts.page.wikitext)}</textarea>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;justify-content:space-between;align-items:center;">
          <button type="button" id="app-wiki-pack-zip" title="Export every Block, Item, and Mob page + PNGs + Special:Import XML">Export Full Wiki Pack (.zip)</button>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${hasPng ? `<button type="button" id="app-wiki-dl-png">Download ${esc(opts.page.imageFilename)}</button>` : ''}
            <button type="button" id="app-wiki-dl-wt">Download .wikitext</button>
            <button type="button" id="app-wiki-copy" class="primary">Copy Wikitext</button>
          </div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('#app-wiki-close')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  overlay.querySelector('#app-wiki-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(opts.page.wikitext);
      opts.onStatus?.(`Copied MediaWiki source for "${opts.page.title}"`);
    } catch {
      const ta = overlay.querySelector<HTMLTextAreaElement>('#app-wiki-ta');
      ta?.select();
      document.execCommand?.('copy');
      opts.onStatus?.(`Selected MediaWiki source for "${opts.page.title}"`);
    }
  });

  overlay.querySelector('#app-wiki-dl-wt')?.addEventListener('click', () => {
    downloadBlob(new Blob([opts.page.wikitext], { type: 'text/plain;charset=utf-8' }), opts.page.filename);
    opts.onStatus?.(`Downloaded ${opts.page.filename}`);
  });

  overlay.querySelector('#app-wiki-dl-png')?.addEventListener('click', () => {
    if (!opts.pngBytes) return;
    downloadBlob(new Blob([opts.pngBytes as BlobPart], { type: 'image/png' }), opts.page.imageFilename);
    opts.onStatus?.(`Downloaded ${opts.page.imageFilename}`);
  });

  overlay.querySelector('#app-wiki-pack-zip')?.addEventListener('click', () => {
    const msg = exportWikiPackZip(opts.store, true);
    opts.onStatus?.(msg);
  });
}

export function openBlockWikiModal(store: StudioStore, project: StudioProject, onStatus?: (msg: string) => void): void {
  const ctx = buildWikiContextFromStore(store);
  const page = generateBlockWiki(ctx, project);
  blockThumbCache.setTextureBank(store.entities.blockTextures, store.entities.emissionTextures);
  const dataUrl = blockThumbCache.renderHighResPng(project, 600);
  const pngBytes = dataUrl ? dataUrlToBytes(dataUrl) : null;
  showWikiModal({ kindLabel: 'Block', page, previewSrc: dataUrl, pngBytes, store, onStatus });
}

export function openItemWikiModal(store: StudioStore, itemId: string, item: ItemJSON, onStatus?: (msg: string) => void): void {
  const ctx = buildWikiContextFromStore(store);
  const page = generateItemWiki(ctx, itemId, item);
  const pngBytes = findItemSpriteBytes(store, itemId, item);
  let previewSrc: string | null = null;
  if (pngBytes) {
    previewSrc = URL.createObjectURL(new Blob([pngBytes as BlobPart], { type: 'image/png' }));
    setTimeout(() => { if (previewSrc) URL.revokeObjectURL(previewSrc); }, 15000);
  }
  showWikiModal({ kindLabel: 'Item', page, previewSrc, pngBytes, store, onStatus });
}

export function openMobWikiModal(
  store: StudioStore,
  mobId: string,
  mob: MobJSON,
  canvasEl?: HTMLCanvasElement | null,
  onStatus?: (msg: string) => void,
): void {
  const ctx = buildWikiContextFromStore(store);
  const page = generateMobWiki(ctx, mobId, mob);
  let previewSrc: string | null = null;
  let pngBytes: Uint8Array | null = null;
  if (canvasEl) {
    try {
      previewSrc = canvasEl.toDataURL('image/png');
      pngBytes = dataUrlToBytes(previewSrc);
    } catch {
      /* ignore tainted/headless canvas */
    }
  }
  showWikiModal({ kindLabel: 'Mob', page, previewSrc, pngBytes, store, onStatus });
}
