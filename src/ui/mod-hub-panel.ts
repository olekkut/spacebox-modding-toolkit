// Workspace 1: Spacebox-style Mod Pack & Atlas Hub
// Modeled cleanly after Spacebox's built-in GameSet & Texture Pack Editor (Overview, Blocks, Atlases, All Files),
// directly connected to the shared StudioStore (3D Model & Paint + Ship Builder).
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
import { preserveRender } from './components/render-preserve';
import { MobPreview } from './preview/mob-preview';
import { releaseHiddenPreviews } from './preview/preview-utils';
import { installRefDecorations } from './components/autocomplete';
import { installFieldMenus } from './components/field-menu';
import { installFieldTooltips } from './components/field-help-tooltip';
import type { ModHubSection, ModHubCallbacks } from './mod-hub-types';
import { PlayerPanel } from './panels/player-panel';
import { ItemsPanel } from './panels/items-panel';
import { ProjectilesPanel } from './panels/projectiles-panel';
import { MobsPanel } from './panels/mobs-panel';
import { RecipesPanel } from './panels/recipes-panel';
import { DisassemblyPanel } from './panels/disassembly-panel';
import { LootPanel } from './panels/loot-panel';
import { TutorialsPanel } from './panels/tutorials-panel';
import { GenerationPanel } from './panels/generation-panel';
import { ShipsConfigPanel } from './panels/ships-config-panel';
import { SoundsPanel } from './panels/sounds-panel';
import { OverviewPanel } from './panels/overview-panel';
import { BlocksPanel } from './panels/blocks-panel';
import { AtlasesPanel } from './panels/atlases-panel';
import { AllFilesPanel } from './panels/all-files-panel';
import { TexturePackPanel } from './panels/texture-pack-panel';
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

  // Milestone 2 panels
  private playerPanel: PlayerPanel | null = null;
  private itemsPanel: ItemsPanel | null = null;
  private projectilesPanel: ProjectilesPanel | null = null;
  private mobsPanel: MobsPanel | null = null;

  // Milestone 3 panels
  private recipesPanel: RecipesPanel | null = null;
  private disassemblyPanel: DisassemblyPanel | null = null;
  private lootPanel: LootPanel | null = null;
  private tutorialsPanel: TutorialsPanel | null = null;

  // Milestone 4 panels
  private overviewPanel: OverviewPanel | null = null;
  private blocksPanel: BlocksPanel | null = null;
  private shipsConfigPanel: ShipsConfigPanel | null = null;
  private generationPanel: GenerationPanel | null = null;
  private soundsPanel: SoundsPanel | null = null;
  private atlasesPanel: AtlasesPanel | null = null;
  private allFilesPanel: AllFilesPanel | null = null;
  private texturePackPanel: TexturePackPanel | null = null;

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

  setSection(sec: ModHubSection): void {
    this.section = sec;
    this.store.activeSection = sec;
    this.syncSectionVisibility();
    // At most the visible section keeps a WebGL context: free the ones of sections that were just hidden.
    releaseHiddenPreviews();
    this.syncAll(true, true);
  }

  /** The open section's list actions, for the Mod IDE commands; null when the section has none (yet). */
  entryActions(): EntryActions | null {
    if (!this.active || !this.mounted) return null;
    if (this.section === 'blocks') return this.blocksPanel?.entryActions() ?? null;
    if (this.section === 'items') return this.itemsPanel?.entryActions() ?? null;
    if (this.section === 'mobs') return this.mobsPanel?.entryActions() ?? null;
    if (this.section === 'projectiles') return this.projectilesPanel?.entryActions() ?? null;
    return null;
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
          <button type="button" data-sec="overview" class="on"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('overview', 14)}Overview</span><small id="mh-nav-cfg">config.json</small></button>
          <button type="button" data-sec="player"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('player', 14)}Player</span><small id="mh-nav-player">stats</small></button>
          <button type="button" data-sec="blocks"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('cube', 14)}Blocks</span><small id="mh-nav-blocks">26</small></button>
          <button type="button" data-sec="items"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('items', 14)}Items</span><small id="mh-nav-items">0</small></button>
          <button type="button" data-sec="projectiles"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('projectile', 14)}Projectiles</span><small id="mh-nav-projectiles">0</small></button>
          <button type="button" data-sec="recipes"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('recipe', 14)}Recipes</span><small id="mh-nav-recipes">-</small></button>
          <button type="button" data-sec="disassembly"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('disassembly', 14)}Disassembly</span><small id="mh-nav-disassembly">-</small></button>
          <button type="button" data-sec="loot"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('loot', 14)}Loot</span><small id="mh-nav-loot">-</small></button>
          <button type="button" data-sec="mobs"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('mob', 14)}Mobs</span><small id="mh-nav-mobs">0</small></button>
          <button type="button" data-sec="ships"><span style="display:inline-flex;align-items:center;gap:6px;">${ribbonIconSvg('ship', 14)}Ships</span><small id="mh-nav-ships">-</small></button>
          <button type="button" data-sec="generation"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('generation', 14)}Generation</span><small id="mh-nav-generation">-</small></button>
          <button type="button" data-sec="tutorials"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('tutorial', 14)}Tutorials</span><small id="mh-nav-tutorials">-</small></button>
          <button type="button" data-sec="sounds"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('sound', 14)}Sounds</span><small id="mh-nav-sounds">-</small></button>
          <button type="button" data-sec="atlases"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('atlas', 14)}Atlases</span><small id="mh-nav-atlases">66</small></button>
          <button type="button" data-sec="files"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('folder', 14)}All files</span><small id="mh-nav-files">-</small></button>
          <button type="button" data-sec="pack"><span style="display:inline-flex;align-items:center;gap:6px;">${iconSvg('texturePack', 14)}Texture Pack</span><small id="mh-nav-pack">-</small></button>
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
    if (this.allFilesPanel) {
      return this.allFilesPanel.getFileCount();
    }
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

    if (this.section === 'overview') {
      if (!this.overviewPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-overview');
        this.overviewPanel = new OverviewPanel(wrap, this.store, this.cb);
        preserveRender(this.overviewPanel as never, wrap);
      }
      this.overviewPanel.render();
    } else if (this.section === 'player') {
      if (!this.playerPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-player');
        this.playerPanel = new PlayerPanel(wrap, this.store, this.cb);
        preserveRender(this.playerPanel as never, wrap);
        this.playerPanel.mount();
      } else {
        this.playerPanel.render();
      }
    } else if (this.section === 'blocks') {
      if (!this.blocksPanel) {
        const wrap = this.sectionEls.get('blocks') ?? this.q<HTMLElement>('#mh-sec-blocks');
        this.blocksPanel = new BlocksPanel(wrap, this.store, this.cb);
        bridgeField(this.blocksPanel, 'selectedIndex', this.state.selection, 'blockIndex');
        preserveRender(this.blocksPanel as never, wrap);
        this.blocksPanel.mount();
      } else if (fromTabSwitch && this.blocksPanel.activateCached()) {
        reusedCachedDom = true;
      } else {
        this.blocksPanel.render();
      }
    } else if (this.section === 'items') {
      if (!this.itemsPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-items');
        this.itemsPanel = new ItemsPanel(wrap, this.store, this.cb);
        bridgeField(this.itemsPanel, 'selectedId', this.state.selection, 'itemId');
        preserveRender(this.itemsPanel as never, wrap);
        this.itemsPanel.mount();
      } else if (fromTabSwitch && this.itemsPanel.activateCached()) {
        reusedCachedDom = true;
      } else {
        this.itemsPanel.render();
      }
    } else if (this.section === 'projectiles') {
      if (!this.projectilesPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-projectiles');
        this.projectilesPanel = new ProjectilesPanel(wrap, this.store, this.cb);
        bridgeField(this.projectilesPanel, 'selectedId', this.state.selection, 'projectileId');
        preserveRender(this.projectilesPanel as never, wrap);
        this.projectilesPanel.mount();
      } else {
        this.projectilesPanel.render();
      }
    } else if (this.section === 'mobs') {
      if (!this.mobsPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-mobs');
        this.mobsPanel = new MobsPanel(wrap, this.store, this.cb);
        bridgeField(this.mobsPanel, 'selectedId', this.state.selection, 'mobId');
        preserveRender(this.mobsPanel as never, wrap);
        this.mobsPanel.mount();
      } else {
        this.mobsPanel.render();
      }
    } else if (this.section === 'ships') {
      if (!this.shipsConfigPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-ships');
        this.shipsConfigPanel = new ShipsConfigPanel(wrap, this.store, this.cb);
        preserveRender(this.shipsConfigPanel as never, wrap);
        this.shipsConfigPanel.mount();
      } else {
        this.shipsConfigPanel.render();
      }
    } else if (this.section === 'recipes') {
      if (!this.recipesPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-recipes');
        this.recipesPanel = new RecipesPanel(wrap, this.store, this.cb);
        preserveRender(this.recipesPanel as never, wrap);
        this.recipesPanel.mount();
      } else if (fromTabSwitch && this.recipesPanel.activateCached()) {
        reusedCachedDom = true;
      } else {
        this.recipesPanel.render();
      }
    } else if (this.section === 'disassembly') {
      if (!this.disassemblyPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-disassembly');
        this.disassemblyPanel = new DisassemblyPanel(wrap, this.store, this.cb);
        preserveRender(this.disassemblyPanel as never, wrap);
        this.disassemblyPanel.mount();
      } else {
        this.disassemblyPanel.render();
      }
    } else if (this.section === 'loot') {
      if (!this.lootPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-loot');
        this.lootPanel = new LootPanel(wrap, this.store, this.cb);
        preserveRender(this.lootPanel as never, wrap);
        this.lootPanel.mount();
      } else {
        this.lootPanel.render();
      }
    } else if (this.section === 'generation') {
      if (!this.generationPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-generation');
        this.generationPanel = new GenerationPanel(wrap, this.store, this.cb);
        preserveRender(this.generationPanel as never, wrap);
        this.generationPanel.render();
      } else if (fromTabSwitch && this.generationPanel.activateCached()) {
        reusedCachedDom = true;
      } else {
        this.generationPanel.render();
      }
    } else if (this.section === 'tutorials') {
      if (!this.tutorialsPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-tutorials');
        this.tutorialsPanel = new TutorialsPanel(wrap, this.store, this.cb);
        preserveRender(this.tutorialsPanel as never, wrap);
        this.tutorialsPanel.mount();
      } else {
        this.tutorialsPanel.render();
      }
    } else if (this.section === 'sounds') {
      if (!this.soundsPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-sounds');
        this.soundsPanel = new SoundsPanel(wrap, this.store, this.cb);
        preserveRender(this.soundsPanel as never, wrap);
      }
      this.soundsPanel.render();
    } else if (this.section === 'atlases') {
      if (!this.atlasesPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-atlases');
        this.atlasesPanel = new AtlasesPanel(wrap, this.store, this.cb);
        preserveRender(this.atlasesPanel as never, wrap);
        this.atlasesPanel.render();
      } else if (fromTabSwitch && this.atlasesPanel.activateCached()) {
        reusedCachedDom = true;
      } else {
        this.atlasesPanel.render();
      }
    } else if (this.section === 'files') {
      const filesBadge = this.navBadges.get('mh-nav-files');
      if (!this.allFilesPanel) {
        const wrap = this.sectionEls.get('files') ?? this.q<HTMLElement>('#mh-sec-files');
        this.allFilesPanel = new AllFilesPanel(wrap, this.store, this.cb);
        preserveRender(this.allFilesPanel as never, wrap);
        this.allFilesPanel.render();
        if (filesBadge) filesBadge.textContent = String(this.allFilesPanel.getFileCount());
      } else if (fromTabSwitch && this.allFilesPanel.activateCached()) {
        if (filesBadge) filesBadge.textContent = String(this.allFilesPanel.getFileCount());
        reusedCachedDom = true;
      } else {
        this.allFilesPanel.render();
        if (filesBadge) filesBadge.textContent = String(this.allFilesPanel.getFileCount());
      }
    } else if (this.section === 'pack') {
      if (!this.texturePackPanel) {
        const wrap = this.q<HTMLElement>('#mh-sec-pack');
        this.texturePackPanel = new TexturePackPanel(wrap, this.store, this.cb);
        preserveRender(this.texturePackPanel as never, wrap);
      }
      this.texturePackPanel.render();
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
    this.playerPanel?.destroy();
    this.itemsPanel?.destroy();
    this.projectilesPanel?.destroy();
    this.mobsPanel?.destroy();
    this.shipsConfigPanel?.destroy();
    this.recipesPanel?.destroy();
    this.disassemblyPanel?.destroy();
    this.lootPanel?.destroy();
    this.generationPanel?.destroy();
    this.tutorialsPanel?.destroy();
    this.soundsPanel?.destroy();
    this.overviewPanel?.destroy();
    this.blocksPanel?.destroy();
    this.atlasesPanel?.destroy();
    this.allFilesPanel?.destroy();
    this.texturePackPanel?.destroy();
    this.texturePackPanel = null;
  }
}

export { compileProjectToObj };
