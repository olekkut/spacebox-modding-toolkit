// LootPanel: Loot Drop Tables Editor & Deterministic PRNG Roll Simulator.
// Milestone 3 — Feature 12.

import type { LootTable, LootEntry, RolledLoot, MultiTrialSimulationResult } from '../../core/loot';
import { createMulberry32, rollLootTable, simulateMultiTrialLoot } from '../../core/loot';
import { escapeHtml } from '../../core/syntax-highlight';
import { bindStopClick } from '../components/stop-click';
import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import { fieldHelpBadgeHtml, installFieldTooltips } from '../components/field-help-tooltip';

export class LootPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private cb: ModHubCallbacks;

  private selectedTableId: string | null = null;
  private selectedEntryIndex = 0;
  private searchQuery = '';

  private simSeed = 1337;
  private simTrials = 100;
  private lastSingleRollDrops: RolledLoot[] | null = null;
  private lastMultiTrialResult: MultiTrialSimulationResult | null = null;
  private lastSavedTable: Map<string, LootTable> = new Map();

  private dynamicParams: DynamicParamsEditor | null = null;
  private unsub: (() => void) | null = null;
  private mounted = false;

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
      this.unsub = this.store.subscribe((kind, detail) => {
        if (kind === 'workspace') {
          this.lastSavedTable.clear();
          this.ensureInitialData();
        }
        if (kind === 'loot' || kind === 'workspace') {
          this.resyncSavedTables();
          if (detail?.entityId && this.store.entities.lootTables.has(detail.entityId)) {
            this.selectedTableId = detail.entityId;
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

  private resyncSavedTables(): void {
    const liveKeys = new Set(this.store.entities.lootTables.keys());
    for (const k of Array.from(this.lastSavedTable.keys())) {
      if (!liveKeys.has(k)) this.lastSavedTable.delete(k);
    }
    for (const [id, tbl] of this.store.entities.lootTables) {
      this.lastSavedTable.set(id, JSON.parse(JSON.stringify(tbl)) as LootTable);
    }
  }

  ensureInitialData(): void {
    if (this.store.entities.lootTables.size === 0) {
      const defaultChest: LootTable = [
        { ID: 'scrap_metal', Probability: 100, MinCount: 2, MaxCount: 6 },
        { ID: 'energy_cell', Probability: 60, MinCount: 1, MaxCount: 3 },
        { ID: 'hyperdrive_core', Probability: 15, MinCount: 1, MaxCount: 1 },
      ];
      this.store.entities.lootTables.set('chest', defaultChest);
    }

    if (!this.selectedTableId || !this.store.entities.lootTables.has(this.selectedTableId)) {
      this.selectedTableId = Array.from(this.store.entities.lootTables.keys())[0] ?? null;
    }

    const currentTable = this.selectedTableId ? this.store.entities.lootTables.get(this.selectedTableId) : null;
    if (currentTable) {
      if (this.selectedEntryIndex >= currentTable.length) {
        this.selectedEntryIndex = Math.max(0, currentTable.length - 1);
      }
    }

    for (const [id, tbl] of this.store.entities.lootTables) {
      if (!this.lastSavedTable.has(id)) {
        this.lastSavedTable.set(id, JSON.parse(JSON.stringify(tbl)));
      }
    }
    this.store.seedMissingEntityBaselines();
  }

  render(): void {
    if (!this.selectedTableId || !this.store.entities.lootTables.has(this.selectedTableId)) {
      this.selectedTableId = Array.from(this.store.entities.lootTables.keys())[0] ?? null;
    }
    const curTbl = this.selectedTableId ? this.store.entities.lootTables.get(this.selectedTableId) : null;
    if (curTbl && this.selectedEntryIndex >= curTbl.length) {
      this.selectedEntryIndex = Math.max(0, curTbl.length - 1);
    }
    const tablesMap = this.store.entities.lootTables;
    const allTableIds = Array.from(tablesMap.keys());
    const query = this.searchQuery.trim().toLowerCase();
    const filteredTableIds = allTableIds.filter((id) => !query || id.toLowerCase().includes(query));

    const currentTable = this.selectedTableId ? tablesMap.get(this.selectedTableId) ?? null : null;
    const selectedEntry = currentTable ? currentTable[this.selectedEntryIndex] ?? null : null;

    this.container.innerHTML = `
      <div class="loot-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);">
        <!-- Topbar Navigation -->
        <div class="lt-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="font-size:11px;font-weight:700;color:var(--text);text-transform:uppercase;letter-spacing:0.05em;">Loot Drop Tables Editor</span>
            <span style="font-size:11px;color:var(--dim);">${escapeHtml(allTableIds.length)} tables loaded</span>
          </div>
          <div style="display:flex;gap:4px;">
            <button type="button" id="lt-undo-btn" title="Undo" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">Undo</button>
            <button type="button" id="lt-redo-btn" title="Redo" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">Redo</button>
            <button type="button" id="lt-raw-json-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">{ } Raw JSON</button>
          </div>
        </div>

        <!-- 3-Column Layout Stage -->
        <div class="lt-stage" style="flex:1;overflow:hidden;display:flex;">
          <!-- Left Column: Tables Catalog -->
          <div class="lt-col-catalog dcc-pane" style="width:250px;border-right:1px solid var(--line);display:flex;flex-direction:column;background:var(--panel);">
            <div class="dcc-pane-hdr">
              <span>Loot Tables (${escapeHtml(filteredTableIds.length)})</span>
              <button type="button" id="lt-new-table-btn" style="padding:1px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-weight:600;font-size:10px;cursor:pointer;">+ New</button>
            </div>
            <div style="padding:4px 6px;border-bottom:1px solid var(--line);display:flex;gap:4px;">
              <input type="text" id="lt-search-in" placeholder="Search tables..." value="${escapeHtml(this.searchQuery)}" style="flex:1;padding:3px 6px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;" />
            </div>
            <div class="lt-tables-list" style="flex:1;overflow-y:auto;padding:4px;display:flex;flex-direction:column;gap:2px;">
              ${
                filteredTableIds.length === 0
                  ? `<div style="padding:16px;text-align:center;color:var(--dim);font-size:11px;">No tables found</div>`
                  : filteredTableIds
                      .map((id) => {
                        const tbl = tablesMap.get(id)!;
                        const isSelected = id === this.selectedTableId;
                        return `
                          <div class="lt-table-card ${isSelected ? 'active' : ''}" data-id="${escapeHtml(id)}" style="padding:5px 8px;border-radius:2px;background:${isSelected ? 'var(--sel)' : 'var(--bg)'};border:1px solid ${isSelected ? 'var(--accent)' : 'var(--line)'};cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
                            <div style="overflow:hidden;flex:1;margin-right:6px;">
                              <div style="font-weight:600;font-size:11px;color:var(--text);font-family:var(--mono);text-overflow:ellipsis;overflow:hidden;white-space:nowrap;">${escapeHtml(id)}</div>
                              <div style="font-size:10px;color:var(--dim);margin-top:2px;">${escapeHtml(tbl.length)} drop entries</div>
                            </div>
                            <div style="display:flex;gap:3px;" data-stop-click>
                              <button type="button" class="lt-table-dup-btn" data-id="${escapeHtml(id)}" title="Duplicate" style="padding:1px 5px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:10px;">Copy</button>
                              <button type="button" class="lt-table-del-btn btn-danger" data-id="${escapeHtml(id)}" title="Delete" style="padding:1px 5px;font-size:10px;">✕</button>
                            </div>
                          </div>
                        `;
                      })
                      .join('')
              }
            </div>
          </div>

          <!-- Middle Column: Drop Entries Inspector -->
          <div class="lt-col-inspector dcc-pane" style="flex:1;overflow-y:auto;background:var(--panel);border-right:1px solid var(--line);display:flex;flex-direction:column;">
            <div class="dcc-pane-hdr">
              <span>Drop Entries Inspector</span>
              ${currentTable && this.selectedTableId ? `<button type="button" id="lt-add-entry-btn" style="padding:1px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-weight:600;font-size:10px;cursor:pointer;">+ Add Drop Entry</button>` : ''}
            </div>
            ${
              !currentTable || !this.selectedTableId
                ? `<div style="padding:32px;text-align:center;color:var(--dim);font-size:11px;">No table selected. Select or create a drop table.</div>`
                : `
                  <!-- Table Header / Rename -->
                  <div class="dcc-sec">
                    <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Table Metadata (Generation/Loot/${escapeHtml(this.selectedTableId)}.json)</span></div>
                    <div class="dcc-sec-body">
                      <div class="dcc-prop-row">
                        <label class="dcc-prop-label">Table ID</label>
                        <div class="dcc-prop-val" style="display:flex;gap:4px;">
                          <input type="text" id="lt-table-id-in" value="${escapeHtml(this.selectedTableId)}" style="flex:1;font-family:var(--mono);" />
                          <button type="button" id="lt-table-rename-btn" style="padding:2px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;cursor:pointer;">Rename</button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Drop Entries List -->
                  <div class="dcc-sec">
                    <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Drop Entries (${escapeHtml(currentTable.length)})</span></div>
                    <div class="dcc-sec-body" style="padding:6px 8px;">
                      ${
                        currentTable.length === 0
                          ? `<div style="padding:16px;text-align:center;color:var(--dim);font-size:11px;">This table has no drop entries. Click "+ Add Drop Entry" to add one.</div>`
                          : `
                            <div style="display:flex;flex-direction:column;gap:4px;">
                              ${currentTable
                                .map((entry, idx) => {
                                  const isSelected = idx === this.selectedEntryIndex;
                                  return `
                                    <div class="lt-entry-row ${isSelected ? 'active' : ''}" data-index="${idx}" style="background:${isSelected ? 'var(--sel)' : 'var(--bg)'};border:1px solid ${isSelected ? 'var(--accent)' : 'var(--line)'};border-radius:2px;padding:6px 8px;display:flex;flex-direction:column;gap:6px;cursor:pointer;">
                                      <div style="display:flex;align-items:center;justify-content:space-between;">
                                        <div style="display:flex;align-items:center;gap:6px;flex:1;">
                                          <span style="font-size:10px;color:var(--dim);font-family:var(--mono);width:20px;">#${idx + 1}</span>
                                          ${fieldHelpBadgeHtml(this.store.fieldSchema, 'LootEntry', 'ID')}
                                          <input type="text" class="lt-entry-id-in" data-index="${idx}" value="${escapeHtml(entry.ID)}" style="width:150px;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                                          <button type="button" class="lt-entry-pick-btn" data-index="${idx}" style="padding:2px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;cursor:pointer;">Pick...</button>
                                        </div>
                                        <div style="display:flex;gap:3px;">
                                          <button type="button" class="lt-entry-up-btn" title="Move entry up" data-index="${idx}" ${idx === 0 ? 'disabled' : ''} style="padding:1px 5px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:${idx === 0 ? 'not-allowed' : 'pointer'};opacity:${idx === 0 ? 0.3 : 1};font-size:10px;">▲</button>
                                          <button type="button" class="lt-entry-down-btn" title="Move entry down" data-index="${idx}" ${idx === currentTable.length - 1 ? 'disabled' : ''} style="padding:1px 5px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:${idx === currentTable.length - 1 ? 'not-allowed' : 'pointer'};opacity:${idx === currentTable.length - 1 ? 0.3 : 1};font-size:10px;">▼</button>
                                          <button type="button" class="lt-entry-remove-btn btn-danger" title="Remove entry" data-index="${idx}" style="padding:1px 6px;font-size:10px;">✕</button>
                                        </div>
                                      </div>

                                      <div style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:8px;align-items:center;">
                                        <div>
                                          <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--dim);margin-bottom:2px;">
                                            <span style="display:inline-flex;align-items:center;">Probability${fieldHelpBadgeHtml(this.store.fieldSchema, 'LootEntry', 'Probability')}</span>
                                            <span style="color:var(--accent);font-weight:600;font-family:var(--mono);">${escapeHtml(entry.Probability)}%</span>
                                          </div>
                                          <div style="display:flex;align-items:center;gap:6px;">
                                            <input type="range" class="lt-entry-prob-range" data-index="${idx}" min="0" max="100" value="${escapeHtml(entry.Probability)}" style="flex:1;" />
                                            <input type="number" class="lt-entry-prob-num" data-index="${idx}" min="0" max="100" value="${escapeHtml(entry.Probability)}" style="width:50px;padding:2px 4px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                                          </div>
                                        </div>

                                        <div>
                                          <label style="display:inline-flex;align-items:center;font-size:10px;color:var(--dim);margin-bottom:2px;">Min Count${fieldHelpBadgeHtml(this.store.fieldSchema, 'LootEntry', 'MinCount')}</label>
                                          <input type="number" class="lt-entry-min-in" data-index="${idx}" min="0" value="${escapeHtml(entry.MinCount)}" style="width:100%;box-sizing:border-box;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                                        </div>

                                        <div>
                                          <label style="display:inline-flex;align-items:center;font-size:10px;color:var(--dim);margin-bottom:2px;">Max Count${fieldHelpBadgeHtml(this.store.fieldSchema, 'LootEntry', 'MaxCount')}</label>
                                          <input type="number" class="lt-entry-max-in" data-index="${idx}" min="0" value="${escapeHtml(entry.MaxCount)}" style="width:100%;box-sizing:border-box;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                                        </div>
                                      </div>
                                    </div>
                                  `;
                                })
                                .join('')}
                            </div>
                          `
                      }
                    </div>
                  </div>

                  <!-- Dynamic / Custom Parameters for Selected Entry -->
                  ${selectedEntry ? `<div id="lt-dynamic-container"></div>` : ''}
                `
            }
          </div>

          <!-- Right Column: Interactive Random Loot Roll Simulator -->
          <div class="lt-col-simulator dcc-pane" style="width:340px;overflow-y:auto;background:var(--panel);display:flex;flex-direction:column;">
            <div class="dcc-pane-hdr"><span>Deterministic Roll Simulator</span></div>
            <div class="dcc-sec">
              <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Mulberry32 PRNG Controls</span></div>
              <div class="dcc-sec-body">
                <div class="dcc-prop-row">
                  <label class="dcc-prop-label">PRNG Seed</label>
                  <div class="dcc-prop-val" style="display:flex;gap:4px;">
                    <input type="number" id="lt-sim-seed-in" value="${escapeHtml(this.simSeed)}" style="flex:1;font-family:var(--mono);" />
                    <button type="button" id="lt-sim-random-seed-btn" style="padding:2px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;cursor:pointer;">New Seed</button>
                  </div>
                </div>
                <div class="dcc-prop-row">
                  <label class="dcc-prop-label">Single Roll</label>
                  <div class="dcc-prop-val">
                    <button type="button" id="lt-sim-roll-btn" style="width:100%;padding:4px 10px;background:var(--panel3);border:1px solid var(--accent);border-radius:2px;color:var(--text);font-weight:600;font-size:11px;cursor:pointer;">
                      Roll Once (Seed ${escapeHtml(this.simSeed)})
                    </button>
                  </div>
                </div>
                <div class="dcc-prop-row">
                  <label class="dcc-prop-label">Monte Carlo</label>
                  <div class="dcc-prop-val" style="display:flex;gap:4px;">
                    <select id="lt-sim-trials-select" style="flex:1;">
                      <option value="10" ${this.simTrials === 10 ? 'selected' : ''}>10 Trials</option>
                      <option value="100" ${this.simTrials === 100 ? 'selected' : ''}>100 Trials</option>
                      <option value="1000" ${this.simTrials === 1000 ? 'selected' : ''}>1000 Trials</option>
                    </select>
                    <button type="button" id="lt-sim-multitrial-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-weight:600;font-size:10px;cursor:pointer;">
                      Run Monte Carlo
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Single Roll Result Display -->
            ${
              this.lastSingleRollDrops !== null
                ? `
                  <div class="dcc-sec">
                    <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Single Roll Drops (Seed ${escapeHtml(this.simSeed)})</span></div>
                    <div class="dcc-sec-body" style="padding:6px 8px;">
                      ${
                        this.lastSingleRollDrops.length === 0
                          ? `<div style="font-size:11px;color:var(--bad);">No items dropped (all probability checks rolled false).</div>`
                          : `
                            <div style="display:flex;flex-direction:column;gap:4px;">
                              ${this.lastSingleRollDrops
                                .map(
                                  (d) => `
                                <div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg);padding:4px 8px;border-radius:2px;border:1px solid var(--line);font-size:11px;font-family:var(--mono);">
                                  <span style="color:var(--text);">${escapeHtml(d.item)}</span>
                                  <span style="color:var(--accent);font-weight:600;">x${escapeHtml(d.count)}</span>
                                </div>
                              `
                                )
                                .join('')}
                            </div>
                          `
                      }
                    </div>
                  </div>
                `
                : ''
            }

            <!-- Multi-Trial Monte Carlo Summary Table -->
            ${
              this.lastMultiTrialResult !== null
                ? `
                  <div class="dcc-sec">
                    <div class="dcc-sec-hdr">
                      <span class="chev">▾</span>
                      <span>Simulation Summary (${escapeHtml(this.lastMultiTrialResult.trials)} trials)</span>
                    </div>
                    <div class="dcc-sec-body" style="padding:6px 8px;">
                      <table id="lt-sim-summary-table" style="width:100%;border-collapse:collapse;font-size:11px;">
                        <thead>
                          <tr style="border-bottom:1px solid var(--line2);color:var(--dim);text-align:left;">
                            <th style="padding:3px 2px;">Item</th>
                            <th style="padding:3px 2px;">Expected</th>
                            <th style="padding:3px 2px;">Empirical</th>
                            <th style="padding:3px 2px;">Total</th>
                            <th style="padding:3px 2px;">Avg</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${this.lastMultiTrialResult.entries
                            .map(
                              (e) => `
                            <tr style="border-bottom:1px solid var(--line);color:var(--text);font-family:var(--mono);">
                              <td style="padding:4px 2px;">${escapeHtml(e.id)}</td>
                              <td style="padding:4px 2px;">${escapeHtml(e.expectedProbability)}%</td>
                              <td style="padding:4px 2px;color:var(--accent);font-weight:600;">
                                ${e.dropRate.toFixed(1)}%
                              </td>
                              <td style="padding:4px 2px;">${escapeHtml(e.totalCount)}</td>
                              <td style="padding:4px 2px;">${e.averageCount.toFixed(2)}</td>
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>
                    </div>
                  </div>
                `
                : ''
            }
          </div>
        </div>
      </div>
    `;

    this.bindEvents(currentTable);
    installFieldTooltips(this.container, () => this.store.fieldSchema, 'LootEntry');
  }

  private bindEvents(currentTable: LootTable | null): void {
    bindStopClick(this.container);
    // Undo / Redo
    this.container.querySelector('#lt-undo-btn')?.addEventListener('click', () => {
      this.store.undo();
      if (this.selectedTableId && this.store.entities.lootTables.has(this.selectedTableId)) {
        this.lastSavedTable.set(this.selectedTableId, JSON.parse(JSON.stringify(this.store.entities.lootTables.get(this.selectedTableId))));
      }
      this.render();
    });
    this.container.querySelector('#lt-redo-btn')?.addEventListener('click', () => {
      this.store.redo();
      if (this.selectedTableId && this.store.entities.lootTables.has(this.selectedTableId)) {
        this.lastSavedTable.set(this.selectedTableId, JSON.parse(JSON.stringify(this.store.entities.lootTables.get(this.selectedTableId))));
      }
      this.render();
    });

    // Raw JSON button
    this.container.querySelector('#lt-raw-json-btn')?.addEventListener('click', () => {
      this.openRawJson();
    });

    // Search input
    const searchIn = this.container.querySelector('#lt-search-in') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.searchQuery = searchIn.value;
      this.render();
    });

    // New Table button
    this.container.querySelector('#lt-new-table-btn')?.addEventListener('click', () => {
      let base = 'new_loot_table';
      let c = 1;
      while (this.store.entities.lootTables.has(`${base}_${c}`)) {
        c++;
      }
      const newId = `${base}_${c}`;
      const newTable: LootTable = [
        { ID: 'scrap_metal', Probability: 50, MinCount: 1, MaxCount: 3 },
      ];
      this.store.entities.lootTables.set(newId, newTable);
      this.selectedTableId = newId;
      this.selectedEntryIndex = 0;
      this.saveTableChanges(newId, 'Create Loot Table');
      this.render();
    });

    // Table card selection
    this.container.querySelectorAll<HTMLElement>('.lt-table-card').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.id;
        if (id && this.store.entities.lootTables.has(id)) {
          this.selectedTableId = id;
          this.selectedEntryIndex = 0;
          this.lastSingleRollDrops = null;
          this.lastMultiTrialResult = null;
          this.render();
        }
      });
    });

    // Duplicate Table
    this.container.querySelectorAll<HTMLElement>('.lt-table-dup-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        if (id && this.store.entities.lootTables.has(id)) {
          const src = this.store.entities.lootTables.get(id)!;
          const cloneId = `${id}_copy`;
          const cloneTable: LootTable = JSON.parse(JSON.stringify(src));
          this.store.entities.lootTables.set(cloneId, cloneTable);
          this.selectedTableId = cloneId;
          this.selectedEntryIndex = 0;
          this.saveTableChanges(cloneId, 'Duplicate Loot Table');
          this.render();
        }
      });
    });

    // Delete Table
    this.container.querySelectorAll<HTMLElement>('.lt-table-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        if (id && this.store.entities.lootTables.has(id)) {
          const oldTable = JSON.parse(JSON.stringify(this.store.entities.lootTables.get(id)!)) as LootTable;
          this.store.entities.lootTables.delete(id);
          this.lastSavedTable.delete(id);
          const remaining = Array.from(this.store.entities.lootTables.keys());
          this.selectedTableId = remaining[0] ?? null;
          this.selectedEntryIndex = 0;
          const filePath = `Generation/Loot/${id}.json`;
          this.store.pushEntityChange({
            kind: 'loot',
            entityId: id,
            filePath,
            description: `Delete Loot Table ${id}`,
            before: oldTable,
            after: null,
          });
        }
      });
    });

    if (!currentTable || !this.selectedTableId) return;

    // Rename Table
    const tableIdIn = this.container.querySelector('#lt-table-id-in') as HTMLInputElement | null;
    const renameBtn = this.container.querySelector('#lt-table-rename-btn');
    const handleRename = () => {
      if (!tableIdIn) return;
      const newId = tableIdIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (newId && newId !== this.selectedTableId && !this.store.entities.lootTables.has(newId)) {
        const oldId = this.selectedTableId!;
        const table = this.store.entities.lootTables.get(oldId)!;
        const beforeSnap = JSON.parse(JSON.stringify(table)) as LootTable;
        const afterSnap = JSON.parse(JSON.stringify(table)) as LootTable;
        this.store.entities.lootTables.delete(oldId);
        this.store.entities.lootTables.set(newId, table);
        this.lastSavedTable.delete(oldId);
        this.lastSavedTable.set(newId, JSON.parse(JSON.stringify(table)) as LootTable);
        this.selectedTableId = newId;

        const oldPath = `Generation/Loot/${oldId}.json`;
        const newPath = `Generation/Loot/${newId}.json`;
        this.store.pushEntityChange({
          kind: 'loot',
          entityId: newId,
          previousEntityId: oldId,
          filePath: newPath,
          previousFilePath: oldPath,
          description: `Rename Loot Table ${oldId} to ${newId}`,
          before: beforeSnap,
          after: afterSnap,
        });
      }
    };
    renameBtn?.addEventListener('click', handleRename);
    tableIdIn?.addEventListener('change', handleRename);

    // Add Entry button
    this.container.querySelector('#lt-add-entry-btn')?.addEventListener('click', () => {
      const newEntry: LootEntry = {
        ID: 'iron_ore',
        Probability: 50,
        MinCount: 1,
        MaxCount: 2,
      };
      currentTable.push(newEntry);
      this.selectedEntryIndex = currentTable.length - 1;
      this.saveTableChanges(this.selectedTableId!, 'Add Loot Entry');
      this.render();
    });

    // Entry row selection
    this.container.querySelectorAll<HTMLElement>('.lt-entry-row').forEach((row) => {
      row.addEventListener('click', () => {
        const idx = Number(row.dataset.index);
        if (!isNaN(idx) && idx >= 0 && idx < currentTable.length) {
          this.selectedEntryIndex = idx;
          this.render();
        }
      });
    });

    // Entry Up
    this.container.querySelectorAll<HTMLElement>('.lt-entry-up-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const idx = Number(btn.dataset.index);
        if (!isNaN(idx) && idx > 0 && idx < currentTable.length) {
          const temp = currentTable[idx]!;
          currentTable[idx] = currentTable[idx - 1]!;
          currentTable[idx - 1] = temp;
          this.selectedEntryIndex = idx - 1;
          this.saveTableChanges(this.selectedTableId!, 'Move Loot Entry Up');
          this.render();
        }
      });
    });

    // Entry Down
    this.container.querySelectorAll<HTMLElement>('.lt-entry-down-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const idx = Number(btn.dataset.index);
        if (!isNaN(idx) && idx >= 0 && idx < currentTable.length - 1) {
          const temp = currentTable[idx]!;
          currentTable[idx] = currentTable[idx + 1]!;
          currentTable[idx + 1] = temp;
          this.selectedEntryIndex = idx + 1;
          this.saveTableChanges(this.selectedTableId!, 'Move Loot Entry Down');
          this.render();
        }
      });
    });

    // Remove Entry
    this.container.querySelectorAll<HTMLElement>('.lt-entry-remove-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const idx = Number(btn.dataset.index);
        if (!isNaN(idx) && idx >= 0 && idx < currentTable.length) {
          currentTable.splice(idx, 1);
          if (this.selectedEntryIndex >= currentTable.length) {
            this.selectedEntryIndex = Math.max(0, currentTable.length - 1);
          }
          this.saveTableChanges(this.selectedTableId!, 'Remove Loot Entry');
          this.render();
        }
      });
    });

    // Entry ID edit
    this.container.querySelectorAll<HTMLInputElement>('.lt-entry-id-in').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number(input.dataset.index);
        if (!isNaN(idx) && currentTable[idx]) {
          const val = input.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
          if (val) {
            currentTable[idx]!.ID = val;
            this.saveTableChanges(this.selectedTableId!, 'Update Loot Entry ID');
            this.render();
          }
        }
      });
    });

    // Entry Pick button
    this.container.querySelectorAll<HTMLElement>('.lt-entry-pick-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e?.stopPropagation?.();
        const idx = Number(btn.dataset.index);
        if (!isNaN(idx) && currentTable[idx]) {
          const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
          if (picked) {
            currentTable[idx]!.ID = picked;
            this.saveTableChanges(this.selectedTableId!, 'Pick Loot Item');
            this.render();
          }
        }
      });
    });

    // Probability Range & Number
    this.container.querySelectorAll<HTMLInputElement>('.lt-entry-prob-range').forEach((range) => {
      range.addEventListener('input', () => {
        const idx = Number(range.dataset.index);
        if (!isNaN(idx) && currentTable[idx]) {
          const val = Number(range.value);
          currentTable[idx]!.Probability = val;
          const numIn = this.container.querySelector(`.lt-entry-prob-num[data-index="${idx}"]`) as HTMLInputElement | null;
          if (numIn) numIn.value = String(val);
          // Model and readout update in place while dragging; undo/dirty/notify happen once on release.
        }
      });
      range.addEventListener('change', () => {
        this.saveTableChanges(this.selectedTableId!, 'Update Loot Entry Probability');
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.lt-entry-prob-num').forEach((numIn) => {
      numIn.addEventListener('change', () => {
        const idx = Number(numIn.dataset.index);
        if (!isNaN(idx) && currentTable[idx]) {
          const val = Math.min(100, Math.max(0, Math.round(Number(numIn.value || 0))));
          currentTable[idx]!.Probability = val;
          numIn.value = String(val);
          const range = this.container.querySelector(`.lt-entry-prob-range[data-index="${idx}"]`) as HTMLInputElement | null;
          if (range) range.value = String(val);
          this.saveTableChanges(this.selectedTableId!, 'Update Loot Entry Probability');
        }
      });
    });

    // Min Count
    this.container.querySelectorAll<HTMLInputElement>('.lt-entry-min-in').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number(input.dataset.index);
        if (!isNaN(idx) && currentTable[idx]) {
          const min = Math.max(0, Math.round(Number(input.value || 0)));
          currentTable[idx]!.MinCount = min;
          input.value = String(min);
          if (currentTable[idx]!.MaxCount < min) {
            currentTable[idx]!.MaxCount = min;
            const maxIn = this.container.querySelector(`.lt-entry-max-in[data-index="${idx}"]`) as HTMLInputElement | null;
            if (maxIn) maxIn.value = String(min);
          }
          this.saveTableChanges(this.selectedTableId!, 'Update Loot Min Count');
        }
      });
    });

    // Max Count
    this.container.querySelectorAll<HTMLInputElement>('.lt-entry-max-in').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number(input.dataset.index);
        if (!isNaN(idx) && currentTable[idx]) {
          let max = Math.max(0, Math.round(Number(input.value || 0)));
          if (max < currentTable[idx]!.MinCount) {
            max = currentTable[idx]!.MinCount;
          }
          currentTable[idx]!.MaxCount = max;
          input.value = String(max);
          this.saveTableChanges(this.selectedTableId!, 'Update Loot Max Count');
        }
      });
    });

    // Dynamic Params Editor for selected entry
    const selectedEntry = currentTable[this.selectedEntryIndex];
    if (selectedEntry) {
      const dynContainer = this.container.querySelector('#lt-dynamic-container') as HTMLElement | null;
      if (dynContainer) {
        this.dynamicParams = new DynamicParamsEditor({
          container: dynContainer,
          title: `Custom Parameters for #${this.selectedEntryIndex + 1} (${selectedEntry.ID})`,
          target: selectedEntry as Record<string, unknown>,
          excludeKeys: ['ID', 'Probability', 'MinCount', 'MaxCount'],
          onChange: () => {
            this.saveTableChanges(this.selectedTableId!, 'Update Custom Loot Entry Parameters');
          },
        });
        this.dynamicParams.mount();
      }
    }

    // Simulator events
    const seedIn = this.container.querySelector('#lt-sim-seed-in') as HTMLInputElement | null;
    seedIn?.addEventListener('change', () => {
      this.simSeed = Math.round(Number(seedIn.value || 1));
      seedIn.value = String(this.simSeed);
    });

    this.container.querySelector('#lt-sim-random-seed-btn')?.addEventListener('click', () => {
      this.simSeed = Math.floor(Math.random() * 100000) + 1;
      if (seedIn) seedIn.value = String(this.simSeed);
    });

    const trialsSelect = this.container.querySelector('#lt-sim-trials-select') as HTMLSelectElement | null;
    trialsSelect?.addEventListener('change', () => {
      this.simTrials = Number(trialsSelect.value || 100);
    });

    this.container.querySelector('#lt-sim-roll-btn')?.addEventListener('click', () => {
      this.lastSingleRollDrops = rollLootTable(currentTable, this.simSeed);
      this.render();
    });

    this.container.querySelector('#lt-sim-multitrial-btn')?.addEventListener('click', () => {
      this.lastMultiTrialResult = simulateMultiTrialLoot(currentTable, this.simTrials, this.simSeed);
      this.render();
    });
  }

  private saveTableChanges(tableId: string, desc: string): void {
    const table = this.store.entities.lootTables.get(tableId);
    const filePath = `Generation/Loot/${tableId}.json`;
    const before = this.lastSavedTable.get(tableId) ? JSON.parse(JSON.stringify(this.lastSavedTable.get(tableId))) : null;
    const after = table ? JSON.parse(JSON.stringify(table)) : null;
    if (table) {
      this.lastSavedTable.set(tableId, JSON.parse(JSON.stringify(table)));
    } else {
      this.lastSavedTable.delete(tableId);
    }
    this.store.pushEntityChange({
      kind: 'loot',
      entityId: tableId,
      filePath,
      description: desc,
      before,
      after,
    });
  }

  private openRawJson(): void {
    if (!this.selectedTableId) return;
    const table = this.store.entities.lootTables.get(this.selectedTableId);
    if (!table) return;

    const filePath = `Generation/Loot/${this.selectedTableId}.json`;
    const modal = new RawJsonEditorComponent({
      title: filePath,
      filePath,
      initialValue: table,
      onApply: (parsed: unknown) => {
        if (Array.isArray(parsed)) {
          this.store.entities.lootTables.set(this.selectedTableId!, parsed as LootTable);
          this.saveTableChanges(this.selectedTableId!, 'Edit Raw Loot Table JSON');
          this.render();
        }
      },
    });
    modal.open();
  }
}
