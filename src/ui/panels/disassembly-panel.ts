// DisassemblyPanel: Disassembly Configuration & Item Return Rules Editor.
// Milestone 3 — Feature 11.

import type { DisassemblyConfig, DisassemblyItemJSON, DisassemblyProductJSON, CalculatedDisassemblyReturn } from '../../core/disassembly';
import { calculateDisassemblyReturn } from '../../core/disassembly';
import { escapeHtml } from '../../core/syntax-highlight';
import { bindStopClick } from '../components/stop-click';
import { linkPropLabels } from '../components/prop-labels';
import { StudioStore } from '../studio-store';
import type { ListActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import { installFieldTooltips } from '../components/field-help-tooltip';

export type DisassemblySubtab = 'items' | 'defaults';

export class DisassemblyPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private cb: ModHubCallbacks;

  private currentSubtab: DisassemblySubtab = 'items';
  private selectedItemIndex = 0;
  private searchQuery = '';

  private dynamicParams: DynamicParamsEditor | null = null;
  private unsub: (() => void) | null = null;
  private mounted = false;
  private lastSavedConfig: DisassemblyConfig | null = null;

  constructor(container: HTMLElement, store: StudioStore, cb: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.cb = cb;
  }

  mount(container?: HTMLElement): void {
    if (container) {
      this.container = container;
    }
    this.ensureInitialData();

    if (!this.mounted) {
      this.unsub = this.store.subscribe((kind) => {
        if (kind === 'disassembly' || kind === 'workspace' || kind === 'recipe') {
          if (this.store.entities.disassemblyConfig) {
            this.lastSavedConfig = JSON.parse(JSON.stringify(this.store.entities.disassemblyConfig));
          } else {
            this.lastSavedConfig = null;
          }
          this.render();
        }
      });
      this.mounted = true;
    }
    this.render();
  }

  unmount(): void {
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

  setSubtab(tab: DisassemblySubtab): void {
    this.currentSubtab = tab;
    this.render();
  }

  getSubtab(): DisassemblySubtab {
    return this.currentSubtab;
  }

  ensureInitialData(): void {
    if (!this.store.entities.disassemblyConfig) {
      this.store.entities.disassemblyConfig = {
        DefaultReturnPercent: 50,
        DefaultDurationSec: 10,
        Items: [
          {
            Item: 'hull_iron',
            ReturnPercent: 50,
            DurationSec: 10,
            InputQuantity: 1,
          },
        ],
      };
    }

    const cfg = this.store.entities.disassemblyConfig;
    cfg.DefaultReturnPercent = typeof cfg.DefaultReturnPercent === 'number' ? cfg.DefaultReturnPercent : 50;
    cfg.DefaultDurationSec = typeof cfg.DefaultDurationSec === 'number' ? cfg.DefaultDurationSec : 10;
    if (!Array.isArray(cfg.Items)) {
      cfg.Items = [];
    }

    if (this.store.entities.disassemblyItems.size === 0 && cfg.Items.length > 0) {
      for (const item of cfg.Items) {
        if (item && item.Item) {
          this.store.entities.disassemblyItems.set(item.Item, item);
        }
      }
    }

    if (this.selectedItemIndex >= cfg.Items.length) {
      this.selectedItemIndex = Math.max(0, cfg.Items.length - 1);
    }

    if (!this.lastSavedConfig) {
      this.lastSavedConfig = JSON.parse(JSON.stringify(cfg));
    }
    this.store.seedMissingEntityBaselines();
  }

  render(): void {
    this.ensureInitialData();
    const cfg = this.store.entities.disassemblyConfig!;
    const items = cfg.Items ?? [];

    this.container.innerHTML = `
      <div class="disassembly-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);">
        <!-- Topbar Navigation -->
        <div class="dis-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div class="dis-subtabs" style="display:flex;gap:4px;">
            <button type="button" id="dis-subtab-items" class="${this.currentSubtab === 'items' ? 'active' : ''}" style="padding:3px 10px;border-radius:2px;border:1px solid ${this.currentSubtab === 'items' ? 'var(--accent)' : 'var(--line2)'};cursor:pointer;background:${this.currentSubtab === 'items' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);font-weight:600;font-size:11px;">Items (${escapeHtml(items.length)})</button>
            <button type="button" id="dis-subtab-defaults" class="${this.currentSubtab === 'defaults' ? 'active' : ''}" style="padding:3px 10px;border-radius:2px;border:1px solid ${this.currentSubtab === 'defaults' ? 'var(--accent)' : 'var(--line2)'};cursor:pointer;background:${this.currentSubtab === 'defaults' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);font-weight:600;font-size:11px;">Defaults</button>
          </div>
          <div style="display:flex;gap:4px;">
            <button type="button" id="dis-raw-json-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">{ } Raw JSON</button>
          </div>
        </div>

        <!-- Stage Body -->
        <div class="dis-stage" style="flex:1;overflow:hidden;display:flex;">
          ${this.currentSubtab === 'items' ? this.renderItemsTab(cfg) : this.renderDefaultsTab(cfg)}
        </div>
      </div>
    `;

    this.bindEvents(cfg);
    installFieldTooltips(
      this.container,
      () => this.store.fieldSchema,
      this.currentSubtab === 'defaults' ? 'DisassemblyJSON' : 'DisassemblyItemJSON',
    );
  }

  private renderItemsTab(cfg: DisassemblyConfig): string {
    const items = cfg.Items ?? [];
    const query = this.searchQuery.trim().toLowerCase();
    const filtered = items.filter((it) => !query || it.Item.toLowerCase().includes(query));

    const selectedItem = items[this.selectedItemIndex] ?? null;

    // Calculate real-time live preview return
    let preview: CalculatedDisassemblyReturn | null = null;
    if (selectedItem) {
      preview = calculateDisassemblyReturn(selectedItem.Item, cfg, (id) => {
        return this.store.entities.blueprints.get(id) ?? null;
      });
    }

    return `
      <!-- Left Column: Items List -->
      <div class="dis-left-col dcc-pane" style="width:300px;border-right:1px solid var(--line);display:flex;flex-direction:column;background:var(--panel);">
        <div class="dcc-pane-hdr">
          <span>Disassembly Rules (${escapeHtml(filtered.length)})</span>
          <button type="button" id="dis-add-item-btn" class="rb-hook" style="padding:1px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-weight:600;font-size:10px;cursor:pointer;">+ New</button>
        </div>
        <div style="padding:4px 6px;border-bottom:1px solid var(--line);display:flex;gap:4px;">
          <input type="text" id="dis-search-in" placeholder="Filter disassembly items..." value="${escapeHtml(this.searchQuery)}" style="flex:1;padding:3px 6px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;" />
        </div>
        <div class="dis-items-list" style="flex:1;overflow-y:auto;padding:4px;display:flex;flex-direction:column;gap:2px;">
          ${
            filtered.length === 0
              ? `<div style="padding:16px;text-align:center;color:var(--dim);font-size:11px;">No disassembly rules match filter</div>`
              : filtered
                  .map((it) => {
                    const realIndex = items.indexOf(it);
                    const isSelected = realIndex === this.selectedItemIndex;
                    return `
                      <div class="dis-item-card ${isSelected ? 'active' : ''}" data-index="${realIndex}" style="padding:5px 8px;border-radius:2px;background:${isSelected ? 'var(--sel)' : 'var(--bg)'};border:1px solid ${isSelected ? 'var(--accent)' : 'var(--line)'};cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
                        <div style="overflow:hidden;flex:1;margin-right:6px;">
                          <div style="font-size:11px;color:var(--text);font-family:var(--mono);text-overflow:ellipsis;overflow:hidden;white-space:nowrap;display:flex;align-items:center;gap:6px;">${this.iconHtml(it.Item, 18)}<span>${escapeHtml(it.Item)}</span></div>
                          <div style="font-size:10px;color:${it.Disabled ? 'var(--bad)' : 'var(--dim)'};margin-top:2px;">
                            ${it.Disabled ? 'Disabled' : `${escapeHtml(it.ReturnPercent ?? cfg.DefaultReturnPercent ?? 50)}% return, ${escapeHtml(it.DurationSec ?? cfg.DefaultDurationSec ?? 10)}s`}
                          </div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>

      <!-- Right Column: Item Inspector -->
      <div class="dis-right-col dcc-pane" style="flex:1;overflow-y:auto;background:var(--panel);display:flex;flex-direction:column;">
        <div class="dcc-pane-hdr"><span>Disassembly Rule Inspector</span></div>
        ${
          !selectedItem
            ? `<div style="padding:32px;text-align:center;color:var(--dim);font-size:11px;">No item selected. Select or create a disassembly rule.</div>`
            : `
              <div class="dis-toolbar" style="display:flex;gap:4px;padding:4px 8px;">
                <button type="button" class="dis-dup-btn dcc-icon-btn" data-index="${escapeHtml(this.selectedItemIndex)}">Duplicate</button>
                <button type="button" class="dis-delete-btn dcc-icon-btn btn-danger" data-index="${escapeHtml(this.selectedItemIndex)}">Delete</button>
                <button type="button" class="dis-move-up-btn dcc-icon-btn" data-index="${escapeHtml(this.selectedItemIndex)}" ${this.selectedItemIndex <= 0 ? 'disabled' : ''}>Move up</button>
                <button type="button" class="dis-move-down-btn dcc-icon-btn" data-index="${escapeHtml(this.selectedItemIndex)}" ${this.selectedItemIndex >= items.length - 1 ? 'disabled' : ''}>Move down</button>
              </div>
              ${this.eqBarHtml(selectedItem, cfg)}
              <div class="dcc-sec">
                <div class="dcc-sec-hdr">
                  <span class="chev">▾</span>
                  <span>Disassembly Override: <code style="color:var(--accent);font-family:var(--mono);">${escapeHtml(selectedItem.Item)}</code></span>
                </div>
                <div class="dcc-sec-body">
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Disabled</label>
                    <div class="dcc-prop-val"><input type="checkbox" id="dis-item-disabled-cb" ${selectedItem.Disabled ? 'checked' : ''} /></div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Item ID</label>
                    <div class="dcc-prop-val" style="display:flex;gap:4px;">
                      <input type="text" id="dis-item-id-in" value="${escapeHtml(selectedItem.Item)}" style="flex:1;font-family:var(--mono);" />
                      <button type="button" id="dis-item-pick-btn" style="padding:2px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:10px;">Browse...</button>
                    </div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Input Quantity</label>
                    <div class="dcc-prop-val"><input type="number" id="dis-item-quantity-in" min="1" max="255" value="${escapeHtml(selectedItem.InputQuantity ?? 1)}" /></div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Return Percent</label>
                    <div class="dcc-prop-val"><input type="number" id="dis-item-return-in" min="0" max="100" placeholder="Default: ${escapeHtml(cfg.DefaultReturnPercent ?? 50)}%" value="${escapeHtml(selectedItem.ReturnPercent)}" /></div>
                  </div>
                  <div class="dcc-prop-row">
                    <label class="dcc-prop-label">Duration (Sec)</label>
                    <div class="dcc-prop-val"><input type="number" id="dis-item-duration-in" min="0.1" step="0.5" placeholder="Default: ${escapeHtml(cfg.DefaultDurationSec ?? 10)}s" value="${escapeHtml(selectedItem.DurationSec)}" /></div>
                  </div>
                </div>
              </div>

              <!-- Explicit Products Table Override -->
              <div class="dcc-sec">
                <div class="dcc-sec-hdr">
                  <span class="chev">▾</span>
                  <span>Explicit Return Products Override</span>
                  <button type="button" id="dis-add-product-btn" style="margin-left:auto;padding:1px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;cursor:pointer;font-weight:600;" data-stop-click>+ Add Product</button>
                </div>
                <div class="dcc-sec-body" style="padding:6px 8px;">
                  ${
                    !selectedItem.Products || selectedItem.Products.length === 0
                      ? `<div style="padding:8px;background:var(--bg);border-radius:2px;color:var(--dim);font-size:11px;text-align:center;">No explicit products defined. Automatic return derived from source crafting blueprint ingredients.</div>`
                      : `
                        <div style="display:flex;flex-direction:column;gap:4px;">
                          ${selectedItem.Products.map(
                            (p, pIdx) => `
                            <div class="dis-product-row" data-pindex="${pIdx}" style="display:flex;gap:4px;align-items:center;background:var(--bg);padding:4px 6px;border-radius:2px;border:1px solid var(--line);">
                              <input type="text" class="dis-prod-item-in" data-pindex="${pIdx}" value="${escapeHtml(p.Item)}" style="flex:2;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                              <button type="button" class="dis-prod-pick-btn" data-pindex="${pIdx}" style="padding:2px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:10px;">Pick</button>
                              <input type="number" class="dis-prod-qty-in" data-pindex="${pIdx}" min="1" max="255" value="${escapeHtml(p.Quantity)}" style="width:65px;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                              <button type="button" class="dis-prod-del-btn btn-danger" data-pindex="${pIdx}" style="padding:2px 6px;font-size:10px;">✕</button>
                            </div>
                          `
                          ).join('')}
                        </div>
                      `
                  }
                </div>
              </div>

              <!-- Real-Time Live Return Preview Box -->
              <div class="dcc-sec">
                <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Real-Time Calculated Disassembly Return</span></div>
                <div id="dis-return-preview-box" class="dcc-sec-body" style="padding:8px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                    <span style="font-weight:600;font-size:11px;color:${preview?.disabled ? 'var(--bad)' : 'var(--accent)'};">
                      ${preview?.disabled ? '[!] Disassembly Inactive / Disabled' : 'Real-Time Calculated Disassembly Return'}
                    </span>
                    <span style="font-size:10px;color:var(--dim);font-family:var(--mono);">
                      ${preview ? `${escapeHtml(preview.returnPercent)}% yield, ${escapeHtml(preview.durationSec)}s cycle` : ''}
                    </span>
                  </div>

                  ${
                    !preview || preview.disabled
                      ? `<div style="font-size:11px;color:var(--bad);">This item cannot be disassembled: it is explicitly disabled or its ingredients round down to 0 return (virtual items like $health and $power are excluded).</div>`
                      : `
                        <div style="font-size:11px;color:var(--dim);margin-bottom:6px;">
                          Disassembling <strong>${escapeHtml(preview.inputQuantity)}x ${escapeHtml(selectedItem.Item)}</strong> yields:
                        </div>
                        <div style="display:flex;flex-wrap:wrap;gap:6px;">
                          ${preview.products
                            .map(
                              (pr) => `
                              <div style="display:flex;align-items:center;gap:4px;background:var(--bg);padding:3px 8px;border-radius:2px;border:1px solid var(--line2);font-size:11px;font-family:var(--mono);">
                                <span style="color:var(--accent);font-weight:600;">${escapeHtml(pr.Quantity)}x</span>
                                <span style="color:var(--text);">${escapeHtml(pr.Item)}</span>
                              </div>
                            `
                            )
                            .join('')}
                        </div>
                      `
                  }
                </div>
              </div>

              <!-- Dynamic / Custom Parameters -->
              <div id="dis-dynamic-container"></div>
            `
        }
      </div>
    `;
  }

  private renderDefaultsTab(cfg: DisassemblyConfig): string {
    return `
      <div class="dis-defaults-wrap dcc-pane" style="flex:1;overflow-y:auto;background:var(--panel);">
        <div class="dcc-pane-hdr"><span>Global Disassembly Parameters (disassembly.json)</span></div>
        <div class="dcc-sec">
          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Default Return & Cycle Settings</span></div>
          <div class="dcc-sec-body">
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Default Return %</label>
              <div class="dcc-prop-val" style="display:flex;align-items:center;gap:6px;">
                <input type="range" id="dis-default-return-range" min="0" max="100" value="${escapeHtml(cfg.DefaultReturnPercent ?? 50)}" style="flex:1;" />
                <input type="number" id="dis-default-return-in" min="0" max="100" value="${escapeHtml(cfg.DefaultReturnPercent ?? 50)}" style="width:70px;" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Default Duration (s)</label>
              <div class="dcc-prop-val">
                <input type="number" id="dis-default-duration-in" min="0.1" step="0.5" value="${escapeHtml(cfg.DefaultDurationSec ?? 10)}" />
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindEvents(cfg: DisassemblyConfig): void {
    bindStopClick(this.container);
    linkPropLabels(this.container);
    // Navigation Subtabs
    this.container.querySelector('#dis-subtab-items')?.addEventListener('click', () => {
      this.setSubtab('items');
    });
    this.container.querySelector('#dis-subtab-defaults')?.addEventListener('click', () => {
      this.setSubtab('defaults');
    });

    // Raw JSON button
    this.container.querySelector('#dis-raw-json-btn')?.addEventListener('click', () => {
      this.openRawJson();
    });

    if (this.currentSubtab === 'items') {
      this.bindItemsEvents(cfg);
    } else {
      this.bindDefaultsEvents(cfg);
    }
  }

  private rules(): DisassemblyItemJSON[] {
    return this.store.entities.disassemblyConfig?.Items ?? [];
  }

  /** List actions for the ribbon and the command search; they act on the selected rule, like its row buttons. */
  entryActions(): Required<ListActions> {
    const at = (offset: number) => {
      const i = this.selectedItemIndex + offset;
      return i >= 0 && i < this.rules().length;
    };
    return {
      new: { enabled: () => Boolean(this.store.entities.disassemblyConfig), run: () => this.newRule() },
      duplicate: { enabled: () => at(0), run: () => this.duplicateRule(this.selectedItemIndex) },
      delete: { enabled: () => at(0), run: () => this.deleteRule(this.selectedItemIndex) },
      moveUp: { enabled: () => at(0) && at(-1), run: () => this.moveRule(this.selectedItemIndex, -1) },
      moveDown: { enabled: () => at(0) && at(1), run: () => this.moveRule(this.selectedItemIndex, 1) },
    };
  }

  private newRule(): void {
    const cfg = this.store.entities.disassemblyConfig;
    if (!cfg) return;
    const items = (cfg.Items ??= []);
    const baseId = 'new_item';
    let counter = 1;
    while (items.some((it) => it.Item === `${baseId}_${counter}`)) {
      counter++;
    }
    items.push({
      Item: `${baseId}_${counter}`,
      ReturnPercent: cfg.DefaultReturnPercent ?? 50,
      DurationSec: cfg.DefaultDurationSec ?? 10,
      InputQuantity: 1,
    });
    this.selectedItemIndex = items.length - 1;
    this.saveChanges('Create Disassembly Item Rule');
    this.render();
  }

  private moveRule(idx: number, delta: -1 | 1): void {
    const items = this.rules();
    const to = idx + delta;
    if (isNaN(idx) || idx < 0 || idx >= items.length || to < 0 || to >= items.length) return;
    const temp = items[idx]!;
    items[idx] = items[to]!;
    items[to] = temp;
    this.selectedItemIndex = to;
    this.saveChanges(delta < 0 ? 'Move Disassembly Item Up' : 'Move Disassembly Item Down');
    this.render();
  }

  private duplicateRule(idx: number): void {
    const items = this.rules();
    if (isNaN(idx) || idx < 0 || idx >= items.length) return;
    const clone: DisassemblyItemJSON = JSON.parse(JSON.stringify(items[idx]!));
    clone.Item = `${clone.Item}_copy`;
    items.splice(idx + 1, 0, clone);
    this.selectedItemIndex = idx + 1;
    this.saveChanges('Duplicate Disassembly Item Rule');
    this.render();
  }

  private deleteRule(idx: number): void {
    const items = this.rules();
    if (isNaN(idx) || idx < 0 || idx >= items.length) return;
    const [removed] = items.splice(idx, 1);
    if (removed) {
      this.store.entities.disassemblyItems.delete(removed.Item);
    }
    if (this.selectedItemIndex >= items.length) {
      this.selectedItemIndex = Math.max(0, items.length - 1);
    }
    this.saveChanges('Delete Disassembly Item Rule');
    this.render();
  }

  private bindItemsEvents(cfg: DisassemblyConfig): void {
    const items = cfg.Items ?? [];

    // Search input
    const searchIn = this.container.querySelector('#dis-search-in') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.searchQuery = searchIn.value;
      this.render();
    });

    const entry = this.entryActions();
    this.container.querySelector('#dis-add-item-btn')?.addEventListener('click', () => entry.new.run());

    // Item card clicks
    this.container.querySelectorAll<HTMLElement>('.dis-item-card').forEach((card) => {
      card.addEventListener('click', () => {
        const idx = Number(card.dataset.index);
        if (!isNaN(idx) && idx >= 0 && idx < items.length) {
          this.selectedItemIndex = idx;
          this.render();
        }
      });
    });

    // Row buttons act on their own row.
    const rowIndex = (btn: HTMLElement): number => Number(btn.dataset.index);
    this.container.querySelectorAll<HTMLElement>('.dis-move-up-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.moveRule(rowIndex(btn), -1));
    });
    this.container.querySelectorAll<HTMLElement>('.dis-move-down-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.moveRule(rowIndex(btn), 1));
    });
    this.container.querySelectorAll<HTMLElement>('.dis-dup-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.duplicateRule(rowIndex(btn)));
    });
    this.container.querySelectorAll<HTMLElement>('.dis-delete-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.deleteRule(rowIndex(btn)));
    });

    const selectedItem = items[this.selectedItemIndex];
    if (!selectedItem) return;

    // Disabled checkbox
    const disabledCb = this.container.querySelector('#dis-item-disabled-cb') as HTMLInputElement | null;
    disabledCb?.addEventListener('change', () => {
      selectedItem.Disabled = disabledCb.checked;
      this.saveChanges('Toggle Disassembly Disabled');
      this.render();
    });

    // Item ID input
    const itemIdIn = this.container.querySelector('#dis-item-id-in') as HTMLInputElement | null;
    itemIdIn?.addEventListener('change', () => {
      const val = itemIdIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (val && val !== selectedItem.Item) {
        this.store.entities.disassemblyItems.delete(selectedItem.Item);
        selectedItem.Item = val;
        this.store.entities.disassemblyItems.set(val, selectedItem);
        this.saveChanges('Rename Disassembly Item ID');
        this.render();
      }
    });

    // Item Pick button
    this.container.querySelector('#dis-item-pick-btn')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
      if (picked && picked !== selectedItem.Item) {
        this.store.entities.disassemblyItems.delete(selectedItem.Item);
        selectedItem.Item = picked;
        this.store.entities.disassemblyItems.set(picked, selectedItem);
        this.saveChanges('Pick Disassembly Item');
        this.render();
      }
    });

    // Input Quantity
    const qtyIn = this.container.querySelector('#dis-item-quantity-in') as HTMLInputElement | null;
    qtyIn?.addEventListener('change', () => {
      const val = Math.min(255, Math.max(1, Math.round(Number(qtyIn.value || 1))));
      selectedItem.InputQuantity = val;
      qtyIn.value = String(val);
      this.saveChanges('Update Disassembly Input Quantity');
      this.render();
    });

    // Return Percent input
    const returnIn = this.container.querySelector('#dis-item-return-in') as HTMLInputElement | null;
    returnIn?.addEventListener('change', () => {
      const raw = returnIn.value.trim();
      if (raw === '') {
        delete selectedItem.ReturnPercent;
      } else {
        selectedItem.ReturnPercent = Math.min(100, Math.max(0, Math.round(Number(raw))));
      }
      this.saveChanges('Update Disassembly Return Percent');
      this.render();
    });

    // Duration Sec input
    const durationIn = this.container.querySelector('#dis-item-duration-in') as HTMLInputElement | null;
    durationIn?.addEventListener('change', () => {
      const raw = durationIn.value.trim();
      if (raw === '') {
        delete selectedItem.DurationSec;
      } else {
        selectedItem.DurationSec = Math.max(0.1, Math.round(Number(raw) * 10) / 10);
      }
      this.saveChanges('Update Disassembly Duration');
      this.render();
    });

    // Add Product button
    this.container.querySelector('#dis-add-product-btn')?.addEventListener('click', () => {
      if (!selectedItem.Products) {
        selectedItem.Products = [];
      }
      selectedItem.Products.push({ Item: 'iron_scrap', Quantity: 1 });
      this.saveChanges('Add Disassembly Return Product');
      this.render();
    });

    // Product rows events
    this.container.querySelectorAll<HTMLInputElement>('.dis-prod-item-in').forEach((input) => {
      input.addEventListener('change', () => {
        const pIdx = Number(input.dataset.pindex);
        if (selectedItem.Products && pIdx >= 0 && pIdx < selectedItem.Products.length) {
          selectedItem.Products[pIdx]!.Item = input.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
          this.saveChanges('Update Product Item');
          this.render();
        }
      });
    });

    this.container.querySelectorAll<HTMLElement>('.dis-prod-pick-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pIdx = Number(btn.dataset.pindex);
        if (selectedItem.Products && pIdx >= 0 && pIdx < selectedItem.Products.length) {
          const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
          if (picked) {
            selectedItem.Products[pIdx]!.Item = picked;
            this.saveChanges('Pick Product Item');
            this.render();
          }
        }
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.dis-prod-qty-in').forEach((input) => {
      input.addEventListener('change', () => {
        const pIdx = Number(input.dataset.pindex);
        if (selectedItem.Products && pIdx >= 0 && pIdx < selectedItem.Products.length) {
          selectedItem.Products[pIdx]!.Quantity = Math.min(255, Math.max(1, Math.round(Number(input.value || 1))));
          this.saveChanges('Update Product Qty');
          this.render();
        }
      });
    });

    this.container.querySelectorAll<HTMLElement>('.dis-prod-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pIdx = Number(btn.dataset.pindex);
        if (selectedItem.Products && pIdx >= 0 && pIdx < selectedItem.Products.length) {
          selectedItem.Products.splice(pIdx, 1);
          if (selectedItem.Products.length === 0) {
            delete selectedItem.Products;
          }
          this.saveChanges('Delete Return Product');
          this.render();
        }
      });
    });

    // Dynamic Params Editor
    const dynContainer = this.container.querySelector('#dis-dynamic-container') as HTMLElement | null;
    if (dynContainer) {
      this.dynamicParams = new DynamicParamsEditor({
        container: dynContainer,
        title: 'Custom Disassembly Rule Parameters',
        target: selectedItem as Record<string, unknown>,
        excludeKeys: ['Item', 'Disabled', 'ReturnPercent', 'DurationSec', 'InputQuantity', 'Products'],
        onChange: () => {
          this.saveChanges('Update Custom Disassembly Rule Parameters');
        },
      });
      this.dynamicParams.mount();
    }
  }

  private iconHtml(id: string, size = 20): string {
    const url = id ? this.store.getIconUrl(id) : '';
    return url
      ? `<img src="${escapeHtml(url)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;image-rendering:pixelated;flex-shrink:0;" />`
      : `<span style="display:inline-block;width:${size}px;height:${size}px;background:var(--panel3);border:1px solid var(--line2);flex-shrink:0;"></span>`;
  }

  /** [icon] xN -> [icon] xM ... Ts (last loaded state): what disassembling this item returns. */
  private eqBarHtml(it: DisassemblyItemJSON, cfg: DisassemblyConfig): string {
    const part = (id: string, qty: number) =>
      `<span style="display:inline-flex;align-items:center;gap:4px;">${this.iconHtml(id, 28)}<span class="mono" style="color:var(--dim);">x${escapeHtml(qty)}</span></span>`;
    const out = (it.Products ?? []).map((p: { Item?: string; Quantity?: number }) => part(p.Item ?? '', p.Quantity ?? 1)).join('');
    const secs = it.DurationSec ?? cfg.DefaultDurationSec ?? 10;
    return `<div class="dis-eq" style="display:flex;align-items:center;gap:10px;padding:6px 8px;flex-wrap:wrap;">${part(it.Item, it.InputQuantity ?? 1)}<span style="color:var(--dim);">-&gt;</span>${out || '<span style="color:var(--dim);">(recipe ingredients)</span>'}<span class="mono" style="color:var(--dim);">${escapeHtml(secs)}s (last loaded state)</span></div>`;
  }

  private bindDefaultsEvents(cfg: DisassemblyConfig): void {
    const range = this.container.querySelector('#dis-default-return-range') as HTMLInputElement | null;
    const num = this.container.querySelector('#dis-default-return-in') as HTMLInputElement | null;
    const durIn = this.container.querySelector('#dis-default-duration-in') as HTMLInputElement | null;

    range?.addEventListener('input', () => {
      const val = Number(range.value);
      if (num) num.value = String(val);
      cfg.DefaultReturnPercent = val;
    });
    range?.addEventListener('change', () => {
      this.saveChanges('Update Default Return Percent');
    });

    num?.addEventListener('change', () => {
      const val = Math.min(100, Math.max(0, Math.round(Number(num.value || 50))));
      num.value = String(val);
      if (range) range.value = String(val);
      cfg.DefaultReturnPercent = val;
      this.saveChanges('Update Default Return Percent');
    });

    durIn?.addEventListener('change', () => {
      const val = Math.max(0.1, Math.round(Number(durIn.value || 10) * 10) / 10);
      durIn.value = String(val);
      cfg.DefaultDurationSec = val;
      this.saveChanges('Update Default Duration');
    });
  }

  private saveChanges(desc: string): void {
    const cfg = this.store.entities.disassemblyConfig!;
    this.store.entities.disassemblyItems.clear();
    for (const item of cfg.Items ?? []) {
      if (item && item.Item) {
        this.store.entities.disassemblyItems.set(item.Item, item);
      }
    }
    const filePath = 'disassembly.json';
    const before = this.lastSavedConfig ? JSON.parse(JSON.stringify(this.lastSavedConfig)) : null;
    const after = cfg ? JSON.parse(JSON.stringify(cfg)) : null;
    this.lastSavedConfig = JSON.parse(JSON.stringify(cfg));

    this.store.pushEntityChange({
      kind: 'disassembly',
      entityId: 'config',
      filePath,
      description: desc,
      before,
      after,
    });
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    const cfg = this.store.entities.disassemblyConfig!;
    const filePath = 'disassembly.json';
    const modal = new RawJsonEditorComponent({
      title: filePath,
      filePath,
      initialValue: cfg,
      onApply: (parsed: unknown) => {
        if (parsed && typeof parsed === 'object') {
          this.store.entities.disassemblyConfig = parsed as DisassemblyConfig;
          this.saveChanges('Edit Raw Disassembly JSON');
          this.render();
        }
      },
    });
    modal.open();
  }
}
