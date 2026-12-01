// Compact MediaWiki export modal & bulk Wiki Pack (.zip) exporter for Blocks, Items, and Mobs.

import { zipSync } from 'fflate';
import { globalProgress } from '../../core/async-progress';
import {
  TEMPLATE_BLOCK_INFOBOX_XML,
  TEMPLATE_ITEM_INFOBOX_XML,
  TEMPLATE_MOB_INFOBOX_XML,
  buildWikiExportFiles,
  generateBlockWiki,
  generateItemWiki,
  generateMobWiki,
  sanitizeExternalHttpUrl,
  upscalePixelPngNearest,
  wikiPageUrl,
  type WikiEntityContext,
  type WikiPageOutput,
} from '../../core/wiki-export';
import { getActiveWikiPreset, loadWikiAddonPrefs, type WikiParserPreset } from '../../core/wiki-prefs';
import { escapeHtml, highlightWikitextHtml } from '../../core/syntax-highlight';
import type { StudioProject } from '../../core/model-studio';
import type { ItemJSON } from '../../core/items';
import type { MobJSON } from '../../core/mobs';
import type { StudioStore } from '../studio-store';
import { blockThumbCache } from '../block-thumb-renderer';
import { findTextureBytes } from '../preview/preview-utils';
import { uiFrameYield } from './progress-bar';
import { downloadBlob } from './render-preserve';

export { sanitizeExternalHttpUrl } from '../../core/wiki-export';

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

export function buildWikiContextFromStore(store: StudioStore, presetOverride?: WikiParserPreset): WikiEntityContext {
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
    preset: presetOverride ?? getActiveWikiPreset(loadWikiAddonPrefs()),
  };
}

/** Resolves an item's PNG bytes from the store's item sprite bank. */
function findItemSpriteBytes(store: StudioStore, itemId: string, item: ItemJSON): Uint8Array | null {
  const rec = item as unknown as Record<string, unknown>;
  const spriteStem = String(rec.Sprite ?? store.entities.itemSpriteByItem[itemId] ?? itemId);
  return findTextureBytes(store.entities.itemSprites, spriteStem) ?? findTextureBytes(store.entities.itemSprites, itemId);
}

/** Exports all Blocks, Items, and Mobs wikitext + overview index pages + Templates + Special:Import XML + PNG images as one .zip. */
export function exportWikiPackZip(store: StudioStore, includeBlockRenders = true): string {
  const wikiPrefs = loadWikiAddonPrefs();
  const imageSize = wikiPrefs.imageSize;
  const ctx = buildWikiContextFromStore(store, getActiveWikiPreset(wikiPrefs));
  const files = buildWikiExportFiles(ctx);

  let imgCount = 0;
  if (includeBlockRenders) {
    blockThumbCache.setTextureBank(store.entities.blockTextures, store.entities.emissionTextures);
    for (const p of ctx.blocks) {
      const page = generateBlockWiki(ctx, p);
      try {
        const dataUrl = blockThumbCache.renderHighResPng(p, imageSize);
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
    const rawBytes = findItemSpriteBytes(store, id, item);
    if (rawBytes && rawBytes.length > 0) {
      files[`images/items/${page.imageFilename}`] = upscalePixelPngNearest(rawBytes, imageSize);
      imgCount++;
    }
  }

  const zipBytes = zipSync(files, { level: 6 });
  const slug = (ctx.modId || 'spacebox').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
  downloadBlob(new Blob([zipBytes as BlobPart], { type: 'application/zip' }), `${slug}_wiki_pack.zip`);
  return `Exported All-in-One Wiki Pack (${ctx.blocks.length} blocks, ${ctx.items.size} items, ${ctx.mobs.size} mobs, ${imgCount} PNGs @ ${imageSize}px + Templates + XML)`;
}

export interface WikiPackExportOptions {
  includeBlockRenders?: boolean;
  download?: boolean;
  onProgress?: (pct: number | null, step?: string) => void;
}

/** Async non-blocking MediaWiki Pack (.zip) exporter that yields frames between high-res renders and reports progress. */
export async function exportWikiPackZipAsync(
  store: StudioStore,
  opts?: boolean | WikiPackExportOptions,
): Promise<string> {
  const includeBlockRenders =
    typeof opts === 'boolean' ? opts : (opts?.includeBlockRenders ?? true);
  const shouldDownload = typeof opts === 'object' && opts !== null ? opts.download !== false : true;
  const onProgress = typeof opts === 'object' && opts !== null ? opts.onProgress : undefined;

  const run = globalProgress.runTask(
    {
      id: 'export-wiki-pack',
      label: 'Exporting MediaWiki Pack...',
      scope: 'global',
      targetId: 'mh-sec-blocks',
      progress: 0,
      cancellable: true,
    },
    async (reporter) => {
      const report = (pct: number | null, step?: string) => {
        reporter.update(pct, step);
        onProgress?.(pct, step);
      };

      const wikiPrefs = loadWikiAddonPrefs();
      const imageSize = wikiPrefs.imageSize;
      const ctx = buildWikiContextFromStore(store, getActiveWikiPreset(wikiPrefs));
      report(5, 'Generating wikitext & XML...');
      await uiFrameYield();
      const files = buildWikiExportFiles(ctx);

      const blockTotal = includeBlockRenders ? ctx.blocks.length : 0;
      const itemEntries = Array.from(ctx.items.entries());
      const totalSteps = Math.max(1, blockTotal + itemEntries.length);
      let doneSteps = 0;
      let imgCount = 0;

      if (includeBlockRenders && ctx.blocks.length > 0) {
        blockThumbCache.setTextureBank(store.entities.blockTextures, store.entities.emissionTextures);
        for (let i = 0; i < ctx.blocks.length; i++) {
          if (reporter.isCancelled()) {
            throw new Error('MediaWiki Pack export cancelled');
          }
          const p = ctx.blocks[i]!;
          const page = generateBlockWiki(ctx, p);
          try {
            const dataUrl = blockThumbCache.renderHighResPng(p, imageSize);
            const bytes = dataUrl ? dataUrlToBytes(dataUrl) : null;
            if (bytes && bytes.length > 0) {
              files[`images/blocks/${page.imageFilename}`] = bytes;
              imgCount++;
            }
          } catch {
            /* ignore WebGL fallback failures */
          }
          doneSteps++;
          const pct = Math.min(90, 8 + Math.round((doneSteps / totalSteps) * 80));
          report(pct, `Rendering block ${i + 1}/${ctx.blocks.length}...`);
          await uiFrameYield();
        }
      }

      for (let i = 0; i < itemEntries.length; i++) {
        if (reporter.isCancelled()) {
          throw new Error('MediaWiki Pack export cancelled');
        }
        const [id, item] = itemEntries[i]!;
        const page = generateItemWiki(ctx, id, item);
        const rawBytes = findItemSpriteBytes(store, id, item);
        if (rawBytes && rawBytes.length > 0) {
          files[`images/items/${page.imageFilename}`] = upscalePixelPngNearest(rawBytes, imageSize);
          imgCount++;
        }
        doneSteps++;
        if ((i + 1) % 8 === 0 || i + 1 === itemEntries.length) {
          const pct = Math.min(92, 8 + Math.round((doneSteps / totalSteps) * 82));
          report(pct, `Upscaling item ${i + 1}/${itemEntries.length}...`);
          await uiFrameYield();
        }
      }

      report(95, 'Compressing archive...');
      await uiFrameYield();
      const zipBytes = zipSync(files, { level: 6 });
      if (shouldDownload) {
        const slug = (ctx.modId || 'spacebox').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
        downloadBlob(new Blob([zipBytes as BlobPart], { type: 'application/zip' }), `${slug}_wiki_pack.zip`);
      }
      report(100, 'Complete');
      return `Exported All-in-One Wiki Pack (${ctx.blocks.length} blocks, ${ctx.items.size} items, ${ctx.mobs.size} mobs, ${imgCount} PNGs @ ${imageSize}px + Templates + XML)`;
    },
  );
  return store.trackAsync(run, 'export wiki pack');
}

interface WikiModalOptions {
  kindLabel: 'Block' | 'Item' | 'Mob';
  page: WikiPageOutput;
  preset?: WikiParserPreset;
  previewSrc?: string | null;
  pngBytes?: Uint8Array | null;
  onStatus?: (msg: string) => void;
}

function templateInfoFor(kind: 'Block' | 'Item' | 'Mob', preset: WikiParserPreset): { name: string; url: string; xml: string } {
  const base = (preset.baseUrl || 'https://spacebox.miraheze.org/wiki').replace(/\/+$/, '');
  if (kind === 'Block') {
    const t = preset.blockTemplate || 'BlockInfobox';
    return { name: `Template:${t}`, url: `${base}/Template:${encodeURIComponent(t)}`, xml: TEMPLATE_BLOCK_INFOBOX_XML };
  }
  if (kind === 'Item') {
    const t = preset.itemTemplate || 'ItemInfobox';
    return { name: `Template:${t}`, url: `${base}/Template:${encodeURIComponent(t)}`, xml: TEMPLATE_ITEM_INFOBOX_XML };
  }
  const t = preset.mobTemplate || 'MobInfobox';
  return { name: `Template:${t}`, url: `${base}/Template:${encodeURIComponent(t)}`, xml: TEMPLATE_MOB_INFOBOX_XML };
}

function showWikiModal(opts: WikiModalOptions): void {
  const existing = document.querySelector('#app-wiki-modal');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'app-wiki-modal';
  overlay.style.cssText =
    'position:fixed;inset:0;background:rgba(10,10,12,0.78);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;';

  const preset = opts.preset ?? getActiveWikiPreset(loadWikiAddonPrefs());
  const hasPng = Boolean(opts.pngBytes && opts.pngBytes.length > 0);
  const safePageUrl = sanitizeExternalHttpUrl(wikiPageUrl(opts.page.title, preset.baseUrl));
  const tpl = templateInfoFor(opts.kindLabel, preset);
  const safeTplUrl = sanitizeExternalHttpUrl(tpl.url);
  let activeTab: 'article' | 'template' = 'article';

  const previewBlock = opts.previewSrc
    ? `<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px;padding:8px;background:var(--panel2);border:1px solid var(--line);">
         <img src="${escapeHtml(opts.previewSrc)}" alt="" width="88" height="88" style="width:88px;height:88px;object-fit:contain;image-rendering:pixelated;background:repeating-conic-gradient(#262830 0% 25%, #1c1d24 0% 50%) 50% / 14px 14px;border:1px solid var(--line2);flex-shrink:0;" />
         <div style="min-width:0;display:flex;flex-direction:column;gap:4px;flex:1;">
           <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
             <strong style="font-size:12.5px;">${escapeHtml(opts.page.title)}</strong>
             ${safePageUrl ? `<a href="${escapeHtml(safePageUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:#6bb3ff;text-decoration:none;border:1px solid var(--line2);padding:1px 6px;background:var(--bg);" title="Check or create this page on Spacebox Wiki">Open on Spacebox Wiki &#8599;</a>` : ''}
             ${safeTplUrl ? `<a href="${escapeHtml(safeTplUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:10.5px;color:#c084fc;text-decoration:none;" title="Inspect ${escapeHtml(tpl.name)} on Spacebox Wiki">${escapeHtml(tpl.name)} &#8599;</a>` : ''}
           </div>
           <div style="font-size:11px;color:var(--dim);">Wiki image filename: <code>${escapeHtml(opts.page.imageFilename)}</code></div>
           <div style="font-size:10.5px;color:var(--dim);">Upload via <code>Tools &gt; Upload file</code> keeping this filename, or paste the uploaded <code>[[File:...]]</code> tag into <code>| image =</code>.</div>
         </div>
       </div>`
    : `<div style="margin-bottom:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--dim);">
         <span>Wiki image: <code>${escapeHtml(opts.page.imageFilename)}</code></span>
         ${safePageUrl ? `<a href="${escapeHtml(safePageUrl)}" target="_blank" rel="noopener noreferrer" style="color:#6bb3ff;text-decoration:none;">Open on Spacebox Wiki &#8599;</a>` : ''}
         ${safeTplUrl ? `<a href="${escapeHtml(safeTplUrl)}" target="_blank" rel="noopener noreferrer" style="color:#c084fc;text-decoration:none;">${escapeHtml(tpl.name)} &#8599;</a>` : ''}
       </div>`;

  overlay.innerHTML = `
    <div style="background:var(--panel);border:1px solid var(--line2);max-width:720px;width:100%;box-shadow:0 12px 32px rgba(0,0,0,0.65);overflow:hidden;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:var(--panel2);border-bottom:1px solid var(--line);">
        <strong style="font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--text);">MediaWiki Export (${escapeHtml(opts.kindLabel)}: ${escapeHtml(opts.page.title)})</strong>
        <button type="button" id="app-wiki-close" style="padding:1px 6px;font-size:11px;">X</button>
      </div>
      <div style="padding:12px 14px;font-size:11.5px;color:var(--text);">
        ${previewBlock}
        <div style="display:flex;gap:4px;margin-bottom:6px;align-items:center;">
          <button type="button" id="app-wiki-tab-article" class="primary" style="padding:2px 8px;font-size:11px;">Article Source</button>
          <button type="button" id="app-wiki-tab-template" style="padding:2px 8px;font-size:11px;">${escapeHtml(tpl.name)} XML</button>
          <span style="margin-left:auto;font-size:10.5px;color:var(--dim);">Preset: ${escapeHtml(preset.name)}</span>
        </div>
        <pre id="app-wiki-code" class="mono" style="margin:0;width:100%;height:320px;overflow:auto;background:#0a0d13;color:#d6deeb;border:1px solid var(--line2);padding:10px;font-size:11.5px;line-height:1.48;box-sizing:border-box;white-space:pre-wrap;word-break:break-word;user-select:text;">${highlightWikitextHtml(opts.page.wikitext)}</pre>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;justify-content:flex-end;align-items:center;">
          ${hasPng ? `<button type="button" id="app-wiki-dl-png">Download ${escapeHtml(opts.page.imageFilename)}</button>` : ''}
          <button type="button" id="app-wiki-dl-wt">Download .wikitext</button>
          <button type="button" id="app-wiki-copy" class="primary">Copy Source</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('#app-wiki-close')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  const codeEl = overlay.querySelector<HTMLElement>('#app-wiki-code');
  const tabArt = overlay.querySelector<HTMLButtonElement>('#app-wiki-tab-article');
  const tabTpl = overlay.querySelector<HTMLButtonElement>('#app-wiki-tab-template');
  const activeText = () => (activeTab === 'article' ? opts.page.wikitext : tpl.xml);

  const setTab = (next: 'article' | 'template') => {
    activeTab = next;
    tabArt?.classList.toggle('primary', next === 'article');
    tabTpl?.classList.toggle('primary', next === 'template');
    if (codeEl) codeEl.innerHTML = highlightWikitextHtml(activeText());
  };
  tabArt?.addEventListener('click', () => setTab('article'));
  tabTpl?.addEventListener('click', () => setTab('template'));

  overlay.querySelector('#app-wiki-copy')?.addEventListener('click', async () => {
    const txt = activeText();
    try {
      await navigator.clipboard.writeText(txt);
      opts.onStatus?.(`Copied ${activeTab === 'article' ? opts.page.title : tpl.name} wikitext`);
    } catch {
      opts.onStatus?.('Clipboard copy failed; select and copy from the code view.');
    }
  });

  overlay.querySelector('#app-wiki-dl-wt')?.addEventListener('click', () => {
    const fn = activeTab === 'article' ? opts.page.filename : `${tpl.name.replace(/:/g, '_')}.wikitext`;
    downloadBlob(new Blob([activeText()], { type: 'text/plain;charset=utf-8' }), fn);
    opts.onStatus?.(`Downloaded ${fn}`);
  });

  overlay.querySelector('#app-wiki-dl-png')?.addEventListener('click', () => {
    if (!opts.pngBytes) return;
    downloadBlob(new Blob([opts.pngBytes as BlobPart], { type: 'image/png' }), opts.page.imageFilename);
    opts.onStatus?.(`Downloaded ${opts.page.imageFilename}`);
  });
}

export function openBlockWikiModal(store: StudioStore, project: StudioProject, onStatus?: (msg: string) => void): void {
  const wikiPrefs = loadWikiAddonPrefs();
  const ctx = buildWikiContextFromStore(store, getActiveWikiPreset(wikiPrefs));
  const page = generateBlockWiki(ctx, project);
  blockThumbCache.setTextureBank(store.entities.blockTextures, store.entities.emissionTextures);
  const dataUrl = blockThumbCache.renderHighResPng(project, wikiPrefs.imageSize);
  const pngBytes = dataUrl ? dataUrlToBytes(dataUrl) : null;
  showWikiModal({ kindLabel: 'Block', page, preset: ctx.preset, previewSrc: dataUrl, pngBytes, onStatus });
}

export function openItemWikiModal(store: StudioStore, itemId: string, item: ItemJSON, onStatus?: (msg: string) => void): void {
  const wikiPrefs = loadWikiAddonPrefs();
  const ctx = buildWikiContextFromStore(store, getActiveWikiPreset(wikiPrefs));
  const page = generateItemWiki(ctx, itemId, item);
  const rawBytes = findItemSpriteBytes(store, itemId, item);
  const pngBytes = rawBytes ? upscalePixelPngNearest(rawBytes, wikiPrefs.imageSize) : null;
  let previewSrc: string | null = null;
  if (pngBytes) {
    previewSrc = URL.createObjectURL(new Blob([pngBytes as BlobPart], { type: 'image/png' }));
    setTimeout(() => { if (previewSrc) URL.revokeObjectURL(previewSrc); }, 15000);
  }
  showWikiModal({ kindLabel: 'Item', page, preset: ctx.preset, previewSrc, pngBytes, onStatus });
}

export function openMobWikiModal(
  store: StudioStore,
  mobId: string,
  mob: MobJSON,
  pngDataUrl?: string | null,
  onStatus?: (msg: string) => void,
): void {
  const ctx = buildWikiContextFromStore(store);
  const page = generateMobWiki(ctx, mobId, mob);
  const previewSrc = pngDataUrl || null;
  const pngBytes = previewSrc ? dataUrlToBytes(previewSrc) : null;
  showWikiModal({ kindLabel: 'Mob', page, previewSrc, pngBytes, onStatus });
}
