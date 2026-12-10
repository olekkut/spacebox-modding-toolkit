// The Recipes section's crafting tab, split out of recipes-panel.ts (one panel per list).

import { escapeHtml } from '../../../core/syntax-highlight';
import type { BlueprintJSON } from '../../../core/recipes';
import type { EntryActions } from '../../mod/mod-state';
import { DynamicParamsEditor } from '../../components/dynamic-params';
import { ItemPickerModal } from '../../components/item-picker-modal';
import { runProgressiveBatches } from '../../components/progress-bar';
import { INITIAL_RECIPE_BATCH, RECIPE_CHUNK_SIZE, iconHtml, eqHtml, type RawJsonTarget, type RecipesContext } from './recipes-shared';

interface BlueprintSearchEntry {
  id: string;
  bp: BlueprintJSON;
  searchBlob: string;
}

/** The Recipes section's crafting tab: blueprints, their search and the selected blueprint. */
export class CraftingRecipesPanel {
  private container!: HTMLElement;
  private selectedBlueprintId: string | null = null;
  private filterText = '';
  private cachedBpSearchKey = '';
  private cachedBpSearchIndex: BlueprintSearchEntry[] = [];
  private dynamicParams: DynamicParamsEditor | null = null;

  constructor(private readonly ctx: RecipesContext) {}

  private get store() {
    return this.ctx.store;
  }

  /** This tab's part of the host's cache key. */
  domKey(): string {
    return [this.selectedBlueprintId ?? '', this.filterText].join('|');
  }

  /** Keeps a blueprint selected while there are any. */
  ensureSelection(): void {
    if (!this.selectedBlueprintId || !this.store.entities.blueprints.has(this.selectedBlueprintId)) {
      this.selectedBlueprintId = Array.from(this.store.entities.blueprints.keys())[0] ?? null;
    }
  }

  /** Draws the tab into `host`; returns the rest of a long list to load in batches, if any. */
  render(host: HTMLElement): (() => void) | null {
    this.container = host;
    const res = this.renderCraftingTabHtml();
    host.innerHTML = res.html;
    this.bindCraftingEvents();
    return res.deferred;
  }

  /** List actions on the blueprints, like the buttons above the list (Delete still asks first). */
  entryActions(): EntryActions {
    const selected = () => Boolean(this.selectedBlueprintId && this.store.entities.blueprints.has(this.selectedBlueprintId));
    return {
      new: { enabled: () => true, run: () => this.newBlueprint() },
      delete: { enabled: selected, run: () => this.deleteBlueprint() },
    };
  }

  /** What the Raw JSON button opens on this tab. */
  rawJson(): RawJsonTarget | null {
    const id = this.selectedBlueprintId;
    if (!id) return null;
    const filePath = `Crafting/${id}.json`;
    return {
      filePath,
      value: this.store.entities.blueprints.get(id),
      apply: (parsed) => {
        this.store.entities.blueprints.set(id, parsed as BlueprintJSON);
        this.saveBlueprintChanges(id, `Raw JSON edit ${filePath}`);
        this.ctx.render();
      },
    };
  }

  private getFilteredBlueprintsCached(): Array<[string, BlueprintJSON]> {
    const bps = this.store.entities.blueprints;
    const keys = Array.from(bps.keys());
    const searchKey = `${this.ctx.storeRev}|${bps.size}|${keys[0] ?? ''}|${keys[keys.length - 1] ?? ''}`;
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
        ${iconHtml(this.store, prodName, 20)}<span class="mono" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(prodName)}</span>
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
          this.ctx.progress.complete = false;
          const skipId = extraSel?.[0] ?? null;
          this.ctx.progress.handle = runProgressiveBatches({
            items: filtered,
            startIndex: INITIAL_RECIPE_BATCH,
            chunkSize: RECIPE_CHUNK_SIZE,
            taskId: 'panel-load-recipes',
            label: 'Loading crafting blueprints',
            unitLabel: 'blueprints',
            targetId: 'mh-sec-recipes',
            onBatch: (slice) => {
              if (this.ctx.destroyed) return;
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
                if (slot) this.ctx.observeIcon(slot);
              }
            },
            onComplete: (completedAll) => {
              this.ctx.progress.handle = null;
              if (completedAll && !this.ctx.destroyed) {
                this.ctx.progress.complete = true;
                this.ctx.markRendered();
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

              ${eqHtml(this.store, selectedBp.Ingredients ?? [], selectedBp.Product)}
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
    this.ctx.render();
  }

  private deleteBlueprint(): void {
    if (!this.selectedBlueprintId || !this.store.entities.blueprints.has(this.selectedBlueprintId)) return;
    if (confirm(`Delete blueprint "${this.selectedBlueprintId}"?`)) {
      const delId = this.selectedBlueprintId!;
      const oldBp = this.store.entities.blueprints.get(delId);
      this.store.entities.blueprints.delete(delId);
      this.selectedBlueprintId = Array.from(this.store.entities.blueprints.keys())[0] ?? null;
      this.saveBlueprintChanges(delId, 'Delete Blueprint', null, oldBp ? JSON.parse(JSON.stringify(oldBp)) : null);
      this.ctx.render();
    }
  }

  private bindCraftingEvents(): void {
    // Search input
    const searchIn = this.container.querySelector('#rcp-bp-search') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.filterText = searchIn.value;
      this.ctx.render();
    });

    const entry = this.entryActions();
    this.container.querySelector('#rcp-new-bp-btn')?.addEventListener('click', () => entry.new?.run());

    // Delegated Blueprint Card Selection
    const bpListEl = this.container.querySelector('.rcp-bp-list') as HTMLElement | null;
    bpListEl?.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement | null)?.closest?.('.rcp-bp-card') as HTMLElement | null;
      if (!card) return;
      this.selectedBlueprintId = card.dataset.id ?? null;
      this.ctx.render();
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
        this.ctx.render();
      }
    });

    // Product Pick Button
    this.container.querySelector('#rcp-prod-pick-btn')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
      if (picked && bp.Product) {
        bp.Product.Item = picked;
        if (prodItemIn) prodItemIn.value = picked;
        this.saveBlueprintChanges(this.selectedBlueprintId!, 'Pick Product Item');
        this.ctx.render();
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
      this.ctx.render();
    });

    // Quick add $health
    this.container.querySelector('#rcp-quick-health')?.addEventListener('click', () => {
      bp.Ingredients = bp.Ingredients || [];
      bp.Ingredients.push({ Item: '$health', Quantity: 10 });
      this.saveBlueprintChanges(this.selectedBlueprintId!, 'Add $health Ingredient');
      this.ctx.render();
    });

    // Add Ingredient button
    this.container.querySelector('#rcp-add-ing-btn')?.addEventListener('click', () => {
      bp.Ingredients = bp.Ingredients || [];
      bp.Ingredients.push({ Item: 'iron_plate', Quantity: 1 });
      this.saveBlueprintChanges(this.selectedBlueprintId!, 'Add Ingredient');
      this.ctx.render();
    });

    // Ingredients Rows
    this.container.querySelectorAll('.rcp-ing-item').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number((input as HTMLElement).dataset.idx);
        const val = (input as HTMLInputElement).value.trim();
        if (bp.Ingredients?.[idx] && val) {
          bp.Ingredients[idx].Item = val;
          this.saveBlueprintChanges(this.selectedBlueprintId!, 'Update Ingredient Item');
          this.ctx.render();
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
          this.ctx.render();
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
          this.ctx.render();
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
}
