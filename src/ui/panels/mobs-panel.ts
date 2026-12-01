import { resolveMobAsset, type MobJSON, type MobSoundsJSON, type MobDeathParticlesJSON, type MobSpawnJSON } from '../../core/mobs';
import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import { MobPreview, type MobAnimationState } from '../preview/mob-preview';
import { iconSvg } from '../components/icons';
import { installFieldTooltips } from '../components/field-help-tooltip';
import { globalPluginRegistry } from '../../core/plugins';
import {
  MEDIAWIKI_PLUGIN_ID,
  bindEntityPluginActions,
  ensureBuiltinPluginsRegistered,
  renderEntityPluginActionsHtml,
  syncRegistryWithStore,
} from '../plugins';
import { Splitter, attachCollapsibleBoxes, attachNumericScrubbing } from '../components/splitter';
import { escapeHtml } from '../../core/syntax-highlight';
import { sanitizeExternalHttpUrl, wikiPageUrl } from '../../core/wiki-export';
import { getActiveWikiPreset, loadWikiAddonPrefs } from '../../core/wiki-prefs';

export class MobsPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private cb: ModHubCallbacks;

  private selectedId: string | null = null;
  private filterText = '';
  private preview: MobPreview | null = null;
  private dynamicParams: DynamicParamsEditor | null = null;
  private unsub: (() => void) | null = null;
  private unsubWiki: (() => void) | null = null;
  private mounted = false;
  private isRendering = false;
  private leftSplitter: Splitter | null = null;
  private rightSplitter: Splitter | null = null;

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
          this.ensureInitialData();
        }
        if (kind === 'mob' || kind === 'workspace') {
          if (detail?.entityId) {
            this.selectedId = detail.entityId;
          }
          this.render();
        }
      });
      ensureBuiltinPluginsRegistered();
      this.unsubWiki = globalPluginRegistry.subscribe(() => {
        if (!this.mounted || this.isRendering) return;
        this.render();
      });
      this.mounted = true;
    }

    if (!this.selectedId && this.store.entities.mobs.size > 0) {
      this.selectedId = Array.from(this.store.entities.mobs.keys())[0]!;
    }
    void this.store.hydrateInstallResources();
    this.render();
  }

  unmount(): void {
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
    if (this.leftSplitter) {
      this.leftSplitter.destroy();
      this.leftSplitter = null;
    }
    if (this.rightSplitter) {
      this.rightSplitter.destroy();
      this.rightSplitter = null;
    }
    this.container.innerHTML = '';
    this.mounted = false;
  }

  destroy(): void {
    this.unmount();
  }

  private ensureInitialData(): void {
    if (this.store.entities.mobs.size === 0) {
      // Seed the one mob the base game ships; its model and texture are fetched from the install when available.
      const parasite: MobJSON = {
        Id: 'mineral_parasite',
        Name: 'Mineral Parasite',
        Behaviour: 'parasite',
        Model: 'Resources/Models/Mobs/mineral_parasite.obj',
        Texture: 'Resources/Textures/Mobs/mineral_parasite.png',
        Scale: 1.0,
        Radius: 0.4,
        Health: 50,
        MinDamage: 10,
        MaxDamage: 30,
        AttackRange: 1.6,
        AttackCooldown: 1.2,
        Speed: 2.7,
        ChaseSpeed: 4.5,
        FleeSpeed: 5.5,
        TurnSpeed: 6,
        SightRange: 14,
        FieldOfView: 140,
        HearingRange: 4,
        ForgetTime: 4,
        EatTime: 10,
        FoodSearchRadius: 12,
        EdibleBlocks: [],
      };
      this.store.entities.mobs.set('mineral_parasite', parasite);
      void this.store.hydrateInstallResources();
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
    if (this.leftSplitter) {
      this.leftSplitter.destroy();
      this.leftSplitter = null;
    }
    if (this.rightSplitter) {
      this.rightSplitter.destroy();
      this.rightSplitter = null;
    }

    const mobKeys = Array.from(this.store.entities.mobs.keys());
    if (!this.selectedId || !this.store.entities.mobs.has(this.selectedId)) {
      this.selectedId = mobKeys[0] ?? null;
    }
    syncRegistryWithStore(this.store);
    const currentMob = this.selectedId ? this.store.entities.mobs.get(this.selectedId) : null;
    const mobPluginActionsHtml =
      currentMob && this.selectedId
        ? renderEntityPluginActionsHtml(
            this.store,
            'mob',
            { mobId: this.selectedId, mob: currentMob },
            { buttonClass: 'dcc-icon-btn' },
          )
        : '';
    const hasRealModel = Boolean(currentMob?.Model && resolveMobAsset(this.store.entities.mobAssets, currentMob.Model));
    const hasRealTex = Boolean(currentMob?.Texture && resolveMobAsset(this.store.entities.mobAssets, currentMob.Texture));
    const missingAssets = currentMob && (!hasRealModel || !hasRealTex);

    this.container.innerHTML = `
      <div id="mo-layout-root" class="mobs-panel-wrap" style="display:grid;grid-template-columns:var(--mo-left, 230px) minmax(240px, 1fr) var(--mo-right, 380px);height:100%;width:100%;min-height:0;overflow:hidden;background:var(--bg);color:var(--text);">
        <!-- LEFT PANE: Mobs Outliner -->
        <aside id="mo-left-pane" class="dcc-pane" style="border-right:1px solid var(--line);position:relative;">
          <div class="dcc-pane-hdr">
            <span>Mobs <small style="color:var(--dim);font-weight:400;">(${this.store.entities.mobs.size})</small></span>
            <div style="display:flex;gap:2px;">
              <button type="button" id="mo-new-btn" class="dcc-icon-btn" title="Create New Mob">${iconSvg('plus', 11)} New</button>
              <button type="button" id="mo-dup-btn" class="dcc-icon-btn" title="Duplicate Mob">${iconSvg('copy', 11)}</button>
              <button type="button" id="mo-del-btn" class="dcc-icon-btn btn-danger" title="Delete Mob">${iconSvg('trash', 11)}</button>
            </div>
          </div>
          <div class="dcc-subbar">
            <input type="text" id="mo-search-in" class="dcc-input" value="${escapeHtml(this.filterText)}" placeholder="Search mobs..." />
          </div>
          <div id="mo-list-container" class="dcc-outliner">
            ${this.renderListItemsHtml()}
          </div>
        </aside>

        <!-- CENTER PANE: Interactive 3D Mob Viewport -->
        <section class="dcc-pane" style="background:var(--bg);display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr" style="background:var(--panel);flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
              ${iconSvg('cube', 13)}
              <strong style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(currentMob?.Name || this.selectedId || 'Mob')}</strong>
              <code style="font-size:10.5px;color:var(--dim);">${escapeHtml(this.selectedId || '')}</code>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <select id="mo-anim-sel" class="dcc-input" style="width:auto;height:20px;padding:0 5px;font-size:11px;">
                <option value="Idle">Idle</option>
                <option value="Walk">Walk</option>
                <option value="Eating">Eating</option>
                <option value="Bite">Bite</option>
                <option value="Hurt">Hurt</option>
              </select>
              <label style="font-size:11px;color:var(--dim);cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
                <input type="checkbox" id="mo-ranges-chk" /> Ranges
              </label>
              <label style="font-size:11px;color:var(--dim);cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
                <input type="checkbox" id="mo-cube-chk" /> 1m Cube
              </label>
              <button type="button" id="mo-load-files-top-btn" class="dcc-icon-btn" title="Load .obj model &amp; .png texture files">${iconSvg('upload', 11)} Load .obj/.png</button>
              <button type="button" id="mo-reset-cam-btn" class="dcc-icon-btn">Reset</button>
              <button type="button" id="mo-raw-json-btn" class="dcc-icon-btn" title="Edit Raw Mob JSON">{ } JSON</button>
              ${mobPluginActionsHtml}
            </div>
          </div>
          <div id="mo-preview-mount" style="flex:1;position:relative;overflow:hidden;background:var(--bg);"></div>
          <input type="file" id="mo-asset-file-in" accept=".obj,.png" multiple style="display:none;" />
          ${
            missingAssets
              ? `<div id="mo-missing-assets-bar" style="padding:7px 10px;background:var(--panel2);border-top:1px solid var(--line);display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--dim);">
                   <span style="flex:1;min-width:180px;">
                     <strong style="color:var(--warn);">Fallback rig active:</strong>
                     Game model/texture lives in Spacebox's <code>Resources/</code> folder (outside <code>Mods/GameSets/Default</code>). Link it once to render the real in-game 3D model.
                   </span>
                   <button type="button" id="mo-link-resources-btn" class="primary" style="padding:3px 9px;font-size:11px;">Link Spacebox Resources Folder</button>
                   <button type="button" id="mo-load-files-btn" style="padding:3px 9px;font-size:11px;">Load .obj / .png</button>
                 </div>`
              : ''
          }
        </section>

        <!-- RIGHT PANE: Docked 2-Column Property Inspector -->
        <aside id="mo-right-pane" class="dcc-pane" style="border-left:1px solid var(--line);overflow-y:auto;position:relative;">
          <div class="dcc-pane-hdr">
            <span>Mob Inspector</span>
            <span class="mono" style="font-size:10px;color:var(--dim);">Mobs/${escapeHtml(this.selectedId || 'mob')}.json</span>
          </div>
          ${this.renderInspectorHtml()}
        </aside>
      </div>
    `;

    const layoutRoot = this.container.querySelector('#mo-layout-root') as HTMLElement | null;
    const leftPane = this.container.querySelector('#mo-left-pane') as HTMLElement | null;
    const rightPane = this.container.querySelector('#mo-right-pane') as HTMLElement | null;
    if (layoutRoot && leftPane) {
      this.leftSplitter = new Splitter({
        id: 'mo-left',
        container: layoutRoot,
        targetPanel: leftPane,
        cssVar: '--mo-left',
        defaultPx: 230,
        minPx: 160,
        maxPx: 400,
        direction: 'left',
      });
    }
    if (layoutRoot && rightPane) {
      this.rightSplitter = new Splitter({
        id: 'mo-right',
        container: layoutRoot,
        targetPanel: rightPane,
        cssVar: '--mo-right',
        defaultPx: 380,
        minPx: 260,
        maxPx: 560,
        direction: 'right',
      });
    }

    this.bindEvents();
    this.mountPreview();
    this.mountDynamicParams();
    installFieldTooltips(this.container, () => this.store.fieldSchema, 'MobJSON');
    attachCollapsibleBoxes(this.container);
    attachNumericScrubbing(this.container);
  }

  private renderListItemsHtml(): string {
    const mobMap = this.store.entities.mobs;
    const keys = Array.from(mobMap.keys()).filter((k) => {
      const m = mobMap.get(k);
      if (this.filterText) {
        const q = this.filterText.toLowerCase();
        return k.toLowerCase().includes(q) || (m?.Name || '').toLowerCase().includes(q);
      }
      return true;
    });

    if (keys.length === 0) {
      return `<div style="padding:12px;text-align:center;color:var(--dim);font-size:11px;">No mobs found.</div>`;
    }

    const wikiPrefs = loadWikiAddonPrefs();
    const wikiState = globalPluginRegistry.getState(MEDIAWIKI_PLUGIN_ID);
    const showWikiLinks =
      globalPluginRegistry.isActive(MEDIAWIKI_PLUGIN_ID) &&
      Boolean(wikiState?.settings.showListLinks ?? wikiPrefs.showListLinks);
    const wikiBase = getActiveWikiPreset(wikiPrefs).baseUrl;

    return keys
      .map((k) => {
        const isSelected = k === this.selectedId;
        const m = mobMap.get(k)!;
        const displayName = m.Name || k;
        const safeWikiHref = showWikiLinks ? sanitizeExternalHttpUrl(wikiPageUrl(displayName, wikiBase)) : null;
        return `
          <div class="mo-list-card dcc-outliner-row ${isSelected ? 'sel' : ''}" data-id="${escapeHtml(k)}">
            <span style="width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line2);background:#141416;border-radius:2px;flex-shrink:0;color:var(--dim);">
              ${iconSvg('cube', 11)}
            </span>
            <div style="flex:1;min-width:0;overflow:hidden;line-height:1.2;">
              <div style="font-weight:500;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(displayName)}</div>
              <div class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(k)}, HP ${m.Health}</div>
            </div>
            ${safeWikiHref ? `<a class="dcc-wiki-link" href="${escapeHtml(safeWikiHref)}" target="_blank" rel="noopener noreferrer" title="Open ${escapeHtml(displayName)} on Wiki (new tab)" style="font-size:10.5px;color:#6bb3ff;text-decoration:none;padding:1px 4px;border-radius:2px;flex-shrink:0;">&#8599;</a>` : ''}
          </div>
        `;
      })
      .join('');
  }

  private renderInspectorHtml(): string {
    const m = this.selectedId ? this.store.entities.mobs.get(this.selectedId) : null;
    if (!m) {
      return `<div style="color:var(--dim);text-align:center;padding:24px;font-size:11.5px;">Select or create a mob to inspect.</div>`;
    }

    const edible = m.EdibleBlocks ?? [];
    const edibleChipsHtml = edible
      .map(
        (bId, idx) => `
        <span class="mono" style="display:inline-flex;align-items:center;gap:4px;background:var(--panel2);border:1px solid var(--line2);padding:1px 6px;border-radius:2px;font-size:10.5px;">
          ${escapeHtml(bId)}
          <button type="button" class="mo-del-edible-btn" data-idx="${idx}" style="background:none;border:0;color:var(--dim);cursor:pointer;padding:0 2px;min-height:14px;">&times;</button>
        </span>
      `
      )
      .join('');

    const sp = m.Spawn;
    const snd = m.Sounds ?? {};
    const dp = m.DeathParticles ?? {};
    const dpc = dp.Color ?? { r: 255, g: 255, b: 255 };
    const dpHex = `#${[dpc.r, dpc.g, dpc.b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

    return `
      <!-- Identity & Physicals -->
      <div class="dcc-sec-hdr">
        <span>Identity &amp; Physical Parameters</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Mob ID</span>
          <div class="dcc-prop-val"><input type="text" id="mo-id-in" value="${escapeHtml(m.Id)}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Display Name</span>
          <div class="dcc-prop-val"><input type="text" id="mo-name-in" value="${escapeHtml(m.Name ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Behaviour</span>
          <div class="dcc-prop-val">
            <select id="mo-behaviour-sel">
              <option value="parasite" ${m.Behaviour === 'parasite' ? 'selected' : ''}>parasite</option>
            </select>
          </div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Model (.obj)</span>
          <div class="dcc-prop-val"><input type="text" id="mo-model-in" value="${escapeHtml(m.Model ?? '')}" placeholder="Models/Mobs/crawler.obj" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Texture (.png)</span>
          <div class="dcc-prop-val"><input type="text" id="mo-texture-in" value="${escapeHtml(m.Texture ?? '')}" placeholder="Textures/Mobs/crawler.png" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Scale</span>
          <div class="dcc-prop-val"><input type="number" id="mo-scale-in" step="0.05" min="0.05" value="${m.Scale ?? 1.0}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Radius (0.1–0.49)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-radius-in" step="0.01" min="0.1" max="0.49" value="${m.Radius ?? 0.4}" /></div>
        </div>
      </div>

      <!-- Combat & Movement -->
      <div class="dcc-sec-hdr">
        <span>Combat &amp; Movement</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Health</span>
          <div class="dcc-prop-val"><input type="number" id="mo-health-in" min="1" value="${m.Health}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Min Damage</span>
          <div class="dcc-prop-val"><input type="number" id="mo-mindmg-in" min="0" value="${m.MinDamage ?? 5}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Max Damage</span>
          <div class="dcc-prop-val"><input type="number" id="mo-maxdmg-in" min="0" value="${m.MaxDamage ?? 10}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Attack Range</span>
          <div class="dcc-prop-val"><input type="number" id="mo-atkrange-in" step="0.1" min="0.5" value="${m.AttackRange ?? 1.6}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Attack Cooldown</span>
          <div class="dcc-prop-val"><input type="number" id="mo-atkcd-in" step="0.1" min="0.1" value="${m.AttackCooldown ?? 1.2}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Wander Speed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-speed-in" step="0.1" value="${m.Speed ?? 2.5}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Chase Speed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-chasespd-in" step="0.1" value="${m.ChaseSpeed ?? 4.0}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Flee Speed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-fleespd-in" step="0.1" value="${m.FleeSpeed ?? 5.0}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Turn Speed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-turnspd-in" step="0.5" value="${m.TurnSpeed ?? 6.0}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Return Distance</span>
          <div class="dcc-prop-val"><input type="number" id="mo-returndist-in" min="0" value="${m.ReturnDistance ?? 0}" /></div>
        </div>
      </div>

      <!-- Sensory Perception & Feeding -->
      <div class="dcc-sec-hdr">
        <span>Sensory Perception &amp; Diet</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Sight Range</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sight-in" min="1" value="${m.SightRange ?? 14}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Field Of View (°)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-fov-in" min="0" max="360" value="${m.FieldOfView ?? 140}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Hearing Range</span>
          <div class="dcc-prop-val"><input type="number" id="mo-hearing-in" min="0" value="${m.HearingRange ?? 4}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Dark Sight Range</span>
          <div class="dcc-prop-val"><input type="number" id="mo-darksight-in" min="0" value="${m.DarkSightRange ?? 0}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Forget Time (s)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-forget-in" min="1" value="${m.ForgetTime ?? 4}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Flee Chance (%)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-flee-in" min="0" max="100" value="${m.FleeChance ?? 0}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Eat Time (s)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-eattime-in" min="1" value="${m.EatTime ?? 3}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Food Search Radius</span>
          <div class="dcc-prop-val"><input type="number" id="mo-foodradius-in" min="1" max="32" value="${m.FoodSearchRadius ?? 8}" /></div>
        </div>
        <div class="dcc-prop-row" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
          <span class="dcc-prop-label">Edible Blocks</span>
          <div class="dcc-prop-val" style="flex-direction:column;align-items:flex-start;gap:4px;">
            <div style="display:flex;flex-wrap:wrap;gap:4px;">${edibleChipsHtml || '<span style="color:var(--dim);font-size:11px;">None</span>'}</div>
            <button type="button" id="mo-add-edible-btn" class="dcc-icon-btn">${iconSvg('plus', 11)} Add Block</button>
          </div>
        </div>
      </div>

      <!-- Loot Drop Table & Audio Mappings -->
      <div class="dcc-sec-hdr">
        <span>Loot &amp; Audio Mappings</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Loot Table</span>
          <div class="dcc-prop-val">
            <input type="text" id="mo-loot-in" value="${escapeHtml(m.Loot ?? '')}" placeholder="e.g. mineral_parasite" />
            <button type="button" id="mo-loot-pick-btn" class="dcc-icon-btn">...</button>
          </div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Alert Sound</span>
          <div class="dcc-prop-val">
            <input type="text" id="mo-snd-alert-in" value="${escapeHtml(snd.Alert ?? '')}" />
            <button type="button" id="mo-snd-alert-pick" class="dcc-icon-btn">...</button>
          </div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Bite Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-bite-in" value="${escapeHtml(snd.Bite ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Hurt Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-hurt-in" value="${escapeHtml(snd.Hurt ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Death Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-death-in" value="${escapeHtml(snd.Death ?? '')}" /></div>
        </div>
      </div>

      <!-- Death Particles -->
      <fieldset class="form-fieldset" style="margin:0;padding:0;border:0;background:var(--panel);">
        <legend class="dcc-sec-hdr" style="width:100%;box-sizing:border-box;">Death Particles</legend>
        <div class="dcc-prop-grid">
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Count (0–200)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-count-in" min="0" max="200" value="${dp.Count ?? 0}" /></div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Speed (0–20)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-speed-in" min="0" max="20" step="0.1" value="${dp.Speed ?? 2.5}" /></div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Size (0.01–2)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-size-in" min="0.01" max="2" step="0.01" value="${dp.Size ?? 0.12}" /></div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Life (0.1–5)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-life-in" min="0.1" max="5" step="0.1" value="${dp.Life ?? 0.9}" /></div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Radius (0–4)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-radius-in" min="0" max="4" step="0.1" value="${dp.Radius ?? 0.3}" /></div>
          </div>
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Color (RGB)</span>
            <div class="dcc-prop-val">
              <input type="color" id="mo-dp-color-picker" value="${dpHex}" style="width:22px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex-shrink:0;" />
              <div class="dcc-vec3">
                <label class="st-axis ax"><span>R</span><input type="number" id="mo-dp-color-r" min="0" max="255" value="${dpc.r}" /></label>
                <label class="st-axis ay"><span>G</span><input type="number" id="mo-dp-color-g" min="0" max="255" value="${dpc.g}" /></label>
                <label class="st-axis az"><span>B</span><input type="number" id="mo-dp-color-b" min="0" max="255" value="${dpc.b}" /></label>
              </div>
            </div>
          </div>
        </div>
      </fieldset>

      <!-- Natural Spawn Rules -->
      <div class="dcc-sec-hdr">
        <span>Natural Spawning Rules</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Spawn Enabled</span>
          <div class="dcc-prop-val"><input type="checkbox" id="mo-sp-enabled-chk" ${sp?.Enabled ? 'checked' : ''} /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Chance (0–100%)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-chance-in" min="0" max="100" value="${sp?.Chance ?? 50}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Max Light (0–15)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-light-in" min="0" max="15" value="${sp?.MaxLightLevel ?? 7}" /></div>
        </div>
        <div class="dcc-prop-row">
          <span class="dcc-prop-label">Max Population</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-maxtot-in" min="1" value="${sp?.MaxTotal ?? 10}" /></div>
        </div>
      </div>

      <!-- Dynamic Custom Parameters -->
      <div class="dcc-sec-hdr">
        <span>Custom Mob Parameters</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body" style="padding:4px 0;">
        <div id="mo-dyn-mount"></div>
      </div>
    `;
  }

  private mountPreview(): void {
    const mountEl = this.container.querySelector('#mo-preview-mount') as HTMLElement | null;
    if (!mountEl) return;
    if (this.preview?.isDisposed) this.preview = null; // released while the section was hidden
    if (this.preview) this.preview.attachTo(mountEl);
    else this.preview = new MobPreview(mountEl);
    this.updatePreviewMob();
  }

  private updatePreviewMob(): void {
    if (!this.preview || !this.selectedId) return;
    const m = this.store.entities.mobs.get(this.selectedId);
    if (!m) return;
    const assets = this.store.entities.mobAssets;
    const obj = resolveMobAsset(assets, m.Model);
    this.preview.setMob(m, obj ? new TextDecoder().decode(obj) : undefined, resolveMobAsset(assets, m.Texture));
  }

  private mountDynamicParams(): void {
    const mountEl = this.container.querySelector('#mo-dyn-mount') as HTMLElement | null;
    if (!mountEl || !this.selectedId) return;
    const m = this.store.entities.mobs.get(this.selectedId);
    if (!m) return;

    const baseKeys = [
      'Id', 'Name', 'Behaviour', 'Model', 'Texture', 'Scale', 'Radius',
      'Health', 'MinDamage', 'MaxDamage', 'AttackRange', 'AttackCooldown',
      'Speed', 'ChaseSpeed', 'FleeSpeed', 'TurnSpeed', 'ReturnDistance',
      'SightRange', 'FieldOfView', 'HearingRange', 'DarkSightRange', 'ForgetTime', 'FleeChance', 'WatchChance',
      'EatTime', 'FoodSearchRadius', 'MealIntervalMin', 'MealIntervalMax', 'MealNearDistance', 'MealFarDistance', 'EdibleBlocks',
      'Loot', 'Sounds', 'DeathParticles', 'Spawn'
    ];

    this.dynamicParams = new DynamicParamsEditor({
      schema: { registry: this.store.fieldSchema, type: 'MobJSON' },
      container: mountEl,
      target: m as Record<string, unknown>,
      excludeKeys: baseKeys,
      title: 'Mob Custom Parameters',
      onChange: () => {
        this.saveMobChanges('Update custom parameters');
      },
    });
    this.dynamicParams.mount();
  }

  private bindEvents(): void {
    // Search
    const searchIn = this.container.querySelector('#mo-search-in') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.filterText = searchIn.value.trim();
      const listEl = this.container.querySelector('#mo-list-container');
      if (listEl) listEl.innerHTML = this.renderListItemsHtml();
      this.bindListClicks();
    });

    this.bindListClicks();

    // New Mob
    const newBtn = this.container.querySelector('#mo-new-btn') as HTMLElement | null;
    newBtn?.addEventListener('click', () => {
      let baseId = 'new_mob';
      let id = baseId;
      let counter = 2;
      while (this.store.entities.mobs.has(id)) {
        id = `${baseId}_${counter++}`;
      }
      const newMob: MobJSON = {
        Id: id,
        Name: 'New Mob',
        Behaviour: 'parasite',
        Model: 'Resources/Models/Mobs/mineral_parasite.obj',
        Texture: 'Resources/Textures/Mobs/mineral_parasite.png',
        Health: 30,
        MinDamage: 5,
        MaxDamage: 10,
        AttackRange: 1.6,
        AttackCooldown: 1.2,
      };
      this.store.entities.mobs.set(id, newMob);
      this.selectedId = id;
      const filePath = `Mobs/${id}.json`;
      this.store.pushEntityChange({
        kind: 'mob',
        entityId: id,
        filePath,
        description: `Create mob ${id}`,
        before: null,
        after: JSON.parse(JSON.stringify(newMob)) as MobJSON,
      });
    });

    // Duplicate
    const dupBtn = this.container.querySelector('#mo-dup-btn') as HTMLElement | null;
    dupBtn?.addEventListener('click', () => {
      if (!this.selectedId) return;
      const original = this.store.entities.mobs.get(this.selectedId);
      if (!original) return;
      const cloned: MobJSON = JSON.parse(JSON.stringify(original));
      let id = `${original.Id}_copy`;
      let counter = 2;
      while (this.store.entities.mobs.has(id)) {
        id = `${original.Id}_copy_${counter++}`;
      }
      cloned.Id = id;
      cloned.Name = `${original.Name} (Copy)`;
      this.store.entities.mobs.set(id, cloned);
      this.selectedId = id;
      const filePath = `Mobs/${id}.json`;
      this.store.pushEntityChange({
        kind: 'mob',
        entityId: id,
        filePath,
        description: `Duplicate mob to ${id}`,
        before: null,
        after: JSON.parse(JSON.stringify(cloned)) as MobJSON,
      });
    });

    // Delete
    const delBtn = this.container.querySelector('#mo-del-btn') as HTMLElement | null;
    delBtn?.addEventListener('click', () => {
      if (!this.selectedId) return;
      const id = this.selectedId;
      const deleted = this.store.entities.mobs.get(id);
      if (!deleted) return;
      const beforeSnap = JSON.parse(JSON.stringify(deleted)) as MobJSON;
      const filePath = `Mobs/${id}.json`;
      this.store.entities.mobs.delete(id);
      this.selectedId = Array.from(this.store.entities.mobs.keys())[0] ?? null;
      this.store.pushEntityChange({
        kind: 'mob',
        entityId: id,
        filePath,
        description: `Delete mob ${id}`,
        before: beforeSnap,
        after: null,
      });
    });

    // Link Spacebox Resources folder (one-time IndexedDB cache) or load .obj / .png directly
    const linkResBtn = this.container.querySelector('#mo-link-resources-btn') as HTMLElement | null;
    linkResBtn?.addEventListener('click', () => {
      void this.store
        .linkInstallResourcesFolder()
        .then((msg) => this.cb.onStatus(msg))
        .catch((err) => {
          if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'AbortError') return;
          this.cb.onStatus(err instanceof Error ? err.message : String(err));
        });
    });

    const assetFileIn = this.container.querySelector('#mo-asset-file-in') as HTMLInputElement | null;
    const triggerFilePick = () => assetFileIn?.click();
    (this.container.querySelector('#mo-load-files-btn') as HTMLElement | null)?.addEventListener('click', triggerFilePick);
    (this.container.querySelector('#mo-load-files-top-btn') as HTMLElement | null)?.addEventListener('click', triggerFilePick);
    assetFileIn?.addEventListener('change', () => {
      if (!assetFileIn.files || assetFileIn.files.length === 0) return;
      const m = this.selectedId ? this.store.entities.mobs.get(this.selectedId) : null;
      void this.store.loadMobAssetFiles(assetFileIn.files, m).then((msg) => this.cb.onStatus(msg));
    });

    // Raw JSON & Entity Plugin Context Actions (MediaWiki & custom mob plugins)
    bindEntityPluginActions(
      this.container,
      this.store,
      'mob',
      () => {
        const mobId = this.selectedId;
        const mob = mobId ? this.store.entities.mobs.get(mobId) : undefined;
        if (!mobId || !mob) return null;
        return {
          mobId,
          mob,
          renderWikiPng: (size: number) => this.preview?.renderWikiPng(size) ?? null,
        };
      },
      {
        onStatus: (msg) => this.cb.onStatus(msg),
        onError: (msg) => this.cb.onError(msg),
      },
    );
    const rawBtn = this.container.querySelector('#mo-raw-json-btn') as HTMLElement | null;
    rawBtn?.addEventListener('click', () => {
      if (!this.selectedId) return;
      const m = this.store.entities.mobs.get(this.selectedId);
      if (!m) return;
      const filePath = `Mobs/${this.selectedId}.json`;
      const modal = new RawJsonEditorComponent({
        title: filePath,
        filePath,
        initialValue: m,
        onApply: (parsed) => {
          if (parsed && typeof parsed === 'object') {
            this.store.entities.mobs.set(this.selectedId!, parsed as MobJSON);
            this.saveMobChanges(`Raw JSON edit ${filePath}`);
            this.render();
          }
        },
      });
      modal.open();
    });

    // Viewport Controls
    const animSel = this.container.querySelector('#mo-anim-sel') as HTMLSelectElement | null;
    animSel?.addEventListener('change', () => {
      this.preview?.setAnimationState(animSel.value as MobAnimationState);
    });

    const rangesChk = this.container.querySelector('#mo-ranges-chk') as HTMLInputElement | null;
    rangesChk?.addEventListener('change', () => {
      this.preview?.setRangesVisible(rangesChk.checked);
    });

    const cubeChk = this.container.querySelector('#mo-cube-chk') as HTMLInputElement | null;
    cubeChk?.addEventListener('change', () => {
      this.preview?.setBlockReferenceVisible(cubeChk.checked);
    });

    const resetCamBtn = this.container.querySelector('#mo-reset-cam-btn') as HTMLElement | null;
    resetCamBtn?.addEventListener('click', () => {
      this.preview?.resetCamera();
    });

    // Form inputs
    this.bindFormInputs();
  }

  private bindListClicks(): void {
    this.container.querySelectorAll('.mo-list-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if ((e.target as HTMLElement | null)?.closest?.('a.dcc-wiki-link')) return;
        this.selectedId = (card as HTMLElement).dataset.id ?? null;
        this.render();
      });
    });
  }

  private bindFormInputs(): void {
    if (!this.selectedId) return;
    const m = this.store.entities.mobs.get(this.selectedId);
    if (!m) return;

    // ID Rename
    const idIn = this.container.querySelector('#mo-id-in') as HTMLInputElement | null;
    idIn?.addEventListener('change', () => {
      const newId = idIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (newId && newId !== m.Id) {
        if (this.store.entities.mobs.has(newId)) {
          alert(`Mob ID '${newId}' already exists.`);
          idIn.value = m.Id;
          return;
        }
        const oldId = m.Id;
        m.Id = newId;
        this.store.entities.mobs.delete(oldId);
        this.store.entities.mobs.set(newId, m);
        this.selectedId = newId;
        this.saveMobChanges(`Rename mob ${oldId} to ${newId}`);
        this.render();
      }
    });

    const nameIn = this.container.querySelector('#mo-name-in') as HTMLInputElement | null;
    nameIn?.addEventListener('change', () => {
      m.Name = nameIn.value.trim();
      this.saveMobChanges('Update Name');
    });

    const bindNum = (id: string, apply: (val: number) => void) => {
      const el = this.container.querySelector(id) as HTMLInputElement | null;
      el?.addEventListener('change', () => {
        apply(Number(el.value));
        this.saveMobChanges(`Update ${id}`);
        this.updatePreviewMob();
      });
    };

    bindNum('#mo-scale-in', (v) => { m.Scale = Math.max(0.05, v); });
    bindNum('#mo-radius-in', (v) => { m.Radius = Math.min(0.49, Math.max(0.1, v)); });
    bindNum('#mo-health-in', (v) => { m.Health = Math.max(1, Math.round(v)); });
    bindNum('#mo-mindmg-in', (v) => { m.MinDamage = Math.max(0, v); });
    bindNum('#mo-maxdmg-in', (v) => { m.MaxDamage = Math.max(m.MinDamage ?? 0, v); });
    bindNum('#mo-atkrange-in', (v) => { m.AttackRange = Math.max(0.5, v); });
    bindNum('#mo-atkcd-in', (v) => { m.AttackCooldown = Math.max(0.1, v); });

    bindNum('#mo-speed-in', (v) => { m.Speed = v; });
    bindNum('#mo-chasespd-in', (v) => { m.ChaseSpeed = v; });
    bindNum('#mo-fleespd-in', (v) => { m.FleeSpeed = v; });
    bindNum('#mo-turnspd-in', (v) => { m.TurnSpeed = v; });
    bindNum('#mo-returndist-in', (v) => { m.ReturnDistance = Math.max(0, v); });

    bindNum('#mo-sight-in', (v) => { m.SightRange = Math.max(1, v); });
    bindNum('#mo-fov-in', (v) => { m.FieldOfView = Math.min(360, Math.max(0, v)); });
    bindNum('#mo-hearing-in', (v) => { m.HearingRange = Math.max(0, v); });
    bindNum('#mo-darksight-in', (v) => { m.DarkSightRange = Math.max(0, v); });
    bindNum('#mo-forget-in', (v) => { m.ForgetTime = Math.max(1, v); });
    bindNum('#mo-flee-in', (v) => { m.FleeChance = Math.min(100, Math.max(0, v)); });
    bindNum('#mo-eattime-in', (v) => { m.EatTime = Math.max(1, v); });
    bindNum('#mo-foodradius-in', (v) => { m.FoodSearchRadius = Math.min(32, Math.max(1, v)); });

    // Edible blocks
    const addEdibleBtn = this.container.querySelector('#mo-add-edible-btn') as HTMLElement | null;
    addEdibleBtn?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'block' });
      if (picked) {
        m.EdibleBlocks = m.EdibleBlocks ?? [];
        if (!m.EdibleBlocks.includes(picked)) {
          m.EdibleBlocks.push(picked);
          this.saveMobChanges(`Add edible block ${picked}`);
          this.render();
        }
      }
    });

    this.container.querySelectorAll('.mo-del-edible-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.idx);
        if (m.EdibleBlocks && idx >= 0 && idx < m.EdibleBlocks.length) {
          m.EdibleBlocks.splice(idx, 1);
          this.saveMobChanges('Delete edible block');
          this.render();
        }
      });
    });

    // Loot Table
    const lootIn = this.container.querySelector('#mo-loot-in') as HTMLInputElement | null;
    lootIn?.addEventListener('change', () => {
      m.Loot = lootIn.value.trim();
      this.saveMobChanges('Update Loot table');
    });
    this.container.querySelector('#mo-loot-pick-btn')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'loot' });
      if (picked) {
        m.Loot = picked;
        if (lootIn) lootIn.value = picked;
        this.saveMobChanges('Pick Loot table');
      }
    });

    // Sounds
    const alertIn = this.container.querySelector('#mo-snd-alert-in') as HTMLInputElement | null;
    alertIn?.addEventListener('change', () => {
      m.Sounds = m.Sounds ?? {};
      m.Sounds.Alert = alertIn.value.trim();
      this.saveMobChanges('Update Alert Sound');
    });
    this.container.querySelector('#mo-snd-alert-pick')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'sound' });
      if (picked) {
        m.Sounds = m.Sounds ?? {};
        m.Sounds.Alert = picked;
        if (alertIn) alertIn.value = picked;
        this.saveMobChanges('Pick Alert Sound');
      }
    });

    const bindSound = (id: string, key: keyof MobSoundsJSON) => {
      const el = this.container.querySelector(id) as HTMLInputElement | null;
      el?.addEventListener('change', () => {
        m.Sounds = m.Sounds ?? {};
        (m.Sounds as Record<string, unknown>)[key] = el.value.trim();
        this.saveMobChanges(`Update ${key} Sound`);
      });
    };
    bindSound('#mo-snd-bite-in', 'Bite');
    bindSound('#mo-snd-hurt-in', 'Hurt');
    bindSound('#mo-snd-death-in', 'Death');

    // DeathParticles
    const ensureDeathParticles = (): MobDeathParticlesJSON => {
      if (!m.DeathParticles) {
        m.DeathParticles = {};
      }
      return m.DeathParticles;
    };

    bindNum('#mo-dp-count-in', (v) => {
      const dpObj = ensureDeathParticles();
      dpObj.Count = Math.min(200, Math.max(0, Math.round(v)));
    });
    bindNum('#mo-dp-speed-in', (v) => {
      const dpObj = ensureDeathParticles();
      dpObj.Speed = Math.min(20, Math.max(0, v));
    });
    bindNum('#mo-dp-size-in', (v) => {
      const dpObj = ensureDeathParticles();
      dpObj.Size = Math.min(2, Math.max(0.01, v));
    });
    bindNum('#mo-dp-life-in', (v) => {
      const dpObj = ensureDeathParticles();
      dpObj.Life = Math.min(5, Math.max(0.1, v));
    });
    bindNum('#mo-dp-radius-in', (v) => {
      const dpObj = ensureDeathParticles();
      dpObj.Radius = Math.min(4, Math.max(0, v));
    });

    const dpColorPicker = this.container.querySelector('#mo-dp-color-picker') as HTMLInputElement | null;
    const dpCr = this.container.querySelector('#mo-dp-color-r') as HTMLInputElement | null;
    const dpCg = this.container.querySelector('#mo-dp-color-g') as HTMLInputElement | null;
    const dpCb = this.container.querySelector('#mo-dp-color-b') as HTMLInputElement | null;

    const syncDpColor = (r: number, g: number, b: number) => {
      const dpObj = ensureDeathParticles();
      dpObj.Color = {
        r: Math.min(255, Math.max(0, Math.round(r))),
        g: Math.min(255, Math.max(0, Math.round(g))),
        b: Math.min(255, Math.max(0, Math.round(b))),
      };
      const hex = `#${[dpObj.Color.r, dpObj.Color.g, dpObj.Color.b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
      if (dpColorPicker) dpColorPicker.value = hex;
      if (dpCr) dpCr.value = String(dpObj.Color.r);
      if (dpCg) dpCg.value = String(dpObj.Color.g);
      if (dpCb) dpCb.value = String(dpObj.Color.b);
      this.saveMobChanges('Update DeathParticles Color');
      this.updatePreviewMob();
    };

    const handleColorPicker = () => {
      if (!dpColorPicker) return;
      const hex = dpColorPicker.value;
      if (hex && hex.startsWith('#') && hex.length === 7) {
        syncDpColor(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));
      }
    };
    dpColorPicker?.addEventListener('input', handleColorPicker);
    dpColorPicker?.addEventListener('change', handleColorPicker);

    [dpCr, dpCg, dpCb].forEach((el) => {
      el?.addEventListener('change', () => {
        syncDpColor(Number(dpCr?.value || 0), Number(dpCg?.value || 0), Number(dpCb?.value || 0));
      });
    });

    // Spawn rules
    const ensureSpawn = (): MobSpawnJSON => {
      if (!m.Spawn) {
        m.Spawn = { Enabled: true, Chance: 50, MaxLightLevel: 7, MaxTotal: 10 };
      }
      return m.Spawn;
    };

    const spEnabledChk = this.container.querySelector('#mo-sp-enabled-chk') as HTMLInputElement | null;
    spEnabledChk?.addEventListener('change', () => {
      const spawn = ensureSpawn();
      spawn.Enabled = spEnabledChk.checked;
      this.saveMobChanges('Toggle Spawn Enabled');
    });

    bindNum('#mo-sp-chance-in', (v) => {
      const spawn = ensureSpawn();
      spawn.Chance = Math.min(100, Math.max(0, v));
    });
    bindNum('#mo-sp-light-in', (v) => {
      const spawn = ensureSpawn();
      spawn.MaxLightLevel = Math.min(15, Math.max(0, Math.round(v)));
    });
    bindNum('#mo-sp-maxtot-in', (v) => {
      const spawn = ensureSpawn();
      spawn.MaxTotal = Math.max(1, Math.round(v));
    });
  }

  private saveMobChanges(description: string): void {
    if (!this.selectedId) return;
    const m = this.store.entities.mobs.get(this.selectedId);
    if (!m) return;

    const filePath = `Mobs/${this.selectedId}.json`;
    this.store.pushEntityChange({
      kind: 'mob',
      entityId: this.selectedId,
      filePath,
      description,
      before: JSON.parse(JSON.stringify(m)),
      after: JSON.parse(JSON.stringify(m)),
    });
  }

}
