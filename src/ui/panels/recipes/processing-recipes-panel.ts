// The Recipes section's processing tab, split out of recipes-panel.ts (one panel per list).

import { escapeHtml } from '../../../core/syntax-highlight';
import type { MachineRecipeCatalog, ProcessingRecipe } from '../../../core/recipes';
import type { EntryActions } from '../../mod/mod-state';
import { DynamicParamsEditor } from '../../components/dynamic-params';
import { ItemPickerModal } from '../../components/item-picker-modal';
import { runProgressiveBatches } from '../../components/progress-bar';
import { INITIAL_RECIPE_BATCH, RECIPE_CHUNK_SIZE, iconHtml, eqHtml, type RawJsonTarget, type RecipesContext } from './recipes-shared';

/** The Recipes section's processing tab: each machine's recipes, filtered by machine and text. */
export class ProcessingRecipesPanel {
  private container!: HTMLElement;
  private selectedMachineType: string = 'furnace';
  private selectedMachineRecipeIndex = 0;
  private procFilterType = 'all';
  private procFilterText = '';
  private dynamicParams: DynamicParamsEditor | null = null;

  constructor(private readonly ctx: RecipesContext) {}

  private get store() {
    return this.ctx.store;
  }

  /** This tab's part of the host's cache key. */
  domKey(): string {
    return [this.selectedMachineType, this.selectedMachineRecipeIndex, this.procFilterType, this.procFilterText].join('|');
  }

  /** Keeps an existing machine selected. */
  ensureSelection(): void {
    if (!this.store.entities.machineRecipes.has(this.selectedMachineType)) {
      this.selectedMachineType = Array.from(this.store.entities.machineRecipes.keys())[0] ?? 'furnace';
    }
  }

  /** Draws the tab into `host`; returns the rest of a long list to load in batches, if any. */
  render(host: HTMLElement): (() => void) | null {
    this.container = host;
    const res = this.renderProcessingTabHtml();
    host.innerHTML = res.html;
    this.bindProcessingEvents();
    return res.deferred;
  }

  /** List actions on the processing recipes, like the buttons above the list (Delete still asks first). */
  entryActions(): EntryActions {
    const selected = () =>
      Boolean(this.store.entities.machineRecipes.get(this.selectedMachineType)?.Recipes[this.selectedMachineRecipeIndex]);
    return {
      new: { enabled: () => this.store.entities.machineRecipes.size > 0, run: () => this.newMachineRecipe() },
      duplicate: { enabled: selected, run: () => this.duplicateMachineRecipe() },
      delete: { enabled: selected, run: () => this.deleteMachineRecipe() },
    };
  }

  /** What the Raw JSON button opens on this tab. */
  rawJson(): RawJsonTarget | null {
    const type = this.selectedMachineType;
    const filePath = `Recipes/${type}.json`;
    return {
      filePath,
      value: this.store.entities.machineRecipes.get(type),
      apply: (parsed) => {
        this.store.entities.machineRecipes.set(type, parsed as MachineRecipeCatalog);
        this.saveMachineChanges(type, `Raw JSON edit ${filePath}`);
        this.ctx.render();
      },
    };
  }

  private renderProcCardHtml(entry: { type: string; idx: number; r: ProcessingRecipe }): string {
    const { type, idx, r } = entry;
    const isSel = type === this.selectedMachineType && idx === this.selectedMachineRecipeIndex;
    return `
      <div class="rcp-proc-card dcc-outliner-row ${isSel ? 'sel' : ''}" data-type="${escapeHtml(type)}" data-idx="${idx}" style="height:auto;min-height:24px;padding:3px 8px;cursor:pointer;display:flex;align-items:center;gap:6px;${isSel ? 'background:var(--sel);' : ''}">
        ${iconHtml(this.store, r.Product?.Item ?? '', 18)}<span class="mono" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">[${escapeHtml(type)}] ${escapeHtml(r.Ingredient?.Item ?? '?')} -&gt; ${escapeHtml(r.Product?.Item ?? '?')}</span>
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
          this.ctx.progress.complete = false;
          this.ctx.progress.handle = runProgressiveBatches({
            items: flat,
            startIndex: INITIAL_RECIPE_BATCH,
            chunkSize: RECIPE_CHUNK_SIZE,
            taskId: 'panel-load-recipes-proc',
            label: 'Loading machine recipes',
            unitLabel: 'recipes',
            targetId: 'mh-sec-recipes',
            onBatch: (slice) => {
              if (this.ctx.destroyed) return;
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
        ${selectedRecipe ? `<div class="mono" style="color:var(--dim);font-size:11px;padding:2px 8px;">Recipes/${escapeHtml(this.selectedMachineType)}.json</div>${eqHtml(this.store, selectedRecipe.Ingredient ? [selectedRecipe.Ingredient] : [], selectedRecipe.Product, selectedRecipe.DurationSec)}` : ''}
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
      this.ctx.render();
    }
  }

  private duplicateMachineRecipe(): void {
    const cat = this.store.entities.machineRecipes.get(this.selectedMachineType);
    const r = cat?.Recipes[this.selectedMachineRecipeIndex];
    if (!cat || !r) return;
    cat.Recipes.unshift(JSON.parse(JSON.stringify(r)));
    this.selectedMachineRecipeIndex = 0;
    this.saveMachineChanges(this.selectedMachineType, 'Duplicate Recipe');
    this.ctx.render();
  }

  private deleteMachineRecipe(): void {
    const catalog = this.store.entities.machineRecipes.get(this.selectedMachineType);
    if (!catalog?.Recipes[this.selectedMachineRecipeIndex]) return;
    if (confirm('Delete this processing recipe?')) {
      catalog.Recipes.splice(this.selectedMachineRecipeIndex, 1);
      this.selectedMachineRecipeIndex = Math.max(0, catalog.Recipes.length - 1);
      this.saveMachineChanges(this.selectedMachineType, `Delete Recipe from ${this.selectedMachineType}`);
      this.ctx.render();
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
      this.ctx.render();
    });
    const procSearch = this.container.querySelector('#rcp-proc-search') as HTMLInputElement | null;
    procSearch?.addEventListener('input', () => {
      this.procFilterText = procSearch.value;
      this.ctx.render();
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
            this.ctx.render();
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
      this.ctx.render();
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
        this.ctx.render();
      }
    });

    // Input Ingredient Pick
    this.container.querySelector('#rcp-proc-ing-pick')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
      if (picked && recipe.Ingredient) {
        recipe.Ingredient.Item = picked;
        if (ingItemIn) ingItemIn.value = picked;
        this.saveMachineChanges(this.selectedMachineType, 'Pick Recipe Ingredient');
        this.ctx.render();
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
        this.ctx.render();
      }
    });

    // Output Product Pick
    this.container.querySelector('#rcp-proc-prod-pick')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
      if (picked && recipe.Product) {
        recipe.Product.Item = picked;
        if (prodItemIn) prodItemIn.value = picked;
        this.saveMachineChanges(this.selectedMachineType, 'Pick Recipe Product');
        this.ctx.render();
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
}
