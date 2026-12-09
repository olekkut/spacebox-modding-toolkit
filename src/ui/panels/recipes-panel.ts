// RecipesPanel: Crafting Blueprints, Machine Processing Recipes, and Categories Layout Editor.
// Milestone 3 — Feature 10.

import { escapeHtml } from '../../core/syntax-highlight';
import { bindStopClick } from '../components/stop-click';
import { linkPropLabels } from '../components/prop-labels';
import { refChipHtml } from '../components/ref-chip';
import type { BlueprintJSON, MachineRecipeCatalog, ProcessingRecipe, CraftingCategories, CraftingCategory, RecipeItem } from '../../core/recipes';
import { StudioStore } from '../studio-store';
import type { EntryActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import { installFieldTooltips } from '../components/field-help-tooltip';
import {
  createLazyMediaHydrator,
  mountInlineProgress,
  runProgressiveBatches,
  type LazyMediaHydrator,
  type ProgressiveBatchHandle,
} from '../components/progress-bar';

export type RecipesSubtab = 'crafting' | 'processing' | 'categories';

const INITIAL_RECIPE_BATCH = 56;
const RECIPE_CHUNK_SIZE = 64;

interface BlueprintSearchEntry {
  id: string;
  bp: BlueprintJSON;
  searchBlob: string;
}

export class RecipesPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private cb: ModHubCallbacks;

  private currentSubtab: RecipesSubtab = 'crafting';
  private selectedBlueprintId: string | null = null;
  private selectedMachineType: string = 'furnace';
  private selectedMachineRecipeIndex = 0;
  private selectedCategoryId: string | null = null;

  private filterText = '';
  private procFilterType = 'all';
  private procFilterText = '';
  private activeCategoryGroupPreview: string = 'Blocks';

  private dynamicParams: DynamicParamsEditor | null = null;
  private unsub: (() => void) | null = null;
  private unsubProgress: (() => void) | null = null;
  private progressiveHandle: ProgressiveBatchHandle | null = null;
  private iconHydrator: LazyMediaHydrator | null = null;
  private storeRev = 0;
  private cachedBpSearchKey = '';
  private cachedBpSearchIndex: BlueprintSearchEntry[] = [];
  private renderedDomKey = '';
  private progressiveComplete = true;
  private mounted = false;
  private destroyed = false;

  constructor(container: HTMLElement, store: StudioStore, cb: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.cb = cb;
  }

  mount(container?: HTMLElement): void {
    if (container) {
      this.container = container;
    }
    this.destroyed = false;
    this.ensureInitialData();

    if (!this.mounted) {
      this.unsub = this.store.subscribe((kind) => {
        if (kind !== 'saved') {
          this.storeRev++;
        }
        if (kind === 'recipe' || kind === 'workspace') {
          if (this.container.dataset?.hubHidden === '1') {
            this.renderedDomKey = '';
            return;
          }
          this.render();
        }
      });
      this.mounted = true;
    }
    this.render();
  }

  private computeDomKey(): string {
    return [
      this.storeRev,
      this.currentSubtab,
      this.store.entities.blueprints.size,
      this.store.entities.machineRecipes.size,
      this.store.entities.categories?.Categories.length ?? 0,
      this.selectedBlueprintId ?? '',
      this.selectedMachineType,
      this.selectedMachineRecipeIndex,
      this.selectedCategoryId ?? '',
      this.filterText,
      this.procFilterType,
      this.procFilterText,
    ].join('|');
  }

  activateCached(): boolean {
    if (this.destroyed || !this.mounted || this.container.children.length === 0 || !this.progressiveComplete) {
      return false;
    }
    return this.renderedDomKey === this.computeDomKey();
  }

  unmount(): void {
    this.destroyed = true;
    this.renderedDomKey = '';
    this.progressiveHandle?.cancel();
    this.progressiveHandle = null;
    this.iconHydrator?.disconnect();
    this.iconHydrator = null;
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    this.container.innerHTML = '';
    this.mounted = false;
  }

  destroy(): void {
    this.unmount();
  }

  setSubtab(tab: RecipesSubtab): void {
    this.currentSubtab = tab;
    this.render();
  }

  getSubtab(): RecipesSubtab {
    return this.currentSubtab;
  }

  private ensureInitialData(): void {
    // 1. Ensure default blueprint if none exist
    if (this.store.entities.blueprints.size === 0) {
      const defaultBp: BlueprintJSON = {
        Product: { Item: 'hull_iron', Quantity: 1 },
        Ingredients: [{ Item: 'iron_plate', Quantity: 2 }],
        Category: 'Blocks',
      };
      this.store.entities.blueprints.set('hull_iron', defaultBp);
    }
    if (!this.selectedBlueprintId || !this.store.entities.blueprints.has(this.selectedBlueprintId)) {
      this.selectedBlueprintId = Array.from(this.store.entities.blueprints.keys())[0] ?? null;
    }

    // 2. Ensure default machine recipes if none exist
    if (this.store.entities.machineRecipes.size === 0) {
      const furnaceCatalog: MachineRecipeCatalog = {
        Type: 'furnace',
        Recipes: [
          {
            DurationSec: 4.5,
            Ingredient: { Item: 'iron_ore', Quantity: 1 },
            Product: { Item: 'iron_ingot', Quantity: 1 },
          },
          {
            DurationSec: 6.0,
            Ingredient: { Item: 'titanium_ore', Quantity: 2 },
            Product: { Item: 'titanium_ingot', Quantity: 1 },
          },
        ],
      };
      const crusherCatalog: MachineRecipeCatalog = {
        Type: 'crusher',
        Recipes: [
          {
            DurationSec: 3.0,
            Ingredient: { Item: 'stone', Quantity: 2 },
            Product: { Item: 'gravel', Quantity: 1 },
          },
        ],
      };
      this.store.entities.machineRecipes.set('furnace', furnaceCatalog);
      this.store.entities.machineRecipes.set('crusher', crusherCatalog);
    }
    if (!this.store.entities.machineRecipes.has(this.selectedMachineType)) {
      this.selectedMachineType = Array.from(this.store.entities.machineRecipes.keys())[0] ?? 'furnace';
    }

    // 3. Ensure default categories if null
    if (!this.store.entities.categories || !this.store.entities.categories.Categories) {
      this.store.entities.categories = {
        Categories: [
          { Id: 'blocks_hull', Name: 'Hulls & Armor', Icon: 'icon_hull', Row: 1, Group: 'Blocks' },
          { Id: 'blocks_tech', Name: 'Machinery & Power', Icon: 'icon_power', Row: 1, Group: 'Blocks' },
          { Id: 'blocks_decor', Name: 'Interior & Lights', Icon: 'icon_light', Row: 2, Group: 'Blocks' },
          { Id: 'items_weapons', Name: 'Weapons & Ammo', Icon: 'icon_gun', Row: 1, Group: 'Items' },
          { Id: 'items_tools', Name: 'Drills & Tools', Icon: 'icon_drill', Row: 2, Group: 'Items' },
          { Id: 'ships_shuttle', Name: 'Small Craft', Icon: 'icon_ship', Row: 1, Group: 'Ships' },
        ],
      };
    }
    const cats = this.store.entities.categories.Categories;
    if (cats.length > 0 && (!this.selectedCategoryId || !cats.some((c) => c.Id === this.selectedCategoryId))) {
      this.selectedCategoryId = cats[0]?.Id ?? null;
    }
    this.store.seedMissingEntityBaselines();
  }

  render(): void {
    this.progressiveHandle?.cancel();
    this.progressiveHandle = null;
    this.iconHydrator?.disconnect();
    this.iconHydrator = null;
    this.ensureInitialData();

    let deferredWork: (() => void) | null = null;
    const subtabRes = this.renderSubtabWithDeferred();
    deferredWork = subtabRes.deferred;

    this.container.innerHTML = `
      <div class="recipes-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);position:relative;">
        <!-- Topbar Navigation -->
        <div class="recipes-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div class="recipes-subtabs" style="display:flex;gap:4px;">
            <button type="button" id="rcp-tab-crafting" class="${this.currentSubtab === 'crafting' ? 'active' : ''}" style="padding:3px 10px;border-radius:2px;border:1px solid ${this.currentSubtab === 'crafting' ? 'var(--accent)' : 'var(--line2)'};cursor:pointer;background:${this.currentSubtab === 'crafting' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);font-weight:600;font-size:11px;">Crafting (Blueprints)</button>
            <button type="button" id="rcp-tab-processing" class="${this.currentSubtab === 'processing' ? 'active' : ''}" style="padding:3px 10px;border-radius:2px;border:1px solid ${this.currentSubtab === 'processing' ? 'var(--accent)' : 'var(--line2)'};cursor:pointer;background:${this.currentSubtab === 'processing' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);font-weight:600;font-size:11px;">Processing (Machines)</button>
            <button type="button" id="rcp-tab-categories" class="${this.currentSubtab === 'categories' ? 'active' : ''}" style="padding:3px 10px;border-radius:2px;border:1px solid ${this.currentSubtab === 'categories' ? 'var(--accent)' : 'var(--line2)'};cursor:pointer;background:${this.currentSubtab === 'categories' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);font-weight:600;font-size:11px;">Categories Layout</button>
          </div>
          <div style="display:flex;gap:4px;">
            <button type="button" id="rcp-raw-json-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">{ } Raw JSON</button>
          </div>
        </div>

        <!-- Body Content -->
        <div class="recipes-content-body" style="flex:1;overflow:hidden;display:flex;">
          ${subtabRes.html}
        </div>
      </div>
    `;

    this.unsubProgress?.();
    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-recipes');

    const scrollHost =
      (this.container.querySelector('.rcp-bp-list') as HTMLElement | null) ??
      (this.container.querySelector('.rcp-proc-list') as HTMLElement | null) ??
      this.container;
    this.iconHydrator = createLazyMediaHydrator({
      root: scrollHost,
      batchPerFrame: 5,
      idleBatch: 2,
      hydrate: (slotEl) => {
        if (this.destroyed) return;
        const iconId = slotEl.dataset.iconId;
        const sz = parseInt(slotEl.dataset.iconSize || '20', 10) || 20;
        if (!iconId) return;
        const url = this.store.getIconUrl(iconId);
        if (!url) return;
        slotEl.innerHTML = `<img src="${escapeHtml(url)}" alt="" width="${sz}" height="${sz}" style="width:${sz}px;height:${sz}px;image-rendering:pixelated;display:block;" />`;
        slotEl.style.background = 'transparent';
        slotEl.style.border = 'none';
      },
    });
    this.container.querySelectorAll<HTMLElement>('.rcp-lazy-icon').forEach((slot) => {
      this.iconHydrator?.observe(slot);
    });

    this.bindEvents();
    const schemaType =
      this.currentSubtab === 'crafting'
        ? 'BlueprintJSON'
        : this.currentSubtab === 'categories'
          ? 'CraftingCategory'
          : 'RecipeJSON';
    installFieldTooltips(this.container, () => this.store.fieldSchema, schemaType);

    if (deferredWork) {
      deferredWork();
    } else {
      this.progressiveComplete = true;
      this.renderedDomKey = this.computeDomKey();
    }
  }

  private renderSubtabWithDeferred(): { html: string; deferred: (() => void) | null } {
    switch (this.currentSubtab) {
      case 'crafting':
        return this.renderCraftingTabHtml();
      case 'processing':
        return this.renderProcessingTabHtml();
      case 'categories':
        return { html: this.renderCategoriesTabHtml(), deferred: null };
    }
  }

  // ==========================================================================
  // Subtab 1: Crafting Blueprints
  // ==========================================================================

  private getFilteredBlueprintsCached(): Array<[string, BlueprintJSON]> {
    const bps = this.store.entities.blueprints;
    const keys = Array.from(bps.keys());
    const searchKey = `${this.storeRev}|${bps.size}|${keys[0] ?? ''}|${keys[keys.length - 1] ?? ''}`;
    if (this.cachedBpSearchKey !== searchKey) {
      this.cachedBpSearchIndex = Array.from(bps.entries()).map(([id, bp]) => ({
        id,
        bp,
        searchBlob: [
          id.toLowerCase(),
          (bp.Product?.Item ?? '').toLowerCase(),
          ...(bp.Ingredients ?? []).map((i) => i.Item.toLowerCase()),
        ].join('\n'),
      }));
      this.cachedBpSearchKey = searchKey;
    }
    if (!this.filterText) {
      return this.cachedBpSearchIndex.map((e) => [e.id, e.bp]);
    }
    const term = this.filterText.toLowerCase();
    return this.cachedBpSearchIndex
      .filter((e) => e.searchBlob.includes(term))
      .map((e) => [e.id, e.bp]);
  }

  private renderBpCardHtml(id: string, bp: BlueprintJSON): string {
    const isSel = id === this.selectedBlueprintId;
    const prodName = bp.Product?.Item || id;
    return `
      <div class="rcp-bp-card dcc-outliner-row ${isSel ? 'sel' : ''}" data-id="${escapeHtml(id)}" style="height:auto;min-height:24px;padding:3px 8px;cursor:pointer;display:flex;align-items:center;gap:6px;${isSel ? 'background:var(--sel);' : ''}">
        ${this.iconHtml(prodName, 20)}<span class="mono" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(prodName)}</span>
      </div>
    `;
  }

  private renderCraftingTabHtml(): { html: string; deferred: (() => void) | null } {
    const bps = this.store.entities.blueprints;
    const filtered = this.getFilteredBlueprintsCached();

    const selectedBp = this.selectedBlueprintId ? bps.get(this.selectedBlueprintId) : null;
    const hasLoop = selectedBp ? this.detectSelfLoop(selectedBp) : false;

    const needsChunking = filtered.length > INITIAL_RECIPE_BATCH;
    const initialSlice = needsChunking ? filtered.slice(0, INITIAL_RECIPE_BATCH) : filtered;
    let extraSel: [string, BlueprintJSON] | null = null;
    if (needsChunking && this.selectedBlueprintId && !initialSlice.some(([id]) => id === this.selectedBlueprintId)) {
      extraSel = filtered.find(([id]) => id === this.selectedBlueprintId) ?? null;
    }
    const rowsNow = extraSel ? [...initialSlice, extraSel] : initialSlice;

    const deferred = needsChunking
      ? () => {
          this.progressiveComplete = false;
          const skipId = extraSel?.[0] ?? null;
          this.progressiveHandle = runProgressiveBatches({
            items: filtered,
            startIndex: INITIAL_RECIPE_BATCH,
            chunkSize: RECIPE_CHUNK_SIZE,
            taskId: 'panel-load-recipes',
            label: 'Loading crafting blueprints',
            unitLabel: 'blueprints',
            targetId: 'mh-sec-recipes',
            onBatch: (slice) => {
              if (this.destroyed) return;
              const listHost = this.container.querySelector('.rcp-bp-list') as HTMLElement | null;
              if (!listHost) return;
              const html = slice
                .filter(([id]) => id !== skipId)
                .map(([id, bp]) => this.renderBpCardHtml(id, bp))
                .join('');
              if (!html) return;
              const scratch = document.createElement('div');
              scratch.innerHTML = html;
              const nodes = Array.from(scratch.children as unknown as ArrayLike<HTMLElement>);
              for (const node of nodes) {
                node.remove?.();
                listHost.appendChild(node);
                const slot = node.querySelector<HTMLElement>('.rcp-lazy-icon');
                if (slot) this.iconHydrator?.observe(slot);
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
        }
      : null;

    const html = `
      <!-- Column 1: Blueprints Catalog List -->
      <div class="dcc-pane" style="width:260px;background:var(--panel);border-right:1px solid var(--line);display:flex;flex-direction:column;overflow:hidden;">
        <div class="dcc-pane-hdr">
          <span>Blueprints (${escapeHtml(filtered.length)})</span>
          <button type="button" id="rcp-new-bp-btn" class="rb-hook" style="padding:2px 8px;background:var(--panel3);color:var(--text);border:1px solid var(--line2);border-radius:2px;cursor:pointer;font-weight:600;font-size:10px;">+ New</button>
        </div>
        <div style="padding:4px 6px;border-bottom:1px solid var(--line);display:flex;gap:4px;">
          <input type="text" id="rcp-bp-search" value="${escapeHtml(this.filterText)}" placeholder="Search blueprints..." style="flex:1;padding:3px 6px;background:var(--bg);color:var(--text);border:1px solid var(--line2);border-radius:2px;font-size:11px;" />
        </div>
        <div class="rcp-bp-list" style="flex:1;overflow-y:auto;padding:4px;">
          ${
            filtered.length === 0
              ? `<div style="padding:16px;text-align:center;color:var(--dim);font-size:11px;">No blueprints found.</div>`
              : rowsNow.map(([id, bp]) => this.renderBpCardHtml(id, bp)).join('')
          }
        </div>
      </div>

      <!-- Column 2: Blueprint Inspector -->
      <div class="dcc-pane" style="flex:1;overflow-y:auto;background:var(--panel);">
        <div class="dcc-pane-hdr">
          <span>Blueprint Inspector</span>
          ${selectedBp ? `<button type="button" id="rcp-del-bp-btn" class="rb-hook btn-danger" style="padding:2px 8px;font-size:10px;">Delete Blueprint</button>` : ''}
        </div>
        ${
          !selectedBp
            ? `<div style="color:var(--dim);text-align:center;padding:32px;font-size:11px;">Select or create a blueprint to inspect.</div>`
            : `
              ${
                hasLoop
                  ? `
                    <div id="rcp-loop-warning" style="background:#3a1818;border-bottom:1px solid var(--bad);color:#f5b7b1;padding:6px 10px;font-size:11px;display:flex;align-items:center;gap:6px;">
                      <span>[!]</span>
                      <span><strong>Self-referential recipe loop detected!</strong> The product item <code>${escapeHtml(selectedBp.Product?.Item || '')}</code> cannot be used as an ingredient.</span>
                    </div>
                  `
                  : ''
              }

              ${this.eqHtml(selectedBp.Ingredients ?? [], selectedBp.Product)}
              <!-- Blueprint Product Section -->
              <div class="dcc-sec">
                <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Blueprint Output (Product)</span></div>
                <div class="dcc-sec-body">
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Product Item</label>
                    <div class="dcc-prop-val" style="display:flex;gap:4px;">
                      <input type="text" id="rcp-prod-item" value="${escapeHtml(selectedBp.Product?.Item || '')}" style="flex:1;font-family:var(--mono);" />
                      <button type="button" id="rcp-prod-pick-btn" style="padding:2px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:10px;">Pick</button>
                    </div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Quantity (1-255)</label>
                    <div class="dcc-prop-val"><input type="number" id="rcp-prod-qty" min="1" max="255" value="${escapeHtml(selectedBp.Product?.Quantity ?? 1)}" /></div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Category</label>
                    <div class="dcc-prop-val"><input type="text" id="rcp-bp-category" value="${escapeHtml(String(selectedBp.Category ?? 'Blocks'))}" /></div>
                  </div>
                </div>
              </div>

              <!-- Ingredients Table Section -->
              <div class="dcc-sec">
                <div class="dcc-sec-hdr">
                  <span class="chev">▾</span>
                  <span>Recipe Ingredients</span>
                  <div style="margin-left:auto;display:flex;gap:4px;" data-stop-click>
                    <button type="button" id="rcp-quick-power" style="padding:1px 6px;background:var(--panel3);border:1px solid var(--line2);color:var(--text);border-radius:2px;cursor:pointer;font-size:10px;">+ $power</button>
                    <button type="button" id="rcp-quick-health" style="padding:1px 6px;background:var(--panel3);border:1px solid var(--line2);color:var(--text);border-radius:2px;cursor:pointer;font-size:10px;">+ $health</button>
                    <button type="button" id="rcp-add-ing-btn" style="padding:1px 8px;background:var(--panel3);color:var(--text);border:1px solid var(--line2);border-radius:2px;cursor:pointer;font-weight:600;font-size:10px;">+ Add Ingredient</button>
                  </div>
                </div>
                <div class="dcc-sec-body" style="padding:6px 8px;">
                  <div style="border:1px solid var(--line);border-radius:2px;overflow:hidden;">
                    <table style="width:100%;border-collapse:collapse;font-size:11px;text-align:left;">
                      <thead style="background:var(--panel2);color:var(--dim);">
                        <tr>
                          <th style="padding:5px 8px;border-bottom:1px solid var(--line);">Ingredient Item</th>
                          <th style="padding:5px 8px;border-bottom:1px solid var(--line);width:110px;">Quantity (1-255)</th>
                          <th style="padding:5px 8px;border-bottom:1px solid var(--line);width:60px;text-align:center;">Action</th>
                        </tr>
                      </thead>
                      <tbody id="rcp-ing-tbody">
                        ${
                          (selectedBp.Ingredients || []).length === 0
                            ? `<tr><td colspan="3" style="padding:12px;text-align:center;color:var(--dim);">No ingredients configured.</td></tr>`
                            : (selectedBp.Ingredients || [])
                                .map((ing, idx) => {
                                  const isSelf = ing.Item === selectedBp.Product?.Item;
                                  return `
                                    <tr class="rcp-ing-row" data-idx="${idx}" style="border-bottom:1px solid var(--line);background:${isSelf ? '#3a1818' : 'var(--bg)'};">
                                      <td style="padding:4px 8px;">
                                        <div style="display:flex;gap:4px;align-items:center;">
                                          <input type="text" class="rcp-ing-item" data-idx="${idx}" value="${escapeHtml(ing.Item)}" style="flex:1;padding:3px 6px;background:var(--panel);color:var(--text);border:1px solid ${isSelf ? 'var(--bad)' : 'var(--line2)'};border-radius:2px;font-family:var(--mono);font-size:11px;" />
                                          <button type="button" class="rcp-ing-pick-btn" data-idx="${idx}" style="padding:2px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:10px;">Pick</button>
                                        </div>
                                      </td>
                                      <td style="padding:4px 8px;">
                                        <input type="number" class="rcp-ing-qty" data-idx="${idx}" min="1" max="255" value="${escapeHtml(ing.Quantity)}" style="width:100%;padding:3px 6px;background:var(--panel);color:var(--text);border:1px solid var(--line2);border-radius:2px;font-size:11px;font-family:var(--mono);" />
                                      </td>
                                      <td style="padding:4px 8px;text-align:center;">
                                        <button type="button" class="rcp-ing-del-btn btn-danger" data-idx="${idx}" title="Remove" style="padding:2px 6px;font-size:10px;">✕</button>
                                      </td>
                                    </tr>
                                  `;
                                })
                                .join('')
                        }
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <!-- Dynamic Parameters Row -->
              <div id="rcp-bp-dynamic-container"></div>
            `
        }
      </div>
    `;
    return { html, deferred };
  }

  /** Fast non-blocking icon slot: uses store.iconCache when warm, otherwise defers WebGL/PNG decode to IntersectionObserver. */
  private iconHtml(id: string, size = 20): string {
    if (!id) {
      return `<span style="display:inline-block;width:${size}px;height:${size}px;background:var(--panel3);border:1px solid var(--line2);flex-shrink:0;"></span>`;
    }
    const cachedItem = this.store.iconCache.get(`i:${id}`);
    const cachedBlock = this.store.iconCache.get(`b:${id}`);
    const hit = cachedItem || cachedBlock || '';
    if (hit) {
      return `<img src="${escapeHtml(hit)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;image-rendering:pixelated;flex-shrink:0;" />`;
    }
    return `<span class="rcp-lazy-icon" data-icon-id="${escapeHtml(id)}" data-icon-size="${size}" style="display:inline-block;width:${size}px;height:${size}px;background:var(--panel3);border:1px solid var(--line2);flex-shrink:0;"></span>`;
  }

  /** Visual equation bar: [icon] xN [icon] xM -> [icon] xK, with an optional trailing time. */
  private eqHtml(inputs: Array<{ Item?: string; Quantity?: number }>, output: { Item?: string; Quantity?: number } | undefined, seconds?: number): string {
    const part = (e: { Item?: string; Quantity?: number }) =>
      `<span style="display:inline-flex;align-items:center;gap:4px;">${this.iconHtml(e.Item ?? '', 28)}<span class="mono" style="color:var(--dim);">x${escapeHtml(e.Quantity ?? 1)}</span></span>`;
    return `<div class="rcp-eq" style="display:flex;align-items:center;gap:10px;padding:6px 8px;flex-wrap:wrap;">${inputs.map(part).join('')}<span style="color:var(--dim);">-&gt;</span>${output ? part(output) : ''}${seconds !== undefined ? `<span class="mono" style="color:var(--dim);">${seconds}s</span>` : ''}</div>`;
  }

  // ==========================================================================
  // Subtab 2: Processing Machine Recipes
  // ==========================================================================

  private renderProcCardHtml(entry: { type: string; idx: number; r: ProcessingRecipe }): string {
    const { type, idx, r } = entry;
    const isSel = type === this.selectedMachineType && idx === this.selectedMachineRecipeIndex;
    return `
      <div class="rcp-proc-card dcc-outliner-row ${isSel ? 'sel' : ''}" data-type="${escapeHtml(type)}" data-idx="${idx}" style="height:auto;min-height:24px;padding:3px 8px;cursor:pointer;display:flex;align-items:center;gap:6px;${isSel ? 'background:var(--sel);' : ''}">
        ${this.iconHtml(r.Product?.Item ?? '', 18)}<span class="mono" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">[${escapeHtml(type)}] ${escapeHtml(r.Ingredient?.Item ?? '?')} -&gt; ${escapeHtml(r.Product?.Item ?? '?')}</span>
      </div>
    `;
  }

  private renderProcessingTabHtml(): { html: string; deferred: (() => void) | null } {
    const machines = this.store.entities.machineRecipes;
    const machineTypes = Array.from(machines.keys()).sort();
    const activeCatalog = machines.get(this.selectedMachineType);
    const recipes = activeCatalog?.Recipes ?? [];

    if (this.selectedMachineRecipeIndex >= recipes.length) {
      this.selectedMachineRecipeIndex = Math.max(0, recipes.length - 1);
    }
    const selectedRecipe = recipes[this.selectedMachineRecipeIndex] ?? null;

    const q = this.procFilterText.trim().toLowerCase();
    const flat: Array<{ type: string; idx: number; r: MachineRecipeCatalog['Recipes'][number] }> = [];
    for (const t of machineTypes) {
      if (this.procFilterType !== 'all' && this.procFilterType !== t) continue;
      (machines.get(t)?.Recipes ?? []).forEach((r, idx) => {
        const label = `[${t}] ${r.Ingredient?.Item ?? ''} -> ${r.Product?.Item ?? ''}`.toLowerCase();
        if (!q || label.includes(q)) flat.push({ type: t, idx, r });
      });
    }

    const needsChunking = flat.length > INITIAL_RECIPE_BATCH;
    const initialSlice = needsChunking ? flat.slice(0, INITIAL_RECIPE_BATCH) : flat;
    let extraSel: (typeof flat)[number] | null = null;
    if (
      needsChunking &&
      !initialSlice.some((e) => e.type === this.selectedMachineType && e.idx === this.selectedMachineRecipeIndex)
    ) {
      extraSel =
        flat.find((e) => e.type === this.selectedMachineType && e.idx === this.selectedMachineRecipeIndex) ?? null;
    }
    const rowsNow = extraSel ? [...initialSlice, extraSel] : initialSlice;

    const deferred = needsChunking
      ? () => {
          this.progressiveComplete = false;
          this.progressiveHandle = runProgressiveBatches({
            items: flat,
            startIndex: INITIAL_RECIPE_BATCH,
            chunkSize: RECIPE_CHUNK_SIZE,
            taskId: 'panel-load-recipes-proc',
            label: 'Loading machine recipes',
            unitLabel: 'recipes',
            targetId: 'mh-sec-recipes',
            onBatch: (slice) => {
              if (this.destroyed) return;
              const listHost = this.container.querySelector('.rcp-proc-list') as HTMLElement | null;
              if (!listHost) return;
              const html = slice
                .filter((e) => !(extraSel && e.type === extraSel.type && e.idx === extraSel.idx))
                .map((e) => this.renderProcCardHtml(e))
                .join('');
              if (!html) return;
              const scratch = document.createElement('div');
              scratch.innerHTML = html;
              const nodes = Array.from(scratch.children as unknown as ArrayLike<HTMLElement>);
              for (const node of nodes) {
                node.remove?.();
                listHost.appendChild(node);
                const slot = node.querySelector<HTMLElement>('.rcp-lazy-icon');
                if (slot) this.iconHydrator?.observe(slot);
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
        }
      : null;

    const html = `
      <!-- Column 1: flat list of all processing recipes -->
      <div class="dcc-pane" style="width:300px;background:var(--panel);border-right:1px solid var(--line);display:flex;flex-direction:column;overflow:hidden;">
        <div style="padding:4px 6px;">
          <input type="text" id="rcp-proc-search" value="${escapeHtml(this.procFilterText)}" placeholder="Search..." style="width:100%;padding:3px 6px;background:var(--bg);color:var(--text);border:1px solid var(--line2);border-radius:2px;font-size:11px;" />
        </div>
        <div style="padding:0 6px 4px;">
          <select id="rcp-machine-sel" style="width:100%;padding:3px 6px;background:var(--bg);color:var(--text);border:1px solid var(--line2);border-radius:2px;font-size:11px;">
            <option value="all" ${this.procFilterType === 'all' ? 'selected' : ''}>All</option>
            ${machineTypes.map((t) => `<option value="${escapeHtml(t)}" ${t === this.procFilterType ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
          </select>
        </div>
        <div style="padding:2px 6px 4px;display:flex;align-items:center;gap:8px;">
          <button type="button" id="rcp-new-proc-btn" class="rb-hook" style="padding:1px 8px;background:var(--panel3);color:var(--text);border:1px solid var(--line2);border-radius:2px;cursor:pointer;font-size:11px;">+ New</button>
          <span style="color:var(--dim);font-size:11px;">${escapeHtml(flat.length)} entries</span>
          <button type="button" id="rcp-new-machine-btn" title="New machine type" style="margin-left:auto;padding:1px 6px;background:var(--panel3);color:var(--text);border:1px solid var(--line2);border-radius:2px;cursor:pointer;font-size:10px;">+ Type</button>
        </div>
        <div class="rcp-proc-list" style="flex:1;overflow-y:auto;">
          ${
            flat.length === 0
              ? `<div style="padding:16px;text-align:center;color:var(--dim);font-size:11px;">No processing recipes.</div>`
              : rowsNow.map((e) => this.renderProcCardHtml(e)).join('')
          }
        </div>
      </div>

      <!-- Column 2: Processing Recipe Inspector -->
      <div class="dcc-pane" style="flex:1;overflow-y:auto;background:var(--panel);">
        <div class="dcc-pane-hdr">
          <span class="mono">${selectedRecipe ? `${escapeHtml(selectedRecipe.Ingredient?.Item ?? '?')} -&gt; ${escapeHtml(selectedRecipe.Product?.Item ?? '?')}` : 'Processing recipe'}</span>
          <span>${selectedRecipe ? `<button type="button" id="rcp-dup-proc-btn" class="rb-hook" style="padding:2px 8px;font-size:10px;">Duplicate</button> <button type="button" id="rcp-del-proc-btn" class="rb-hook btn-danger" style="padding:2px 8px;font-size:10px;">Delete</button>` : ''}</span>
        </div>
        ${selectedRecipe ? `<div class="mono" style="color:var(--dim);font-size:11px;padding:2px 8px;">Recipes/${escapeHtml(this.selectedMachineType)}.json</div>${this.eqHtml(selectedRecipe.Ingredient ? [selectedRecipe.Ingredient] : [], selectedRecipe.Product, selectedRecipe.DurationSec)}` : ''}
        ${
          !selectedRecipe
            ? `<div style="color:var(--dim);text-align:center;padding:32px;font-size:11px;">Select or add a recipe to inspect.</div>`
            : `
              <div class="dcc-sec">
                <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Timing & Parameters</span></div>
                <div class="dcc-sec-body">
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Duration (Sec)</label>
                    <div class="dcc-prop-val"><input type="number" id="rcp-proc-duration" min="0.1" step="0.5" value="${escapeHtml(selectedRecipe.DurationSec)}" /></div>
                  </div>
                </div>
              </div>

              <div class="dcc-sec">
                <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Input Ingredient</span></div>
                <div class="dcc-sec-body">
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Ingredient Item</label>
                    <div class="dcc-prop-val" style="display:flex;gap:4px;">
                      <input type="text" id="rcp-proc-ing-item" value="${escapeHtml(selectedRecipe.Ingredient?.Item || '')}" placeholder="Item ID" style="flex:1;font-family:var(--mono);" />
                      <button type="button" id="rcp-proc-ing-pick" style="padding:2px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:10px;">Pick</button>
                    </div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Quantity (1-255)</label>
                    <div class="dcc-prop-val"><input type="number" id="rcp-proc-ing-qty" min="1" max="255" value="${escapeHtml(selectedRecipe.Ingredient?.Quantity ?? 1)}" /></div>
                  </div>
                </div>
              </div>

              <div class="dcc-sec">
                <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Output Product</span></div>
                <div class="dcc-sec-body">
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Product Item</label>
                    <div class="dcc-prop-val" style="display:flex;gap:4px;">
                      <input type="text" id="rcp-proc-prod-item" value="${escapeHtml(selectedRecipe.Product?.Item || '')}" placeholder="Item ID" style="flex:1;font-family:var(--mono);" />
                      <button type="button" id="rcp-proc-prod-pick" style="padding:2px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:10px;">Pick</button>
                    </div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Quantity (1-255)</label>
                    <div class="dcc-prop-val"><input type="number" id="rcp-proc-prod-qty" min="1" max="255" value="${escapeHtml(selectedRecipe.Product?.Quantity ?? 1)}" /></div>
                  </div>
                </div>
              </div>

              <!-- Dynamic Parameters Row -->
              <div id="rcp-proc-dynamic-container"></div>
            `
        }
      </div>
    `;
    return { html, deferred };
  }

  // ==========================================================================
  // Subtab 3: Crafting Categories Layout
  // ==========================================================================

  private renderCategoriesTabHtml(): string {
    const cats = this.store.entities.categories?.Categories ?? [];
    const selectedCat = cats.find((c) => c.Id === this.selectedCategoryId) ?? null;

    // Distinct groups
    // Craftable items: blueprints whose product belongs to this category (by block/item Category).
    const craftable: string[] = [];
    if (selectedCat) {
      const want = new Set([selectedCat.Id.toLowerCase(), (selectedCat.Name || '').toLowerCase()]);
      for (const [id, bp] of this.store.entities.blueprints) {
        const prod = bp.Product?.Item ?? id;
        const cat = String(this.store.entities.items.get(prod)?.Category ?? this.store.workspace.projects.find((p) => p.meta.blockId === prod)?.meta.category ?? bp.Category ?? '').toLowerCase();
        if (want.has(cat)) craftable.push(prod);
      }
    }

    return `
      <!-- Column 1: Categories List -->
      <div class="dcc-pane" style="width:260px;background:var(--panel);border-right:1px solid var(--line);display:flex;flex-direction:column;overflow:hidden;">
        <div class="dcc-pane-hdr">
          <span>${escapeHtml(cats.length)} entries</span>
          <button type="button" id="rcp-new-cat-btn" style="padding:1px 6px;background:var(--panel3);color:var(--text);border:1px solid var(--line2);border-radius:2px;cursor:pointer;font-size:10px;">+ Add Category</button>
        </div>
        <div class="rcp-cat-list" style="flex:1;overflow-y:auto;padding:4px;">
          ${cats
            .map((c) => {
              const isSel = c.Id === this.selectedCategoryId;
              return `
                <div class="rcp-cat-card dcc-outliner-row ${isSel ? 'sel' : ''}" data-id="${escapeHtml(c.Id)}" style="height:auto;min-height:24px;padding:3px 8px;cursor:pointer;display:flex;align-items:center;gap:6px;${isSel ? 'background:var(--sel);' : ''}">
                  ${this.iconHtml(c.Icon || '', 18)}<span style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(c.Name || c.Id)} (${escapeHtml(c.Id)})</span>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <!-- Column 2: Category Inspector & Dual-Row Preview -->
      <div class="dcc-pane" style="flex:1;overflow-y:auto;background:var(--panel);">
        <div class="dcc-pane-hdr">
          <span>Category Inspector</span>
          ${selectedCat ? `<button type="button" id="rcp-del-cat-btn" class="btn-danger" style="padding:2px 8px;font-size:10px;">Delete Category</button>` : ''}
        </div>

        <div style="padding:4px 8px;color:var(--dim);font-size:11px;">Crafting window (categories as the game arranges them):</div>
        ${[1, 2]
          .map(
            (row) => `
          <div style="display:flex;gap:2px;padding:0 8px 2px;flex-wrap:wrap;">
            ${cats
              .filter((c) => (c.Row ?? 1) === row)
              .map((c) => {
                const on = c.Id === this.selectedCategoryId;
                return `<div class="rcp-cat-card" data-id="${escapeHtml(c.Id)}" style="width:76px;height:56px;padding:3px 5px;cursor:pointer;display:flex;flex-direction:column;justify-content:space-between;border:1px solid ${on ? 'var(--accent)' : 'var(--line2)'};background:${on ? 'var(--accent)' : 'var(--panel2)'};color:${on ? '#111' : 'var(--text)'};font-size:10.5px;">
                  <span>${escapeHtml(c.Name || c.Id)}</span><span style="align-self:flex-end;">${this.iconHtml(c.Icon || '', 32)}</span></div>`;
              })
              .join('')}
          </div>`,
          )
          .join('')}
        ${
          selectedCat
            ? `<div style="padding:6px 8px 2px;color:var(--dim);font-size:11px;">${escapeHtml(craftable.length)} craftable items in this category (last loaded state):</div>
               <div style="display:flex;flex-wrap:wrap;gap:4px;padding:2px 8px 6px;">${craftable.map((id) => `<span title="${escapeHtml(id)}">${this.iconHtml(id, 24)}</span>`).join('')}</div>`
            : ''
        }

        <!-- Selected Category Inspector -->
        ${
          !selectedCat
            ? `<div style="color:var(--dim);text-align:center;padding:32px;font-size:11px;">Select or add a category to inspect.</div>`
            : `
              <div class="dcc-sec">
                <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Category Details: ${escapeHtml(selectedCat.Id)}</span></div>
                <div class="dcc-sec-body">
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Id</label>
                    <div class="dcc-prop-val"><input type="text" id="rcp-cat-id" value="${escapeHtml(selectedCat.Id)}" style="font-family:var(--mono);" /></div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Name</label>
                    <div class="dcc-prop-val"><input type="text" id="rcp-cat-name" value="${escapeHtml(selectedCat.Name)}" /></div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Icon</label>
                    <div class="dcc-prop-val"><input type="text" id="rcp-cat-icon" value="${escapeHtml(selectedCat.Icon)}" /></div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Group</label>
                    <div class="dcc-prop-val"><input type="text" id="rcp-cat-group" value="${escapeHtml(selectedCat.Group || 'Blocks')}" /></div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Row</label>
                    <div class="dcc-prop-val">
                      <select id="rcp-cat-row">
                        <option value="1" ${(selectedCat.Row ?? 1) === 1 ? 'selected' : ''}>Row 1 (Upper)</option>
                        <option value="2" ${(selectedCat.Row ?? 1) === 2 ? 'selected' : ''}>Row 2 (Lower)</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            `
        }
      </div>
    `;
  }

  // ==========================================================================
  // Event Bindings
  // ==========================================================================

  private bindEvents(): void {
    bindStopClick(this.container);
    linkPropLabels(this.container);
    // Subtab Buttons
    this.container.querySelector('#rcp-tab-crafting')?.addEventListener('click', () => this.setSubtab('crafting'));
    this.container.querySelector('#rcp-tab-processing')?.addEventListener('click', () => this.setSubtab('processing'));
    this.container.querySelector('#rcp-tab-categories')?.addEventListener('click', () => this.setSubtab('categories'));

    // Raw JSON Modal
    this.container.querySelector('#rcp-raw-json-btn')?.addEventListener('click', () => this.openRawJsonModal());

    if (this.currentSubtab === 'crafting') {
      this.bindCraftingEvents();
    } else if (this.currentSubtab === 'processing') {
      this.bindProcessingEvents();
    } else if (this.currentSubtab === 'categories') {
      this.bindCategoriesEvents();
    }
  }

  /**
   * List actions for the ribbon and the command search. They act on the list of the open tab, like the buttons above
   * it: blueprints (New, Delete), processing recipes (New, Duplicate, Delete) and categories (New, Delete). Deleting
   * still asks first.
   */
  entryActions(): EntryActions {
    switch (this.currentSubtab) {
      case 'crafting': {
        const selected = () => Boolean(this.selectedBlueprintId && this.store.entities.blueprints.has(this.selectedBlueprintId));
        return {
          new: { enabled: () => true, run: () => this.newBlueprint() },
          delete: { enabled: selected, run: () => this.deleteBlueprint() },
        };
      }
      case 'processing': {
        const selected = () =>
          Boolean(this.store.entities.machineRecipes.get(this.selectedMachineType)?.Recipes[this.selectedMachineRecipeIndex]);
        return {
          new: { enabled: () => this.store.entities.machineRecipes.size > 0, run: () => this.newMachineRecipe() },
          duplicate: { enabled: selected, run: () => this.duplicateMachineRecipe() },
          delete: { enabled: selected, run: () => this.deleteMachineRecipe() },
        };
      }
      case 'categories': {
        const selected = () =>
          Boolean(this.store.entities.categories?.Categories.some((c) => c.Id === this.selectedCategoryId));
        return {
          new: { enabled: () => Boolean(this.store.entities.categories?.Categories), run: () => this.newCategory() },
          delete: { enabled: selected, run: () => this.deleteCategory() },
        };
      }
      default:
        return {};
    }
  }

  private newBlueprint(): void {
    let baseId = 'new_recipe';
    let n = 1;
    while (this.store.entities.blueprints.has(n === 1 ? baseId : `${baseId}_${n}`)) {
      n++;
    }
    const newId = n === 1 ? baseId : `${baseId}_${n}`;
    const newBp: BlueprintJSON = {
      Product: { Item: newId, Quantity: 1 },
      Ingredients: [{ Item: 'iron_plate', Quantity: 2 }],
      Category: 'Blocks',
    };
    // New entries go to the very top of the list: rebuild the map with the new blueprint first.
    this.store.entities.blueprints = new Map([[newId, newBp], ...this.store.entities.blueprints]);
    this.selectedBlueprintId = newId;
    this.saveBlueprintChanges(newId, 'Create New Blueprint', newBp, null);
    this.render();
  }

  private deleteBlueprint(): void {
    if (!this.selectedBlueprintId || !this.store.entities.blueprints.has(this.selectedBlueprintId)) return;
    if (confirm(`Delete blueprint "${this.selectedBlueprintId}"?`)) {
      const delId = this.selectedBlueprintId!;
      const oldBp = this.store.entities.blueprints.get(delId);
      this.store.entities.blueprints.delete(delId);
      this.selectedBlueprintId = Array.from(this.store.entities.blueprints.keys())[0] ?? null;
      this.saveBlueprintChanges(delId, 'Delete Blueprint', null, oldBp ? JSON.parse(JSON.stringify(oldBp)) : null);
      this.render();
    }
  }

  private newMachineRecipe(): void {
    // In "All" the list starts with the first machine type, so a new recipe added there is the very first row.
    if (this.procFilterType !== 'all') this.selectedMachineType = this.procFilterType;
    else this.selectedMachineType = Array.from(this.store.entities.machineRecipes.keys()).sort()[0] ?? this.selectedMachineType;
    const catalog = this.store.entities.machineRecipes.get(this.selectedMachineType);
    if (catalog) {
      catalog.Recipes.unshift({
        DurationSec: 5.0,
        Ingredient: { Item: 'iron_ore', Quantity: 1 },
        Product: { Item: 'iron_ingot', Quantity: 1 },
      });
      this.selectedMachineRecipeIndex = 0;
      this.saveMachineChanges(this.selectedMachineType, `Add Recipe to ${this.selectedMachineType}`);
      this.render();
    }
  }

  private duplicateMachineRecipe(): void {
    const cat = this.store.entities.machineRecipes.get(this.selectedMachineType);
    const r = cat?.Recipes[this.selectedMachineRecipeIndex];
    if (!cat || !r) return;
    cat.Recipes.unshift(JSON.parse(JSON.stringify(r)));
    this.selectedMachineRecipeIndex = 0;
    this.saveMachineChanges(this.selectedMachineType, 'Duplicate Recipe');
    this.render();
  }

  private deleteMachineRecipe(): void {
    const catalog = this.store.entities.machineRecipes.get(this.selectedMachineType);
    if (!catalog?.Recipes[this.selectedMachineRecipeIndex]) return;
    if (confirm('Delete this processing recipe?')) {
      catalog.Recipes.splice(this.selectedMachineRecipeIndex, 1);
      this.selectedMachineRecipeIndex = Math.max(0, catalog.Recipes.length - 1);
      this.saveMachineChanges(this.selectedMachineType, `Delete Recipe from ${this.selectedMachineType}`);
      this.render();
    }
  }

  private newCategory(): void {
    const cats = this.store.entities.categories?.Categories;
    if (cats) {
      let baseId = 'new_category';
      let n = 1;
      while (cats.some((c) => c.Id === (n === 1 ? baseId : `${baseId}_${n}`))) {
        n++;
      }
      const newId = n === 1 ? baseId : `${baseId}_${n}`;
      cats.unshift({
        Id: newId,
        Name: 'New Category',
        Icon: 'icon_default',
        Group: 'Blocks',
        Row: 1,
      });
      this.selectedCategoryId = newId;
      this.saveCategoryChanges('Add Category');
      this.render();
    }
  }

  private deleteCategory(): void {
    const cats = this.store.entities.categories?.Categories ?? [];
    const cat = cats.find((c) => c.Id === this.selectedCategoryId);
    if (!cat) return;
    if (confirm(`Delete category "${cat.Id}"?`)) {
      const idx = cats.indexOf(cat);
      if (idx >= 0) {
        cats.splice(idx, 1);
        this.selectedCategoryId = cats[0]?.Id ?? null;
        this.saveCategoryChanges('Delete Category');
        this.render();
      }
    }
  }

  private bindCraftingEvents(): void {
    // Search input
    const searchIn = this.container.querySelector('#rcp-bp-search') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.filterText = searchIn.value;
      this.render();
    });

    const entry = this.entryActions();
    this.container.querySelector('#rcp-new-bp-btn')?.addEventListener('click', () => entry.new?.run());

    // Delegated Blueprint Card Selection
    const bpListEl = this.container.querySelector('.rcp-bp-list') as HTMLElement | null;
    bpListEl?.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement | null)?.closest?.('.rcp-bp-card') as HTMLElement | null;
      if (!card) return;
      this.selectedBlueprintId = card.dataset.id ?? null;
      this.render();
    });

    if (!this.selectedBlueprintId) return;
    const bp = this.store.entities.blueprints.get(this.selectedBlueprintId);
    if (!bp) return;

    this.container.querySelector('#rcp-del-bp-btn')?.addEventListener('click', () => entry.delete?.run());

    // Product Item input
    const prodItemIn = this.container.querySelector('#rcp-prod-item') as HTMLInputElement | null;
    prodItemIn?.addEventListener('change', () => {
      const val = prodItemIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (val && bp.Product) {
        bp.Product.Item = val;
        this.saveBlueprintChanges(this.selectedBlueprintId!, 'Update Product Item');
        this.render();
      }
    });

    // Product Pick Button
    this.container.querySelector('#rcp-prod-pick-btn')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
      if (picked && bp.Product) {
        bp.Product.Item = picked;
        if (prodItemIn) prodItemIn.value = picked;
        this.saveBlueprintChanges(this.selectedBlueprintId!, 'Pick Product Item');
        this.render();
      }
    });

    // Product Quantity
    const prodQtyIn = this.container.querySelector('#rcp-prod-qty') as HTMLInputElement | null;
    prodQtyIn?.addEventListener('change', () => {
      const qty = Math.min(255, Math.max(1, Math.round(Number(prodQtyIn.value || 1))));
      if (bp.Product) bp.Product.Quantity = qty;
      prodQtyIn.value = String(qty);
      this.saveBlueprintChanges(this.selectedBlueprintId!, 'Update Product Quantity');
    });

    // Category
    const catIn = this.container.querySelector('#rcp-bp-category') as HTMLInputElement | null;
    catIn?.addEventListener('change', () => {
      bp.Category = catIn.value.trim();
      this.saveBlueprintChanges(this.selectedBlueprintId!, 'Update Blueprint Category');
    });

    // Quick add $power
    this.container.querySelector('#rcp-quick-power')?.addEventListener('click', () => {
      bp.Ingredients = bp.Ingredients || [];
      bp.Ingredients.push({ Item: '$power', Quantity: 10 });
      this.saveBlueprintChanges(this.selectedBlueprintId!, 'Add $power Ingredient');
      this.render();
    });

    // Quick add $health
    this.container.querySelector('#rcp-quick-health')?.addEventListener('click', () => {
      bp.Ingredients = bp.Ingredients || [];
      bp.Ingredients.push({ Item: '$health', Quantity: 10 });
      this.saveBlueprintChanges(this.selectedBlueprintId!, 'Add $health Ingredient');
      this.render();
    });

    // Add Ingredient button
    this.container.querySelector('#rcp-add-ing-btn')?.addEventListener('click', () => {
      bp.Ingredients = bp.Ingredients || [];
      bp.Ingredients.push({ Item: 'iron_plate', Quantity: 1 });
      this.saveBlueprintChanges(this.selectedBlueprintId!, 'Add Ingredient');
      this.render();
    });

    // Ingredients Rows
    this.container.querySelectorAll('.rcp-ing-item').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number((input as HTMLElement).dataset.idx);
        const val = (input as HTMLInputElement).value.trim();
        if (bp.Ingredients?.[idx] && val) {
          bp.Ingredients[idx].Item = val;
          this.saveBlueprintChanges(this.selectedBlueprintId!, 'Update Ingredient Item');
          this.render();
        }
      });
    });

    this.container.querySelectorAll('.rcp-ing-pick-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
        if (picked && bp.Ingredients?.[idx]) {
          bp.Ingredients[idx].Item = picked;
          this.saveBlueprintChanges(this.selectedBlueprintId!, 'Pick Ingredient Item');
          this.render();
        }
      });
    });

    this.container.querySelectorAll('.rcp-ing-qty').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number((input as HTMLElement).dataset.idx);
        const qty = Math.min(255, Math.max(1, Math.round(Number((input as HTMLInputElement).value || 1))));
        if (bp.Ingredients?.[idx]) {
          bp.Ingredients[idx].Quantity = qty;
          (input as HTMLInputElement).value = String(qty);
          this.saveBlueprintChanges(this.selectedBlueprintId!, 'Update Ingredient Quantity');
        }
      });
    });

    this.container.querySelectorAll('.rcp-ing-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        if (bp.Ingredients && idx >= 0 && idx < bp.Ingredients.length) {
          bp.Ingredients.splice(idx, 1);
          this.saveBlueprintChanges(this.selectedBlueprintId!, 'Delete Ingredient');
          this.render();
        }
      });
    });

    // Mount Dynamic Params Editor for Blueprint
    const dynContainer = this.container.querySelector('#rcp-bp-dynamic-container') as HTMLElement | null;
    if (dynContainer) {
      this.dynamicParams = new DynamicParamsEditor({
        container: dynContainer,
        title: 'Custom Blueprint Parameters',
        target: bp as Record<string, unknown>,
        excludeKeys: ['Product', 'Ingredients', 'Category'],
        onChange: () => {
          this.saveBlueprintChanges(this.selectedBlueprintId!, 'Update Custom Blueprint Parameters');
        },
      });
      this.dynamicParams.mount();
    }
  }

  private bindProcessingEvents(): void {
    // Machine selector change
    const machSel = this.container.querySelector('#rcp-machine-sel') as HTMLSelectElement | null;
    machSel?.addEventListener('change', () => {
      this.procFilterType = machSel.value;
      if (machSel.value !== 'all') {
        this.selectedMachineType = machSel.value;
        this.selectedMachineRecipeIndex = 0;
      }
      this.render();
    });
    const procSearch = this.container.querySelector('#rcp-proc-search') as HTMLInputElement | null;
    procSearch?.addEventListener('input', () => {
      this.procFilterText = procSearch.value;
      this.render();
    });
    const entry = this.entryActions();
    this.container.querySelector('#rcp-dup-proc-btn')?.addEventListener('click', () => entry.duplicate?.run());

    // New Machine Type button
    this.container.querySelector('#rcp-new-machine-btn')?.addEventListener('click', () => {
      const type = prompt('Enter new machine type identifier (e.g. assembler, centrifuge, chemical_reactor):');
      if (type) {
        const cleanType = type.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        if (cleanType) {
          if (!this.store.entities.machineRecipes.has(cleanType)) {
            const newCatalog: MachineRecipeCatalog = {
              Type: cleanType,
              Recipes: [],
            };
            this.store.entities.machineRecipes.set(cleanType, newCatalog);
            this.selectedMachineType = cleanType;
            this.selectedMachineRecipeIndex = 0;
            this.saveMachineChanges(cleanType, `Create Machine Catalog: ${cleanType}`);
            this.render();
          } else {
            alert(`Machine type "${cleanType}" already exists.`);
          }
        }
      }
    });

    this.container.querySelector('#rcp-new-proc-btn')?.addEventListener('click', () => entry.new?.run());

    // Delegated Recipe Card click
    const procListEl = this.container.querySelector('.rcp-proc-list') as HTMLElement | null;
    procListEl?.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement | null)?.closest?.('.rcp-proc-card') as HTMLElement | null;
      if (!el) return;
      if (el.dataset.type) this.selectedMachineType = el.dataset.type;
      this.selectedMachineRecipeIndex = Number(el.dataset.idx || 0);
      this.render();
    });

    const catalog = this.store.entities.machineRecipes.get(this.selectedMachineType);
    const recipe = catalog?.Recipes[this.selectedMachineRecipeIndex];
    if (!recipe) return;

    this.container.querySelector('#rcp-del-proc-btn')?.addEventListener('click', () => entry.delete?.run());

    // DurationSec
    const durIn = this.container.querySelector('#rcp-proc-duration') as HTMLInputElement | null;
    durIn?.addEventListener('change', () => {
      const val = Math.max(0.01, Number(durIn.value || 1.0));
      recipe.DurationSec = val;
      durIn.value = String(val);
      this.saveMachineChanges(this.selectedMachineType, 'Update Recipe Duration');
    });

    // Input Ingredient Item
    const ingItemIn = this.container.querySelector('#rcp-proc-ing-item') as HTMLInputElement | null;
    ingItemIn?.addEventListener('change', () => {
      const val = ingItemIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (val && recipe.Ingredient) {
        recipe.Ingredient.Item = val;
        this.saveMachineChanges(this.selectedMachineType, 'Update Recipe Ingredient Item');
        this.render();
      }
    });

    // Input Ingredient Pick
    this.container.querySelector('#rcp-proc-ing-pick')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
      if (picked && recipe.Ingredient) {
        recipe.Ingredient.Item = picked;
        if (ingItemIn) ingItemIn.value = picked;
        this.saveMachineChanges(this.selectedMachineType, 'Pick Recipe Ingredient');
        this.render();
      }
    });

    // Input Ingredient Quantity
    const ingQtyIn = this.container.querySelector('#rcp-proc-ing-qty') as HTMLInputElement | null;
    ingQtyIn?.addEventListener('change', () => {
      const qty = Math.min(255, Math.max(1, Math.round(Number(ingQtyIn.value || 1))));
      if (recipe.Ingredient) recipe.Ingredient.Quantity = qty;
      ingQtyIn.value = String(qty);
      this.saveMachineChanges(this.selectedMachineType, 'Update Recipe Ingredient Qty');
    });

    // Output Product Item
    const prodItemIn = this.container.querySelector('#rcp-proc-prod-item') as HTMLInputElement | null;
    prodItemIn?.addEventListener('change', () => {
      const val = prodItemIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (val && recipe.Product) {
        recipe.Product.Item = val;
        this.saveMachineChanges(this.selectedMachineType, 'Update Recipe Product Item');
        this.render();
      }
    });

    // Output Product Pick
    this.container.querySelector('#rcp-proc-prod-pick')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
      if (picked && recipe.Product) {
        recipe.Product.Item = picked;
        if (prodItemIn) prodItemIn.value = picked;
        this.saveMachineChanges(this.selectedMachineType, 'Pick Recipe Product');
        this.render();
      }
    });

    // Output Product Quantity
    const prodQtyIn = this.container.querySelector('#rcp-proc-prod-qty') as HTMLInputElement | null;
    prodQtyIn?.addEventListener('change', () => {
      const qty = Math.min(255, Math.max(1, Math.round(Number(prodQtyIn.value || 1))));
      if (recipe.Product) recipe.Product.Quantity = qty;
      prodQtyIn.value = String(qty);
      this.saveMachineChanges(this.selectedMachineType, 'Update Recipe Product Qty');
    });

    // Dynamic Params for Machine Recipe
    const dynContainer = this.container.querySelector('#rcp-proc-dynamic-container') as HTMLElement | null;
    if (dynContainer) {
      this.dynamicParams = new DynamicParamsEditor({
        container: dynContainer,
        title: 'Custom Recipe Parameters',
        target: recipe as Record<string, unknown>,
        excludeKeys: ['DurationSec', 'Ingredient', 'Product'],
        onChange: () => {
          this.saveMachineChanges(this.selectedMachineType, 'Update Custom Recipe Parameters');
        },
      });
      this.dynamicParams.mount();
    }
  }

  private bindCategoriesEvents(): void {
    // Group Preview buttons
    this.container.querySelectorAll('.rcp-grp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeCategoryGroupPreview = (btn as HTMLElement).dataset.group || 'Blocks';
        this.render();
      });
    });

    const entry = this.entryActions();
    this.container.querySelector('#rcp-new-cat-btn')?.addEventListener('click', () => entry.new?.run());

    // Category Card click
    this.container.querySelectorAll('.rcp-cat-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.selectedCategoryId = (card as HTMLElement).dataset.id ?? null;
        this.render();
      });
    });

    const cats = this.store.entities.categories?.Categories ?? [];
    const cat = cats.find((c) => c.Id === this.selectedCategoryId);
    if (!cat) return;

    this.container.querySelector('#rcp-del-cat-btn')?.addEventListener('click', () => entry.delete?.run());

    // Id change
    const idIn = this.container.querySelector('#rcp-cat-id') as HTMLInputElement | null;
    idIn?.addEventListener('change', () => {
      const val = idIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (val && val !== cat.Id) {
        if (cats.some((c) => c.Id === val)) {
          alert(`Category ID "${val}" already exists.`);
          idIn.value = cat.Id;
          return;
        }
        cat.Id = val;
        this.selectedCategoryId = val;
        this.saveCategoryChanges('Update Category Id');
        this.render();
      }
    });

    // Name change
    const nameIn = this.container.querySelector('#rcp-cat-name') as HTMLInputElement | null;
    nameIn?.addEventListener('change', () => {
      cat.Name = nameIn.value.trim();
      this.saveCategoryChanges('Update Category Name');
      this.render();
    });

    // Icon change
    const iconIn = this.container.querySelector('#rcp-cat-icon') as HTMLInputElement | null;
    iconIn?.addEventListener('change', () => {
      cat.Icon = iconIn.value.trim();
      this.saveCategoryChanges('Update Category Icon');
    });

    // Group change
    const grpIn = this.container.querySelector('#rcp-cat-group') as HTMLInputElement | null;
    grpIn?.addEventListener('change', () => {
      cat.Group = grpIn.value.trim() || 'Blocks';
      this.saveCategoryChanges('Update Category Group');
      this.render();
    });

    // Row change (Strictly 1 or 2)
    const rowSel = this.container.querySelector('#rcp-cat-row') as HTMLSelectElement | null;
    rowSel?.addEventListener('change', () => {
      const val = Number(rowSel.value);
      cat.Row = val === 2 ? 2 : 1;
      this.saveCategoryChanges('Update Category Row');
      this.render();
    });
  }

  // ==========================================================================
  // Store Mutation Helpers & Raw JSON Modal
  // ==========================================================================

  private detectSelfLoop(bp: BlueprintJSON): boolean {
    if (!bp.Product?.Item || !bp.Ingredients) return false;
    return bp.Ingredients.some((ing) => ing.Item === bp.Product.Item);
  }

  private saveBlueprintChanges(
    id: string,
    description: string,
    overrideVal?: BlueprintJSON | null,
    beforeVal?: BlueprintJSON | null
  ): void {
    const val = overrideVal !== undefined ? overrideVal : this.store.entities.blueprints.get(id);
    const before = beforeVal !== undefined ? beforeVal : (val ? JSON.parse(JSON.stringify(val)) : null);
    const filePath = `Crafting/${id}.json`;
    this.store.pushEntityChange({
      kind: 'recipe',
      entityId: id,
      filePath,
      description,
      before,
      after: val ? JSON.parse(JSON.stringify(val)) : null,
    });
    this.store.markDirty(filePath, 'recipe');
    this.store.notify('recipe', { entityId: id, filePath, action: val ? 'update' : 'delete' });
  }

  private saveMachineChanges(type: string, description: string): void {
    const catalog = this.store.entities.machineRecipes.get(type);
    const filePath = `Recipes/${type}.json`;
    this.store.pushEntityChange({
      kind: 'recipe',
      entityId: `machine:${type}`,
      filePath,
      description,
      before: catalog ? JSON.parse(JSON.stringify(catalog)) : null,
      after: catalog ? JSON.parse(JSON.stringify(catalog)) : null,
    });
    this.store.markDirty(filePath, 'recipe');
    this.store.notify('recipe', { entityId: `machine:${type}`, filePath, action: 'update' });
  }

  private saveCategoryChanges(description: string): void {
    const cats = this.store.entities.categories;
    const filePath = 'Crafting/categories.json';
    this.store.pushEntityChange({
      kind: 'recipe',
      entityId: 'categories',
      filePath,
      description,
      before: cats ? JSON.parse(JSON.stringify(cats)) : null,
      after: cats ? JSON.parse(JSON.stringify(cats)) : null,
    });
    this.store.markDirty(filePath, 'recipe');
    this.store.notify('recipe', { entityId: 'categories', filePath, action: 'update' });
  }

  private openRawJsonModal(): void {
    let filePath = '';
    let val: unknown = null;
    let onApply: (parsed: unknown) => void = () => {};

    if (this.currentSubtab === 'crafting') {
      if (!this.selectedBlueprintId) return;
      val = this.store.entities.blueprints.get(this.selectedBlueprintId);
      filePath = `Crafting/${this.selectedBlueprintId}.json`;
      onApply = (parsed) => {
        if (parsed && typeof parsed === 'object') {
          this.store.entities.blueprints.set(this.selectedBlueprintId!, parsed as BlueprintJSON);
          this.saveBlueprintChanges(this.selectedBlueprintId!, `Raw JSON edit ${filePath}`);
          this.render();
        }
      };
    } else if (this.currentSubtab === 'processing') {
      val = this.store.entities.machineRecipes.get(this.selectedMachineType);
      filePath = `Recipes/${this.selectedMachineType}.json`;
      onApply = (parsed) => {
        if (parsed && typeof parsed === 'object') {
          this.store.entities.machineRecipes.set(this.selectedMachineType, parsed as MachineRecipeCatalog);
          this.saveMachineChanges(this.selectedMachineType, `Raw JSON edit ${filePath}`);
          this.render();
        }
      };
    } else if (this.currentSubtab === 'categories') {
      val = this.store.entities.categories;
      filePath = 'Crafting/categories.json';
      onApply = (parsed) => {
        if (parsed && typeof parsed === 'object') {
          this.store.entities.categories = parsed as CraftingCategories;
          this.saveCategoryChanges(`Raw JSON edit ${filePath}`);
          this.render();
        }
      };
    }

    if (!val) return;

    const modal = new RawJsonEditorComponent({
      title: filePath,
      filePath,
      initialValue: val,
      onApply,
    });
    modal.open();
  }

}
