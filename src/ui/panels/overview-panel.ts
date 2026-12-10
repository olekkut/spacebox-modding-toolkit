import { StudioStore } from '../studio-store';
import { computeOverviewCounts } from '../../core/gameset-counts';
import { attachFieldMenu } from '../components/field-menu';
import { installFieldTooltips } from '../components/field-help-tooltip';
import { globalPluginRegistry } from '../../core/plugins';
import {
  MEDIAWIKI_PLUGIN_ID,
  createPluginRuntimeContext,
  ensureBuiltinPluginsRegistered,
  syncRegistryWithStore,
} from '../plugins';
import type { ModHubCallbacks } from '../mod-hub-types';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { iconSvg } from '../components/icons';
import { attachCollapsibleBoxes, attachNumericScrubbing } from '../components/splitter';
import { SUPPORTED_VERSIONS, isSupportedVersionId } from '../../schema/versions';
import { canMigrate } from '../../schema/migrator';
import { parseLooseJson } from '../../core/gameset';
import { escapeHtml } from '../../core/syntax-highlight';
import { sanitizeExternalHttpUrl } from '../../core/wiki-export';
import { getActiveWikiPreset, loadWikiAddonPrefs } from '../../core/wiki-prefs';
import {
  computeStoreMigrationPreview,
  openMigrationModal,
  type MigratableStore,
  type MigrationModalHandle,
} from '../components/migration-modal';

type M3OverviewStore = StudioStore & {
  setPreset?: (id: string, data: Record<string, unknown>) => void;
  setLanguageFile?: (relPath: string, data: Record<string, unknown>) => void;
  entities: StudioStore['entities'] & {
    structures?: Map<string, Record<string, unknown>>;
    shipPhysics?: Record<string, unknown> | null;
    presets?: Map<string, Record<string, unknown>>;
    languages?: Map<string, Record<string, unknown>>;
  };
  workspace: StudioStore['workspace'] & {
    structures?: Map<string, Record<string, unknown>>;
    shipPhysics?: Record<string, unknown> | null;
    presets?: Map<string, Record<string, unknown>>;
    languages?: Map<string, Record<string, unknown>>;
  };
};

export class OverviewPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private unsubWiki: (() => void) | null = null;
  private dynamicParamsEditor: DynamicParamsEditor | null = null;
  private rawJsonModal: RawJsonEditorComponent | null = null;
  private migrationModal: MigrationModalHandle | null = null;
  private iconObjectUrl: string | null = null;
  private presetIconCache = new Map<string, { sig: string; url: string }>();
  private lastIconBytes: Uint8Array | null = null;
  private lastIconSig = '';
  private mounted = false;
  private isRendering = false;

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    ensureBuiltinPluginsRegistered();
    this.unsub = this.store.subscribe((kind) => {
      if (kind === 'workspace' || kind === 'meta' || kind === 'saved') {
        this.render();
      }
    });
    this.unsubWiki = globalPluginRegistry.subscribe(() => {
      if (!this.mounted || this.isRendering) return;
      this.render();
    });
  }

  private getConfigObject(): Record<string, unknown> {
    const ws = this.store.workspace;
    if (!ws.config || typeof ws.config !== 'object') {
      ws.config = {};
    }
    const cfg = ws.config as Record<string, unknown>;
    // Only fill identity fields that exist; never invent keys (an absent OxygenConsumeInterval stays absent).
    if (ws.modId) cfg.ModId = ws.modId;
    if (ws.modName) cfg.ModName = ws.modName;
    if (ws.version) cfg.Version = ws.version;
    if (ws.author) cfg.Author = ws.author;
    if (ws.description) cfg.Description = ws.description;
    if (ws.extendsMod) cfg.Extends = ws.extendsMod;
    return cfg;
  }

  private syncConfigToWorkspace(cfg: Record<string, unknown>): void {
    const ws = this.store.workspace;
    if (typeof cfg.ModId === 'string') ws.modId = cfg.ModId;
    if (typeof cfg.ModName === 'string') ws.modName = cfg.ModName;
    if (typeof cfg.Version === 'string') ws.version = cfg.Version;
    if (typeof cfg.Author === 'string') ws.author = cfg.Author;
    if (typeof cfg.Description === 'string') ws.description = cfg.Description;
    if (typeof cfg.Extends === 'string') ws.extendsMod = cfg.Extends;
    ws.config = cfg;
  }

  mount(): void {
    this.mounted = true;
    this.render();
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
    if (this.dynamicParamsEditor) {
      this.dynamicParamsEditor.destroy();
      this.dynamicParamsEditor = null;
    }

    const ws = this.store.workspace;
    const cfg = this.getConfigObject();
    const ent = this.store.entities;
    const presetsMap = this.collectPresetsMap();
    const languagesMap = this.collectLanguagesMap();
    const structuresCount = this.countStructures();

    const counts = computeOverviewCounts({
      extendsMod: String(cfg.Extends ?? ws.extendsMod ?? ''),
      modId: String(cfg.ModId ?? ws.modId ?? ''),
      blocks: ws.projects.length,
      items: ent.items.size,
      projectiles: ent.projectiles.size,
      blueprints: ent.blueprints.size,
      recipeTypes: ent.machineRecipes.size,
      mobs: ent.mobs.size,
      sounds: ent.soundFiles.size,
      blockTextures: ent.blockTextures.size,
      itemSprites: ent.itemSprites.size,
    });
    const validation = this.store.validateActiveWorkspace();
    const totalIssues = validation.counts.error + validation.counts.warning + validation.counts.deprecated;
    const migPreview = this.store.targetVersion === '0.1.5.1' && canMigrate('0.1.5.1', '0.1.6')
      ? computeStoreMigrationPreview(this.store as MigratableStore, '0.1.6')
      : null;

    const iconSrc = this.resolveIconObjectUrl(ws.iconPng ?? null);

    this.container.innerHTML = `
      <div class="overview-panel" style="display:grid;grid-template-columns:280px minmax(0, 1fr);height:100%;width:100%;min-height:0;overflow:hidden;background:var(--bg);color:var(--text);">
        <!-- LEFT PANE: Icon, Status & Entity Summary -->
        <aside class="dcc-pane" style="border-right:1px solid var(--line);overflow-y:auto;">
          <div class="dcc-pane-hdr">
            <span>Workspace Summary</span>
            <span class="badge ${this.store.dirty ? 'warn' : 'ok'}" id="ov-dirty-badge">
              ${this.store.dirty ? `Unsaved (${this.store.getDirtyFiles().length})` : 'Saved'}
            </span>
          </div>

          <div class="dcc-sec-hdr">
            <span>Mod Icon (icon.png)</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body" style="padding:8px;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line);">
            <div id="ov-icon-preview" style="width:64px;height:64px;background:#141416;border:1px solid var(--line2);border-radius:2px;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;">
              ${
                iconSrc
                  ? `<img src="${iconSrc}" alt="Mod Icon" style="width:100%;height:100%;object-fit:contain;image-rendering:pixelated;" />`
                  : `<span style="color:var(--dim);font-size:10px;text-align:center;">No Icon</span>`
              }
            </div>
            <div style="display:flex;flex-direction:column;gap:4px;">
              <label for="ov-icon-upload" style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;cursor:pointer;">
                ${iconSvg('upload', 11)} Upload PNG
              </label>
              <input type="file" id="ov-icon-upload" accept="image/png" style="display:none;" />
              <span class="mono" style="font-size:10px;color:var(--dim);">128×128 PNG</span>
            </div>
          </div>

          <div class="dcc-sec-hdr">
            <span>GameSet Entity Counts</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body dcc-prop-grid">
            ${[
              { id: 'ov-metric-blocks', label: 'Blocks', count: counts.blocks },
              { id: 'ov-metric-items', label: 'Items', count: counts.items },
              { id: 'ov-metric-projectiles', label: 'Projectiles', count: counts.projectiles },
              { id: 'ov-metric-blueprints', label: 'Blueprints', count: counts.blueprints },
              { id: 'ov-metric-recipes', label: 'Recipe types', count: counts.recipeTypes },
              { id: 'ov-metric-mobs', label: 'Mobs', count: counts.mobs },
              { id: 'ov-metric-structures', label: 'Structures', count: structuresCount },
              { id: 'ov-metric-presets', label: 'Start presets', count: presetsMap.size },
              { id: 'ov-metric-languages', label: 'Language files', count: languagesMap.size },
              { id: 'ov-metric-sounds', label: 'Sounds', count: counts.sounds },
              { id: 'ov-metric-block-textures', label: 'Block textures', count: counts.blockTextures },
              { id: 'ov-metric-item-sprites', label: 'Item sprites', count: counts.itemSprites },
            ]
              .map(
                (m) => `
              <div class="dcc-prop-row">
                <span class="dcc-prop-label">${escapeHtml(m.label)}</span>
                <div class="dcc-prop-val" style="justify-content:flex-end;">
                  <strong id="${escapeHtml(m.id)}" class="mono" style="font-size:11.5px;color:var(--text);">${escapeHtml(m.count)}</strong>
                </div>
              </div>
            `,
              )
              .join('')}
            <div class="dcc-prop-row"><span class="dcc-prop-label" style="grid-column:1 / -1;color:var(--dim);">Exact counts in opened GameSet / Mod.</span></div>
          </div>

          <div class="dcc-sec-hdr">
            <span>Schema Validation (${escapeHtml(this.store.targetVersion)})</span>
            <span class="badge ${validation.counts.error ? 'bad' : totalIssues ? 'warn' : 'ok'}" id="ov-val-badge">
              ${validation.counts.error ? `${validation.counts.error} err` : totalIssues ? `${totalIssues} warn` : 'Clean'}
            </span>
          </div>
          <div class="dcc-sec-body" id="ov-val-body" style="padding:6px 8px;font-size:11px;display:flex;flex-direction:column;gap:4px;">
            ${
              totalIssues === 0
                ? `<div style="color:var(--ok);">No version schema issues for Spacebox ${escapeHtml(this.store.targetVersion)}.</div>`
                : validation.diagnostics.slice(0, 6).map((d) => `
                  <div style="border-left:2px solid ${d.severity === 'error' ? 'var(--bad)' : 'var(--warn)'};padding:2px 6px;background:var(--panel2);">
                    <strong style="color:${d.severity === 'error' ? 'var(--bad)' : 'var(--warn)'};">${d.severity.toUpperCase()}</strong>
                    <span class="mono" style="color:var(--dim);"> ${escapeHtml(d.entityId)}${d.field ? `.${escapeHtml(d.field)}` : ''}</span>
                    <div style="color:var(--text);">${escapeHtml(d.message)}</div>
                  </div>`).join('') +
                  (totalIssues > 6 ? `<div style="color:var(--dim);">+${totalIssues - 6} more (open Validate &amp; Inspect -> Schema Rules)</div>` : '')
            }
            ${
              migPreview
                ? `<div id="ov-mig-callout" style="margin-top:5px;padding:6px 7px;background:var(--panel2);border:1px solid var(--line2);border-radius:4px;display:flex;flex-direction:column;gap:5px;">
                    <div style="color:var(--dim);font-size:10.5px;">
                      ${
                        migPreview.changes.length > 0
                          ? `0.1.6 preview: <strong style="color:var(--text);">${escapeHtml(migPreview.changes.length)}</strong> planned update${migPreview.changes.length === 1 ? '' : 's'} when upgrading.`
                          : 'Ready to upgrade workspace schema profile to Spacebox 0.1.6.'
                      }
                    </div>
                    <button type="button" id="ov-migrate-016-btn" class="primary" data-migrate-target="0.1.6" style="width:100%;justify-content:center;padding:4px 8px;font-size:11px;">
                      ${iconSvg('refresh', 11)} <span>Migrate Mod to Spacebox 0.1.6</span>
                    </button>
                  </div>`
                : ''
            }
          </div>

          ${(() => {
            const evalCtx = syncRegistryWithStore(this.store);
            const wikiPrefs = loadWikiAddonPrefs();
            const wikiActive = globalPluginRegistry.isActive(MEDIAWIKI_PLUGIN_ID);
            const extraExporters = globalPluginRegistry
              .getExporters(evalCtx)
              .filter((e) => e.id !== 'mediawiki-pack');
            let html = '';

            if (wikiActive) {
              const preset = getActiveWikiPreset(wikiPrefs);
              const base = (preset.baseUrl || 'https://spacebox.miraheze.org/wiki').replace(/\/+$/, '');
              const links: Array<[string, string]> = [
                ['Main Page', `${base}/Main_Page`],
                ['Blocks', `${base}/Blocks`],
                ['Mobs', `${base}/Mobs`],
                [`Cat:${preset.blockCategory || 'Blocks'}`, `${base}/Category:${encodeURIComponent(preset.blockCategory || 'Blocks')}`],
                [`Cat:${preset.itemCategory || 'Items'}`, `${base}/Category:${encodeURIComponent(preset.itemCategory || 'Items')}`],
                [`Cat:${preset.mobCategory || 'Mobs'}`, `${base}/Category:${encodeURIComponent(preset.mobCategory || 'Mobs')}`],
                [`Tpl:${preset.blockTemplate || 'BlockInfobox'}`, `${base}/Template:${encodeURIComponent(preset.blockTemplate || 'BlockInfobox')}`],
                [`Tpl:${preset.itemTemplate || 'ItemInfobox'}`, `${base}/Template:${encodeURIComponent(preset.itemTemplate || 'ItemInfobox')}`],
                [`Tpl:${preset.mobTemplate || 'MobInfobox'}`, `${base}/Template:${encodeURIComponent(preset.mobTemplate || 'MobInfobox')}`],
              ];
              html += `
          <div class="dcc-sec-hdr">
            <span>MediaWiki Export</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body" style="padding:8px;display:flex;flex-direction:column;gap:8px;font-size:11px;">
            <button type="button" id="ov-export-wiki-zip" class="primary" style="width:100%;padding:5px 8px;font-size:11.5px;" title="Generate all Blocks, Items, and Mobs wikitext, 600px 3D PNGs, Templates, and Special:Import XML in one zip">Export All-in-One Wiki Pack (.zip)</button>
            <div style="font-size:10px;color:var(--dim);">Preset: <strong style="color:var(--text);">${escapeHtml(preset.name)}</strong> (configure in Preferences &gt; Add-ons)</div>
            <div style="display:flex;flex-wrap:wrap;gap:4px;">
              ${links
                .map(([lbl, href]) => {
                  const safeHref = sanitizeExternalHttpUrl(href);
                  return safeHref
                    ? `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" style="font-size:10px;padding:2px 5px;background:var(--panel2);border:1px solid var(--line2);color:#6bb3ff;text-decoration:none;border-radius:2px;">${escapeHtml(lbl)} &#8599;</a>`
                    : '';
                })
                .join('')}
            </div>
          </div>`;
            }

            if (extraExporters.length > 0) {
              html += `
          <div class="dcc-sec-hdr">
            <span>Plugin Exporters</span>
            <span class="chev">▾</span>
          </div>
          <div id="ov-plugin-exporters" class="dcc-sec-body" style="padding:8px;display:flex;flex-direction:column;gap:6px;font-size:11px;">
            ${extraExporters
              .map(
                (exp) => `
              <button type="button" class="ov-plugin-exporter-btn dcc-icon-btn" data-exporter-id="${escapeHtml(exp.id)}" title="${escapeHtml(exp.description || exp.label)}" style="width:100%;justify-content:flex-start;padding:5px 8px;font-size:11px;">
                ${iconSvg('download', 11)} ${escapeHtml(exp.label)}
              </button>`,
              )
              .join('')}
          </div>`;
            }
            return html;
          })()}
        </aside>

        <!-- RIGHT PANE: Docked 2-Column Property Grid for config.json -->
        <section class="dcc-pane" style="overflow-y:auto;">
          <div class="dcc-pane-hdr">
            <div style="display:flex;align-items:center;gap:6px;">
              ${iconSvg('fileJson', 13)}
              <span>config.json — GameSet / Extension Configuration</span>
            </div>
            <button type="button" id="ov-raw-json-btn" class="dcc-icon-btn" title="Edit Raw config.json">{ } Raw JSON</button>
          </div>

          <div class="dcc-sec-hdr">
            <span>Mod Identity &amp; Core Settings</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body dcc-prop-grid">
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Target Spacebox</span>
              <div class="dcc-prop-val" style="display:flex;align-items:center;gap:6px;">
                <select id="ov-target-version" value="${escapeHtml(this.store.targetVersion)}" style="flex:1;min-width:130px;width:auto;">
                  ${SUPPORTED_VERSIONS.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === this.store.targetVersion ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
                </select>
                ${
                  migPreview
                    ? `<button type="button" id="ov-target-migrate-btn" class="dcc-icon-btn" data-migrate-target="0.1.6" title="Preview 0.1.5.1 to 0.1.6 schema diff and migrate with Undo" style="flex:none;padding:2px 8px;font-size:11px;white-space:nowrap;">
                        ${iconSvg('compare', 11)} <span>Preview 0.1.6 Diff...</span>
                      </button>`
                    : ''
                }
                ${
                  this.store.versionNotice
                    ? `<span id="ov-version-notice" title="${escapeHtml(this.store.versionNotice)}" style="font-size:10px;color:var(--warn);">auto-fallback</span>`
                    : ''
                }
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">ModId</span>
              <div class="dcc-prop-val">
                <input type="text" id="ov-mod-id" value="${escapeHtml(String(cfg.ModId ?? ''))}" placeholder="e.g. my_custom_mod" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">ModName</span>
              <div class="dcc-prop-val">
                <input type="text" id="ov-mod-name" value="${escapeHtml(String(cfg.ModName ?? ''))}" placeholder="e.g. My Custom Mod" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Version</span>
              <div class="dcc-prop-val">
                <input type="text" id="ov-version" value="${escapeHtml(String(cfg.Version ?? '0.1.0'))}" placeholder="0.1.0" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Author</span>
              <div class="dcc-prop-val">
                <input type="text" id="ov-author" value="${escapeHtml(String(cfg.Author ?? ''))}" placeholder="Author name" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Extends</span>
              <div class="dcc-prop-val">
                <input type="text" id="ov-extends" value="${escapeHtml(String(cfg.Extends ?? 'default'))}" placeholder="default" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">OxygenInterval</span>
              <div class="dcc-prop-val">
                <input type="number" step="0.1" id="ov-oxygen-interval" value="${cfg.OxygenConsumeInterval === undefined ? '' : Number(cfg.OxygenConsumeInterval)}" placeholder="not set" />
              </div>
            </div>
            <div class="dcc-prop-row" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
              <span class="dcc-prop-label">Description</span>
              <div class="dcc-prop-val">
                <textarea id="ov-description" rows="2">${escapeHtml(String(cfg.Description ?? ''))}</textarea>
              </div>
            </div>
          </div>

          <div class="dcc-sec-hdr">
            <span>Custom Config Parameters</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body" style="padding:4px 0;">
            <div id="ov-dynamic-params-container"></div>
          </div>

          ${this.renderPresetsAndLanguagesHtml(presetsMap, languagesMap)}
        </section>
      </div>
    `;

    this.mountDynamicParams(cfg);
    this.attachEvents(cfg);
    installFieldTooltips(this.container, () => this.store.fieldSchema, 'ModConfig');
    attachCollapsibleBoxes(this.container);
    attachNumericScrubbing(this.container);
  }


  private mountDynamicParams(cfg: Record<string, unknown>): void {
    const dynContainer = this.container.querySelector('#ov-dynamic-params-container') as HTMLElement | null;
    if (!dynContainer) return;

    this.dynamicParamsEditor = new DynamicParamsEditor({
      schema: { registry: this.store.fieldSchema, type: 'ModConfig' },
      container: dynContainer,
      record: cfg,
      knownKeys: ['ModId', 'ModName', 'Version', 'Author', 'Description', 'Extends', 'OxygenConsumeInterval'],
      suggestions: ['MinGameVersion', 'AllowCheats', 'StartingBiome', 'GravityScale', 'RespawnDelay'],
      onChange: (updatedRecord) => {
        this.syncConfigToWorkspace(updatedRecord);
        this.store.markDirty('config.json', 'meta');
      },
    });
  }

  private attachEvents(cfg: Record<string, unknown>): void {
    const bindField = (selector: string, key: string, isNumber = false) => {
      const el = this.container.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement | null;
      if (!el) return;
      el.addEventListener('input', () => {
        if (isNumber) {
          const parsed = parseFloat(el.value);
          if (el.value.trim() === '' || Number.isNaN(parsed)) delete cfg[key];
          else cfg[key] = parsed;
        } else {
          cfg[key] = el.value;
        }
        this.syncConfigToWorkspace(cfg);
        this.store.markDirty('config.json', 'meta');
      });
    };

    bindField('#ov-mod-id', 'ModId');
    bindField('#ov-mod-name', 'ModName');
    bindField('#ov-version', 'Version');
    bindField('#ov-author', 'Author');
    bindField('#ov-extends', 'Extends');
    bindField('#ov-oxygen-interval', 'OxygenConsumeInterval', true);
    bindField('#ov-description', 'Description');

    const targetVerSel = this.container.querySelector('#ov-target-version') as HTMLSelectElement | null;
    targetVerSel?.addEventListener('change', () => {
      if (isSupportedVersionId(targetVerSel.value)) {
        const prevDirty = this.store.dirty;
        const prevRemoteVer = this.store.workspace.remoteDefaultVersion;
        const nextVer = targetVerSel.value;
        this.store.setTargetVersion(nextVer);
        this.render();
        if (!prevDirty && prevRemoteVer && prevRemoteVer !== nextVer && this.store.onSwitchRemoteDefaultVersion) {
          this.store.onSwitchRemoteDefaultVersion(nextVer);
        }
      }
    });

    const migrateBtn = this.container.querySelector('#ov-migrate-016-btn') as HTMLButtonElement | null;
    migrateBtn?.addEventListener('click', () => {
      this.openMigrationDialog();
    });
    const targetMigrateBtn = this.container.querySelector('#ov-target-migrate-btn') as HTMLButtonElement | null;
    targetMigrateBtn?.addEventListener('click', () => {
      this.openMigrationDialog();
    });

    const runExporterById = (exporterId: string) => {
      const evalCtx = syncRegistryWithStore(this.store);
      const exp = globalPluginRegistry.getExporters(evalCtx).find((e) => e.id === exporterId);
      if (!exp?.exportWorkspace) return;
      const runtimeCtx = createPluginRuntimeContext(this.store, exp.pluginId, {
        onStatus: (msg) => this.callbacks?.onStatus(msg),
        onError: (msg) => this.callbacks?.onError(msg),
      });
      void Promise.resolve(exp.exportWorkspace(runtimeCtx)).catch((err) => {
        this.callbacks?.onError(err instanceof Error ? err.message : String(err));
      });
    };

    const wikiPackBtn = this.container.querySelector('#ov-export-wiki-zip') as HTMLButtonElement | null;
    wikiPackBtn?.addEventListener('click', () => {
      runExporterById('mediawiki-pack');
    });

    this.container.querySelectorAll<HTMLElement>('.ov-plugin-exporter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const expId = btn.dataset.exporterId;
        if (expId) runExporterById(expId);
      });
    });

    // "..." menu per field: reset to the documented default, copy/paste JSON, remove optional fields.
    const menuFor = (selector: string, key: string, optional: boolean, onRemove?: () => void) => {
      const el = this.container.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement | null;
      if (!el) return;
      attachFieldMenu({
        schemaType: 'ModConfig',
        field: key,
        schema: this.store.fieldSchema,
        input: el,
        get: () => cfg[key],
        ...(optional
          ? {
              remove: () => {
                delete cfg[key];
                onRemove?.();
                this.syncConfigToWorkspace(cfg);
                this.store.markDirty('config.json', 'meta');
              },
            }
          : {}),
      });
    };
    menuFor('#ov-mod-id', 'ModId', false);
    menuFor('#ov-mod-name', 'ModName', false);
    menuFor('#ov-version', 'Version', false);
    menuFor('#ov-author', 'Author', true, () => { this.store.workspace.author = ''; });
    menuFor('#ov-extends', 'Extends', false);
    menuFor('#ov-oxygen-interval', 'OxygenConsumeInterval', true);
    menuFor('#ov-description', 'Description', true, () => { this.store.workspace.description = ''; });

    const iconInput = this.container.querySelector('#ov-icon-upload') as HTMLInputElement | null;
    if (iconInput) {
      iconInput.addEventListener('change', async () => {
        const file = iconInput.files?.[0];
        iconInput.value = ''; // so picking the same file again still fires change
        if (!file) return;
        const buf = await file.arrayBuffer();
        this.store.workspace.iconPng = new Uint8Array(buf);
        this.store.markDirty('icon.png', 'meta');
        this.callbacks?.onStatus('Updated mod icon.png');
        this.render();
      });
    }

    const rawJsonBtn = this.container.querySelector('#ov-raw-json-btn') as HTMLButtonElement | null;
    if (rawJsonBtn) {
      rawJsonBtn.addEventListener('click', () => this.openRawJson());
    }

    this.container.querySelectorAll<HTMLButtonElement>('[data-ov-preset-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const presetId = btn.dataset.ovPresetId;
        if (!presetId) return;
        const current = this.collectPresetsMap().get(presetId);
        if (!current) return;
        if (this.rawJsonModal) {
          this.rawJsonModal.destroy();
          this.rawJsonModal = null;
        }
        const filePath = `Presets/${presetId}/${presetId}.json`;
        this.rawJsonModal = new RawJsonEditorComponent({
          title: `Start Preset — ${filePath}`,
          filePath,
          initialValue: current,
          onApply: (parsed) => {
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              const nextRec = parsed as Record<string, unknown>;
              const m3 = this.store as M3OverviewStore;
              if (typeof m3.setPreset === 'function') {
                m3.setPreset(presetId, nextRec);
              } else {
                m3.entities.presets?.set(presetId, nextRec);
                m3.workspace.presets?.set(presetId, nextRec);
                this.store.setRawFile(filePath, new TextEncoder().encode(JSON.stringify(nextRec, null, 2)), {
                  notifyKind: 'meta',
                  markDirty: true,
                });
              }
              this.callbacks?.onStatus(`Updated start preset ${presetId}`);
              this.render();
            }
          },
        });
        this.rawJsonModal.open();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-ov-lang-path]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const relPath = btn.dataset.ovLangPath;
        if (!relPath) return;
        const current = this.collectLanguagesMap().get(relPath);
        if (!current) return;
        if (this.rawJsonModal) {
          this.rawJsonModal.destroy();
          this.rawJsonModal = null;
        }
        const filePath = `Languages/${relPath}`;
        this.rawJsonModal = new RawJsonEditorComponent({
          title: `Localization File — ${filePath}`,
          filePath,
          initialValue: current,
          onApply: (parsed) => {
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              const nextRec = parsed as Record<string, unknown>;
              const m3 = this.store as M3OverviewStore;
              if (typeof m3.setLanguageFile === 'function') {
                m3.setLanguageFile(relPath, nextRec);
              } else {
                m3.entities.languages?.set(relPath, nextRec);
                m3.workspace.languages?.set(relPath, nextRec);
                this.store.setRawFile(filePath, new TextEncoder().encode(JSON.stringify(nextRec, null, 2)), {
                  notifyKind: 'meta',
                  markDirty: true,
                });
              }
              this.callbacks?.onStatus(`Updated ${filePath}`);
              this.render();
            }
          },
        });
        this.rawJsonModal.open();
      });
    });
  }

  private countStructures(): number {
    const s = this.store as M3OverviewStore;
    const direct = s.entities.structures?.size ?? s.workspace.structures?.size;
    if (direct !== undefined && direct > 0) return direct;
    let cnt = 0;
    const seen = new Set<string>();
    const checkKey = (k: string): void => {
      const norm = k.replace(/\\/g, '/').replace(/^\/+/, '');
      if (/^Structures\/.+\.json$/i.test(norm) && !seen.has(norm)) {
        seen.add(norm);
        cnt++;
      }
    };
    for (const k of this.store.entities.rawFiles.keys()) checkKey(k);
    const extra = this.store.workspace.extraFiles;
    if (extra) {
      if (extra instanceof Map) {
        for (const k of extra.keys()) checkKey(k);
      } else {
        for (const k of Object.keys(extra)) checkKey(k);
      }
    }
    return cnt;
  }

  private collectPresetsMap(): Map<string, Record<string, unknown>> {
    const s = this.store as M3OverviewStore;
    const live = s.entities.presets ?? s.workspace.presets;
    const out = new Map<string, Record<string, unknown>>();
    if (live && live.size > 0) {
      for (const [k, v] of live.entries()) {
        if (v && typeof v === 'object' && !Array.isArray(v)) out.set(k, v);
      }
      return out;
    }
    const dec = new TextDecoder();
    const scan = (rawPath: string, bytes: Uint8Array): void => {
      const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const m = /^Presets\/([^/]+)\/([^/]+)\.json$/i.exec(norm);
      if (!m) return;
      const id = m[1]!;
      if (out.has(id)) return;
      try {
        const parsed = parseLooseJson<unknown>(dec.decode(bytes));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          out.set(id, parsed as Record<string, unknown>);
        }
      } catch {
        /* ignore */
      }
    };
    for (const [k, v] of this.store.entities.rawFiles.entries()) scan(k, v);
    const extra = this.store.workspace.extraFiles;
    if (extra) {
      if (extra instanceof Map) {
        for (const [k, v] of extra.entries()) scan(k, v);
      } else {
        for (const [k, v] of Object.entries(extra)) scan(k, v);
      }
    }
    return out;
  }

  private collectLanguagesMap(): Map<string, Record<string, unknown>> {
    const s = this.store as M3OverviewStore;
    const live = s.entities.languages ?? s.workspace.languages;
    const out = new Map<string, Record<string, unknown>>();
    if (live && live.size > 0) {
      for (const [k, v] of live.entries()) {
        const clean = k.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^Languages\//i, '');
        if (v && typeof v === 'object' && !Array.isArray(v)) out.set(clean, v);
      }
      return out;
    }
    const dec = new TextDecoder();
    const scan = (rawPath: string, bytes: Uint8Array): void => {
      const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const m = /^Languages\/(.+\.json)$/i.exec(norm);
      if (!m) return;
      const rel = m[1]!;
      if (out.has(rel)) return;
      try {
        const parsed = parseLooseJson<unknown>(dec.decode(bytes));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          out.set(rel, parsed as Record<string, unknown>);
        }
      } catch {
        /* ignore */
      }
    };
    for (const [k, v] of this.store.entities.rawFiles.entries()) scan(k, v);
    const extra = this.store.workspace.extraFiles;
    if (extra) {
      if (extra instanceof Map) {
        for (const [k, v] of extra.entries()) scan(k, v);
      } else {
        for (const [k, v] of Object.entries(extra)) scan(k, v);
      }
    }
    return out;
  }

  private resolvePresetIconUrl(presetId: string, iconFile?: string): string {
    const candidates = [
      iconFile ? `Presets/${presetId}/${iconFile}` : '',
      `Presets/${presetId}/${presetId}.png`,
    ].filter(Boolean);
    for (const rel of candidates) {
      const bytes =
        this.store.entities.rawFiles.get(rel) ??
        (this.store.workspace.extraFiles instanceof Map
          ? this.store.workspace.extraFiles.get(rel)
          : this.store.workspace.extraFiles?.[rel]) ??
        this.store.getFileBytes(rel);
      if (bytes && bytes.byteLength > 0 && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const sig = this.computeIconSignature(bytes);
        const cached = this.presetIconCache.get(presetId);
        if (cached && cached.sig === sig) {
          return cached.url;
        }
        if (cached && typeof URL.revokeObjectURL === 'function') {
          try {
            URL.revokeObjectURL(cached.url);
          } catch {
            /* ignore */
          }
        }
        try {
          const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
          this.presetIconCache.set(presetId, { sig, url });
          return url;
        } catch {
          return '';
        }
      }
    }
    return '';
  }

  private cleanupPresetUrls(): void {
    if (this.presetIconCache.size > 0 && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const { url } of this.presetIconCache.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          /* ignore */
        }
      }
    }
    this.presetIconCache.clear();
  }

  private renderPresetsAndLanguagesHtml(
    presetsMap: Map<string, Record<string, unknown>>,
    languagesMap: Map<string, Record<string, unknown>>,
  ): string {
    let html = '';

    if (presetsMap.size > 0) {
      const sortedPresets = Array.from(presetsMap.entries()).sort((a, b) => {
        const oa = typeof a[1].Order === 'number' ? a[1].Order : 999;
        const ob = typeof b[1].Order === 'number' ? b[1].Order : 999;
        return oa !== ob ? oa - ob : a[0].localeCompare(b[0]);
      });

      html += `
        <div class="dcc-sec-hdr">
          <span>Start Presets (Presets/ · ${escapeHtml(sortedPresets.length)})</span>
          <span class="chev">▾</span>
        </div>
        <div id="ov-presets-section" class="dcc-sec-body" style="padding:8px;display:grid;grid-template-columns:repeat(auto-fill, minmax(240px, 1fr));gap:8px;">
          ${sortedPresets
            .map(([id, rec]) => {
              const name = typeof rec.Name === 'string' && rec.Name ? rec.Name : id;
              const desc = typeof rec.Description === 'string' ? rec.Description : '';
              const mode = typeof rec.GameMode === 'string' ? rec.GameMode : 'survival';
              const startLoc = typeof rec.Start === 'string' ? rec.Start : 'asteroid';
              const recommended = Boolean(rec.Recommended);
              const startItems = Array.isArray(rec.StartItems) ? rec.StartItems.length : 0;
              const iconFile = typeof rec.Icon === 'string' ? rec.Icon : undefined;
              const thumbUrl = this.resolvePresetIconUrl(id, iconFile);
              return `<div class="ov-preset-card" data-preset-card="${escapeHtml(id)}" style="padding:8px 10px;background:var(--panel2);border:1px solid var(--line2);border-radius:6px;display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;align-items:center;gap:8px;">
                  <div style="width:36px;height:36px;background:var(--bg);border:1px solid var(--line2);border-radius:4px;display:flex;align-items:center;justify-content:center;overflow:hidden;flex:none;">
                    ${
                      thumbUrl
                        ? `<img src="${thumbUrl}" alt="${escapeHtml(name)}" style="width:100%;height:100%;object-fit:contain;image-rendering:pixelated;" />`
                        : iconSvg('fileImage', 14)
                    }
                  </div>
                  <div style="flex:1;min-width:0;">
                    <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                      <strong style="font-size:11.5px;color:var(--text);">${escapeHtml(name)}</strong>
                      ${recommended ? '<span class="badge ok" style="font-size:9px;">Recommended</span>' : ''}
                    </div>
                    <div class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(id)} · ${escapeHtml(mode)} · ${escapeHtml(startLoc)}${startItems > 0 ? ` · ${startItems} items` : ''}</div>
                  </div>
                  <button type="button" class="dcc-icon-btn" data-ov-preset-id="${escapeHtml(id)}" title="Inspect or edit Presets/${escapeHtml(id)}/${escapeHtml(id)}.json" style="padding:2px 6px;font-size:10.5px;">{ } JSON</button>
                </div>
                ${desc ? `<div style="font-size:10.5px;color:var(--dim);line-height:1.35;">${escapeHtml(desc)}</div>` : ''}
              </div>`;
            })
            .join('')}
        </div>
      `;
    }

    if (languagesMap.size > 0) {
      const byLocale = new Map<string, Array<[string, Record<string, unknown>]>>();
      for (const [relPath, rec] of Array.from(languagesMap.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
        const slash = relPath.indexOf('/');
        const locale = slash > 0 ? relPath.slice(0, slash) : 'root';
        const list = byLocale.get(locale) ?? [];
        list.push([relPath, rec]);
        byLocale.set(locale, list);
      }

      html += `
        <div class="dcc-sec-hdr">
          <span>Localization Packs (Languages/ · ${escapeHtml(languagesMap.size)} files across ${escapeHtml(byLocale.size)} locale${byLocale.size === 1 ? '' : 's'})</span>
          <span class="chev">▾</span>
        </div>
        <div id="ov-languages-section" class="dcc-sec-body" style="padding:8px;display:flex;flex-direction:column;gap:7px;">
          ${Array.from(byLocale.entries())
            .map(([locale, files]) => {
              const keyTotal = files.reduce((acc, [, obj]) => acc + Object.keys(obj).length, 0);
              return `<div class="ov-locale-group" data-locale="${escapeHtml(locale)}" style="padding:7px 9px;background:var(--panel2);border:1px solid var(--line2);border-radius:6px;display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;">
                  <strong>Locale <code>${escapeHtml(locale.toUpperCase())}</code></strong>
                  <span class="mono" style="color:var(--dim);font-size:10px;">${escapeHtml(files.length)} file${files.length === 1 ? '' : 's'} · ${keyTotal} entries</span>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:4px;">
                  ${files
                    .map(([relPath, obj]) => {
                      const fileLabel = relPath.split('/').pop() ?? relPath;
                      const cnt = Object.keys(obj).length;
                      return `<button type="button" class="dcc-icon-btn" data-ov-lang-path="${escapeHtml(relPath)}" title="Inspect Languages/${escapeHtml(relPath)} (${cnt} entries)" style="padding:2px 7px;font-size:10.5px;">
                        <span>${escapeHtml(fileLabel)}</span> <small class="mono" style="color:var(--dim);">(${cnt})</small>
                      </button>`;
                    })
                    .join('')}
                </div>
              </div>`;
            })
            .join('')}
        </div>
      `;
    }

    return html;
  }

  private computeIconSignature(bytes: Uint8Array | null): string {
    if (!bytes || bytes.byteLength === 0) return '';
    const len = bytes.byteLength;
    let h = 2166136261;
    const step = Math.max(1, Math.floor(len / 32));
    for (let i = 0; i < len; i += step) {
      h ^= bytes[i]!;
      h = Math.imul(h, 16777619);
    }
    return `${len}:${h >>> 0}`;
  }

  private resolveIconObjectUrl(bytes: Uint8Array | null): string {
    if (!bytes || bytes.byteLength === 0) {
      this.cleanupIconUrl();
      return '';
    }
    const sig = this.computeIconSignature(bytes);
    if (this.iconObjectUrl && (this.lastIconBytes === bytes || this.lastIconSig === sig)) {
      return this.iconObjectUrl;
    }
    this.cleanupIconUrl();
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([bytes as unknown as BlobPart], { type: 'image/png' });
        this.iconObjectUrl = URL.createObjectURL(blob);
        this.lastIconBytes = bytes;
        this.lastIconSig = sig;
        return this.iconObjectUrl;
      } catch {
        return '';
      }
    }
    return '';
  }

  private cleanupIconUrl(): void {
    if (this.iconObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(this.iconObjectUrl);
      } catch {
        /* ignore */
      }
    }
    this.iconObjectUrl = null;
    this.lastIconBytes = null;
    this.lastIconSig = '';
  }

  private openMigrationDialog(): void {
    if (this.migrationModal) {
      this.migrationModal.destroy();
      this.migrationModal = null;
    }
    this.migrationModal = openMigrationModal(this.store as MigratableStore, {
      toVersion: '0.1.6',
      onStatus: (msg) => this.callbacks?.onStatus(msg),
      onApplied: () => this.render(),
      onUndone: () => this.render(),
      onClose: () => {
        this.migrationModal = null;
      },
    });
  }

  unmount(): void {
    this.mounted = false;
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.unsubWiki) {
      this.unsubWiki();
      this.unsubWiki = null;
    }
    if (this.dynamicParamsEditor) {
      this.dynamicParamsEditor.destroy();
      this.dynamicParamsEditor = null;
    }
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    if (this.migrationModal) {
      this.migrationModal.destroy();
      this.migrationModal = null;
    }
    this.cleanupPresetUrls();
    this.cleanupIconUrl();
    this.container.innerHTML = '';
  }

  destroy(): void {
    this.unmount();
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    this.rawJsonModal = new RawJsonEditorComponent({
      title: 'Raw config.json — GameSet Configuration',
      filePath: 'config.json',
      initialValue: this.getConfigObject(),
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          this.syncConfigToWorkspace(parsed as Record<string, unknown>);
          this.store.markDirty('config.json', 'meta');
          this.render();
          this.callbacks?.onStatus('Applied raw config.json changes');
        }
      },
    });
    this.rawJsonModal.open();

  }
}
