import type { EntryActions } from '../mod/mod-state';
import { describeItemUses, findItemUses } from '../../core/item-uses';
import type {
  ItemJSON,
  ItemType,
  EquipmentSlot,
  WeaponItemJSON,
  MeleeItemJSON,
  DrillItemJSON,
  ConsumableItemJSON,
  EquipmentItemJSON,
  RepairToolItemJSON,
  MobSpawnerItemJSON,
  PictureItemJSON,
  LocatorItemJSON,
  WeaponChargeJSON,
  WeaponHomingJSON,
  BoostJSON,
  ChargeRangeJSON,
} from '../../core/items';
import { getVersionProfile } from '../../schema/versions';
import { iconSvg } from '../components/icons';
import { attachFieldMenu } from '../components/field-menu';
import { installFieldTooltips } from '../components/field-help-tooltip';
import {
  createLazyMediaHydrator,
  isRealBrowserDom,
  mountInlineProgress,
  runProgressiveBatches,
  uiFrameScheduler,
  type LazyMediaHydrator,
  type ProgressiveBatchHandle,
} from '../components/progress-bar';
import { globalPluginRegistry } from '../../core/plugins';
import {
  MEDIAWIKI_PLUGIN_ID,
  bindEntityPluginActions,
  ensureBuiltinPluginsRegistered,
  renderEntityPluginActionsHtml,
  syncRegistryWithStore,
} from '../plugins';
import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import { TexturePainterModal } from '../components/texture-painter-modal';
import { decodeTileBytesToRgba } from './atlases-panel';
import { ItemPreview } from '../preview/item-preview';
import { escapeHtml } from '../../core/syntax-highlight';
import { sanitizeExternalHttpUrl, wikiPageUrl } from '../../core/wiki-export';
import { getActiveWikiPreset, loadWikiAddonPrefs } from '../../core/wiki-prefs';

const INITIAL_ITEM_BATCH = 56;
const ITEM_CHUNK_SIZE = 64;

interface ItemSearchEntry {
  id: string;
  type: string;
  searchBlob: string;
}

export class ItemsPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private cb: ModHubCallbacks;

  private selectedId: string | null = null;
  private filterText = '';
  private filterType: string = 'all';

  private preview: ItemPreview | null = null;
  private dynamicParams: DynamicParamsEditor | null = null;
  private unsub: (() => void) | null = null;
  private unsubWiki: (() => void) | null = null;
  private unsubProgress: (() => void) | null = null;
  private progressiveHandle: ProgressiveBatchHandle | null = null;
  private spriteHydrator: LazyMediaHydrator | null = null;
  private storeRev = 0;
  private cachedSearchKey = '';
  private cachedSearchIndex: ItemSearchEntry[] = [];
  private cachedFilteredKey = '';
  private cachedFilteredIds: string[] = [];
  private renderedDomKey = '';
  private progressiveComplete = true;
  private mounted = false;
  private destroyed = false;
  private isRendering = false;

  constructor(container: HTMLElement, store: StudioStore, cb: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.cb = cb;
  }

  private computePluginSig(): string {
    const rawExtends = this.store.workspace.config?.Extends;
    const evalCtx = {
      extendsMod: typeof rawExtends === 'string' ? rawExtends : this.store.workspace.extendsMod ?? '',
      activeWorkspace: this.store.activeWorkspaceTab,
      activeSection: 'items',
      targetVersion: this.store.targetVersion,
    };
    const wikiPrefs = loadWikiAddonPrefs();
    const wikiState = globalPluginRegistry.getState(MEDIAWIKI_PLUGIN_ID);
    const wikiActive = globalPluginRegistry.isActive(MEDIAWIKI_PLUGIN_ID);
    const showWikiLinks = wikiActive && Boolean(wikiState?.settings.showListLinks ?? wikiPrefs.showListLinks);
    const wikiBase = getActiveWikiPreset(wikiPrefs).baseUrl;
    const selectedItem = this.selectedId ? this.store.entities.items.get(this.selectedId) : null;
    const entityPayload =
      selectedItem && this.selectedId ? { itemId: this.selectedId, item: selectedItem } : undefined;
    const actSig = globalPluginRegistry
      .getEntityActions('item', evalCtx, entityPayload)
      .map((a) => `${a.pluginId}:${a.id}:${a.buttonId ?? ''}:${a.label}`)
      .join(',');
    return `${wikiActive ? 1 : 0}|${showWikiLinks ? 1 : 0}|${wikiBase}|${actSig}`;
  }

  mount(container?: HTMLElement): void {
    if (container) {
      this.container = container;
    }
    this.destroyed = false;
    this.ensureInitialData();

    if (!this.mounted) {
      ensureBuiltinPluginsRegistered();
      let lastPluginSig = this.computePluginSig();

      this.unsub = this.store.subscribe((kind, detail) => {
        if (kind === 'item' || kind === 'workspace' || kind === 'meta' || kind === 'paint' || kind === 'resources') {
          this.storeRev++;
        }
        if (kind === 'workspace') {
          this.ensureInitialData();
        }
        if (kind === 'item' || kind === 'workspace' || kind === 'meta') {
          if (detail?.entityId && detail.entityId !== 'order' && kind === 'item') {
            this.selectedId = detail.entityId;
          }
          if (this.container.dataset?.hubHidden === '1') {
            this.renderedDomKey = '';
            return;
          }
          this.render();
          lastPluginSig = this.computePluginSig();
        }
      });
      this.unsubWiki = globalPluginRegistry.subscribe(() => {
        const nextSig = this.computePluginSig();
        if (nextSig === lastPluginSig) return;
        lastPluginSig = nextSig;
        this.storeRev++;
        if (!this.mounted || this.isRendering) return;
        if (this.container.dataset?.hubHidden === '1') {
          this.renderedDomKey = '';
          return;
        }
        this.render();
      });
      this.mounted = true;
    }

    if (!this.selectedId && this.store.entities.itemOrder.length > 0) {
      this.selectedId = this.store.entities.itemOrder[0]!;
    }
    this.render();
  }

  private computeDomKey(): string {
    const order = this.store.entities.itemOrder;
    const items = this.store.entities.items;
    const cur = this.selectedId ? items.get(this.selectedId) : null;
    return [
      this.storeRev,
      items.size,
      order.length,
      order[0] ?? '',
      order[order.length - 1] ?? '',
      this.selectedId ?? '',
      cur?.Name ?? '',
      cur?.Type ?? '',
      this.store.targetVersion,
      this.filterText,
      this.filterType,
      this.computePluginSig(),
    ].join('|');
  }

  activateCached(): boolean {
    if (this.destroyed || !this.mounted || this.container.children.length === 0 || !this.progressiveComplete) {
      return false;
    }
    if (this.renderedDomKey !== this.computeDomKey()) {
      return false;
    }
    if (!this.preview || this.preview.isDisposed) {
      uiFrameScheduler(() => {
        if (this.destroyed || this.container.dataset?.hubHidden === '1') return;
        this.mountPreview();
      });
    }
    return true;
  }

  unmount(): void {
    this.destroyed = true;
    this.renderedDomKey = '';
    this.progressiveHandle?.cancel();
    this.progressiveHandle = null;
    this.spriteHydrator?.disconnect();
    this.spriteHydrator = null;
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.unsubWiki) {
      this.unsubWiki();
      this.unsubWiki = null;
    }
    if (this.preview) {
      this.preview.dispose();
      this.preview = null;
    }
    this.container.innerHTML = '';
    this.mounted = false;
  }

  destroy(): void {
    this.unmount();
  }

  private ensureInitialData(): void {
    if (this.store.entities.items.size === 0) {
      const defaultItem: ItemJSON = {
        ID: 'iron_plate',
        Name: 'Iron Plate',
        Description: 'Sturdy structural metal plate',
        Type: 'item',
        Category: 'Materials',
        MaxStack: 64,
        ModelDepth: 0.5,
      };
      this.store.entities.items.set('iron_plate', defaultItem);
      this.store.entities.itemOrder = ['iron_plate'];
    }
    if (this.store.entities.itemOrder.length === 0) {
      this.store.entities.itemOrder = Array.from(this.store.entities.items.keys());
    }
    this.store.seedMissingEntityBaselines();
  }

  render(): void {
    if (this.isRendering) return;
    this.isRendering = true;
    try {
      this.renderInner();
    } finally {
      this.isRendering = false;
    }
  }

  private renderInner(): void {
    this.store.seedMissingEntityBaselines();
    if (!this.selectedId || !this.store.entities.items.has(this.selectedId)) {
      this.selectedId = this.store.entities.itemOrder[0] ?? Array.from(this.store.entities.items.keys())[0] ?? null;
    }

    syncRegistryWithStore(this.store);
    const selectedItem = this.selectedId ? this.store.entities.items.get(this.selectedId) : null;
    const allowedFilterTypes = new Set<string>(getVersionProfile(this.store.targetVersion).itemTypes);
    for (const it of this.store.entities.items.values()) {
      if (it.Type) allowedFilterTypes.add(it.Type);
    }
    const filterTypeOpts = Array.from(allowedFilterTypes);
    const itemPluginActionsHtml =
      selectedItem && this.selectedId
        ? renderEntityPluginActionsHtml(
            this.store,
            'item',
            { itemId: this.selectedId, item: selectedItem },
            { buttonClass: 'dcc-icon-btn', style: 'padding:1px 6px;font-size:10px;' },
          )
        : '';
    this.container.innerHTML = `
      <div class="items-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--panel);color:var(--text);">
        <!-- Subbar -->
        <div class="items-topbar dcc-subbar" style="justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;">Items Catalog</span>
            <span class="mono" style="font-size:11px;color:var(--dim);">(${escapeHtml(this.store.entities.items.size)} items)</span>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="it-raw-json-btn">{ } Raw JSON</button>
          </div>
        </div>

        <!-- 3-Column DCC Layout: Catalog Outliner (Left) | 3D Viewport (Center) | 2-Column Property Inspector (Right) -->
        <div class="items-grid-body" style="flex:1;display:grid;grid-template-columns:var(--mod-items-cat-w, 240px) minmax(260px, 1fr) var(--mod-items-insp-w, 420px);overflow:hidden;min-height:0;">
          <!-- Column 1: Items Outliner -->
          <div class="dcc-pane" style="border-right:1px solid var(--line);">
            <div style="padding:6px;border-bottom:1px solid var(--line);display:flex;flex-direction:column;gap:4px;background:var(--panel2);">
              <input type="text" id="it-search-in" class="dcc-input" value="${escapeHtml(this.filterText)}" placeholder="Search items..." />
              <div style="display:flex;gap:4px;">
                <select id="it-type-filter-sel" class="dcc-input" style="flex:1;">
                  <option value="all" ${this.filterType === 'all' ? 'selected' : ''}>All Types</option>
                  ${filterTypeOpts.map((t) => `<option value="${escapeHtml(t)}" ${this.filterType === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
                </select>
                <button type="button" id="it-new-item-btn" style="padding:2px 8px;">+ New</button>
              </div>
            </div>
            <div id="it-list-container" class="dcc-outliner"></div>
            <div style="padding:6px;border-top:1px solid var(--line);display:flex;gap:4px;background:var(--panel2);">
              <button type="button" id="it-move-up-btn" style="padding:2px 6px;" title="Move Up in order.json">▲</button>
              <button type="button" id="it-move-down-btn" style="padding:2px 6px;" title="Move Down in order.json">▼</button>
              <button type="button" id="it-dup-item-btn" style="flex:1;padding:2px 6px;">Duplicate</button>
              <button type="button" id="it-del-item-btn" class="btn-danger" style="padding:2px 8px;">Delete</button>
            </div>
          </div>

          <!-- Column 2: 3D Preview Viewport (Center) -->
          <div class="dcc-pane" style="background:var(--bg);border-right:1px solid var(--line);">
            <div class="dcc-pane-hdr">
              <span>3D Item Depth &amp; Model</span>
              <div style="display:flex;gap:6px;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;">
                <button type="button" id="it-paint-sprite-btn" class="dcc-icon-btn" style="padding:1px 6px;font-size:10px;" title="Paint 2D Item Sprite &amp; Glow Mask">${iconSvg('brush', 11)} Paint Sprite</button>
                ${itemPluginActionsHtml}
                <label style="font-size:11px;color:var(--text);cursor:pointer;display:flex;align-items:center;gap:4px;">
                  <input type="checkbox" id="it-prev-spin" ${this.preview?.isAutoRotating !== false ? 'checked' : ''} /> Spin
                </label>
                <button type="button" id="it-prev-reset" style="padding:1px 6px;font-size:10px;">Reset</button>
              </div>
            </div>
            <div id="it-preview-mount" style="flex:1;position:relative;overflow:hidden;min-height:240px;"></div>
          </div>

          <!-- Column 3: Docked 2-Column Property Inspector (Right) -->
          <div class="dcc-pane" style="overflow-y:auto;">
            ${this.renderInspectorHtml()}
          </div>
        </div>
      </div>
    `;

    this.unsubProgress?.();
    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-items');

    const listEl = this.container.querySelector('#it-list-container') as HTMLElement | null;
    if (listEl) {
      this.populateItemList(listEl);
    }

    const totalFiltered = this.getFilteredIdsCached().length;
    const deferHeavyPreview =
      totalFiltered > INITIAL_ITEM_BATCH &&
      isRealBrowserDom(this.container) &&
      (!this.preview || this.preview.isDisposed);

    this.bindEvents();
    if (deferHeavyPreview) {
      uiFrameScheduler(() => {
        if (this.destroyed || this.container.dataset?.hubHidden === '1') return;
        this.mountPreview();
      });
    } else {
      this.mountPreview();
    }
    this.mountDynamicParams();
    installFieldTooltips(this.container, () => this.store.fieldSchema, 'ItemJSON');
  }

  private getFilteredIdsCached(): string[] {
    const order = this.store.entities.itemOrder;
    const itemsMap = this.store.entities.items;
    const searchKey = `${this.storeRev}|${itemsMap.size}|${order.length}|${order[0] ?? ''}|${order[order.length - 1] ?? ''}`;
    if (this.cachedSearchKey !== searchKey) {
      const idxList: ItemSearchEntry[] = [];
      for (const id of order) {
        const item = itemsMap.get(id);
        if (!item) continue;
        idxList.push({
          id,
          type: item.Type || 'item',
          searchBlob: `${id.toLowerCase()}\n${(item.Name || '').toLowerCase()}`,
        });
      }
      this.cachedSearchIndex = idxList;
      this.cachedSearchKey = searchKey;
      this.cachedFilteredKey = '';
    }
    const q = this.filterText.toLowerCase();
    const filterKey = `${searchKey}|${this.filterType}|${q}`;
    if (this.cachedFilteredKey === filterKey) {
      return this.cachedFilteredIds;
    }
    const filtered: string[] = [];
    for (const entry of this.cachedSearchIndex) {
      if (this.filterType !== 'all' && entry.type !== this.filterType) continue;
      if (q && !entry.searchBlob.includes(q)) continue;
      filtered.push(entry.id);
    }
    this.cachedFilteredKey = filterKey;
    this.cachedFilteredIds = filtered;
    return filtered;
  }

  private renderSingleItemCardHtml(
    id: string,
    showWikiLinks: boolean,
    wikiBase: string,
    eagerSprite: boolean,
  ): string {
    const item = this.store.entities.items.get(id);
    if (!item) return '';
    const isSelected = id === this.selectedId;
    const displayName = item.Name || id;
    const safeWikiHref = showWikiLinks ? sanitizeExternalHttpUrl(wikiPageUrl(displayName, wikiBase)) : null;
    const cachedUrl = this.store.iconCache.get(`i:${id}`);
    const resolvedUrl = cachedUrl !== undefined ? cachedUrl : eagerSprite ? this.store.getItemSpriteUrl(id) : null;
    return `
      <div class="it-list-card dcc-outliner-row ${isSelected ? 'on' : ''}" data-id="${escapeHtml(id)}" style="height:auto;padding:5px 8px;">
        <div class="it-sprite-box" style="width:22px;height:22px;background:var(--bg);border:1px solid var(--line2);display:flex;align-items:center;justify-content:center;flex:none;">
          ${
            resolvedUrl
              ? `<img src="${escapeHtml(resolvedUrl)}" alt="" width="18" height="18" style="width:18px;height:18px;image-rendering:pixelated;" />`
              : resolvedUrl === ''
                ? iconSvg('items', 12)
                : `<span class="it-sprite-slot" data-sprite-id="${escapeHtml(id)}" style="display:inline-flex;align-items:center;justify-content:center;">${iconSvg('items', 12)}</span>`
          }
        </div>
        <div style="flex:1;overflow:hidden;">
          <div class="label" title="${escapeHtml(displayName)} (${escapeHtml(id)})" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(displayName)} <span class="mono" style="color:var(--dim);font-size:10.5px;">(${escapeHtml(id)})</span></div>
        </div>
        ${safeWikiHref ? `<a class="dcc-wiki-link" href="${escapeHtml(safeWikiHref)}" target="_blank" rel="noopener noreferrer" title="Open ${escapeHtml(displayName)} on Wiki (new tab)" style="font-size:10.5px;color:#6bb3ff;text-decoration:none;padding:1px 4px;border-radius:2px;flex-shrink:0;">&#8599;</a>` : ''}
      </div>
    `;
  }

  private populateItemList(listEl: HTMLElement): void {
    this.progressiveHandle?.cancel();
    this.progressiveHandle = null;
    this.spriteHydrator?.disconnect();
    this.spriteHydrator = null;

    const filtered = this.getFilteredIdsCached();
    if (filtered.length === 0) {
      listEl.innerHTML = `<div style="padding:12px;text-align:center;color:var(--dim);font-size:11px;">No items match filter.</div>`;
      this.progressiveComplete = true;
      this.renderedDomKey = this.computeDomKey();
      return;
    }

    const wikiPrefs = loadWikiAddonPrefs();
    const wikiState = globalPluginRegistry.getState(MEDIAWIKI_PLUGIN_ID);
    const showWikiLinks =
      globalPluginRegistry.isActive(MEDIAWIKI_PLUGIN_ID) &&
      Boolean(wikiState?.settings.showListLinks ?? wikiPrefs.showListLinks);
    const wikiBase = getActiveWikiPreset(wikiPrefs).baseUrl;

    const needsChunking = filtered.length > INITIAL_ITEM_BATCH;
    const eagerSprite = !needsChunking;
    const initialIds = needsChunking ? filtered.slice(0, INITIAL_ITEM_BATCH) : filtered;
    let extraSelectedId: string | null = null;
    if (needsChunking && this.selectedId && !initialIds.includes(this.selectedId) && filtered.includes(this.selectedId)) {
      extraSelectedId = this.selectedId;
    }
    const nowIds = extraSelectedId ? [...initialIds, extraSelectedId] : initialIds;
    listEl.innerHTML = nowIds
      .map((id) => this.renderSingleItemCardHtml(id, showWikiLinks, wikiBase, eagerSprite))
      .join('');

    this.spriteHydrator = createLazyMediaHydrator({
      root: listEl,
      batchPerFrame: 8,
      idleBatch: 4,
      hydrate: (slotEl) => {
        if (this.destroyed) return;
        const itemId = slotEl.dataset.spriteId;
        if (!itemId) return;
        const url = this.store.getItemSpriteUrl(itemId);
        if (!url) return;
        const box = slotEl.parentElement;
        if (box) {
          box.innerHTML = `<img src="${escapeHtml(url)}" alt="" width="18" height="18" style="width:18px;height:18px;image-rendering:pixelated;" />`;
        }
      },
    });
    listEl.querySelectorAll<HTMLElement>('.it-sprite-slot').forEach((slot) => {
      this.spriteHydrator?.observe(slot);
    });

    if (needsChunking) {
      this.progressiveComplete = false;
      this.progressiveHandle = runProgressiveBatches({
        items: filtered,
        startIndex: INITIAL_ITEM_BATCH,
        chunkSize: ITEM_CHUNK_SIZE,
        taskId: 'panel-load-items',
        label: 'Loading items catalog',
        unitLabel: 'items',
        targetId: 'mh-sec-items',
        onBatch: (slice) => {
          if (this.destroyed) return;
          const host = this.container.querySelector('#it-list-container') as HTMLElement | null;
          if (!host) return;
          const html = slice
            .filter((id) => id !== extraSelectedId)
            .map((id) => this.renderSingleItemCardHtml(id, showWikiLinks, wikiBase, false))
            .join('');
          if (!html) return;
          const scratch = document.createElement('div');
          scratch.innerHTML = html;
          const nodes = Array.from(scratch.children as unknown as ArrayLike<HTMLElement>);
          for (const node of nodes) {
            node.remove?.();
            host.appendChild(node);
            const slot = node.querySelector<HTMLElement>('.it-sprite-slot');
            if (slot) this.spriteHydrator?.observe(slot);
          }
        },
        onComplete: (completedAll) => {
          this.progressiveHandle = null;
          if (completedAll && !this.destroyed) {
            this.progressiveComplete = true;
            this.renderedDomKey = this.computeDomKey();
          }
        },
      });
    } else {
      this.progressiveComplete = true;
      this.renderedDomKey = this.computeDomKey();
    }
  }

  private renderInspectorHtml(): string {
    const item = this.selectedId ? this.store.entities.items.get(this.selectedId) : null;
    if (!item) {
      return `<div style="color:var(--dim);text-align:center;padding:32px;font-size:12px;">Select or create an item to inspect.</div>`;
    }

    const typeStr = item.Type || 'item';
    const allowedItemTypes = getVersionProfile(this.store.targetVersion).itemTypes;
    const typeOptions = allowedItemTypes.includes(typeStr) ? allowedItemTypes : [typeStr, ...allowedItemTypes];
    const glow = item.GlowColor ?? { r: 0, g: 0, b: 0 };
    const glowHex = `#${[glow.r, glow.g, glow.b].map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('')}`;
    const repMats = Array.isArray(item.RepairMaterials) ? item.RepairMaterials : [];
    const repMatsHtml = repMats
      .map(
        (rm, idx) => `
        <div class="it-repmat-row" style="display:flex;gap:4px;align-items:center;width:100%;">
          <input type="text" class="it-repmat-item dcc-input mono" data-idx="${idx}" value="${escapeHtml(rm.Item ?? '')}" placeholder="item_id" style="flex:1;" />
          <input type="number" class="it-repmat-qty dcc-input" data-idx="${idx}" min="1" max="255" value="${escapeHtml(rm.Quantity ?? 1)}" style="width:54px;" />
          <button type="button" class="it-repmat-pick dcc-icon-btn" data-idx="${idx}" title="Pick Item" style="padding:0 5px;">...</button>
          <button type="button" class="it-repmat-del dcc-icon-btn btn-danger" data-idx="${idx}" title="Remove" style="padding:0 5px;">x</button>
        </div>`,
      )
      .join('');

    return `
      <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Common Item Properties</span></div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row" data-help-field="ID">
          <div class="dcc-prop-label">ID (Identifier)</div>
          <div class="dcc-prop-val"><input type="text" id="it-id-in" class="dcc-input mono" value="${escapeHtml(item.ID)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Name">
          <div class="dcc-prop-label">Name (Display)</div>
          <div class="dcc-prop-val"><input type="text" id="it-name-in" class="dcc-input" value="${escapeHtml(item.Name)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Category">
          <div class="dcc-prop-label">Category</div>
          <div class="dcc-prop-val"><input type="text" id="it-cat-in" class="dcc-input" value="${escapeHtml(item.Category ?? 'Materials')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Type">
          <div class="dcc-prop-label">Item Type</div>
          <div class="dcc-prop-val">
            <select id="it-type-sel" class="dcc-input" value="${escapeHtml(typeStr)}">
              ${typeOptions.map((t) => `<option value="${escapeHtml(t)}" ${typeStr === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="MaxStack">
          <div class="dcc-prop-label">MaxStack</div>
          <div class="dcc-prop-val"><input type="number" id="it-maxstack-in" class="dcc-input" min="1" max="255" value="${escapeHtml(item.MaxStack ?? 64)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Durability">
          <div class="dcc-prop-label">Durability (0.1.6)</div>
          <div class="dcc-prop-val"><input type="number" id="it-durability-in" class="dcc-input" min="0" value="${escapeHtml(item.Durability ?? 0)}" placeholder="0 = indestructible" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="BindsToOwner">
          <div class="dcc-prop-label">BindsToOwner (0.1.6)</div>
          <div class="dcc-prop-val"><input type="checkbox" id="it-binds-chk" ${item.BindsToOwner ? 'checked' : ''} /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="RepairMaterials" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
          <div class="dcc-prop-label">RepairMaterials [ ${escapeHtml(repMats.length)} ]</div>
          <div class="dcc-prop-val" style="flex-direction:column;align-items:flex-start;gap:4px;">
            ${repMatsHtml}
            <button type="button" id="it-repmat-add-btn" class="dcc-icon-btn" style="padding:1px 6px;font-size:10.5px;">${iconSvg('plus', 10)} Add Material</button>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="ModelDepth">
          <div class="dcc-prop-label">ModelDepth</div>
          <div class="dcc-prop-val"><input type="number" id="it-depth-in" class="dcc-input" step="0.05" min="0.05" max="5" value="${escapeHtml(item.ModelDepth ?? 1.0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="GlowColor">
          <div class="dcc-prop-label">GlowColor</div>
          <div class="dcc-prop-val">
            <input type="color" id="it-glow-picker" value="${glowHex}" style="width:24px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex:none;" />
            <div class="dcc-vec3" style="flex:1;">
              <div class="st-axis x"><span>R</span><input type="number" id="it-glow-r" min="0" max="255" value="${escapeHtml(glow.r)}" placeholder="R" /></div>
              <div class="st-axis y"><span>G</span><input type="number" id="it-glow-g" min="0" max="255" value="${escapeHtml(glow.g)}" placeholder="G" /></div>
              <div class="st-axis z"><span>B</span><input type="number" id="it-glow-b" min="0" max="255" value="${escapeHtml(glow.b)}" placeholder="B" /></div>
            </div>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="Sprite">
          <div class="dcc-prop-label">Sprite Key / Path</div>
          <div class="dcc-prop-val"><input type="text" id="it-sprite-in" class="dcc-input mono" value="${escapeHtml(item.Sprite ?? '')}" placeholder="e.g. iron_plate_sprite" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Description">
          <div class="dcc-prop-label">Description</div>
          <div class="dcc-prop-val"><input type="text" id="it-desc-in" class="dcc-input" value="${escapeHtml(item.Description ?? '')}" placeholder="Item flavor text or utility..." /></div>
        </div>
      </div>

      <!-- Type-Specific Parameters Section -->
      <div class="dcc-sec-hdr"><span class="chev">▾</span><span>${typeStr.toUpperCase()} Specific Parameters</span></div>
      <div class="dcc-sec-body dcc-prop-grid">
        ${this.renderTypeSpecificFormHtml(item)}
      </div>

      <!-- Dynamic Custom Parameters -->
      <div id="it-dyn-mount"></div>
    `;
  }

  private rgbToHex(c: { r?: number; g?: number; b?: number } | undefined): string {
    const h = (v: number | undefined) => Math.min(255, Math.max(0, Math.round(v ?? 255))).toString(16).padStart(2, '0');
    return `#${h(c?.r)}${h(c?.g)}${h(c?.b)}`;
  }

  private jsonText(v: unknown): string {
    return v === undefined || v === null ? '' : JSON.stringify(v, null, 2);
  }

  /** Binds an RGB picker + three numbers to item[key]: the model updates while dragging, undo/save on release. */
  private bindRgb(item: ItemJSON, key: string, ids: [string, string, string, string]): void {
    const [pid, rid, gid, bid] = ids;
    const picker = this.container.querySelector(`#${pid}`) as HTMLInputElement | null;
    const els = [rid, gid, bid].map((i) => this.container.querySelector(`#${i}`) as HTMLInputElement | null);
    if (!picker) return;
    const rec = item as Record<string, unknown>;
    const apply = (r: number, g: number, b: number) => {
      const c = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
      const col = { r: c(r), g: c(g), b: c(b) };
      rec[key] = col;
      picker.value = this.rgbToHex(col);
      if (els[0]) els[0].value = String(col.r);
      if (els[1]) els[1].value = String(col.g);
      if (els[2]) els[2].value = String(col.b);
    };
    picker.addEventListener('input', () => {
      const h = picker.value;
      apply(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16));
      this.updatePreviewItem();
    });
    picker.addEventListener('change', () => this.saveItemChanges(`Update ${key}`));
    els.forEach((el) => el?.addEventListener('change', () => {
      apply(Number(els[0]?.value || 0), Number(els[1]?.value || 0), Number(els[2]?.value || 0));
      this.saveItemChanges(`Update ${key}`);
      this.updatePreviewItem();
    }));
  }

  /** Bindings for fields that exist only on some item types (the rows are absent otherwise). */
  private bindExtraFields(item: ItemJSON): void {
    const rec = item as Record<string, unknown>;
    this.bindRgb(item, 'DrillColor', ['it-dc-picker', 'it-dc-r', 'it-dc-g', 'it-dc-b']);
    const num = (id: string, key: string, label: string, min = 0, max = Infinity) => {
      const el = this.container.querySelector(id) as HTMLInputElement | null;
      el?.addEventListener('change', () => {
        rec[key] = Math.min(max, Math.max(min, Number(el.value) || 0));
        this.saveItemChanges(label);
      });
    };
    num('#it-w-push-in', 'AnimationPushback', 'Update AnimationPushback', 0, 255);
    num('#it-w-aspeed-in', 'AnimationSpeed', 'Update AnimationSpeed', 0);
    const eqSound = this.container.querySelector('#it-eq-sound-in') as HTMLInputElement | null;
    eqSound?.addEventListener('change', () => {
      if (eqSound.value.trim()) rec.EquipSound = eqSound.value.trim();
      else delete rec.EquipSound;
      this.saveItemChanges('Update EquipSound');
    });
    for (const [id, key] of [['#it-eq-flash-in', 'Flashlight'], ['#it-eq-radar-in', 'Radar']] as const) {
      const ta = this.container.querySelector(id) as HTMLTextAreaElement | null;
      ta?.addEventListener('change', () => {
        const t = ta.value.trim();
        if (!t) { delete rec[key]; this.saveItemChanges(`Remove ${key}`); return; }
        try {
          rec[key] = JSON.parse(t);
          ta.style.outline = '';
          this.saveItemChanges(`Update ${key}`);
        } catch {
          ta.style.outline = '1px solid var(--bad)';
        }
      });
    }
  }

  private renderTypeSpecificFormHtml(item: ItemJSON): string {
    const type = item.Type || 'item';

    switch (type) {
      case 'weapon': {
        const w = item as WeaponItemJSON;
        const charge = w.Charge;
        const homing = w.Homing;
        const chargeRanges = ['Power', 'Damage', 'BlockDamage', 'Speed', 'Recoil', 'Pitch'] as const;
        const chargeHtml = charge
          ? `<div class="dcc-prop-grid" data-help-section="Charge" style="grid-column:1 / -1;border-top:1px solid var(--line);padding-top:4px;">
              <div class="dcc-prop-row" data-help-field="MaxTime"><div class="dcc-prop-label">Charge.MaxTime</div><div class="dcc-prop-val"><input type="number" id="it-wc-maxtime-in" class="dcc-input" step="0.1" min="0.05" value="${escapeHtml(charge.MaxTime ?? 1.5)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="MinCharge"><div class="dcc-prop-label">Charge.MinCharge</div><div class="dcc-prop-val"><input type="number" id="it-wc-mincharge-in" class="dcc-input" step="0.05" min="0" value="${escapeHtml(charge.MinCharge ?? 0.3)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="DrainPerSecond"><div class="dcc-prop-label">Charge.DrainPerSecond</div><div class="dcc-prop-val"><input type="number" id="it-wc-drain-in" class="dcc-input" step="1" min="0" value="${escapeHtml(charge.DrainPerSecond ?? 25)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="ChargeSound"><div class="dcc-prop-label">Charge.ChargeSound</div><div class="dcc-prop-val"><input type="text" id="it-wc-csnd-in" class="dcc-input mono" value="${escapeHtml(charge.ChargeSound ?? '')}" /></div></div>
              <div class="dcc-prop-row" data-help-field="FizzleSound"><div class="dcc-prop-label">Charge.FizzleSound</div><div class="dcc-prop-val"><input type="text" id="it-wc-fsnd-in" class="dcc-input mono" value="${escapeHtml(charge.FizzleSound ?? '')}" /></div></div>
              ${chargeRanges
                .map((rk) => {
                  const rg = charge[rk] as ChargeRangeJSON | undefined;
                  return `<div class="dcc-prop-row" data-help-field="${rk}">
                    <div class="dcc-prop-label">Charge.${rk}</div>
                    <div class="dcc-prop-val">
                      <div class="dcc-vec2" style="flex:1;">
                        <label class="st-axis ax"><span>Min</span><input type="number" id="it-wc-${rk}-Min" class="it-wc-range" data-rkey="${rk}" data-bound="Min" step="0.05" value="${escapeHtml(rg?.Min ?? 0)}" /></label>
                        <label class="st-axis ay"><span>Max</span><input type="number" id="it-wc-${rk}-Max" class="it-wc-range" data-rkey="${rk}" data-bound="Max" step="0.05" value="${escapeHtml(rg?.Max ?? 1)}" /></label>
                      </div>
                    </div>
                  </div>`;
                })
                .join('')}
            </div>`
          : '';
        const homingHtml = homing
          ? `<div class="dcc-prop-grid" data-help-section="Homing" style="grid-column:1 / -1;border-top:1px solid var(--line);padding-top:4px;">
              <div class="dcc-prop-row" data-help-field="Speed"><div class="dcc-prop-label">Homing.Speed</div><div class="dcc-prop-val"><input type="number" id="it-wh-speed-in" class="dcc-input" step="0.5" min="0" value="${escapeHtml(homing.Speed ?? 10)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="TurnRate"><div class="dcc-prop-label">Homing.TurnRate</div><div class="dcc-prop-val"><input type="number" id="it-wh-turn-in" class="dcc-input" step="5" min="0" value="${escapeHtml(homing.TurnRate ?? 160)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="Cone"><div class="dcc-prop-label">Homing.Cone</div><div class="dcc-prop-val"><input type="number" id="it-wh-cone-in" class="dcc-input" step="1" min="0" max="180" value="${escapeHtml(homing.Cone ?? 22)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="Range"><div class="dcc-prop-label">Homing.Range</div><div class="dcc-prop-val"><input type="number" id="it-wh-range-in" class="dcc-input" step="1" min="0" value="${escapeHtml(homing.Range ?? 40)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="LifeTime"><div class="dcc-prop-label">Homing.LifeTime</div><div class="dcc-prop-val"><input type="number" id="it-wh-life-in" class="dcc-input" step="0.5" min="0" value="${escapeHtml(homing.LifeTime ?? 5)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="Health"><div class="dcc-prop-label">Homing.Health</div><div class="dcc-prop-val"><input type="number" id="it-wh-hp-in" class="dcc-input" step="1" min="0" value="${escapeHtml(homing.Health ?? 1)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="Look"><div class="dcc-prop-label">Homing.Look</div><div class="dcc-prop-val"><input type="text" id="it-wh-look-in" class="dcc-input mono" value="${escapeHtml(homing.Look ?? '')}" placeholder="optional mesh" /></div></div>
              <div class="dcc-prop-row" data-help-field="LookScale"><div class="dcc-prop-label">Homing.LookScale</div><div class="dcc-prop-val"><input type="number" id="it-wh-lookscale-in" class="dcc-input" step="0.05" min="0.05" value="${escapeHtml(homing.LookScale ?? 1)}" /></div></div>
            </div>`
          : '';
        return `
          <div class="dcc-prop-row" data-help-field="Projectile">
            <div class="dcc-prop-label">Projectile ID</div>
            <div class="dcc-prop-val">
              <input type="text" id="it-w-proj-in" class="dcc-input mono" value="${escapeHtml(w.Projectile ?? '')}" style="flex:1;" />
              <button type="button" id="it-w-proj-pick" style="padding:1px 6px;">Browse...</button>
            </div>
          </div>
          <div class="dcc-prop-row" data-help-field="ReloadTime">
            <div class="dcc-prop-label">ReloadTime (s)</div>
            <div class="dcc-prop-val"><input type="number" id="it-w-reload-in" class="dcc-input" step="0.05" min="0.05" value="${escapeHtml(w.ReloadTime ?? 0.35)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="PowerUsage">
            <div class="dcc-prop-label">PowerUsage</div>
            <div class="dcc-prop-val"><input type="number" id="it-w-power-in" class="dcc-input" min="0" max="255" value="${escapeHtml(w.PowerUsage ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Ammo">
            <div class="dcc-prop-label">Ammo Item</div>
            <div class="dcc-prop-val">
              <input type="text" id="it-w-ammo-in" class="dcc-input mono" value="${escapeHtml(w.Ammo ?? '')}" style="flex:1;" />
              <button type="button" id="it-w-ammo-pick" style="padding:1px 6px;">Pick...</button>
            </div>
          </div>
          <div class="dcc-prop-row" data-help-field="Spread">
            <div class="dcc-prop-label">Spread (0-255)</div>
            <div class="dcc-prop-val"><input type="number" id="it-w-spread-in" class="dcc-input" min="0" max="255" value="${escapeHtml(w.Spread ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Recoil">
            <div class="dcc-prop-label">Recoil (0-255)</div>
            <div class="dcc-prop-val"><input type="number" id="it-w-recoil-in" class="dcc-input" min="0" max="255" value="${escapeHtml(w.Recoil ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="AnimationPushback">
            <div class="dcc-prop-label">AnimationPushback</div>
            <div class="dcc-prop-val"><input type="number" id="it-w-push-in" class="dcc-input" step="0.05" min="0" max="255" value="${escapeHtml(w.AnimationPushback ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="AnimationSpeed">
            <div class="dcc-prop-label">AnimationSpeed</div>
            <div class="dcc-prop-val"><input type="number" id="it-w-aspeed-in" class="dcc-input" step="0.05" min="0" value="${escapeHtml(w.AnimationSpeed ?? 1)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="ShotSound">
            <div class="dcc-prop-label">ShotSound</div>
            <div class="dcc-prop-val">
              <input type="text" id="it-w-sound-in" class="dcc-input mono" value="${escapeHtml(w.ShotSound ?? '')}" style="flex:1;" />
              <button type="button" id="it-w-sound-pick" style="padding:1px 6px;">Sound...</button>
            </div>
          </div>
          <div class="dcc-prop-row" data-help-field="ClickToFire">
            <div class="dcc-prop-label">ClickToFire (0.1.6)</div>
            <div class="dcc-prop-val"><input type="checkbox" id="it-w-clickfire-chk" ${w.ClickToFire ? 'checked' : ''} /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="ClickFireRateBonus">
            <div class="dcc-prop-label">ClickFireRateBonus</div>
            <div class="dcc-prop-val"><input type="number" id="it-w-clickbonus-in" class="dcc-input" min="0" step="1" value="${escapeHtml(w.ClickFireRateBonus ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Silent">
            <div class="dcc-prop-label">Silent (0.1.6)</div>
            <div class="dcc-prop-val"><input type="checkbox" id="it-w-silent-chk" ${w.Silent ? 'checked' : ''} /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Charge">
            <div class="dcc-prop-label">Charge Mechanic</div>
            <div class="dcc-prop-val"><label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;"><input type="checkbox" id="it-w-charge-chk" ${charge ? 'checked' : ''} /> Hold-to-charge</label></div>
          </div>
          ${chargeHtml}
          <div class="dcc-prop-row" data-help-field="Homing">
            <div class="dcc-prop-label">Homing Guidance</div>
            <div class="dcc-prop-val"><label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;"><input type="checkbox" id="it-w-homing-chk" ${homing ? 'checked' : ''} /> Target seeking</label></div>
          </div>
          ${homingHtml}
        `;
      }
      case 'melee': {
        const ml = item as MeleeItemJSON;
        return `
          <div class="dcc-prop-row" data-help-field="Damage">
            <div class="dcc-prop-label">Damage</div>
            <div class="dcc-prop-val"><input type="number" id="it-mel-damage-in" class="dcc-input" min="0" step="1" value="${escapeHtml(ml.Damage ?? 14)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Range">
            <div class="dcc-prop-label">Range</div>
            <div class="dcc-prop-val"><input type="number" id="it-mel-range-in" class="dcc-input" min="0.5" step="0.1" value="${escapeHtml(ml.Range ?? 2.4)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Cooldown">
            <div class="dcc-prop-label">Cooldown (s)</div>
            <div class="dcc-prop-val"><input type="number" id="it-mel-cd-in" class="dcc-input" min="0.05" step="0.05" value="${escapeHtml(ml.Cooldown ?? 0.45)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="PowerUsage">
            <div class="dcc-prop-label">PowerUsage</div>
            <div class="dcc-prop-val"><input type="number" id="it-mel-power-in" class="dcc-input" min="0" value="${escapeHtml(ml.PowerUsage ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="SwingSound">
            <div class="dcc-prop-label">SwingSound</div>
            <div class="dcc-prop-val"><input type="text" id="it-mel-swing-in" class="dcc-input mono" value="${escapeHtml(ml.SwingSound ?? '')}" placeholder="knifeSwing" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="HitSound">
            <div class="dcc-prop-label">HitSound</div>
            <div class="dcc-prop-val"><input type="text" id="it-mel-hit-in" class="dcc-input mono" value="${escapeHtml(ml.HitSound ?? '')}" placeholder="knifeHit" /></div>
          </div>
        `;
      }
      case 'drill': {
        const d = item as DrillItemJSON;
        return `
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Tier (0-255)</div>
            <div class="dcc-prop-val"><input type="number" id="it-d-tier-in" class="dcc-input" min="0" max="255" value="${escapeHtml(d.Tier ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">PowerUsage</div>
            <div class="dcc-prop-val"><input type="number" id="it-d-power-in" class="dcc-input" min="0" max="255" value="${escapeHtml(d.PowerUsage ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Range</div>
            <div class="dcc-prop-val"><input type="number" id="it-d-range-in" class="dcc-input" step="0.5" value="${escapeHtml(d.Range ?? 6.0)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Damage</div>
            <div class="dcc-prop-val"><input type="number" id="it-d-damage-in" class="dcc-input" step="0.5" value="${escapeHtml(d.Damage ?? 1.0)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">DrillColor</div>
            <div class="dcc-prop-val">
              <input type="color" id="it-dc-picker" value="${this.rgbToHex(d.DrillColor)}" style="width:24px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex:none;" />
              <div class="dcc-vec3" style="flex:1;">
                <div class="st-axis x"><span>R</span><input type="number" id="it-dc-r" min="0" max="255" value="${escapeHtml(d.DrillColor?.r ?? 255)}" /></div>
                <div class="st-axis y"><span>G</span><input type="number" id="it-dc-g" min="0" max="255" value="${escapeHtml(d.DrillColor?.g ?? 255)}" /></div>
                <div class="st-axis z"><span>B</span><input type="number" id="it-dc-b" min="0" max="255" value="${escapeHtml(d.DrillColor?.b ?? 255)}" /></div>
              </div>
            </div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Sound</div>
            <div class="dcc-prop-val">
              <input type="text" id="it-d-sound-in" class="dcc-input mono" value="${escapeHtml(d.Sound ?? '')}" style="flex:1;" />
              <button type="button" id="it-d-sound-pick" style="padding:1px 6px;">Sound...</button>
            </div>
          </div>
        `;
      }
      case 'consumable': {
        const c = item as ConsumableItemJSON;
        const boost = c.Boost;
        const boostHtml = boost
          ? `<div class="dcc-prop-grid" data-help-section="Boost" style="grid-column:1 / -1;border-top:1px solid var(--line);padding-top:4px;">
              <div class="dcc-prop-row" data-help-field="Type"><div class="dcc-prop-label">Boost.Type</div><div class="dcc-prop-val"><input type="text" id="it-cb-type-in" class="dcc-input mono" value="${escapeHtml(boost.Type ?? 'ore_sense')}" placeholder="ore_sense, regen, night_vision" /></div></div>
              <div class="dcc-prop-row" data-help-field="Seconds"><div class="dcc-prop-label">Boost.Seconds</div><div class="dcc-prop-val"><input type="number" id="it-cb-sec-in" class="dcc-input" min="0" step="1" value="${escapeHtml(boost.Seconds ?? 20)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="Amount"><div class="dcc-prop-label">Boost.Amount</div><div class="dcc-prop-val"><input type="number" id="it-cb-amt-in" class="dcc-input" step="0.5" value="${escapeHtml(boost.Amount ?? 1)}" /></div></div>
              <div class="dcc-prop-row" data-help-field="Blocks"><div class="dcc-prop-label">Boost.Blocks</div><div class="dcc-prop-val"><input type="text" id="it-cb-blocks-in" class="dcc-input mono" value="${escapeHtml((boost.Blocks ?? []).join(', '))}" placeholder="iron_ore, uranium_ore" /></div></div>
            </div>`
          : '';
        return `
          <div class="dcc-prop-row" data-help-field="HealAmount">
            <div class="dcc-prop-label">HealAmount</div>
            <div class="dcc-prop-val"><input type="number" id="it-c-heal-in" class="dcc-input" min="0" max="255" value="${escapeHtml(c.HealAmount ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="PowerAmount">
            <div class="dcc-prop-label">PowerAmount</div>
            <div class="dcc-prop-val"><input type="number" id="it-c-power-in" class="dcc-input" min="0" max="255" value="${escapeHtml(c.PowerAmount ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="OxygenAmount">
            <div class="dcc-prop-label">OxygenAmount</div>
            <div class="dcc-prop-val"><input type="number" id="it-c-oxygen-in" class="dcc-input" min="0" max="255" value="${escapeHtml(c.OxygenAmount ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="UseCooldown">
            <div class="dcc-prop-label">UseCooldown (s)</div>
            <div class="dcc-prop-val"><input type="number" id="it-c-cd-in" class="dcc-input" step="0.5" value="${escapeHtml(c.UseCooldown ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Sound">
            <div class="dcc-prop-label">Sound</div>
            <div class="dcc-prop-val">
              <input type="text" id="it-c-sound-in" class="dcc-input mono" value="${escapeHtml(c.Sound ?? '')}" style="flex:1;" />
              <button type="button" id="it-c-sound-pick" style="padding:1px 6px;">Sound...</button>
            </div>
          </div>
          <div class="dcc-prop-row" data-help-field="SoundVolume">
            <div class="dcc-prop-label">SoundVolume (0.1.6)</div>
            <div class="dcc-prop-val"><input type="number" id="it-c-vol-in" class="dcc-input" step="0.05" min="0" max="2" value="${escapeHtml(c.SoundVolume ?? 1)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Boost">
            <div class="dcc-prop-label">Boost Buff (0.1.6)</div>
            <div class="dcc-prop-val"><label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;"><input type="checkbox" id="it-c-boost-chk" ${boost ? 'checked' : ''} /> Timed buff</label></div>
          </div>
          ${boostHtml}
        `;
      }
      case 'equipment': {
        const eq = item as EquipmentItemJSON;
        const validSlots: EquipmentSlot[] = ['Helmet', 'Shoulders', 'Chest', 'Arms', 'Legs', 'Boots', 'PowerGenerator', 'Flashlight', 'Scanner'];
        return `
          <div class="dcc-prop-row" data-help-field="Slot">
            <div class="dcc-prop-label">Slot</div>
            <div class="dcc-prop-val">
              <select id="it-eq-slot-sel" class="dcc-input">
                ${validSlots.map((s) => `<option value="${s}" ${eq.Slot === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="dcc-prop-row" data-help-field="Health">
            <div class="dcc-prop-label">Health Bonus</div>
            <div class="dcc-prop-val"><input type="number" id="it-eq-hp-in" class="dcc-input" value="${escapeHtml(eq.Health ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Power">
            <div class="dcc-prop-label">Power Bonus</div>
            <div class="dcc-prop-val"><input type="number" id="it-eq-power-in" class="dcc-input" value="${escapeHtml(eq.Power ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="ExplosionProtection">
            <div class="dcc-prop-label">ExplosionProtection</div>
            <div class="dcc-prop-val"><input type="number" id="it-eq-prot-in" class="dcc-input" min="0" max="100" value="${escapeHtml(eq.ExplosionProtection ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="ShotProtection">
            <div class="dcc-prop-label">ShotProtection (0.1.6)</div>
            <div class="dcc-prop-val"><input type="number" id="it-eq-shotprot-in" class="dcc-input" min="0" max="100" value="${escapeHtml(eq.ShotProtection ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="ArmorModel">
            <div class="dcc-prop-label">ArmorModel</div>
            <div class="dcc-prop-val"><input type="text" id="it-eq-model-in" class="dcc-input mono" value="${escapeHtml(eq.ArmorModel ?? '')}" placeholder="models/suits/eva_suit.obj" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="EquipSound">
            <div class="dcc-prop-label">EquipSound</div>
            <div class="dcc-prop-val"><input type="text" id="it-eq-sound-in" class="dcc-input mono" value="${escapeHtml(String((eq as Record<string, unknown>).EquipSound ?? ''))}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Flashlight">
            <div class="dcc-prop-label">Flashlight (JSON)</div>
            <div class="dcc-prop-val"><textarea id="it-eq-flash-in" class="dcc-input mono" rows="2" placeholder="{ }">${escapeHtml(this.jsonText((eq as Record<string, unknown>).Flashlight))}</textarea></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Radar">
            <div class="dcc-prop-label">Radar (JSON)</div>
            <div class="dcc-prop-val"><textarea id="it-eq-radar-in" class="dcc-input mono" rows="2" placeholder="{ }">${escapeHtml(this.jsonText((eq as Record<string, unknown>).Radar))}</textarea></div>
          </div>
          <div class="dcc-prop-row" data-help-field="ArmorTexture">
            <div class="dcc-prop-label">ArmorTexture</div>
            <div class="dcc-prop-val"><input type="text" id="it-eq-tex-in" class="dcc-input mono" value="${escapeHtml(eq.ArmorTexture ?? '')}" placeholder="textures/suits/eva_suit.png" /></div>
          </div>
        `;
      }
      case 'mob_spawner': {
        const ms = item as MobSpawnerItemJSON;
        return `
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Mob ID to Spawn</div>
            <div class="dcc-prop-val"><input type="text" id="it-ms-mob-in" class="dcc-input mono" value="${escapeHtml(ms.Mob ?? '')}" placeholder="e.g. parasite_crawler" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">UseCooldown (s)</div>
            <div class="dcc-prop-val"><input type="number" id="it-ms-cd-in" class="dcc-input" step="0.1" value="${escapeHtml(ms.UseCooldown ?? 0.5)}" /></div>
          </div>
        `;
      }
      case 'repair_tool': {
        const rt = item as RepairToolItemJSON;
        return `
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">RepairTime (s)</div>
            <div class="dcc-prop-val"><input type="number" id="it-rt-time-in" class="dcc-input" step="0.1" value="${escapeHtml(rt.RepairTime ?? 1.0)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">PowerPerSecond</div>
            <div class="dcc-prop-val"><input type="number" id="it-rt-power-in" class="dcc-input" value="${escapeHtml(rt.PowerPerSecond ?? 10)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Range</div>
            <div class="dcc-prop-val"><input type="number" id="it-rt-range-in" class="dcc-input" value="${escapeHtml(rt.Range ?? 6)}" /></div>
          </div>
        `;
      }
      case 'picture': {
        const pic = item as PictureItemJSON;
        return `
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Picture File</div>
            <div class="dcc-prop-val"><input type="text" id="it-pic-path-in" class="dcc-input mono" value="${escapeHtml(pic.Picture ?? '')}" placeholder="textures/pictures/orion.png" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Width (1-4)</div>
            <div class="dcc-prop-val"><input type="number" id="it-pic-w-in" class="dcc-input" min="1" max="4" value="${escapeHtml(pic.Width ?? 1)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <div class="dcc-prop-label">Height (1-4)</div>
            <div class="dcc-prop-val"><input type="number" id="it-pic-h-in" class="dcc-input" min="1" max="4" value="${escapeHtml(pic.Height ?? 1)}" /></div>
          </div>
        `;
      }
      case 'locator': {
        const loc = item as LocatorItemJSON;
        return `
          <div class="dcc-prop-row" data-help-field="Range">
            <div class="dcc-prop-label">Range</div>
            <div class="dcc-prop-val"><input type="number" id="it-loc-range-in" class="dcc-input" min="1" step="100" value="${escapeHtml(loc.Range ?? 12000)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Sound">
            <div class="dcc-prop-label">Sound</div>
            <div class="dcc-prop-val">
              <input type="text" id="it-loc-sound-in" class="dcc-input mono" value="${escapeHtml(loc.Sound ?? '')}" placeholder="locatorPing" style="flex:1;" />
              <button type="button" id="it-loc-sound-pick" style="padding:1px 6px;">Sound...</button>
            </div>
          </div>
        `;
      }
      case 'death_beacon':
        return `<div style="padding:6px 8px;font-size:11px;color:var(--dim);">Spacebox 0.1.6 Death Beacon: consumed on death to place a waypoint marker at the death coordinates.</div>`;
      default:
        return `<div style="padding:6px 8px;font-size:11px;color:var(--dim);">Standard item. No extra parameters required.</div>`;
    }
  }

  private mountPreview(): void {
    const mountEl = this.container.querySelector('#it-preview-mount') as HTMLElement | null;
    if (!mountEl) return;
    if (this.preview && !this.preview.isDisposed) {
      this.preview.attachTo(mountEl);
    } else {
      const autoRotate = this.preview ? this.preview.isAutoRotating : true;
      this.preview = new ItemPreview(mountEl, { autoRotate });
    }
    this.updatePreviewItem();
  }

  private updatePreviewItem(): void {
    if (!this.preview || !this.selectedId) return;
    const item = this.store.entities.items.get(this.selectedId);
    if (!item) return;

    const spriteBytes = this.store.getItemSpriteBytes(item);
    this.preview.setItem(item, spriteBytes);
  }

  private mountDynamicParams(): void {
    const mountEl = this.container.querySelector('#it-dyn-mount') as HTMLElement | null;
    if (!mountEl || !this.selectedId) return;
    const item = this.store.entities.items.get(this.selectedId);
    if (!item) return;

    const baseKeys = [
      'ID', 'Name', 'Description', 'Category', 'Type', 'Sprite', 'MaxStack', 'Durability', 'RepairMaterials', 'BindsToOwner',
      'ModelDepth', 'GlowColor',
      'Projectile', 'ReloadTime', 'PowerUsage', 'Ammo', 'Spread', 'Recoil', 'AnimationPushback', 'AnimationSpeed', 'ShotSound',
      'ClickToFire', 'ClickFireRateBonus', 'Silent', 'Charge', 'Homing',
      'Tier', 'Range', 'Damage', 'Cooldown', 'SwingSound', 'HitSound', 'DrillColor', 'Sound', 'SoundVolume',
      'HealAmount', 'PowerAmount', 'OxygenAmount', 'UseCooldown', 'Boost',
      'Slot', 'Health', 'Power', 'ExplosionProtection', 'ShotProtection', 'ArmorModel', 'ArmorTexture', 'EquipSound', 'Flashlight', 'Radar',
      'Mob', 'Picture', 'Width', 'Height', 'RepairTime', 'PowerPerSecond',
    ];

    this.dynamicParams = new DynamicParamsEditor({
      schema: { registry: this.store.fieldSchema, type: 'ItemJSON' },
      container: mountEl,
      target: item as Record<string, unknown>,
      excludeKeys: baseKeys,
      title: 'Item Custom Parameters',
      onChange: () => {
        this.saveItemChanges('Update custom parameters');
      },
    });
    this.dynamicParams.mount();
  }

  /**
   * The list actions of this section (items). The section's buttons and the Mod IDE commands (`mod.entry.*`,
   * src/ui/mod/mod-commands.ts) both run these.
   */
  entryActions(): EntryActions {
    /** Position of the selected item in order.json, or -1. */
    const at = () => (this.selectedId ? this.store.entities.itemOrder.indexOf(this.selectedId) : -1);
    const selected = () => Boolean(this.selectedId && this.store.entities.items.has(this.selectedId));
    return {
      // The preview's Reset button: back to the default camera.
      reset: { enabled: () => Boolean(this.preview), run: () => this.preview?.resetCamera() },
      new: {
        enabled: () => true,
        run: () => {
          let baseId = 'new_item';
          let id = baseId;
          let counter = 2;
          while (this.store.entities.items.has(id)) {
            id = `${baseId}_${counter++}`;
          }
          const newItem: ItemJSON = {
            ID: id,
            Name: 'New Item',
            Type: 'item',
            Category: 'Materials',
            MaxStack: 64,
            ModelDepth: 1.0,
          };
          this.store.entities.items.set(id, newItem);
          this.store.entities.itemOrder.unshift(id); // new entries appear at the very top
          this.selectedId = id;
          const filePath = `Items/${newItem.Category ?? 'Materials'}/${id}/${id}.json`;
          this.store.pushEntityChange({
            kind: 'item',
            entityId: id,
            filePath,
            description: `Create item ${id}`,
            before: null,
            after: JSON.parse(JSON.stringify(newItem)) as ItemJSON,
          });
        },
      },
      moveUp: {
        enabled: () => at() > 0,
        run: () => {
          if (!this.selectedId) return;
          const order = this.store.entities.itemOrder;
          const idx = order.indexOf(this.selectedId);
          if (idx > 0) {
            const prev = order[idx - 1]!;
            order[idx - 1] = order[idx]!;
            order[idx] = prev;
            this.saveOrderChanges(`Move item ${this.selectedId} up`);
          }
        },
      },
      moveDown: {
        enabled: () => at() >= 0 && at() < this.store.entities.itemOrder.length - 1,
        run: () => {
          if (!this.selectedId) return;
          const order = this.store.entities.itemOrder;
          const idx = order.indexOf(this.selectedId);
          if (idx >= 0 && idx < order.length - 1) {
            const next = order[idx + 1]!;
            order[idx + 1] = order[idx]!;
            order[idx] = next;
            this.saveOrderChanges(`Move item ${this.selectedId} down`);
          }
        },
      },
      duplicate: {
        enabled: selected,
        run: () => {
          if (!this.selectedId) return;
          const original = this.store.entities.items.get(this.selectedId);
          if (!original) return;
          const cloned: ItemJSON = JSON.parse(JSON.stringify(original));
          let id = `${original.ID}_copy`;
          let counter = 2;
          while (this.store.entities.items.has(id)) {
            id = `${original.ID}_copy_${counter++}`;
          }
          cloned.ID = id;
          cloned.Name = `${original.Name} (Copy)`;
          this.store.entities.items.set(id, cloned);
          this.store.entities.itemOrder.push(id);
          this.selectedId = id;
          const filePath = `Items/${cloned.Category ?? 'Materials'}/${id}/${id}.json`;
          this.store.pushEntityChange({
            kind: 'item',
            entityId: id,
            filePath,
            description: `Duplicate item ${original.ID} to ${id}`,
            before: null,
            after: JSON.parse(JSON.stringify(cloned)) as ItemJSON,
          });
        },
      },
      delete: {
        enabled: selected,
        run: () => {
          if (!this.selectedId) return;
          const id = this.selectedId;
          const deleted = this.store.entities.items.get(id);
          if (!deleted) return;
          const beforeSnap = JSON.parse(JSON.stringify(deleted)) as ItemJSON;
          const filePath = `Items/${deleted.Category ?? 'Materials'}/${id}/${id}.json`;
          this.store.entities.items.delete(id);
          const idx = this.store.entities.itemOrder.indexOf(id);
          if (idx >= 0) {
            this.store.entities.itemOrder.splice(idx, 1);
          }
          this.selectedId = this.store.entities.itemOrder[0] ?? null;
          this.store.pushEntityChange({
            kind: 'item',
            entityId: id,
            filePath,
            description: `Delete item ${id}`,
            before: beforeSnap,
            after: null,
          });
          // Deleting is undoable, so it is not blocked; but say what still names the item, since nothing else does.
          const e = this.store.entities;
          const uses = findItemUses({
            blueprints: e.blueprints, machineRecipes: e.machineRecipes, disassemblyItems: e.disassemblyItems,
            lootTables: e.lootTables, mobs: e.mobs, tutorials: e.tutorials, projectiles: e.projectiles,
            blocks: this.store.workspace.projects.map((p) => p.meta),
          }, id);
          this.cb.onStatus(uses.length
            ? `Deleted item ${id}. Still named by ${describeItemUses(uses)}: fix those or press Ctrl+Z to undo`
            : `Deleted item ${id}`);
        },
      },
    };
  }

  private bindEvents(): void {
    // Search & Filter
    const searchIn = this.container.querySelector('#it-search-in') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.filterText = searchIn.value.trim();
      const listEl = this.container.querySelector('#it-list-container') as HTMLElement | null;
      if (listEl) this.populateItemList(listEl);
    });

    const filterSel = this.container.querySelector('#it-type-filter-sel') as HTMLSelectElement | null;
    filterSel?.addEventListener('change', () => {
      this.filterType = filterSel.value;
      const listEl = this.container.querySelector('#it-list-container') as HTMLElement | null;
      if (listEl) this.populateItemList(listEl);
    });

    this.bindListClicks();

    // List Actions: + New Item
    const entry = this.entryActions();
    this.container.querySelector<HTMLElement>('#it-new-item-btn')?.addEventListener('click', () => entry.new?.run());

    // Move Up
    this.container.querySelector<HTMLElement>('#it-move-up-btn')?.addEventListener('click', () => entry.moveUp?.run());

    // Move Down
    this.container.querySelector<HTMLElement>('#it-move-down-btn')?.addEventListener('click', () => entry.moveDown?.run());

    // Duplicate Item
    this.container.querySelector<HTMLElement>('#it-dup-item-btn')?.addEventListener('click', () => entry.duplicate?.run());

    // Delete Item
    this.container.querySelector<HTMLElement>('#it-del-item-btn')?.addEventListener('click', () => entry.delete?.run());

    // Raw JSON Modal
    const rawBtn = this.container.querySelector('#it-raw-json-btn') as HTMLElement | null;
    rawBtn?.addEventListener('click', () => this.openRawJson());

    // Preview Controls
    const spinChk = this.container.querySelector('#it-prev-spin') as HTMLInputElement | null;
    spinChk?.addEventListener('change', () => {
      this.preview?.setAutoRotate(spinChk.checked);
    });
    const resetCamBtn = this.container.querySelector('#it-prev-reset') as HTMLElement | null;
    resetCamBtn?.addEventListener('click', () => {
      this.preview?.resetCamera();
    });

    bindEntityPluginActions(
      this.container,
      this.store,
      'item',
      () => {
        const itemId = this.selectedId;
        const item = itemId ? this.store.entities.items.get(itemId) : undefined;
        return itemId && item ? { itemId, item } : null;
      },
      {
        onStatus: (msg) => this.cb.onStatus(msg),
        onError: (msg) => this.cb.onError(msg),
      },
    );

    const paintSpriteBtn = this.container.querySelector('#it-paint-sprite-btn') as HTMLElement | null;
    paintSpriteBtn?.addEventListener('click', () => {
      if (!this.selectedId) return;
      const item = this.store.entities.items.get(this.selectedId);
      if (!item) return;
      const spriteBytes = this.store.getItemSpriteBytes(item);
      const emBytes = this.store.getItemEmissionBytes(item);
      const decodedOn = spriteBytes ? decodeTileBytesToRgba(spriteBytes, 16, 16) : { width: 16, height: 16, rgba: new Uint8Array(16 * 16 * 4) };
      const decodedEm = emBytes ? decodeTileBytesToRgba(emBytes, decodedOn.width, decodedOn.height) : null;
      void TexturePainterModal.open({
        title: `Paint Item Sprite: ${item.Name || item.ID}`,
        subtitle: item.Sprite || `Items/${item.ID}.png`,
        width: decodedOn.width,
        height: decodedOn.height,
        initialOn: decodedOn.rgba,
        initialEm: decodedEm?.rgba,
        allowEmissionLayer: true,
        itemPreview: item,
        onSave: (res) => {
          const spriteKey = (item.Sprite && item.Sprite.trim()) || item.ID;
          item.Sprite = spriteKey;
          this.store.entities.itemSprites.set(spriteKey, res.pngBytes);
          if (spriteKey !== item.ID) this.store.entities.itemSprites.set(item.ID, res.pngBytes);
          if (res.emPngBytes) {
            const emKey = spriteKey.endsWith('_em') ? spriteKey : `${spriteKey}_em`;
            this.store.entities.emissionTextures.set(emKey, res.emPngBytes);
            this.store.entities.emissionTextures.set(spriteKey, res.emPngBytes);
          }
          this.store.invalidateIcon(item.ID);
          this.saveItemChanges(`Paint sprite ${spriteKey}`);
          const listEl = this.container.querySelector('#it-list-container') as HTMLElement | null;
          if (listEl) this.populateItemList(listEl);
          this.updatePreviewItem();
          this.cb?.onStatus?.(`Saved painted sprite "${spriteKey}" (${res.width}x${res.height})`);
        },
      });
    });

    // Inspector Field Bindings
    this.bindInspectorFields();
  }

  private bindListClicks(): void {
    const listEl = this.container.querySelector('#it-list-container') as HTMLElement | null;
    listEl?.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest?.('a.dcc-wiki-link')) return;
      const card = target.closest?.('.it-list-card') as HTMLElement | null;
      if (!card) return;
      this.selectedId = card.dataset.id ?? null;
      this.render();
    });
  }

  private bindInspectorFields(): void {
    if (!this.selectedId) return;
    const item = this.store.entities.items.get(this.selectedId);
    if (!item) return;

    const menuDefs: Array<[string, string, boolean]> = [
      ['#it-name-in', 'Name', false],
      ['#it-cat-in', 'Category', true],
      ['#it-maxstack-in', 'MaxStack', true],
      ['#it-depth-in', 'ModelDepth', true],
    ];
    for (const [sel, field, optional] of menuDefs) {
      const el = this.container.querySelector(sel) as HTMLInputElement | null;
      if (!el) continue;
      attachFieldMenu({
        schemaType: 'ItemJSON',
        field,
        schema: this.store.fieldSchema,
        input: el,
        get: () => (item as Record<string, unknown>)[field],
        ...(optional
          ? { remove: () => { delete (item as Record<string, unknown>)[field]; this.store.markDirty(`Items/${item.ID}`, 'item'); } }
          : {}),
      });
    }

    // ID rename
    const idIn = this.container.querySelector('#it-id-in') as HTMLInputElement | null;
    idIn?.addEventListener('change', () => {
      const newId = idIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (newId && newId !== item.ID) {
        if (this.store.entities.items.has(newId)) {
          alert(`Item ID '${newId}' already exists.`);
          idIn.value = item.ID;
          return;
        }
        const oldId = item.ID;
        this.selectedId = newId;
        this.store.renameItem(oldId, newId, `Rename item ${oldId} to ${newId}`);
        this.render();
      }
    });

    // Name
    const nameIn = this.container.querySelector('#it-name-in') as HTMLInputElement | null;
    nameIn?.addEventListener('change', () => {
      item.Name = nameIn.value.trim();
      this.saveItemChanges('Update Name');
      this.updatePreviewItem();
    });

    // Category
    const catIn = this.container.querySelector('#it-cat-in') as HTMLInputElement | null;
    catIn?.addEventListener('change', () => {
      item.Category = catIn.value.trim();
      this.saveItemChanges('Update Category');
    });

    // Type Change
    const typeSel = this.container.querySelector('#it-type-sel') as HTMLSelectElement | null;
    typeSel?.addEventListener('change', () => {
      item.Type = typeSel.value as ItemType;
      this.saveItemChanges(`Change Type to ${item.Type}`);
      this.render();
    });

    // MaxStack
    const maxStackIn = this.container.querySelector('#it-maxstack-in') as HTMLInputElement | null;
    maxStackIn?.addEventListener('change', () => {
      item.MaxStack = Math.min(255, Math.max(1, Math.round(Number(maxStackIn.value))));
      maxStackIn.value = String(item.MaxStack);
      this.saveItemChanges('Update MaxStack');
    });

    // Durability (0.1.6)
    const duraIn = this.container.querySelector('#it-durability-in') as HTMLInputElement | null;
    duraIn?.addEventListener('change', () => {
      const v = Math.round(Number(duraIn.value) || 0);
      if (v > 0) item.Durability = v;
      else delete item.Durability;
      this.saveItemChanges('Update Durability');
    });

    // BindsToOwner (0.1.6)
    const bindsChk = this.container.querySelector('#it-binds-chk') as HTMLInputElement | null;
    bindsChk?.addEventListener('change', () => {
      if (bindsChk.checked) item.BindsToOwner = true;
      else delete item.BindsToOwner;
      this.saveItemChanges('Toggle BindsToOwner');
    });

    // RepairMaterials (0.1.6)
    this.container.querySelector('#it-repmat-add-btn')?.addEventListener('click', () => {
      item.RepairMaterials = [...(item.RepairMaterials ?? []), { Item: 'iron_plate', Quantity: 1 }];
      this.saveItemChanges('Add RepairMaterial');
      this.render();
    });
    this.container.querySelectorAll<HTMLInputElement>('.it-repmat-item').forEach((el) => {
      el.addEventListener('change', () => {
        const entry = item.RepairMaterials?.[Number(el.dataset.idx)];
        if (!entry) return;
        entry.Item = el.value.trim();
        this.saveItemChanges('Update RepairMaterial Item');
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.it-repmat-qty').forEach((el) => {
      el.addEventListener('change', () => {
        const entry = item.RepairMaterials?.[Number(el.dataset.idx)];
        if (!entry) return;
        entry.Quantity = Math.min(255, Math.max(1, Math.round(Number(el.value) || 1)));
        this.saveItemChanges('Update RepairMaterial Quantity');
      });
    });
    this.container.querySelectorAll<HTMLElement>('.it-repmat-pick').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.idx);
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item' });
        if (picked && item.RepairMaterials?.[idx]) {
          item.RepairMaterials[idx]!.Item = picked;
          this.saveItemChanges(`Pick RepairMaterial ${picked}`);
          this.render();
        }
      });
    });
    this.container.querySelectorAll<HTMLElement>('.it-repmat-del').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        if (item.RepairMaterials && idx >= 0 && idx < item.RepairMaterials.length) {
          item.RepairMaterials.splice(idx, 1);
          if (item.RepairMaterials.length === 0) delete item.RepairMaterials;
          this.saveItemChanges('Remove RepairMaterial');
          this.render();
        }
      });
    });

    // ModelDepth
    const depthIn = this.container.querySelector('#it-depth-in') as HTMLInputElement | null;
    depthIn?.addEventListener('change', () => {
      item.ModelDepth = Math.max(0.05, Number(depthIn.value));
      this.saveItemChanges('Update ModelDepth');
      this.updatePreviewItem();
    });

    // Sprite
    const spriteIn = this.container.querySelector('#it-sprite-in') as HTMLInputElement | null;
    spriteIn?.addEventListener('change', () => {
      item.Sprite = spriteIn.value.trim();
      this.saveItemChanges('Update Sprite');
      this.updatePreviewItem();
    });

    // Description
    const descIn = this.container.querySelector('#it-desc-in') as HTMLInputElement | null;
    descIn?.addEventListener('change', () => {
      item.Description = descIn.value.trim();
      this.saveItemChanges('Update Description');
    });

    // GlowColor
    this.bindRgb(item, 'GlowColor', ['it-glow-picker', 'it-glow-r', 'it-glow-g', 'it-glow-b']);

    // Type-specific field bindings
    this.bindTypeSpecificEvents(item);
    this.bindExtraFields(item);
  }

  private bindTypeSpecificEvents(item: ItemJSON): void {
    const type = item.Type || 'item';

    if (type === 'weapon') {
      const w = item as WeaponItemJSON;
      const projIn = this.container.querySelector('#it-w-proj-in') as HTMLInputElement | null;
      projIn?.addEventListener('change', () => {
        w.Projectile = projIn.value.trim();
        this.saveItemChanges('Update Weapon Projectile');
      });
      this.container.querySelector('#it-w-proj-pick')?.addEventListener('click', async () => {
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'projectile' });
        if (picked) {
          w.Projectile = picked;
          if (projIn) projIn.value = picked;
          this.saveItemChanges('Pick Weapon Projectile');
        }
      });

      const reloadIn = this.container.querySelector('#it-w-reload-in') as HTMLInputElement | null;
      reloadIn?.addEventListener('change', () => {
        w.ReloadTime = Math.max(0.05, Number(reloadIn.value));
        reloadIn.value = String(w.ReloadTime);
        this.saveItemChanges('Update Weapon ReloadTime');
      });

      const powerIn = this.container.querySelector('#it-w-power-in') as HTMLInputElement | null;
      powerIn?.addEventListener('change', () => {
        w.PowerUsage = Math.min(255, Math.max(0, Math.round(Number(powerIn.value))));
        this.saveItemChanges('Update Weapon PowerUsage');
      });

      const ammoIn = this.container.querySelector('#it-w-ammo-in') as HTMLInputElement | null;
      ammoIn?.addEventListener('change', () => {
        w.Ammo = ammoIn.value.trim();
        this.saveItemChanges('Update Weapon Ammo');
      });
      this.container.querySelector('#it-w-ammo-pick')?.addEventListener('click', async () => {
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item' });
        if (picked) {
          w.Ammo = picked;
          if (ammoIn) ammoIn.value = picked;
          this.saveItemChanges('Pick Weapon Ammo');
        }
      });

      const spreadIn = this.container.querySelector('#it-w-spread-in') as HTMLInputElement | null;
      spreadIn?.addEventListener('change', () => {
        w.Spread = Math.min(255, Math.max(0, Math.round(Number(spreadIn.value))));
        this.saveItemChanges('Update Weapon Spread');
      });

      const recoilIn = this.container.querySelector('#it-w-recoil-in') as HTMLInputElement | null;
      recoilIn?.addEventListener('change', () => {
        w.Recoil = Math.min(255, Math.max(0, Math.round(Number(recoilIn.value))));
        this.saveItemChanges('Update Weapon Recoil');
      });

      const soundIn = this.container.querySelector('#it-w-sound-in') as HTMLInputElement | null;
      soundIn?.addEventListener('change', () => {
        w.ShotSound = soundIn.value.trim();
        this.saveItemChanges('Update Weapon ShotSound');
      });
      this.container.querySelector('#it-w-sound-pick')?.addEventListener('click', async () => {
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'sound' });
        if (picked) {
          w.ShotSound = picked;
          if (soundIn) soundIn.value = picked;
          this.saveItemChanges('Pick Weapon ShotSound');
        }
      });

      const clickFireChk = this.container.querySelector('#it-w-clickfire-chk') as HTMLInputElement | null;
      clickFireChk?.addEventListener('change', () => {
        if (clickFireChk.checked) w.ClickToFire = true;
        else delete w.ClickToFire;
        this.saveItemChanges('Toggle Weapon ClickToFire');
      });
      const clickBonusIn = this.container.querySelector('#it-w-clickbonus-in') as HTMLInputElement | null;
      clickBonusIn?.addEventListener('change', () => {
        const v = Number(clickBonusIn.value) || 0;
        if (v > 0) w.ClickFireRateBonus = v;
        else delete w.ClickFireRateBonus;
        this.saveItemChanges('Update Weapon ClickFireRateBonus');
      });
      const silentChk = this.container.querySelector('#it-w-silent-chk') as HTMLInputElement | null;
      silentChk?.addEventListener('change', () => {
        if (silentChk.checked) w.Silent = true;
        else delete w.Silent;
        this.saveItemChanges('Toggle Weapon Silent');
      });

      // Weapon.Charge (0.1.6)
      const ensureCharge = (): WeaponChargeJSON => {
        if (!w.Charge) {
          w.Charge = {
            MaxTime: 1.5,
            MinCharge: 0.3,
            DrainPerSecond: 25,
            Damage: { Min: 0, Max: 1.5 },
            Speed: { Min: 0.3, Max: 1.3 },
          };
        }
        return w.Charge;
      };
      const chargeChk = this.container.querySelector('#it-w-charge-chk') as HTMLInputElement | null;
      chargeChk?.addEventListener('change', () => {
        if (chargeChk.checked) ensureCharge();
        else delete w.Charge;
        this.saveItemChanges(chargeChk.checked ? 'Enable Weapon Charge' : 'Disable Weapon Charge');
        this.render();
      });
      const wcNum = (sel: string, apply: (c: WeaponChargeJSON, v: number) => void) => {
        const el = this.container.querySelector(sel) as HTMLInputElement | null;
        el?.addEventListener('change', () => {
          apply(ensureCharge(), Number(el.value) || 0);
          this.saveItemChanges(`Update ${sel}`);
        });
      };
      wcNum('#it-wc-maxtime-in', (c, v) => { c.MaxTime = Math.max(0.05, v); });
      wcNum('#it-wc-mincharge-in', (c, v) => { c.MinCharge = Math.max(0, v); });
      wcNum('#it-wc-drain-in', (c, v) => { c.DrainPerSecond = Math.max(0, v); });
      const wcCSnd = this.container.querySelector('#it-wc-csnd-in') as HTMLInputElement | null;
      wcCSnd?.addEventListener('change', () => {
        const v = wcCSnd.value.trim();
        if (v) ensureCharge().ChargeSound = v;
        else delete ensureCharge().ChargeSound;
        this.saveItemChanges('Update ChargeSound');
      });
      const wcFSnd = this.container.querySelector('#it-wc-fsnd-in') as HTMLInputElement | null;
      wcFSnd?.addEventListener('change', () => {
        const v = wcFSnd.value.trim();
        if (v) ensureCharge().FizzleSound = v;
        else delete ensureCharge().FizzleSound;
        this.saveItemChanges('Update FizzleSound');
      });
      this.container.querySelectorAll<HTMLInputElement>('.it-wc-range').forEach((el) => {
        el.addEventListener('change', () => {
          const rk = el.dataset.rkey as 'Power' | 'Damage' | 'BlockDamage' | 'Speed' | 'Recoil' | 'Pitch' | undefined;
          const bound = el.dataset.bound as 'Min' | 'Max' | undefined;
          if (!rk || !bound) return;
          const chg = ensureCharge();
          const cur: ChargeRangeJSON = chg[rk] ? { ...chg[rk] } : { Min: 0, Max: 1 };
          cur[bound] = Number(el.value) || 0;
          chg[rk] = cur;
          this.saveItemChanges(`Update Charge.${rk}.${bound}`);
        });
      });

      // Weapon.Homing (0.1.6)
      const ensureHoming = (): WeaponHomingJSON => {
        if (!w.Homing) {
          w.Homing = { Speed: 10, TurnRate: 160, Cone: 22, Range: 40, LifeTime: 5, Health: 1 };
        }
        return w.Homing;
      };
      const homingChk = this.container.querySelector('#it-w-homing-chk') as HTMLInputElement | null;
      homingChk?.addEventListener('change', () => {
        if (homingChk.checked) ensureHoming();
        else delete w.Homing;
        this.saveItemChanges(homingChk.checked ? 'Enable Weapon Homing' : 'Disable Weapon Homing');
        this.render();
      });
      const whNum = (sel: string, apply: (h: WeaponHomingJSON, v: number) => void) => {
        const el = this.container.querySelector(sel) as HTMLInputElement | null;
        el?.addEventListener('change', () => {
          apply(ensureHoming(), Number(el.value) || 0);
          this.saveItemChanges(`Update ${sel}`);
        });
      };
      whNum('#it-wh-speed-in', (h, v) => { h.Speed = Math.max(0, v); });
      whNum('#it-wh-turn-in', (h, v) => { h.TurnRate = Math.max(0, v); });
      whNum('#it-wh-cone-in', (h, v) => { h.Cone = Math.min(180, Math.max(0, v)); });
      whNum('#it-wh-range-in', (h, v) => { h.Range = Math.max(0, v); });
      whNum('#it-wh-life-in', (h, v) => { h.LifeTime = Math.max(0, v); });
      whNum('#it-wh-hp-in', (h, v) => { h.Health = Math.max(0, Math.round(v)); });
      whNum('#it-wh-lookscale-in', (h, v) => { if (v > 0) h.LookScale = v; else delete h.LookScale; });
      const whLook = this.container.querySelector('#it-wh-look-in') as HTMLInputElement | null;
      whLook?.addEventListener('change', () => {
        const v = whLook.value.trim();
        if (v) ensureHoming().Look = v;
        else delete ensureHoming().Look;
        this.saveItemChanges('Update Homing.Look');
      });
    } else if (type === 'melee') {
      const ml = item as MeleeItemJSON;
      const melNum = (sel: string, apply: (v: number) => void) => {
        const el = this.container.querySelector(sel) as HTMLInputElement | null;
        el?.addEventListener('change', () => {
          apply(Number(el.value) || 0);
          this.saveItemChanges(`Update Melee ${sel}`);
        });
      };
      melNum('#it-mel-damage-in', (v) => { ml.Damage = Math.max(0, v); });
      melNum('#it-mel-range-in', (v) => { ml.Range = Math.max(0.1, v); });
      melNum('#it-mel-cd-in', (v) => { ml.Cooldown = Math.max(0.05, v); });
      melNum('#it-mel-power-in', (v) => { if (v > 0) ml.PowerUsage = v; else delete ml.PowerUsage; });
      const swingIn = this.container.querySelector('#it-mel-swing-in') as HTMLInputElement | null;
      swingIn?.addEventListener('change', () => {
        if (swingIn.value.trim()) ml.SwingSound = swingIn.value.trim();
        else delete ml.SwingSound;
        this.saveItemChanges('Update Melee SwingSound');
      });
      const hitIn = this.container.querySelector('#it-mel-hit-in') as HTMLInputElement | null;
      hitIn?.addEventListener('change', () => {
        if (hitIn.value.trim()) ml.HitSound = hitIn.value.trim();
        else delete ml.HitSound;
        this.saveItemChanges('Update Melee HitSound');
      });
    } else if (type === 'drill') {
      const d = item as DrillItemJSON;
      const tierIn = this.container.querySelector('#it-d-tier-in') as HTMLInputElement | null;
      tierIn?.addEventListener('change', () => {
        d.Tier = Math.min(255, Math.max(0, Math.round(Number(tierIn.value))));
        tierIn.value = String(d.Tier);
        this.saveItemChanges('Update Drill Tier');
      });
      const powerIn = this.container.querySelector('#it-d-power-in') as HTMLInputElement | null;
      powerIn?.addEventListener('change', () => {
        d.PowerUsage = Math.min(255, Math.max(0, Math.round(Number(powerIn.value))));
        this.saveItemChanges('Update Drill PowerUsage');
      });
      const rangeIn = this.container.querySelector('#it-d-range-in') as HTMLInputElement | null;
      rangeIn?.addEventListener('change', () => {
        d.Range = Number(rangeIn.value);
        this.saveItemChanges('Update Drill Range');
      });
      const dmgIn = this.container.querySelector('#it-d-damage-in') as HTMLInputElement | null;
      dmgIn?.addEventListener('change', () => {
        d.Damage = Number(dmgIn.value);
        this.saveItemChanges('Update Drill Damage');
      });
      const soundIn = this.container.querySelector('#it-d-sound-in') as HTMLInputElement | null;
      soundIn?.addEventListener('change', () => {
        d.Sound = soundIn.value.trim();
        this.saveItemChanges('Update Drill Sound');
      });
      this.container.querySelector('#it-d-sound-pick')?.addEventListener('click', async () => {
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'sound' });
        if (picked) {
          d.Sound = picked;
          if (soundIn) soundIn.value = picked;
          this.saveItemChanges('Pick Drill Sound');
        }
      });
    } else if (type === 'consumable') {
      const c = item as ConsumableItemJSON;
      const healIn = this.container.querySelector('#it-c-heal-in') as HTMLInputElement | null;
      healIn?.addEventListener('change', () => {
        c.HealAmount = Math.min(255, Math.max(0, Math.round(Number(healIn.value))));
        this.saveItemChanges('Update Consumable HealAmount');
      });
      const powerIn = this.container.querySelector('#it-c-power-in') as HTMLInputElement | null;
      powerIn?.addEventListener('change', () => {
        c.PowerAmount = Math.min(255, Math.max(0, Math.round(Number(powerIn.value))));
        this.saveItemChanges('Update Consumable PowerAmount');
      });
      const oxIn = this.container.querySelector('#it-c-oxygen-in') as HTMLInputElement | null;
      oxIn?.addEventListener('change', () => {
        c.OxygenAmount = Math.min(255, Math.max(0, Math.round(Number(oxIn.value))));
        this.saveItemChanges('Update Consumable OxygenAmount');
      });
      const cdIn = this.container.querySelector('#it-c-cd-in') as HTMLInputElement | null;
      cdIn?.addEventListener('change', () => {
        c.UseCooldown = Number(cdIn.value);
        this.saveItemChanges('Update Consumable UseCooldown');
      });
      const soundIn = this.container.querySelector('#it-c-sound-in') as HTMLInputElement | null;
      soundIn?.addEventListener('change', () => {
        c.Sound = soundIn.value.trim();
        this.saveItemChanges('Update Consumable Sound');
      });
      this.container.querySelector('#it-c-sound-pick')?.addEventListener('click', async () => {
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'sound' });
        if (picked) {
          c.Sound = picked;
          if (soundIn) soundIn.value = picked;
          this.saveItemChanges('Pick Consumable Sound');
        }
      });
      const volIn = this.container.querySelector('#it-c-vol-in') as HTMLInputElement | null;
      volIn?.addEventListener('change', () => {
        const v = Number(volIn.value);
        if (Number.isFinite(v) && v >= 0) c.SoundVolume = v;
        this.saveItemChanges('Update Consumable SoundVolume');
      });
      const ensureBoost = (): BoostJSON => {
        if (!c.Boost) {
          c.Boost = { Type: 'ore_sense', Seconds: 20, Amount: 20 };
        }
        return c.Boost;
      };
      const boostChk = this.container.querySelector('#it-c-boost-chk') as HTMLInputElement | null;
      boostChk?.addEventListener('change', () => {
        if (boostChk.checked) ensureBoost();
        else delete c.Boost;
        this.saveItemChanges(boostChk.checked ? 'Enable Consumable Boost' : 'Disable Consumable Boost');
        this.render();
      });
      const cbTypeIn = this.container.querySelector('#it-cb-type-in') as HTMLInputElement | null;
      cbTypeIn?.addEventListener('change', () => {
        ensureBoost().Type = cbTypeIn.value.trim();
        this.saveItemChanges('Update Boost.Type');
      });
      const cbSecIn = this.container.querySelector('#it-cb-sec-in') as HTMLInputElement | null;
      cbSecIn?.addEventListener('change', () => {
        ensureBoost().Seconds = Math.max(0, Number(cbSecIn.value) || 0);
        this.saveItemChanges('Update Boost.Seconds');
      });
      const cbAmtIn = this.container.querySelector('#it-cb-amt-in') as HTMLInputElement | null;
      cbAmtIn?.addEventListener('change', () => {
        ensureBoost().Amount = Number(cbAmtIn.value) || 0;
        this.saveItemChanges('Update Boost.Amount');
      });
      const cbBlocksIn = this.container.querySelector('#it-cb-blocks-in') as HTMLInputElement | null;
      cbBlocksIn?.addEventListener('change', () => {
        const list = cbBlocksIn.value.split(',').map((s) => s.trim()).filter(Boolean);
        if (list.length > 0) ensureBoost().Blocks = list;
        else delete ensureBoost().Blocks;
        this.saveItemChanges('Update Boost.Blocks');
      });
    } else if (type === 'equipment') {
      const eq = item as EquipmentItemJSON;
      const slotSel = this.container.querySelector('#it-eq-slot-sel') as HTMLSelectElement | null;
      slotSel?.addEventListener('change', () => {
        eq.Slot = slotSel.value as EquipmentSlot;
        this.saveItemChanges('Update Equipment Slot');
      });
      const hpIn = this.container.querySelector('#it-eq-hp-in') as HTMLInputElement | null;
      hpIn?.addEventListener('change', () => {
        eq.Health = Number(hpIn.value);
        this.saveItemChanges('Update Equipment Health');
      });
      const powerIn = this.container.querySelector('#it-eq-power-in') as HTMLInputElement | null;
      powerIn?.addEventListener('change', () => {
        eq.Power = Number(powerIn.value);
        this.saveItemChanges('Update Equipment Power');
      });
      const protIn = this.container.querySelector('#it-eq-prot-in') as HTMLInputElement | null;
      protIn?.addEventListener('change', () => {
        eq.ExplosionProtection = Math.min(100, Math.max(0, Number(protIn.value)));
        this.saveItemChanges('Update Equipment ExplosionProtection');
      });
      const shotProtIn = this.container.querySelector('#it-eq-shotprot-in') as HTMLInputElement | null;
      shotProtIn?.addEventListener('change', () => {
        const v = Math.min(100, Math.max(0, Number(shotProtIn.value) || 0));
        if (v > 0) eq.ShotProtection = v;
        else delete eq.ShotProtection;
        this.saveItemChanges('Update Equipment ShotProtection');
      });
      const modelIn = this.container.querySelector('#it-eq-model-in') as HTMLInputElement | null;
      modelIn?.addEventListener('change', () => {
        eq.ArmorModel = modelIn.value.trim();
        this.saveItemChanges('Update Equipment ArmorModel');
      });
      const texIn = this.container.querySelector('#it-eq-tex-in') as HTMLInputElement | null;
      texIn?.addEventListener('change', () => {
        eq.ArmorTexture = texIn.value.trim();
        this.saveItemChanges('Update Equipment ArmorTexture');
      });
    } else if (type === 'mob_spawner') {
      const ms = item as MobSpawnerItemJSON;
      const mobIn = this.container.querySelector('#it-ms-mob-in') as HTMLInputElement | null;
      mobIn?.addEventListener('change', () => {
        ms.Mob = mobIn.value.trim();
        this.saveItemChanges('Update Mob Spawner Mob');
      });
      const cdIn = this.container.querySelector('#it-ms-cd-in') as HTMLInputElement | null;
      cdIn?.addEventListener('change', () => {
        ms.UseCooldown = Number(cdIn.value);
        this.saveItemChanges('Update Mob Spawner Cooldown');
      });
    } else if (type === 'repair_tool') {
      const rt = item as RepairToolItemJSON;
      const timeIn = this.container.querySelector('#it-rt-time-in') as HTMLInputElement | null;
      timeIn?.addEventListener('change', () => {
        rt.RepairTime = Number(timeIn.value);
        this.saveItemChanges('Update Repair Tool Time');
      });
      const pwrIn = this.container.querySelector('#it-rt-power-in') as HTMLInputElement | null;
      pwrIn?.addEventListener('change', () => {
        rt.PowerPerSecond = Number(pwrIn.value);
        this.saveItemChanges('Update Repair Tool Power');
      });
      const rangeIn = this.container.querySelector('#it-rt-range-in') as HTMLInputElement | null;
      rangeIn?.addEventListener('change', () => {
        rt.Range = Number(rangeIn.value);
        this.saveItemChanges('Update Repair Tool Range');
      });
    } else if (type === 'picture') {
      const pic = item as PictureItemJSON;
      const pathIn = this.container.querySelector('#it-pic-path-in') as HTMLInputElement | null;
      pathIn?.addEventListener('change', () => {
        pic.Picture = pathIn.value.trim();
        this.saveItemChanges('Update Picture Path');
        this.updatePreviewItem();
      });
      const wIn = this.container.querySelector('#it-pic-w-in') as HTMLInputElement | null;
      wIn?.addEventListener('change', () => {
        pic.Width = Math.min(4, Math.max(1, Math.round(Number(wIn.value))));
        wIn.value = String(pic.Width);
        this.saveItemChanges('Update Picture Width');
        this.updatePreviewItem();
      });
      const hIn = this.container.querySelector('#it-pic-h-in') as HTMLInputElement | null;
      hIn?.addEventListener('change', () => {
        pic.Height = Math.min(4, Math.max(1, Math.round(Number(hIn.value))));
        hIn.value = String(pic.Height);
        this.saveItemChanges('Update Picture Height');
        this.updatePreviewItem();
      });
    } else if (type === 'locator') {
      const loc = item as LocatorItemJSON;
      const rangeIn = this.container.querySelector('#it-loc-range-in') as HTMLInputElement | null;
      rangeIn?.addEventListener('change', () => {
        loc.Range = Math.max(1, Number(rangeIn.value) || 12000);
        this.saveItemChanges('Update Locator Range');
      });
      const sndIn = this.container.querySelector('#it-loc-sound-in') as HTMLInputElement | null;
      sndIn?.addEventListener('change', () => {
        if (sndIn.value.trim()) loc.Sound = sndIn.value.trim();
        else delete loc.Sound;
        this.saveItemChanges('Update Locator Sound');
      });
      this.container.querySelector('#it-loc-sound-pick')?.addEventListener('click', async () => {
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'sound' });
        if (picked) {
          loc.Sound = picked;
          if (sndIn) sndIn.value = picked;
          this.saveItemChanges('Pick Locator Sound');
        }
      });
    }
  }

  private saveItemChanges(description: string): void {
    if (!this.selectedId) return;
    const item = this.store.entities.items.get(this.selectedId);
    if (!item) return;

    const filePath = `Items/${item.Category ?? 'Materials'}/${item.ID}/${item.ID}.json`;
    this.store.pushEntityChange({
      kind: 'item',
      entityId: item.ID,
      filePath,
      description,
      before: JSON.parse(JSON.stringify(item)),
      after: JSON.parse(JSON.stringify(item)),
    });
  }

  private saveOrderChanges(description: string): void {
    this.store.pushEntityChange({
      kind: 'item',
      entityId: 'order',
      filePath: 'Items/order.json',
      description,
      before: [...this.store.entities.itemOrder],
      after: [...this.store.entities.itemOrder],
    });
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    if (!this.selectedId) return;
    const item = this.store.entities.items.get(this.selectedId);
    if (!item) return;
    const filePath = `Items/${item.Category ?? 'Materials'}/${item.ID}/${item.ID}.json`;
    const modal = new RawJsonEditorComponent({
      title: filePath,
      filePath,
      initialValue: item,
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object') {
          const updated = parsed as ItemJSON;
          this.store.entities.items.set(this.selectedId!, updated);
          this.saveItemChanges(`Raw JSON edit ${filePath}`);
          this.render();
        }
      },
    });
    modal.open();

  }
}
