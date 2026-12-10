import type { EntryAction, EntryActions, ListActions } from '../mod/mod-state';
import { StudioStore, cloneStudioProject } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import { blockIdProblem, markIdField, resetIdField } from '../components/id-field';
import type { BlockJSON, CubeFace } from '../../core/blocks';
import { BlockPreview } from '../preview/block-preview';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import {
  STUDIO_BLOCK_TYPES,
  createPresetProject,
  detectCubeMapping,
  isUnitCubicBox,
  type StudioBlockType,
  type StudioProject,
} from '../../core/model-studio';
import { blockThumbCache } from '../block-thumb-renderer';
import { iconSvg } from '../components/icons';
import { refChipHtml } from '../components/ref-chip';
import { Autocomplete, attachIdAutocomplete } from '../components/autocomplete';
import { attachFieldMenu } from '../components/field-menu';
import { installFieldTooltips } from '../components/field-help-tooltip';
import {
  createLazyMediaHydrator,
  isRealBrowserDom,
  mountInlineProgress,
  runProgressiveBatches,
  uiFrameScheduler,
  type LazyMediaHydrator,
  type ProgressiveBatchHandle,
} from '../components/progress-bar';
import { globalPluginRegistry } from '../../core/plugins';
import {
  MEDIAWIKI_PLUGIN_ID,
  bindEntityPluginActions,
  ensureBuiltinPluginsRegistered,
  renderEntityPluginActionsHtml,
  syncRegistryWithStore,
} from '../plugins';
import { blockCellSize } from '../../core/block-shapes';
import {
  bindBlockExtras,
  effectiveBlockType,
  renderBlock016OptionsHtml,
  renderBlockCoreExtrasHtml,
  renderBlockExtraSectionsHtml,
  type StudioBlockMeta016Compat,
  type StudioBlockSecPropKey,
} from './blocks-extra-sections';
import { Splitter, attachCollapsibleBoxes, attachNumericScrubbing } from '../components/splitter';
import { getVersionProfile } from '../../schema/versions';
import { validateBlockForVersion } from '../../schema/validator';
import { escapeHtml } from '../../core/syntax-highlight';
import { sanitizeExternalHttpUrl, wikiPageUrl } from '../../core/wiki-export';
import { getActiveWikiPreset, loadWikiAddonPrefs } from '../../core/wiki-prefs';

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function toBlockJSON(project: StudioProject): BlockJSON {
  const meta = (project.meta || {}) as StudioBlockMeta016Compat & {
    textures?: BlockJSON['Textures'];
    cannon?: BlockJSON['Cannon'];
    explosive?: BlockJSON['Explosive'];
    generator?: BlockJSON['Generator'];
    storageSize?: BlockJSON['StorageSize'];
    customParams?: Record<string, unknown>;
  };
  const rawBase: Record<string, unknown> = isPlainRecord(meta.rawBlockJson)
    ? (JSON.parse(JSON.stringify(meta.rawBlockJson)) as Record<string, unknown>)
    : {};
  const json: BlockJSON = {
    ...rawBase,
    ID: meta.blockId || 'custom_block',
    Name: meta.name || meta.blockId || 'Custom Block',
    ...(meta.description ? { Description: meta.description } : {}),
    Category: meta.category || 'Hull',
    Type: meta.rawType || meta.type || 'block',
    Mass: meta.mass ?? 1,
    Durability: meta.durability ?? 1,
    PowerToDrill: meta.powerToDrill ?? 1,
    Drop: meta.drop || meta.blockId || 'custom_block',
    DropQuantity: meta.dropQuantity ?? 1,
    Size: (meta.size || { x: 1, y: 1, z: 1 }) as unknown as BlockJSON['Size'],
    Textures: meta.textures || {
      Active: { All: meta.blockId || 'custom_block' },
      Inactive: { All: `${meta.blockId || 'custom_block'}_off` },
    },
    ...(typeof meta.isTransparent === 'boolean' ? { IsTransparent: meta.isTransparent } : {}),
    ...(meta.frontDirection ? { FrontDirection: { ...meta.frontDirection } } : {}),
    ...(typeof meta.textureFit === 'boolean' ? { TextureFit: meta.textureFit } : {}),
    ...(typeof meta.cellPixels === 'number' ? { CellPixels: meta.cellPixels } : {}),
    ...(meta.lightColor !== undefined ? { LightColor: meta.lightColor as BlockJSON['LightColor'] } : {}),
    ...(Array.isArray(meta.components) ? { Components: [...meta.components] } : {}),
    ...(typeof meta.rotatable === 'boolean' ? { Rotatable: meta.rotatable } : {}),
    ...(typeof meta.upright === 'boolean' ? { Upright: meta.upright } : {}),
    ...(typeof meta.facesPlayer === 'boolean' ? { FacesPlayer: meta.facesPlayer } : {}),
    ...(typeof meta.steps === 'boolean' ? { Steps: meta.steps } : {}),
    ...(typeof meta.climbable === 'boolean' ? { Climbable: meta.climbable } : {}),
    ...(typeof meta.glowsWhenDropped === 'boolean' ? { GlowsWhenDropped: meta.glowsWhenDropped } : {}),
    ...(isPlainRecord(meta.senseColor) ? { SenseColor: meta.senseColor as unknown as BlockJSON['SenseColor'] } : {}),
    ...(meta.sounds ? { Sounds: { ...meta.sounds } } : {}),
    ...(meta.frame ? { Frame: { ...meta.frame } } : {}),
    ...(meta.sign ? { Sign: { ...meta.sign } } : {}),
    ...(meta.door ? { Door: { ...meta.door } } : {}),
    ...(meta.airlock ? { Airlock: { ...meta.airlock } } : {}),
    ...(meta.assembler ? { Assembler: { ...meta.assembler } } : {}),
    ...(meta.charger ? { Charger: { ...meta.charger } } : {}),
    ...(meta.consumer ? { Consumer: { ...meta.consumer } } : {}),
    ...(meta.dispenser ? { Dispenser: { ...meta.dispenser } } : {}),
    ...(meta.fuelPort ? { FuelPort: { ...meta.fuelPort } } : {}),
    ...(meta.gravity ? { Gravity: JSON.parse(JSON.stringify(meta.gravity)) as BlockJSON['Gravity'] } : {}),
    ...(meta.gyroscope ? { Gyroscope: { ...meta.gyroscope } } : {}),
    ...(meta.neon ? { Neon: { ...meta.neon } } : {}),
    ...(meta.repairBench ? { RepairBench: { ...meta.repairBench } } : {}),
    ...(meta.repellent ? { Repellent: { ...meta.repellent } } : {}),
    ...(meta.seat ? { Seat: { ...meta.seat } } : {}),
    ...(meta.sorter ? { Sorter: { ...meta.sorter } } : {}),
    ...(meta.spotlight ? { Spotlight: { ...meta.spotlight } } : {}),
    ...(meta.tank ? { Tank: { ...meta.tank } } : {}),
    ...(meta.disassembler ? { Disassembler: { ...meta.disassembler } } : {}),
    ...(meta.cannon ? { Cannon: meta.cannon } : {}),
    ...(meta.explosive ? { Explosive: meta.explosive } : {}),
    ...(meta.generator ? { Generator: meta.generator } : {}),
    ...(meta.storageSize ? { StorageSize: meta.storageSize } : {}),
    ...(meta.customParams || {}),
  };
  return json;
}

const INITIAL_BLOCK_BATCH = 56;
const BLOCK_CHUNK_SIZE = 64;

interface BlockSearchEntry {
  p: StudioProject;
  idx: number;
  searchBlob: string;
}

/** A door block: the preview can slide it open and closed. */
function isDoorProject(project: StudioProject | undefined): boolean {
  if (!project) return false;
  return Boolean(project.meta.door) || String(project.meta.rawType ?? project.meta.type).toLowerCase() === 'door';
}

export class BlocksPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private unsubWiki: (() => void) | null = null;
  private selectedIndex = 0;
  private searchQuery = '';
  private isPreviewInactive = false;
  private isWireframe = false;
  private isAutoRotate = true;
  private blockPreview: BlockPreview | null = null;
  /** True while this panel itself edits a block, so its own store notifications do not rebuild the inspector. */
  private selfEditing = false;
  private autocompletes: Autocomplete[] = [];
  private dynamicParamsEditor: DynamicParamsEditor | null = null;
  private rawJsonModal: RawJsonEditorComponent | null = null;
  private leftSplitter: Splitter | null = null;
  private rightSplitter: Splitter | null = null;
  private unsubProgress: (() => void) | null = null;
  private progressiveHandle: ProgressiveBatchHandle | null = null;
  private thumbHydrator: LazyMediaHydrator | null = null;
  private storeRev = 0;
  private cachedSearchKey = '';
  private cachedSearchIndex: BlockSearchEntry[] = [];
  private cachedFilteredKey = '';
  private cachedFiltered: Array<{ p: StudioProject; idx: number }> = [];
  private renderedDomKey = '';
  private progressiveComplete = true;
  private lastWikiSig = '';
  private pendingHeavyKeys = new Set<string>();
  private createdBlobUrls: string[] = [];
  private destroyed = false;
  private mounted = false;
  private isRendering = false;
  private lastMetaUndoKey = '';
  private lastMetaUndoAt = 0;

  /** Records a deep-meta WorkspaceSnapshot onto `store.wsUndo` before inspector edits so `store.undo()`/`redo()` works cleanly. */
  private recordMetaUndo(key: string, discrete = false): void {
    const now = Date.now();
    if (!discrete && key === this.lastMetaUndoKey && now - this.lastMetaUndoAt < 350) {
      this.lastMetaUndoAt = now;
      return;
    }
    this.lastMetaUndoKey = key;
    this.lastMetaUndoAt = now;
    const active = this.selectedIndex;
    const snap = {
      projects: this.store.workspace.projects.map((p, i) =>
        i === active
          ? { ...cloneStudioProject(p), meta: JSON.parse(JSON.stringify(p.meta)) as StudioProject['meta'] }
          : { ...p, meta: { ...p.meta } },
      ),
      activeBlockIndex: active,
      selectedPartId: this.store.selectedPartId,
    };
    this.store.wsUndo.push(snap);
    if (this.store.wsUndo.length > 20) this.store.wsUndo.shift();
    this.store.wsRedo = [];
  }

  private computePluginSig(): string {
    const rawExtends = this.store.workspace.config?.Extends;
    const evalCtx = {
      extendsMod: typeof rawExtends === 'string' ? rawExtends : this.store.workspace.extendsMod ?? '',
      activeWorkspace: this.store.activeWorkspaceTab,
      activeSection: 'blocks',
      targetVersion: this.store.targetVersion,
    };
    const wikiPrefs = loadWikiAddonPrefs();
    const wikiState = globalPluginRegistry.getState(MEDIAWIKI_PLUGIN_ID);
    const wikiActive = globalPluginRegistry.isActive(MEDIAWIKI_PLUGIN_ID);
    const showWikiLinks = wikiActive && Boolean(wikiState?.settings.showListLinks ?? wikiPrefs.showListLinks);
    const wikiBase = getActiveWikiPreset(wikiPrefs).baseUrl;
    const project = this.getCurrentProject();
    const actSig = globalPluginRegistry
      .getEntityActions('block', evalCtx, { blockId: project.meta.blockId, project })
      .map((a) => `${a.pluginId}:${a.id}:${a.buttonId ?? ''}:${a.label}`)
      .join(',');
    return `${wikiActive ? 1 : 0}|${showWikiLinks ? 1 : 0}|${wikiBase}|${actSig}`;
  }

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    this.ensureInitialData();
    this.selectedIndex = Math.max(0, this.store.activeBlockIndex || 0);
    ensureBuiltinPluginsRegistered();
    this.lastWikiSig = this.computePluginSig();
    this.unsub = this.store.subscribe((kind) => {
      if (kind === 'block' || kind === 'meta' || kind === 'workspace' || kind === 'paint' || kind === 'resources') {
        this.storeRev++;
      }
      if (this.selfEditing && (kind === 'block' || kind === 'meta')) return;
      if (kind === 'block' || kind === 'workspace') {
        this.selectedIndex = Math.max(0, this.store.activeBlockIndex || 0);
      }
      if (kind === 'block' || kind === 'meta' || kind === 'workspace' || kind === 'saved') {
        if (this.container.dataset?.hubHidden === '1') {
          this.renderedDomKey = '';
          return;
        }
        this.render();
      }
    });
    this.unsubWiki = globalPluginRegistry.subscribe(() => {
      const nextSig = this.computePluginSig();
      if (nextSig === this.lastWikiSig) return;
      this.lastWikiSig = nextSig;
      this.storeRev++;
      if (!this.mounted || this.destroyed || this.isRendering) return;
      if (this.container.dataset?.hubHidden === '1') {
        this.renderedDomKey = '';
        return;
      }
      this.render();
    });
  }

  private ensureInitialData(): void {
    if (!this.store.workspace.projects || this.store.workspace.projects.length === 0) {
      const p = createPresetProject();
      this.store.workspace.projects = [p];
    }
  }

  private getCurrentProject(): StudioProject {
    const projects = this.store.workspace.projects;
    if (this.selectedIndex < 0 || this.selectedIndex >= projects.length) {
      this.selectedIndex = 0;
    }
    return projects[this.selectedIndex]!;
  }

  private toBlockJSON(project: StudioProject): BlockJSON {
    return toBlockJSON(project);
  }

  /** Marks the block dirty without re-rendering the inspector (keeps cursor focus while typing). */
  private touch(project: StudioProject): void {
    this.storeRev++;
    this.selfEditing = true;
    try {
      this.store.markDirty(`Blocks/${project.meta.blockId}`, 'block');
    } finally {
      this.selfEditing = false;
    }
    this.renderedDomKey = this.computeDomKey();
    this.refreshOutlinerRow(project);
    // Thumbnail and Mod -> Ships sync are heavy: do them once after 400ms without typing, never per keystroke.
    const heavyKey = `blk-heavy:${project.meta.blockId}`;
    this.pendingHeavyKeys.add(heavyKey);
    this.store.scheduleBackground(heavyKey, 400, () => {
      this.pendingHeavyKeys.delete(heavyKey);
      if (this.destroyed) return;
      blockThumbCache.invalidate(project.meta.blockId);
      const idx = this.store.workspace.projects.indexOf(project);
      const rowEl = this.container.querySelector<HTMLElement>(`.blk-row-item[data-idx="${idx}"]`);
      if (rowEl) {
        const url = blockThumbCache.renderProjectThumb(project);
        if (url) {
          if (url.startsWith('blob:')) this.createdBlobUrls.push(url);
          this.applyRowThumbUrl(rowEl, url);
        }
      }
      this.selfEditing = true;
      try { this.store.notify('meta'); } finally { this.selfEditing = false; }
    });
  }

  private applyRowThumbUrl(rowEl: HTMLElement, url: string): void {
    const img = rowEl.querySelector<HTMLImageElement>('img');
    if (img) {
      img.src = url;
      return;
    }
    const slot = rowEl.querySelector<HTMLElement>('.blk-thumb-slot');
    if (slot) {
      slot.innerHTML = `<img src="${escapeHtml(url)}" alt="" style="width:22px;height:22px;image-rendering:pixelated;border:1px solid var(--line2);background:#141416;border-radius:2px;flex-shrink:0;display:block;" />`;
      slot.style.border = 'none';
      slot.style.background = 'transparent';
    }
  }

  private attachFieldMenus(project: any): void {
    const defs: Array<[string, string, string, boolean]> = [
      ['#blk-name', 'Name', 'name', false],
      ['#blk-description', 'Description', 'description', true],
      ['#blk-category', 'Category', 'category', false],
      ['#blk-mass', 'Mass', 'mass', false],
      ['#blk-durability', 'Durability', 'durability', false],
      ['#blk-power-to-drill', 'PowerToDrill', 'powerToDrill', true],
      ['#blk-drop', 'Drop', 'drop', true],
    ];
    for (const [sel, field, key, optional] of defs) {
      const el = this.container.querySelector(sel) as HTMLInputElement | null;
      if (!el) continue;
      attachFieldMenu({
        schemaType: 'BlockJSON',
        field,
        schema: this.store.fieldSchema,
        input: el,
        get: () => project.meta[key],
        ...(optional ? { remove: () => { delete project.meta[key]; this.touch(project); } } : {}),
      });
    }
  }

  private attachAutocompletes(): void {
    for (const ac of this.autocompletes) ac.destroy();
    this.autocompletes = [];
    this.container.querySelectorAll<HTMLInputElement>('.blk-face-input').forEach((el) => {
      this.autocompletes.push(attachIdAutocomplete(el, this.store, 'texture'));
    });
    const drop = this.container.querySelector('#blk-drop') as HTMLInputElement | null;
    if (drop) {
      this.autocompletes.push(
        attachIdAutocomplete(drop, this.store, 'item_or_block', (v) => {
          void v;
        }),
      );
    }
    this.container.querySelectorAll<HTMLInputElement>('input[data-ref="sound"]').forEach((el) => {
      el.dataset.acBound = '1';
      this.autocompletes.push(
        new Autocomplete(el, {
          getOptions: () => {
            const seen = new Set<string>();
            const opts: Array<{ value: string; label?: string }> = [];
            for (const s of this.store.getAvailableSounds()) {
              if (!seen.has(s)) {
                seen.add(s);
                opts.push({ value: s });
              }
            }
            for (const rs of this.store.getAvailableResourceSounds()) {
              if (!seen.has(rs)) {
                seen.add(rs);
                opts.push({ value: rs, label: 'Install Audio' });
              }
            }
            return opts;
          },
        }),
      );
    });
  }

  private refreshOutlinerRow(project: any): void {
    const idx = this.store.workspace.projects.indexOf(project);
    if (idx < 0) return;
    const row = this.container.querySelector<HTMLElement>(`.blk-row-item[data-idx="${idx}"]`);
    if (!row) return;
    const nameEl = row.querySelector<HTMLElement>('.blk-row-name');
    if (nameEl && nameEl.textContent !== String(project.meta.name || project.meta.blockId)) {
      nameEl.textContent = String(project.meta.name || project.meta.blockId);
      nameEl.title = nameEl.textContent;
    }
  }

  mount(): void {
    this.destroyed = false;
    this.mounted = true;
    this.render();
  }

  private computeDomKey(): string {
    const projects = this.store.workspace.projects;
    const project = this.getCurrentProject();
    return [
      this.storeRev,
      projects.length,
      this.selectedIndex,
      project.meta.blockId || '',
      project.meta.name || '',
      effectiveBlockType(project.meta),
      this.store.targetVersion,
      this.searchQuery,
      this.isPreviewInactive ? 1 : 0,
      this.isWireframe ? 1 : 0,
      this.isAutoRotate ? 1 : 0,
      this.computePluginSig(),
    ].join('|');
  }

  /** Fast revision-checked revisit path (<2 ms when unchanged; re-attaches WebGL preview asynchronously if disposed). */
  activateCached(): boolean {
    if (this.destroyed || this.container.children.length === 0 || !this.progressiveComplete) {
      return false;
    }
    if (this.renderedDomKey !== this.computeDomKey()) {
      return false;
    }
    if (!this.blockPreview || this.blockPreview.isDisposed) {
      uiFrameScheduler(() => {
        if (this.destroyed || this.container.dataset?.hubHidden === '1') return;
        const cur = this.getCurrentProject();
        this.mountLivePreviewNow(cur, this.toBlockJSON(cur));
      });
    }
    return true;
  }

  private getFilteredProjectsCached(projects: StudioProject[]): Array<{ p: StudioProject; idx: number }> {
    const firstId = projects[0]?.meta.blockId ?? '';
    const lastId = projects[projects.length - 1]?.meta.blockId ?? '';
    const searchKey = `${this.storeRev}|${projects.length}|${firstId}|${lastId}`;
    if (this.cachedSearchKey !== searchKey) {
      this.cachedSearchIndex = projects.map((p, idx) => ({
        p,
        idx,
        searchBlob: `${String(p.meta.blockId || '').toLowerCase()}\n${String(p.meta.name || '').toLowerCase()}\n${String(p.meta.category || '').toLowerCase()}`,
      }));
      this.cachedSearchKey = searchKey;
      this.cachedFilteredKey = '';
    }
    const q = this.searchQuery.trim().toLowerCase();
    const filterKey = `${searchKey}|${q}`;
    if (this.cachedFilteredKey === filterKey) {
      return this.cachedFiltered;
    }
    const filtered = q
      ? this.cachedSearchIndex.filter((e) => e.searchBlob.includes(q)).map(({ p, idx }) => ({ p, idx }))
      : this.cachedSearchIndex.map(({ p, idx }) => ({ p, idx }));
    this.cachedFilteredKey = filterKey;
    this.cachedFiltered = filtered;
    return filtered;
  }

  private renderBlockRowHtml(
    p: StudioProject,
    idx: number,
    showWikiLinks: boolean,
    wikiBase: string,
  ): string {
    const isSel = idx === this.selectedIndex;
    const thumbUrl = blockThumbCache.peekProjectThumb(p);
    const typeTag = effectiveBlockType(p.meta).slice(0, 8);
    const displayName = p.meta.name || p.meta.blockId;
    const safeWikiHref = showWikiLinks ? sanitizeExternalHttpUrl(wikiPageUrl(displayName, wikiBase)) : null;
    return `
      <div role="button" tabindex="0" class="dcc-outliner-row blk-row-item ${isSel ? 'sel' : ''}" data-idx="${idx}">
        ${
          thumbUrl
            ? `<img src="${escapeHtml(thumbUrl)}" alt="" style="width:22px;height:22px;image-rendering:pixelated;border:1px solid var(--line2);background:#141416;border-radius:2px;flex-shrink:0;" />`
            : `<span class="blk-thumb-slot" data-thumb-idx="${idx}" style="width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line2);background:#141416;border-radius:2px;flex-shrink:0;color:var(--dim);">${iconSvg('cube', 12)}</span>`
        }
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.2;">
          <span class="blk-row-name" title="${escapeHtml(displayName)}" style="font-size:11.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(displayName)}</span>
          <span class="mono" style="font-size:10px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.meta.blockId)}</span>
        </div>
        <span class="mono" style="font-size:9.5px;padding:1px 4px;background:var(--panel2);border:1px solid var(--line2);border-radius:2px;color:var(--dim);flex-shrink:0;">${escapeHtml(typeTag)}</span>
        ${safeWikiHref ? `<a class="dcc-wiki-link" href="${escapeHtml(safeWikiHref)}" target="_blank" rel="noopener noreferrer" title="Open ${escapeHtml(displayName)} on Wiki (new tab)" style="font-size:10.5px;color:#6bb3ff;text-decoration:none;padding:1px 4px;border-radius:2px;flex-shrink:0;">&#8599;</a>` : ''}
      </div>
    `;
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
    this.progressiveHandle?.cancel();
    this.progressiveHandle = null;
    this.thumbHydrator?.disconnect();
    this.thumbHydrator = null;

    const prevScroll = (this.container.querySelector('#blk-outliner-list') as HTMLElement | null)?.scrollTop ?? 0;
    // The live 3D viewport is kept (detached from the old DOM) so camera and turntable survive re-renders.
    if (this.dynamicParamsEditor) {
      this.dynamicParamsEditor.destroy();
      this.dynamicParamsEditor = null;
    }
    if (this.leftSplitter) {
      this.leftSplitter.destroy();
      this.leftSplitter = null;
    }
    if (this.rightSplitter) {
      this.rightSplitter.destroy();
      this.rightSplitter = null;
    }

    const projects = this.store.workspace.projects;
    const project = this.getCurrentProject();
    if (!project.meta.textures) {
      project.meta.textures = {
        Active: { All: project.meta.blockId || 'default_tex' },
        Inactive: { All: `${project.meta.blockId || 'default_tex'}_off` },
      };
    }

    const blockJson = this.toBlockJSON(project);
    const faces: CubeFace[] = ['All', 'Up', 'Down', 'Left', 'Right', 'Forward', 'Back'];
    const texGroup = project.meta.textures as
      | { Active?: Partial<Record<CubeFace, string>>; Inactive?: Partial<Record<CubeFace, string>> }
      | undefined;
    const activeTex: Partial<Record<CubeFace, string>> = texGroup?.Active || {};
    const inactiveTex: Partial<Record<CubeFace, string>> = texGroup?.Inactive || {};
    const size = blockCellSize(project.meta);
    const blockType = effectiveBlockType(project.meta);

    blockThumbCache.setTextureBank(this.store.entities.blockTextures, this.store.entities.emissionTextures);
    const filteredProjects = this.getFilteredProjectsCached(projects);

    syncRegistryWithStore(this.store);
    this.lastWikiSig = this.computePluginSig();
    const wikiPrefs = loadWikiAddonPrefs();
    const wikiState = globalPluginRegistry.getState(MEDIAWIKI_PLUGIN_ID);
    const wikiActive = globalPluginRegistry.isActive(MEDIAWIKI_PLUGIN_ID);
    const showWikiLinks = wikiActive && Boolean(wikiState?.settings.showListLinks ?? wikiPrefs.showListLinks);
    const wikiBase = getActiveWikiPreset(wikiPrefs).baseUrl;
    const blockPluginActionsHtml = renderEntityPluginActionsHtml(
      this.store,
      'block',
      { blockId: project.meta.blockId, project },
      { buttonClass: 'dcc-icon-btn rb-hook' },
    );

    const needsChunking = filteredProjects.length > INITIAL_BLOCK_BATCH;
    const initialRows = needsChunking ? filteredProjects.slice(0, INITIAL_BLOCK_BATCH) : filteredProjects;
    let extraSelectedEntry: { p: StudioProject; idx: number } | null = null;
    if (needsChunking && !initialRows.some((r) => r.idx === this.selectedIndex)) {
      extraSelectedEntry = filteredProjects.find((r) => r.idx === this.selectedIndex) ?? null;
    }
    const rowsToRenderNow = extraSelectedEntry ? [...initialRows, extraSelectedEntry] : initialRows;
    const initialSelectCount = projects.length > INITIAL_BLOCK_BATCH ? INITIAL_BLOCK_BATCH : projects.length;
    const selectIndices: number[] = [];
    for (let i = 0; i < initialSelectCount; i++) selectIndices.push(i);
    if (this.selectedIndex >= initialSelectCount && this.selectedIndex < projects.length) {
      selectIndices.push(this.selectedIndex);
    }

    this.container.innerHTML = `
      <div id="blk-layout-root" class="blocks-panel" style="display:grid;grid-template-columns:var(--blk-left, 230px) minmax(260px, 1fr) var(--blk-right, 340px);height:100%;width:100%;min-height:0;overflow:hidden;background:var(--bg);">
        <!-- LEFT PANE: Catalog Outliner -->
        <aside id="blk-left-pane" class="dcc-pane" style="border-right:1px solid var(--line);position:relative;">
          <div class="dcc-pane-hdr">
            <span>Blocks <small style="color:var(--dim);font-weight:400;">(${escapeHtml(projects.length)})</small></span>
            <div style="display:flex;gap:2px;">
              <button type="button" id="blk-new-btn" class="dcc-icon-btn rb-hook" title="Create New Block">${iconSvg('plus', 12)} New</button>
              <button type="button" id="blk-dup-btn" class="dcc-icon-btn rb-hook" title="Duplicate Selected Block">${iconSvg('copy', 12)}</button>
              <button type="button" id="blk-move-up-btn" class="dcc-icon-btn rb-hook" title="Move Up in Order">${iconSvg('chevronUp', 12)}</button>
              <button type="button" id="blk-move-down-btn" class="dcc-icon-btn rb-hook" title="Move Down in Order">${iconSvg('chevronDown', 12)}</button>
              <button type="button" id="blk-delete-btn" class="dcc-icon-btn rb-hook btn-danger" title="Delete Selected Block">${iconSvg('trash', 12)}</button>
            </div>
          </div>
          <div class="dcc-subbar">
            <input type="text" id="blk-search-input" class="dcc-input" placeholder="Search blocks..." value="${escapeHtml(this.searchQuery)}" />
            <select id="blk-select" style="display:none;">
              ${selectIndices
                .map((idx) => {
                  const p = projects[idx]!;
                  return `<option value="${idx}" ${idx === this.selectedIndex ? 'selected' : ''}>${escapeHtml(p.meta.name || p.meta.blockId)} (${escapeHtml(p.meta.blockId)})</option>`;
                })
                .join('')}
            </select>
          </div>
          <div id="blk-outliner-list" class="dcc-outliner">
            ${rowsToRenderNow.map(({ p, idx }) => this.renderBlockRowHtml(p, idx, showWikiLinks, wikiBase)).join('')}
          </div>
        </aside>

        <!-- CENTER PANE: Interactive 3D Viewport + Docked 7-Face Texture Bar -->
        <section id="blk-center-pane" class="dcc-pane" style="background:var(--bg);display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr" style="background:var(--panel);">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
              ${iconSvg('cube', 13)}
              <strong style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(project.meta.name || project.meta.blockId)}</strong>
              <code style="font-size:10.5px;color:var(--dim);">${escapeHtml(project.meta.blockId)}</code>
            </div>
            <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
              <label class="rb-hook" style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--dim);cursor:pointer;">
                <input type="checkbox" id="blk-preview-inactive-toggle" ${this.isPreviewInactive ? 'checked' : ''} />
                Inactive
              </label>
              <label class="rb-hook" style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--dim);cursor:pointer;">
                <input type="checkbox" id="blk-wireframe-toggle" ${this.isWireframe ? 'checked' : ''} />
                Wireframe
              </label>
              <label class="rb-hook" style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--dim);cursor:pointer;">
                <input type="checkbox" id="blk-autorotate-toggle" ${this.isAutoRotate ? 'checked' : ''} />
                Turntable
              </label>
              <button type="button" id="blk-open-studio-btn" class="dcc-icon-btn rb-hook" title="Open in 3D Model &amp; Paint Studio">Edit 3D Mesh</button>
              ${isDoorProject(project) ? '<button type="button" id="blk-door-test" class="dcc-icon-btn rb-hook" title="Slide the door open and closed along its MoveDirection">Test Open / Close</button>' : ''}
              <button type="button" id="blk-raw-json-btn" class="dcc-icon-btn rb-hook" title="Inspect Raw Block JSON">{ } JSON</button>
              ${blockPluginActionsHtml}
            </div>
          </div>

          <div id="blk-preview-container" style="flex:1;width:100%;min-height:180px;position:relative;overflow:hidden;background:var(--bg);"></div>

          <!-- Bottom Docked 7-Face Texture Mapping Bar -->
          <div style="background:var(--panel);border-top:1px solid var(--line);flex-shrink:0;">
            <div class="dcc-pane-hdr" style="min-height:22px;padding:1px 8px;gap:6px;">
              <span style="font-size:10.5px;text-transform:uppercase;letter-spacing:0.04em;color:var(--dim);">7-Face Texture Mapping</span>
              <span class="mono" style="font-size:10px;padding:1px 5px;background:var(--panel2);border:1px solid var(--line2);border-radius:2px;color:var(--accent);text-transform:none;font-weight:500;">${!isUnitCubicBox(project) ? '3D Model' : detectCubeMapping(project) === 'six_face' ? '6-Face Cross' : detectCubeMapping(project) === 'single' ? '1-Face (All)' : 'Custom UV'}</span>
              <button type="button" id="blk-paint-tex-btn" class="dcc-icon-btn" style="margin-left:auto;padding:1px 6px;font-size:10px;text-transform:none;" title="Open in 3D Studio Pixel &amp; Unfolded Cube Painter">${iconSvg('brush', 11)} Paint Texture</button>
              <select id="blk-tex-state-select" class="dcc-input" style="width:auto;height:18px;font-size:10.5px;padding:0 4px;">
                <option value="Active">Active State</option>
                <option value="Inactive">Inactive State</option>
              </select>
            </div>
            <div id="blk-face-grid" style="display:grid;grid-template-columns:repeat(7, minmax(0, 1fr));gap:4px;padding:4px 8px;">
              ${faces
                .map(
                  (face) => `
                <div style="display:flex;flex-direction:column;gap:2px;min-width:0;">
                  <label style="font-size:10px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${face}</label>
                  <input type="text" class="blk-face-input dcc-input" data-face="${face}" data-state="Active" value="${escapeHtml(activeTex[face] ?? '')}" placeholder="${face === 'All' ? 'default' : 'inherit'}" />
                  <input type="text" class="blk-face-input-inactive dcc-input" data-face="${face}" data-state="Inactive" value="${escapeHtml(inactiveTex[face] ?? '')}" placeholder="inactive" style="display:none;" />
                </div>
              `,
                )
                .join('')}
            </div>
          </div>
        </section>

        <!-- RIGHT PANE: Docked 2-Column Property Inspector -->
        <aside id="blk-right-pane" class="dcc-pane" style="border-left:1px solid var(--line);overflow-y:auto;position:relative;">
          <div class="dcc-pane-hdr">
            <span id="blk-insp-title">${escapeHtml(project.meta.name || project.meta.blockId)} (${escapeHtml(project.meta.blockId)})</span>
          </div>
          <div class="mono" style="color:var(--dim);font-size:11px;padding:2px 8px;">Blocks/${escapeHtml(String(project.meta.category || 'Hull'))}/${escapeHtml(project.meta.blockId)}/${escapeHtml(project.meta.blockId)}.json</div>
          <div style="display:flex;gap:4px;padding:2px 8px 4px;">
            <button type="button" id="blk-insp-dup" class="dcc-icon-btn rb-hook">Duplicate</button>
            <button type="button" id="blk-insp-del" class="dcc-icon-btn rb-hook btn-danger">Delete</button>
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;margin-left:auto;cursor:pointer;"><input type="checkbox" id="blk-insp-raw" /> Raw JSON</label>
          </div>
          ${(() => {
            const diags = validateBlockForVersion(
              blockJson as unknown as Record<string, unknown>,
              this.store.targetVersion,
              project.meta.blockId,
            );
            if (!diags.length) return '';
            return `<div id="blk-version-diags" style="padding:4px 8px;display:flex;flex-direction:column;gap:3px;font-size:10.5px;">${diags
              .map(
                (d) => `<div style="border-left:2px solid ${d.severity === 'error' ? 'var(--bad)' : 'var(--warn)'};padding:2px 6px;background:var(--panel2);">
                  <strong style="color:${d.severity === 'error' ? 'var(--bad)' : 'var(--warn)'};">${d.severity.toUpperCase()}</strong>
                  ${d.field ? `<span class="mono" style="color:var(--dim);"> ${escapeHtml(d.field)}</span>` : ''}
                  <div>${escapeHtml(d.message)}</div>
                </div>`,
              )
              .join('')}</div>`;
          })()}

          <!-- Core Block Attributes -->
          <div class="dcc-sec-hdr">
            <span>Core Block Attributes</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body dcc-prop-grid">
            <div class="dcc-prop-row">
              <span class="dcc-prop-label" title="Unique Block ID">Block ID</span>
              <div class="dcc-prop-val">
                <input type="text" id="blk-id" value="${escapeHtml(project.meta.blockId || '')}" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label" title="Display Name (no digits)">Name</span>
              <div class="dcc-prop-val">
                <input type="text" id="blk-name" value="${escapeHtml(project.meta.name || '')}" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label" title="Short tooltip text (optional, no digits)">Description</span>
              <div class="dcc-prop-val">
                <input type="text" id="blk-description" maxlength="72" value="${escapeHtml(project.meta.description || '')}" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Category</span>
              <div class="dcc-prop-val">
                <input type="text" id="blk-category" value="${escapeHtml(project.meta.category || 'Hull')}" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Block Type</span>
              <div class="dcc-prop-val">
                <select id="blk-type-select" value="${escapeHtml(blockType)}">
                  ${(() => {
                    const allowed = getVersionProfile(this.store.targetVersion).blockTypes;
                    const types = allowed.includes(blockType) ? allowed : [blockType, ...allowed];
                    return types
                      .map((t) => `<option value="${escapeHtml(t)}" ${blockType === t ? 'selected' : ''}>${escapeHtml(t)}</option>`)
                      .join('');
                  })()}
                </select>
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Size (X, Y, Z)</span>
              <div class="dcc-prop-val">
                <div class="dcc-vec3">
                  <label class="st-axis ax"><span>X</span><input type="number" id="blk-size-x" min="1" max="16" value="${escapeHtml(size.x)}" /></label>
                  <label class="st-axis ay"><span>Y</span><input type="number" id="blk-size-y" min="1" max="16" value="${escapeHtml(size.y)}" /></label>
                  <label class="st-axis az"><span>Z</span><input type="number" id="blk-size-z" min="1" max="16" value="${escapeHtml(size.z)}" /></label>
                </div>
              </div>
            </div>
            ${renderBlockCoreExtrasHtml(project.meta)}
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Mass</span>
              <div class="dcc-prop-val">
                <input type="number" id="blk-mass" min="1" max="255" value="${escapeHtml(project.meta.mass ?? 1)}" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Durability</span>
              <div class="dcc-prop-val">
                <input type="number" id="blk-durability" min="1" max="255" value="${escapeHtml(project.meta.durability ?? 1)}" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Power To Drill</span>
              <div class="dcc-prop-val">
                <input type="number" id="blk-power-to-drill" min="0" max="255" value="${escapeHtml(project.meta.powerToDrill ?? 1)}" />
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Drop Item ID</span>
              <div class="dcc-prop-val">
                <input type="text" id="blk-drop" value="${escapeHtml(project.meta.drop || project.meta.blockId || '')}" />
                <button type="button" id="blk-pick-drop-btn" class="dcc-icon-btn" title="Pick Drop Item">...</button>
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Drop Quantity</span>
              <div class="dcc-prop-val">
                <input type="number" id="blk-drop-qty" min="0" max="99" value="${escapeHtml(project.meta.dropQuantity ?? 1)}" />
              </div>
            </div>
          </div>

          <!-- Type-Specific Attributes -->
          <div id="blk-specialized-section">
            ${renderBlockExtraSectionsHtml(project.meta, (v) => escapeHtml(v), this.store.targetVersion)}
            ${this.renderSpecializedSection(project, blockType)}
          </div>
          ${renderBlock016OptionsHtml(project.meta, (v) => escapeHtml(v), this.store.targetVersion)}

          <!-- Dynamic / Custom Block Parameters -->
          <div class="dcc-sec-hdr">
            <span>Custom Block Parameters</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body" style="padding:4px 0;">
            <div id="blk-dynamic-params-container"></div>
          </div>
        </aside>
      </div>
    `;

    this.unsubProgress?.();
    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-blocks');

    const deferHeavyPreview = needsChunking && isRealBrowserDom(this.container) && (!this.blockPreview || this.blockPreview.isDisposed);
    this.mountSubComponents(project, blockJson, deferHeavyPreview);
    this.attachEvents(project, blockJson);
    this.attachAutocompletes();
    this.attachFieldMenus(project);
    bindBlockExtras(this.container, project.meta, {
      beforeEdit: (key, discrete) => this.recordMetaUndo(key, discrete),
      touch: () => this.touch(project),
      preview: () => this.blockPreview?.setBlock(this.toBlockJSON(project), this.buildTextureBank(), typeof project.meta.modelObj === 'string' ? project.meta.modelObj : undefined, project, this.store.entities.emissionTextures),
      rerender: () => this.render(),
    });
    const doorBtn = this.container.querySelector('#blk-door-test') as HTMLButtonElement | null;
    doorBtn?.addEventListener('click', () => this.testDoor());
    // Inspector header actions proxy the existing toolbar buttons and the raw JSON button.
    this.container.querySelector('#blk-insp-dup')?.addEventListener('click', () => (this.container.querySelector('#blk-dup-btn') as HTMLElement | null)?.click());
    this.container.querySelector('#blk-insp-del')?.addEventListener('click', () => (this.container.querySelector('#blk-delete-btn') as HTMLElement | null)?.click());
    this.container.querySelector('#blk-insp-raw')?.addEventListener('change', (e) => {
      (e.target as HTMLInputElement).checked = false;
      (this.container.querySelector('#blk-raw-json-btn') as HTMLElement | null)?.click();
    });
    const list = this.container.querySelector('#blk-outliner-list') as HTMLElement | null;
    if (list) {
      list.scrollTop = prevScroll;
      this.setupThumbHydrator(list);
    }
    installFieldTooltips(this.container, () => this.store.fieldSchema, 'BlockJSON');
    attachCollapsibleBoxes(this.container);
    attachNumericScrubbing(this.container);

    if (deferHeavyPreview) {
      uiFrameScheduler(() => {
        if (this.destroyed || this.container.dataset?.hubHidden === '1') return;
        const cur = this.getCurrentProject();
        this.mountLivePreviewNow(cur, this.toBlockJSON(cur));
      });
    }

    if (needsChunking) {
      this.progressiveComplete = false;
      const preRenderedExtraIdx = extraSelectedEntry?.idx ?? -1;
      let appendedSelectOptions = projects.length <= INITIAL_BLOCK_BATCH;
      this.progressiveHandle = runProgressiveBatches({
        items: filteredProjects,
        startIndex: INITIAL_BLOCK_BATCH,
        chunkSize: BLOCK_CHUNK_SIZE,
        taskId: 'panel-load-blocks',
        label: 'Loading blocks catalog',
        unitLabel: 'blocks',
        targetId: 'mh-sec-blocks',
        onBatch: (slice) => {
          if (this.destroyed) return;
          const outliner = this.container.querySelector('#blk-outliner-list') as HTMLElement | null;
          if (!outliner) return;
          const html = slice
            .filter((entry) => entry.idx !== preRenderedExtraIdx)
            .map(({ p, idx }) => this.renderBlockRowHtml(p, idx, showWikiLinks, wikiBase))
            .join('');
          if (html) {
            const scratch = document.createElement('div');
            scratch.innerHTML = html;
            const nodes = Array.from(scratch.children as unknown as ArrayLike<HTMLElement>);
            for (const node of nodes) {
              node.remove?.();
              outliner.appendChild(node);
              const slot = node.querySelector<HTMLElement>('.blk-thumb-slot');
              if (slot) this.thumbHydrator?.observe(slot);
            }
          }
          if (!appendedSelectOptions) {
            appendedSelectOptions = true;
            const selectEl = this.container.querySelector('#blk-select') as HTMLSelectElement | null;
            if (selectEl && projects.length > INITIAL_BLOCK_BATCH) {
              const optScratch = document.createElement('select');
              const restOpts: string[] = [];
              for (let i = INITIAL_BLOCK_BATCH; i < projects.length; i++) {
                if (i === this.selectedIndex) continue;
                const p = projects[i]!;
                restOpts.push(`<option value="${i}">${escapeHtml(p.meta.name || p.meta.blockId)} (${escapeHtml(p.meta.blockId)})</option>`);
              }
              optScratch.innerHTML = restOpts.join('');
              const optNodes = Array.from(optScratch.children as unknown as ArrayLike<HTMLElement>);
              for (const opt of optNodes) {
                opt.remove?.();
                selectEl.appendChild(opt);
              }
            }
          }
        },
        onComplete: (completedAll) => {
          this.progressiveHandle = null;
          if (completedAll && !this.destroyed) {
            this.progressiveComplete = true;
            this.renderedDomKey = this.computeDomKey();
          }
        },
      });
    } else {
      this.progressiveComplete = true;
      this.renderedDomKey = this.computeDomKey();
    }
  }

  private setupThumbHydrator(listEl: HTMLElement): void {
    this.thumbHydrator?.disconnect();
    this.thumbHydrator = createLazyMediaHydrator({
      root: listEl,
      batchPerFrame: 5,
      idleBatch: 2,
      hydrate: (slotEl) => {
        if (this.destroyed) return;
        const idx = parseInt(slotEl.dataset.thumbIdx || '-1', 10);
        const proj = idx >= 0 ? this.store.workspace.projects[idx] : undefined;
        if (!proj) return;
        const url = blockThumbCache.renderProjectThumb(proj);
        if (!url) return;
        if (url.startsWith('blob:')) this.createdBlobUrls.push(url);
        const rowEl = slotEl.closest?.('.blk-row-item') as HTMLElement | null;
        if (rowEl) {
          this.applyRowThumbUrl(rowEl, url);
        }
      },
    });
    listEl.querySelectorAll<HTMLElement>('.blk-thumb-slot').forEach((slot) => {
      this.thumbHydrator?.observe(slot);
    });
  }

  private renderSpecializedSection(project: any, blockType: string): string {
    if (blockType === 'cannon') {
      const cannon = project.meta.cannon || { Projectile: 'plasma_bolt' };
      return `
        <div class="dcc-sec-hdr">
          <span>Cannon Configuration</span>
          <span class="chev">▾</span>
        </div>
        <div class="dcc-sec-body dcc-prop-grid">
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Projectile ID</span>
            <div class="dcc-prop-val">
              <input type="text" id="blk-cannon-projectile" value="${escapeHtml(cannon.Projectile || '')}" />
            </div>
          </div>
        </div>
      `;
    }
    if (blockType === 'explosive') {
      const exp = project.meta.explosive || { Radius: 5, Damage: 250 };
      return `
        <div class="dcc-sec-hdr">
          <span>Explosive Configuration</span>
          <span class="chev">▾</span>
        </div>
        <div class="dcc-sec-body dcc-prop-grid">
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Blast Radius</span>
            <div class="dcc-prop-val">
              <input type="number" id="blk-exp-radius" step="0.5" value="${escapeHtml(exp.Radius ?? 5)}" />
            </div>
          </div>
        </div>
      `;
    }
    if (blockType === 'generator') {
      const gen = project.meta.generator || { Power: 100 };
      return `
        <div class="dcc-sec-hdr">
          <span>Generator Configuration</span>
          <span class="chev">▾</span>
        </div>
        <div class="dcc-sec-body dcc-prop-grid">
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Power Output</span>
            <div class="dcc-prop-val">
              <input type="number" id="blk-gen-power" step="1" value="${escapeHtml(gen.Power ?? 100)}" />
            </div>
          </div>
        </div>
      `;
    }
    if (blockType === 'storage') {
      const stor = project.meta.storageSize || { x: 8, y: 5 };
      return `
        <div class="dcc-sec-hdr">
          <span>Storage Grid Size</span>
          <span class="chev">▾</span>
        </div>
        <div class="dcc-sec-body dcc-prop-grid">
          <div class="dcc-prop-row">
            <span class="dcc-prop-label">Columns / Rows</span>
            <div class="dcc-prop-val">
              <div class="dcc-vec2">
                <label class="st-axis ax"><span>X</span><input type="number" id="blk-stor-x" min="1" max="16" value="${escapeHtml(stor.x ?? 8)}" /></label>
                <label class="st-axis ay"><span>Y</span><input type="number" id="blk-stor-y" min="1" max="16" value="${escapeHtml(stor.y ?? 5)}" /></label>
              </div>
            </div>
          </div>
        </div>
      `;
    }
    return '';
  }


  private buildTextureBank(): Map<string, Uint8Array> {
    const bank = new Map<string, Uint8Array>();
    for (const [k, v] of this.store.entities.blockTextures.entries()) {
      bank.set(k, v);
    }
    for (const [k, v] of this.store.entities.itemSprites.entries()) {
      if (!bank.has(k)) bank.set(k, v);
    }
    return bank;
  }

  private mountLivePreviewNow(project: StudioProject, blockJson: BlockJSON): void {
    const previewContainer = this.container.querySelector('#blk-preview-container') as HTMLElement | null;
    if (!previewContainer) return;
    if (this.blockPreview && this.blockPreview.isDisposed) this.blockPreview = null; // released while the section was hidden
    if (this.blockPreview) this.blockPreview.attachTo(previewContainer);
    else this.blockPreview = new BlockPreview(previewContainer, { autoRotate: this.isAutoRotate });
    this.blockPreview.setInactiveState(this.isPreviewInactive);
    this.blockPreview.setBlock(
      blockJson,
      this.buildTextureBank(),
      typeof project.meta.modelObj === 'string' ? project.meta.modelObj : undefined,
      project,
      this.store.entities.emissionTextures,
    );
    if (this.isWireframe) {
      this.blockPreview.setWireframe(true);
    }
  }

  private mountSubComponents(project: StudioProject, blockJson: BlockJSON, deferPreview = false): void {
    const layoutRoot = this.container.querySelector('#blk-layout-root') as HTMLElement | null;
    const leftPane = this.container.querySelector('#blk-left-pane') as HTMLElement | null;
    const rightPane = this.container.querySelector('#blk-right-pane') as HTMLElement | null;
    if (layoutRoot && leftPane) {
      this.leftSplitter = new Splitter({
        id: 'blk-left',
        container: layoutRoot,
        targetPanel: leftPane,
        cssVar: '--blk-left',
        defaultPx: 230,
        minPx: 160,
        maxPx: 420,
        direction: 'left',
      });
    }
    if (layoutRoot && rightPane) {
      this.rightSplitter = new Splitter({
        id: 'blk-right',
        container: layoutRoot,
        targetPanel: rightPane,
        cssVar: '--blk-right',
        defaultPx: 340,
        minPx: 240,
        maxPx: 540,
        direction: 'right',
      });
    }

    if (!deferPreview) {
      this.mountLivePreviewNow(project, blockJson);
    }

    const dynContainer = this.container.querySelector('#blk-dynamic-params-container') as HTMLElement | null;
    if (dynContainer) {
      const metaWithCustom = project.meta as StudioProject['meta'] & { customParams?: Record<string, unknown> };
      if (!metaWithCustom.customParams) metaWithCustom.customParams = {};
      this.dynamicParamsEditor = new DynamicParamsEditor({
        schema: { registry: this.store.fieldSchema, type: 'BlockJSON' },
        container: dynContainer,
        record: metaWithCustom.customParams,
        knownKeys: [
          'ID', 'Name', 'Description', 'Category', 'Type', 'Components', 'Mass', 'Durability', 'PowerToDrill',
          'Drop', 'DropQuantity', 'Size', 'Textures', 'TextureFit', 'CellPixels', 'IsTransparent', 'FrontDirection',
          'Rotatable', 'Upright', 'FacesPlayer', 'Steps', 'Climbable', 'GlowsWhenDropped', 'SenseColor', 'LightColor',
          'Sounds', 'Frame', 'Sign', 'Door', 'Seat', 'Airlock', 'Assembler', 'Charger', 'Consumer', 'Dispenser',
          'FuelPort', 'Gyroscope', 'Neon', 'NeonSign', 'RepairBench', 'Repellent', 'Sorter', 'Spotlight', 'Tank',
          'Gravity', 'OxygenGenerator', 'Pipe', 'Thruster', 'Disassembler', 'Vent', 'WaypointBeacon',
          'Cannon', 'Explosive', 'Generator', 'StorageSize',
        ],
        suggestions: ['LightRadius', 'Sound', 'MaxSpeed', 'ThrustForce', 'PowerUsage'],
        onChange: (updated) => {
          this.recordMetaUndo('customParams', true);
          metaWithCustom.customParams = updated;
          this.touch(project);
        },
      });
    }
  }

  /**
   * New, Duplicate, Move Up / Down and Delete for the block list. The section's buttons and the Mod IDE commands
   * (`mod.entry.*`, src/ui/mod/mod-commands.ts) both run these.
   */
  /** A preview toggle as a section action: flips the field, ticks its checkbox and updates the preview. */
  private previewToggle(
    field: 'isPreviewInactive' | 'isWireframe' | 'isAutoRotate',
    checkbox: string,
    apply: (on: boolean) => void,
  ): EntryAction {
    return {
      enabled: () => true,
      checked: () => this[field],
      run: () => {
        this[field] = !this[field];
        const box = this.container.querySelector<HTMLInputElement>(checkbox);
        if (box) box.checked = this[field];
        apply(this[field]);
      },
    };
  }

  entryActions(): Required<ListActions> & EntryActions {
    const projects = () => this.store.workspace.projects;
    const selected = () => projects()[this.selectedIndex] ?? this.store.project;
    return {
      // New and Duplicate go through addProject: one Undo removes the block again, and the id is made unique.
      new: {
        enabled: () => true,
        run: () => {
          const newProj = createPresetProject();
          const idx = projects().length + 1;
          newProj.meta.blockId = `new_block_${idx}`;
          newProj.meta.name = 'New Block';
          newProj.meta.type = 'cube';
          newProj.meta.textures = {
            Active: { All: `new_block_${idx}` },
            Inactive: { All: `new_block_${idx}_off` },
          };
          this.store.addProject(newProj, true);
          this.selectedIndex = this.store.activeBlockIndex;
          this.store.markDirty(`Blocks/${newProj.meta.blockId}`, 'block');
          this.callbacks?.onStatus(`Created block ${newProj.meta.blockId}`);
        },
      },
      duplicate: {
        enabled: () => projects().length > 0,
        run: () => {
          const project = selected();
          const copy = cloneStudioProject(project);
          copy.meta = JSON.parse(JSON.stringify(project.meta)) as StudioProject['meta'];
          copy.meta.blockId = `${project.meta.blockId}_copy`;
          copy.meta.name = `${project.meta.name || 'Block'} Copy`;
          this.store.addProject(copy, true);
          this.selectedIndex = this.store.activeBlockIndex;
          this.store.markDirty(`Blocks/${copy.meta.blockId}`, 'block');
          this.callbacks?.onStatus(`Duplicated block as ${copy.meta.blockId}`);
        },
      },
      moveUp: { enabled: () => this.selectedIndex > 0, run: () => this.moveSelectedBlock(-1) },
      moveDown: { enabled: () => this.selectedIndex < projects().length - 1, run: () => this.moveSelectedBlock(1) },
      delete: {
        enabled: () => projects().length > 1,
        run: () => {
          if (projects().length <= 1) {
            this.callbacks?.onError('Cannot delete the last remaining block in workspace.');
            return;
          }
          // deleteBlock records a block-list undo step, so one Undo brings the block back.
          const removed = projects()[this.selectedIndex];
          if (!this.store.deleteBlock(this.selectedIndex)) return;
          this.selectedIndex = this.store.activeBlockIndex;
          this.store.markDirty(`Blocks/${removed?.meta.blockId ?? 'deleted'}`, 'block');
          this.callbacks?.onStatus(`Deleted block ${removed?.meta.blockId}`);
        },
      },
      // Inspector and preview: the ribbon's Edit 3D Mesh and the preview toggles, lit from the panel's own state.
      edit3d: {
        enabled: () => Boolean(selected()),
        run: () => {
          this.store.activeBlockIndex = this.selectedIndex;
          this.callbacks?.onOpenInStudio?.(this.selectedIndex);
        },
      },
      inactive: this.previewToggle('isPreviewInactive', '#blk-preview-inactive-toggle', (on) => this.blockPreview?.setInactiveState(on)),
      wireframe: this.previewToggle('isWireframe', '#blk-wireframe-toggle', (on) => this.blockPreview?.setWireframe(on)),
      turntable: this.previewToggle('isAutoRotate', '#blk-autorotate-toggle', (on) => this.blockPreview?.setAutoRotate(on)),
      doorTest: { enabled: () => isDoorProject(selected()), run: () => this.testDoor() },
    };
  }

  private moveSelectedBlock(delta: -1 | 1): void {
    const projects = this.store.workspace.projects;
    const to = this.selectedIndex + delta;
    if (to < 0 || to >= projects.length) return;
    this.store.pushWorkspaceUndo();
    const temp = projects[to]!;
    projects[to] = projects[this.selectedIndex]!;
    projects[this.selectedIndex] = temp;
    this.selectedIndex = to;
    this.store.activeBlockIndex = this.selectedIndex;
    this.store.markDirty('Blocks/order.json', 'block');
  }

  private attachEvents(project: StudioProject, blockJson: BlockJSON): void {
    const projects = this.store.workspace.projects;

    // Search input
    const searchInput = this.container.querySelector('#blk-search-input') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      this.render();
    });

    // Delegated outliner rows click (handles both initial batch and progressively appended rows)
    const outlinerList = this.container.querySelector('#blk-outliner-list') as HTMLElement | null;
    outlinerList?.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest?.('a.dcc-wiki-link')) return;
      const row = target.closest?.('.blk-row-item') as HTMLElement | null;
      if (!row) return;
      const idx = parseInt(row.dataset.idx || '0', 10);
      if (!Number.isNaN(idx)) {
        this.selectedIndex = idx;
        this.store.activeBlockIndex = idx;
        this.render();
      }
    });

    // Block selector (kept for programmatic / unit test selection)
    const selectEl = this.container.querySelector('#blk-select') as HTMLSelectElement | null;
    selectEl?.addEventListener('change', () => {
      this.selectedIndex = parseInt(selectEl.value, 10) || 0;
      this.store.activeBlockIndex = this.selectedIndex;
      this.render();
    });

    // Open in 3D Studio
    const openStudioBtn = this.container.querySelector('#blk-open-studio-btn') as HTMLButtonElement | null;
    openStudioBtn?.addEventListener('click', () => {
      this.store.activeBlockIndex = this.selectedIndex;
      this.callbacks?.onOpenInStudio?.(this.selectedIndex);
    });

    // Paint Texture in 3D Studio
    const paintTexBtn = this.container.querySelector('#blk-paint-tex-btn') as HTMLButtonElement | null;
    paintTexBtn?.addEventListener('click', () => {
      this.store.activeBlockIndex = this.selectedIndex;
      this.callbacks?.onOpenInStudio?.(this.selectedIndex, this.isPreviewInactive ? 'off' : 'on', true);
    });

    // Drop Item Picker
    const pickDropBtn = this.container.querySelector('#blk-pick-drop-btn') as HTMLButtonElement | null;
    pickDropBtn?.addEventListener('click', () => {
      void ItemPickerModal.pick({
        store: this.store,
        targetKind: 'item_or_block',
        currentId: project.meta.drop || project.meta.blockId,
        title: 'Select Drop Item or Block',
      }).then((chosenId) => {
        if (!chosenId) return;
        project.meta.drop = chosenId;
        const dropInput = this.container.querySelector('#blk-drop') as HTMLInputElement | null;
        if (dropInput) dropInput.value = chosenId;
        dropInput?.dispatchEvent(new Event('input', { bubbles: true }));
        this.touch(project);
      });
    });

    // Entry buttons: the same actions the Mod IDE ribbon runs through entryActions().
    const entry = this.entryActions();
    const bindEntry = (sel: string, run: () => void) =>
      this.container.querySelector<HTMLButtonElement>(sel)?.addEventListener('click', run);
    bindEntry('#blk-new-btn', entry.new.run);
    bindEntry('#blk-dup-btn', entry.duplicate.run);
    bindEntry('#blk-move-up-btn', entry.moveUp.run);
    bindEntry('#blk-move-down-btn', entry.moveDown.run);
    bindEntry('#blk-delete-btn', entry.delete.run);

    // Preview Inactive Toggle
    const inactiveToggle = this.container.querySelector('#blk-preview-inactive-toggle') as HTMLInputElement | null;
    inactiveToggle?.addEventListener('change', () => {
      this.isPreviewInactive = inactiveToggle.checked;
      this.blockPreview?.setInactiveState(this.isPreviewInactive);
    });

    // Wireframe Toggle
    const wireToggle = this.container.querySelector('#blk-wireframe-toggle') as HTMLInputElement | null;
    wireToggle?.addEventListener('change', () => {
      this.isWireframe = wireToggle.checked;
      this.blockPreview?.setWireframe(this.isWireframe);
    });

    // Auto-Rotate Toggle
    const rotToggle = this.container.querySelector('#blk-autorotate-toggle') as HTMLInputElement | null;
    rotToggle?.addEventListener('change', () => {
      this.isAutoRotate = rotToggle.checked;
      this.blockPreview?.setAutoRotate(this.isAutoRotate);
    });

    // Texture State Selector (Active / Inactive)
    const texStateSelect = this.container.querySelector('#blk-tex-state-select') as HTMLSelectElement | null;
    texStateSelect?.addEventListener('change', () => {
      const showInactive = texStateSelect.value === 'Inactive';
      this.container.querySelectorAll('.blk-face-input').forEach((el) => {
        (el as HTMLElement).style.display = showInactive ? 'none' : '';
      });
      this.container.querySelectorAll('.blk-face-input-inactive').forEach((el) => {
        (el as HTMLElement).style.display = showInactive ? '' : 'none';
      });
    });

    // 7-Face Texture Inputs
    this.container.querySelectorAll<HTMLInputElement>('.blk-face-input, .blk-face-input-inactive').forEach((inputEl) => {
      inputEl.addEventListener('input', () => {
        const face = inputEl.dataset.face as CubeFace;
        const state = (inputEl.dataset.state || 'Active') as 'Active' | 'Inactive';

        if (!project.meta.textures) project.meta.textures = { Active: {}, Inactive: {} };
        const texStateMap = project.meta.textures as Record<
          'Active' | 'Inactive',
          Partial<Record<CubeFace, string>> | undefined
        >;
        let faceMap = texStateMap[state];
        if (!faceMap) {
          faceMap = {};
          texStateMap[state] = faceMap;
        }
        faceMap[face] = inputEl.value;

        blockJson.Textures = project.meta.textures as BlockJSON['Textures'];
        this.blockPreview?.setBlock(
          blockJson,
          this.buildTextureBank(),
          typeof project.meta.modelObj === 'string' ? project.meta.modelObj : undefined,
          project,
          this.store.entities.emissionTextures,
        );
        this.touch(project);
      });
    });

    // Core Input bindings
    const idInput = this.container.querySelector('#blk-id') as HTMLInputElement | null;
    idInput?.addEventListener('input', () => {
      const id = idInput.value.trim();
      if (!this.store.renameProjectBlockId(project, id)) {
        markIdField(idInput, blockIdProblem(id, this.store.blockIdTaken(id, project)));
        return;
      }
      markIdField(idInput, null);
      this.touch(project);
    });
    if (idInput) resetIdField(idInput, () => project.meta.blockId);

    const nameInput = this.container.querySelector('#blk-name') as HTMLInputElement | null;
    nameInput?.addEventListener('input', () => {
      project.meta.name = nameInput.value;
      const t = this.container.querySelector('#blk-insp-title');
      if (t) t.textContent = `${project.meta.name || project.meta.blockId} (${project.meta.blockId})`;
      this.touch(project);
    });

    const descInput = this.container.querySelector('#blk-description') as HTMLInputElement | null;
    descInput?.addEventListener('input', () => {
      project.meta.description = descInput.value;
      this.touch(project);
    });

    const catInput = this.container.querySelector('#blk-category') as HTMLInputElement | null;
    catInput?.addEventListener('input', () => {
      project.meta.category = catInput.value;
      this.touch(project);
    });

    const massInput = this.container.querySelector('#blk-mass') as HTMLInputElement | null;
    massInput?.addEventListener('input', () => {
      project.meta.mass = parseInt(massInput.value, 10) || 1;
      this.touch(project);
    });

    const duraInput = this.container.querySelector('#blk-durability') as HTMLInputElement | null;
    duraInput?.addEventListener('input', () => {
      project.meta.durability = parseInt(duraInput.value, 10) || 1;
      this.touch(project);
    });

    const ptdInput = this.container.querySelector('#blk-power-to-drill') as HTMLInputElement | null;
    ptdInput?.addEventListener('input', () => {
      project.meta.powerToDrill = parseInt(ptdInput.value, 10) || 0;
      this.touch(project);
    });

    const dropInput = this.container.querySelector('#blk-drop') as HTMLInputElement | null;
    dropInput?.addEventListener('input', () => {
      project.meta.drop = dropInput.value;
      this.touch(project);
    });

    const dropQtyInput = this.container.querySelector('#blk-drop-qty') as HTMLInputElement | null;
    dropQtyInput?.addEventListener('input', () => {
      project.meta.dropQuantity = parseInt(dropQtyInput.value, 10) || 1;
      this.touch(project);
    });

    // Size inputs
    const szX = this.container.querySelector('#blk-size-x') as HTMLInputElement | null;
    const szY = this.container.querySelector('#blk-size-y') as HTMLInputElement | null;
    const szZ = this.container.querySelector('#blk-size-z') as HTMLInputElement | null;
    const updateSize = () => {
      project.meta.size = {
        x: parseInt(szX?.value || '1', 10) || 1,
        y: parseInt(szY?.value || '1', 10) || 1,
        z: parseInt(szZ?.value || '1', 10) || 1,
      };
      blockJson.Size = project.meta.size as unknown as BlockJSON['Size'];
      this.blockPreview?.setBlock(
        blockJson,
        this.buildTextureBank(),
        typeof project.meta.modelObj === 'string' ? project.meta.modelObj : undefined,
        project,
        this.store.entities.emissionTextures,
      );
      this.touch(project);
    };
    szX?.addEventListener('input', updateSize);
    szY?.addEventListener('input', updateSize);
    szZ?.addEventListener('input', updateSize);

    // Type Selector switching (supports all Spacebox 0.1.5.1 + 16 Spacebox 0.1.6 block types)
    const typeSelect = this.container.querySelector('#blk-type-select') as HTMLSelectElement | null;
    typeSelect?.addEventListener('change', () => {
      const nextType = typeSelect.value.trim().toLowerCase() || 'block';
      this.recordMetaUndo('blk-type-select', true);
      project.meta.rawType = nextType;
      if ((STUDIO_BLOCK_TYPES as readonly string[]).includes(nextType)) {
        project.meta.type = nextType as StudioBlockType;
      } else {
        project.meta.type = 'cube';
      }
      if (!isPlainRecord(project.meta.rawBlockJson)) project.meta.rawBlockJson = {};
      project.meta.rawBlockJson.Type = nextType;
      const m016: StudioBlockMeta016Compat = project.meta;
      const defaultTypeSec: Record<string, [string, StudioBlockSecPropKey, Record<string, unknown>]> = {
        airlock: ['Airlock', 'airlock', { Range: 2, PullSeconds: 1.5, PowerShare: 300 }],
        assembler: ['Assembler', 'assembler', { CraftTime: 4, Power: 20, InputSlots: 6, OutputSlots: 2 }],
        charger: ['Charger', 'charger', { Resource: 'power', Capacity: 200, Rate: 25 }],
        consumer: ['Consumer', 'consumer', { Power: 10 }],
        fuelport: ['FuelPort', 'fuelPort', { FuelItem: 'fuel_canister', UnitsPerItem: 100 }],
        gyroscope: ['Gyroscope', 'gyroscope', { Torque: 40, Power: 12 }],
        neonsign: ['Neon', 'neon', { DefaultColor: 'cyan' }],
        repairbench: ['RepairBench', 'repairBench', { Power: 25 }],
        repellent: ['Repellent', 'repellent', { Radius: 24, Mobs: ['mineral_parasite'] }],
        sorter: ['Sorter', 'sorter', { TransferInterval: 0.25, Power: 10, FilterSlots: 6, InputSides: ['Down'] }],
        spotlight: ['Spotlight', 'spotlight', { Power: 8, Range: 40, BeamLength: 40, Angle: 20, Intensity: 1.4 }],
        tank: ['Tank', 'tank', { Capacity: 1000, FuelItem: 'fuel_canister', UnitsPerItem: 100 }],
        gravity: ['Gravity', 'gravity', { Radius: 32, Strength: 9.81, Power: 200, PlayerGravityScale: 2.5 }],
      };
      const initSpec = defaultTypeSec[nextType];
      if (initSpec) {
        const [secKey, propKey, secDefaults] = initSpec;
        if (!isPlainRecord(project.meta.rawBlockJson[secKey]) && !isPlainRecord(m016[propKey])) {
          const cloned = JSON.parse(JSON.stringify(secDefaults)) as Record<string, unknown>;
          project.meta.rawBlockJson[secKey] = cloned;
          m016[propKey] = cloned;
        }
      }
      if (nextType === 'door' && !project.meta.door) {
        project.meta.door = { MoveDirection: 'Up', Speed: 1, OpenTime: 3, AutoClose: true };
        project.meta.rawBlockJson.Door = project.meta.door;
      }
      this.render();
      this.touch(project);
    });

    // Cannon fields
    const cannonProj = this.container.querySelector('#blk-cannon-projectile') as HTMLInputElement | null;
    cannonProj?.addEventListener('input', () => {
      this.recordMetaUndo('blk-cannon-projectile', false);
      if (!project.meta.cannon) project.meta.cannon = { Projectile: '' };
      project.meta.cannon.Projectile = cannonProj.value;
      if (isPlainRecord(project.meta.rawBlockJson)) project.meta.rawBlockJson.Cannon = project.meta.cannon;
      this.touch(project);
    });

    // Explosive fields
    const expRadius = this.container.querySelector('#blk-exp-radius') as HTMLInputElement | null;
    expRadius?.addEventListener('input', () => {
      this.recordMetaUndo('blk-exp-radius', false);
      if (!project.meta.explosive) project.meta.explosive = {};
      project.meta.explosive.Radius = parseFloat(expRadius.value) || 0;
      if (isPlainRecord(project.meta.rawBlockJson)) project.meta.rawBlockJson.Explosive = project.meta.explosive;
      this.touch(project);
    });

    // Generator fields
    const genPower = this.container.querySelector('#blk-gen-power') as HTMLInputElement | null;
    genPower?.addEventListener('input', () => {
      this.recordMetaUndo('blk-gen-power', false);
      if (!project.meta.generator) project.meta.generator = {};
      project.meta.generator.Power = parseFloat(genPower.value) || 0;
      if (isPlainRecord(project.meta.rawBlockJson)) project.meta.rawBlockJson.Generator = project.meta.generator;
      this.touch(project);
    });

    // Storage fields
    const storX = this.container.querySelector('#blk-stor-x') as HTMLInputElement | null;
    const storY = this.container.querySelector('#blk-stor-y') as HTMLInputElement | null;
    const updateStor = () => {
      this.recordMetaUndo('blk-stor', false);
      if (!project.meta.storageSize) project.meta.storageSize = { x: 8, y: 5 };
      project.meta.storageSize.x = parseInt(storX?.value || '8', 10) || 1;
      project.meta.storageSize.y = parseInt(storY?.value || '5', 10) || 1;
      if (isPlainRecord(project.meta.rawBlockJson)) project.meta.rawBlockJson.StorageSize = project.meta.storageSize;
      this.touch(project);
    };
    storX?.addEventListener('input', updateStor);
    storY?.addEventListener('input', updateStor);

    // Entity Plugin Context Actions (MediaWiki & custom block plugins)
    bindEntityPluginActions(
      this.container,
      this.store,
      'block',
      () => {
        const cur = this.getCurrentProject();
        return { blockId: cur.meta.blockId, project: cur };
      },
      {
        onStatus: (msg) => this.callbacks?.onStatus(msg),
        onError: (msg) => this.callbacks?.onError(msg),
      },
    );

    // Raw JSON Modal
    const rawJsonBtn = this.container.querySelector('#blk-raw-json-btn') as HTMLButtonElement | null;
    rawJsonBtn?.addEventListener('click', () => this.openRawJson());
  }

  private cancelPendingHeavyTasks(): void {
    this.store.cancelBackground('blk-heavy:');
    this.pendingHeavyKeys.clear();
  }

  private revokeBlobUrls(): void {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const u of this.createdBlobUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          /* ignore */
        }
      }
    }
    this.createdBlobUrls = [];
  }

  unmount(): void {
    this.destroyed = true;
    this.mounted = false;
    this.renderedDomKey = '';
    this.progressiveHandle?.cancel();
    this.progressiveHandle = null;
    this.thumbHydrator?.disconnect();
    this.thumbHydrator = null;
    this.cancelPendingHeavyTasks();
    this.revokeBlobUrls();
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    for (const ac of this.autocompletes) ac.destroy();
    this.autocompletes = [];
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.unsubWiki) {
      this.unsubWiki();
      this.unsubWiki = null;
    }
    if (this.blockPreview) {
      this.blockPreview.destroy();
      this.blockPreview = null;
    }
    if (this.dynamicParamsEditor) {
      this.dynamicParamsEditor.destroy();
      this.dynamicParamsEditor = null;
    }
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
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
  }

  destroy(): void {
    this.unmount();
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    const project = this.getCurrentProject();
    if (!project) return;
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    this.rawJsonModal = new RawJsonEditorComponent({
      title: `Raw Block JSON — ${project.meta.blockId}`,
      filePath: `Blocks/${project.meta.category || 'Custom'}/${project.meta.blockId}/${project.meta.blockId}.json`,
      initialValue: this.toBlockJSON(project),
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const p = parsed as BlockJSON;
          this.recordMetaUndo('blk-raw-json', true);
          project.meta.rawBlockJson = JSON.parse(JSON.stringify(p)) as Record<string, unknown>;
          if (p.ID && p.ID !== project.meta.blockId) {
            const oldId = String(project.meta.blockId || '');
            if (this.store.renameProjectBlockId(project, p.ID)) {
              if (oldId) blockThumbCache.invalidate(oldId);
              blockThumbCache.invalidate(p.ID);
            } else {
              (project.meta.rawBlockJson as Record<string, unknown>).ID = oldId;
              this.callbacks?.onError(`The block keeps the id "${oldId}": ${blockIdProblem(String(p.ID).trim(), this.store.blockIdTaken(String(p.ID).trim(), project))}.`);
            }
          }
          if (p.Name) project.meta.name = p.Name;
          if (p.Description !== undefined) project.meta.description = p.Description;
          if (p.Category) project.meta.category = p.Category;
          if (p.Type) {
            const lowerT = p.Type.trim().toLowerCase();
            project.meta.rawType = p.Type;
            project.meta.type = (STUDIO_BLOCK_TYPES as readonly string[]).includes(lowerT)
              ? (lowerT as StudioBlockType)
              : 'cube';
          }
          if (p.Mass !== undefined) project.meta.mass = p.Mass;
          if (p.Durability !== undefined) project.meta.durability = p.Durability;
          if (p.PowerToDrill !== undefined) project.meta.powerToDrill = p.PowerToDrill;
          if (p.Drop !== undefined) project.meta.drop = p.Drop;
          if (p.DropQuantity !== undefined) project.meta.dropQuantity = p.DropQuantity;
          if (typeof p.IsTransparent === 'boolean') project.meta.isTransparent = p.IsTransparent;
          if (isPlainRecord(p.FrontDirection)) {
            project.meta.frontDirection = {
              x: Number(p.FrontDirection.x ?? 0),
              y: Number(p.FrontDirection.y ?? 0),
              z: Number(p.FrontDirection.z ?? 1),
            };
          }
          if (typeof p.TextureFit === 'boolean') project.meta.textureFit = p.TextureFit;
          if (typeof p.CellPixels === 'number') project.meta.cellPixels = p.CellPixels;
          if (p.LightColor !== undefined) project.meta.lightColor = p.LightColor;
          if (isPlainRecord(p.Frame)) project.meta.frame = p.Frame as StudioProject['meta']['frame'];
          if (isPlainRecord(p.Sign)) project.meta.sign = p.Sign;
          if (isPlainRecord(p.Door)) project.meta.door = p.Door;
          const m016: StudioBlockMeta016Compat = project.meta;
          m016.components = Array.isArray(p.Components) ? [...p.Components] : undefined;
          m016.rotatable = typeof p.Rotatable === 'boolean' ? p.Rotatable : undefined;
          m016.upright = typeof p.Upright === 'boolean' ? p.Upright : undefined;
          m016.facesPlayer = typeof p.FacesPlayer === 'boolean' ? p.FacesPlayer : undefined;
          m016.steps = typeof p.Steps === 'boolean' ? p.Steps : undefined;
          m016.climbable = typeof p.Climbable === 'boolean' ? p.Climbable : undefined;
          m016.glowsWhenDropped = typeof p.GlowsWhenDropped === 'boolean' ? p.GlowsWhenDropped : undefined;
          m016.senseColor = p.SenseColor;
          m016.airlock = isPlainRecord(p.Airlock) ? p.Airlock : undefined;
          m016.assembler = isPlainRecord(p.Assembler) ? p.Assembler : undefined;
          m016.charger = isPlainRecord(p.Charger) ? p.Charger : undefined;
          m016.consumer = isPlainRecord(p.Consumer) ? p.Consumer : undefined;
          m016.dispenser = isPlainRecord(p.Dispenser) ? p.Dispenser : undefined;
          m016.fuelPort = isPlainRecord(p.FuelPort) ? p.FuelPort : undefined;
          m016.gravity = isPlainRecord(p.Gravity) ? p.Gravity : undefined;
          m016.gyroscope = isPlainRecord(p.Gyroscope) ? p.Gyroscope : undefined;
          m016.neon = isPlainRecord(p.Neon) ? p.Neon : undefined;
          m016.repairBench = isPlainRecord(p.RepairBench) ? p.RepairBench : undefined;
          m016.repellent = isPlainRecord(p.Repellent) ? p.Repellent : undefined;
          m016.seat = isPlainRecord(p.Seat) ? p.Seat : undefined;
          m016.sorter = isPlainRecord(p.Sorter) ? p.Sorter : undefined;
          m016.spotlight = isPlainRecord(p.Spotlight) ? p.Spotlight : undefined;
          m016.tank = isPlainRecord(p.Tank) ? p.Tank : undefined;
          if (isPlainRecord(p.Sounds)) project.meta.sounds = p.Sounds as StudioProject['meta']['sounds'];
          if (isPlainRecord(p.Disassembler)) project.meta.disassembler = p.Disassembler;
          if (p.Cannon) project.meta.cannon = p.Cannon;
          if (p.Explosive) project.meta.explosive = p.Explosive;
          if (p.Generator) project.meta.generator = p.Generator;
          if (p.StorageSize) project.meta.storageSize = p.StorageSize;
          if (p.Textures) project.meta.textures = p.Textures;
          this.touch(project);
          this.render();
        }
      },
    });
    this.rawJsonModal.open();

  }

  /** Slides the selected door open or closed in the preview and plays its sound (the Test button and the ribbon run this). */
  testDoor(): void {
    const project = this.getCurrentProject();
    if (!isDoorProject(project)) return;
    const doorBtn = this.container.querySelector('#blk-door-test') as HTMLButtonElement | null;
    const opening = this.blockPreview?.toggleDoor();
    const d = (project.meta.door ?? {}) as Record<string, unknown>;
    const snd = opening ? d.OpenSound : d.CloseSound;
    if (typeof snd === 'string' && snd) void this.store.playSoundKey(snd);
    if (doorBtn) doorBtn.textContent = opening ? 'Close door' : 'Test Open / Close';

  }
}
