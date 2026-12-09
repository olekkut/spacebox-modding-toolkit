// Workspace 1: Spacebox-style Mod Pack & Atlas Hub
// Modeled cleanly after Spacebox's built-in GameSet & Texture Pack Editor (Overview, Blocks, Atlases, All Files),
// directly connected to the shared StudioStore (3D Model & Paint + Ship Builder).
import { modSectionPanels, type SectionPanelDef, type SectionPanelInstance } from './mod/section-panels';
import { mountPanel } from './workspace/panel';
import { ModLayoutController } from './mod/mod-layout';
import { createModState, type EntryActions, type ModState } from './mod/mod-state';
import { bridgeField } from './state/slice';
import {
  STUDIO_PRESETS,
  compileProjectToObj,
  createBoxElement,
  createPresetProject,
  type StudioPresetKey,
  type StudioProject,
  type TextureLayer,
} from '../core/model-studio';
import {
  summarizeWorkspace,
  type StudioWorkspace,
  type WorkspaceFileEntry,
  type WorkspaceSummary,
} from '../core/studio-workspace';
import { escapeHtml } from '../core/syntax-highlight';
import { resolveMobAsset } from '../core/mobs';
import { StudioStore } from './studio-store';
import { iconSvg, ribbonIconSvg } from './components/icons';
import { MobPreview } from './preview/mob-preview';
import { releaseHiddenPreviews } from './preview/preview-utils';
import { installRefDecorations } from './components/autocomplete';
import { installFieldMenus } from './components/field-menu';
import { installFieldTooltips } from './components/field-help-tooltip';
import type { ModHubSection, ModHubCallbacks } from './mod-hub-types';
import { Splitter, attachCollapsibleBoxes, attachNumericScrubbing } from './components/splitter';

export type { ModHubSection, ModHubCallbacks } from './mod-hub-types';

function computeIconSig(bytes: Uint8Array): number {
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export class ModPackHubPanel {
  private section: ModHubSection = 'overview';
  /** Open section and selected entries, shared with the ribbon commands and plugins (src/ui/mod/mod-state.ts). */
  readonly state: ModState = createModState();
  /** Sections that are module panels (src/ui/mod/section-panels.ts), and the ones mounted so far. */
  private sectionDefs = new Map<ModHubSection, SectionPanelDef>();
  private sectionPanels = new Map<ModHubSection, SectionPanelInstance>();
  private mountingSections = new Set<ModHubSection>();
  /** The section list's layout (open, folded or automatic); set when the hub is first mounted. */
  layout: ModLayoutController | null = null;

  // Milestone 2 panels

  // Milestone 3 panels

  // Milestone 4 panels

  private cachedEntries: WorkspaceFileEntry[] | null = null;
  private workspaceRev = 0;
  private cachedSummaryKey = '';
  private cachedSummary: WorkspaceSummary | null = null;
  private cachedFastFileCountKey = '';
  private cachedFastFileCount = 0;
  private iconUrl = '';
  private lastIconBytes: Uint8Array | null = null;
  private lastIconSig = 0;
  private active = true;
  private mounted = false;
  private sectionEls = new Map<ModHubSection, HTMLElement>();
  private navButtons: HTMLButtonElement[] = [];
  private navBadges = new Map<string, HTMLElement>();
  private headSubEl: HTMLElement | null = null;
  private stopDecorations: (() => void) | null = null;
  private stopFieldMenus: (() => void) | null = null;
  private unsub: (() => void) | null = null;

  constructor(private root: HTMLElement, private store: StudioStore, private cb: ModHubCallbacks) {
    for (const def of modSectionPanels(store, cb, this.state)) this.sectionDefs.set(def.section, def);
    // `section` reads and writes the shared slice; the nav and the section frames follow it.
    bridgeField(this, 'section', this.state.section, 'section');
    this.state.section.on(() => {
      if (this.mounted) this.syncSectionVisibility();
    });
  }

  mount(section?: ModHubSection): void {
    if (!this.mounted) {
      MobPreview.setDefaultAssetResolver(
        (path) =>
          resolveMobAsset(this.store.entities.mobAssets, path) ??
          this.store.getInstallResourceBytes(path) ??
          this.store.getFileBytes(path),
      );
      this.renderShell();
      this.layout = new ModLayoutController(this.root);
      this.bindEvents();
      this.unsub = this.store.subscribe((kind) => {
        if (kind !== 'saved') {
          this.workspaceRev++;
          this.cachedEntries = null;
          this.cachedSummary = null;
          this.cachedFastFileCountKey = '';
          // Thumbnails are cached by a content signature, so nothing needs wiping here: changed blocks re-render
          // lazily and untouched ones (all the others) are cache hits.
        }
        if (!this.active) return;
        // Typing in a block field must not rebuild the inspector (it would drop focus after every keystroke).
        const ae = document.activeElement as HTMLElement | null;
        const typing = !!ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && this.root.contains(ae);
        if ((kind === 'block' || kind === 'meta') && this.section === 'blocks' && typing) {
          this.renderHeader();
          return;
        }
        this.syncAll(false);
      });
      const body = this.root.querySelector<HTMLElement>('.mh-body');
      if (body) {
        this.stopDecorations = installRefDecorations(body, this.store);
        this.stopFieldMenus = installFieldMenus(body, () => this.store.fieldSchema);
      }
      this.mounted = true;
    }
    this.active = true;
    if (section) this.setSection(section);
    else this.syncAll(false);
  }

  setActive(visible: boolean, section?: ModHubSection): void {
    this.active = visible;
    if (!visible) {
      if (this.mounted) this.syncSectionVisibility();
      requestAnimationFrame(() => releaseHiddenPreviews());
      return;
    }
    if (!this.mounted) {
      this.mount(section);
      return;
    }
    if (section) this.section = section;
    this.syncAll(true);
  }

  /** Whether `section` is one of the Mod IDE's sections. */
  hasSection(section: string): section is ModHubSection {
    return this.sectionDefs.has(section as ModHubSection);
  }

  setSection(sec: ModHubSection): void {
    this.section = sec;
    this.store.activeSection = sec;
    this.syncSectionVisibility();
    // At most the visible section keeps a WebGL context: free the ones of sections that were just hidden.
    releaseHiddenPreviews();
    this.syncAll(true, true);
  }

  /** A section mounted as a module panel, or null (not a panel yet, or not visited yet). */
  sectionPanel(section: ModHubSection): SectionPanelInstance | null {
    return this.sectionPanels.get(section) ?? null;
  }

  /** The open section's list actions, for the Mod IDE commands; null when the section has none (yet). */
  entryActions(): EntryActions | null {
    if (!this.active || !this.mounted) return null;
    return this.sectionPanels.get(this.section)?.entryActions() ?? null;
  }

  private q<T extends HTMLElement>(sel: string): T {
    return this.root.querySelector(sel) as T;
  }

  private renderShell(): void {
    const starterCards = STUDIO_PRESETS.map((p) =>
      `<button type="button" class="st-tplcard" data-tpl="${escapeHtml(p.key)}"><b>${escapeHtml(p.label)}</b><small>${escapeHtml(p.summary)}</small></button>`,
    ).join('') +
      `<button type="button" class="st-tplcard" data-tpl="__blank"><b>Blank 1x1 Cube</b><small>Clean cube ready for sculpting from scratch</small></button>`;

    const canDirectFs = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

    this.root.innerHTML = `
      <div class="mh-toolbar">
        <button id="mh-save-dir" type="button" title="${canDirectFs ? 'Save mod files straight to your Spacebox Extensions folder' : 'Direct folder write requires Chromium; use Export Mod (.zip)'}">Save Folder</button>
        <button id="mh-export-zip" type="button" class="primary" title="Package entire Mod as Spacebox Extension .zip">Export Mod (.zip)</button>
        <span class="st-sep"></span>
        <button id="mh-new-block" type="button" title="Add a new 3D block to this Mod">+ New Block</button>
        <button id="mh-open-dir" type="button" title="Open any unpacked Spacebox Extension folder (e.g. Mods/Extensions/...)">Open Folder</button>
        <button id="mh-demo-mw" type="button" title="Load built-in 26-block olekkut's MechWorks volumetric demo mod">MechWorks Demo</button>
        <button id="mh-new-mod" type="button" title="Start a fresh custom Extension mod from scratch">New Mod</button>
        <input id="mh-in-folder" type="file" webkitdirectory hidden />
        <span class="sp"></span>
        <span id="mh-head-sub" class="muted mono" style="font-size:11px">26 blocks, ready</span>
      </div>

      <div class="mh-body">
        <nav class="mh-nav" id="mh-nav" aria-label="Mod Sections">
          <button type="button" data-sec="overview" data-label="Overview" class="on"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('overview', 14)}Overview</span><small id="mh-nav-cfg">config.json</small></button>
          <button type="button" data-sec="player" data-label="Player"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('player', 14)}Player</span><small id="mh-nav-player">stats</small></button>
          <button type="button" data-sec="blocks" data-label="Blocks"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('cube', 14)}Blocks</span><small id="mh-nav-blocks">26</small></button>
          <button type="button" data-sec="items" data-label="Items"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('items', 14)}Items</span><small id="mh-nav-items">0</small></button>
          <button type="button" data-sec="projectiles" data-label="Projectiles"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('projectile', 14)}Projectiles</span><small id="mh-nav-projectiles">0</small></button>
          <button type="button" data-sec="recipes" data-label="Recipes"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('recipe', 14)}Recipes</span><small id="mh-nav-recipes">-</small></button>
          <button type="button" data-sec="disassembly" data-label="Disassembly"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('disassembly', 14)}Disassembly</span><small id="mh-nav-disassembly">-</small></button>
          <button type="button" data-sec="loot" data-label="Loot"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('loot', 14)}Loot</span><small id="mh-nav-loot">-</small></button>
          <button type="button" data-sec="mobs" data-label="Mobs"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('mob', 14)}Mobs</span><small id="mh-nav-mobs">0</small></button>
          <button type="button" data-sec="ships" data-label="Ships"><span style="display:inline-flex;align-items:center;gap:6px;">${ribbonIconSvg('ship', 14)}Ships</span><small id="mh-nav-ships">-</small></button>
          <button type="button" data-sec="generation" data-label="Generation"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('generation', 14)}Generation</span><small id="mh-nav-generation">-</small></button>
          <button type="button" data-sec="tutorials" data-label="Tutorials"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('tutorial', 14)}Tutorials</span><small id="mh-nav-tutorials">-</small></button>
          <button type="button" data-sec="sounds" data-label="Sounds"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('sound', 14)}Sounds</span><small id="mh-nav-sounds">-</small></button>
          <button type="button" data-sec="atlases" data-label="Atlases"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('atlas', 14)}Atlases</span><small id="mh-nav-atlases">66</small></button>
          <button type="button" data-sec="files" data-label="All files"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('folder', 14)}All files</span><small id="mh-nav-files">-</small></button>
          <button type="button" data-sec="pack" data-label="Texture Pack"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('texturePack', 14)}Texture Pack</span><small id="mh-nav-pack">-</small></button>
        </nav>

        <!-- Section: Overview -->
        <section class="mh-stage" id="mh-sec-overview" style="display:none"></section>

        <!-- Section: Player -->
        <section class="mh-stage" id="mh-sec-player" style="display:none"></section>

        <!-- Section: Blocks -->
        <section class="mh-stage" id="mh-sec-blocks" style="display:none"></section>

        <!-- Section: Items -->
        <section class="mh-stage" id="mh-sec-items" style="display:none"></section>

        <!-- Section: Projectiles -->
        <section class="mh-stage" id="mh-sec-projectiles" style="display:none"></section>

        <!-- Section: Mobs -->
        <section class="mh-stage" id="mh-sec-mobs" style="display:none"></section>

        <!-- Section: Ships (ships.json) -->
        <section class="mh-stage" id="mh-sec-ships" style="display:none"></section>

        <!-- Section: Recipes -->
        <section class="mh-stage" id="mh-sec-recipes" style="display:none"></section>

        <!-- Section: Disassembly -->
        <section class="mh-stage" id="mh-sec-disassembly" style="display:none"></section>

        <!-- Section: Loot -->
        <section class="mh-stage" id="mh-sec-loot" style="display:none"></section>

        <!-- Section: Generation -->
        <section class="mh-stage" id="mh-sec-generation" style="display:none"></section>

        <!-- Section: Tutorials -->
        <section class="mh-stage" id="mh-sec-tutorials" style="display:none"></section>

        <!-- Section: Sounds -->
        <section class="mh-stage" id="mh-sec-sounds" style="display:none"></section>

        <!-- Section: Atlases -->
        <section class="mh-stage" id="mh-sec-atlases" style="display:none"></section>

        <!-- Section: All Files -->
        <section class="mh-stage" id="mh-sec-files" style="display:none"></section>

        <!-- Section: Texture Pack -->
        <section class="mh-stage" id="mh-sec-pack" style="display:none"></section>
      </div>

      <!-- Starter Preset Picker Modal -->
      <div id="mh-starter-modal" class="st-modal" role="dialog" aria-modal="true" aria-label="New 3D Block">
        <div class="st-cardbox">
          <h2>Create a New 3D Block</h2>
          <div class="muted" style="font-size:12px">Pick a starter silhouette — you can refine its 3D boxes, cylinders, pivots, and pixel textures immediately.</div>
          <div class="st-cards" id="mh-tpl-cards">${starterCards}</div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px">
            <button id="mh-tpl-cancel" type="button">Cancel</button>
          </div>
        </div>
      </div>
    `;

    this.sectionEls.clear();
    const allSections: ModHubSection[] = [
      'overview',
      'player',
      'blocks',
      'items',
      'projectiles',
      'mobs',
      'ships',
      'recipes',
      'disassembly',
      'loot',
      'generation',
      'tutorials',
      'sounds',
      'atlases',
      'files',
      'pack',
    ];
    for (const s of allSections) {
      const el = this.root.querySelector<HTMLElement>(`#mh-sec-${s}`);
      if (el) this.sectionEls.set(s, el);
    }
    this.navButtons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('#mh-nav button[data-sec]'));
    this.headSubEl = this.root.querySelector<HTMLElement>('#mh-head-sub');
    this.navBadges.clear();
    for (const id of [
      'mh-nav-blocks',
      'mh-nav-atlases',
      'mh-nav-files',
      'mh-nav-player',
      'mh-nav-items',
      'mh-nav-projectiles',
      'mh-nav-mobs',
      'mh-nav-ships',
      'mh-nav-recipes',
      'mh-nav-disassembly',
      'mh-nav-loot',
      'mh-nav-tutorials',
      'mh-nav-generation',
      'mh-nav-sounds',
      'mh-nav-pack',
    ]) {
      const el = this.root.querySelector<HTMLElement>(`#${id}`);
      if (el) this.navBadges.set(id, el);
    }
  }

  private bindEvents(): void {
    // Nav switching
    this.q('#mh-nav').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button[data-sec]') as HTMLButtonElement | null;
      if (btn) this.setSection(btn.dataset.sec as ModHubSection);
    });

    // Toolbar actions
    this.q('#mh-demo-mw').addEventListener('click', () => {
      this.store.loadDemoMechWorks();
      this.cb.onStatus("Loaded olekkut's MechWorks (26 volumetric blocks)");
    });
    this.q('#mh-new-mod').addEventListener('click', () => {
      this.store.loadBlankMod();
      this.cb.onStatus('Started a new Spacebox Extension workspace');
    });
    this.q('#mh-export-zip').addEventListener('click', () => {
      try {
        this.cb.onStatus(this.store.exportZip());
      } catch (err) {
        this.cb.onError(err instanceof Error ? err.message : String(err));
      }
    });
    this.q('#mh-save-dir').addEventListener('click', async () => {
      try {
        this.cb.onStatus(await this.store.saveToDirectory());
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/abort/i.test(msg)) this.cb.onError(msg);
      }
    });
    this.q('#mh-open-dir').addEventListener('click', async () => {
      try {
        this.cb.onStatus(await this.store.openWithDirectoryPicker());
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === 'DIRECT_PICKER_UNAVAILABLE') {
          this.q<HTMLInputElement>('#mh-in-folder').click();
        } else if (!/abort/i.test(msg)) {
          this.cb.onError(msg);
        }
      }
    });
    this.q('#mh-in-folder').addEventListener('change', async (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (!files?.length) return;
      try {
        this.cb.onStatus(await this.store.trackAsync(this.store.openFromFileList(files), 'loading folder'));
      } catch (err) {
        this.cb.onError(err instanceof Error ? err.message : String(err));
      } finally {
        (e.target as HTMLInputElement).value = '';
      }
    });

    // New Block starter modal
    const openNewModal = () => this.q('#mh-starter-modal').classList.add('show');
    this.q('#mh-new-block').addEventListener('click', openNewModal);
    this.q('#mh-tpl-cancel').addEventListener('click', () => this.q('#mh-starter-modal').classList.remove('show'));
    this.q('#mh-tpl-cards').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button[data-tpl]') as HTMLButtonElement | null;
      if (!btn) return;
      const tpl = btn.dataset.tpl!;
      const created: StudioProject = tpl === '__blank'
        ? (() => {
            const b = createPresetProject('hull_wedge');
            b.meta.blockId = 'custom_block';
            b.meta.name = 'Custom Block';
            b.meta.modelName = 'custom_block';
            b.meta.texName = 'custom_blockTex';
            b.elements = [createBoxElement({ name: 'Main Cube', from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] })];
            return b;
          })()
        : createPresetProject(tpl as StudioPresetKey);
      this.q('#mh-starter-modal').classList.remove('show');
      this.store.addProject(created, true);
      this.setSection('blocks');
      this.cb.onStatus(`Added "${created.meta.name}" to ${this.store.workspace.modName}`);
    });
  }

  private prepareWorkspaceWithEntities(base: StudioWorkspace): StudioWorkspace {
    return this.store.syncWorkspaceSnapshot(base);
  }

  private getFileEntries(): WorkspaceFileEntry[] {
    if (!this.cachedEntries) {
      try {
        this.cachedEntries = this.store.getWorkspaceFileEntries();
      } catch {
        return [];
      }
    }
    return this.cachedEntries;
  }

  private syncSectionVisibility(): void {
    for (const [s, el] of this.sectionEls) {
      const visible = this.active && this.section === s;
      el.style.display = visible ? 'block' : 'none';
      el.dataset.hubHidden = visible ? '0' : '1';
    }
    for (const b of this.navButtons) {
      b.classList.toggle('on', b.dataset.sec === this.section);
    }
  }

  private getSummaryCached(): WorkspaceSummary {
    const ws = this.store.workspace;
    const key = `${this.workspaceRev}|${ws.modId}|${ws.modName}|${ws.projects.length}`;
    if (this.cachedSummary && this.cachedSummaryKey === key) {
      return this.cachedSummary;
    }
    const summary = summarizeWorkspace(ws);
    this.cachedSummaryKey = key;
    this.cachedSummary = summary;
    return summary;
  }

  private getFastFileCount(): number {
    const files = this.sectionPanels.get('files')?.count?.();
    if (files !== undefined) return files;
    if (this.cachedEntries) {
      return this.cachedEntries.length;
    }
    const ws = this.store.workspace;
    const ent = this.store.entities;
    const key = [
      this.workspaceRev,
      ws.projects.length,
      ent.rawFiles.size,
      ent.items.size,
      ent.projectiles.size,
      ent.mobs.size,
      ent.soundFiles.size,
      ent.asteroids.size,
      ent.biomes.size,
      ent.lootTables.size,
      ent.tutorials.size,
      ent.machineRecipes.size,
      ent.blueprints.size,
    ].join('|');
    if (this.cachedFastFileCountKey === key) {
      return this.cachedFastFileCount;
    }
    let count = 2 + ws.projects.length * 3 + ent.rawFiles.size + ent.items.size + ent.projectiles.size + ent.mobs.size + ent.soundFiles.size;
    if (ent.rawFiles.has('config.json')) count = Math.max(1, count - 1);
    this.cachedFastFileCountKey = key;
    this.cachedFastFileCount = count;
    return count;
  }

  private renderHeader(): void {
    const ws = this.store.workspace;
    const summary = this.getSummaryCached();
    const nextIcon = ws.iconPng ?? null;
    const nextSig = nextIcon ? computeIconSig(nextIcon) : 0;
    const iconChanged =
      nextIcon !== this.lastIconBytes ||
      nextSig !== this.lastIconSig ||
      (nextIcon !== null && nextIcon.byteLength > 0 && !this.iconUrl);
    if (iconChanged) {
      if (this.iconUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(this.iconUrl);
        } catch {
          /* ignore */
        }
        this.iconUrl = '';
      }
      this.lastIconBytes = nextIcon;
      this.lastIconSig = nextSig;
      if (nextIcon && nextIcon.byteLength > 0 && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
          this.iconUrl = URL.createObjectURL(new Blob([nextIcon as BlobPart], { type: 'image/png' }));
        } catch {
          this.iconUrl = '';
        }
      }
    }
    const setBadge = (id: string, text: string): void => {
      const el = this.navBadges.get(id);
      if (el && el.textContent !== text) el.textContent = text;
    };
    const issuesTxt = summary.issueCount > 0 ? `${summary.issueCount} issues` : this.store.dirty ? 'unsaved edits' : 'ready';
    const subTxt = `${summary.blockCount} blocks, ${issuesTxt}`;
    if (this.headSubEl && this.headSubEl.textContent !== subTxt) {
      this.headSubEl.textContent = subTxt;
    }

    setBadge('mh-nav-blocks', String(summary.blockCount));
    setBadge('mh-nav-atlases', String(summary.activeTexCount + summary.offTexCount + summary.emTexCount));
    setBadge('mh-nav-files', String(this.getFastFileCount()));

    const spawnCount = this.store.entities.player?.GiveItemsOnStart?.length ?? 0;
    setBadge('mh-nav-player', spawnCount > 0 ? `${spawnCount} items` : 'stats');
    setBadge('mh-nav-items', String(this.store.entities.items.size));
    setBadge('mh-nav-projectiles', String(this.store.entities.projectiles.size));
    const extEntities = this.store.entities as StudioStore['entities'] & {
      structures?: Map<string, Record<string, unknown>>;
      shipPhysics?: Record<string, unknown> | null;
    };
    const extWorkspace = this.store.workspace as StudioStore['workspace'] & {
      structures?: Map<string, Record<string, unknown>>;
      shipPhysics?: Record<string, unknown> | null;
    };
    const structCount =
      extEntities.structures?.size ??
      extWorkspace.structures?.size ??
      Array.from(this.store.entities.rawFiles.keys()).filter((k) => /^Structures\/.+\.json$/i.test(k)).length;
    const hasShipsJson = Boolean(
      extEntities.shipPhysics ||
        extWorkspace.shipPhysics ||
        this.store.entities.rawFiles.has('ships.json') ||
        (this.store.workspace.extraFiles instanceof Map
          ? this.store.workspace.extraFiles.has('ships.json')
          : this.store.workspace.extraFiles?.['ships.json']),
    );

    setBadge('mh-nav-mobs', String(this.store.entities.mobs.size));
    setBadge('mh-nav-ships', hasShipsJson ? 'ships.json' : '-');
    setBadge('mh-nav-recipes', String(this.store.entities.blueprints.size + this.store.entities.machineRecipes.size));
    setBadge('mh-nav-disassembly', String(this.store.entities.disassemblyItems.size));
    setBadge('mh-nav-loot', String(this.store.entities.lootTables.size));
    setBadge('mh-nav-tutorials', String(this.store.entities.tutorials.size));
    setBadge('mh-nav-generation', String(this.store.entities.asteroids.size + this.store.entities.biomes.size + structCount));
    setBadge('mh-nav-sounds', String(this.store.entities.soundFiles.size));
    setBadge('mh-nav-pack', String(this.store.entities.packOverrides?.size ?? 0));
  }

  private syncAll(fromTabSwitch = false, skipVisibilitySync = false): void {
    if (!skipVisibilitySync) {
      this.syncSectionVisibility();
    }
    this.renderHeader();
    let reusedCachedDom = false;

    const def = this.sectionDefs.get(this.section);
    if (def) {
      const mounted = this.sectionPanels.get(this.section);
      if (mounted) {
        if (mounted.refresh(fromTabSwitch)) reusedCachedDom = true;
      } else if (!this.mountingSections.has(this.section)) {
        // A first draw can change the store (Blocks fills in its initial data), which syncs the hub again before
        // the panel is recorded; without this guard that sync would mount a second copy into the same frame.
        const section = this.section;
        const host = this.sectionEls.get(section) ?? this.q<HTMLElement>(`#mh-sec-${section}`);
        this.mountingSections.add(section);
        try {
          const inst = host ? mountPanel(def, host, this.cb.onError) : null;
          if (inst) this.sectionPanels.set(section, inst as SectionPanelInstance);
        } finally {
          this.mountingSections.delete(section);
        }
      }
      // Sections that count something (All Files) keep their nav badge current.
      const count = this.sectionPanels.get(this.section)?.count?.();
      const badge = this.navBadges.get(`mh-nav-${this.section}`);
      if (count !== undefined && badge) badge.textContent = String(count);
    }

    if (reusedCachedDom) {
      return;
    }

    const stageEl = this.root.querySelector<HTMLElement>(`#mh-sec-${this.section}`);
    this.postProcessSection();
    this.attachSplitters();
    attachNumericScrubbing(stageEl ?? this.root);
    attachCollapsibleBoxes(stageEl ?? this.root);
  }

  private postProcessSection(): void {
    const stageEl = this.root.querySelector<HTMLElement>(`#mh-sec-${this.section}`);
    if (stageEl) {
      installFieldTooltips(stageEl, () => this.store.fieldSchema, '');
    }
  }

  private attachSplitters(): void {
    const body = this.root.querySelector<HTMLElement>('.mh-body');
    const nav = this.root.querySelector<HTMLElement>('#mh-nav');
    if (body && nav && !nav.querySelector('.ui-splitter[data-splitter-id="mod-nav"]')) {
      new Splitter({
        id: 'mod-nav',
        container: body,
        targetPanel: nav,
        cssVar: '--mod-nav-w',
        defaultPx: 172,
        minPx: 110,
        maxPx: 320,
        direction: 'left',
      });
    }

    const blkStage = this.root.querySelector<HTMLElement>('.blk-stage');
    const blkLeft = this.root.querySelector<HTMLElement>('.blk-left');
    if (blkStage && blkLeft && !blkLeft.querySelector('.ui-splitter[data-splitter-id="mod-blocks-left"]')) {
      new Splitter({
        id: 'mod-blocks-left',
        container: blkStage,
        targetPanel: blkLeft,
        cssVar: '--mod-blocks-left-w',
        defaultPx: 360,
        minPx: 220,
        maxPx: 620,
        direction: 'left',
      });
    }

    const mhBlocks = this.root.querySelector<HTMLElement>('.mh-blocks-layout');
    const mhBlist = this.root.querySelector<HTMLElement>('.mh-blist-col');
    const mhBprev = this.root.querySelector<HTMLElement>('.mh-bprev-col');
    if (mhBlocks && mhBlist && !mhBlist.querySelector('.ui-splitter[data-splitter-id="mod-blocks-cat"]')) {
      new Splitter({
        id: 'mod-blocks-cat',
        container: mhBlocks,
        targetPanel: mhBlist,
        cssVar: '--mod-blocks-cat-w',
        defaultPx: 230,
        minPx: 150,
        maxPx: 420,
        direction: 'left',
      });
    }
    if (mhBlocks && mhBprev && !mhBprev.querySelector('.ui-splitter[data-splitter-id="mod-blocks-prev"]')) {
      new Splitter({
        id: 'mod-blocks-prev',
        container: mhBlocks,
        targetPanel: mhBprev,
        cssVar: '--mod-blocks-prev-w',
        defaultPx: 290,
        minPx: 180,
        maxPx: 520,
        direction: 'right',
      });
    }

    const mhAtlas = this.root.querySelector<HTMLElement>('.mh-atlas-layout');
    const mhAlist = this.root.querySelector<HTMLElement>('.mh-alist-col');
    if (mhAtlas && mhAlist && !mhAlist.querySelector('.ui-splitter[data-splitter-id="mod-atlas-left"]')) {
      new Splitter({
        id: 'mod-atlas-left',
        container: mhAtlas,
        targetPanel: mhAlist,
        cssVar: '--mod-atlas-left-w',
        defaultPx: 240,
        minPx: 150,
        maxPx: 460,
        direction: 'left',
      });
    }

    const mhFiles = this.root.querySelector<HTMLElement>('.mh-files-layout');
    const mhFlist = this.root.querySelector<HTMLElement>('.mh-flist-col');
    if (mhFiles && mhFlist && !mhFlist.querySelector('.ui-splitter[data-splitter-id="mod-files-left"]')) {
      new Splitter({
        id: 'mod-files-left',
        container: mhFiles,
        targetPanel: mhFlist,
        cssVar: '--mod-files-left-w',
        defaultPx: 280,
        minPx: 160,
        maxPx: 520,
        direction: 'left',
      });
    }
  }

  destroy(): void {
    this.layout?.dispose();
    this.layout = null;
    this.stopDecorations?.();
    this.stopDecorations = null;
    this.stopFieldMenus?.();
    this.stopFieldMenus = null;
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.iconUrl) {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(this.iconUrl);
        } catch {
          /* ignore */
        }
      }
      this.iconUrl = '';
    }
    this.lastIconBytes = null;
    this.lastIconSig = 0;
    MobPreview.setDefaultAssetResolver(null);
    for (const p of this.sectionPanels.values()) p.dispose();
    this.sectionPanels.clear();
  }
}

export { compileProjectToObj };
