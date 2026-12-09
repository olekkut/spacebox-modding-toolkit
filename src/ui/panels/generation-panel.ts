import { StudioStore } from '../studio-store';
import type { EntryActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from '../../core/generation';
import {
  calculateAsteroidComposition,
  validateAsteroidJson,
  validateBiomeJson,
  validateGeneratorSettings,
} from '../../core/generation';
import { AsteroidPreview } from '../preview/asteroid-preview';
import { generateAsteroidBlocks, type AsteroidBlocksResult, type AsteroidVoxelJson } from '../../core/asteroid-voxels';
import { rollAsteroidShape, type AsteroidShapeSettings } from '../../core/asteroid-shape';
import { globalProgress, type ProgressReporter } from '../../core/async-progress';
import { refChipHtml } from '../components/ref-chip';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { preserveRender } from '../components/render-preserve';
import { installFieldTooltips } from '../components/field-help-tooltip';
import { isRealBrowserDom, mountInlineProgress, uiFrameScheduler } from '../components/progress-bar';
import { escapeHtml } from '../../core/syntax-highlight';
import { bindStopClick } from '../components/stop-click';
import { linkPropLabels } from '../components/prop-labels';
import { BIOME_MAP_RESOLUTION, SECTOR_SIZE, buildPlanGenerator, planSector, type PlanGenerator, type SectorPlan } from '../../core/biome-map';
import { parseLooseJson } from '../../core/gameset';
import {
  colorForPaletteBlock,
  createBlankStructurePiece,
  createBlankStructurePool,
  normalizeStructureRelPath,
  parseStructureEntry,
  resizeStructureBlocksRle,
  serializeStructureEntry,
  structureGroupFromPath,
  validateStructureEntry,
  type ParsedStructureEntry,
  type StructurePieceData,
  type StructurePoolData,
} from '../../core/structures';
import { StructurePreview } from '../preview/structure-preview';
import { iconSvg } from '../components/icons';

export type GenerationSubTab =
  | 'asteroids'
  | 'biome_map'
  | 'biomes'
  | 'generator_settings'
  | 'structures';

type StructureCapableStore = StudioStore & {
  setStructure?: (relPath: string, data: Record<string, unknown>) => void;
  deleteStructure?: (relPath: string) => void;
  entities: StudioStore['entities'] & {
    structures?: Map<string, Record<string, unknown>>;
  };
  workspace: StudioStore['workspace'] & {
    structures?: Map<string, Record<string, unknown>>;
  };
};

export class GenerationPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private unsubProgress: (() => void) | null = null;
  private activeSubTab: GenerationSubTab = 'asteroids';
  private selectedAsteroidId: string | null = null;
  private selectedBiomeId: string | null = null;
  private selectedLayerIndex = 0;
  private selectedStructurePath: string | null = null;
  private structureGroupFilter = '__all__';
  private structureSearch = '';
  private structureYSlice: number | null = null;
  private structureOpts = { showBounds: true, showAnchor: true, showSlots: true, wireframe: false };
  private asteroidPreview: AsteroidPreview | null = null;
  private structurePreview: StructurePreview | null = null;
  private fallbackStructureUndo: Array<{
    relPath: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }> = [];
  private rawJsonModal: RawJsonEditorComponent | null = null;
  private mapCanvas: HTMLCanvasElement | null = null;
  private mapState = { seed: 'spacebox', sector: [0, 0, 0] as number[], legacy: false, slice: 64, rings: true };
  private mapPlan: SectorPlan | null = null;
  private currentSeed = 12345;
  /** Last asteroid generated with the game's generator, keyed by settings + radius + seed. */
  private generated: { key: string; result: AsteroidBlocksResult } | null = null;
  /** Preview radius from the Radius slider; null means the middle of the asteroid's Min/Max radius. */
  private previewRadius: number | null = null;
  private storeRev = 0;
  private renderedDomKey: string | null = null;
  private activeRegenReporter: ProgressReporter | null = null;
  private regenFrameToken = 0;
  private destroyed = false;

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    preserveRender(this, this.container);
    this.ensureInitialData();
    this.unsub = this.store.subscribe((kind, detail) => {
      if (kind === 'workspace') {
        this.ensureInitialData();
      }
      if (kind === 'generation' || kind === 'workspace' || kind === 'saved' || kind === 'block') {
        this.storeRev++;
        this.renderedDomKey = null;
      }
      if (kind === 'generation' || kind === 'workspace' || kind === 'saved') {
        if (detail?.entityId) {
          if (detail.entityId.startsWith('biome:')) {
            const bid = detail.entityId.slice(6);
            if (this.store.entities.biomes.has(bid)) this.selectedBiomeId = bid;
          } else if (detail.entityId !== 'generator' && this.store.entities.asteroids.has(detail.entityId)) {
            this.selectedAsteroidId = detail.entityId;
          }
        }
        if (this.container.dataset?.hubHidden === '1') return;
        this.render();
      }
    });
  }

  private computeDomKey(): string {
    return [
      this.storeRev,
      this.activeSubTab,
      this.selectedAsteroidId || '',
      this.selectedBiomeId || '',
      this.selectedLayerIndex,
      this.selectedStructurePath || '',
      this.structureGroupFilter,
      this.structureSearch,
    ].join('|');
  }

  /** Fast revision-checked revisit path (<2 ms when unchanged; re-attaches AsteroidPreview/StructurePreview on next frame if disposed). */
  activateCached(): boolean {
    if (this.destroyed || this.container.children.length === 0) return false;
    if (this.renderedDomKey !== this.computeDomKey()) return false;
    if (this.activeSubTab === 'asteroids' && (!this.asteroidPreview || this.asteroidPreview.isDisposed)) {
      uiFrameScheduler(() => {
        if (this.destroyed || this.container.dataset?.hubHidden === '1' || this.activeSubTab !== 'asteroids') return;
        const previewContainer = this.container.querySelector('#gen-ast-preview-container') as HTMLElement | null;
        const ast = this.selectedAsteroidId ? this.store.entities.asteroids.get(this.selectedAsteroidId) : undefined;
        if (!previewContainer || !ast) return;
        this.asteroidPreview = new AsteroidPreview(previewContainer, { autoRotate: true });
        const cached = this.generatedFor(ast);
        if (cached) this.asteroidPreview.setBlocks(cached);
        else this.scheduleAsteroidRegen(0);
      });
    } else if (this.activeSubTab === 'structures' && (!this.structurePreview || this.structurePreview.isDisposed)) {
      uiFrameScheduler(() => {
        if (this.destroyed || this.container.dataset?.hubHidden === '1' || this.activeSubTab !== 'structures') return;
        this.mountStructurePreview();
      });
    }
    return true;
  }

  mount(container?: HTMLElement): void {
    this.destroyed = false;
    if (container && container !== this.container) {
      this.container = container;
      preserveRender(this, this.container);
    }
    this.ensureInitialData();
    this.render();
  }

  ensureInitialData(): void {
    const ent = this.store.entities;

    if (ent.asteroids.size === 0) {
      const defaultAst: AsteroidConfig = {
        Id: 'asteroid_basic',
        Name: 'Basic Asteroid',
        MinRadius: 16,
        MaxRadius: 32,
        DensityThreshold: 120,
        NoiseOctaves: 3,
        NoiseScale: 0.1,
        HasCavities: true,
        HasOreDeposits: true,
        HollowCorePercent: 10,
        Layers: [
          {
            Name: 'Surface Crust',
            FillBlockID: 'rock_basalt',
            Ratio: 0.4,
            Veins: [
              { BlockId: 'ore_iron', SpawnChance: 30, MinVeinSize: 2, MaxVeinSize: 5, MinDepth: 0, MaxDepth: 10 },
            ],
          },
          {
            Name: 'Dense Mantle',
            FillBlockID: 'rock_dense',
            Ratio: 0.6,
            Veins: [
              { BlockId: 'ore_nickel', SpawnChance: 20, MinVeinSize: 2, MaxVeinSize: 6, MinDepth: 8, MaxDepth: 30 },
            ],
          },
        ],
      };
      ent.asteroids.set('asteroid_basic', defaultAst);
    }

    if (!this.selectedAsteroidId || !ent.asteroids.has(this.selectedAsteroidId)) {
      this.selectedAsteroidId = Array.from(ent.asteroids.keys())[0] ?? null;
    }

    if (ent.biomes.size === 0) {
      const defaultBiome: BiomeConfig = {
        Id: 'starter_orbit',
        Name: 'Starter Orbit',
        Description: 'Peaceful planetary orbit with basic asteroids.',
        SpawnChance: 100,
        MinDistanceFromCenter: 0,
        MaxDistanceFromCenter: 2000,
        Density: 0.8,
        RadiusMultiplier: 1.0,
        OreMultiplier: 1.0,
        DebugColor: '#38bdf8',
        Asteroids: {
          asteroid_basic: 100,
        },
      };
      ent.biomes.set('starter_orbit', defaultBiome);
    }

    if (!this.selectedBiomeId || !ent.biomes.has(this.selectedBiomeId)) {
      this.selectedBiomeId = Array.from(ent.biomes.keys())[0] ?? null;
    }

    if (!ent.generatorSettings) {
      ent.generatorSettings = {
        MinAsteroidsInSector: 10,
        MaxAsteroidsInSector: 30,
        RejectionSamples: 20,
        MinDistanceBetweenAsteroids: 80,
        BiomesMapNoiseFrequency: 0.002,
        Biomes: Array.from(ent.biomes.keys()),
        FallbackBiome: this.selectedBiomeId || 'starter_orbit',
      };
    }
    this.store.seedMissingEntityBaselines();
  }

  setSubTab(tab: GenerationSubTab): void {
    this.activeSubTab = tab;
    this.render();
  }

  render(): void {
    const ent = this.store.entities;
    if (!this.selectedAsteroidId || !ent.asteroids.has(this.selectedAsteroidId)) {
      this.selectedAsteroidId = Array.from(ent.asteroids.keys())[0] ?? null;
    }
    if (!this.selectedBiomeId || !ent.biomes.has(this.selectedBiomeId)) {
      this.selectedBiomeId = Array.from(ent.biomes.keys())[0] ?? null;
    }

    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    const structCount = this.collectStructuresMap().size;

    this.container.innerHTML = `
      <div class="generation-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);overflow:hidden;">
        <!-- Top Toolbar & Subtabs -->
        <div class="gen-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:11px;font-weight:700;color:var(--text);text-transform:uppercase;letter-spacing:0.05em;">World Generation</span>
            <!-- Subtab Switcher -->
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              <button type="button" id="gen-tab-asteroids" class="gen-tab-btn" style="padding:3px 10px;border:1px solid ${this.activeSubTab === 'asteroids' ? 'var(--accent)' : 'var(--line2)'};border-radius:2px;font-size:11px;cursor:pointer;font-weight:600;background:${this.activeSubTab === 'asteroids' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);">Asteroids</button>
              <button type="button" id="gen-tab-biome-map" class="gen-tab-btn" style="padding:3px 10px;border:1px solid ${this.activeSubTab === 'biome_map' ? 'var(--accent)' : 'var(--line2)'};border-radius:2px;font-size:11px;cursor:pointer;font-weight:600;background:${this.activeSubTab === 'biome_map' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);">Biome Map</button>
              <button type="button" id="gen-tab-biomes" class="gen-tab-btn" style="padding:3px 10px;border:1px solid ${this.activeSubTab === 'biomes' ? 'var(--accent)' : 'var(--line2)'};border-radius:2px;font-size:11px;cursor:pointer;font-weight:600;background:${this.activeSubTab === 'biomes' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);">Biomes</button>
              <button type="button" id="gen-tab-structures" class="gen-tab-btn" style="padding:3px 10px;border:1px solid ${this.activeSubTab === 'structures' ? 'var(--accent)' : 'var(--line2)'};border-radius:2px;font-size:11px;cursor:pointer;font-weight:600;background:${this.activeSubTab === 'structures' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);"><span>Structures</span>${structCount > 0 ? ` <small class="mono" style="color:var(--dim);font-weight:400;">(${structCount})</small>` : ''}</button>
              <button type="button" id="gen-tab-generator-settings" class="gen-tab-btn" style="padding:3px 10px;border:1px solid ${this.activeSubTab === 'generator_settings' ? 'var(--accent)' : 'var(--line2)'};border-radius:2px;font-size:11px;cursor:pointer;font-weight:600;background:${this.activeSubTab === 'generator_settings' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);">Generator Settings</button>
            </div>
          </div>
          <div style="display:flex;gap:4px;">
            <button type="button" id="gen-raw-json-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">{ } Raw JSON</button>
          </div>
        </div>

        <!-- Stage Body -->
        <div class="gen-stage" style="flex:1;overflow:hidden;display:flex;">
          ${this.renderSubTabContent()}
        </div>
      </div>
    `;

    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-generation');
    this.attachSubTabListeners();
    bindStopClick(this.container);
    linkPropLabels(this.container);
    if (this.activeSubTab === 'asteroids') {
      this.mountAsteroidTab();
    } else if (this.activeSubTab === 'biome_map') {
      this.mountBiomeMapTab();
    } else if (this.activeSubTab === 'biomes') {
      this.mountBiomesTab();
    } else if (this.activeSubTab === 'structures') {
      this.mountStructuresTab();
    } else if (this.activeSubTab === 'generator_settings') {
      this.mountGeneratorSettingsTab();
    }
    installFieldTooltips(
      this.container,
      () => this.store.fieldSchema,
      (row) =>
        row.dataset.helpType ||
        (this.activeSubTab === 'biomes'
          ? 'BiomeJSON'
          : this.activeSubTab === 'structures'
            ? 'StructureJSON'
            : this.activeSubTab === 'generator_settings'
              ? 'GeneratorJSON'
              : 'AsteroidJSON'),
    );
    this.renderedDomKey = this.computeDomKey();
  }

  private renderSubTabContent(): string {
    if (this.activeSubTab === 'asteroids') {
      return this.renderAsteroidsHtml();
    } else if (this.activeSubTab === 'biome_map') {
      return this.renderBiomeMapHtml();
    } else if (this.activeSubTab === 'biomes') {
      return this.renderBiomesHtml();
    } else if (this.activeSubTab === 'structures') {
      return this.renderStructuresHtml();
    } else {
      return this.renderGeneratorSettingsHtml();
    }
  }

  // --- Subtab 1: Asteroids ---

  private renderAsteroidsHtml(): string {
    const ent = this.store.entities;
    const allAstIds = Array.from(ent.asteroids.keys());
    const ast = this.selectedAsteroidId ? ent.asteroids.get(this.selectedAsteroidId) ?? null : null;
    if (!ast) return '<div style="padding:20px;color:var(--dim);">No asteroid selected</div>';

    const composition = calculateAsteroidComposition(ast);
    const defaultRadius = Math.max(2, Math.floor((ast.MinRadius + ast.MaxRadius) / 2));
    const radius = this.previewRadius ?? defaultRadius;
    const gen = this.generatedFor(ast);
    const shapeText = gen ? gen.shapeDescription : rollAsteroidShape((ast as { Shape?: AsteroidShapeSettings }).Shape, this.currentSeed).description;
    const layers = ast.Layers || [];
    const currentLayer = layers[this.selectedLayerIndex] ?? layers[0] ?? null;

    return `
      <div style="display:grid;grid-template-columns:340px 1fr 320px;width:100%;height:100%;background:var(--bg);">
        <!-- Left: Asteroids Catalog & 3D Preview -->
        <div class="dcc-pane" style="display:flex;flex-direction:column;border-right:1px solid var(--line);background:var(--panel);overflow-y:auto;">
          <div class="dcc-pane-hdr"><span>Asteroid Catalog & 3D Viewport</span></div>
          <!-- Asteroid Selection Header -->
          <div style="padding:6px 8px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:4px;">
            <select id="gen-ast-select" style="flex:1;padding:3px 6px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;">
              ${allAstIds
                .map((id) => `<option value="${escapeHtml(id)}" ${id === this.selectedAsteroidId ? 'selected' : ''}>${escapeHtml(id)}</option>`)
                .join('')}
            </select>
            <button type="button" id="gen-ast-new-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;font-weight:600;cursor:pointer;">+ New</button>
            <button type="button" id="gen-ast-dup-btn" style="padding:3px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;cursor:pointer;">Copy</button>
            <button type="button" id="gen-ast-del-btn" class="btn-danger" title="Delete asteroid" style="padding:3px 6px;font-size:10px;">✕</button>
          </div>

          <!-- 3D Asteroid Viewport -->
          <div style="position:relative;height:240px;background:var(--bg);border-bottom:1px solid var(--line);">
            <div id="gen-ast-preview-container" style="width:100%;height:100%;"></div>
          </div>
          <!-- Preview controls: two wrapping rows below the viewport so every control stays visible at any width -->
          <div id="gen-ast-toolbar" style="display:flex;flex-direction:column;gap:4px;padding:4px 8px;border-bottom:1px solid var(--line);font-size:11px;overflow:visible;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:24px;">
              <span style="flex:none;">Radius <b id="gen-ast-radius-val" class="mono">${radius}</b></span>
              <input type="range" id="gen-ast-radius" min="2" max="256" value="${radius}" style="flex:1;min-width:80px;max-width:140px;" />
              <label for="gen-ast-seed-in" style="flex:none;">Seed</label>
              <input type="number" id="gen-ast-seed-in" value="${escapeHtml(this.currentSeed)}" title="Asteroid seed: press Enter or Generate" style="width:78px;flex:none;" />
              <button type="button" id="gen-ast-generate-btn" class="dcc-icon-btn" style="flex:none;">Generate</button>
            </div>
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-height:24px;">
              <button type="button" id="gen-ast-seed-btn" class="dcc-icon-btn" title="Pick a random seed" style="flex:none;">Random</button>
              <label style="display:flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" id="gen-ast-cutaway-toggle" ${this.asteroidPreview?.cutaway ? 'checked' : ''} /> Cutaway</label>
              <label style="display:flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" id="gen-ast-wireframe-toggle" ${this.asteroidPreview?.wireframe ? 'checked' : ''} /> Wireframe</label>
              <span id="gen-ast-shape" class="mono" style="color:var(--dim);flex:1 1 160px;">${escapeHtml(shapeText)}</span>
            </div>
          </div>

          <!-- Calculated Composition Card -->
          <div class="dcc-sec">
            <div class="dcc-sec-hdr">
              <span class="chev">▾</span>
              <span>Composition</span>
              <span id="gen-ast-composition-note" style="margin-left:auto;color:var(--accent);font-size:10px;">${escapeHtml(this.compositionNote())}</span>
            </div>
            <div id="gen-ast-composition-list" class="dcc-sec-body" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px;">
              ${this.compositionRowsHtml(composition)}
            </div>
          </div>
        </div>

        <!-- Center: Asteroid Parameters Form -->
        <div class="dcc-pane" style="overflow-y:auto;background:var(--panel);border-right:1px solid var(--line);display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr"><span>Asteroid Inspector (${escapeHtml(ast.Id)})</span></div>
          <div class="dcc-sec">
            <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Asteroid Parameters</span></div>
            <div class="dcc-sec-body">
              <div class="dcc-prop-row" data-help-field="Id">
                <label class="dcc-prop-label">Asteroid ID</label>
                <div class="dcc-prop-val"><input type="text" id="gen-ast-id" value="${escapeHtml(ast.Id)}" style="font-family:var(--mono);" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="Name">
                <label class="dcc-prop-label">Display Name</label>
                <div class="dcc-prop-val"><input type="text" id="gen-ast-name" value="${escapeHtml(ast.Name)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="MinRadius">
                <label class="dcc-prop-label">Min Radius (2-256)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-min-radius" min="2" max="256" value="${escapeHtml(ast.MinRadius)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="MaxRadius">
                <label class="dcc-prop-label">Max Radius (2-256)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-max-radius" min="2" max="256" value="${escapeHtml(ast.MaxRadius)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="DensityThreshold">
                <label class="dcc-prop-label">Density Threshold</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-density" min="0" max="255" value="${escapeHtml(ast.DensityThreshold ?? 128)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="HollowCorePercent">
                <label class="dcc-prop-label">Hollow Core %</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-hollow" min="0" max="90" value="${escapeHtml(ast.HollowCorePercent ?? 0)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="NoiseOctaves">
                <label class="dcc-prop-label">Noise Octaves (1-5)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-octaves" min="1" max="5" value="${escapeHtml(ast.NoiseOctaves ?? 3)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="NoiseScale">
                <label class="dcc-prop-label">Noise Scale</label>
                <div class="dcc-prop-val"><input type="number" step="0.01" id="gen-ast-scale" value="${escapeHtml(ast.NoiseScale ?? 0.08)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="HasCavities">
                <label class="dcc-prop-label">Internal Cavities</label>
                <div class="dcc-prop-val"><input type="checkbox" id="gen-ast-cavities" ${ast.HasCavities ? 'checked' : ''} /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="HasOreDeposits">
                <label class="dcc-prop-label">Has Ore Deposits</label>
                <div class="dcc-prop-val"><input type="checkbox" id="gen-ast-ores" ${ast.HasOreDeposits !== false ? 'checked' : ''} /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="UsePerlinWorms">
                <label class="dcc-prop-label">3D Perlin Worms</label>
                <div class="dcc-prop-val"><input type="checkbox" id="gen-ast-worms" ${ast.UsePerlinWorms ? 'checked' : ''} /></div>
              </div>
            </div>
          </div>

          <!-- Layers Editor -->
          <div class="dcc-sec">
            <div class="dcc-sec-hdr">
              <span class="chev">▾</span>
              <span>Concentric Layers (Shell-to-Core)</span>
              <button type="button" id="gen-add-layer-btn" style="margin-left:auto;padding:1px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;font-weight:600;cursor:pointer;" data-stop-click>+ Add Layer</button>
            </div>
            <div id="gen-layers-list" class="dcc-sec-body" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px;">
              ${layers
                .map(
                  (l, idx) => `
                <div class="gen-layer-item" data-idx="${idx}" style="display:flex;align-items:center;gap:6px;background:${idx === this.selectedLayerIndex ? 'var(--sel)' : 'var(--bg)'};padding:5px 8px;border-radius:2px;border:1px solid ${idx === this.selectedLayerIndex ? 'var(--accent)' : 'var(--line)'};cursor:pointer;">
                  <span style="font-size:10px;color:var(--dim);font-family:var(--mono);font-weight:700;">#${idx + 1}</span>
                  <input type="text" class="gen-layer-name" data-idx="${idx}" value="${escapeHtml(l.Name || '')}" placeholder="Layer Name" style="flex:1;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;" />
                  <input type="text" class="gen-layer-fill" data-idx="${idx}" value="${escapeHtml(l.FillBlockID)}" placeholder="FillBlockID" style="flex:1;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                  <div style="display:flex;align-items:center;gap:4px;">
                    <span style="font-size:10px;color:var(--dim);">Ratio:</span>
                    <input type="number" step="0.1" min="0.01" class="gen-layer-ratio" data-idx="${idx}" value="${escapeHtml(l.Ratio)}" style="width:50px;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                  </div>
                  <button type="button" class="gen-del-layer-btn btn-danger" title="Remove layer" data-idx="${idx}" style="padding:2px 6px;font-size:10px;">✕</button>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <!-- Right: Veins in Selected Layer -->
        <div class="dcc-pane" style="background:var(--panel);overflow-y:auto;display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr">
            <span>Ore Veins (Layer #${this.selectedLayerIndex + 1})</span>
            <button type="button" id="gen-add-vein-btn" style="padding:1px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;font-weight:600;cursor:pointer;">+ Add Vein</button>
          </div>

          <div id="gen-veins-list" style="padding:6px 8px;display:flex;flex-direction:column;gap:6px;">
            ${(currentLayer?.Veins || [])
              .map(
                (v, vIdx) => `
              <div style="background:var(--bg);border:1px solid var(--line);border-radius:2px;padding:8px;display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;align-items:center;justify-content:space-between;">
                  <span style="font-size:11px;font-weight:700;color:var(--accent);">Vein #${vIdx + 1}</span>
                  <button type="button" class="gen-del-vein-btn btn-danger" title="Remove vein" data-vidx="${vIdx}" style="padding:1px 5px;font-size:10px;">✕</button>
                </div>
                <div class="dcc-prop-row" data-help-type="AsteroidVeinJSON" data-help-field="BlockId" style="padding:2px 0;">
                  <label class="dcc-prop-label">Block ID</label>
                  <div class="dcc-prop-val"><input type="text" class="gen-vein-block" data-vidx="${vIdx}" value="${escapeHtml(v.BlockId)}" style="font-family:var(--mono);" /></div>
                </div>
                <div class="dcc-prop-row" data-help-type="AsteroidVeinJSON" data-help-field="SpawnChance" style="padding:2px 0;">
                  <label class="dcc-prop-label">Spawn Chance</label>
                  <div class="dcc-prop-val"><input type="number" class="gen-vein-chance" data-vidx="${vIdx}" value="${escapeHtml(v.SpawnChance)}" /></div>
                </div>
                <div class="dcc-prop-row" data-help-type="AsteroidVeinJSON" data-help-field="MinVeinSize" style="padding:2px 0;">
                  <label class="dcc-prop-label">Size (Min-Max)</label>
                  <div class="dcc-prop-val" style="display:flex;gap:4px;">
                    <input type="number" class="gen-vein-minsize" data-vidx="${vIdx}" value="${escapeHtml(v.MinVeinSize)}" style="flex:1;" />
                    <input type="number" class="gen-vein-maxsize" data-vidx="${vIdx}" value="${escapeHtml(v.MaxVeinSize)}" style="flex:1;" />
                  </div>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  // --- Subtab 2: Biome Map Visualizer ---

  private renderBiomeMapHtml(): string {
    const st = this.mapState;
    const row = (label: string, ctl: string) =>
      `<div class="dcc-prop-row"><label class="dcc-prop-label">${label}</label><div class="dcc-prop-val">${ctl}</div></div>`;
    const plan = this.mapPlan;
    return `
      <div class="dcc-pane" style="display:grid;grid-template-columns:300px minmax(0,1fr);width:100%;height:100%;background:var(--bg);">
        <div style="border-right:1px solid var(--line);overflow:auto;background:var(--panel);">
          <div class="dcc-pane-hdr"><span>Biome map</span></div>
          <div style="padding:6px 8px;color:var(--dim);font-size:11px;">Builds the biome map of one sector with the loaded GameSet. Dots are asteroid positions (bright: inside the shown slice).</div>
          <div class="dcc-prop-grid">
            ${row('World seed', `<input type="text" id="gen-map-seed" value="${escapeHtml(st.seed)}" title="World seed (text or number), the same as in Create World." />`)}
            ${row('Sector index', `<div class="dcc-vec3" style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px;">${[0, 1, 2].map((a) => `<input type="number" step="1" id="gen-map-sector-${a}" value="${escapeHtml(st.sector[a])}" title="Sector (x, y, z); one sector is 8192 blocks per side." />`).join('')}</div>`)}
            ${row('Old worlds', `<label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="gen-map-legacy" ${st.legacy ? 'checked' : ''} /> generator 1</label>`)}
            ${row('', `<button type="button" id="gen-map-build" style="width:100%;">Build</button>`)}
            ${row(`<span id="gen-map-slice-label">Height slice ${escapeHtml(st.slice)}</span>`, `<input type="range" id="gen-map-slice" min="0" max="127" step="1" value="${escapeHtml(st.slice)}" style="width:100%;" />`)}
            ${row('Distance rings', `<input type="checkbox" id="gen-map-rings" ${st.rings ? 'checked' : ''} />`)}
          </div>
          <div id="gen-map-count" style="padding:6px 8px;color:var(--dim);font-size:11px;">${plan ? `${plan.asteroids.length} asteroids in sector` : ''}</div>
          <div class="dcc-sec-hdr"><span>Biomes</span></div>
          <div id="gen-map-legend" style="padding:4px 8px;display:flex;flex-direction:column;gap:4px;">${this.biomeLegendHtml()}</div>
        </div>
        <div style="position:relative;overflow:hidden;background:#0a0b0e;">
          <div class="dcc-pane-hdr"><span id="gen-biome-hover-coords" style="font-family:var(--mono);text-transform:none;">${plan ? 'Hover the map for the biome' : 'Press Build to generate the biome map of a sector.'}</span></div>
          <canvas id="gen-biome-canvas" width="640" height="640" style="display:block;width:min(100%, calc(100vh - 160px));aspect-ratio:1;image-rendering:pixelated;cursor:crosshair;"></canvas>
        </div>
      </div>
    `;
  }

  // --- Subtab 3: Biomes ---

  private renderBiomesHtml(): string {
    const ent = this.store.entities;
    const allBiomes = Array.from(ent.biomes.keys());
    const b = this.selectedBiomeId ? ent.biomes.get(this.selectedBiomeId) ?? null : null;
    if (!b) return '<div style="padding:20px;color:var(--dim);">No biome selected</div>';

    return `
      <div style="display:grid;grid-template-columns:260px 1fr;width:100%;height:100%;background:var(--bg);">
        <!-- Left: Biomes List -->
        <div class="dcc-pane" style="border-right:1px solid var(--line);background:var(--panel);display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr">
            <span>Biomes (${escapeHtml(allBiomes.length)})</span>
            <button type="button" id="gen-biome-new-btn" style="padding:1px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;font-weight:600;cursor:pointer;">+ New Biome</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:2px;overflow-y:auto;flex:1;padding:4px;">
            ${allBiomes
              .map(
                (id) => {
                  const rawColor = String(ent.biomes.get(id)?.DebugColor || '');
                  const safeSwatch = /^#[0-9a-fA-F]{3,8}$/.test(rawColor) ? rawColor : '#d9822b';
                  return `
              <div class="gen-biome-list-item" data-id="${escapeHtml(id)}" style="padding:5px 8px;background:${id === this.selectedBiomeId ? 'var(--sel)' : 'var(--bg)'};border:1px solid ${id === this.selectedBiomeId ? 'var(--accent)' : 'var(--line)'};border-radius:2px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
                <span style="font-size:11px;color:var(--text);font-weight:600;font-family:var(--mono);">${escapeHtml(id)}</span>
                <span style="width:10px;height:10px;border-radius:2px;background:${safeSwatch};border:1px solid var(--line2);"></span>
              </div>
            `;
                }
              )
              .join('')}
          </div>
        </div>

        <!-- Right: Biome Inspector -->
        <div class="dcc-pane" style="overflow-y:auto;background:var(--panel);display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr">
            <span>Biome Attributes — ${escapeHtml(b.Id)}</span>
            <button type="button" id="gen-biome-del-btn" class="btn-danger" style="padding:2px 8px;font-size:10px;">Delete Biome</button>
          </div>
          <div class="dcc-sec">
            <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Biome Properties</span></div>
            <div class="dcc-sec-body">
              <div class="dcc-prop-row" data-help-field="Id">
                <label class="dcc-prop-label">Biome ID</label>
                <div class="dcc-prop-val"><input type="text" id="gen-b-id" value="${escapeHtml(b.Id)}" style="font-family:var(--mono);" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="Name">
                <label class="dcc-prop-label">Name</label>
                <div class="dcc-prop-val"><input type="text" id="gen-b-name" value="${escapeHtml(b.Name)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="SpawnChance">
                <label class="dcc-prop-label">Spawn Chance (0-255)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-b-chance" min="0" max="255" value="${escapeHtml(b.SpawnChance)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="DebugColor">
                <label class="dcc-prop-label">Debug Color</label>
                <div class="dcc-prop-val"><input type="color" id="gen-b-color" value="${typeof b.DebugColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.DebugColor) ? b.DebugColor : '#d9822b'}" style="width:100%;height:22px;padding:1px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;cursor:pointer;" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="MinDistanceFromCenter">
                <label class="dcc-prop-label">Min Distance (m)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-b-mindist" value="${escapeHtml(b.MinDistanceFromCenter ?? 0)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="MaxDistanceFromCenter">
                <label class="dcc-prop-label">Max Distance (m)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-b-maxdist" value="${escapeHtml(b.MaxDistanceFromCenter ?? 5000)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="Density">
                <label class="dcc-prop-label">Asteroid Density</label>
                <div class="dcc-prop-val"><input type="number" step="0.1" id="gen-b-density" value="${escapeHtml(b.Density ?? 1.0)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="OreMultiplier">
                <label class="dcc-prop-label">Ore Multiplier</label>
                <div class="dcc-prop-val"><input type="number" step="0.1" id="gen-b-oremult" value="${escapeHtml(b.OreMultiplier ?? 1.0)}" /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // --- Subtab 4: Generator Settings ---

  private renderGeneratorSettingsHtml(): string {
    const gen = this.store.entities.generatorSettings;
    if (!gen) return '<div style="padding:20px;color:var(--dim);">No generator settings loaded</div>';

    return `
      <div class="dcc-pane" style="overflow-y:auto;width:100%;height:100%;background:var(--panel);">
        <div class="dcc-pane-hdr"><span>Global Generator Settings (Generation/generator.json)</span></div>
        <div class="dcc-sec">
          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Sector & Noise Parameters</span></div>
          <div class="dcc-sec-body">
            <div class="dcc-prop-row" data-help-field="MinAsteroidsInSector">
              <label class="dcc-prop-label">Min Asteroids / Sector</label>
              <div class="dcc-prop-val"><input type="number" id="gen-set-min" value="${escapeHtml(gen.MinAsteroidsInSector)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="MaxAsteroidsInSector">
              <label class="dcc-prop-label">Max Asteroids / Sector</label>
              <div class="dcc-prop-val"><input type="number" id="gen-set-max" value="${escapeHtml(gen.MaxAsteroidsInSector)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="RejectionSamples">
              <label class="dcc-prop-label">Rejection Samples</label>
              <div class="dcc-prop-val"><input type="number" id="gen-set-rejection" value="${escapeHtml(gen.RejectionSamples)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="MinDistanceBetweenAsteroids">
              <label class="dcc-prop-label">Min Distance Between</label>
              <div class="dcc-prop-val"><input type="number" id="gen-set-mindist" value="${escapeHtml(gen.MinDistanceBetweenAsteroids)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="BiomesMapNoiseFrequency">
              <label class="dcc-prop-label">Biomes Noise Freq</label>
              <div class="dcc-prop-val"><input type="number" step="0.0005" id="gen-set-noisefreq" value="${escapeHtml(gen.BiomesMapNoiseFrequency)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="FallbackBiome">
              <label class="dcc-prop-label">Fallback Biome</label>
              <div class="dcc-prop-val"><input type="text" id="gen-set-fallback" value="${escapeHtml(gen.FallbackBiome)}" style="font-family:var(--mono);" /></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // --- Mounting & Event Wiring ---

  private attachSubTabListeners(): void {
    const tabAst = this.container.querySelector('#gen-tab-asteroids');
    const tabMap = this.container.querySelector('#gen-tab-biome-map');
    const tabBio = this.container.querySelector('#gen-tab-biomes');
    const tabStr = this.container.querySelector('#gen-tab-structures');
    const tabSet = this.container.querySelector('#gen-tab-generator-settings');

    tabAst?.addEventListener('click', () => this.setSubTab('asteroids'));
    tabMap?.addEventListener('click', () => this.setSubTab('biome_map'));
    tabBio?.addEventListener('click', () => this.setSubTab('biomes'));
    tabStr?.addEventListener('click', () => this.setSubTab('structures'));
    tabSet?.addEventListener('click', () => this.setSubTab('generator_settings'));

    // Raw JSON modal
    const rawBtn = this.container.querySelector('#gen-raw-json-btn');
    rawBtn?.addEventListener('click', () => {
      let title = 'Raw Generator JSON';
      let filePath = 'Generation/generator.json';
      let val: unknown = this.store.entities.generatorSettings;

      if (this.activeSubTab === 'asteroids' && this.selectedAsteroidId) {
        title = `Raw Asteroid JSON — ${this.selectedAsteroidId}`;
        filePath = `Generation/Asteroids/${this.selectedAsteroidId}.json`;
        val = this.store.entities.asteroids.get(this.selectedAsteroidId);
      } else if (this.activeSubTab === 'biomes' && this.selectedBiomeId) {
        title = `Raw Biome JSON — ${this.selectedBiomeId}`;
        filePath = `Generation/Biomes/${this.selectedBiomeId}.json`;
        val = this.store.entities.biomes.get(this.selectedBiomeId);
      } else if (this.activeSubTab === 'structures' && this.selectedStructurePath) {
        const sMap = this.collectStructuresMap();
        const curRaw = sMap.get(this.selectedStructurePath);
        title = `Raw Structure JSON — Structures/${this.selectedStructurePath}`;
        filePath = `Structures/${this.selectedStructurePath}`;
        val = curRaw ?? {};
      }

      if (this.rawJsonModal) {
        this.rawJsonModal.destroy();
        this.rawJsonModal = null;
      }

      this.rawJsonModal = new RawJsonEditorComponent({
        title,
        filePath,
        initialValue: val,
        onApply: (parsed) => {
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            if (this.activeSubTab === 'asteroids' && this.selectedAsteroidId) {
              this.store.entities.asteroids.set(this.selectedAsteroidId, parsed as AsteroidConfig);
              this.saveAsteroidChange(this.selectedAsteroidId, `Raw JSON edit ${filePath}`);
            } else if (this.activeSubTab === 'biomes' && this.selectedBiomeId) {
              this.store.entities.biomes.set(this.selectedBiomeId, parsed as BiomeConfig);
              this.saveBiomeChange(this.selectedBiomeId, `Raw JSON edit ${filePath}`);
            } else if (this.activeSubTab === 'structures' && this.selectedStructurePath) {
              this.commitStructureRecord(
                this.selectedStructurePath,
                parsed as Record<string, unknown>,
                `Raw JSON edit ${filePath}`,
              );
              this.render();
            } else {
              this.store.entities.generatorSettings = parsed as GeneratorSettings;
              this.saveGeneratorChange(`Raw JSON edit ${filePath}`);
            }
          }
        },
      });
      this.rawJsonModal.open();
    });
  }

  /** Radius the preview uses: the Radius slider, or the middle of Min/Max radius. */
  private previewRadiusFor(ast: AsteroidConfig): number {
    return this.previewRadius ?? Math.max(2, Math.floor((ast.MinRadius + ast.MaxRadius) / 2));
  }

  private generationKey(ast: AsteroidConfig): string {
    return `${JSON.stringify(ast)}|${this.previewRadiusFor(ast)}|${this.currentSeed}`;
  }

  /** The cached generated asteroid for the current settings, or null when it has to be (re)generated. */
  private generatedFor(ast: AsteroidConfig): AsteroidBlocksResult | null {
    return this.generated && this.generated.key === this.generationKey(ast) ? this.generated.result : null;
  }

  private compositionNote(): string {
    const ast = this.selectedAsteroidId ? this.store.entities.asteroids.get(this.selectedAsteroidId) : undefined;
    const g = ast ? this.generatedFor(ast) : null;
    return g ? `${g.total.toLocaleString('en-US')} blocks, radius ${g.radius}` : 'Estimated from layers';
  }

  private compositionRowsHtml(estimate: Record<string, number>): string {
    const ast = this.selectedAsteroidId ? this.store.entities.asteroids.get(this.selectedAsteroidId) : undefined;
    const g = ast ? this.generatedFor(ast) : null;
    const rows: Array<[string, number, number | null]> = g
      ? [...g.counts.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => [id.includes(':') ? id.slice(id.indexOf(':') + 1) : id, g.total ? (n / g.total) * 100 : 0, n])
      : Object.entries(estimate).map(([id, pct]) => [id, pct, null]);
    return rows.map(([block, pct, n]) => `
                <div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg);padding:4px 8px;border-radius:2px;font-size:11px;border:1px solid var(--line);font-family:var(--mono);">
                  <span style="color:var(--text);font-weight:600;display:inline-flex;align-items:center;">${refChipHtml(this.store, 'item_or_block', block, { showId: false })}</span>
                  <span style="color:var(--accent);font-weight:700;">${n !== null ? `${n.toLocaleString('en-US')}  ` : ''}${pct.toFixed(1)}%</span>
                </div>`).join('');
  }

  private cancelPendingRegen(): void {
    this.regenFrameToken++;
    this.store.cancelBackground('asteroid-regen');
    if (this.activeRegenReporter) {
      this.activeRegenReporter.finish();
      this.activeRegenReporter = null;
    }
  }

  /**
   * Regenerates the selected asteroid with the game's generator after `delayMs` of quiet (edits coalesce), then
   * updates the 3D preview, the shape line and the composition card from the same result.
   * When `delayMs === 0`, begins the progress task synchronously on Frame 0 and yields a paint frame before
   * computing voxel chunks so the inline spinner and global progress bar display immediately.
   */
  private scheduleAsteroidRegen(delayMs = 300): void {
    this.cancelPendingRegen();
    if (delayMs > 0) {
      this.store.scheduleBackground('asteroid-regen', delayMs, () => {
        if (this.destroyed) return;
        this.scheduleAsteroidRegen(0);
      });
      return;
    }

    const astNow = this.selectedAsteroidId ? this.store.entities.asteroids.get(this.selectedAsteroidId) : undefined;
    if (!astNow || this.activeSubTab !== 'asteroids' || this.destroyed) return;
    const radiusNow = this.previewRadiusFor(astNow);
    const token = ++this.regenFrameToken;
    const reporter = globalProgress.beginTask({
      id: 'generation-asteroid-voxels',
      label: `Generating ${astNow.Id} (r=${radiusNow})`,
      progress: 12,
      scope: 'panel',
      targetId: 'mh-sec-generation',
    });
    this.activeRegenReporter = reporter;

    const run = () => {
      if (token !== this.regenFrameToken || this.destroyed) {
        if (this.activeRegenReporter === reporter) {
          this.activeRegenReporter = null;
        }
        reporter.finish();
        return;
      }
      try {
        const ast = this.selectedAsteroidId ? this.store.entities.asteroids.get(this.selectedAsteroidId) : undefined;
        if (!ast || this.activeSubTab !== 'asteroids') return;
        const radius = this.previewRadiusFor(ast);
        const key = this.generationKey(ast);
        if (!this.generated || this.generated.key !== key) {
          const a = ast as unknown as AsteroidVoxelJson;
          reporter.update(35, 'Sampling voxel layers');
          this.generated = { key, result: generateAsteroidBlocks(a, radius, this.currentSeed) };
        }
        const res = this.generated.result;
        reporter.update(80, 'Updating 3D viewport');
        this.asteroidPreview?.setBlocks(res);
        const q = (sel: string) => this.container.querySelector(sel) as HTMLElement | null;
        const shapeEl = q('#gen-ast-shape');
        if (shapeEl) shapeEl.textContent = res.shapeDescription;
        const list = q('#gen-ast-composition-list');
        if (list) list.innerHTML = this.compositionRowsHtml({});
        const note = q('#gen-ast-composition-note');
        if (note) note.textContent = this.compositionNote();
        reporter.update(100, 'Done');
      } finally {
        if (this.activeRegenReporter === reporter) {
          this.activeRegenReporter = null;
        }
        reporter.finish();
      }
    };

    if (isRealBrowserDom(this.container) && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(run, 0));
    } else {
      this.store.scheduleBackground('asteroid-regen', 0, run);
    }
  }

  private saveAsteroidChange(id: string, description: string): void {
    const ast = this.store.entities.asteroids.get(id);
    if (!ast) return;
    const snap = JSON.parse(JSON.stringify(ast)) as AsteroidConfig;
    this.store.pushEntityChange({
      kind: 'generation',
      entityId: id,
      filePath: `Generation/Asteroids/${id}.json`,
      description,
      before: snap,
      after: JSON.parse(JSON.stringify(ast)) as AsteroidConfig,
    });
  }

  private saveBiomeChange(id: string, description: string): void {
    const bio = this.store.entities.biomes.get(id);
    if (!bio) return;
    const snap = JSON.parse(JSON.stringify(bio)) as BiomeConfig;
    this.store.pushEntityChange({
      kind: 'generation',
      entityId: `biome:${id}`,
      filePath: `Generation/Biomes/${id}.json`,
      description,
      before: snap,
      after: JSON.parse(JSON.stringify(bio)) as BiomeConfig,
    });
  }

  private saveGeneratorChange(description: string): void {
    const gen = this.store.entities.generatorSettings;
    if (!gen) return;
    const snap = JSON.parse(JSON.stringify(gen)) as GeneratorSettings;
    this.store.pushEntityChange({
      kind: 'generation',
      entityId: 'generator',
      filePath: 'Generation/generator.json',
      description,
      before: snap,
      after: JSON.parse(JSON.stringify(gen)) as GeneratorSettings,
    });
  }

  /**
   * List actions for the ribbon and the command search. They act on the list of the open tab, like the buttons above
   * it: asteroids (New, Duplicate, Delete), biomes (New, Delete) and structures (New piece, Delete). The biome map and
   * the generator settings have no list, so the commands are greyed out there.
   */
  entryActions(): EntryActions {
    const ent = this.store.entities;
    switch (this.activeSubTab) {
      case 'asteroids': {
        const selected = () => Boolean(this.selectedAsteroidId && ent.asteroids.has(this.selectedAsteroidId));
        return {
          new: { enabled: () => true, run: () => this.newAsteroid() },
          duplicate: { enabled: selected, run: () => this.duplicateAsteroid() },
          delete: { enabled: () => selected() && ent.asteroids.size > 1, run: () => this.deleteAsteroid() },
        };
      }
      case 'biomes': {
        const selected = () => Boolean(this.selectedBiomeId && ent.biomes.has(this.selectedBiomeId));
        return {
          new: { enabled: () => true, run: () => this.newBiome() },
          delete: { enabled: () => selected() && ent.biomes.size > 1, run: () => this.deleteBiome() },
        };
      }
      case 'structures':
        return {
          new: { enabled: () => true, run: () => this.newStructurePiece() },
          delete: { enabled: () => Boolean(this.selectedStructurePath), run: () => this.deleteStructure() },
        };
      default:
        return {};
    }
  }

  private newAsteroid(): void {
    const ent = this.store.entities;
    let idx = 1;
    let id = `asteroid_${Date.now().toString().slice(-4)}`;
    while (ent.asteroids.has(id)) id = `asteroid_${idx++}`;
    const newAst: AsteroidConfig = {
      Id: id,
      Name: 'New Asteroid',
      MinRadius: 16,
      MaxRadius: 32,
      DensityThreshold: 120,
      NoiseOctaves: 3,
      NoiseScale: 0.1,
      Layers: [{ Name: 'Rock Layer', FillBlockID: 'rock_basalt', Ratio: 1.0 }],
    };
    ent.asteroids.set(id, newAst);
    this.selectedAsteroidId = id;
    this.store.pushEntityChange({
      kind: 'generation',
      entityId: id,
      filePath: `Generation/Asteroids/${id}.json`,
      description: `Create asteroid ${id}`,
      before: null,
      after: JSON.parse(JSON.stringify(newAst)) as AsteroidConfig,
    });
  }

  private duplicateAsteroid(): void {
    const ent = this.store.entities;
    const astId = this.selectedAsteroidId;
    const ast = astId ? ent.asteroids.get(astId) : undefined;
    if (!astId || !ast) return;
    let copyId = `${astId}_copy`;
    let n = 2;
    while (ent.asteroids.has(copyId)) copyId = `${astId}_copy_${n++}`;
    const cloned = JSON.parse(JSON.stringify(ast)) as AsteroidConfig;
    cloned.Id = copyId;
    cloned.Name = `${ast.Name} (Copy)`;
    ent.asteroids.set(copyId, cloned);
    this.selectedAsteroidId = copyId;
    this.store.pushEntityChange({
      kind: 'generation',
      entityId: copyId,
      filePath: `Generation/Asteroids/${copyId}.json`,
      description: `Duplicate asteroid ${astId} to ${copyId}`,
      before: null,
      after: JSON.parse(JSON.stringify(cloned)) as AsteroidConfig,
    });
  }

  private deleteAsteroid(): void {
    const ent = this.store.entities;
    if (ent.asteroids.size > 1 && this.selectedAsteroidId) {
      const oldId = this.selectedAsteroidId;
      const oldAst = ent.asteroids.get(oldId);
      if (!oldAst) return;
      const beforeSnap = JSON.parse(JSON.stringify(oldAst)) as AsteroidConfig;
      ent.asteroids.delete(oldId);
      this.selectedAsteroidId = Array.from(ent.asteroids.keys())[0] ?? null;
      this.store.pushEntityChange({
        kind: 'generation',
        entityId: oldId,
        filePath: `Generation/Asteroids/${oldId}.json`,
        description: `Delete asteroid ${oldId}`,
        before: beforeSnap,
        after: null,
      });
    }
  }

  private newBiome(): void {
    const ent = this.store.entities;
    let idx = 1;
    let id = `biome_${Date.now().toString().slice(-4)}`;
    while (ent.biomes.has(id)) id = `biome_${idx++}`;
    const newBiome: BiomeConfig = {
      Id: id,
      Name: 'New Biome',
      SpawnChance: 100,
      MinDistanceFromCenter: 1000,
      MaxDistanceFromCenter: 5000,
      DebugColor: '#10b981',
      Asteroids: {},
    };
    ent.biomes.set(id, newBiome);
    this.selectedBiomeId = id;
    this.store.pushEntityChange({
      kind: 'generation',
      entityId: `biome:${id}`,
      filePath: `Generation/Biomes/${id}.json`,
      description: `Create biome ${id}`,
      before: null,
      after: JSON.parse(JSON.stringify(newBiome)) as BiomeConfig,
    });
  }

  private deleteBiome(): void {
    const ent = this.store.entities;
    if (ent.biomes.size > 1 && this.selectedBiomeId) {
      const oldId = this.selectedBiomeId;
      const oldBio = ent.biomes.get(oldId);
      if (!oldBio) return;
      const beforeSnap = JSON.parse(JSON.stringify(oldBio)) as BiomeConfig;
      ent.biomes.delete(oldId);
      this.selectedBiomeId = Array.from(ent.biomes.keys())[0] ?? null;
      this.store.pushEntityChange({
        kind: 'generation',
        entityId: `biome:${oldId}`,
        filePath: `Generation/Biomes/${oldId}.json`,
        description: `Delete biome ${oldId}`,
        before: beforeSnap,
        after: null,
      });
    }
  }

  private newStructurePiece(): void {
    const sMap = this.collectStructuresMap();
    const group =
      this.structureGroupFilter !== '__all__' && this.structureGroupFilter !== 'Pools'
        ? this.structureGroupFilter
        : 'Custom';
    let idx = 1;
    let id = 'custom_piece';
    while (sMap.has(`${group}/${id}.json`)) {
      idx++;
      id = `custom_piece_${idx}`;
    }
    const created = createBlankStructurePiece(id, group);
    this.selectedStructurePath = created.relPath;
    this.structureYSlice = null;
    this.commitStructureRecord(created.relPath, serializeStructureEntry(created), `Created structure piece ${created.relPath}`);
    this.render();
  }

  private deleteStructure(): void {
    if (!this.selectedStructurePath) return;
    const victim = this.selectedStructurePath;
    this.selectedStructurePath = null;
    this.removeStructureRecord(victim, `Deleted Structures/${victim}`);
    this.render();
  }

  private mountAsteroidTab(): void {
    const ent = this.store.entities;
    const astId = this.selectedAsteroidId;
    const ast = astId ? ent.asteroids.get(astId) ?? null : null;
    if (!ast || !astId) return;

    // Viewport: reuse live WebGL preview across re-renders via attachTo
    const previewContainer = this.container.querySelector('#gen-ast-preview-container') as HTMLElement | null;
    if (previewContainer) {
      if (this.asteroidPreview && !this.asteroidPreview.isDisposed) {
        this.asteroidPreview.attachTo(previewContainer);
      } else {
        this.asteroidPreview = new AsteroidPreview(previewContainer, { autoRotate: true });
      }
      const cached = this.generatedFor(ast);
      if (cached) this.asteroidPreview.setBlocks(cached);
      else this.scheduleAsteroidRegen(0);
    }

    // Cutaway / Wireframe / Seed controls
    const cutawayToggle = this.container.querySelector('#gen-ast-cutaway-toggle') as HTMLInputElement | null;
    cutawayToggle?.addEventListener('change', () => {
      this.asteroidPreview?.setCutaway(!!cutawayToggle.checked);
    });

    const wireframeToggle = this.container.querySelector('#gen-ast-wireframe-toggle') as HTMLInputElement | null;
    wireframeToggle?.addEventListener('change', () => {
      this.asteroidPreview?.setWireframe(!!wireframeToggle.checked);
    });

    const seedBtn = this.container.querySelector('#gen-ast-seed-btn') as HTMLButtonElement | null;
    const seedIn = this.container.querySelector('#gen-ast-seed-in') as HTMLInputElement | null;
    const radiusIn = this.container.querySelector('#gen-ast-radius') as HTMLInputElement | null;
    const radiusVal = this.container.querySelector('#gen-ast-radius-val') as HTMLElement | null;
    const shapeEl = this.container.querySelector('#gen-ast-shape') as HTMLElement | null;
    const astNow = () => this.store.entities.asteroids.get(this.selectedAsteroidId ?? '') as AsteroidConfig | undefined;
    const regenerate = () => {
      const a = astNow();
      if (!a) return;
      this.currentSeed = Math.trunc(Number(seedIn?.value ?? this.currentSeed)) || 0;
      if (shapeEl) shapeEl.textContent = rollAsteroidShape((a as { Shape?: AsteroidShapeSettings }).Shape, this.currentSeed).description;
      this.scheduleAsteroidRegen(0);
    };
    seedBtn?.addEventListener('click', () => {
      this.currentSeed = Math.floor(Math.random() * 2147483647);
      if (seedIn) seedIn.value = String(this.currentSeed);
      regenerate();
    });
    this.container.querySelector('#gen-ast-generate-btn')?.addEventListener('click', regenerate);
    seedIn?.addEventListener('change', regenerate);
    seedIn?.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); regenerate(); } });
    radiusIn?.addEventListener('input', () => {
      this.previewRadius = Math.max(2, Math.round(Number(radiusIn.value)));
      if (radiusVal) radiusVal.textContent = String(this.previewRadius);
    });
    radiusIn?.addEventListener('change', regenerate);

    // Selector
    const select = this.container.querySelector('#gen-ast-select') as HTMLSelectElement | null;
    select?.addEventListener('change', () => {
      this.selectedAsteroidId = select.value;
      this.selectedLayerIndex = 0;
      this.render();
    });

    const entry = this.entryActions();
    this.container.querySelector('#gen-ast-new-btn')?.addEventListener('click', () => entry.new?.run());

    this.container.querySelector('#gen-ast-dup-btn')?.addEventListener('click', () => entry.duplicate?.run());

    this.container.querySelector('#gen-ast-del-btn')?.addEventListener('click', () => entry.delete?.run());

    // Parameter inputs
    const idInput = this.container.querySelector('#gen-ast-id') as HTMLInputElement | null;
    idInput?.addEventListener('change', () => {
      const nextId = idInput.value.trim().replace(/[^A-Za-z0-9_-]/g, '_');
      if (!nextId || nextId === astId || ent.asteroids.has(nextId)) {
        idInput.value = astId;
        return;
      }
      const beforeSnap = JSON.parse(JSON.stringify(ast)) as AsteroidConfig;
      ast.Id = nextId;
      const afterSnap = JSON.parse(JSON.stringify(ast)) as AsteroidConfig;
      ent.asteroids.delete(astId);
      ent.asteroids.set(nextId, ast);
      this.selectedAsteroidId = nextId;
      this.store.pushEntityChange({
        kind: 'generation',
        entityId: nextId,
        previousEntityId: astId,
        filePath: `Generation/Asteroids/${nextId}.json`,
        previousFilePath: `Generation/Asteroids/${astId}.json`,
        description: `Rename asteroid ${astId} to ${nextId}`,
        before: beforeSnap,
        after: afterSnap,
      });
    });

    const nameInput = this.container.querySelector('#gen-ast-name') as HTMLInputElement | null;
    nameInput?.addEventListener('input', () => {
      ast.Name = nameInput.value;
      this.saveAsteroidChange(astId, 'Update asteroid Name');
    });

    const minRInput = this.container.querySelector('#gen-ast-min-radius') as HTMLInputElement | null;
    minRInput?.addEventListener('input', () => {
      ast.MinRadius = Math.max(2, Math.min(256, parseInt(minRInput.value, 10) || 2));
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Update asteroid MinRadius');
    });

    const maxRInput = this.container.querySelector('#gen-ast-max-radius') as HTMLInputElement | null;
    maxRInput?.addEventListener('input', () => {
      ast.MaxRadius = Math.max(2, Math.min(256, parseInt(maxRInput.value, 10) || 2));
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Update asteroid MaxRadius');
    });

    const densityInput = this.container.querySelector('#gen-ast-density') as HTMLInputElement | null;
    densityInput?.addEventListener('input', () => {
      ast.DensityThreshold = Math.max(0, Math.min(255, parseInt(densityInput.value, 10) || 0));
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Update asteroid DensityThreshold');
    });

    const hollowInput = this.container.querySelector('#gen-ast-hollow') as HTMLInputElement | null;
    hollowInput?.addEventListener('input', () => {
      ast.HollowCorePercent = Math.max(0, Math.min(90, parseInt(hollowInput.value, 10) || 0));
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Update asteroid HollowCorePercent');
    });

    const octavesInput = this.container.querySelector('#gen-ast-octaves') as HTMLInputElement | null;
    octavesInput?.addEventListener('input', () => {
      ast.NoiseOctaves = Math.max(1, Math.min(5, parseInt(octavesInput.value, 10) || 3));
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Update asteroid NoiseOctaves');
    });

    const scaleInput = this.container.querySelector('#gen-ast-scale') as HTMLInputElement | null;
    scaleInput?.addEventListener('input', () => {
      const parsed = parseFloat(scaleInput.value);
      ast.NoiseScale = Number.isFinite(parsed) && parsed > 0 ? parsed : 0.08;
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Update asteroid NoiseScale');
    });

    const cavitiesChk = this.container.querySelector('#gen-ast-cavities') as HTMLInputElement | null;
    cavitiesChk?.addEventListener('change', () => {
      ast.HasCavities = cavitiesChk.checked;
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Toggle asteroid HasCavities');
    });

    const oresChk = this.container.querySelector('#gen-ast-ores') as HTMLInputElement | null;
    oresChk?.addEventListener('change', () => {
      ast.HasOreDeposits = oresChk.checked;
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Toggle asteroid HasOreDeposits');
    });

    const wormsChk = this.container.querySelector('#gen-ast-worms') as HTMLInputElement | null;
    wormsChk?.addEventListener('change', () => {
      ast.UsePerlinWorms = wormsChk.checked;
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Toggle asteroid UsePerlinWorms');
    });

    // Add Layer
    const addLayerBtn = this.container.querySelector('#gen-add-layer-btn');
    addLayerBtn?.addEventListener('click', () => {
      ast.Layers = ast.Layers || [];
      ast.Layers.push({
        Name: `Layer ${ast.Layers.length + 1}`,
        FillBlockID: 'rock_granite',
        Ratio: 0.5,
        Veins: [],
      });
      this.selectedLayerIndex = ast.Layers.length - 1;
      this.scheduleAsteroidRegen();
      this.saveAsteroidChange(astId, 'Add asteroid layer');
    });

    // Delete Layer
    const delLayerBtns = this.container.querySelectorAll('.gen-del-layer-btn');
    delLayerBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt((btn as HTMLElement).dataset.idx || '0', 10);
        if (ast.Layers && ast.Layers.length > 1) {
          ast.Layers.splice(idx, 1);
          this.selectedLayerIndex = Math.max(0, this.selectedLayerIndex - 1);
          this.scheduleAsteroidRegen();
          this.saveAsteroidChange(astId, 'Delete asteroid layer');
        }
      });
    });

    // Layer field bindings
    this.container.querySelectorAll<HTMLInputElement>('.gen-layer-name').forEach((inp) => {
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.dataset.idx || '0', 10);
        const layer = ast.Layers?.[idx];
        if (!layer) return;
        layer.Name = inp.value;
        this.saveAsteroidChange(astId, `Update layer #${idx + 1} Name`);
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.gen-layer-fill').forEach((inp) => {
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.dataset.idx || '0', 10);
        const layer = ast.Layers?.[idx];
        if (!layer) return;
        layer.FillBlockID = inp.value.trim() || layer.FillBlockID;
        this.scheduleAsteroidRegen();
        this.saveAsteroidChange(astId, `Update layer #${idx + 1} FillBlockID`);
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.gen-layer-ratio').forEach((inp) => {
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.dataset.idx || '0', 10);
        const layer = ast.Layers?.[idx];
        if (!layer) return;
        const v = parseFloat(inp.value);
        layer.Ratio = Number.isFinite(v) && v > 0 ? v : 0.01;
        this.scheduleAsteroidRegen();
        this.saveAsteroidChange(astId, `Update layer #${idx + 1} Ratio`);
      });
    });

    // Layer selection click
    const layerItems = this.container.querySelectorAll('.gen-layer-item');
    layerItems.forEach((item) => {
      item.addEventListener('click', () => {
        this.selectedLayerIndex = parseInt((item as HTMLElement).dataset.idx || '0', 10);
        this.render();
      });
    });

    // Add Vein
    const addVeinBtn = this.container.querySelector('#gen-add-vein-btn');
    addVeinBtn?.addEventListener('click', () => {
      const curLayer = ast.Layers?.[this.selectedLayerIndex];
      if (curLayer) {
        curLayer.Veins = curLayer.Veins || [];
        curLayer.Veins.push({
          BlockId: 'ore_iron',
          SpawnChance: 25,
          MinVeinSize: 2,
          MaxVeinSize: 5,
        });
        this.scheduleAsteroidRegen();
        this.saveAsteroidChange(astId, 'Add ore vein');
      }
    });

    // Delete Vein
    const delVeinBtns = this.container.querySelectorAll('.gen-del-vein-btn');
    delVeinBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const vIdx = parseInt((btn as HTMLElement).dataset.vidx || '0', 10);
        const curLayer = ast.Layers?.[this.selectedLayerIndex];
        if (curLayer && curLayer.Veins) {
          curLayer.Veins.splice(vIdx, 1);
          this.scheduleAsteroidRegen();
          this.saveAsteroidChange(astId, 'Delete ore vein');
        }
      });
    });

    // Vein field bindings
    this.container.querySelectorAll<HTMLInputElement>('.gen-vein-block').forEach((inp) => {
      inp.addEventListener('change', () => {
        const vIdx = parseInt(inp.dataset.vidx || '0', 10);
        const vein = ast.Layers?.[this.selectedLayerIndex]?.Veins?.[vIdx];
        if (!vein) return;
        vein.BlockId = inp.value.trim() || vein.BlockId;
        this.scheduleAsteroidRegen();
        this.saveAsteroidChange(astId, `Update vein #${vIdx + 1} BlockId`);
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.gen-vein-chance').forEach((inp) => {
      inp.addEventListener('change', () => {
        const vIdx = parseInt(inp.dataset.vidx || '0', 10);
        const vein = ast.Layers?.[this.selectedLayerIndex]?.Veins?.[vIdx];
        if (!vein) return;
        vein.SpawnChance = Math.max(0, Math.min(100, parseFloat(inp.value) || 0));
        this.scheduleAsteroidRegen();
        this.saveAsteroidChange(astId, `Update vein #${vIdx + 1} SpawnChance`);
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.gen-vein-minsize').forEach((inp) => {
      inp.addEventListener('change', () => {
        const vIdx = parseInt(inp.dataset.vidx || '0', 10);
        const vein = ast.Layers?.[this.selectedLayerIndex]?.Veins?.[vIdx];
        if (!vein) return;
        vein.MinVeinSize = Math.max(1, Math.round(parseFloat(inp.value) || 1));
        if (vein.MaxVeinSize < vein.MinVeinSize) vein.MaxVeinSize = vein.MinVeinSize;
        this.scheduleAsteroidRegen();
        this.saveAsteroidChange(astId, `Update vein #${vIdx + 1} MinVeinSize`);
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.gen-vein-maxsize').forEach((inp) => {
      inp.addEventListener('change', () => {
        const vIdx = parseInt(inp.dataset.vidx || '0', 10);
        const vein = ast.Layers?.[this.selectedLayerIndex]?.Veins?.[vIdx];
        if (!vein) return;
        vein.MaxVeinSize = Math.max(vein.MinVeinSize ?? 1, Math.round(parseFloat(inp.value) || 1));
        this.scheduleAsteroidRegen();
        this.saveAsteroidChange(astId, `Update vein #${vIdx + 1} MaxVeinSize`);
      });
    });
  }

  /** Planner inputs from the loaded generator.json, Biomes and Asteroids. */
  private planGenerator(): PlanGenerator {
    const ent = this.store.entities;
    const hex = (c: unknown) => {
      if (typeof c !== 'string') return c;
      const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
      if (!m) return c;
      const n = parseInt(m[1]!, 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    };
    const biomes = Array.from(ent.biomes.values()).map((b) => ({ ...(b as unknown as Record<string, unknown>), DebugColor: hex((b as { DebugColor?: unknown }).DebugColor) }));
    return buildPlanGenerator(
      (ent.generatorSettings ?? null) as unknown as Record<string, unknown> | null,
      biomes,
      Array.from(ent.asteroids.values()) as unknown as Record<string, unknown>[],
    );
  }

  private biomeLegendHtml(): string {
    const gen = this.planGenerator();
    const dist = (r: { min: number; max: number }) => (r.min === 0 && r.max === 0 ? 'everywhere' : r.max === 0 ? `from ${r.min} blocks` : `${r.min}-${r.max} blocks`);
    if (gen.biomes.length === 0) return '<div style="color:var(--dim);font-size:11px;">No biomes listed in generator.json</div>';
    return gen.biomes.map((b) => `
      <div style="display:flex;align-items:center;gap:6px;font-size:11px;" title="Appears ${dist(b.distance)} from the world center, spawn chance ${escapeHtml(b.spawnChance)}, density ${escapeHtml(b.density)}%.">
        <span style="width:14px;height:14px;flex:none;background:rgb(${b.color.join(',')});"></span>
        <span>${escapeHtml(b.name)}  (${escapeHtml(b.asteroids.length)} asteroid types, ${dist(b.distance)})</span>
      </div>`).join('');
  }

  private mountBiomeMapTab(): void {
    const canvas = this.container.querySelector('#gen-biome-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    this.mapCanvas = canvas;
    const q = <T extends HTMLElement>(sel: string) => this.container.querySelector(sel) as T | null;
    const st = this.mapState;
    q<HTMLInputElement>('#gen-map-seed')?.addEventListener('input', (e) => { st.seed = (e.target as HTMLInputElement).value; });
    [0, 1, 2].forEach((a) => q<HTMLInputElement>(`#gen-map-sector-${a}`)?.addEventListener('input', (e) => {
      st.sector[a] = Math.trunc(Number((e.target as HTMLInputElement).value) || 0);
    }));
    q<HTMLInputElement>('#gen-map-legacy')?.addEventListener('change', (e) => { st.legacy = (e.target as HTMLInputElement).checked; });
    q<HTMLInputElement>('#gen-map-rings')?.addEventListener('change', (e) => { st.rings = (e.target as HTMLInputElement).checked; this.drawBiomeMap(); });
    q<HTMLInputElement>('#gen-map-slice')?.addEventListener('input', (e) => {
      st.slice = Math.max(0, Math.min(127, Math.trunc(Number((e.target as HTMLInputElement).value) || 0)));
      const lbl = q('#gen-map-slice-label');
      if (lbl) lbl.textContent = `Height slice ${st.slice}`;
      this.drawBiomeMap();
    });
    q<HTMLButtonElement>('#gen-map-build')?.addEventListener('click', () => {
      const btn = q<HTMLButtonElement>('#gen-map-build');
      if (btn) btn.disabled = true;
      const hover = q('#gen-biome-hover-coords');
      if (hover) hover.textContent = 'Building biome map...';
      const reporter = globalProgress.beginTask({
        id: 'generation-biome-map',
        label: `Building sector [${st.sector[0]}, ${st.sector[1]}, ${st.sector[2]}] biome map`,
        progress: 15,
        scope: 'panel',
        targetId: 'mh-sec-generation',
      });
      const run = () => {
        try {
          reporter.update(45, 'Planning sector asteroids');
          this.mapPlan = planSector(this.planGenerator(), st.seed, [st.sector[0]!, st.sector[1]!, st.sector[2]!], st.legacy ? 1 : 2);
          const cnt = q('#gen-map-count');
          if (cnt) cnt.textContent = `${this.mapPlan.asteroids.length} asteroids in sector`;
          if (hover) hover.textContent = 'Hover the map for the biome';
          reporter.update(85, 'Rendering height slice');
          this.drawBiomeMap();
          reporter.update(100, 'Done');
          this.callbacks?.onStatus?.(`Biome map built: ${this.mapPlan.asteroids.length} asteroids in sector`);
        } finally {
          reporter.finish();
          if (btn) btn.disabled = false;
        }
      };
      // Let the disabled button and progress bar paint before the synchronous build.
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0)); else run();
    });
    const tooltip = (e: { clientX?: number; clientY?: number; offsetX?: number; offsetY?: number }) => {
      const hover = q('#gen-biome-hover-coords');
      if (!hover || !this.mapPlan) return;
      const rect = canvas.getBoundingClientRect?.() ?? { left: 0, top: 0, width: canvas.width, height: canvas.height };
      const w = rect.width || canvas.width, h = rect.height || canvas.height;
      const mx = e.clientX !== undefined ? e.clientX - rect.left : e.offsetX ?? 0;
      const my = e.clientY !== undefined ? e.clientY - rect.top : e.offsetY ?? 0;
      const x = Math.max(0, Math.min(127, Math.trunc((mx / w) * 128)));
      const z = Math.max(0, Math.min(127, Math.trunc((my / h) * 128)));
      const b = this.mapPlan.map.get(x, st.slice, z);
      hover.textContent = b ? `${b.name} (${b.id})  blocks x ${x * 64}, z ${z * 64}` : 'No biome';
      canvas.title = b ? `${b.name} (${b.id})\nblocks x ${x * 64}, z ${z * 64}` : 'No biome';
    };
    canvas.addEventListener('mousemove', tooltip as unknown as EventListener);
    this.drawBiomeMap();
  }

  /** Draws the current height slice: biome colours per 64-block cell, distance rings and asteroid dots. */
  private drawBiomeMap(): void {
    const canvas = this.mapCanvas;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = '#0a0b0e';
    ctx.fillRect(0, 0, W, H);
    const plan = this.mapPlan;
    if (!plan) return;
    const st = this.mapState;
    const R = BIOME_MAP_RESOLUTION;
    const cw = W / R, ch = H / R;
    for (let x = 0; x < R; x++) {
      for (let z = 0; z < R; z++) {
        const b = plan.map.get(x, st.slice, z);
        ctx.fillStyle = b ? `rgb(${b.color[0]},${b.color[1]},${b.color[2]})` : '#000';
        ctx.fillRect(Math.floor(x * cw), Math.floor(z * ch), Math.ceil(cw), Math.ceil(ch));
      }
    }
    const scale = W / SECTOR_SIZE;
    if (st.rings && typeof ctx.arc === 'function') {
      // Each ring is a biome Min/MaxDistanceFromCenter cut by this slice, measured from the world centre.
      const sliceY = plan.origin[1] + (st.slice + 0.5) * 64;
      const cx = -plan.origin[0] * scale, cz = -plan.origin[2] * scale;
      ctx.lineWidth = 2;
      for (const b of plan.map.gen.biomes) {
        if (b.distance.min === 0 && b.distance.max === 0) continue;
        ctx.strokeStyle = `rgb(${b.color.join(',')})`;
        for (const d of [b.distance.min, b.distance.max]) {
          const r2 = d * d - sliceY * sliceY;
          if (r2 <= 0) continue;
          ctx.beginPath();
          ctx.arc(cx, cz, Math.sqrt(r2) * scale, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    for (const a of plan.asteroids) {
      const inSlice = Math.abs((a.local[1] / SECTOR_SIZE) * R - st.slice) <= 3;
      const sz = inSlice ? 5 : 3;
      ctx.fillStyle = inSlice ? '#ffffff' : 'rgba(255,255,255,0.38)';
      ctx.fillRect(a.local[0] * scale - sz / 2, a.local[2] * scale - sz / 2, sz, sz);
    }
  }

  private mountBiomesTab(): void {
    const ent = this.store.entities;
    const bioId = this.selectedBiomeId;
    const b = bioId ? ent.biomes.get(bioId) ?? null : null;
    if (!b || !bioId) return;

    // List selection
    const items = this.container.querySelectorAll('.gen-biome-list-item');
    items.forEach((item) => {
      item.addEventListener('click', () => {
        this.selectedBiomeId = (item as HTMLElement).dataset.id || null;
        this.render();
      });
    });

    const entry = this.entryActions();
    this.container.querySelector('#gen-biome-new-btn')?.addEventListener('click', () => entry.new?.run());

    this.container.querySelector('#gen-biome-del-btn')?.addEventListener('click', () => entry.delete?.run());

    // Inputs
    const idInput = this.container.querySelector('#gen-b-id') as HTMLInputElement | null;
    idInput?.addEventListener('change', () => {
      const nextId = idInput.value.trim().replace(/[^A-Za-z0-9_-]/g, '_');
      if (!nextId || nextId === bioId || ent.biomes.has(nextId)) {
        idInput.value = bioId;
        return;
      }
      const beforeSnap = JSON.parse(JSON.stringify(b)) as BiomeConfig;
      b.Id = nextId;
      const afterSnap = JSON.parse(JSON.stringify(b)) as BiomeConfig;
      ent.biomes.delete(bioId);
      ent.biomes.set(nextId, b);
      this.selectedBiomeId = nextId;
      this.store.pushEntityChange({
        kind: 'generation',
        entityId: `biome:${nextId}`,
        previousEntityId: `biome:${bioId}`,
        filePath: `Generation/Biomes/${nextId}.json`,
        previousFilePath: `Generation/Biomes/${bioId}.json`,
        description: `Rename biome ${bioId} to ${nextId}`,
        before: beforeSnap,
        after: afterSnap,
      });
    });

    const nameInput = this.container.querySelector('#gen-b-name') as HTMLInputElement | null;
    nameInput?.addEventListener('input', () => {
      b.Name = nameInput.value;
      this.saveBiomeChange(bioId, 'Update biome Name');
    });

    const chanceInput = this.container.querySelector('#gen-b-chance') as HTMLInputElement | null;
    chanceInput?.addEventListener('input', () => {
      b.SpawnChance = Math.max(0, Math.min(255, parseInt(chanceInput.value, 10) || 0));
      this.saveBiomeChange(bioId, 'Update biome SpawnChance');
    });

    const colorInput = this.container.querySelector('#gen-b-color') as HTMLInputElement | null;
    colorInput?.addEventListener('input', () => {
      b.DebugColor = colorInput.value;
      this.saveBiomeChange(bioId, 'Update biome DebugColor');
    });

    const minDistInput = this.container.querySelector('#gen-b-mindist') as HTMLInputElement | null;
    minDistInput?.addEventListener('input', () => {
      b.MinDistanceFromCenter = parseFloat(minDistInput.value) || 0;
      this.saveBiomeChange(bioId, 'Update biome MinDistanceFromCenter');
    });

    const maxDistInput = this.container.querySelector('#gen-b-maxdist') as HTMLInputElement | null;
    maxDistInput?.addEventListener('input', () => {
      b.MaxDistanceFromCenter = parseFloat(maxDistInput.value) || 0;
      this.saveBiomeChange(bioId, 'Update biome MaxDistanceFromCenter');
    });

    const densityInput = this.container.querySelector('#gen-b-density') as HTMLInputElement | null;
    densityInput?.addEventListener('input', () => {
      const parsed = parseFloat(densityInput.value);
      b.Density = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      this.saveBiomeChange(bioId, 'Update biome Density');
    });

    const oreMultInput = this.container.querySelector('#gen-b-oremult') as HTMLInputElement | null;
    oreMultInput?.addEventListener('input', () => {
      const parsed = parseFloat(oreMultInput.value);
      b.OreMultiplier = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      this.saveBiomeChange(bioId, 'Update biome OreMultiplier');
    });
  }

  private mountGeneratorSettingsTab(): void {
    const gen = this.store.entities.generatorSettings;
    if (!gen) return;

    const minInput = this.container.querySelector('#gen-set-min') as HTMLInputElement | null;
    minInput?.addEventListener('input', () => {
      gen.MinAsteroidsInSector = Math.max(0, parseInt(minInput.value, 10) || 0);
      this.saveGeneratorChange('Update MinAsteroidsInSector');
    });

    const maxInput = this.container.querySelector('#gen-set-max') as HTMLInputElement | null;
    maxInput?.addEventListener('input', () => {
      gen.MaxAsteroidsInSector = Math.max(0, parseInt(maxInput.value, 10) || 0);
      this.saveGeneratorChange('Update MaxAsteroidsInSector');
    });

    const rejInput = this.container.querySelector('#gen-set-rejection') as HTMLInputElement | null;
    rejInput?.addEventListener('input', () => {
      gen.RejectionSamples = Math.max(0, parseInt(rejInput.value, 10) || 0);
      this.saveGeneratorChange('Update RejectionSamples');
    });

    const minDistInput = this.container.querySelector('#gen-set-mindist') as HTMLInputElement | null;
    minDistInput?.addEventListener('input', () => {
      const parsed = parseFloat(minDistInput.value);
      gen.MinDistanceBetweenAsteroids = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      this.saveGeneratorChange('Update MinDistanceBetweenAsteroids');
    });

    const noiseFreqInput = this.container.querySelector('#gen-set-noisefreq') as HTMLInputElement | null;
    noiseFreqInput?.addEventListener('input', () => {
      const parsed = parseFloat(noiseFreqInput.value);
      gen.BiomesMapNoiseFrequency = Number.isFinite(parsed) && parsed > 0 ? parsed : 0.002;
      this.saveGeneratorChange('Update BiomesMapNoiseFrequency');
    });

    const fallbackInput = this.container.querySelector('#gen-set-fallback') as HTMLInputElement | null;
    fallbackInput?.addEventListener('input', () => {
      gen.FallbackBiome = fallbackInput.value;
      this.saveGeneratorChange('Update FallbackBiome');
    });
  }

  // --- Subtab 5: Spacebox 0.1.6 Procedural Structures & Pools ---

  private collectStructuresMap(): Map<string, Record<string, unknown>> {
    const s = this.store as StructureCapableStore;
    const liveMap = s.entities.structures ?? s.workspace.structures;
    const out = new Map<string, Record<string, unknown>>();
    if (liveMap && liveMap.size > 0) {
      for (const [k, v] of liveMap.entries()) {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          out.set(normalizeStructureRelPath(k), v);
        }
      }
      return out;
    }

    const dec = new TextDecoder();
    const scanBytes = (rawPath: string, bytes: Uint8Array): void => {
      const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!/^Structures\/.+\.json$/i.test(norm)) return;
      const rel = normalizeStructureRelPath(norm);
      if (out.has(rel)) return;
      try {
        const parsed = parseLooseJson<unknown>(dec.decode(bytes));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          out.set(rel, parsed as Record<string, unknown>);
        }
      } catch {
        /* ignore malformed json */
      }
    };

    for (const [k, v] of this.store.entities.rawFiles.entries()) {
      scanBytes(k, v);
    }
    const extra = this.store.workspace.extraFiles;
    if (extra) {
      if (extra instanceof Map) {
        for (const [k, v] of extra.entries()) scanBytes(k, v);
      } else {
        for (const [k, v] of Object.entries(extra)) scanBytes(k, v);
      }
    }
    return out;
  }

  private commitStructureRecord(
    relPath: string,
    nextData: Record<string, unknown>,
    description: string,
  ): void {
    const cleanRel = normalizeStructureRelPath(relPath);
    const s = this.store as StructureCapableStore;
    const curMap = this.collectStructuresMap();
    const prev = curMap.get(cleanRel);
    const beforeClone = prev ? (JSON.parse(JSON.stringify(prev)) as Record<string, unknown>) : null;
    const afterClone = JSON.parse(JSON.stringify(nextData)) as Record<string, unknown>;

    if (typeof s.setStructure === 'function') {
      s.setStructure(cleanRel, afterClone);
    } else {
      if (s.entities.structures) s.entities.structures.set(cleanRel, afterClone);
      if (s.workspace.structures) s.workspace.structures.set(cleanRel, afterClone);
      const encoded = new TextEncoder().encode(JSON.stringify(afterClone, null, 2));
      this.store.setRawFile(`Structures/${cleanRel}`, encoded, {
        notifyKind: 'generation',
        markDirty: true,
      });
      this.fallbackStructureUndo.push({ relPath: cleanRel, before: beforeClone, after: afterClone });
    }
    this.callbacks?.onStatus(description);
  }

  private removeStructureRecord(relPath: string, description: string): void {
    const cleanRel = normalizeStructureRelPath(relPath);
    const s = this.store as StructureCapableStore;
    const curMap = this.collectStructuresMap();
    const prev = curMap.get(cleanRel);
    const beforeClone = prev ? (JSON.parse(JSON.stringify(prev)) as Record<string, unknown>) : null;

    if (typeof s.deleteStructure === 'function') {
      s.deleteStructure(cleanRel);
    } else {
      s.entities.structures?.delete(cleanRel);
      s.workspace.structures?.delete(cleanRel);
      this.store.deleteRawFile(`Structures/${cleanRel}`, 'generation');
      this.fallbackStructureUndo.push({ relPath: cleanRel, before: beforeClone, after: null });
    }
    this.callbacks?.onStatus(description);
  }

  private undoFallbackStructureChange(): boolean {
    const s = this.store as StructureCapableStore;
    if (typeof s.setStructure === 'function') {
      return this.store.undo();
    }
    const last = this.fallbackStructureUndo.pop();
    if (!last) return this.store.undo();
    if (last.before === null) {
      s.entities.structures?.delete(last.relPath);
      s.workspace.structures?.delete(last.relPath);
      this.store.deleteRawFile(`Structures/${last.relPath}`, 'generation');
    } else {
      const restored = JSON.parse(JSON.stringify(last.before)) as Record<string, unknown>;
      s.entities.structures?.set(last.relPath, restored);
      s.workspace.structures?.set(last.relPath, restored);
      const encoded = new TextEncoder().encode(JSON.stringify(restored, null, 2));
      this.store.setRawFile(`Structures/${last.relPath}`, encoded, {
        notifyKind: 'generation',
        markDirty: true,
      });
    }
    return true;
  }

  private renderStructuresHtml(): string {
    const sMap = this.collectStructuresMap();
    const allPaths = Array.from(sMap.keys()).sort();

    // Group counts
    const groupCounts = new Map<string, number>();
    for (const p of allPaths) {
      const g = structureGroupFromPath(p);
      groupCounts.set(g, (groupCounts.get(g) ?? 0) + 1);
    }
    const groups = Array.from(groupCounts.keys()).sort();
    if (this.structureGroupFilter !== '__all__' && !groupCounts.has(this.structureGroupFilter)) {
      this.structureGroupFilter = '__all__';
    }

    const q = this.structureSearch.trim().toLowerCase();
    const filteredPaths = allPaths.filter((p) => {
      if (this.structureGroupFilter !== '__all__' && structureGroupFromPath(p) !== this.structureGroupFilter) {
        return false;
      }
      if (!q) return true;
      if (p.toLowerCase().includes(q)) return true;
      const rec = sMap.get(p);
      const idStr = typeof rec?.Id === 'string' ? rec.Id.toLowerCase() : '';
      return idStr.includes(q);
    });

    if (!this.selectedStructurePath || !sMap.has(this.selectedStructurePath)) {
      // Prefer a piece with voxels first so the 3D viewport shows a structure immediately
      const firstPiece = filteredPaths.find((p) => {
        const rec = sMap.get(p);
        return Boolean(rec && 'Blocks' in rec);
      });
      this.selectedStructurePath = firstPiece ?? filteredPaths[0] ?? allPaths[0] ?? null;
      this.structureYSlice = null;
    }

    const activeRaw = this.selectedStructurePath ? sMap.get(this.selectedStructurePath) : undefined;
    const parsedEntry: ParsedStructureEntry | null =
      this.selectedStructurePath && activeRaw
        ? parseStructureEntry(this.selectedStructurePath, activeRaw)
        : null;

    const listRowsHtml =
      filteredPaths.length === 0
        ? `<div style="padding:14px 10px;text-align:center;color:var(--dim);font-size:11px;">
            ${allPaths.length === 0 ? 'No Structures/*.json in workspace yet. Click + Piece or + Pool above to create one.' : 'No structures match current filter.'}
          </div>`
        : filteredPaths
            .map((relPath) => {
              const rec = sMap.get(relPath)!;
              const entry = parseStructureEntry(relPath, rec);
              const isSel = relPath === this.selectedStructurePath;
              const badge =
                entry.kind === 'pool'
                  ? `<span class="badge" style="font-size:9.5px;color:#8cc8ff;border-color:rgba(110,165,224,0.35);">POOL · ${escapeHtml(entry.pieces.length)}</span>`
                  : `<span class="badge mono" style="font-size:9.5px;">${escapeHtml(entry.size[0])}×${escapeHtml(entry.size[1])}×${escapeHtml(entry.size[2])}</span>`;
              return `<div class="dcc-outliner-row gen-str-row ${isSel ? 'sel' : ''}" data-str-path="${escapeHtml(relPath)}" style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 8px;cursor:pointer;">
                <div style="min-width:0;flex:1;">
                  <div style="font-size:11.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text);">${escapeHtml(entry.id)}</div>
                  <div class="mono" style="font-size:10px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(relPath)}</div>
                </div>
                ${badge}
              </div>`;
            })
            .join('');

    return `
      <div id="gen-structures-root" style="display:grid;grid-template-columns:280px minmax(260px, 1fr) 360px;width:100%;height:100%;min-height:0;background:var(--bg);">
        <!-- LEFT PANE: Structure Groups & Outliner -->
        <aside class="dcc-pane" style="border-right:1px solid var(--line);display:flex;flex-direction:column;min-height:0;background:var(--panel);">
          <div class="dcc-pane-hdr" style="gap:4px;flex-wrap:wrap;">
            <span>Structures <small class="mono" style="color:var(--dim);font-weight:400;">(${escapeHtml(filteredPaths.length)}/${escapeHtml(allPaths.length)})</small></span>
            <div style="display:flex;gap:3px;">
              <button type="button" id="gen-str-new-piece" class="dcc-icon-btn" title="Create new Structure Piece JSON">${iconSvg('plus', 11)} <span>Piece</span></button>
              <button type="button" id="gen-str-new-pool" class="dcc-icon-btn" title="Create new Structure Pool JSON">${iconSvg('plus', 11)} <span>Pool</span></button>
              <button type="button" id="gen-str-undo-btn" class="dcc-icon-btn" title="Undo structure edit">${iconSvg('undo', 11)}</button>
              <button type="button" id="gen-str-del-btn" class="dcc-icon-btn btn-danger" title="Delete selected structure file">${iconSvg('trash', 11)}</button>
            </div>
          </div>
          <div style="padding:6px 8px;border-bottom:1px solid var(--line);display:flex;flex-direction:column;gap:5px;background:var(--panel2);">
            <select id="gen-str-group-filter" style="width:100%;font-size:11px;">
              <option value="__all__" ${this.structureGroupFilter === '__all__' ? 'selected' : ''}>All Groups (${escapeHtml(allPaths.length)})</option>
              ${groups
                .map(
                  (g) =>
                    `<option value="${escapeHtml(g)}" ${g === this.structureGroupFilter ? 'selected' : ''}>${escapeHtml(g)} (${groupCounts.get(g) ?? 0})</option>`,
                )
                .join('')}
            </select>
            <input type="text" id="gen-str-search" value="${escapeHtml(this.structureSearch)}" placeholder="Filter piece or pool ID..." style="width:100%;font-size:11px;" />
          </div>
          <div id="gen-str-list" class="dcc-outliner" style="flex:1;overflow-y:auto;min-height:0;">
            ${listRowsHtml}
          </div>
        </aside>

        <!-- CENTER PANE: Interactive 3D Piece Viewport or Pool Overview -->
        <section class="dcc-pane" style="display:flex;flex-direction:column;min-height:0;background:var(--bg);">
          ${this.renderStructureCenterHtml(parsedEntry, sMap)}
        </section>

        <!-- RIGHT PANE: Structured DCC Inspector -->
        <aside class="dcc-pane" style="border-left:1px solid var(--line);overflow-y:auto;min-height:0;background:var(--panel);">
          ${this.renderStructureInspectorHtml(parsedEntry)}
        </aside>
      </div>
    `;
  }

  private renderStructureCenterHtml(
    entry: ParsedStructureEntry | null,
    sMap: Map<string, Record<string, unknown>>,
  ): string {
    if (!entry) {
      return `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--dim);font-size:12px;">Select or create a Structure Piece or Pool to inspect.</div>`;
    }

    if (entry.kind === 'pool') {
      const totalWeight = entry.pieces.reduce((acc, p) => acc + Math.max(0, p.Weight ?? 1), 0) || 1;
      return `
        <div class="dcc-pane-hdr" style="background:var(--panel);">
          <div style="display:flex;align-items:center;gap:6px;">
            ${iconSvg('sliders', 13)}
            <strong>Pool: ${escapeHtml(entry.id)}</strong>
            <code style="font-size:10.5px;color:var(--dim);">Structures/${escapeHtml(entry.relPath)}</code>
          </div>
          <span class="badge">${escapeHtml(entry.pieces.length)} weighted entries</span>
        </div>
        <div style="padding:14px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;">
          <div style="padding:10px 12px;background:var(--panel);border:1px solid var(--line2);border-radius:6px;font-size:11.5px;">
            <div><strong>Fallback Piece:</strong> <code>${escapeHtml(entry.fallback || '(none)')}</code></div>
            <div style="color:var(--dim);margin-top:4px;">Procedural connector slots referencing <code>${escapeHtml(entry.id)}</code> roll from the weighted table below.</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${entry.pieces
              .map((p) => {
                const w = Math.max(0, p.Weight ?? 1);
                const pct = ((w / totalWeight) * 100).toFixed(1);
                const targetRel = p.Structure
                  ? Array.from(sMap.keys()).find((k) => k.endsWith(`/${p.Structure}.json`) || k === `${p.Structure}.json`)
                  : undefined;
                return `<div style="padding:8px 10px;background:var(--panel);border:1px solid var(--line2);border-radius:6px;display:flex;align-items:center;gap:10px;">
                  <div style="flex:1;min-width:0;">
                    <div style="display:flex;align-items:center;gap:6px;">
                      <code style="font-weight:600;color:var(--text);">${escapeHtml(p.Structure || '(empty / cap stop)')}</code>
                      ${p.MaxPerLayout !== undefined ? `<span class="badge">max ${escapeHtml(p.MaxPerLayout)}</span>` : ''}
                    </div>
                    <div style="margin-top:5px;height:5px;background:var(--bg);border-radius:2px;overflow:hidden;">
                      <div style="height:100%;width:${pct}%;background:var(--accent);"></div>
                    </div>
                  </div>
                  <span class="mono" style="font-size:11px;color:var(--accent);font-weight:600;">w:${w} (${pct}%)</span>
                  ${
                    targetRel
                      ? `<button type="button" class="dcc-icon-btn gen-str-jump-btn" data-jump-path="${escapeHtml(targetRel)}" style="font-size:10.5px;padding:2px 7px;">Inspect</button>`
                      : ''
                  }
                </div>`;
              })
              .join('')}
          </div>
        </div>
      `;
    }

    const [sx, sy, sz] = entry.size;
    const maxSlice = Math.max(0, sy - 1);
    const curSlice =
      this.structureYSlice !== null ? Math.min(maxSlice, Math.max(0, this.structureYSlice)) : maxSlice;
    const issues = validateStructureEntry(entry);

    return `
      <div class="dcc-pane-hdr" style="background:var(--panel);flex-wrap:wrap;gap:6px;">
        <div style="display:flex;align-items:center;gap:6px;min-width:0;">
          ${iconSvg('cube', 13)}
          <strong style="font-size:11.5px;">${escapeHtml(entry.id)}</strong>
          <span class="badge mono">${sx}×${sy}×${sz}</span>
          <span class="badge ${issues.length ? 'warn' : 'ok'}" id="gen-str-valid-badge">${issues.length ? `${issues.length} issue${issues.length === 1 ? '' : 's'}` : 'Valid RLE'}</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;">
          <label style="display:inline-flex;align-items:center;gap:3px;color:var(--dim);cursor:pointer;">
            <input type="checkbox" id="gen-str-chk-bounds" ${this.structureOpts.showBounds ? 'checked' : ''} /> Bounds
          </label>
          <label style="display:inline-flex;align-items:center;gap:3px;color:var(--dim);cursor:pointer;">
            <input type="checkbox" id="gen-str-chk-anchor" ${this.structureOpts.showAnchor ? 'checked' : ''} /> Anchor
          </label>
          <label style="display:inline-flex;align-items:center;gap:3px;color:var(--dim);cursor:pointer;">
            <input type="checkbox" id="gen-str-chk-slots" ${this.structureOpts.showSlots ? 'checked' : ''} /> Slots (${escapeHtml(entry.slots.length)})
          </label>
          <label style="display:inline-flex;align-items:center;gap:3px;color:var(--dim);cursor:pointer;">
            <input type="checkbox" id="gen-str-chk-wire" ${this.structureOpts.wireframe ? 'checked' : ''} /> Wire
          </label>
          <button type="button" id="gen-str-reset-cam" class="dcc-icon-btn" style="padding:1px 7px;font-size:10.5px;">Reset View</button>
        </div>
      </div>
      <div id="gen-str-preview-mount" style="flex:1;min-height:220px;position:relative;overflow:hidden;background:var(--bg);"></div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:5px 10px;background:var(--panel);border-top:1px solid var(--line);font-size:11px;">
        <label style="display:inline-flex;align-items:center;gap:6px;flex:1;max-width:300px;color:var(--dim);">
          <span>Y Cutaway</span>
          <input type="range" id="gen-str-yslice" min="0" max="${maxSlice}" value="${curSlice}" style="flex:1;" />
          <code id="gen-str-yslice-val" style="color:var(--text);">${curSlice + 1}/${sy}</code>
        </label>
        <span class="mono" style="font-size:10.5px;color:var(--dim);">
          Palette: ${escapeHtml(entry.palette.length)} · Slots: ${escapeHtml(entry.slots.length)}${entry.underlay ? ` · Underlay: ${escapeHtml(entry.underlay)}` : ''}
        </span>
      </div>
    `;
  }

  private renderStructureInspectorHtml(entry: ParsedStructureEntry | null): string {
    if (!entry) {
      return `<div class="dcc-pane-hdr"><span>Structure Inspector</span></div>
              <div style="padding:18px;color:var(--dim);font-size:11.5px;text-align:center;">No structure selected.</div>`;
    }

    const issues = validateStructureEntry(entry);
    const issuesBanner =
      issues.length > 0
        ? `<div style="margin:8px;padding:6px 8px;background:#261e12;border:1px solid #5c451e;border-radius:4px;font-size:11px;color:var(--warn);">
            ${issues.map((m) => `<div>${escapeHtml(m)}</div>`).join('')}
          </div>`
        : '';

    if (entry.kind === 'pool') {
      return `
        <div class="dcc-pane-hdr">
          <span>Pool Inspector</span>
          <code style="font-size:10px;color:var(--dim);">${escapeHtml(entry.relPath)}</code>
        </div>
        ${issuesBanner}
        <div class="dcc-sec-hdr"><span>Pool Properties</span><span class="chev">▾</span></div>
        <div class="dcc-sec-body dcc-prop-grid" data-help-type="StructurePoolJSON">
          <div class="dcc-prop-row" data-help-field="Fallback">
            <span class="dcc-prop-label">Fallback Piece</span>
            <div class="dcc-prop-val">
              <input type="text" id="gen-str-pool-fallback" value="${escapeHtml(entry.fallback ?? '')}" placeholder="e.g. outpost_cap" />
            </div>
          </div>
        </div>
        <div class="dcc-sec-hdr" style="justify-content:space-between;">
          <span>Weighted Pieces (${escapeHtml(entry.pieces.length)})</span>
          <button type="button" id="gen-str-add-pool-piece" class="dcc-icon-btn" style="padding:1px 6px;font-size:10px;">+ Add</button>
        </div>
        <div class="dcc-sec-body" data-help-type="StructurePoolPieceJSON" style="padding:6px 8px;display:flex;flex-direction:column;gap:6px;">
          ${entry.pieces
            .map(
              (p, idx) => `
            <div style="padding:6px;background:var(--bg);border:1px solid var(--line2);border-radius:4px;display:grid;grid-template-columns:1fr 64px 64px auto;gap:5px;align-items:center;">
              <input type="text" data-str-pool-piece="${idx}" value="${escapeHtml(p.Structure)}" placeholder="(empty stop)" title="Piece ID (blank = empty terminator)" style="font-size:11px;" />
              <input type="number" min="1" step="1" data-str-pool-weight="${idx}" value="${escapeHtml(p.Weight ?? 1)}" title="Selection weight" style="font-size:11px;" />
              <input type="number" min="1" step="1" data-str-pool-max="${idx}" value="${escapeHtml(p.MaxPerLayout ?? '')}" placeholder="max" title="Optional MaxPerLayout" style="font-size:11px;" />
              <button type="button" class="dcc-icon-btn btn-danger" data-str-pool-del="${idx}" title="Remove entry" style="padding:1px 5px;">&times;</button>
            </div>`,
            )
            .join('')}
        </div>
      `;
    }

    const [sx, sy, sz] = entry.size;
    const [ax, ay, az] = entry.anchor ?? [0, 0, 0];

    return `
      <div class="dcc-pane-hdr">
        <span>Piece Inspector</span>
        <code style="font-size:10px;color:var(--dim);">${escapeHtml(entry.relPath)}</code>
      </div>
      ${issuesBanner}
      <div class="dcc-sec-hdr"><span>Dimensions &amp; Placement</span><span class="chev">▾</span></div>
      <div class="dcc-sec-body dcc-prop-grid" data-help-type="StructureJSON">
        <div class="dcc-prop-row" data-help-field="Id">
          <span class="dcc-prop-label">Id</span>
          <div class="dcc-prop-val">
            <input type="text" id="gen-str-id" value="${escapeHtml(entry.id)}" />
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="Size">
          <span class="dcc-prop-label">Size [X, Y, Z]</span>
          <div class="dcc-prop-val" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">
            <input type="number" min="1" max="128" id="gen-str-sx" value="${sx}" />
            <input type="number" min="1" max="128" id="gen-str-sy" value="${sy}" />
            <input type="number" min="1" max="128" id="gen-str-sz" value="${sz}" />
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="Anchor">
          <span class="dcc-prop-label">
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" id="gen-str-has-anchor" ${entry.anchor ? 'checked' : ''} /> Anchor
            </label>
          </span>
          <div class="dcc-prop-val" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">
            <input type="number" id="gen-str-ax" value="${ax}" ${entry.anchor ? '' : 'disabled'} />
            <input type="number" id="gen-str-ay" value="${ay}" ${entry.anchor ? '' : 'disabled'} />
            <input type="number" id="gen-str-az" value="${az}" ${entry.anchor ? '' : 'disabled'} />
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="Underlay">
          <span class="dcc-prop-label">Underlay Block</span>
          <div class="dcc-prop-val">
            <input type="text" id="gen-str-underlay" value="${escapeHtml(entry.underlay ?? '')}" placeholder="optional e.g. concrete" />
          </div>
        </div>
      </div>

      <div class="dcc-sec-hdr" style="justify-content:space-between;">
        <span>Palette (${escapeHtml(entry.palette.length)})</span>
        <button type="button" id="gen-str-add-pal" class="dcc-icon-btn" style="padding:1px 6px;font-size:10px;">+ Block</button>
      </div>
      <div class="dcc-sec-body" data-help-type="StructurePaletteJSON" style="padding:6px 8px;display:flex;flex-direction:column;gap:5px;max-height:240px;overflow-y:auto;">
        ${entry.palette
          .map((pe, idx) => {
            const [r, g, b] = colorForPaletteBlock(pe.Block, idx);
            const swStyle = pe.Block.toLowerCase() === 'air' ? 'background:transparent;border:1px dashed var(--line2);' : `background:rgb(${r},${g},${b});border:1px solid var(--line2);`;
            return `<div style="padding:5px 6px;background:var(--bg);border:1px solid var(--line2);border-radius:4px;display:flex;flex-direction:column;gap:4px;">
              <div style="display:flex;align-items:center;gap:5px;">
                <code style="font-size:10px;color:var(--dim);min-width:18px;">#${idx}</code>
                <span style="width:11px;height:11px;border-radius:2px;flex:none;${swStyle}"></span>
                <input type="text" data-str-pal-block="${idx}" value="${escapeHtml(pe.Block)}" placeholder="block_id" style="flex:1;font-size:11px;" />
                <button type="button" class="dcc-icon-btn btn-danger" data-str-pal-del="${idx}" title="Remove palette entry" style="padding:0 5px;min-height:18px;">&times;</button>
              </div>
              <div style="display:grid;grid-template-columns:64px 1fr 74px;gap:4px;">
                <input type="number" min="1" max="100" data-str-pal-chance="${idx}" value="${escapeHtml(pe.Chance ?? '')}" placeholder="Chance%" title="Chance (1-100)" style="font-size:10.5px;" />
                <input type="text" data-str-pal-otherwise="${idx}" value="${escapeHtml(String(pe.Otherwise ?? ''))}" placeholder="Otherwise" title="Fallback block when Chance roll misses" style="font-size:10.5px;" />
                <input type="text" data-str-pal-dir="${idx}" value="${escapeHtml(String(pe.Direction ?? ''))}" placeholder="Dir" title="Direction (Up/Down/Left/Right/Forward/Back)" style="font-size:10.5px;" />
              </div>
            </div>`;
          })
          .join('')}
      </div>

      <div class="dcc-sec-hdr" style="justify-content:space-between;">
        <span>Connector Slots (${escapeHtml(entry.slots.length)})</span>
        <button type="button" id="gen-str-add-slot" class="dcc-icon-btn" style="padding:1px 6px;font-size:10px;">+ Slot</button>
      </div>
      <div class="dcc-sec-body" data-help-type="StructureSlotJSON" style="padding:6px 8px;display:flex;flex-direction:column;gap:5px;">
        ${
          entry.slots.length === 0
            ? `<div style="color:var(--dim);font-size:11px;">No child connector slots on this piece.</div>`
            : entry.slots
                .map(
                  (sl, idx) => `
              <div style="padding:6px;background:var(--bg);border:1px solid var(--line2);border-radius:4px;display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;align-items:center;gap:5px;">
                  <input type="text" data-str-slot-pool="${idx}" value="${escapeHtml(sl.Pool)}" placeholder="Target Pool ID" style="flex:1;font-size:11px;" />
                  <input type="number" min="0" max="3" step="1" data-str-slot-turn="${idx}" value="${escapeHtml(sl.Turn ?? 0)}" title="90-degree Turn (0..3)" style="width:52px;font-size:11px;" />
                  <button type="button" class="dcc-icon-btn btn-danger" data-str-slot-del="${idx}" title="Remove slot" style="padding:0 5px;min-height:18px;">&times;</button>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">
                  <input type="number" data-str-slot-px="${idx}" value="${escapeHtml(sl.Position[0])}" title="Position X" style="font-size:10.5px;" />
                  <input type="number" data-str-slot-py="${idx}" value="${escapeHtml(sl.Position[1])}" title="Position Y" style="font-size:10.5px;" />
                  <input type="number" data-str-slot-pz="${idx}" value="${escapeHtml(sl.Position[2])}" title="Position Z" style="font-size:10.5px;" />
                </div>
              </div>`,
                )
                .join('')
        }
      </div>
    `;
  }

  private mountStructurePreview(): void {
    const mountEl = this.container.querySelector('#gen-str-preview-mount') as HTMLElement | null;
    if (!mountEl || !this.selectedStructurePath) return;
    const raw = this.collectStructuresMap().get(this.selectedStructurePath);
    if (!raw) return;
    const entry = parseStructureEntry(this.selectedStructurePath, raw);
    if (entry.kind !== 'piece') return;

    if (this.structurePreview?.isDisposed) {
      this.structurePreview = null;
    }
    if (!this.structurePreview) {
      this.structurePreview = new StructurePreview(mountEl, {
        ...this.structureOpts,
        ...(this.structureYSlice !== null ? { maxY: this.structureYSlice } : {}),
      });
    } else {
      this.structurePreview.attachTo(mountEl);
      this.structurePreview.setOptions({
        ...this.structureOpts,
        maxY: this.structureYSlice ?? undefined,
      });
    }
    this.structurePreview.setPiece(entry);
  }

  private mountStructuresTab(): void {
    this.mountStructurePreview();

    const groupSel = this.container.querySelector('#gen-str-group-filter') as HTMLSelectElement | null;
    groupSel?.addEventListener('change', () => {
      this.structureGroupFilter = groupSel.value;
      this.render();
    });

    const searchIn = this.container.querySelector('#gen-str-search') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.structureSearch = searchIn.value;
      this.render();
      const refocused = this.container.querySelector('#gen-str-search') as HTMLInputElement | null;
      refocused?.focus?.();
    });

    this.container.querySelectorAll<HTMLElement>('.gen-str-row').forEach((row) => {
      row.addEventListener('click', () => {
        const path = row.dataset.strPath;
        if (path && path !== this.selectedStructurePath) {
          this.selectedStructurePath = path;
          this.structureYSlice = null;
          this.render();
        }
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.gen-str-jump-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.jumpPath;
        if (target) {
          this.structureGroupFilter = '__all__';
          this.selectedStructurePath = target;
          this.structureYSlice = null;
          this.render();
        }
      });
    });

    const listActions = this.entryActions();
    this.container.querySelector('#gen-str-new-piece')?.addEventListener('click', () => listActions.new?.run());

    this.container.querySelector('#gen-str-new-pool')?.addEventListener('click', () => {
      const sMap = this.collectStructuresMap();
      let idx = 1;
      let id = 'custom_pool';
      while (sMap.has(`Pools/${id}.json`)) {
        idx++;
        id = `custom_pool_${idx}`;
      }
      const created = createBlankStructurePool(id);
      this.structureGroupFilter = '__all__';
      this.selectedStructurePath = created.relPath;
      this.commitStructureRecord(created.relPath, serializeStructureEntry(created), `Created structure pool ${created.relPath}`);
      this.render();
    });

    this.container.querySelector('#gen-str-undo-btn')?.addEventListener('click', () => {
      if (this.undoFallbackStructureChange()) {
        this.callbacks?.onStatus('Undid structure edit');
        this.render();
      }
    });

    this.container.querySelector('#gen-str-del-btn')?.addEventListener('click', () => listActions.delete?.run());

    // 3D Viewport Toolbar Controls
    const bindChk = (sel: string, key: keyof typeof this.structureOpts) => {
      const el = this.container.querySelector(sel) as HTMLInputElement | null;
      el?.addEventListener('change', () => {
        this.structureOpts[key] = el.checked;
        this.structurePreview?.setOptions({ [key]: el.checked });
      });
    };
    bindChk('#gen-str-chk-bounds', 'showBounds');
    bindChk('#gen-str-chk-anchor', 'showAnchor');
    bindChk('#gen-str-chk-slots', 'showSlots');
    bindChk('#gen-str-chk-wire', 'wireframe');

    this.container.querySelector('#gen-str-reset-cam')?.addEventListener('click', () => {
      this.structurePreview?.resetCamera();
    });

    const ySlice = this.container.querySelector('#gen-str-yslice') as HTMLInputElement | null;
    ySlice?.addEventListener('input', () => {
      const val = Math.max(0, parseInt(ySlice.value, 10) || 0);
      this.structureYSlice = val;
      const lbl = this.container.querySelector('#gen-str-yslice-val');
      const maxVal = parseInt(ySlice.max || '0', 10) + 1;
      if (lbl) lbl.textContent = `${val + 1}/${maxVal}`;
      this.structurePreview?.setOptions({ maxY: val });
    });

    // Right Inspector Controls
    if (!this.selectedStructurePath) return;
    const activeRaw = this.collectStructuresMap().get(this.selectedStructurePath);
    if (!activeRaw) return;
    const entry = parseStructureEntry(this.selectedStructurePath, activeRaw);

    if (entry.kind === 'pool') {
      const savePool = (mutator: (p: StructurePoolData) => void, desc: string, rerender = false) => {
        const freshRaw = this.collectStructuresMap().get(entry.relPath);
        if (!freshRaw) return;
        const fresh = parseStructureEntry(entry.relPath, freshRaw);
        if (fresh.kind !== 'pool') return;
        mutator(fresh);
        this.commitStructureRecord(fresh.relPath, serializeStructureEntry(fresh), desc);
        if (rerender) this.render();
      };

      const fbIn = this.container.querySelector('#gen-str-pool-fallback') as HTMLInputElement | null;
      fbIn?.addEventListener('change', () => {
        savePool((p) => {
          p.fallback = fbIn.value.trim();
        }, 'Updated pool Fallback', true);
      });

      this.container.querySelector('#gen-str-add-pool-piece')?.addEventListener('click', () => {
        savePool((p) => {
          p.pieces.push({ Structure: 'outpost_cap', Weight: 1 });
        }, 'Added weighted pool piece', true);
      });

      this.container.querySelectorAll<HTMLInputElement>('[data-str-pool-piece]').forEach((inp) => {
        inp.addEventListener('change', () => {
          const idx = Number(inp.dataset.strPoolPiece);
          savePool((p) => {
            if (p.pieces[idx]) p.pieces[idx]!.Structure = inp.value.trim();
          }, 'Updated pool piece Structure', true);
        });
      });

      this.container.querySelectorAll<HTMLInputElement>('[data-str-pool-weight]').forEach((inp) => {
        inp.addEventListener('change', () => {
          const idx = Number(inp.dataset.strPoolWeight);
          savePool((p) => {
            if (p.pieces[idx]) p.pieces[idx]!.Weight = Math.max(1, parseInt(inp.value, 10) || 1);
          }, 'Updated pool piece Weight', true);
        });
      });

      this.container.querySelectorAll<HTMLInputElement>('[data-str-pool-max]').forEach((inp) => {
        inp.addEventListener('change', () => {
          const idx = Number(inp.dataset.strPoolMax);
          savePool((p) => {
            const target = p.pieces[idx];
            if (!target) return;
            const trimmed = inp.value.trim();
            if (!trimmed) delete target.MaxPerLayout;
            else target.MaxPerLayout = Math.max(1, parseInt(trimmed, 10) || 1);
          }, 'Updated pool piece MaxPerLayout', true);
        });
      });

      this.container.querySelectorAll<HTMLButtonElement>('[data-str-pool-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.strPoolDel);
          savePool((p) => {
            p.pieces.splice(idx, 1);
          }, 'Removed pool entry', true);
        });
      });
      return;
    }

    // Piece Inspector bindings
    const savePiece = (mutator: (p: StructurePieceData) => void, desc: string, rerender = true) => {
      const freshRaw = this.collectStructuresMap().get(entry.relPath);
      if (!freshRaw) return;
      const fresh = parseStructureEntry(entry.relPath, freshRaw);
      if (fresh.kind !== 'piece') return;
      mutator(fresh);
      this.commitStructureRecord(fresh.relPath, serializeStructureEntry(fresh), desc);
      if (rerender) this.render();
      else this.mountStructurePreview();
    };

    const idIn = this.container.querySelector('#gen-str-id') as HTMLInputElement | null;
    idIn?.addEventListener('change', () => {
      const v = idIn.value.trim();
      if (v) savePiece((p) => { p.id = v; }, 'Updated structure Id');
    });

    const bindSizeInputs = () => {
      const sxIn = this.container.querySelector('#gen-str-sx') as HTMLInputElement | null;
      const syIn = this.container.querySelector('#gen-str-sy') as HTMLInputElement | null;
      const szIn = this.container.querySelector('#gen-str-sz') as HTMLInputElement | null;
      const onSizeChange = () => {
        const nx = Math.max(1, Math.min(128, parseInt(sxIn?.value || '1', 10) || 1));
        const ny = Math.max(1, Math.min(128, parseInt(syIn?.value || '1', 10) || 1));
        const nz = Math.max(1, Math.min(128, parseInt(szIn?.value || '1', 10) || 1));
        savePiece((p) => {
          const airIdx = Math.max(0, p.palette.findIndex((pe) => pe.Block.toLowerCase() === 'air'));
          p.blocksRle = resizeStructureBlocksRle(p.blocksRle, p.size, [nx, ny, nz], airIdx);
          p.size = [nx, ny, nz];
          this.structureYSlice = null;
        }, `Resized structure to ${nx}x${ny}x${nz}`);
      };
      sxIn?.addEventListener('change', onSizeChange);
      syIn?.addEventListener('change', onSizeChange);
      szIn?.addEventListener('change', onSizeChange);
    };
    bindSizeInputs();

    const hasAnchorChk = this.container.querySelector('#gen-str-has-anchor') as HTMLInputElement | null;
    hasAnchorChk?.addEventListener('change', () => {
      savePiece((p) => {
        p.anchor = hasAnchorChk.checked ? [0, 0, 0] : undefined;
      }, 'Toggled structure Anchor');
    });

    const axIn = this.container.querySelector('#gen-str-ax') as HTMLInputElement | null;
    const ayIn = this.container.querySelector('#gen-str-ay') as HTMLInputElement | null;
    const azIn = this.container.querySelector('#gen-str-az') as HTMLInputElement | null;
    const onAnchorChange = () => {
      const nax = parseInt(axIn?.value || '0', 10) || 0;
      const nay = parseInt(ayIn?.value || '0', 10) || 0;
      const naz = parseInt(azIn?.value || '0', 10) || 0;
      savePiece((p) => {
        p.anchor = [nax, nay, naz];
      }, 'Updated structure Anchor');
    };
    axIn?.addEventListener('change', onAnchorChange);
    ayIn?.addEventListener('change', onAnchorChange);
    azIn?.addEventListener('change', onAnchorChange);

    const underlayIn = this.container.querySelector('#gen-str-underlay') as HTMLInputElement | null;
    underlayIn?.addEventListener('change', () => {
      savePiece((p) => {
        const trimmed = underlayIn.value.trim();
        p.underlay = trimmed || undefined;
      }, 'Updated structure Underlay');
    });

    this.container.querySelector('#gen-str-add-pal')?.addEventListener('click', () => {
      savePiece((p) => {
        p.palette.push({ Block: 'iron_block_light' });
      }, 'Added palette block');
    });

    this.container.querySelectorAll<HTMLInputElement>('[data-str-pal-block]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.strPalBlock);
        savePiece((p) => {
          if (p.palette[idx]) p.palette[idx]!.Block = inp.value.trim() || 'air';
        }, 'Updated palette Block');
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('[data-str-pal-chance]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.strPalChance);
        savePiece((p) => {
          const pe = p.palette[idx];
          if (!pe) return;
          const v = inp.value.trim();
          if (!v) delete pe.Chance;
          else pe.Chance = Math.max(1, Math.min(100, parseInt(v, 10) || 100));
        }, 'Updated palette Chance');
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('[data-str-pal-otherwise]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.strPalOtherwise);
        savePiece((p) => {
          const pe = p.palette[idx];
          if (!pe) return;
          const v = inp.value.trim();
          if (!v) delete pe.Otherwise;
          else pe.Otherwise = v;
        }, 'Updated palette Otherwise');
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('[data-str-pal-dir]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.strPalDir);
        savePiece((p) => {
          const pe = p.palette[idx];
          if (!pe) return;
          const v = inp.value.trim();
          if (!v) delete pe.Direction;
          else pe.Direction = v;
        }, 'Updated palette Direction');
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-str-pal-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.strPalDel);
        savePiece((p) => {
          if (p.palette.length <= 1) return;
          p.palette.splice(idx, 1);
        }, 'Removed palette entry');
      });
    });

    this.container.querySelector('#gen-str-add-slot')?.addEventListener('click', () => {
      savePiece((p) => {
        p.slots.push({ Position: [p.size[0], 0, 0], Pool: 'outpost_wings', Turn: 0 });
      }, 'Added structure connector slot');
    });

    this.container.querySelectorAll<HTMLInputElement>('[data-str-slot-pool]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.strSlotPool);
        savePiece((p) => {
          if (p.slots[idx]) p.slots[idx]!.Pool = inp.value.trim();
        }, 'Updated slot Pool');
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('[data-str-slot-turn]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.strSlotTurn);
        savePiece((p) => {
          if (p.slots[idx]) p.slots[idx]!.Turn = ((parseInt(inp.value, 10) || 0) % 4 + 4) % 4;
        }, 'Updated slot Turn');
      });
    });

    const bindSlotAxis = (attr: string, key: 'strSlotPx' | 'strSlotPy' | 'strSlotPz', axisIdx: 0 | 1 | 2) => {
      this.container.querySelectorAll<HTMLInputElement>(`[${attr}]`).forEach((inp) => {
        inp.addEventListener('change', () => {
          const idx = Number(inp.dataset[key]);
          savePiece((p) => {
            if (p.slots[idx]) {
              const pos: [number, number, number] = [...p.slots[idx]!.Position];
              pos[axisIdx] = parseInt(inp.value, 10) || 0;
              p.slots[idx]!.Position = pos;
            }
          }, 'Updated slot Position');
        });
      });
    };
    bindSlotAxis('data-str-slot-px', 'strSlotPx', 0);
    bindSlotAxis('data-str-slot-py', 'strSlotPy', 1);
    bindSlotAxis('data-str-slot-pz', 'strSlotPz', 2);

    this.container.querySelectorAll<HTMLButtonElement>('[data-str-slot-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.strSlotDel);
        savePiece((p) => {
          p.slots.splice(idx, 1);
        }, 'Removed structure connector slot');
      });
    });
  }

  unmount(): void {
    this.destroyed = true;
    this.renderedDomKey = null;
    this.cancelPendingRegen();
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.asteroidPreview) {
      this.asteroidPreview.destroy();
      this.asteroidPreview = null;
    }
    if (this.structurePreview) {
      this.structurePreview.destroy();
      this.structurePreview = null;
    }
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    this.container.innerHTML = '';
  }

  destroy(): void {
    this.unmount();
  }
}
