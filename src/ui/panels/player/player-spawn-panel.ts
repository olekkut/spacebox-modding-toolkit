// Split out of player-panel.ts (docs/architecture/ui-modules.md, Mod IDE step 3: one panel per list).

import type { PlayerSpawnParameters, PutInLocation } from '../../../core/player';
import { escapeHtml } from '../../../core/syntax-highlight';
import { refChipHtml } from '../../components/ref-chip';
import { StudioStore } from '../../studio-store';
import type { ModHubCallbacks } from '../../mod-hub-types';
import { DynamicParamsEditor } from '../../components/dynamic-params';
import { RawJsonEditorComponent } from '../../components/raw-json-editor';
import { ItemPickerModal } from '../../components/item-picker-modal';
import { installFieldTooltips } from '../../components/field-help-tooltip';
import { iconSvg } from '../../components/icons';
import {
  PlayerPreview,
  DEFAULT_ASTRONAUT_MODEL_PARTS,
  type PlayerModelPart,
  type PlayerSkinAsset,
} from '../../preview/player-preview';

/**
 * The Player section's spawn tab (Player/spawn_parameters.json): spawn settings, starting inventory and the astronaut
 * preview. The Player tab host draws it into the tab's body frame.
 */
export class PlayerSpawnPanel {
  private container: HTMLElement;
  private dynamicParams: DynamicParamsEditor | null = null;
  private playerPreview: PlayerPreview | null = null;
  private selectedSkinPath: string | null = null;
  private lastModelSignature = '';
  private autoRotatePreview = true;

  constructor(container: HTMLElement, private readonly store: StudioStore, private readonly cb: ModHubCallbacks) {
    this.container = container;
  }

  /** Draws the tab into `host` (or its current frame). */
  render(host?: HTMLElement): void {
    if (host) this.container = host;
    this.container.innerHTML = this.renderSpawnTabHtml();
    this.bindSpawnEvents();
    this.mountAstronautPreview();
    this.mountSpawnDynamicParams();
    installFieldTooltips(this.container, () => this.store.fieldSchema, (row) => row.dataset.helpType || 'PlayerSpawnJSON');
  }

  /** The tab is not shown: free the 3D preview. */
  hide(): void {
    if (this.playerPreview) {
      this.playerPreview.destroy();
      this.playerPreview = null;
    }
    this.lastModelSignature = '';
  }

  /** Opens spawn_parameters.json in the raw JSON editor. */
  openRawJson(): void {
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
  }

  dispose(): void {
    this.hide();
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
}
