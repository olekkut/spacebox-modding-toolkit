// The Recipes section's categories tab, split out of recipes-panel.ts (one panel per list).

import { escapeHtml } from '../../../core/syntax-highlight';
import type { CraftingCategories } from '../../../core/recipes';
import type { EntryActions } from '../../mod/mod-state';
import { iconHtml, type RawJsonTarget, type RecipesContext } from './recipes-shared';

/** The Recipes section's categories tab: the crafting categories and their layout. */
export class RecipeCategoriesPanel {
  private container!: HTMLElement;
  private selectedCategoryId: string | null = null;
  private activeCategoryGroupPreview: string = 'Blocks';

  constructor(private readonly ctx: RecipesContext) {}

  private get store() {
    return this.ctx.store;
  }

  /** This tab's part of the host's cache key. */
  domKey(): string {
    return this.selectedCategoryId ?? '';
  }

  /** Keeps a category selected while there are any. */
  ensureSelection(): void {
    const cats = this.store.entities.categories?.Categories ?? [];
    if (cats.length > 0 && (!this.selectedCategoryId || !cats.some((c) => c.Id === this.selectedCategoryId))) {
      this.selectedCategoryId = cats[0]?.Id ?? null;
    }
  }

  /** Draws the tab into `host`; returns the rest of a long list to load in batches, if any. */
  render(host: HTMLElement): (() => void) | null {
    this.container = host;
    host.innerHTML = this.renderCategoriesTabHtml();
    this.bindCategoriesEvents();
    return null;
  }

  /** List actions on the categories, like the buttons above the list (Delete still asks first). */
  entryActions(): EntryActions {
    const selected = () => Boolean(this.store.entities.categories?.Categories.some((c) => c.Id === this.selectedCategoryId));
    return {
      new: { enabled: () => Boolean(this.store.entities.categories?.Categories), run: () => this.newCategory() },
      delete: { enabled: selected, run: () => this.deleteCategory() },
    };
  }

  /** What the Raw JSON button opens on this tab. */
  rawJson(): RawJsonTarget | null {
    const filePath = 'Crafting/categories.json';
    return {
      filePath,
      value: this.store.entities.categories,
      apply: (parsed) => {
        this.store.entities.categories = parsed as CraftingCategories;
        this.saveCategoryChanges(`Raw JSON edit ${filePath}`);
        this.ctx.render();
      },
    };
  }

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
                  ${iconHtml(this.store, c.Icon || '', 18)}<span style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(c.Name || c.Id)} (${escapeHtml(c.Id)})</span>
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
                  <span>${escapeHtml(c.Name || c.Id)}</span><span style="align-self:flex-end;">${iconHtml(this.store, c.Icon || '', 32)}</span></div>`;
              })
              .join('')}
          </div>`,
          )
          .join('')}
        ${
          selectedCat
            ? `<div style="padding:6px 8px 2px;color:var(--dim);font-size:11px;">${escapeHtml(craftable.length)} craftable items in this category (last loaded state):</div>
               <div style="display:flex;flex-wrap:wrap;gap:4px;padding:2px 8px 6px;">${craftable.map((id) => `<span title="${escapeHtml(id)}">${iconHtml(this.store, id, 24)}</span>`).join('')}</div>`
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
      this.ctx.render();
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
        this.ctx.render();
      }
    }
  }

  private bindCategoriesEvents(): void {
    // Group Preview buttons
    this.container.querySelectorAll('.rcp-grp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeCategoryGroupPreview = (btn as HTMLElement).dataset.group || 'Blocks';
        this.ctx.render();
      });
    });

    const entry = this.entryActions();
    this.container.querySelector('#rcp-new-cat-btn')?.addEventListener('click', () => entry.new?.run());

    // Category Card click
    this.container.querySelectorAll('.rcp-cat-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.selectedCategoryId = (card as HTMLElement).dataset.id ?? null;
        this.ctx.render();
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
        this.ctx.render();
      }
    });

    // Name change
    const nameIn = this.container.querySelector('#rcp-cat-name') as HTMLInputElement | null;
    nameIn?.addEventListener('change', () => {
      cat.Name = nameIn.value.trim();
      this.saveCategoryChanges('Update Category Name');
      this.ctx.render();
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
      this.ctx.render();
    });

    // Row change (Strictly 1 or 2)
    const rowSel = this.container.querySelector('#rcp-cat-row') as HTMLSelectElement | null;
    rowSel?.addEventListener('change', () => {
      const val = Number(rowSel.value);
      cat.Row = val === 2 ? 2 : 1;
      this.saveCategoryChanges('Update Category Row');
      this.ctx.render();
    });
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
}
