import { StudioStore } from '../studio-store';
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
import { BIOME_MAP_RESOLUTION, SECTOR_SIZE, buildPlanGenerator, planSector, type PlanGenerator, type SectorPlan } from '../../core/biome-map';

export type GenerationSubTab = 'asteroids' | 'biome_map' | 'biomes' | 'generator_settings';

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
  private asteroidPreview: AsteroidPreview | null = null;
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
    ].join('|');
  }

  /** Fast revision-checked revisit path (<2 ms when unchanged; re-attaches AsteroidPreview on next frame if disposed). */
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

    this.container.innerHTML = `
      <div class="generation-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);overflow:hidden;">
        <!-- Top Toolbar & Subtabs -->
        <div class="gen-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:11px;font-weight:700;color:var(--text);text-transform:uppercase;letter-spacing:0.05em;">World Generation</span>
            <!-- Subtab Switcher -->
            <div style="display:flex;gap:4px;">
              <button type="button" id="gen-tab-asteroids" class="gen-tab-btn" style="padding:3px 10px;border:1px solid ${this.activeSubTab === 'asteroids' ? 'var(--accent)' : 'var(--line2)'};border-radius:2px;font-size:11px;cursor:pointer;font-weight:600;background:${this.activeSubTab === 'asteroids' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);">Asteroids</button>
              <button type="button" id="gen-tab-biome-map" class="gen-tab-btn" style="padding:3px 10px;border:1px solid ${this.activeSubTab === 'biome_map' ? 'var(--accent)' : 'var(--line2)'};border-radius:2px;font-size:11px;cursor:pointer;font-weight:600;background:${this.activeSubTab === 'biome_map' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);">Biome Map</button>
              <button type="button" id="gen-tab-biomes" class="gen-tab-btn" style="padding:3px 10px;border:1px solid ${this.activeSubTab === 'biomes' ? 'var(--accent)' : 'var(--line2)'};border-radius:2px;font-size:11px;cursor:pointer;font-weight:600;background:${this.activeSubTab === 'biomes' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);">Biomes</button>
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
    if (this.activeSubTab === 'asteroids') {
      this.mountAsteroidTab();
    } else if (this.activeSubTab === 'biome_map') {
      this.mountBiomeMapTab();
    } else if (this.activeSubTab === 'biomes') {
      this.mountBiomesTab();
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
            <button type="button" id="gen-ast-del-btn" class="btn-danger" style="padding:3px 6px;font-size:10px;">✕</button>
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
              <input type="number" id="gen-ast-seed-in" value="${this.currentSeed}" title="Asteroid seed: press Enter or Generate" style="width:78px;flex:none;" />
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
                <div class="dcc-prop-val"><input type="number" id="gen-ast-min-radius" min="2" max="256" value="${ast.MinRadius}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="MaxRadius">
                <label class="dcc-prop-label">Max Radius (2-256)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-max-radius" min="2" max="256" value="${ast.MaxRadius}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="DensityThreshold">
                <label class="dcc-prop-label">Density Threshold</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-density" min="0" max="255" value="${ast.DensityThreshold ?? 128}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="HollowCorePercent">
                <label class="dcc-prop-label">Hollow Core %</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-hollow" min="0" max="90" value="${ast.HollowCorePercent ?? 0}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="NoiseOctaves">
                <label class="dcc-prop-label">Noise Octaves (1-5)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-ast-octaves" min="1" max="5" value="${ast.NoiseOctaves ?? 3}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="NoiseScale">
                <label class="dcc-prop-label">Noise Scale</label>
                <div class="dcc-prop-val"><input type="number" step="0.01" id="gen-ast-scale" value="${ast.NoiseScale ?? 0.08}" /></div>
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
              <button type="button" id="gen-add-layer-btn" style="margin-left:auto;padding:1px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;font-weight:600;cursor:pointer;" onclick="event.stopPropagation();">+ Add Layer</button>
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
                    <input type="number" step="0.1" min="0.01" class="gen-layer-ratio" data-idx="${idx}" value="${l.Ratio}" style="width:50px;padding:3px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-family:var(--mono);" />
                  </div>
                  <button type="button" class="gen-del-layer-btn btn-danger" data-idx="${idx}" style="padding:2px 6px;font-size:10px;">✕</button>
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
                  <button type="button" class="gen-del-vein-btn btn-danger" data-vidx="${vIdx}" style="padding:1px 5px;font-size:10px;">✕</button>
                </div>
                <div class="dcc-prop-row" data-help-type="AsteroidVeinJSON" data-help-field="BlockId" style="padding:2px 0;">
                  <label class="dcc-prop-label">Block ID</label>
                  <div class="dcc-prop-val"><input type="text" class="gen-vein-block" data-vidx="${vIdx}" value="${escapeHtml(v.BlockId)}" style="font-family:var(--mono);" /></div>
                </div>
                <div class="dcc-prop-row" data-help-type="AsteroidVeinJSON" data-help-field="SpawnChance" style="padding:2px 0;">
                  <label class="dcc-prop-label">Spawn Chance</label>
                  <div class="dcc-prop-val"><input type="number" class="gen-vein-chance" data-vidx="${vIdx}" value="${v.SpawnChance}" /></div>
                </div>
                <div class="dcc-prop-row" data-help-type="AsteroidVeinJSON" data-help-field="MinVeinSize" style="padding:2px 0;">
                  <label class="dcc-prop-label">Size (Min-Max)</label>
                  <div class="dcc-prop-val" style="display:flex;gap:4px;">
                    <input type="number" class="gen-vein-minsize" data-vidx="${vIdx}" value="${v.MinVeinSize}" style="flex:1;" />
                    <input type="number" class="gen-vein-maxsize" data-vidx="${vIdx}" value="${v.MaxVeinSize}" style="flex:1;" />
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
            ${row('Sector index', `<div class="dcc-vec3" style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px;">${[0, 1, 2].map((a) => `<input type="number" step="1" id="gen-map-sector-${a}" value="${st.sector[a]}" title="Sector (x, y, z); one sector is 8192 blocks per side." />`).join('')}</div>`)}
            ${row('Old worlds', `<label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="gen-map-legacy" ${st.legacy ? 'checked' : ''} /> generator 1</label>`)}
            ${row('', `<button type="button" id="gen-map-build" style="width:100%;">Build</button>`)}
            ${row(`<span id="gen-map-slice-label">Height slice ${st.slice}</span>`, `<input type="range" id="gen-map-slice" min="0" max="127" step="1" value="${st.slice}" style="width:100%;" />`)}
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
            <span>Biomes (${allBiomes.length})</span>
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
                <div class="dcc-prop-val"><input type="number" id="gen-b-chance" min="0" max="255" value="${b.SpawnChance}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="DebugColor">
                <label class="dcc-prop-label">Debug Color</label>
                <div class="dcc-prop-val"><input type="color" id="gen-b-color" value="${typeof b.DebugColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.DebugColor) ? b.DebugColor : '#d9822b'}" style="width:100%;height:22px;padding:1px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;cursor:pointer;" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="MinDistanceFromCenter">
                <label class="dcc-prop-label">Min Distance (m)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-b-mindist" value="${b.MinDistanceFromCenter ?? 0}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="MaxDistanceFromCenter">
                <label class="dcc-prop-label">Max Distance (m)</label>
                <div class="dcc-prop-val"><input type="number" id="gen-b-maxdist" value="${b.MaxDistanceFromCenter ?? 5000}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="Density">
                <label class="dcc-prop-label">Asteroid Density</label>
                <div class="dcc-prop-val"><input type="number" step="0.1" id="gen-b-density" value="${b.Density ?? 1.0}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="OreMultiplier">
                <label class="dcc-prop-label">Ore Multiplier</label>
                <div class="dcc-prop-val"><input type="number" step="0.1" id="gen-b-oremult" value="${b.OreMultiplier ?? 1.0}" /></div>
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
              <div class="dcc-prop-val"><input type="number" id="gen-set-min" value="${gen.MinAsteroidsInSector}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="MaxAsteroidsInSector">
              <label class="dcc-prop-label">Max Asteroids / Sector</label>
              <div class="dcc-prop-val"><input type="number" id="gen-set-max" value="${gen.MaxAsteroidsInSector}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="RejectionSamples">
              <label class="dcc-prop-label">Rejection Samples</label>
              <div class="dcc-prop-val"><input type="number" id="gen-set-rejection" value="${gen.RejectionSamples}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="MinDistanceBetweenAsteroids">
              <label class="dcc-prop-label">Min Distance Between</label>
              <div class="dcc-prop-val"><input type="number" id="gen-set-mindist" value="${gen.MinDistanceBetweenAsteroids}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="BiomesMapNoiseFrequency">
              <label class="dcc-prop-label">Biomes Noise Freq</label>
              <div class="dcc-prop-val"><input type="number" step="0.0005" id="gen-set-noisefreq" value="${gen.BiomesMapNoiseFrequency}" /></div>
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
    const tabSet = this.container.querySelector('#gen-tab-generator-settings');

    tabAst?.addEventListener('click', () => this.setSubTab('asteroids'));
    tabMap?.addEventListener('click', () => this.setSubTab('biome_map'));
    tabBio?.addEventListener('click', () => this.setSubTab('biomes'));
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
          if (parsed && typeof parsed === 'object') {
            if (this.activeSubTab === 'asteroids' && this.selectedAsteroidId) {
              this.store.entities.asteroids.set(this.selectedAsteroidId, parsed as AsteroidConfig);
              this.saveAsteroidChange(this.selectedAsteroidId, `Raw JSON edit ${filePath}`);
            } else if (this.activeSubTab === 'biomes' && this.selectedBiomeId) {
              this.store.entities.biomes.set(this.selectedBiomeId, parsed as BiomeConfig);
              this.saveBiomeChange(this.selectedBiomeId, `Raw JSON edit ${filePath}`);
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

    // New Asteroid
    const newBtn = this.container.querySelector('#gen-ast-new-btn');
    newBtn?.addEventListener('click', () => {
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
    });

    // Duplicate Asteroid
    const dupBtn = this.container.querySelector('#gen-ast-dup-btn');
    dupBtn?.addEventListener('click', () => {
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
    });

    // Delete Asteroid
    const delBtn = this.container.querySelector('#gen-ast-del-btn');
    delBtn?.addEventListener('click', () => {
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
    });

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
      <div style="display:flex;align-items:center;gap:6px;font-size:11px;" title="Appears ${dist(b.distance)} from the world center, spawn chance ${b.spawnChance}, density ${b.density}%.">
        <span style="width:14px;height:14px;flex:none;background:rgb(${b.color.join(',')});"></span>
        <span>${escapeHtml(b.name)}  (${b.asteroids.length} asteroid types, ${dist(b.distance)})</span>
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

    // New Biome
    const newBtn = this.container.querySelector('#gen-biome-new-btn');
    newBtn?.addEventListener('click', () => {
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
    });

    // Delete Biome
    const delBtn = this.container.querySelector('#gen-biome-del-btn');
    delBtn?.addEventListener('click', () => {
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
    });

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
