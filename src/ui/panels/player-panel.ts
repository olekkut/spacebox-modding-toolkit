import type {
  PlayerSpawnParameters,
  GiveItemOnStart,
  PutInLocation,
  GameMode,
  GameModeRules,
} from '../../core/player';
import { createDefaultSurvivalRules, createDefaultCreativeRules } from '../../core/player';
import { escapeHtml } from '../../core/syntax-highlight';
import { freeId } from '../../core/free-id';
import { refChipHtml } from '../components/ref-chip';
import { StudioStore } from '../studio-store';
import type { EntryActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import { fieldHelpBadgeHtml, installFieldTooltips } from '../components/field-help-tooltip';
import { iconSvg } from '../components/icons';
import {
  PlayerPreview,
  DEFAULT_ASTRONAUT_MODEL_PARTS,
  type PlayerModelPart,
  type PlayerSkinAsset,
} from '../preview/player-preview';

export type PlayerSubtab = 'spawn' | 'game_modes';

export class PlayerPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private cb: ModHubCallbacks;

  private currentSubtab: PlayerSubtab = 'spawn';
  private selectedModeIndex = 0;
  private dynamicParams: DynamicParamsEditor | null = null;
  private modeDynamicParams: DynamicParamsEditor | null = null;
  private playerPreview: PlayerPreview | null = null;
  private selectedSkinPath: string | null = null;
  private lastModelSignature = '';
  private autoRotatePreview = true;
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
      this.unsub = this.store.subscribe((kind) => {
        if (kind === 'player' || kind === 'workspace' || kind === 'resources') {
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
    if (this.playerPreview) {
      this.playerPreview.destroy();
      this.playerPreview = null;
    }
    this.lastModelSignature = '';
    this.container.innerHTML = '';
    this.mounted = false;
  }

  destroy(): void {
    this.unmount();
  }

  public getPreview(): PlayerPreview | null {
    return this.playerPreview;
  }

  private discoverPlayerModelPaths(): string[] {
    const found = this.store
      .listInstallResources('Resources/Models/Player/')
      .filter((p) => /\.obj$/i.test(p));
    if (found.length === 0) return [];
    const byLower = new Map<string, string>();
    for (const p of found) {
      byLower.set(p.toLowerCase(), p);
    }
    const preferred: string[] = [];
    for (const std of DEFAULT_ASTRONAUT_MODEL_PARTS) {
      const match = byLower.get(std.toLowerCase());
      if (match) preferred.push(match);
    }
    return preferred.length > 0 ? preferred : found;
  }

  private discoverPlayerSkinPaths(): string[] {
    const skins = this.store
      .listInstallResources('Resources/Textures/Skins/')
      .filter((p) => /\.(jpg|jpeg|png)$/i.test(p));
    skins.sort((a, b) => {
      const aBase = a.split('/').pop() ?? a;
      const bBase = b.split('/').pop() ?? b;
      const aAstro = /^astronaut_/i.test(aBase) ? 0 : 1;
      const bAstro = /^astronaut_/i.test(bBase) ? 0 : 1;
      if (aAstro !== bAstro) return aAstro - bAstro;
      return aBase.localeCompare(bBase);
    });
    return skins;
  }

  private resolveSelectedSkinPath(skins: readonly string[]): string | null {
    if (skins.length === 0) return null;
    if (this.selectedSkinPath && skins.includes(this.selectedSkinPath)) {
      return this.selectedSkinPath;
    }
    const white = skins.find((p) => /astronaut_white\.(jpg|jpeg|png)$/i.test(p));
    this.selectedSkinPath = white ?? skins[0]!;
    return this.selectedSkinPath;
  }

  private ensureInitialData(): void {
    if (!this.store.entities.player) {
      this.store.entities.player = {
        GiveItemsOnStart: [
          { ID: 'survival_drill', Count: 1, PutIn: 'hand', SlotId: 0 },
          { ID: 'oxygen_canister', Count: 3, PutIn: 'inventory', SlotId: -1 },
        ],
        SpawnSettings: {
          PreferredSpawnBiome: '',
          MinDistanceFromCenter: 0,
          MaxDistanceFromCenter: 0,
          MinAsteroidRadius: 24,
          ExcludedAsteroids: [],
          HealthOnSpawn: 100,
          PowerOnSpawn: 100,
          OxygenOnSpawn: 100,
        },
      };
    }
    if (!this.store.entities.gameModes || this.store.entities.gameModes.length === 0) {
      this.store.entities.gameModes = [
        {
          Id: 0,
          Key: 'survival',
          Name: 'Survival',
          Tag: 'S',
          TagColor: '#4E9A4A',
          Rules: createDefaultSurvivalRules(),
        },
        {
          Id: 1,
          Key: 'creative',
          Name: 'Creative',
          Tag: 'C',
          TagColor: '#3F7CC4',
          Rules: createDefaultCreativeRules(),
        },
      ];
    }
    this.store.seedMissingEntityBaselines();
  }

  render(): void {
    this.ensureInitialData();
    this.container.innerHTML = `
      <div class="player-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--panel);color:var(--text);">
        <!-- Panel Header -->
        <div class="player-topbar dcc-subbar" style="justify-content:space-between;">
          <div class="player-subtabs" style="display:flex;gap:4px;">
            <button type="button" id="pl-tab-spawn" class="${this.currentSubtab === 'spawn' ? 'active' : ''}" style="padding:2px 10px;border:1px solid ${this.currentSubtab === 'spawn' ? 'var(--accent)' : 'var(--line2)'};background:${this.currentSubtab === 'spawn' ? 'var(--sel)' : 'var(--panel3)'};color:${this.currentSubtab === 'spawn' ? 'var(--accent)' : 'var(--text)'};font-weight:600;font-size:11px;">Player Spawn &amp; Starting Inventory</button>
            <button type="button" id="pl-tab-modes" class="${this.currentSubtab === 'game_modes' ? 'active' : ''}" style="padding:2px 10px;border:1px solid ${this.currentSubtab === 'game_modes' ? 'var(--accent)' : 'var(--line2)'};background:${this.currentSubtab === 'game_modes' ? 'var(--sel)' : 'var(--panel3)'};color:${this.currentSubtab === 'game_modes' ? 'var(--accent)' : 'var(--text)'};font-weight:600;font-size:11px;">Game Modes Rules</button>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="pl-raw-json-btn">{ } Raw JSON</button>
          </div>
        </div>

        <!-- Body Content -->
        <div class="player-content-body" style="flex:1;overflow:hidden;display:flex;min-height:0;">
          ${this.currentSubtab === 'spawn' ? this.renderSpawnTabHtml() : this.renderGameModesTabHtml()}
        </div>
      </div>
    `;

    this.bindEvents();
    if (this.currentSubtab === 'spawn') {
      this.mountAstronautPreview();
      this.mountSpawnDynamicParams();
    } else {
      if (this.playerPreview) {
        this.playerPreview.destroy();
        this.playerPreview = null;
        this.lastModelSignature = '';
      }
      this.mountModeDynamicParams();
    }
    installFieldTooltips(
      this.container,
      () => this.store.fieldSchema,
      (row) => row.dataset.helpType || (this.currentSubtab === 'game_modes' ? 'GameModeJSON' : 'PlayerSpawnJSON'),
    );
  }

  private renderSpawnTabHtml(): string {
    const player = this.store.entities.player!;
    const s = player.SpawnSettings ?? {};
    const items = player.GiveItemsOnStart ?? [];

    const itemsRowsHtml = items
      .map((it, idx) => {
        return `
          <tr data-idx="${idx}" style="border-bottom:1px solid #19191d;">
            <td style="padding:4px 6px;">
              <div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;">
                ${refChipHtml(this.store, 'item_or_block', it.ID)}
                <button type="button" class="pl-change-item-btn" data-idx="${idx}" style="padding:1px 6px;font-size:10px;">Change...</button>
              </div>
            </td>
            <td style="padding:4px 6px;">
              <select class="pl-putin-sel dcc-input" data-idx="${idx}" style="width:auto;">
                <option value="auto" ${it.PutIn === 'auto' ? 'selected' : ''}>auto</option>
                <option value="hand" ${it.PutIn === 'hand' ? 'selected' : ''}>hand</option>
                <option value="hotbar" ${it.PutIn === 'hotbar' ? 'selected' : ''}>hotbar</option>
                <option value="inventory" ${it.PutIn === 'inventory' ? 'selected' : ''}>inventory</option>
                <option value="equipment" ${it.PutIn === 'equipment' ? 'selected' : ''}>equipment</option>
              </select>
            </td>
            <td style="padding:4px 6px;">
              <input type="number" class="pl-slotid-in dcc-input" data-idx="${idx}" value="${escapeHtml(it.SlotId ?? -1)}" style="width:52px;" />
            </td>
            <td style="padding:4px 6px;">
              <input type="number" class="pl-count-in dcc-input" data-idx="${idx}" min="1" max="255" value="${escapeHtml(it.Count)}" style="width:52px;" />
            </td>
            <td style="padding:4px 6px;text-align:right;white-space:nowrap;">
              <button type="button" class="pl-item-up-btn" title="Move item up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} style="padding:1px 5px;font-size:10px;">▲</button>
              <button type="button" class="pl-item-down-btn" title="Move item down" data-idx="${idx}" ${idx === items.length - 1 ? 'disabled' : ''} style="padding:1px 5px;font-size:10px;">▼</button>
              <button type="button" class="pl-item-del-btn btn-danger" title="Remove item" data-idx="${idx}" style="padding:1px 5px;font-size:10px;">&times;</button>
            </td>
          </tr>
        `;
      })
      .join('');

    const excludedAsteroids = s.ExcludedAsteroids ?? [];
    const excludedChipsHtml = excludedAsteroids
      .map(
        (ast, aIdx) => `
        <span style="display:inline-flex;align-items:center;gap:4px;background:var(--panel3);border:1px solid var(--line2);padding:1px 6px;font-size:11px;">
          ${escapeHtml(ast)}
          <button type="button" class="pl-del-excluded-btn" title="Remove from excluded asteroids" data-aidx="${aIdx}" style="background:none;border:none;color:var(--dim);cursor:pointer;font-weight:bold;padding:0 2px;">&times;</button>
        </span>
      `
      )
      .join('');

    const modelPaths = this.discoverPlayerModelPaths();
    const skinPaths = this.discoverPlayerSkinPaths();
    const activeSkin = this.resolveSelectedSkinPath(skinPaths);

    const astronautPreviewHtml =
      modelPaths.length > 0
        ? `
          <div id="pl-astronaut-sec" class="dcc-sec" style="border-bottom:1px solid var(--line);">
            <div class="dcc-sec-hdr" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span style="display:inline-flex;align-items:center;gap:4px;"><span class="chev">▾</span><span>3D Astronaut &amp; Suit Skin</span></span>
              <span class="badge mono" style="font-size:9.5px;color:var(--dim);background:var(--bg);padding:1px 5px;border:1px solid var(--line2);">Read-Only Resources</span>
            </div>
            <div style="position:relative;height:200px;background:var(--bg);border-bottom:1px solid var(--line);">
              <div id="pl-astronaut-preview-mount" style="width:100%;height:100%;"></div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;background:var(--panel2);font-size:11px;">
              <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;">
                <span style="color:var(--dim);flex:none;">Skin</span>
                <select id="pl-skin-select" class="dcc-input mono" style="flex:1;min-width:0;" ${skinPaths.length === 0 ? 'disabled' : ''}>
                  ${
                    skinPaths.length > 0
                      ? skinPaths
                          .map((sp) => {
                            const label = sp.split('/').pop() ?? sp;
                            return `<option value="${escapeHtml(sp)}" ${sp === activeSkin ? 'selected' : ''}>${escapeHtml(label)}</option>`;
                          })
                          .join('')
                      : '<option value="">No skins found</option>'
                  }
                </select>
              </div>
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;color:var(--dim);flex:none;">
                <input type="checkbox" id="pl-turntable-chk" ${this.autoRotatePreview ? 'checked' : ''} />
                Turntable
              </label>
            </div>
          </div>
        `
        : `
          <div id="pl-astronaut-sec" class="dcc-sec" style="border-bottom:1px solid var(--line);">
            <div class="dcc-sec-hdr"><span class="chev">▾</span><span>3D Astronaut &amp; Suit Skin</span></div>
            <div id="pl-astronaut-empty" style="padding:12px 10px;background:var(--bg);display:flex;flex-direction:column;gap:8px;font-size:11px;color:var(--dim);">
              <div style="display:flex;align-items:center;gap:6px;color:var(--text);font-weight:600;">
                ${iconSvg('cube')}
                <span>Astronaut 3D Model &amp; Suit Skins Not Linked</span>
              </div>
              <div style="line-height:1.4;">
                Link your local Spacebox <code class="mono">Resources/</code> directory or fetch the online reference pack to preview <code class="mono">Resources/Models/Player/*.obj</code> with <code class="mono">Resources/Textures/Skins/</code>.
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                <button type="button" id="pl-link-resources-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--accent);border-radius:2px;color:var(--text);font-size:11px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
                  ${iconSvg('folder')} Link Spacebox Resources...
                </button>
                <button type="button" id="pl-load-online-resources-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
                  ${iconSvg('refresh')} Load Online Resources
                </button>
              </div>
            </div>
          </div>
        `;

    return `
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);width:100%;height:100%;overflow:hidden;">
        <!-- Left: Astronaut Preview + Spawn Settings -->
        <div class="dcc-pane" style="border-right:1px solid var(--line);overflow-y:auto;">
          ${astronautPreviewHtml}
          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Spawn Settings</span></div>
          <div class="dcc-sec-body dcc-prop-grid">
            <div class="dcc-prop-row" data-help-field="HealthOnSpawn">
              <div class="dcc-prop-label">HealthOnSpawn (1-100)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-health-in" class="dcc-input" min="1" max="100" value="${escapeHtml(s.HealthOnSpawn ?? 100)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="PowerOnSpawn">
              <div class="dcc-prop-label">PowerOnSpawn (0-100)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-power-in" class="dcc-input" min="0" max="100" value="${escapeHtml(s.PowerOnSpawn ?? 100)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="OxygenOnSpawn">
              <div class="dcc-prop-label">OxygenOnSpawn (0-100)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-oxygen-in" class="dcc-input" min="0" max="100" value="${escapeHtml(s.OxygenOnSpawn ?? 100)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="MinAsteroidRadius">
              <div class="dcc-prop-label">MinAsteroidRadius</div>
              <div class="dcc-prop-val"><input type="number" id="pl-min-radius-in" class="dcc-input" min="0" value="${escapeHtml(s.MinAsteroidRadius ?? 24)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="MinDistanceFromCenter">
              <div class="dcc-prop-label">MinDistFromCenter</div>
              <div class="dcc-prop-val"><input type="number" id="pl-min-dist-in" class="dcc-input" min="0" value="${escapeHtml(s.MinDistanceFromCenter ?? 0)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="MaxDistanceFromCenter">
              <div class="dcc-prop-label">MaxDistFromCenter</div>
              <div class="dcc-prop-val"><input type="number" id="pl-max-dist-in" class="dcc-input" min="0" value="${escapeHtml(s.MaxDistanceFromCenter ?? 0)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="PreferredSpawnBiome">
              <div class="dcc-prop-label">PreferredSpawnBiome</div>
              <div class="dcc-prop-val"><input type="text" id="pl-biome-in" class="dcc-input mono" value="${escapeHtml(s.PreferredSpawnBiome ?? '')}" placeholder="e.g. deep_core_asteroids" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="ExcludedAsteroids" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
              <div class="dcc-prop-label" style="padding-top:3px;">ExcludedAsteroids</div>
              <div class="dcc-prop-val" style="flex-direction:column;align-items:stretch;gap:4px;">
                <div style="display:flex;flex-wrap:wrap;gap:4px;">${excludedChipsHtml}</div>
                <div style="display:flex;gap:4px;">
                  <input type="text" id="pl-add-excluded-in" class="dcc-input mono" placeholder="Asteroid ID to exclude..." style="flex:1;" />
                  <button type="button" id="pl-add-excluded-btn" style="padding:1px 8px;">+ Add</button>
                </div>
              </div>
            </div>
          </div>
          <div id="pl-spawn-dyn-mount"></div>
        </div>

        <!-- Right: Starting Inventory -->
        <div class="dcc-pane" style="overflow-y:auto;">
          <div class="dcc-pane-hdr">
            <span>Starting Inventory (GiveItemsOnStart)</span>
            <button type="button" id="pl-add-item-btn" style="padding:1px 8px;font-size:10px;text-transform:none;letter-spacing:0;">+ Add Starting Item</button>
          </div>
          <div style="flex:1;overflow:auto;">
            <table style="width:100%;border-collapse:collapse;font-size:11px;">
              <thead>
                <tr style="border-bottom:1px solid var(--line);background:var(--panel2);color:var(--dim);text-align:left;">
                  <th style="padding:5px 6px;">Item ID</th>
                  <th style="padding:5px 6px;">PutIn</th>
                  <th style="padding:5px 6px;">SlotId</th>
                  <th style="padding:5px 6px;">Count</th>
                  <th style="padding:5px 6px;text-align:right;">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${itemsRowsHtml || '<tr><td colspan="5" style="padding:16px;text-align:center;color:var(--dim);">No starting items configured.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  private renderGameModesTabHtml(): string {
    const modes = this.store.entities.gameModes;
    if (this.selectedModeIndex >= modes.length) {
      this.selectedModeIndex = Math.max(0, modes.length - 1);
    }
    const currentMode = modes[this.selectedModeIndex];

    const modesListHtml = modes
      .map((m, idx) => {
        const isSelected = idx === this.selectedModeIndex;
        return `
          <div class="pl-mode-card dcc-outliner-row ${isSelected ? 'on' : ''}" data-idx="${idx}" style="height:auto;padding:6px 8px;">
            <span style="display:inline-block;padding:1px 6px;background:${escapeHtml(m.TagColor || '#d9822b')};color:#fff;font-weight:bold;font-size:10px;">${escapeHtml(m.Tag || 'M')}</span>
            <div style="flex:1;overflow:hidden;">
              <div class="label" style="font-weight:600;font-size:11px;">${escapeHtml(m.Name)}</div>
              <div class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(m.Key)}, ID: ${escapeHtml(m.Id)}</div>
            </div>
          </div>
        `;
      })
      .join('');

    if (!currentMode) {
      return `<div style="padding:20px;color:var(--dim);">No game modes configured.</div>`;
    }

    const rules = currentMode.Rules ?? {};

    const renderCheckbox = (key: keyof GameModeRules, label: string) => {
      const checked = !!rules[key];
      return `
        <label style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--text);cursor:pointer;">
          <input type="checkbox" class="pl-rule-chk" data-rule="${key}" ${checked ? 'checked' : ''} />
          <span>${label}</span>
          ${fieldHelpBadgeHtml(this.store.fieldSchema, 'GameModeRulesJSON', String(key))}
        </label>
      `;
    };

    return `
      <div style="display:grid;grid-template-columns:240px 1fr;width:100%;height:100%;overflow:hidden;">
        <!-- Left: Game Mode Selector -->
        <div class="dcc-pane" style="border-right:1px solid var(--line);">
          <div class="dcc-pane-hdr">
            <span>Game Modes</span>
            <button type="button" id="pl-new-mode-btn" style="padding:1px 6px;font-size:10px;text-transform:none;letter-spacing:0;">+ New Mode</button>
          </div>
          <div class="dcc-outliner">
            ${modesListHtml}
          </div>
          <div style="display:flex;gap:4px;padding:6px;border-top:1px solid var(--line);background:var(--panel2);">
            <button type="button" id="pl-dup-mode-btn" style="flex:1;padding:2px 6px;">Duplicate</button>
            <button type="button" id="pl-del-mode-btn" class="btn-danger" ${currentMode.Id <= 2 ? 'disabled' : ''} style="flex:1;padding:2px 6px;">Delete</button>
          </div>
        </div>

        <!-- Right: Mode Inspector -->
        <div class="dcc-pane" style="overflow-y:auto;">
          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Game Mode: ${escapeHtml(currentMode.Name)}</span></div>
          <div class="dcc-sec-body dcc-prop-grid">
            <div class="dcc-prop-row" data-help-field="Id">
              <div class="dcc-prop-label">Id (0-31)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-mode-id" class="dcc-input" value="${escapeHtml(currentMode.Id)}" min="0" max="31" ${currentMode.Id <= 2 ? 'disabled' : ''} /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Key">
              <div class="dcc-prop-label">Key</div>
              <div class="dcc-prop-val"><input type="text" id="pl-mode-key" class="dcc-input mono" value="${escapeHtml(currentMode.Key)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Name">
              <div class="dcc-prop-label">Name</div>
              <div class="dcc-prop-val"><input type="text" id="pl-mode-name" class="dcc-input" value="${escapeHtml(currentMode.Name)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Base">
              <div class="dcc-prop-label">Base Mode</div>
              <div class="dcc-prop-val">
                <select id="pl-mode-base" class="dcc-input">
                  <option value="survival" ${currentMode.Base === 'survival' ? 'selected' : ''}>survival</option>
                  <option value="creative" ${currentMode.Base === 'creative' ? 'selected' : ''}>creative</option>
                  <option value="spectator" ${currentMode.Base === 'spectator' ? 'selected' : ''}>spectator</option>
                </select>
              </div>
            </div>
            <div class="dcc-prop-row" data-help-field="Tag">
              <div class="dcc-prop-label">Tag (up to 3 chars)</div>
              <div class="dcc-prop-val"><input type="text" id="pl-mode-tag" class="dcc-input mono" maxlength="3" value="${escapeHtml(currentMode.Tag || '')}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="TagColor">
              <div class="dcc-prop-label">Tag Color</div>
              <div class="dcc-prop-val">
                <input type="color" id="pl-mode-color-picker" value="${typeof currentMode.TagColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(currentMode.TagColor) ? currentMode.TagColor : '#4E9A4A'}" style="width:24px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex:none;" />
                <input type="text" id="pl-mode-color-text" class="dcc-input mono" value="${escapeHtml(currentMode.TagColor || '#4E9A4A')}" style="flex:1;" />
              </div>
            </div>
            <div class="dcc-prop-row" data-help-type="GameModeRulesJSON" data-help-field="HotbarSlots">
              <div class="dcc-prop-label">Hotbar Slots (1-20)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-hotbar-slots" class="dcc-input" min="1" max="20" value="${escapeHtml(rules.HotbarSlots ?? 10)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-type="GameModeRulesJSON" data-help-field="HotbarRows">
              <div class="dcc-prop-label">Hotbar Rows (1-3)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-hotbar-rows" class="dcc-input" min="1" max="3" value="${escapeHtml(rules.HotbarRows ?? 1)}" /></div>
            </div>
          </div>

          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Building &amp; Mining Rules</span></div>
          <div class="dcc-sec-body" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px 8px;">
            ${renderCheckbox('BreakBlocks', 'BreakBlocks')}
            ${renderCheckbox('PlaceBlocks', 'PlaceBlocks')}
            ${renderCheckbox('InstantBreak', 'InstantBreak')}
            ${renderCheckbox('BreakUnbreakable', 'BreakUnbreakable')}
            ${renderCheckbox('AreaTools', 'AreaTools')}
          </div>

          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Survival &amp; Combat Rules</span></div>
          <div class="dcc-sec-body" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px 8px;">
            ${renderCheckbox('UseWeapons', 'UseWeapons')}
            ${renderCheckbox('TakeDamage', 'TakeDamage')}
            ${renderCheckbox('NeedOxygen', 'NeedOxygen')}
            ${renderCheckbox('Collide', 'Collide')}
            ${renderCheckbox('UseGravity', 'UseGravity')}
            ${renderCheckbox('MobsAttack', 'MobsAttack')}
          </div>

          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Inventory &amp; Items Rules</span></div>
          <div class="dcc-sec-body" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px 8px;">
            ${renderCheckbox('ConsumeItems', 'ConsumeItems')}
            ${renderCheckbox('DropItemsOnDeath', 'DropItemsOnDeath')}
            ${renderCheckbox('UseItems', 'UseItems')}
            ${renderCheckbox('CreativeInventory', 'CreativeInventory')}
            ${renderCheckbox('StartItems', 'StartItems')}
          </div>

          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Utility Rules</span></div>
          <div class="dcc-sec-body" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px 8px;">
            ${renderCheckbox('ShipLibrary', 'ShipLibrary')}
            ${renderCheckbox('FreeFlashlight', 'FreeFlashlight')}
            ${renderCheckbox('FullRadar', 'FullRadar')}
            ${renderCheckbox('CountStatistics', 'CountStatistics')}
          </div>

          <div id="pl-mode-dyn-mount"></div>
        </div>
      </div>
    `;
  }

  private mountAstronautPreview(): void {
    const modelPaths = this.discoverPlayerModelPaths();
    const skinPaths = this.discoverPlayerSkinPaths();
    const activeSkinPath = this.resolveSelectedSkinPath(skinPaths);

    if (modelPaths.length === 0) {
      if (this.playerPreview) {
        this.playerPreview.destroy();
        this.playerPreview = null;
      }
      this.lastModelSignature = '';

      const linkBtn = this.container.querySelector('#pl-link-resources-btn') as HTMLElement | null;
      linkBtn?.addEventListener('click', () => {
        this.store
          .linkInstallResourcesFolder()
          .then((msg) => {
            if (msg) this.cb.onStatus(msg);
          })
          .catch((err) => {
            this.cb.onError(err instanceof Error ? err.message : String(err));
          });
      });

      const onlineBtn = this.container.querySelector('#pl-load-online-resources-btn') as HTMLElement | null;
      onlineBtn?.addEventListener('click', () => {
        this.store
          .loadOnlineResourcesPack('full')
          .then((count) => {
            this.cb.onStatus(`Loaded ${count} Spacebox reference resources.`);
          })
          .catch((err) => {
            this.cb.onError(err instanceof Error ? err.message : String(err));
          });
      });
      return;
    }

    const mountEl = this.container.querySelector('#pl-astronaut-preview-mount') as HTMLElement | null;
    if (!mountEl) return;

    if (this.playerPreview && !this.playerPreview.isDisposed) {
      this.playerPreview.attachTo(mountEl);
      this.playerPreview.setAutoRotate(this.autoRotatePreview);
    } else {
      this.playerPreview = new PlayerPreview(mountEl, { autoRotate: this.autoRotatePreview });
      this.lastModelSignature = '';
    }

    const parts: PlayerModelPart[] = [];
    const decoder = new TextDecoder('utf-8');
    const sigParts: string[] = [];
    for (const p of modelPaths) {
      const bytes = this.store.getInstallResourceBytes(p);
      if (!bytes || bytes.byteLength === 0) continue;
      parts.push({ path: p, objText: decoder.decode(bytes) });
      sigParts.push(`${p}:${bytes.byteLength}`);
    }
    const nextModelSig = sigParts.join('|');
    const skinAsset = this.buildSkinAsset(activeSkinPath);

    if (nextModelSig !== this.lastModelSignature) {
      this.lastModelSignature = nextModelSig;
      this.playerPreview.setAstronaut(parts, skinAsset);
    } else if (this.playerPreview.activeSkinPath !== (skinAsset?.path ?? null)) {
      this.playerPreview.setSkin(skinAsset);
    }

    const skinSelect = this.container.querySelector('#pl-skin-select') as HTMLSelectElement | null;
    skinSelect?.addEventListener('change', () => {
      this.selectedSkinPath = skinSelect.value || null;
      this.playerPreview?.setSkin(this.buildSkinAsset(this.selectedSkinPath));
    });

    const turntableChk = this.container.querySelector('#pl-turntable-chk') as HTMLInputElement | null;
    turntableChk?.addEventListener('change', () => {
      this.autoRotatePreview = !!turntableChk.checked;
      this.playerPreview?.setAutoRotate(this.autoRotatePreview);
    });
  }

  private buildSkinAsset(path: string | null): PlayerSkinAsset | null {
    if (!path) return null;
    const bytes = this.store.getInstallResourceBytes(path);
    if (!bytes || bytes.byteLength === 0) return null;
    return { path, bytes };
  }

  private mountSpawnDynamicParams(): void {
    const mountEl = this.container.querySelector('#pl-spawn-dyn-mount') as HTMLElement | null;
    if (!mountEl || !this.store.entities.player) return;

    this.dynamicParams = new DynamicParamsEditor({
      container: mountEl,
      target: this.store.entities.player as Record<string, unknown>,
      excludeKeys: ['GiveItemsOnStart', 'SpawnSettings'],
      title: 'Player Custom Parameters',
      onChange: (updated) => {
        this.savePlayerChanges('Update custom parameters');
      },
    });
    this.dynamicParams.mount();
  }

  private mountModeDynamicParams(): void {
    const mountEl = this.container.querySelector('#pl-mode-dyn-mount') as HTMLElement | null;
    const mode = this.store.entities.gameModes[this.selectedModeIndex];
    if (!mountEl || !mode) return;

    this.modeDynamicParams = new DynamicParamsEditor({
      container: mountEl,
      target: mode as Record<string, unknown>,
      excludeKeys: ['Id', 'Key', 'Name', 'Base', 'Tag', 'TagColor', 'Rules'],
      title: 'Game Mode Custom Parameters',
      onChange: (updated) => {
        this.saveModeChanges('Update mode custom parameters');
      },
    });
    this.modeDynamicParams.mount();
  }

  private bindEvents(): void {
    // Subtab navigation
    const spawnTabBtn = this.container.querySelector('#pl-tab-spawn') as HTMLElement | null;
    const modesTabBtn = this.container.querySelector('#pl-tab-modes') as HTMLElement | null;

    spawnTabBtn?.addEventListener('click', () => {
      this.currentSubtab = 'spawn';
      this.render();
    });
    modesTabBtn?.addEventListener('click', () => {
      this.currentSubtab = 'game_modes';
      this.render();
    });

    // Raw JSON modal
    const rawBtn = this.container.querySelector('#pl-raw-json-btn') as HTMLElement | null;
    rawBtn?.addEventListener('click', () => {
      if (this.currentSubtab === 'spawn') {
        const modal = new RawJsonEditorComponent({
          title: 'Player/spawn_parameters.json',
          filePath: 'Player/spawn_parameters.json',
          initialValue: this.store.entities.player,
          onApply: (parsed) => {
            if (parsed && typeof parsed === 'object') {
              this.store.pushEntityChange({
                kind: 'player',
                entityId: 'spawn_parameters',
                filePath: 'Player/spawn_parameters.json',
                description: 'Raw JSON edit spawn_parameters.json',
                before: JSON.parse(JSON.stringify(this.store.entities.player)),
                after: parsed,
              });
              this.store.entities.player = parsed as PlayerSpawnParameters;
              this.store.notify('player');
              this.render();
            }
          },
        });
        modal.open();
      } else {
        const mode = this.store.entities.gameModes[this.selectedModeIndex];
        if (!mode) return;
        const filePath = `GameModes/${mode.Key}.json`;
        const modal = new RawJsonEditorComponent({
          title: filePath,
          filePath,
          initialValue: mode,
          onApply: (parsed) => {
            if (parsed && typeof parsed === 'object') {
              this.store.pushEntityChange({
                kind: 'player',
                entityId: `mode_${mode.Key}`,
                filePath,
                description: `Raw JSON edit ${filePath}`,
                before: JSON.parse(JSON.stringify(mode)),
                after: parsed,
              });
              this.store.entities.gameModes[this.selectedModeIndex] = parsed as GameMode;
              this.store.notify('player');
              this.render();
            }
          },
        });
        modal.open();
      }
    });

    if (this.currentSubtab === 'spawn') {
      this.bindSpawnEvents();
    } else {
      this.bindGameModesEvents();
    }
  }

  private bindSpawnEvents(): void {
    const player = this.store.entities.player!;
    const s = player.SpawnSettings;

    const bindNumInput = (id: string, apply: (val: number) => void) => {
      const el = this.container.querySelector(id) as HTMLInputElement | null;
      el?.addEventListener('change', () => {
        apply(Number(el.value));
        this.savePlayerChanges(`Update ${id}`);
      });
    };

    bindNumInput('#pl-health-in', (v) => {
      s.HealthOnSpawn = Math.min(100, Math.max(1, Math.round(v)));
    });
    bindNumInput('#pl-power-in', (v) => {
      s.PowerOnSpawn = Math.min(100, Math.max(0, Math.round(v)));
    });
    bindNumInput('#pl-oxygen-in', (v) => {
      s.OxygenOnSpawn = Math.min(100, Math.max(0, Math.round(v)));
    });
    bindNumInput('#pl-min-radius-in', (v) => {
      s.MinAsteroidRadius = Math.max(0, Math.round(v));
    });
    bindNumInput('#pl-min-dist-in', (v) => {
      s.MinDistanceFromCenter = Math.max(0, Math.round(v));
    });
    bindNumInput('#pl-max-dist-in', (v) => {
      s.MaxDistanceFromCenter = Math.max(0, Math.round(v));
    });

    const biomeEl = this.container.querySelector('#pl-biome-in') as HTMLInputElement | null;
    biomeEl?.addEventListener('change', () => {
      s.PreferredSpawnBiome = biomeEl.value.trim();
      this.savePlayerChanges('Update PreferredSpawnBiome');
    });

    // Excluded Asteroids
    const addExIn = this.container.querySelector('#pl-add-excluded-in') as HTMLInputElement | null;
    const addExBtn = this.container.querySelector('#pl-add-excluded-btn') as HTMLElement | null;
    const doAddExcluded = () => {
      const val = addExIn?.value.trim();
      if (val) {
        s.ExcludedAsteroids = s.ExcludedAsteroids ?? [];
        if (!s.ExcludedAsteroids.includes(val)) {
          s.ExcludedAsteroids.push(val);
          this.savePlayerChanges(`Add excluded asteroid ${val}`);
          this.render();
        }
      }
    };
    addExBtn?.addEventListener('click', doAddExcluded);
    addExIn?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doAddExcluded();
    });

    this.container.querySelectorAll('.pl-del-excluded-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aidx = Number((btn as HTMLElement).dataset.aidx);
        if (s.ExcludedAsteroids && aidx >= 0 && aidx < s.ExcludedAsteroids.length) {
          s.ExcludedAsteroids.splice(aidx, 1);
          this.savePlayerChanges('Delete excluded asteroid');
          this.render();
        }
      });
    });

    // Starting items table events
    const addItemBtn = this.container.querySelector('#pl-add-item-btn') as HTMLElement | null;
    addItemBtn?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({
        store: this.store,
        targetKind: 'item_or_block',
        title: 'Select Starting Item',
      });
      if (picked) {
        player.GiveItemsOnStart.push({
          ID: picked,
          Count: 1,
          PutIn: 'auto',
          SlotId: -1,
        });
        this.savePlayerChanges(`Add starting item ${picked}`);
        this.render();
      }
    });

    this.container.querySelectorAll('.pl-change-item-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        const item = player.GiveItemsOnStart[idx];
        if (!item) return;
        const picked = await ItemPickerModal.pick({
          store: this.store,
          targetKind: 'item_or_block',
          currentId: item.ID,
          title: 'Change Item',
        });
        if (picked && picked !== item.ID) {
          item.ID = picked;
          this.savePlayerChanges(`Change starting item to ${picked}`);
          this.render();
        }
      });
    });

    this.container.querySelectorAll('.pl-putin-sel').forEach((sel) => {
      sel.addEventListener('change', () => {
        const idx = Number((sel as HTMLElement).dataset.idx);
        const item = player.GiveItemsOnStart[idx];
        if (item) {
          item.PutIn = (sel as HTMLSelectElement).value as PutInLocation;
          this.savePlayerChanges(`Change PutIn for ${item.ID}`);
        }
      });
    });

    this.container.querySelectorAll('.pl-slotid-in').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number((input as HTMLElement).dataset.idx);
        const item = player.GiveItemsOnStart[idx];
        if (item) {
          item.SlotId = Number((input as HTMLInputElement).value);
          this.savePlayerChanges(`Change SlotId for ${item.ID}`);
        }
      });
    });

    this.container.querySelectorAll('.pl-count-in').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number((input as HTMLElement).dataset.idx);
        const item = player.GiveItemsOnStart[idx];
        if (item) {
          item.Count = Math.min(255, Math.max(1, Math.round(Number((input as HTMLInputElement).value))));
          (input as HTMLInputElement).value = String(item.Count);
          this.savePlayerChanges(`Change Count for ${item.ID}`);
        }
      });
    });

    this.container.querySelectorAll('.pl-item-up-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        if (idx > 0) {
          const temp = player.GiveItemsOnStart[idx - 1]!;
          player.GiveItemsOnStart[idx - 1] = player.GiveItemsOnStart[idx]!;
          player.GiveItemsOnStart[idx] = temp;
          this.savePlayerChanges('Move starting item up');
          this.render();
        }
      });
    });

    this.container.querySelectorAll('.pl-item-down-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        if (idx < player.GiveItemsOnStart.length - 1) {
          const temp = player.GiveItemsOnStart[idx + 1]!;
          player.GiveItemsOnStart[idx + 1] = player.GiveItemsOnStart[idx]!;
          player.GiveItemsOnStart[idx] = temp;
          this.savePlayerChanges('Move starting item down');
          this.render();
        }
      });
    });

    this.container.querySelectorAll('.pl-item-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        player.GiveItemsOnStart.splice(idx, 1);
        this.savePlayerChanges('Delete starting item');
        this.render();
      });
    });
  }

  /**
   * List actions for the ribbon and the command search: they act on the game modes, like the buttons above the list,
   * and only while the Game Modes tab is open (the spawn tab has no such list).
   */
  entryActions(): Required<Pick<EntryActions, 'new' | 'duplicate' | 'delete'>> {
    const onModes = () => this.currentSubtab === 'game_modes';
    const current = () => (onModes() ? this.store.entities.gameModes[this.selectedModeIndex] : undefined);
    return {
      new: {
        enabled: onModes,
        run: () => {
          if (!onModes()) return;
          const modes = this.store.entities.gameModes;
          const beforeModes = JSON.parse(JSON.stringify(modes)) as GameMode[];
          let nextId = 3;
          while (modes.some((m) => m.Id === nextId)) {
            nextId++;
          }
          const newMode: GameMode = {
            Id: nextId,
            Key: `custom_${nextId}`,
            Name: `Custom Mode ${nextId}`,
            Base: 'survival',
            Tag: 'N',
            TagColor: '#FFB830',
            Rules: createDefaultSurvivalRules(),
          };
          modes.push(newMode);
          this.selectedModeIndex = modes.length - 1;
          this.saveGameModesListChanges(`Create new game mode ${newMode.Key}`, beforeModes, `GameModes/${newMode.Key}.json`);
          this.render();
        },
      },
      duplicate: {
        enabled: () => Boolean(current()),
        run: () => {
          const modes = this.store.entities.gameModes;
          const currentMode = current();
          if (!currentMode) return;
          const beforeModes = JSON.parse(JSON.stringify(modes)) as GameMode[];
          let nextId = Math.max(3, currentMode.Id + 1);
          while (modes.some((m) => m.Id === nextId)) {
            nextId++;
          }
          const cloned: GameMode = JSON.parse(JSON.stringify(currentMode));
          cloned.Id = nextId;
          cloned.Key = freeId(`${currentMode.Key}_copy`, (k) => modes.some((m) => m.Key === k));
          cloned.Name = `${currentMode.Name} (Copy)`;
          modes.push(cloned);
          this.selectedModeIndex = modes.length - 1;
          this.saveGameModesListChanges(`Duplicate game mode ${currentMode.Key}`, beforeModes, `GameModes/${cloned.Key}.json`);
          this.render();
        },
      },
      delete: {
        // The built-in modes (Id 0-2) cannot be deleted.
        enabled: () => Boolean(current() && current()!.Id > 2),
        run: () => {
          const modes = this.store.entities.gameModes;
          const currentMode = current();
          if (!currentMode || currentMode.Id <= 2) return;
          const beforeModes = JSON.parse(JSON.stringify(modes)) as GameMode[];
          const oldKey = currentMode.Key;
          modes.splice(this.selectedModeIndex, 1);
          this.selectedModeIndex = Math.max(0, this.selectedModeIndex - 1);
          this.saveGameModesListChanges(`Delete game mode ${oldKey}`, beforeModes, `GameModes/${oldKey}.json`);
          this.render();
        },
      },
    };
  }

  private bindGameModesEvents(): void {
    const modes = this.store.entities.gameModes;
    const currentMode = modes[this.selectedModeIndex];

    this.container.querySelectorAll('.pl-mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.selectedModeIndex = Number((card as HTMLElement).dataset.idx);
        this.render();
      });
    });

    const entry = this.entryActions();
    this.container.querySelector('#pl-new-mode-btn')?.addEventListener('click', () => entry.new.run());
    this.container.querySelector('#pl-dup-mode-btn')?.addEventListener('click', () => entry.duplicate.run());
    this.container.querySelector('#pl-del-mode-btn')?.addEventListener('click', () => entry.delete.run());

    if (!currentMode) return;

    // Mode properties
    const idInput = this.container.querySelector('#pl-mode-id') as HTMLInputElement | null;
    idInput?.addEventListener('change', () => {
      currentMode.Id = Math.min(31, Math.max(0, Math.round(Number(idInput.value))));
      this.saveModeChanges('Update mode Id');
    });

    const keyInput = this.container.querySelector('#pl-mode-key') as HTMLInputElement | null;
    keyInput?.addEventListener('change', () => {
      const v = keyInput.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (v && v !== currentMode.Key) {
        const beforeModes = JSON.parse(JSON.stringify(modes)) as GameMode[];
        currentMode.Key = v;
        this.saveGameModesListChanges('Update mode Key', beforeModes, `GameModes/${v}.json`);
        this.render();
      }
    });

    const nameInput = this.container.querySelector('#pl-mode-name') as HTMLInputElement | null;
    nameInput?.addEventListener('change', () => {
      currentMode.Name = nameInput.value.trim();
      this.saveModeChanges('Update mode Name');
    });

    const baseSel = this.container.querySelector('#pl-mode-base') as HTMLSelectElement | null;
    baseSel?.addEventListener('change', () => {
      currentMode.Base = baseSel.value as 'survival' | 'creative' | 'spectator';
      this.saveModeChanges('Update mode Base');
    });

    const tagInput = this.container.querySelector('#pl-mode-tag') as HTMLInputElement | null;
    tagInput?.addEventListener('change', () => {
      currentMode.Tag = tagInput.value.slice(0, 3).toUpperCase();
      this.saveModeChanges('Update mode Tag');
    });

    const colorPicker = this.container.querySelector('#pl-mode-color-picker') as HTMLInputElement | null;
    const colorText = this.container.querySelector('#pl-mode-color-text') as HTMLInputElement | null;
    colorPicker?.addEventListener('input', () => {
      if (colorText) colorText.value = colorPicker.value;
      currentMode.TagColor = colorPicker.value;
      this.saveModeChanges('Update mode TagColor');
    });
    colorText?.addEventListener('change', () => {
      if (/^#[0-9A-Fa-f]{6}$/.test(colorText.value)) {
        if (colorPicker) colorPicker.value = colorText.value;
        currentMode.TagColor = colorText.value;
        this.saveModeChanges('Update mode TagColor');
      }
    });

    const slotsInput = this.container.querySelector('#pl-hotbar-slots') as HTMLInputElement | null;
    slotsInput?.addEventListener('change', () => {
      currentMode.Rules.HotbarSlots = Math.min(20, Math.max(1, Math.round(Number(slotsInput.value))));
      this.saveModeChanges('Update HotbarSlots');
    });

    const rowsInput = this.container.querySelector('#pl-hotbar-rows') as HTMLInputElement | null;
    rowsInput?.addEventListener('change', () => {
      currentMode.Rules.HotbarRows = Math.min(3, Math.max(1, Math.round(Number(rowsInput.value))));
      this.saveModeChanges('Update HotbarRows');
    });

    // Checkboxes for rules
    this.container.querySelectorAll('.pl-rule-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const ruleKey = (chk as HTMLElement).dataset.rule as keyof GameModeRules;
        if (ruleKey) {
          currentMode.Rules[ruleKey] = (chk as HTMLInputElement).checked;
          this.saveModeChanges(`Toggle ${ruleKey}`);
        }
      });
    });
  }

  private savePlayerChanges(description: string): void {
    const player = this.store.entities.player;
    if (!player) return;
    this.store.pushEntityChange({
      kind: 'player',
      entityId: 'spawn_parameters',
      filePath: 'Player/spawn_parameters.json',
      description,
      before: JSON.parse(JSON.stringify(player)),
      after: JSON.parse(JSON.stringify(player)),
    });
  }

  private saveModeChanges(description: string): void {
    const mode = this.store.entities.gameModes[this.selectedModeIndex];
    if (!mode) return;
    this.store.pushEntityChange({
      kind: 'player',
      entityId: `mode_${mode.Key}`,
      filePath: `GameModes/${mode.Key}.json`,
      description,
      before: JSON.parse(JSON.stringify(mode)),
      after: JSON.parse(JSON.stringify(mode)),
    });
  }

  private saveGameModesListChanges(description: string, beforeModes: GameMode[], filePath: string): void {
    this.store.pushEntityChange({
      kind: 'player',
      entityId: 'game_modes',
      filePath,
      description,
      before: beforeModes,
      after: JSON.parse(JSON.stringify(this.store.entities.gameModes)) as GameMode[],
    });
  }

}
