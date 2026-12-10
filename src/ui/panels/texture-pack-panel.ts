import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import type { PackConfig as PackConfigJSON } from '../../core/texture-pack';
import { packAtlas, hitTestAtlasTile, type AtlasTarget, type PackedAtlas, type AtlasTile } from '../../core/atlases';
import { chunkedLoop, globalProgress } from '../../core/async-progress';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import {
  blitTilePixelsToCanvas,
  getCachedDecodedTile,
  renderRgbaThumbDataUrl,
  type DecodedTilePixels,
} from './atlases-panel';
import { iconSvg } from '../components/icons';
import { installFieldTooltips } from '../components/field-help-tooltip';
import { mountInlineProgress, uiFrameScheduler } from '../components/progress-bar';
import { TexturePainterModal } from '../components/texture-painter-modal';
import { attachCollapsibleBoxes, attachNumericScrubbing } from '../components/splitter';
import { escapeHtml } from '../../core/syntax-highlight';

export interface BaseTextureEntry {
  id: string;
  category: 'Blocks' | 'Items' | 'Emissions';
  bytes: Uint8Array;
  width: number;
  height: number;
}

export interface TextureDiffEntry {
  id: string;
  category: 'Blocks' | 'Items' | 'Emissions';
  relativePath: string;
  baseBytes?: Uint8Array;
  baseWidth?: number;
  baseHeight?: number;
  packBytes?: Uint8Array;
  packWidth?: number;
  packHeight?: number;
  isOverridden: boolean;
}

export interface InstallReferenceTextureEntry {
  id: string;
  group: 'UI' | 'Effects' | 'Items';
  resourcePath: string;
  overrideRelPath: string;
  bytes: Uint8Array;
  isOverridden: boolean;
}

function buildTextureDiffList(
  baseEntries: BaseTextureEntry[],
  packOverrides: Map<string, Uint8Array>,
): TextureDiffEntry[] {
  const out: TextureDiffEntry[] = [];
  for (const b of baseEntries) {
    const relativePath = `${b.category}/${b.id}.png`;
    const packBytes = packOverrides.get(relativePath);
    out.push({
      id: b.id,
      category: b.category,
      relativePath,
      baseBytes: b.bytes,
      baseWidth: b.width,
      baseHeight: b.height,
      packBytes,
      packWidth: b.width,
      packHeight: b.height,
      isOverridden: Boolean(packBytes && packBytes.byteLength > 0),
    });
  }
  return out;
}

export type TexturePackSubtab = 'textures' | 'pack' | 'atlases';
type TextureCategoryFilter = 'All' | 'Blocks' | 'Items' | 'Emissions' | 'InstallRef';

const ASYNC_TILE_THRESHOLD = 32;
const INSTALL_TEX_RE = /^Resources\/Textures\/(UI|Effects|Items)\/(.+\.png)$/i;

interface RawCompositeInput {
  cacheKey: string;
  name: string;
  bytes: Uint8Array;
  defaultW: number;
  defaultH: number;
}

export class TexturePackPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private unsubProgress: (() => void) | null = null;
  private activeSubtab: TexturePackSubtab = 'textures';
  private searchQuery = '';
  private categoryFilter: TextureCategoryFilter = 'All';

  // Sub-view 3: Composite Atlas Viewer state
  private atlasTarget: AtlasTarget = 'Blocks';
  private zoomPercent = 100;
  private atlasSearchQuery = '';
  private hoveredTile: AtlasTile | null = null;
  private packedAtlases: Map<AtlasTarget, PackedAtlas> = new Map();
  private tilePixels: Map<string, DecodedTilePixels> = new Map();

  // Sub-components
  private dynamicParamsEditor: DynamicParamsEditor | null = null;
  private rawJsonModal: RawJsonEditorComponent | null = null;

  private needsRecompile = false;
  private destroyed = false;

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    this.ensurePackConfig();
    this.store.seedMissingEntityBaselines();
    this.recompileCompositeAtlases();

    this.unsub = this.store.subscribe((kind) => {
      if (kind === 'pack') {
        const ae = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
        if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && this.container.contains(ae)) {
          return;
        }
      }
      if (kind === 'paint' || kind === 'pack' || kind === 'block' || kind === 'workspace' || kind === 'saved' || kind === 'resources') {
        if (this.container.dataset?.hubHidden === '1') {
          this.needsRecompile = true;
          return;
        }
        this.ensurePackConfig();
        if (this.estimateTotalTiles() >= ASYNC_TILE_THRESHOLD) {
          void this.recompileCompositeAtlasesAsync();
        } else {
          this.recompileCompositeAtlases();
          this.render();
        }
      }
    });
  }

  private estimateTotalTiles(): number {
    return (
      this.store.workspace.projects.length * 2 +
      this.store.entities.items.size * 2 +
      this.store.entities.packOverrides.size
    );
  }

  private ensurePackConfig(): void {
    if (!this.store.entities.packConfig) {
      const ws = this.store.workspace;
      this.store.entities.packConfig = {
        Id: ws.modId ? `${ws.modId}_pack` : 'custom_texture_pack',
        Name: ws.modName ? `${ws.modName} Textures` : 'Custom Texture Pack',
        Description: ws.description || 'Custom texture overrides for Spacebox blocks, items, and emissions.',
        Author: ws.author || 'Unknown',
        Version: ws.version || '1.0.0',
      };
    }
  }

  private collectBaseTextures(): BaseTextureEntry[] {
    const entries: BaseTextureEntry[] = [];
    const seenIds = new Set<string>();

    for (const proj of this.store.workspace.projects) {
      const id = proj.meta.blockId;
      if (seenIds.has(`Blocks:${id}`)) continue;
      seenIds.add(`Blocks:${id}`);

      const w = proj.texture.width || 32;
      const h = proj.texture.height || 32;
      const bytes = proj.texture.on || new Uint8Array(w * h * 4);
      entries.push({
        id,
        category: 'Blocks',
        bytes,
        width: w,
        height: h,
      });
    }

    for (const [emId, emBytes] of this.store.entities.emissionTextures.entries()) {
      if (seenIds.has(`Emissions:${emId}`)) continue;
      seenIds.add(`Emissions:${emId}`);
      const decoded = getCachedDecodedTile(`tp:base:em:${emId}`, emBytes, 32, 32);
      entries.push({
        id: emId,
        category: 'Emissions',
        bytes: decoded.rgba,
        width: decoded.width,
        height: decoded.height,
      });
    }

    for (const [id, spriteBytes] of this.store.entities.itemSprites.entries()) {
      if (seenIds.has(`Items:${id}`)) continue;
      seenIds.add(`Items:${id}`);
      const decoded = getCachedDecodedTile(`tp:base:item:${id}`, spriteBytes, 16, 16);
      entries.push({
        id,
        category: 'Items',
        bytes: decoded.rgba,
        width: decoded.width,
        height: decoded.height,
      });
    }

    for (const [itemId] of this.store.entities.items) {
      if (seenIds.has(`Items:${itemId}`)) continue;
      seenIds.add(`Items:${itemId}`);
      entries.push({
        id: itemId,
        category: 'Items',
        bytes: new Uint8Array(16 * 16 * 4),
        width: 16,
        height: 16,
      });
    }

    return entries;
  }

  private collectInstallRefTextures(): InstallReferenceTextureEntry[] {
    const paths = this.store.listInstallResources('Resources/Textures/');
    const out: InstallReferenceTextureEntry[] = [];
    const overrides = this.store.entities.packOverrides;

    for (const resourcePath of paths) {
      const m = INSTALL_TEX_RE.exec(resourcePath);
      if (!m) continue;
      const rawGroup = m[1]!;
      const rest = m[2]!;
      const group: 'UI' | 'Effects' | 'Items' =
        rawGroup.toLowerCase() === 'ui'
          ? 'UI'
          : rawGroup.toLowerCase() === 'effects'
            ? 'Effects'
            : 'Items';
      const bytes = this.store.getInstallResourceBytes(resourcePath);
      if (!bytes || bytes.byteLength === 0) continue;
      const overrideRelPath = `${group}/${rest}`;
      const id = overrideRelPath.replace(/\.png$/i, '');
      out.push({
        id,
        group,
        resourcePath,
        overrideRelPath,
        bytes,
        isOverridden: overrides.has(overrideRelPath),
      });
    }
    return out;
  }

  private getDiffEntries(): TextureDiffEntry[] {
    const baseEntries = this.collectBaseTextures();
    return buildTextureDiffList(baseEntries, this.store.entities.packOverrides);
  }

  private collectRawCompositeInputs(target: AtlasTarget): RawCompositeInput[] {
    const rawInputs: RawCompositeInput[] = [];
    const overrides = this.store.entities.packOverrides;

    if (target === 'Blocks' || target === 'Blocks emission') {
      const isEmission = target === 'Blocks emission';
      for (const proj of this.store.workspace.projects) {
        const id = proj.meta.blockId;
        const name = isEmission ? `${id}_emission` : id;
        const relPath = isEmission ? `Emissions/${name}.png` : `Blocks/${name}.png`;
        const overrideBytes = overrides.get(relPath);
        const w = proj.texture.width || 32;
        const h = proj.texture.height || 32;
        const bytes = overrideBytes ?? (isEmission ? proj.texture.em : proj.texture.on) ?? new Uint8Array(w * h * 4);
        rawInputs.push({ cacheKey: `tp:atl:${target}:${name}`, name, bytes, defaultW: w, defaultH: h });
      }
    } else {
      const isEmission = target === 'Items emission';
      for (const [id] of this.store.entities.items) {
        const name = isEmission ? `${id}_emission` : id;
        const relPath = isEmission ? `Emissions/${name}.png` : `Items/${name}.png`;
        const overrideBytes = overrides.get(relPath);
        const baseBytes = this.store.entities.itemSprites.get(id) || new Uint8Array(16 * 16 * 4);
        const bytes = overrideBytes || baseBytes;
        rawInputs.push({ cacheKey: `tp:atl:${target}:${name}`, name, bytes, defaultW: 16, defaultH: 16 });
      }
    }

    if (rawInputs.length === 0) {
      const bytes = new Uint8Array(32 * 32 * 4);
      rawInputs.push({ cacheKey: `tp:atl:default:${target}`, name: 'default_tile', bytes, defaultW: 32, defaultH: 32 });
    }

    return rawInputs;
  }

  private recompileCompositeAtlases(): void {
    const targets: AtlasTarget[] = ['Blocks', 'Blocks emission', 'Items', 'Items emission'];
    for (const target of targets) {
      this.packedAtlases.set(target, this.compileCompositeTarget(target));
    }
  }

  public async recompileCompositeAtlasesAsync(): Promise<void> {
    const targets: AtlasTarget[] = ['Blocks', 'Blocks emission', 'Items', 'Items emission'];
    const allWork: Array<{ target: AtlasTarget; item: RawCompositeInput }> = [];
    const grouped = new Map<AtlasTarget, Array<{ id: string; name: string; width: number; height: number; bytes: Uint8Array }>>();
    for (const t of targets) {
      grouped.set(t, []);
      for (const raw of this.collectRawCompositeInputs(t)) {
        allWork.push({ target: t, item: raw });
      }
    }

    await globalProgress.runTask(
      {
        id: 'texture-pack-atlas-compile',
        label: 'Compiling composite texture atlases',
        scope: 'panel',
        targetId: 'mh-sec-pack',
        progress: 0,
        cancellable: true,
      },
      async (reporter) => {
        await chunkedLoop(
          allWork,
          16,
          ({ target, item }) => {
            const decoded = getCachedDecodedTile(item.cacheKey, item.bytes, item.defaultW, item.defaultH);
            this.tilePixels.set(`${target}:${item.name}`, decoded);
            grouped.get(target)!.push({
              id: item.name,
              name: item.name,
              width: decoded.width,
              height: decoded.height,
              bytes: decoded.rgba,
            });
          },
          { reporter, labelPrefix: 'Decoding pack tiles', scheduler: uiFrameScheduler },
        );
        if (reporter.isCancelled() || this.destroyed) return;
        for (const t of targets) {
          this.packedAtlases.set(t, packAtlas(grouped.get(t)!, t));
        }
      },
    );

    if (!this.destroyed && this.container.dataset?.hubHidden !== '1') {
      this.render();
    }
  }

  private compileCompositeTarget(target: AtlasTarget): PackedAtlas {
    const rawInputs = this.collectRawCompositeInputs(target);
    const inputTextures: Array<{ id: string; name: string; width: number; height: number; bytes: Uint8Array }> = [];
    for (const item of rawInputs) {
      const decoded = getCachedDecodedTile(item.cacheKey, item.bytes, item.defaultW, item.defaultH);
      this.tilePixels.set(`${target}:${item.name}`, decoded);
      inputTextures.push({
        id: item.name,
        name: item.name,
        width: decoded.width,
        height: decoded.height,
        bytes: decoded.rgba,
      });
    }
    return packAtlas(inputTextures, target);
  }

  public setSubtab(subtab: TexturePackSubtab): void {
    this.activeSubtab = subtab;
    this.render();
  }

  public getSubtab(): TexturePackSubtab {
    return this.activeSubtab;
  }

  mount(): void {
    this.destroyed = false;
    this.render();
  }

  render(): void {
    if (this.needsRecompile) {
      this.needsRecompile = false;
      this.ensurePackConfig();
      this.recompileCompositeAtlases();
    }
    if (this.dynamicParamsEditor) {
      this.dynamicParamsEditor.destroy();
      this.dynamicParamsEditor = null;
    }

    const packConfig = this.store.entities.packConfig!;
    const diffEntries = this.getDiffEntries();
    const installRefs = this.collectInstallRefTextures();
    const overriddenCount = diffEntries.filter((d) => d.isOverridden).length;

    this.container.innerHTML = `
      <div class="texture-pack-panel" style="display:flex;flex-direction:column;height:100%;width:100%;background:var(--bg);color:var(--text);overflow:hidden;">
        <!-- Top Docked Sub-Bar -->
        <div class="dcc-pane-hdr" style="background:var(--panel);">
          <div style="display:flex;align-items:center;gap:6px;">
            ${iconSvg('fileImage', 13)}
            <strong style="font-size:11.5px;">Texture Pack Studio</strong>
            <span class="mono" style="font-size:10px;padding:1px 5px;background:var(--panel2);border:1px solid var(--line2);border-radius:2px;color:var(--dim);">
              ${overriddenCount} / ${escapeHtml(diffEntries.length)} Overridden
            </span>
          </div>

          <div style="display:flex;align-items:center;gap:4px;">
            <div class="seg" role="tablist" aria-label="Texture Pack Sub-views">
              <button type="button" class="tp-subtab-btn ${this.activeSubtab === 'textures' ? 'on' : ''}" data-subtab="textures" id="tp-subtab-textures">
                1. Textures (${escapeHtml(diffEntries.length)})
              </button>
              <button type="button" class="tp-subtab-btn ${this.activeSubtab === 'pack' ? 'on' : ''}" data-subtab="pack" id="tp-subtab-pack">
                2. Pack Metadata
              </button>
              <button type="button" class="tp-subtab-btn ${this.activeSubtab === 'atlases' ? 'on' : ''}" data-subtab="atlases" id="tp-subtab-atlases">
                3. Composite Atlases
              </button>
            </div>
            <button type="button" id="tp-raw-json-btn" class="dcc-icon-btn" title="Edit Raw pack.json">{ } Raw JSON</button>
          </div>
        </div>

        <!-- Sub-view Stage -->
        <div id="tp-subview-stage" style="flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;">
          ${
            this.activeSubtab === 'textures'
              ? this.renderTexturesSubview(diffEntries, installRefs)
              : this.activeSubtab === 'pack'
              ? this.renderPackMetadataSubview(packConfig)
              : this.renderAtlasesSubview()
          }
        </div>
      </div>
    `;

    this.mountSubComponents(packConfig);
    this.attachEvents(packConfig, diffEntries, installRefs);
    installFieldTooltips(this.container, () => this.store.fieldSchema, 'TexturePackInfo');
    this.unsubProgress?.();
    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-pack');
    attachCollapsibleBoxes(this.container);
    attachNumericScrubbing(this.container);
  }

  private renderTexturesSubview(
    diffEntries: TextureDiffEntry[],
    installRefs: InstallReferenceTextureEntry[],
  ): string {
    const q = this.searchQuery.trim().toLowerCase();
    const showDiffTable = this.categoryFilter !== 'InstallRef';
    const showInstallRefs = this.categoryFilter === 'All' || this.categoryFilter === 'InstallRef';

    const filtered = showDiffTable
      ? diffEntries.filter((entry) => {
          if (this.categoryFilter !== 'All' && entry.category !== this.categoryFilter) {
            return false;
          }
          if (q) {
            return entry.id.toLowerCase().includes(q) || entry.relativePath.toLowerCase().includes(q);
          }
          return true;
        })
      : [];

    const filteredRefs = showInstallRefs
      ? installRefs.filter((ref) => {
          if (!q) return true;
          return (
            ref.id.toLowerCase().includes(q) ||
            ref.resourcePath.toLowerCase().includes(q) ||
            ref.overrideRelPath.toLowerCase().includes(q)
          );
        })
      : [];

    const installRefSectionHtml = showInstallRefs
      ? `
        <div id="tp-install-ref-section" style="border-top:1px solid var(--line);background:var(--panel);">
          <div class="dcc-pane-hdr" style="background:var(--panel2);">
            <span style="display:inline-flex;align-items:center;gap:5px;">${iconSvg('lock', 11)} Reference Install Textures (Read-Only)</span>
            <span class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(filteredRefs.length)} install reference textures (UI / Effects / Items — never exported unless overridden)</span>
          </div>
          ${
            installRefs.length === 0
              ? `<div id="tp-install-ref-empty" style="padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--dim);">
                   <span>Link Spacebox <code>Resources/Textures/</code> or load online resources to inspect UI, Effects, and Item reference textures.</span>
                   <div style="display:flex;gap:6px;">
                     <button type="button" id="tp-link-resources-btn" class="dcc-icon-btn" style="padding:2px 8px;font-size:11px;">${iconSvg('folderOpen', 11)} Link Spacebox Resources...</button>
                     <button type="button" id="tp-load-online-resources-btn" class="dcc-icon-btn" style="padding:2px 8px;font-size:11px;">${iconSvg('download', 11)} Load Online Resources</button>
                   </div>
                 </div>`
              : filteredRefs.length === 0
              ? `<div style="padding:10px;text-align:center;color:var(--dim);font-size:11px;">No install reference textures match search.</div>`
              : `<div style="display:flex;flex-direction:column;">
                  ${filteredRefs
                    .map((ref) => {
                      const pix = getCachedDecodedTile(`tp:ref:${ref.resourcePath}`, ref.bytes, 32, 32);
                      const thumb = renderRgbaThumbDataUrl(pix);
                      return `
                        <div class="tp-install-ref-row" data-res-path="${escapeHtml(ref.resourcePath)}" data-override-path="${escapeHtml(ref.overrideRelPath)}" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px;border-bottom:1px solid #19191d;font-size:11.5px;">
                          <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
                            ${
                              thumb
                                ? `<img src="${thumb}" alt="" style="width:24px;height:24px;image-rendering:pixelated;border:1px solid var(--line2);background:#141416;flex-shrink:0;" />`
                                : `<div style="width:24px;height:24px;border:1px solid var(--line2);background:#141416;display:flex;align-items:center;justify-content:center;font-size:9px;color:var(--dim);flex-shrink:0;">${escapeHtml(pix.width)}</div>`
                            }
                            <div style="min-width:0;">
                              <div style="font-weight:500;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ref.id)}</div>
                              <div class="mono" style="font-size:10px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ref.resourcePath)} &rarr; ${escapeHtml(ref.overrideRelPath)}</div>
                            </div>
                          </div>
                          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                            <span class="mono" style="font-size:10px;padding:1px 5px;background:var(--panel2);border:1px solid var(--line2);border-radius:2px;color:var(--dim);">${escapeHtml(ref.group)}</span>
                            <span class="tp-badge-install-ref mono" style="font-size:9.5px;padding:1px 5px;border-radius:2px;background:var(--panel2);border:1px solid var(--line2);color:${ref.isOverridden ? 'var(--ok)' : 'var(--accent)'};">
                              ${ref.isOverridden ? 'OVERRIDE CREATED' : 'INSTALL REFERENCE'}
                            </span>
                            <button type="button" class="tp-btn-create-override dcc-icon-btn" data-res-path="${escapeHtml(ref.resourcePath)}" data-override-path="${escapeHtml(ref.overrideRelPath)}" data-id="${escapeHtml(ref.id)}">
                              Create Override
                            </button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>`
          }
        </div>
      `
      : '';

    return `
      <div style="display:flex;flex-direction:column;height:100%;overflow:hidden;">
        <div class="dcc-subbar" style="flex-wrap:wrap;gap:6px;">
          <input type="text" id="tp-tex-search" class="dcc-input" placeholder="Search textures by ID or path..." value="${escapeHtml(this.searchQuery)}" style="max-width:280px;" />
          <div style="display:flex;gap:2px;flex-wrap:wrap;">
            ${(['All', 'Blocks', 'Items', 'Emissions'] as const)
              .map(
                (cat) => `
              <button type="button" class="tp-cat-filter-btn dcc-icon-btn ${this.categoryFilter === cat ? 'on' : ''}" data-cat="${cat}">
                ${cat}
              </button>
            `,
              )
              .join('')}
            <button type="button" id="tp-filter-install-ref" class="tp-cat-filter-btn dcc-icon-btn ${this.categoryFilter === 'InstallRef' ? 'on' : ''}" data-cat="InstallRef">
              Reference Install Textures (Read-Only) (${escapeHtml(installRefs.length)})
            </button>
          </div>
        </div>

        <div style="flex:1;overflow-y:auto;background:var(--panel);">
          ${
            showDiffTable
              ? `
          <table id="tp-diff-table" style="width:100%;border-collapse:collapse;font-size:11.5px;">
            <thead>
              <tr style="border-bottom:1px solid var(--line);color:var(--dim);text-align:left;background:var(--panel2);font-size:10.5px;text-transform:uppercase;">
                <th style="padding:4px 8px;">Texture ID &amp; Path</th>
                <th style="padding:4px 8px;">Category</th>
                <th style="padding:4px 8px;">Base</th>
                <th style="padding:4px 8px;">Pack Override</th>
                <th style="padding:4px 8px;">Status</th>
                <th style="padding:4px 8px;text-align:right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtered.length === 0
                  ? `<tr><td colspan="6" style="padding:16px;text-align:center;color:var(--dim);">No matching textures found.</td></tr>`
                  : filtered
                      .map((entry) => {
                        const basePix = entry.baseBytes
                          ? getCachedDecodedTile(
                              `tp:diff:base:${entry.relativePath}`,
                              entry.baseBytes,
                              entry.baseWidth || 32,
                              entry.baseHeight || 32,
                            )
                          : null;
                        const packPix = entry.packBytes
                          ? getCachedDecodedTile(
                              `tp:diff:ovr:${entry.relativePath}`,
                              entry.packBytes,
                              entry.packWidth || 32,
                              entry.packHeight || 32,
                            )
                          : null;
                        const baseThumb = basePix ? renderRgbaThumbDataUrl(basePix) : '';
                        const packThumb = packPix ? renderRgbaThumbDataUrl(packPix) : '';
                        return `
                  <tr class="tp-diff-row" data-id="${escapeHtml(entry.id)}" data-cat="${escapeHtml(entry.category)}" style="border-bottom:1px solid #19191d;">
                    <td style="padding:4px 8px;">
                      <div style="font-weight:500;color:var(--text);">${escapeHtml(entry.id)}</div>
                      <div class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(entry.relativePath)}</div>
                    </td>
                    <td style="padding:4px 8px;">
                      <span class="mono" style="font-size:10px;padding:1px 5px;background:var(--panel2);border:1px solid var(--line2);border-radius:2px;color:var(--dim);">
                        ${escapeHtml(entry.category)}
                      </span>
                    </td>
                    <td style="padding:4px 8px;">
                      <div style="display:flex;align-items:center;gap:6px;">
                        ${
                          baseThumb
                            ? `<img src="${baseThumb}" alt="" style="width:24px;height:24px;image-rendering:pixelated;border:1px solid var(--line2);background:#141416;" />`
                            : `<div style="width:24px;height:24px;border:1px solid var(--line2);background:#141416;display:flex;align-items:center;justify-content:center;font-size:9px;color:var(--dim);">${escapeHtml(entry.baseWidth || 32)}</div>`
                        }
                        <span class="mono" style="font-size:10.5px;color:var(--dim);">
                          ${entry.baseBytes ? `${entry.baseWidth || 32}×${entry.baseHeight || 32}px` : 'Missing'}
                        </span>
                      </div>
                    </td>
                    <td style="padding:4px 8px;">
                      <div style="display:flex;align-items:center;gap:6px;">
                        ${
                          packThumb
                            ? `<img src="${packThumb}" alt="" style="width:24px;height:24px;image-rendering:pixelated;border:1px solid var(--accent);background:#141416;" />`
                            : `<div style="width:24px;height:24px;border:1px solid ${entry.isOverridden ? 'var(--accent)' : 'var(--line2)'};background:${entry.isOverridden ? 'var(--sel)' : '#141416'};display:flex;align-items:center;justify-content:center;font-size:9px;color:${entry.isOverridden ? 'var(--accent)' : 'var(--dim)'};">${entry.isOverridden ? 'OVR' : '—'}</div>`
                        }
                        <span class="mono" style="font-size:10.5px;color:${entry.isOverridden ? 'var(--accent)' : 'var(--dim)'};">
                          ${entry.isOverridden ? `${packPix?.width ?? entry.packWidth ?? 32}×${packPix?.height ?? entry.packHeight ?? 32}px` : 'Inherits Base'}
                        </span>
                      </div>
                    </td>
                    <td style="padding:4px 8px;">
                      ${
                        entry.isOverridden
                          ? `<span class="tp-badge-overridden mono" style="font-size:10px;padding:1px 5px;border-radius:2px;background:#18261a;color:var(--ok);border:1px solid #2f5a32;font-weight:600;">OVERRIDDEN</span>`
                          : `<span class="tp-badge-default mono" style="font-size:10px;padding:1px 5px;border-radius:2px;background:var(--panel2);color:var(--dim);border:1px solid var(--line2);">DEFAULT</span>`
                      }
                    </td>
                    <td style="padding:4px 8px;text-align:right;">
                      <div style="display:inline-flex;gap:4px;">
                        <button type="button" class="tp-btn-paint dcc-icon-btn" data-id="${escapeHtml(entry.id)}" data-cat="${escapeHtml(entry.category)}">
                          ${iconSvg('brush', 11)} Paint
                        </button>
                        <button type="button" class="tp-btn-copy dcc-icon-btn" data-id="${escapeHtml(entry.id)}" data-cat="${escapeHtml(entry.category)}">
                          Copy to Pack
                        </button>
                        <button type="button" class="tp-btn-remove dcc-icon-btn btn-danger" data-id="${escapeHtml(entry.id)}" data-cat="${escapeHtml(entry.category)}" ${!entry.isOverridden ? 'disabled' : ''}>
                          Remove from Pack
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
                      })
                      .join('')
              }
            </tbody>
          </table>
          `
              : ''
          }
          ${installRefSectionHtml}
        </div>
      </div>
    `;
  }

  private renderPackMetadataSubview(packConfig: PackConfigJSON): string {
    return `
      <div style="display:flex;flex-direction:column;height:100%;overflow-y:auto;background:var(--panel);">
        <div class="dcc-sec-hdr">
          <span>Pack Identity (pack.json)</span>
          <span class="chev">▾</span>
        </div>
        <div class="dcc-sec-body dcc-prop-grid">
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Pack ID</span>
            <div class="dcc-prop-val">
              <input type="text" id="tp-pack-id" value="${escapeHtml(packConfig.Id || '')}" />
            </div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Pack Name</span>
            <div class="dcc-prop-val">
              <input type="text" id="tp-pack-name" value="${escapeHtml(packConfig.Name || '')}" />
            </div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Version</span>
            <div class="dcc-prop-val">
              <input type="text" id="tp-pack-version" value="${escapeHtml(packConfig.Version || '1.0.0')}" />
            </div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Author</span>
            <div class="dcc-prop-val">
              <input type="text" id="tp-pack-author" value="${escapeHtml(packConfig.Author || '')}" />
            </div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Description</span>
            <div class="dcc-prop-val">
              <textarea id="tp-pack-desc" rows="2">${escapeHtml(packConfig.Description || '')}</textarea>
            </div>
          </div>
        </div>

        <div class="dcc-sec-hdr">
          <span>Additional Pack Parameters</span>
          <span class="chev">▾</span>
        </div>
        <div class="dcc-sec-body" style="padding:4px 0;">
          <div id="tp-dynamic-params-container"></div>
        </div>
      </div>
    `;
  }

  private renderAtlasesSubview(): string {
    const targets: AtlasTarget[] = ['Blocks', 'Blocks emission', 'Items', 'Items emission'];
    const currentAtlas = this.packedAtlases.get(this.atlasTarget) || this.compileCompositeTarget(this.atlasTarget);
    const filteredTiles = currentAtlas.tiles.filter((t) => {
      if (!this.atlasSearchQuery.trim()) return true;
      return t.name.toLowerCase().includes(this.atlasSearchQuery.toLowerCase());
    });

    return `
      <div style="display:grid;grid-template-columns:240px minmax(0, 1fr);height:100%;overflow:hidden;">
        <!-- LEFT PANE: Tile Outliner -->
        <aside class="dcc-pane" style="border-right:1px solid var(--line);">
          <div class="dcc-pane-hdr">
            <span>Composite Tiles <small style="color:var(--dim);font-weight:400;">(${escapeHtml(filteredTiles.length)})</small></span>
            <span class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(currentAtlas.width)}×${escapeHtml(currentAtlas.height)}</span>
          </div>
          <div class="dcc-subbar">
            <input type="text" id="tp-atlas-search" class="dcc-input" placeholder="Search atlas tiles..." value="${escapeHtml(this.atlasSearchQuery)}" />
          </div>
          <div id="tp-tiles-list" class="dcc-outliner">
            ${filteredTiles
              .map((tile) => {
                const isEmission = this.atlasTarget.includes('emission');
                const isItem = this.atlasTarget.startsWith('Items');
                const relPath = isEmission
                  ? `Emissions/${tile.name}.png`
                  : isItem
                  ? `Items/${tile.name}.png`
                  : `Blocks/${tile.name}.png`;
                const isOvr = this.store.entities.packOverrides.has(relPath);
                const pix = this.tilePixels.get(`${this.atlasTarget}:${tile.name}`);
                const thumbUrl = pix ? renderRgbaThumbDataUrl(pix) : '';
                return `
                  <div class="tp-tile-item dcc-outliner-row" data-name="${escapeHtml(tile.name)}">
                    ${
                      thumbUrl
                        ? `<img src="${thumbUrl}" alt="" style="width:20px;height:20px;image-rendering:pixelated;border:1px solid var(--line2);background:#141416;flex-shrink:0;" />`
                        : `<span style="width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line2);background:#141416;flex-shrink:0;">${iconSvg('fileImage', 11)}</span>`
                    }
                    <span class="mono" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:${isOvr ? 'var(--ok)' : 'var(--text)'};">${escapeHtml(tile.name)}</span>
                    <span class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(tile.width)}×${escapeHtml(tile.height)}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        </aside>

        <!-- RIGHT PANE: Composite Canvas -->
        <section class="dcc-pane" style="background:var(--bg);display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr" style="background:var(--panel);flex-wrap:wrap;">
            <div style="display:flex;gap:2px;">
              ${targets
                .map(
                  (t) => `
                <button type="button" class="tp-atlas-target-btn dcc-icon-btn ${this.atlasTarget === t ? 'on' : ''}" data-target="${t}">
                  ${t}
                </button>
              `,
                )
                .join('')}
            </div>

            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:11px;color:var(--dim);">Zoom</label>
              <input type="range" id="tp-zoom-slider" min="25" max="400" step="25" value="${escapeHtml(this.zoomPercent)}" style="width:90px;accent-color:var(--accent);cursor:pointer;" />
              <span id="tp-zoom-display" class="mono" style="font-size:11px;color:var(--text);min-width:38px;">${escapeHtml(this.zoomPercent)}%</span>
              <button type="button" id="tp-fit-btn" class="dcc-icon-btn">Fit</button>
              <button type="button" id="tp-recompile-btn" class="dcc-icon-btn">${iconSvg('refresh', 12)} Recompile</button>
            </div>
          </div>

          <div id="tp-canvas-viewport" style="flex:1;overflow:auto;padding:12px;display:flex;align-items:flex-start;justify-content:flex-start;background:var(--bg);">
            <canvas id="tp-atlas-canvas" width="${escapeHtml(currentAtlas.width)}" height="${escapeHtml(currentAtlas.height)}" style="border:1px solid var(--line2);image-rendering:pixelated;width:${Math.round((currentAtlas.width * this.zoomPercent) / 100)}px;height:${Math.round((currentAtlas.height * this.zoomPercent) / 100)}px;cursor:crosshair;"></canvas>
          </div>

          <div class="dcc-subbar" style="border-top:1px solid var(--line);border-bottom:0;justify-content:space-between;font-size:11px;color:var(--dim);">
            <span id="tp-hover-info" class="mono">
              ${
                this.hoveredTile
                  ? `Tile: ${escapeHtml(this.hoveredTile.name)} | (${this.hoveredTile.x}, ${this.hoveredTile.y}) | ${this.hoveredTile.width}×${this.hoveredTile.height}px`
                  : 'Hover over any tile on the composite atlas to inspect'
              }
            </span>
            <span class="mono">${escapeHtml(this.atlasTarget)} (${escapeHtml(currentAtlas.width)}×${escapeHtml(currentAtlas.height)}px)</span>
          </div>
        </section>
      </div>
    `;
  }

  private mountSubComponents(packConfig: PackConfigJSON): void {
    if (this.activeSubtab === 'pack') {
      const dynContainer = this.container.querySelector('#tp-dynamic-params-container') as HTMLElement | null;
      if (dynContainer) {
        this.dynamicParamsEditor = new DynamicParamsEditor({
          schema: { registry: this.store.fieldSchema, type: 'TexturePackInfo' },
          container: dynContainer,
          record: packConfig as Record<string, unknown>,
          knownKeys: ['Id', 'Name', 'Description', 'Author', 'Version'],
          suggestions: ['TargetGameVersion', 'MinResolution', 'MaxResolution', 'License', 'Homepage'],
          onChange: (updated) => {
            this.store.updatePackConfig(updated as PackConfigJSON, 'Update pack.json parameters');
          },
        });
      }
    } else if (this.activeSubtab === 'atlases') {
      const currentAtlas = this.packedAtlases.get(this.atlasTarget) || this.compileCompositeTarget(this.atlasTarget);
      this.mountCompositeCanvas(currentAtlas);
    }
  }

  private mountCompositeCanvas(atlas: PackedAtlas): void {
    const canvas = this.container.querySelector('#tp-atlas-canvas') as HTMLCanvasElement | null;
    if (!canvas || typeof canvas.getContext !== 'function') return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, atlas.width, atlas.height);
    const cell = 8;
    ctx.fillStyle = '#1c1c20';
    for (let y = 0; y < atlas.height; y += cell) {
      for (let x = 0; x < atlas.width; x += cell) {
        if ((x / cell + y / cell) % 2 === 1) {
          ctx.fillRect(x, y, Math.min(cell, atlas.width - x), Math.min(cell, atlas.height - y));
        }
      }
    }

    for (const tile of atlas.tiles) {
      const pix = this.tilePixels.get(`${this.atlasTarget}:${tile.name}`);
      if (pix) {
        blitTilePixelsToCanvas(ctx, pix, tile.x, tile.y, tile.width, tile.height);
      } else {
        ctx.fillStyle = '#25252a';
        ctx.fillRect(tile.x, tile.y, tile.width, tile.height);
      }

      if (this.hoveredTile?.name === tile.name) {
        ctx.strokeStyle = '#d9822b';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(tile.x + 0.5, tile.y + 0.5, Math.max(1, tile.width - 1), Math.max(1, tile.height - 1));
      }
    }
  }

  private attachEvents(
    packConfig: PackConfigJSON,
    diffEntries: TextureDiffEntry[],
    installRefs: InstallReferenceTextureEntry[],
  ): void {
    this.container.querySelectorAll<HTMLElement>('.tp-subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = btn.dataset.subtab as TexturePackSubtab;
        if (sub) {
          this.activeSubtab = sub;
          this.render();
        }
      });
    });

    const rawBtn = this.container.querySelector('#tp-raw-json-btn') as HTMLButtonElement | null;
    rawBtn?.addEventListener('click', () => this.openRawJson());

    if (this.activeSubtab === 'textures') {
      const searchInput = this.container.querySelector('#tp-tex-search') as HTMLInputElement | null;
      searchInput?.addEventListener('input', () => {
        this.searchQuery = searchInput.value;
        this.render();
      });

      this.container.querySelectorAll<HTMLElement>('.tp-cat-filter-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cat = btn.dataset.cat as TextureCategoryFilter;
          if (cat) {
            this.categoryFilter = cat;
            this.render();
          }
        });
      });

      this.container.querySelectorAll<HTMLElement>('.tp-btn-paint').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id || '';
          const cat = (btn.dataset.cat || 'Blocks') as 'Blocks' | 'Items' | 'Emissions';
          const entry = diffEntries.find((d) => d.id === id && d.category === cat);
          if (!entry) return;
          const srcBytes = entry.packBytes ?? entry.baseBytes;
          const defSize = cat === 'Items' ? 16 : 32;
          const decoded = srcBytes
            ? getCachedDecodedTile(
                `tp:paint:${entry.relativePath}`,
                srcBytes,
                entry.packWidth ?? entry.baseWidth ?? defSize,
                entry.packHeight ?? entry.baseHeight ?? defSize,
              )
            : { width: defSize, height: defSize, rgba: new Uint8Array(defSize * defSize * 4) };
          void TexturePainterModal.open({
            title: `Paint Pack Override: ${id}`,
            subtitle: entry.relativePath,
            width: decoded.width,
            height: decoded.height,
            initialOn: decoded.rgba,
            allowEmissionLayer: false,
            onSave: (res) => {
              const relPath = this.store.setPackOverride(`${cat}/${id}.png`, res.pngBytes, id);
              this.callbacks?.onStatus(`Saved Texture Pack override (${relPath}, ${res.width}x${res.height})`);
            },
          });
        });
      });

      this.container.querySelectorAll<HTMLElement>('.tp-btn-copy').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id || '';
          const cat = (btn.dataset.cat || 'Blocks') as 'Blocks' | 'Items' | 'Emissions';
          const entry = diffEntries.find((d) => d.id === id && d.category === cat);
          if (!entry) return;

          const baseBytes = entry.baseBytes || new Uint8Array(32 * 32 * 4);
          const relPath = this.store.setPackOverride(`${cat}/${id}.png`, baseBytes, id);
          this.callbacks?.onStatus(`Copied ${id} into Texture Pack (${relPath})`);
        });
      });

      this.container.querySelectorAll<HTMLElement>('.tp-btn-remove').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id || '';
          const cat = (btn.dataset.cat || 'Blocks') as 'Blocks' | 'Items' | 'Emissions';
          const removed = this.store.removePackOverride(`${cat}/${id}.png`, id);
          if (removed) {
            this.callbacks?.onStatus(`Removed override for ${id}`);
          }
        });
      });

      this.container.querySelectorAll<HTMLElement>('.tp-btn-create-override').forEach((btn) => {
        btn.addEventListener('click', () => {
          const resPath = btn.dataset.resPath || '';
          const overrideRelPath = btn.dataset.overridePath || '';
          const id = btn.dataset.id || overrideRelPath;
          if (!resPath || !overrideRelPath) return;
          const ref = installRefs.find((r) => r.resourcePath === resPath);
          const bytes = ref?.bytes ?? this.store.getInstallResourceBytes(resPath);
          if (!bytes || bytes.byteLength === 0) return;
          const savedPath = this.store.setPackOverride(overrideRelPath, bytes, id);
          this.callbacks?.onStatus(`Created pack override from install reference (${savedPath})`);
          this.render();
        });
      });

      const linkBtn = this.container.querySelector('#tp-link-resources-btn');
      linkBtn?.addEventListener('click', () => {
        void this.store
          .linkInstallResourcesFolder()
          .then((msg) => {
            this.callbacks?.onStatus(msg);
            this.render();
          })
          .catch((err: unknown) => {
            if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'AbortError') return;
            this.callbacks?.onError(err instanceof Error ? err.message : String(err));
          });
      });

      const loadOnlineBtn = this.container.querySelector('#tp-load-online-resources-btn');
      loadOnlineBtn?.addEventListener('click', () => {
        void this.store
          .loadOnlineResourcesPack('full')
          .then((count) => {
            this.callbacks?.onStatus(`Loaded ${count} online install resource files`);
            this.render();
          })
          .catch((err: unknown) => {
            this.callbacks?.onError(err instanceof Error ? err.message : String(err));
          });
      });
    } else if (this.activeSubtab === 'pack') {
      const bindField = (selector: string, key: keyof PackConfigJSON) => {
        const el = this.container.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement | null;
        el?.addEventListener('input', () => {
          const cur = this.store.entities.packConfig ?? packConfig;
          this.store.updatePackConfig({ ...cur, [key]: el.value }, `Update pack.json ${String(key)}`);
        });
      };

      bindField('#tp-pack-id', 'Id');
      bindField('#tp-pack-name', 'Name');
      bindField('#tp-pack-version', 'Version');
      bindField('#tp-pack-author', 'Author');
      bindField('#tp-pack-desc', 'Description');
    } else if (this.activeSubtab === 'atlases') {
      const currentAtlas = this.packedAtlases.get(this.atlasTarget) || this.compileCompositeTarget(this.atlasTarget);

      this.container.querySelectorAll<HTMLElement>('.tp-atlas-target-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = btn.dataset.target as AtlasTarget;
          if (target) {
            this.atlasTarget = target;
            this.hoveredTile = null;
            this.render();
          }
        });
      });

      const zoomSlider = this.container.querySelector('#tp-zoom-slider') as HTMLInputElement | null;
      const zoomDisplay = this.container.querySelector('#tp-zoom-display') as HTMLElement | null;
      const canvas = this.container.querySelector('#tp-atlas-canvas') as HTMLCanvasElement | null;
      zoomSlider?.addEventListener('input', () => {
        this.zoomPercent = parseInt(zoomSlider.value, 10) || 100;
        if (zoomDisplay) zoomDisplay.textContent = `${this.zoomPercent}%`;
        if (canvas) {
          canvas.style.width = `${Math.round((currentAtlas.width * this.zoomPercent) / 100)}px`;
          canvas.style.height = `${Math.round((currentAtlas.height * this.zoomPercent) / 100)}px`;
        }
      });

      const fitBtn = this.container.querySelector('#tp-fit-btn') as HTMLButtonElement | null;
      fitBtn?.addEventListener('click', () => {
        this.zoomPercent = 100;
        this.render();
      });

      const searchInput = this.container.querySelector('#tp-atlas-search') as HTMLInputElement | null;
      searchInput?.addEventListener('input', () => {
        this.atlasSearchQuery = searchInput.value;
        this.render();
      });

      const recompileBtn = this.container.querySelector('#tp-recompile-btn') as HTMLButtonElement | null;
      recompileBtn?.addEventListener('click', () => {
        if (this.estimateTotalTiles() >= ASYNC_TILE_THRESHOLD) {
          void this.recompileCompositeAtlasesAsync().then(() => {
            this.callbacks?.onStatus(`Recompiled composite ${this.atlasTarget} atlas`);
          });
        } else {
          this.recompileCompositeAtlases();
          this.render();
          this.callbacks?.onStatus(`Recompiled composite ${this.atlasTarget} atlas`);
        }
      });

      canvas?.addEventListener('mousemove', (e: MouseEvent) => {
        const scale = this.zoomPercent / 100;
        const x = Math.floor((e.offsetX || 0) / scale);
        const y = Math.floor((e.offsetY || 0) / scale);
        const tile = hitTestAtlasTile(currentAtlas, x, y);
        if (tile?.name !== this.hoveredTile?.name) {
          this.hoveredTile = tile;
          const hoverInfo = this.container.querySelector('#tp-hover-info');
          if (hoverInfo) {
            hoverInfo.textContent = tile
              ? `Tile: ${tile.name} | (${tile.x}, ${tile.y}) | ${tile.width}×${tile.height}px`
              : 'Hover over any tile on the composite atlas to inspect';
          }
          this.mountCompositeCanvas(currentAtlas);
        }
      });

      this.container.querySelectorAll<HTMLElement>('.tp-tile-item').forEach((el) => {
        el.addEventListener('click', () => {
          const name = el.dataset.name || '';
          const found = currentAtlas.tiles.find((t) => t.name === name) || null;
          this.hoveredTile = found;
          this.mountCompositeCanvas(currentAtlas);
        });
      });
    }
  }

  unmount(): void {
    this.destroyed = true;
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.dynamicParamsEditor) {
      this.dynamicParamsEditor.destroy();
      this.dynamicParamsEditor = null;
    }
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    this.container.innerHTML = '';
  }

  destroy(): void {
    this.unmount();
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    this.rawJsonModal = new RawJsonEditorComponent({
      title: 'Raw Texture Pack Metadata — pack.json',
      filePath: 'pack.json',
      initialValue: this.store.entities.packConfig,
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object') {
          this.store.updatePackConfig(parsed as PackConfigJSON, 'Apply raw pack.json');
          this.render();
          this.callbacks?.onStatus('Applied raw pack.json edits');
        }
      },
    });
    this.rawJsonModal.open();

  }
}
