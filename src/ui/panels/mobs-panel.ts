import type { EntryActions } from '../mod/mod-state';
import {
  resolveMobAsset,
  type MobDeathParticlesJSON,
  type MobJSON,
  type MobPartJSON,
  type MobSoundsJSON,
  type MobSpawnJSON,
  type MobVariantJSON,
  type MobVectorJSON,
} from '../../core/mobs';
import type { RGBColor } from '../../core/items';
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
import { getVersionProfile } from '../../schema/versions';
import { escapeHtml } from '../../core/syntax-highlight';
import { sanitizeExternalHttpUrl, wikiPageUrl } from '../../core/wiki-export';
import { getActiveWikiPreset, loadWikiAddonPrefs } from '../../core/wiki-prefs';

type SubsecName = 'Combat' | 'Gun' | 'Beam' | 'Launcher' | 'Homing' | 'Glow';
type ExtraParticleKey = 'StunParticles' | 'AlertParticles' | 'LaunchParticles';
type PartVecKey = 'Pivot' | 'Rotation' | 'OpenRotation' | 'ClosedRotation' | 'FoldedOffset' | 'FoldedRotation';

interface SubFieldSpec {
  key: string;
  kind: 'num' | 'str' | 'bool' | 'rgb';
  step?: string;
  placeholder?: string;
}

const SUBSEC_SPECS: ReadonlyArray<{
  name: SubsecName;
  title: string;
  defaults: () => Record<string, unknown>;
  fields: readonly SubFieldSpec[];
}> = [
  {
    name: 'Combat',
    title: 'Combat AI (0.1.6)',
    defaults: () => ({ MinRange: 4, PreferredRange: 8, MaxRange: 14, StrafeSpeed: 3.8, OpensDoors: true }),
    fields: [
      { key: 'MinRange', kind: 'num', step: '0.5' },
      { key: 'PreferredRange', kind: 'num', step: '0.5' },
      { key: 'MaxRange', kind: 'num', step: '0.5' },
      { key: 'StrafeSpeed', kind: 'num', step: '0.1' },
      { key: 'RepositionInterval', kind: 'num', step: '0.1' },
      { key: 'ThreatRadius', kind: 'num', step: '0.5' },
      { key: 'DodgeChance', kind: 'num', step: '1' },
      { key: 'DodgeCooldown', kind: 'num', step: '0.1' },
      { key: 'DodgeSpeed', kind: 'num', step: '0.5' },
      { key: 'DodgeTime', kind: 'num', step: '0.05' },
      { key: 'SearchTime', kind: 'num', step: '0.5' },
      { key: 'WakeTime', kind: 'num', step: '0.1' },
      { key: 'OpensDoors', kind: 'bool' },
      { key: 'AlertAlliesRange', kind: 'num', step: '1' },
      { key: 'HearShotsRange', kind: 'num', step: '1' },
      { key: 'HearBlocksRange', kind: 'num', step: '1' },
      { key: 'RushHealth', kind: 'num', step: '1' },
      { key: 'RushRange', kind: 'num', step: '0.5' },
      { key: 'RetreatDamage', kind: 'num', step: '1' },
      { key: 'RetreatTime', kind: 'num', step: '0.1' },
      { key: 'InterceptRange', kind: 'num', step: '0.5' },
      { key: 'NeedleInterceptRange', kind: 'num', step: '0.5' },
      { key: 'NeedleReactionTime', kind: 'num', step: '0.05' },
      { key: 'NeedleInterceptChance', kind: 'num', step: '1' },
      { key: 'NeedleSpread', kind: 'num', step: '0.5' },
    ],
  },
  {
    name: 'Gun',
    title: 'Ranged Gun Burst (0.1.6)',
    defaults: () => ({ Projectile: 'p_guard_bolt', BurstCount: 4, ShotInterval: 0.12, BurstCooldown: 1.1, Range: 26 }),
    fields: [
      { key: 'Projectile', kind: 'str', placeholder: 'p_guard_bolt' },
      { key: 'BurstCount', kind: 'num', step: '1' },
      { key: 'ShotInterval', kind: 'num', step: '0.02' },
      { key: 'BurstCooldown', kind: 'num', step: '0.1' },
      { key: 'HeatPerShot', kind: 'num', step: '0.01' },
      { key: 'CoolRate', kind: 'num', step: '0.01' },
      { key: 'OverheatTime', kind: 'num', step: '0.25' },
      { key: 'Spread', kind: 'num', step: '0.5' },
      { key: 'Lead', kind: 'num', step: '0.1' },
      { key: 'Range', kind: 'num', step: '1' },
      { key: 'AimCone', kind: 'num', step: '1' },
      { key: 'MuzzleOffset', kind: 'num', step: '0.05' },
    ],
  },
  {
    name: 'Beam',
    title: 'Searchlight Beam (0.1.6)',
    defaults: () => ({ Range: 14, Angle: 24, Intensity: 1.6, Offset: 0.45, Color: { r: 255, g: 236, b: 200 } }),
    fields: [
      { key: 'Range', kind: 'num', step: '1' },
      { key: 'Angle', kind: 'num', step: '1' },
      { key: 'Intensity', kind: 'num', step: '0.1' },
      { key: 'Offset', kind: 'num', step: '0.05' },
      { key: 'DarkLevel', kind: 'num', step: '0.05' },
      { key: 'Color', kind: 'rgb' },
    ],
  },
  {
    name: 'Launcher',
    title: 'Swarm Launcher (0.1.6)',
    defaults: () => ({ Mob: 'swarm_needle', Count: 5, FirstDelay: 1.2, Interval: 1.8, BurstRadius: 3, BurstDamage: 24 }),
    fields: [
      { key: 'Mob', kind: 'str', placeholder: 'swarm_needle' },
      { key: 'Count', kind: 'num', step: '1' },
      { key: 'FirstDelay', kind: 'num', step: '0.1' },
      { key: 'Interval', kind: 'num', step: '0.1' },
      { key: 'BurstDelay', kind: 'num', step: '0.1' },
      { key: 'Offset', kind: 'num', step: '0.05' },
      { key: 'BurstRange', kind: 'num', step: '0.5' },
      { key: 'BurstRadius', kind: 'num', step: '0.5' },
      { key: 'BurstDamage', kind: 'num', step: '1' },
      { key: 'BurstKnockback', kind: 'num', step: '0.5' },
      { key: 'UnfiredDrop', kind: 'str', placeholder: 'swarm_needle_spine' },
    ],
  },
  {
    name: 'Homing',
    title: 'Homing Flight (0.1.6)',
    defaults: () => ({ LaunchSpeed: 3, Acceleration: 8, TurnRate: 100, HitDistance: 0.8, LifeTime: 8 }),
    fields: [
      { key: 'LaunchSpeed', kind: 'num', step: '0.5' },
      { key: 'Acceleration', kind: 'num', step: '0.5' },
      { key: 'TurnRate', kind: 'num', step: '5' },
      { key: 'TurnAcceleration', kind: 'num', step: '5' },
      { key: 'HitDistance', kind: 'num', step: '0.1' },
      { key: 'LifeTime', kind: 'num', step: '0.5' },
      { key: 'ArmTime', kind: 'num', step: '0.05' },
      { key: 'Knockback', kind: 'num', step: '0.5' },
      { key: 'Spread', kind: 'num', step: '0.1' },
    ],
  },
  {
    name: 'Glow',
    title: 'Emissive Glow & Eye Meshes (0.1.6)',
    defaults: () => ({
      EyeModel: '',
      DormantColor: { r: 90, g: 14, b: 10 },
      SearchColor: { r: 255, g: 150, b: 40 },
      AlertColor: { r: 255, g: 25, b: 15 },
    }),
    fields: [
      { key: 'EyeModel', kind: 'str', placeholder: 'Resources/Models/Mobs/security_guard_eye.obj' },
      { key: 'ThrusterModel', kind: 'str', placeholder: 'Resources/Models/Mobs/security_guard_thrusters.obj' },
      { key: 'DormantColor', kind: 'rgb' },
      { key: 'SearchColor', kind: 'rgb' },
      { key: 'AlertColor', kind: 'rgb' },
      { key: 'ThrusterColor', kind: 'rgb' },
    ],
  },
];

const EXTRA_PARTICLES: ReadonlyArray<{ key: ExtraParticleKey; label: string }> = [
  { key: 'StunParticles', label: 'Stun Particles (0.1.6)' },
  { key: 'AlertParticles', label: 'Alert Particles (0.1.6)' },
  { key: 'LaunchParticles', label: 'Launch Particles (0.1.6)' },
];

const PART_VECS: readonly PartVecKey[] = [
  'Pivot',
  'Rotation',
  'OpenRotation',
  'ClosedRotation',
  'FoldedOffset',
  'FoldedRotation',
];

function isRec(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function rgbToHex(c: Partial<RGBColor> | undefined, fallback = '#ffffff'): string {
  if (!c || typeof c !== 'object') return fallback;
  const ch = (v: unknown) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0');
  return `#${ch(c.r)}${ch(c.g)}${ch(c.b)}`;
}

function readAxis(vec: MobVectorJSON | undefined, axis: 'X' | 'Y' | 'Z'): number {
  if (!vec) return 0;
  const lower = axis.toLowerCase() as 'x' | 'y' | 'z';
  const raw = vec[axis] ?? vec[lower];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
}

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
        if (kind === 'mob' || kind === 'workspace' || kind === 'meta') {
          if (detail?.entityId && kind === 'mob') {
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
    this.store.seedMissingEntityBaselines();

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
            <span>Mobs <small style="color:var(--dim);font-weight:400;">(${escapeHtml(this.store.entities.mobs.size)})</small></span>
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
              <div class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(k)}, ${escapeHtml(String(m.Behaviour || 'parasite'))}, HP ${escapeHtml(m.Health)}</div>
            </div>
            ${safeWikiHref ? `<a class="dcc-wiki-link" href="${escapeHtml(safeWikiHref)}" target="_blank" rel="noopener noreferrer" title="Open ${escapeHtml(displayName)} on Wiki (new tab)" style="font-size:10.5px;color:#6bb3ff;text-decoration:none;padding:1px 4px;border-radius:2px;flex-shrink:0;">&#8599;</a>` : ''}
          </div>
        `;
      })
      .join('');
  }

  private renderChipList(items: readonly string[], delClass: string): string {
    if (!items.length) return '<span style="color:var(--dim);font-size:11px;">None</span>';
    return items
      .map(
        (id, idx) => `
        <span class="mono" style="display:inline-flex;align-items:center;gap:4px;background:var(--panel2);border:1px solid var(--line2);padding:1px 6px;border-radius:2px;font-size:10.5px;">
          ${escapeHtml(id)}
          <button type="button" class="${delClass}" data-idx="${idx}" style="background:none;border:0;color:var(--dim);cursor:pointer;padding:0 2px;min-height:14px;">&times;</button>
        </span>`,
      )
      .join('');
  }

  private renderSubsecHtml(m: MobJSON): string {
    const rec = m as Record<string, unknown>;
    return SUBSEC_SPECS.map((spec) => {
      const subObj = isRec(rec[spec.name]) ? (rec[spec.name] as Record<string, unknown>) : null;
      const header = `
        <div class="dcc-sec-hdr">
          <span>${escapeHtml(spec.title)}</span>
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <label style="display:inline-flex;align-items:center;gap:3px;font-size:10.5px;text-transform:none;font-weight:400;cursor:pointer;">
              <input type="checkbox" class="mo-subsec-toggle" data-subsec="${escapeHtml(spec.name)}" ${subObj ? 'checked' : ''} />
              Enabled
            </label>
            <span class="chev">▾</span>
          </span>
        </div>`;
      if (!subObj) {
        return header + `<div class="dcc-sec-body" style="padding:4px 8px;font-size:10.5px;color:var(--dim);">Section unset. Enable to configure ${escapeHtml(spec.name)}.</div>`;
      }
      const rows = spec.fields
        .map((f) => {
          const val = subObj[f.key];
          if (f.kind === 'bool') {
            return `<div class="dcc-prop-row" data-help-field="${escapeHtml(f.key)}"><span class="dcc-prop-label">${escapeHtml(f.key)}</span><div class="dcc-prop-val"><input type="checkbox" id="mo-sub-${escapeHtml(spec.name)}-${escapeHtml(f.key)}" class="mo-sub-bool" data-subsec="${escapeHtml(spec.name)}" data-key="${escapeHtml(f.key)}" ${val === true ? 'checked' : ''} /></div></div>`;
          }
          if (f.kind === 'str') {
            return `<div class="dcc-prop-row" data-help-field="${escapeHtml(f.key)}"><span class="dcc-prop-label">${escapeHtml(f.key)}</span><div class="dcc-prop-val"><input type="text" id="mo-sub-${escapeHtml(spec.name)}-${escapeHtml(f.key)}" class="mo-sub-str" data-subsec="${escapeHtml(spec.name)}" data-key="${escapeHtml(f.key)}" value="${escapeHtml(String(val ?? ''))}" placeholder="${escapeHtml(f.placeholder ?? '')}" /></div></div>`;
          }
          if (f.kind === 'rgb') {
            const col = isRec(val) ? (val as Partial<RGBColor>) : { r: 255, g: 255, b: 255 };
            const hex = rgbToHex(col);
            return `<div class="dcc-prop-row" data-help-field="${escapeHtml(f.key)}"><span class="dcc-prop-label">${escapeHtml(f.key)}</span><div class="dcc-prop-val">
              <input type="color" class="mo-sub-rgb-picker" data-subsec="${escapeHtml(spec.name)}" data-key="${escapeHtml(f.key)}" value="${hex}" style="width:22px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex-shrink:0;" />
              <div class="dcc-vec3">
                <label class="st-axis ax"><span>R</span><input type="number" class="mo-sub-rgb-ch" data-subsec="${escapeHtml(spec.name)}" data-key="${escapeHtml(f.key)}" data-ch="r" min="0" max="255" value="${Number(col.r ?? 255)}" /></label>
                <label class="st-axis ay"><span>G</span><input type="number" class="mo-sub-rgb-ch" data-subsec="${escapeHtml(spec.name)}" data-key="${escapeHtml(f.key)}" data-ch="g" min="0" max="255" value="${Number(col.g ?? 255)}" /></label>
                <label class="st-axis az"><span>B</span><input type="number" class="mo-sub-rgb-ch" data-subsec="${escapeHtml(spec.name)}" data-key="${escapeHtml(f.key)}" data-ch="b" min="0" max="255" value="${Number(col.b ?? 255)}" /></label>
              </div>
            </div></div>`;
          }
          return `<div class="dcc-prop-row" data-help-field="${escapeHtml(f.key)}"><span class="dcc-prop-label">${escapeHtml(f.key)}</span><div class="dcc-prop-val"><input type="number" id="mo-sub-${escapeHtml(spec.name)}-${escapeHtml(f.key)}" class="mo-sub-num" data-subsec="${escapeHtml(spec.name)}" data-key="${escapeHtml(f.key)}" step="${escapeHtml(f.step ?? '0.1')}" value="${typeof val === 'number' ? val : 0}" /></div></div>`;
        })
        .join('');
      return `${header}<div class="dcc-sec-body dcc-prop-grid" data-help-section="${escapeHtml(spec.name)}">${rows}</div>`;
    }).join('');
  }

  private renderPartsAndVariantsHtml(m: MobJSON): string {
    const parts = Array.isArray(m.Parts) ? m.Parts : [];
    const variants = Array.isArray(m.Variants) ? m.Variants : [];

    const vecRow = (idx: number, vecKey: PartVecKey, vec: MobVectorJSON | undefined) => `
      <div class="dcc-prop-row" data-help-field="${vecKey}">
        <span class="dcc-prop-label">${vecKey}</span>
        <div class="dcc-prop-val">
          <div class="dcc-vec3">
            <label class="st-axis ax"><span>X</span><input type="number" id="mo-part-${idx}-${vecKey}-X" class="mo-part-vec" data-idx="${idx}" data-vec="${vecKey}" data-axis="X" step="0.02" value="${readAxis(vec, 'X')}" /></label>
            <label class="st-axis ay"><span>Y</span><input type="number" id="mo-part-${idx}-${vecKey}-Y" class="mo-part-vec" data-idx="${idx}" data-vec="${vecKey}" data-axis="Y" step="0.02" value="${readAxis(vec, 'Y')}" /></label>
            <label class="st-axis az"><span>Z</span><input type="number" id="mo-part-${idx}-${vecKey}-Z" class="mo-part-vec" data-idx="${idx}" data-vec="${vecKey}" data-axis="Z" step="0.02" value="${readAxis(vec, 'Z')}" /></label>
          </div>
        </div>
      </div>`;

    const partsCards = parts
      .map(
        (p, idx) => `
        <div class="mo-part-card" data-part-idx="${idx}" style="grid-column:1 / -1;border:1px solid var(--line2);background:var(--panel2);margin:3px 6px;border-radius:2px;">
          <div style="display:flex;align-items:center;justify-content:space-between;padding:3px 6px;border-bottom:1px solid var(--line);font-size:10.5px;">
            <strong class="mono">Part #${idx + 1}</strong>
            <button type="button" class="mo-del-part-btn dcc-icon-btn btn-danger" data-idx="${idx}" style="padding:0 5px;font-size:10px;">Remove</button>
          </div>
          <div class="dcc-prop-grid" data-help-section="Parts">
            <div class="dcc-prop-row" data-help-field="Model">
              <span class="dcc-prop-label">Model</span>
              <div class="dcc-prop-val"><input type="text" class="mo-part-model" data-idx="${idx}" value="${escapeHtml(p.Model ?? '')}" placeholder="Resources/Models/Mobs/part.obj" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Trigger">
              <span class="dcc-prop-label">Trigger</span>
              <div class="dcc-prop-val"><input type="text" class="mo-part-trigger" data-idx="${idx}" value="${escapeHtml(p.Trigger ?? '')}" placeholder="grip, hang..." /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Sway">
              <span class="dcc-prop-label">Sway</span>
              <div class="dcc-prop-val"><input type="number" class="mo-part-sway" data-idx="${idx}" step="0.5" value="${escapeHtml(p.Sway ?? 0)}" /></div>
            </div>
            ${PART_VECS.map((vk) => vecRow(idx, vk, p[vk])).join('')}
          </div>
        </div>`,
      )
      .join('');

    const variantCards = variants
      .map(
        (v, idx) => `
        <div class="mo-variant-card" data-variant-idx="${idx}" style="grid-column:1 / -1;border:1px solid var(--line2);background:var(--panel2);margin:3px 6px;border-radius:2px;">
          <div style="display:flex;align-items:center;justify-content:space-between;padding:3px 6px;border-bottom:1px solid var(--line);font-size:10.5px;">
            <strong class="mono">Variant #${idx + 1}</strong>
            <button type="button" class="mo-del-var-btn dcc-icon-btn btn-danger" data-idx="${idx}" style="padding:0 5px;font-size:10px;">Remove</button>
          </div>
          <div class="dcc-prop-grid" data-help-section="Variants">
            <div class="dcc-prop-row" data-help-field="Model">
              <span class="dcc-prop-label">Model</span>
              <div class="dcc-prop-val"><input type="text" class="mo-var-model" data-idx="${idx}" value="${escapeHtml(v.Model ?? '')}" placeholder="Resources/Models/Mobs/variant.obj" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Texture">
              <span class="dcc-prop-label">Texture</span>
              <div class="dcc-prop-val"><input type="text" class="mo-var-tex" data-idx="${idx}" value="${escapeHtml(v.Texture ?? '')}" placeholder="optional override .png" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Weight">
              <span class="dcc-prop-label">Weight</span>
              <div class="dcc-prop-val"><input type="number" class="mo-var-weight" data-idx="${idx}" min="0" step="1" value="${escapeHtml(v.Weight ?? 1)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Parts">
              <span class="dcc-prop-label">Parts (JSON)</span>
              <div class="dcc-prop-val"><textarea class="mo-var-parts mono" data-idx="${idx}" rows="2" placeholder="[]">${escapeHtml(v.Parts ? JSON.stringify(v.Parts) : '')}</textarea></div>
            </div>
          </div>
        </div>`,
      )
      .join('');

    return `
      <div id="mo-parts-section">
        <div class="dcc-sec-hdr">
          <span>Articulated Parts [ ${escapeHtml(parts.length)} ]</span>
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <button type="button" id="mo-add-part-btn" class="dcc-icon-btn" style="padding:0 6px;font-size:10px;">${iconSvg('plus', 10)} Add Part</button>
            <span class="chev">▾</span>
          </span>
        </div>
        <div class="dcc-sec-body dcc-prop-grid" data-help-section="Parts">
          ${partsCards || '<div style="grid-column:1 / -1;padding:6px 8px;font-size:10.5px;color:var(--dim);">No articulated parts configured.</div>'}
        </div>
      </div>

      <div id="mo-variants-section">
        <div class="dcc-sec-hdr">
          <span>Model Variants [ ${escapeHtml(variants.length)} ]</span>
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <button type="button" id="mo-add-variant-btn" class="dcc-icon-btn" style="padding:0 6px;font-size:10px;">${iconSvg('plus', 10)} Add Variant</button>
            <span class="chev">▾</span>
          </span>
        </div>
        <div class="dcc-sec-body dcc-prop-grid" data-help-section="Variants">
          ${variantCards || '<div style="grid-column:1 / -1;padding:6px 8px;font-size:10.5px;color:var(--dim);">No variants configured.</div>'}
        </div>
      </div>
    `;
  }

  private renderExtraParticlesHtml(m: MobJSON): string {
    return EXTRA_PARTICLES.map(({ key, label }) => {
      const p = m[key];
      const col = p?.Color ?? { r: 160, g: 210, b: 255 };
      const hex = rgbToHex(col);
      return `
        <div class="dcc-sec-hdr">
          <span>${escapeHtml(label)}</span>
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <label style="display:inline-flex;align-items:center;gap:3px;font-size:10.5px;text-transform:none;font-weight:400;cursor:pointer;">
              <input type="checkbox" class="mo-xpart-toggle" data-pkey="${key}" ${p ? 'checked' : ''} />
              Enabled
            </label>
            <span class="chev">▾</span>
          </span>
        </div>
        ${
          p
            ? `<div class="dcc-sec-body dcc-prop-grid" data-help-section="${key}">
                <div class="dcc-prop-row" data-help-field="Count"><span class="dcc-prop-label">Count</span><div class="dcc-prop-val"><input type="number" class="mo-xpart-num" data-pkey="${key}" data-field="Count" min="0" max="200" value="${escapeHtml(p.Count ?? 16)}" /></div></div>
                <div class="dcc-prop-row" data-help-field="Speed"><span class="dcc-prop-label">Speed</span><div class="dcc-prop-val"><input type="number" class="mo-xpart-num" data-pkey="${key}" data-field="Speed" min="0" max="20" step="0.1" value="${escapeHtml(p.Speed ?? 2.0)}" /></div></div>
                <div class="dcc-prop-row" data-help-field="Size"><span class="dcc-prop-label">Size</span><div class="dcc-prop-val"><input type="number" class="mo-xpart-num" data-pkey="${key}" data-field="Size" min="0.01" max="2" step="0.01" value="${escapeHtml(p.Size ?? 0.08)}" /></div></div>
                <div class="dcc-prop-row" data-help-field="Life"><span class="dcc-prop-label">Life</span><div class="dcc-prop-val"><input type="number" class="mo-xpart-num" data-pkey="${key}" data-field="Life" min="0.1" max="5" step="0.05" value="${escapeHtml(p.Life ?? 0.6)}" /></div></div>
                <div class="dcc-prop-row" data-help-field="Radius"><span class="dcc-prop-label">Radius</span><div class="dcc-prop-val"><input type="number" class="mo-xpart-num" data-pkey="${key}" data-field="Radius" min="0" max="4" step="0.05" value="${escapeHtml(p.Radius ?? 0.3)}" /></div></div>
                <div class="dcc-prop-row" data-help-field="Color"><span class="dcc-prop-label">Color (RGB)</span><div class="dcc-prop-val">
                  <input type="color" class="mo-xpart-picker" data-pkey="${key}" value="${hex}" style="width:22px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex-shrink:0;" />
                  <div class="dcc-vec3">
                    <label class="st-axis ax"><span>R</span><input type="number" class="mo-xpart-rgb" data-pkey="${key}" data-ch="r" min="0" max="255" value="${escapeHtml(col.r)}" /></label>
                    <label class="st-axis ay"><span>G</span><input type="number" class="mo-xpart-rgb" data-pkey="${key}" data-ch="g" min="0" max="255" value="${escapeHtml(col.g)}" /></label>
                    <label class="st-axis az"><span>B</span><input type="number" class="mo-xpart-rgb" data-pkey="${key}" data-ch="b" min="0" max="255" value="${escapeHtml(col.b)}" /></label>
                  </div>
                </div></div>
              </div>`
            : `<div class="dcc-sec-body" style="padding:4px 8px;font-size:10.5px;color:var(--dim);">Section unset.</div>`
        }`;
    }).join('');
  }

  private renderInspectorHtml(): string {
    const m = this.selectedId ? this.store.entities.mobs.get(this.selectedId) : null;
    if (!m) {
      return `<div style="color:var(--dim);text-align:center;padding:24px;font-size:11.5px;">Select or create a mob to inspect.</div>`;
    }

    const curBeh = String(m.Behaviour || 'parasite');
    const allowedBehs = getVersionProfile(this.store.targetVersion).mobBehaviours;
    const behOptions = allowedBehs.includes(curBeh) ? allowedBehs : [curBeh, ...allowedBehs];

    const edible = m.EdibleBlocks ?? [];
    const baitBlocks = m.BaitBlocks ?? [];
    const hostileMobs = m.HostileMobs ?? [];

    const sp = m.Spawn;
    const snd = m.Sounds ?? {};
    const dp = m.DeathParticles ?? {};
    const dpc = dp.Color ?? { r: 255, g: 255, b: 255 };
    const dpHex = rgbToHex(dpc);

    return `
      <!-- Identity & Physicals -->
      <div class="dcc-sec-hdr">
        <span>Identity &amp; Physical Parameters</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row" data-help-field="Id">
          <span class="dcc-prop-label">Mob ID</span>
          <div class="dcc-prop-val"><input type="text" id="mo-id-in" value="${escapeHtml(m.Id)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Name">
          <span class="dcc-prop-label">Display Name</span>
          <div class="dcc-prop-val"><input type="text" id="mo-name-in" value="${escapeHtml(m.Name ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Behaviour">
          <span class="dcc-prop-label">Behaviour</span>
          <div class="dcc-prop-val">
            <select id="mo-behaviour-sel" value="${escapeHtml(curBeh)}">
              ${behOptions.map((b) => `<option value="${escapeHtml(b)}" ${curBeh === b ? 'selected' : ''}>${escapeHtml(b)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="Animation">
          <span class="dcc-prop-label">Animation</span>
          <div class="dcc-prop-val"><input type="text" id="mo-animation-in" value="${escapeHtml(m.Animation ?? '')}" placeholder="organic, mechanical, pulse..." /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Model">
          <span class="dcc-prop-label">Model (.obj)</span>
          <div class="dcc-prop-val"><input type="text" id="mo-model-in" value="${escapeHtml(m.Model ?? '')}" placeholder="Models/Mobs/crawler.obj" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Texture">
          <span class="dcc-prop-label">Texture (.png)</span>
          <div class="dcc-prop-val"><input type="text" id="mo-texture-in" value="${escapeHtml(m.Texture ?? '')}" placeholder="Textures/Mobs/crawler.png" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Scale">
          <span class="dcc-prop-label">Scale</span>
          <div class="dcc-prop-val"><input type="number" id="mo-scale-in" step="0.05" min="0.05" value="${escapeHtml(m.Scale ?? 1.0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Radius">
          <span class="dcc-prop-label">Radius (0.1–0.49)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-radius-in" step="0.01" min="0.05" max="0.49" value="${escapeHtml(m.Radius ?? 0.4)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Electronic">
          <span class="dcc-prop-label">Electronic</span>
          <div class="dcc-prop-val"><input type="checkbox" id="mo-electronic-chk" ${m.Electronic ? 'checked' : ''} /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="IgnoresGravity">
          <span class="dcc-prop-label">IgnoresGravity</span>
          <div class="dcc-prop-val"><input type="checkbox" id="mo-ignores-grav-chk" ${m.IgnoresGravity ? 'checked' : ''} /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Anchored">
          <span class="dcc-prop-label">Anchored</span>
          <div class="dcc-prop-val"><input type="checkbox" id="mo-anchored-chk" ${m.Anchored ? 'checked' : ''} /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Solid">
          <span class="dcc-prop-label">Solid</span>
          <div class="dcc-prop-val"><input type="checkbox" id="mo-solid-chk" ${m.Solid !== false ? 'checked' : ''} /></div>
        </div>
      </div>

      <!-- Combat & Movement -->
      <div class="dcc-sec-hdr">
        <span>Combat &amp; Movement</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row" data-help-field="Health">
          <span class="dcc-prop-label">Health</span>
          <div class="dcc-prop-val"><input type="number" id="mo-health-in" min="1" value="${escapeHtml(m.Health)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="MinDamage">
          <span class="dcc-prop-label">Min Damage</span>
          <div class="dcc-prop-val"><input type="number" id="mo-mindmg-in" min="0" value="${escapeHtml(m.MinDamage ?? 5)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="MaxDamage">
          <span class="dcc-prop-label">Max Damage</span>
          <div class="dcc-prop-val"><input type="number" id="mo-maxdmg-in" min="0" value="${escapeHtml(m.MaxDamage ?? 10)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="AttackRange">
          <span class="dcc-prop-label">Attack Range</span>
          <div class="dcc-prop-val"><input type="number" id="mo-atkrange-in" step="0.1" min="0" value="${escapeHtml(m.AttackRange ?? 1.6)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="AttackCooldown">
          <span class="dcc-prop-label">Attack Cooldown</span>
          <div class="dcc-prop-val"><input type="number" id="mo-atkcd-in" step="0.1" min="0.05" value="${escapeHtml(m.AttackCooldown ?? 1.2)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Speed">
          <span class="dcc-prop-label">Wander Speed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-speed-in" step="0.1" value="${escapeHtml(m.Speed ?? 2.5)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="ChaseSpeed">
          <span class="dcc-prop-label">Chase Speed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-chasespd-in" step="0.1" value="${escapeHtml(m.ChaseSpeed ?? 4.0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="FleeSpeed">
          <span class="dcc-prop-label">Flee Speed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-fleespd-in" step="0.1" value="${escapeHtml(m.FleeSpeed ?? 5.0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="TurnSpeed">
          <span class="dcc-prop-label">Turn Speed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-turnspd-in" step="0.5" value="${escapeHtml(m.TurnSpeed ?? 6.0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="ReturnDistance">
          <span class="dcc-prop-label">Return Distance</span>
          <div class="dcc-prop-val"><input type="number" id="mo-returndist-in" min="0" value="${escapeHtml(m.ReturnDistance ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="HostileMobs" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
          <span class="dcc-prop-label">HostileMobs</span>
          <div class="dcc-prop-val" style="flex-direction:column;align-items:flex-start;gap:4px;">
            <div style="display:flex;flex-wrap:wrap;gap:4px;">${this.renderChipList(hostileMobs, 'mo-del-hostile-btn')}</div>
            <div style="display:flex;gap:4px;width:100%;">
              <input type="text" id="mo-hostile-add-in" placeholder="mob id (e.g. mineral_parasite)" style="flex:1;" />
              <button type="button" id="mo-add-hostile-btn" class="dcc-icon-btn">${iconSvg('plus', 11)} Add</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Sensory Perception & Feeding -->
      <div class="dcc-sec-hdr">
        <span>Sensory Perception &amp; Diet</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row" data-help-field="SightRange">
          <span class="dcc-prop-label">Sight Range</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sight-in" min="0" value="${escapeHtml(m.SightRange ?? 14)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="FieldOfView">
          <span class="dcc-prop-label">Field Of View (deg)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-fov-in" min="0" max="360" value="${escapeHtml(m.FieldOfView ?? 140)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="HearingRange">
          <span class="dcc-prop-label">Hearing Range</span>
          <div class="dcc-prop-val"><input type="number" id="mo-hearing-in" min="0" value="${escapeHtml(m.HearingRange ?? 4)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="DarkSightRange">
          <span class="dcc-prop-label">Dark Sight Range</span>
          <div class="dcc-prop-val"><input type="number" id="mo-darksight-in" min="0" value="${escapeHtml(m.DarkSightRange ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="SneakNoticeRange">
          <span class="dcc-prop-label">SneakNoticeRange</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sneak-in" min="0" step="0.5" value="${escapeHtml(m.SneakNoticeRange ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="ForgetTime">
          <span class="dcc-prop-label">Forget Time (s)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-forget-in" min="0" value="${escapeHtml(m.ForgetTime ?? 4)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="FleeChance">
          <span class="dcc-prop-label">Flee Chance (%)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-flee-in" min="0" max="100" value="${escapeHtml(m.FleeChance ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="EatTime">
          <span class="dcc-prop-label">Eat Time (s)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-eattime-in" min="1" value="${escapeHtml(m.EatTime ?? 3)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="FoodSearchRadius">
          <span class="dcc-prop-label">Food Search Radius</span>
          <div class="dcc-prop-val"><input type="number" id="mo-foodradius-in" min="1" max="32" value="${escapeHtml(m.FoodSearchRadius ?? 8)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="BaitRadius">
          <span class="dcc-prop-label">BaitRadius</span>
          <div class="dcc-prop-val"><input type="number" id="mo-bait-radius-in" min="0" value="${escapeHtml(m.BaitRadius ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="EdibleBlocks" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
          <span class="dcc-prop-label">Edible Blocks</span>
          <div class="dcc-prop-val" style="flex-direction:column;align-items:flex-start;gap:4px;">
            <div style="display:flex;flex-wrap:wrap;gap:4px;">${this.renderChipList(edible, 'mo-del-edible-btn')}</div>
            <button type="button" id="mo-add-edible-btn" class="dcc-icon-btn">${iconSvg('plus', 11)} Add Block</button>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="BaitBlocks" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
          <span class="dcc-prop-label">BaitBlocks</span>
          <div class="dcc-prop-val" style="flex-direction:column;align-items:flex-start;gap:4px;">
            <div style="display:flex;flex-wrap:wrap;gap:4px;">${this.renderChipList(baitBlocks, 'mo-del-bait-btn')}</div>
            <button type="button" id="mo-add-bait-btn" class="dcc-icon-btn">${iconSvg('plus', 11)} Add Bait Block</button>
          </div>
        </div>
      </div>

      <!-- Articulated Parts & Variants (0.1.6) -->
      ${this.renderPartsAndVariantsHtml(m)}

      <!-- 0.1.6 Behaviour Subsystems (Combat, Gun, Beam, Launcher, Homing, Glow) -->
      ${this.renderSubsecHtml(m)}

      <!-- Loot Drop Table & Audio Mappings -->
      <div class="dcc-sec-hdr">
        <span>Loot &amp; Audio Mappings</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid" data-help-section="Sounds">
        <div class="dcc-prop-row" data-help-type="MobJSON" data-help-field="Loot">
          <span class="dcc-prop-label">Loot Table</span>
          <div class="dcc-prop-val">
            <input type="text" id="mo-loot-in" value="${escapeHtml(m.Loot ?? '')}" placeholder="e.g. mineral_parasite" />
            <button type="button" id="mo-loot-pick-btn" class="dcc-icon-btn">...</button>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="Idle">
          <span class="dcc-prop-label">Idle Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-idle-in" value="${escapeHtml(snd.Idle ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Alert">
          <span class="dcc-prop-label">Alert Sound</span>
          <div class="dcc-prop-val">
            <input type="text" id="mo-snd-alert-in" value="${escapeHtml(snd.Alert ?? '')}" />
            <button type="button" id="mo-snd-alert-pick" class="dcc-icon-btn">...</button>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="Bite">
          <span class="dcc-prop-label">Bite Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-bite-in" value="${escapeHtml(snd.Bite ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Hurt">
          <span class="dcc-prop-label">Hurt Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-hurt-in" value="${escapeHtml(snd.Hurt ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Death">
          <span class="dcc-prop-label">Death Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-death-in" value="${escapeHtml(snd.Death ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Eat">
          <span class="dcc-prop-label">Eat Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-eat-in" value="${escapeHtml(snd.Eat ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Shoot">
          <span class="dcc-prop-label">Shoot Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-shoot-in" value="${escapeHtml(snd.Shoot ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Stunned">
          <span class="dcc-prop-label">Stunned Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-stunned-in" value="${escapeHtml(snd.Stunned ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Wake">
          <span class="dcc-prop-label">Wake Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-wake-in" value="${escapeHtml(snd.Wake ?? '')}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Recover">
          <span class="dcc-prop-label">Recover Sound</span>
          <div class="dcc-prop-val"><input type="text" id="mo-snd-recover-in" value="${escapeHtml(snd.Recover ?? '')}" /></div>
        </div>
      </div>

      <!-- Death Particles -->
      <fieldset class="form-fieldset" style="margin:0;padding:0;border:0;background:var(--panel);">
        <legend class="dcc-sec-hdr" style="width:100%;box-sizing:border-box;">Death Particles</legend>
        <div class="dcc-prop-grid" data-help-section="DeathParticles">
          <div class="dcc-prop-row" data-help-field="Count">
            <span class="dcc-prop-label">Count (0–200)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-count-in" min="0" max="200" value="${escapeHtml(dp.Count ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Speed">
            <span class="dcc-prop-label">Speed (0–20)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-speed-in" min="0" max="20" step="0.1" value="${escapeHtml(dp.Speed ?? 2.5)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Size">
            <span class="dcc-prop-label">Size (0.01–2)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-size-in" min="0.01" max="2" step="0.01" value="${escapeHtml(dp.Size ?? 0.12)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Life">
            <span class="dcc-prop-label">Life (0.1–5)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-life-in" min="0.1" max="5" step="0.1" value="${escapeHtml(dp.Life ?? 0.9)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Radius">
            <span class="dcc-prop-label">Radius (0–4)</span>
            <div class="dcc-prop-val"><input type="number" id="mo-dp-radius-in" min="0" max="4" step="0.1" value="${escapeHtml(dp.Radius ?? 0.3)}" /></div>
          </div>
          <div class="dcc-prop-row" data-help-field="Color">
            <span class="dcc-prop-label">Color (RGB)</span>
            <div class="dcc-prop-val">
              <input type="color" id="mo-dp-color-picker" value="${dpHex}" style="width:22px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex-shrink:0;" />
              <div class="dcc-vec3">
                <label class="st-axis ax"><span>R</span><input type="number" id="mo-dp-color-r" min="0" max="255" value="${escapeHtml(dpc.r)}" /></label>
                <label class="st-axis ay"><span>G</span><input type="number" id="mo-dp-color-g" min="0" max="255" value="${escapeHtml(dpc.g)}" /></label>
                <label class="st-axis az"><span>B</span><input type="number" id="mo-dp-color-b" min="0" max="255" value="${escapeHtml(dpc.b)}" /></label>
              </div>
            </div>
          </div>
        </div>
      </fieldset>

      <!-- 0.1.6 Stun / Alert / Launch Particles -->
      ${this.renderExtraParticlesHtml(m)}

      <!-- Natural Spawn Rules -->
      <div class="dcc-sec-hdr">
        <span>Natural Spawning Rules</span>
        <span class="chev">▾</span>
      </div>
      <div class="dcc-sec-body dcc-prop-grid" data-help-section="Spawn">
        <div class="dcc-prop-row" data-help-field="Enabled">
          <span class="dcc-prop-label">Spawn Enabled</span>
          <div class="dcc-prop-val"><input type="checkbox" id="mo-sp-enabled-chk" ${sp?.Enabled ? 'checked' : ''} /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Chance">
          <span class="dcc-prop-label">Chance (0–100%)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-chance-in" min="0" max="100" value="${escapeHtml(sp?.Chance ?? 50)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="MaxLightLevel">
          <span class="dcc-prop-label">Max Light (0–15)</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-light-in" min="0" max="15" value="${escapeHtml(sp?.MaxLightLevel ?? 7)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="MaxTotal">
          <span class="dcc-prop-label">Max Population</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-maxtot-in" min="1" value="${escapeHtml(sp?.MaxTotal ?? 10)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="RequiresCave">
          <span class="dcc-prop-label">RequiresCave</span>
          <div class="dcc-prop-val"><input type="checkbox" id="mo-sp-cave-chk" ${sp?.RequiresCave ? 'checked' : ''} /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="CaveRadius">
          <span class="dcc-prop-label">CaveRadius</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-caveradius-in" min="0" step="1" value="${escapeHtml(sp?.CaveRadius ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Patrols">
          <span class="dcc-prop-label">Patrols</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-patrols-in" min="0" step="1" value="${typeof sp?.Patrols === 'boolean' ? (sp.Patrols ? 1 : 0) : (sp?.Patrols ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="PatrolSpeed">
          <span class="dcc-prop-label">PatrolSpeed</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-patrolspd-in" min="0" step="0.1" value="${escapeHtml(sp?.PatrolSpeed ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Structures">
          <span class="dcc-prop-label">Structures</span>
          <div class="dcc-prop-val"><input type="text" id="mo-sp-structures-in" value="${escapeHtml((sp?.Structures ?? []).join(', '))}" placeholder="derelict_station, abandoned_outpost" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="StructureRange">
          <span class="dcc-prop-label">StructureRange</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-structrange-in" min="0" step="1" value="${escapeHtml(sp?.StructureRange ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="MinPerStructure">
          <span class="dcc-prop-label">MinPerStructure</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-minstruct-in" min="0" step="1" value="${escapeHtml(sp?.MinPerStructure ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="MaxPerStructure">
          <span class="dcc-prop-label">MaxPerStructure</span>
          <div class="dcc-prop-val"><input type="number" id="mo-sp-maxstruct-in" min="0" step="1" value="${escapeHtml(sp?.MaxPerStructure ?? 0)}" /></div>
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
    if (this.preview?.isDisposed) this.preview = null;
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
      'Id', 'Name', 'Behaviour', 'Animation', 'Model', 'Texture', 'Scale', 'Radius',
      'Electronic', 'IgnoresGravity', 'Anchored', 'Solid',
      'Health', 'MinDamage', 'MaxDamage', 'AttackRange', 'AttackCooldown',
      'Speed', 'ChaseSpeed', 'FleeSpeed', 'TurnSpeed', 'ReturnDistance', 'HostileMobs',
      'SightRange', 'FieldOfView', 'HearingRange', 'DarkSightRange', 'SneakNoticeRange',
      'ForgetTime', 'FleeChance', 'WatchChance',
      'EatTime', 'FoodSearchRadius', 'MealIntervalMin', 'MealIntervalMax',
      'MealNearDistance', 'MealFarDistance', 'EdibleBlocks', 'BaitBlocks', 'BaitRadius',
      'Parts', 'Variants', 'Combat', 'Gun', 'Beam', 'Glow', 'Launcher', 'Homing',
      'Loot', 'Sounds', 'DeathParticles', 'StunParticles', 'AlertParticles', 'LaunchParticles', 'Spawn',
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

  /**
   * The list actions of this section (mobs; they have no order, so no Move Up / Down). The section's buttons and the Mod IDE commands (`mod.entry.*`,
   * src/ui/mod/mod-commands.ts) both run these.
   */
  entryActions(): EntryActions {
    const selected = () => Boolean(this.selectedId && this.store.entities.mobs.has(this.selectedId));
    return {
      // The preview's Reset button: back to the default camera.
      reset: { enabled: () => Boolean(this.preview), run: () => this.preview?.resetCamera() },
      new: {
        enabled: () => true,
        run: () => {
          const baseId = 'new_mob';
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
        },
      },
      duplicate: {
        enabled: selected,
        run: () => {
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
        },
      },
      delete: {
        enabled: selected,
        run: () => {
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
        },
      },
    };
  }

  private bindEvents(): void {
    const searchIn = this.container.querySelector('#mo-search-in') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.filterText = searchIn.value.trim();
      const listEl = this.container.querySelector('#mo-list-container');
      if (listEl) listEl.innerHTML = this.renderListItemsHtml();
      this.bindListClicks();
    });

    this.bindListClicks();

    // New Mob
    const entry = this.entryActions();
    this.container.querySelector<HTMLElement>('#mo-new-btn')?.addEventListener('click', () => entry.new?.run());

    // Duplicate
    this.container.querySelector<HTMLElement>('#mo-dup-btn')?.addEventListener('click', () => entry.duplicate?.run());

    // Delete
    this.container.querySelector<HTMLElement>('#mo-del-btn')?.addEventListener('click', () => entry.delete?.run());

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
      const files = Array.from(assetFileIn.files);
      assetFileIn.value = ''; // so picking the same files again still fires change
      const m = this.selectedId ? this.store.entities.mobs.get(this.selectedId) : null;
      void this.store.loadMobAssetFiles(files, m).then((msg) => this.cb.onStatus(msg));
    });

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
    rawBtn?.addEventListener('click', () => this.openRawJson());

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
        const beforeSnap = JSON.parse(JSON.stringify(m)) as MobJSON;
        m.Id = newId;
        this.store.entities.mobs.delete(oldId);
        this.store.entities.mobs.set(newId, m);
        this.selectedId = newId;
        this.store.pushEntityChange({
          kind: 'mob',
          entityId: newId,
          previousEntityId: oldId,
          filePath: `Mobs/${newId}.json`,
          previousFilePath: `Mobs/${oldId}.json`,
          description: `Rename mob ${oldId} to ${newId}`,
          before: beforeSnap,
          after: JSON.parse(JSON.stringify(m)) as MobJSON,
        });
        this.render();
      }
    });

    const nameIn = this.container.querySelector('#mo-name-in') as HTMLInputElement | null;
    nameIn?.addEventListener('change', () => {
      m.Name = nameIn.value.trim();
      this.saveMobChanges('Update Name');
    });

    const behSel = this.container.querySelector('#mo-behaviour-sel') as HTMLSelectElement | null;
    behSel?.addEventListener('change', () => {
      m.Behaviour = behSel.value;
      this.saveMobChanges(`Update Behaviour to ${behSel.value}`);
      this.updatePreviewMob();
      this.render();
    });

    const animIn = this.container.querySelector('#mo-animation-in') as HTMLInputElement | null;
    animIn?.addEventListener('change', () => {
      const v = animIn.value.trim();
      if (v) m.Animation = v;
      else delete m.Animation;
      this.saveMobChanges('Update Animation');
      this.updatePreviewMob();
    });

    const modelIn = this.container.querySelector('#mo-model-in') as HTMLInputElement | null;
    modelIn?.addEventListener('change', () => {
      m.Model = modelIn.value.trim();
      this.saveMobChanges('Update Model');
      this.updatePreviewMob();
    });

    const texIn = this.container.querySelector('#mo-texture-in') as HTMLInputElement | null;
    texIn?.addEventListener('change', () => {
      m.Texture = texIn.value.trim();
      this.saveMobChanges('Update Texture');
      this.updatePreviewMob();
    });

    const bindBool = (sel: string, apply: (checked: boolean) => void) => {
      const el = this.container.querySelector(sel) as HTMLInputElement | null;
      el?.addEventListener('change', () => {
        apply(el.checked);
        this.saveMobChanges(`Toggle ${sel}`);
      });
    };
    bindBool('#mo-electronic-chk', (v) => { if (v) m.Electronic = true; else delete m.Electronic; });
    bindBool('#mo-ignores-grav-chk', (v) => { if (v) m.IgnoresGravity = true; else delete m.IgnoresGravity; });
    bindBool('#mo-anchored-chk', (v) => { if (v) m.Anchored = true; else delete m.Anchored; });
    bindBool('#mo-solid-chk', (v) => { if (!v) m.Solid = false; else delete m.Solid; });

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
    bindNum('#mo-atkrange-in', (v) => { m.AttackRange = Math.max(0, v); });
    bindNum('#mo-atkcd-in', (v) => { m.AttackCooldown = Math.max(0.05, v); });

    bindNum('#mo-speed-in', (v) => { m.Speed = v; });
    bindNum('#mo-chasespd-in', (v) => { m.ChaseSpeed = v; });
    bindNum('#mo-fleespd-in', (v) => { m.FleeSpeed = v; });
    bindNum('#mo-turnspd-in', (v) => { m.TurnSpeed = v; });
    bindNum('#mo-returndist-in', (v) => { m.ReturnDistance = Math.max(0, v); });

    bindNum('#mo-sight-in', (v) => { m.SightRange = Math.max(0, v); });
    bindNum('#mo-fov-in', (v) => { m.FieldOfView = Math.min(360, Math.max(0, v)); });
    bindNum('#mo-hearing-in', (v) => { m.HearingRange = Math.max(0, v); });
    bindNum('#mo-darksight-in', (v) => { m.DarkSightRange = Math.max(0, v); });
    bindNum('#mo-sneak-in', (v) => { if (v > 0) m.SneakNoticeRange = v; else delete m.SneakNoticeRange; });
    bindNum('#mo-forget-in', (v) => { m.ForgetTime = Math.max(0, v); });
    bindNum('#mo-flee-in', (v) => { m.FleeChance = Math.min(100, Math.max(0, v)); });
    bindNum('#mo-eattime-in', (v) => { m.EatTime = Math.max(1, v); });
    bindNum('#mo-foodradius-in', (v) => { m.FoodSearchRadius = Math.min(32, Math.max(1, v)); });
    bindNum('#mo-bait-radius-in', (v) => { if (v > 0) m.BaitRadius = v; else delete m.BaitRadius; });

    // HostileMobs list
    const hostileIn = this.container.querySelector('#mo-hostile-add-in') as HTMLInputElement | null;
    this.container.querySelector('#mo-add-hostile-btn')?.addEventListener('click', () => {
      const targetId = hostileIn?.value.trim();
      if (!targetId) return;
      m.HostileMobs = m.HostileMobs ?? [];
      if (!m.HostileMobs.includes(targetId)) {
        m.HostileMobs.push(targetId);
        this.saveMobChanges(`Add hostile mob ${targetId}`);
        this.render();
      }
    });
    this.container.querySelectorAll<HTMLElement>('.mo-del-hostile-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        if (m.HostileMobs && idx >= 0 && idx < m.HostileMobs.length) {
          m.HostileMobs.splice(idx, 1);
          if (m.HostileMobs.length === 0) delete m.HostileMobs;
          this.saveMobChanges('Remove hostile mob');
          this.render();
        }
      });
    });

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

    // BaitBlocks
    const addBaitBtn = this.container.querySelector('#mo-add-bait-btn') as HTMLElement | null;
    addBaitBtn?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'block' });
      if (picked) {
        m.BaitBlocks = m.BaitBlocks ?? [];
        if (!m.BaitBlocks.includes(picked)) {
          m.BaitBlocks.push(picked);
          this.saveMobChanges(`Add bait block ${picked}`);
          this.render();
        }
      }
    });
    this.container.querySelectorAll<HTMLElement>('.mo-del-bait-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        if (m.BaitBlocks && idx >= 0 && idx < m.BaitBlocks.length) {
          m.BaitBlocks.splice(idx, 1);
          if (m.BaitBlocks.length === 0) delete m.BaitBlocks;
          this.saveMobChanges('Delete bait block');
          this.render();
        }
      });
    });

    // Parts[] bindings
    this.container.querySelector('#mo-add-part-btn')?.addEventListener('click', () => {
      const nextPart: MobPartJSON = {
        Model: 'Resources/Models/Mobs/part.obj',
        Pivot: { X: 0, Y: 0, Z: 0 },
      };
      m.Parts = [...(m.Parts ?? []), nextPart];
      this.saveMobChanges('Add mob part');
      this.updatePreviewMob();
      this.render();
    });
    this.container.querySelectorAll<HTMLElement>('.mo-del-part-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        if (m.Parts && idx >= 0 && idx < m.Parts.length) {
          m.Parts.splice(idx, 1);
          if (m.Parts.length === 0) delete m.Parts;
          this.saveMobChanges(`Remove mob part #${idx + 1}`);
          this.updatePreviewMob();
          this.render();
        }
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-part-model').forEach((el) => {
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.idx);
        const part = m.Parts?.[idx];
        if (!part) return;
        part.Model = el.value.trim();
        this.saveMobChanges(`Update Part #${idx + 1} Model`);
        this.updatePreviewMob();
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-part-trigger').forEach((el) => {
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.idx);
        const part = m.Parts?.[idx];
        if (!part) return;
        if (el.value.trim()) part.Trigger = el.value.trim();
        else delete part.Trigger;
        this.saveMobChanges(`Update Part #${idx + 1} Trigger`);
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-part-sway').forEach((el) => {
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.idx);
        const part = m.Parts?.[idx];
        if (!part) return;
        const v = Number(el.value);
        if (Number.isFinite(v) && v !== 0) part.Sway = v;
        else delete part.Sway;
        this.saveMobChanges(`Update Part #${idx + 1} Sway`);
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-part-vec').forEach((el) => {
      el.addEventListener('change', () => {
        const idx = Number(el.dataset.idx);
        const vecKey = el.dataset.vec as PartVecKey | undefined;
        const axis = el.dataset.axis as 'X' | 'Y' | 'Z' | undefined;
        const part = m.Parts?.[idx];
        if (!part || !vecKey || !axis) return;
        const cur: MobVectorJSON = part[vecKey] ? { ...part[vecKey] } : { X: 0, Y: 0, Z: 0 };
        cur[axis] = Number(el.value) || 0;
        part[vecKey] = cur;
        this.saveMobChanges(`Update Part #${idx + 1} ${vecKey}.${axis}`);
        this.updatePreviewMob();
      });
    });

    // Variants[] bindings
    this.container.querySelector('#mo-add-variant-btn')?.addEventListener('click', () => {
      const nextVar: MobVariantJSON = {
        Model: m.Model || 'Resources/Models/Mobs/variant.obj',
        Weight: 1,
      };
      m.Variants = [...(m.Variants ?? []), nextVar];
      this.saveMobChanges('Add mob variant');
      this.updatePreviewMob();
      this.render();
    });
    this.container.querySelectorAll<HTMLElement>('.mo-del-var-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        if (m.Variants && idx >= 0 && idx < m.Variants.length) {
          m.Variants.splice(idx, 1);
          if (m.Variants.length === 0) delete m.Variants;
          this.saveMobChanges(`Remove mob variant #${idx + 1}`);
          this.updatePreviewMob();
          this.render();
        }
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-var-model').forEach((el) => {
      el.addEventListener('change', () => {
        const v = m.Variants?.[Number(el.dataset.idx)];
        if (!v) return;
        if (el.value.trim()) v.Model = el.value.trim();
        else delete v.Model;
        this.saveMobChanges('Update Variant Model');
        this.updatePreviewMob();
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-var-tex').forEach((el) => {
      el.addEventListener('change', () => {
        const v = m.Variants?.[Number(el.dataset.idx)];
        if (!v) return;
        if (el.value.trim()) v.Texture = el.value.trim();
        else delete v.Texture;
        this.saveMobChanges('Update Variant Texture');
        this.updatePreviewMob();
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-var-weight').forEach((el) => {
      el.addEventListener('change', () => {
        const v = m.Variants?.[Number(el.dataset.idx)];
        if (!v) return;
        v.Weight = Math.max(0, Number(el.value) || 0);
        this.saveMobChanges('Update Variant Weight');
      });
    });
    this.container.querySelectorAll<HTMLTextAreaElement>('.mo-var-parts').forEach((ta) => {
      ta.addEventListener('change', () => {
        const v = m.Variants?.[Number(ta.dataset.idx)];
        if (!v) return;
        const txt = ta.value.trim();
        if (!txt) {
          delete v.Parts;
          ta.style.outline = '';
          this.saveMobChanges('Clear Variant Parts');
          return;
        }
        try {
          const parsed: unknown = JSON.parse(txt);
          if (Array.isArray(parsed)) {
            v.Parts = parsed as MobPartJSON[];
            ta.style.outline = '';
            this.saveMobChanges('Update Variant Parts');
            this.updatePreviewMob();
          }
        } catch {
          ta.style.outline = '1px solid var(--bad)';
        }
      });
    });

    // 0.1.6 Subsystems (Combat, Gun, Beam, Launcher, Homing, Glow)
    const mobRec = m as Record<string, unknown>;
    this.container.querySelectorAll<HTMLInputElement>('.mo-subsec-toggle').forEach((chk) => {
      chk.addEventListener('change', () => {
        const subName = chk.dataset.subsec as SubsecName | undefined;
        const spec = SUBSEC_SPECS.find((s) => s.name === subName);
        if (!spec) return;
        if (chk.checked) mobRec[spec.name] = spec.defaults();
        else delete mobRec[spec.name];
        this.saveMobChanges(`${chk.checked ? 'Enable' : 'Disable'} ${spec.name}`);
        this.updatePreviewMob();
        this.render();
      });
    });
    const ensureSub = (subName: string | undefined): Record<string, unknown> | null => {
      const spec = SUBSEC_SPECS.find((s) => s.name === subName);
      if (!spec) return null;
      if (!isRec(mobRec[spec.name])) mobRec[spec.name] = spec.defaults();
      return mobRec[spec.name] as Record<string, unknown>;
    };
    this.container.querySelectorAll<HTMLInputElement>('.mo-sub-num').forEach((el) => {
      el.addEventListener('change', () => {
        const sub = ensureSub(el.dataset.subsec);
        const key = el.dataset.key;
        if (!sub || !key) return;
        sub[key] = Number(el.value) || 0;
        this.saveMobChanges(`Update ${el.dataset.subsec}.${key}`);
        this.updatePreviewMob();
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-sub-str').forEach((el) => {
      el.addEventListener('change', () => {
        const sub = ensureSub(el.dataset.subsec);
        const key = el.dataset.key;
        if (!sub || !key) return;
        if (el.value.trim()) sub[key] = el.value.trim();
        else delete sub[key];
        this.saveMobChanges(`Update ${el.dataset.subsec}.${key}`);
        this.updatePreviewMob();
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-sub-bool').forEach((el) => {
      el.addEventListener('change', () => {
        const sub = ensureSub(el.dataset.subsec);
        const key = el.dataset.key;
        if (!sub || !key) return;
        sub[key] = el.checked;
        this.saveMobChanges(`Update ${el.dataset.subsec}.${key}`);
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-sub-rgb-picker').forEach((picker) => {
      picker.addEventListener('input', () => {
        const sub = ensureSub(picker.dataset.subsec);
        const key = picker.dataset.key;
        const hex = picker.value;
        if (!sub || !key || !hex.startsWith('#') || hex.length !== 7) return;
        const col: RGBColor = {
          r: parseInt(hex.slice(1, 3), 16),
          g: parseInt(hex.slice(3, 5), 16),
          b: parseInt(hex.slice(5, 7), 16),
        };
        sub[key] = col;
        this.saveMobChanges(`Update ${picker.dataset.subsec}.${key}`);
        this.updatePreviewMob();
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-sub-rgb-ch').forEach((inp) => {
      inp.addEventListener('change', () => {
        const sub = ensureSub(inp.dataset.subsec);
        const key = inp.dataset.key;
        const ch = inp.dataset.ch as 'r' | 'g' | 'b' | undefined;
        if (!sub || !key || !ch) return;
        const cur: RGBColor = isRec(sub[key])
          ? {
              r: Number((sub[key] as Record<string, unknown>).r ?? 255),
              g: Number((sub[key] as Record<string, unknown>).g ?? 255),
              b: Number((sub[key] as Record<string, unknown>).b ?? 255),
            }
          : { r: 255, g: 255, b: 255 };
        cur[ch] = Math.min(255, Math.max(0, Math.round(Number(inp.value) || 0)));
        sub[key] = cur;
        this.saveMobChanges(`Update ${inp.dataset.subsec}.${key}`);
        this.updatePreviewMob();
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
        const v = el.value.trim();
        if (v) (m.Sounds as Record<string, unknown>)[key] = v;
        else delete (m.Sounds as Record<string, unknown>)[key];
        this.saveMobChanges(`Update ${String(key)} Sound`);
      });
    };
    bindSound('#mo-snd-idle-in', 'Idle');
    bindSound('#mo-snd-bite-in', 'Bite');
    bindSound('#mo-snd-hurt-in', 'Hurt');
    bindSound('#mo-snd-death-in', 'Death');
    bindSound('#mo-snd-eat-in', 'Eat');
    bindSound('#mo-snd-shoot-in', 'Shoot');
    bindSound('#mo-snd-stunned-in', 'Stunned');
    bindSound('#mo-snd-wake-in', 'Wake');
    bindSound('#mo-snd-recover-in', 'Recover');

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
      const hex = rgbToHex(dpObj.Color);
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

    // Extra 0.1.6 Particle sections (StunParticles, AlertParticles, LaunchParticles)
    this.container.querySelectorAll<HTMLInputElement>('.mo-xpart-toggle').forEach((chk) => {
      chk.addEventListener('change', () => {
        const pk = chk.dataset.pkey as ExtraParticleKey | undefined;
        if (!pk) return;
        if (chk.checked) {
          m[pk] = { Color: { r: 140, g: 220, b: 255 }, Count: 16, Speed: 2.0, Size: 0.08, Life: 0.6, Radius: 0.3 };
        } else {
          delete m[pk];
        }
        this.saveMobChanges(`${chk.checked ? 'Enable' : 'Disable'} ${pk}`);
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-xpart-num').forEach((el) => {
      el.addEventListener('change', () => {
        const pk = el.dataset.pkey as ExtraParticleKey | undefined;
        const field = el.dataset.field as 'Count' | 'Speed' | 'Size' | 'Life' | 'Radius' | undefined;
        if (!pk || !field) return;
        const pObj = (m[pk] ??= {});
        const v = Number(el.value) || 0;
        if (field === 'Count') pObj.Count = Math.min(200, Math.max(0, Math.round(v)));
        else if (field === 'Speed') pObj.Speed = Math.min(20, Math.max(0, v));
        else if (field === 'Size') pObj.Size = Math.min(2, Math.max(0.01, v));
        else if (field === 'Life') pObj.Life = Math.min(5, Math.max(0.1, v));
        else if (field === 'Radius') pObj.Radius = Math.min(4, Math.max(0, v));
        this.saveMobChanges(`Update ${pk}.${field}`);
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-xpart-picker').forEach((picker) => {
      picker.addEventListener('input', () => {
        const pk = picker.dataset.pkey as ExtraParticleKey | undefined;
        const hex = picker.value;
        if (!pk || !hex.startsWith('#') || hex.length !== 7) return;
        const pObj = (m[pk] ??= {});
        pObj.Color = {
          r: parseInt(hex.slice(1, 3), 16),
          g: parseInt(hex.slice(3, 5), 16),
          b: parseInt(hex.slice(5, 7), 16),
        };
        this.saveMobChanges(`Update ${pk}.Color`);
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('.mo-xpart-rgb').forEach((inp) => {
      inp.addEventListener('change', () => {
        const pk = inp.dataset.pkey as ExtraParticleKey | undefined;
        const ch = inp.dataset.ch as 'r' | 'g' | 'b' | undefined;
        if (!pk || !ch) return;
        const pObj = (m[pk] ??= {});
        const cur: RGBColor = pObj.Color ? { ...pObj.Color } : { r: 255, g: 255, b: 255 };
        cur[ch] = Math.min(255, Math.max(0, Math.round(Number(inp.value) || 0)));
        pObj.Color = cur;
        this.saveMobChanges(`Update ${pk}.Color`);
      });
    });

    // Spawn rules (0.1.5.1 + 0.1.6)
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

    const spCaveChk = this.container.querySelector('#mo-sp-cave-chk') as HTMLInputElement | null;
    spCaveChk?.addEventListener('change', () => {
      const spawn = ensureSpawn();
      if (spCaveChk.checked) spawn.RequiresCave = true;
      else delete spawn.RequiresCave;
      this.saveMobChanges('Toggle Spawn.RequiresCave');
    });
    bindNum('#mo-sp-caveradius-in', (v) => {
      const spawn = ensureSpawn();
      if (v > 0) spawn.CaveRadius = Math.round(v);
      else delete spawn.CaveRadius;
    });
    bindNum('#mo-sp-patrols-in', (v) => {
      const spawn = ensureSpawn();
      if (v > 0) spawn.Patrols = Math.round(v);
      else delete spawn.Patrols;
    });
    bindNum('#mo-sp-patrolspd-in', (v) => {
      const spawn = ensureSpawn();
      if (v > 0) spawn.PatrolSpeed = v;
      else delete spawn.PatrolSpeed;
    });
    bindNum('#mo-sp-structrange-in', (v) => {
      const spawn = ensureSpawn();
      if (v > 0) spawn.StructureRange = Math.round(v);
      else delete spawn.StructureRange;
    });
    bindNum('#mo-sp-minstruct-in', (v) => {
      const spawn = ensureSpawn();
      if (v > 0) spawn.MinPerStructure = Math.round(v);
      else delete spawn.MinPerStructure;
    });
    bindNum('#mo-sp-maxstruct-in', (v) => {
      const spawn = ensureSpawn();
      if (v > 0) spawn.MaxPerStructure = Math.round(v);
      else delete spawn.MaxPerStructure;
    });
    const spStructsIn = this.container.querySelector('#mo-sp-structures-in') as HTMLInputElement | null;
    spStructsIn?.addEventListener('change', () => {
      const spawn = ensureSpawn();
      const list = spStructsIn.value.split(',').map((s) => s.trim()).filter(Boolean);
      if (list.length > 0) spawn.Structures = list;
      else delete spawn.Structures;
      this.saveMobChanges('Update Spawn.Structures');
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

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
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

  }
}
