// GenerationPanel: the World Generation section, a tab host for its five tab panels (src/ui/panels/generation/).

import { StudioStore } from '../studio-store';
import type { EntryActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from '../../core/generation';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { preserveRender } from '../components/render-preserve';
import { installFieldTooltips } from '../components/field-help-tooltip';
import { mountInlineProgress } from '../components/progress-bar';
import { bindStopClick } from '../components/stop-click';
import { linkPropLabels } from '../components/prop-labels';
import { AsteroidsTabPanel } from './generation/asteroids-tab';
import { BiomeMapTabPanel } from './generation/biome-map-tab';
import { BiomesTabPanel } from './generation/biomes-tab';
import { GeneratorSettingsTabPanel } from './generation/generator-settings-tab';
import { StructuresTabPanel } from './generation/structures-tab';
import {
  saveGeneratorChange,
  type GenerationContext,
  type GenerationSubTab,
  type GenerationTab,
} from './generation/generation-shared';

export type { GenerationSubTab } from './generation/generation-shared';

export class GenerationPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private unsub: (() => void) | null = null;
  private unsubProgress: (() => void) | null = null;
  private activeSubTab: GenerationSubTab = 'asteroids';
  /** One panel per tab; all five live as long as the section, so each keeps its selection and state. */
  private readonly asteroidsTab: AsteroidsTabPanel;
  private readonly biomeMapTab: BiomeMapTabPanel;
  private readonly biomesTab: BiomesTabPanel;
  private readonly structuresTab: StructuresTabPanel;
  private readonly generatorTab: GeneratorSettingsTabPanel;
  private rawJsonModal: RawJsonEditorComponent | null = null;
  private storeRev = 0;
  private renderedDomKey: string | null = null;
  private destroyed = false;

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    const host = this;
    const ctx: GenerationContext = {
      store,
      callbacks,
      get activeSubTab() {
        return host.activeSubTab;
      },
      get destroyed() {
        return host.destroyed;
      },
      hidden: () => this.container.dataset?.hubHidden === '1',
      render: () => this.render(),
    };
    this.asteroidsTab = new AsteroidsTabPanel(ctx);
    this.biomeMapTab = new BiomeMapTabPanel(ctx);
    this.biomesTab = new BiomesTabPanel(ctx);
    this.structuresTab = new StructuresTabPanel(ctx);
    this.generatorTab = new GeneratorSettingsTabPanel(ctx);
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
            if (this.store.entities.biomes.has(bid)) this.biomesTab.select(bid);
          } else if (detail.entityId !== 'generator' && this.store.entities.asteroids.has(detail.entityId)) {
            this.asteroidsTab.select(detail.entityId);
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
      this.asteroidsTab.domKey(),
      this.biomesTab.domKey(),
      this.structuresTab.domKey(),
    ].join('|');
  }

  /** Fast revision-checked revisit path (<2 ms when unchanged; re-attaches AsteroidPreview/StructurePreview on next frame if disposed). */
  activateCached(): boolean {
    if (this.destroyed || this.container.children.length === 0) return false;
    if (this.renderedDomKey !== this.computeDomKey()) return false;
    if (this.activeSubTab === 'asteroids') this.asteroidsTab.reattachPreview();
    else if (this.activeSubTab === 'structures') this.structuresTab.reattachPreview();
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

    this.asteroidsTab.ensureSelection();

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

    this.biomesTab.ensureSelection();

    if (!ent.generatorSettings) {
      ent.generatorSettings = {
        MinAsteroidsInSector: 10,
        MaxAsteroidsInSector: 30,
        RejectionSamples: 20,
        MinDistanceBetweenAsteroids: 80,
        BiomesMapNoiseFrequency: 0.002,
        Biomes: Array.from(ent.biomes.keys()),
        FallbackBiome: this.biomesTab.selectedId() || 'starter_orbit',
      };
    }
    this.store.seedMissingEntityBaselines();
  }

  setSubTab(tab: GenerationSubTab): void {
    this.activeSubTab = tab;
    this.render();
  }

  render(): void {
    this.asteroidsTab.ensureSelection();
    this.biomesTab.ensureSelection();

    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    const structCount = this.structuresTab.count();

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
        </div>
      </div>
    `;

    const stage = this.container.querySelector<HTMLElement>('.gen-stage');
    const tab = this.tab();
    if (stage) stage.innerHTML = tab.html();

    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-generation');
    this.attachSubTabListeners();
    bindStopClick(this.container);
    linkPropLabels(this.container);
    if (stage) tab.mount(stage);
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
    rawBtn?.addEventListener('click', () => this.openRawJson());
  }

  /**
   * List actions for the ribbon and the command search. They act on the list of the open tab, like the buttons above
   * it: asteroids (New, Duplicate, Delete), biomes (New, Delete) and structures (New piece, Delete). The biome map and
   * the generator settings have no list, so the commands are greyed out there.
   */
  entryActions(): EntryActions {
    return this.tab().entryActions();
  }

  /** The open tab's panel. */
  private tab(): GenerationTab {
    switch (this.activeSubTab) {
      case 'asteroids':
        return this.asteroidsTab;
      case 'biome_map':
        return this.biomeMapTab;
      case 'biomes':
        return this.biomesTab;
      case 'structures':
        return this.structuresTab;
      default:
        return this.generatorTab;
    }
  }



  unmount(): void {
    this.destroyed = true;
    this.renderedDomKey = null;
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    this.asteroidsTab.dispose();
    this.structuresTab.dispose();
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    this.container.innerHTML = '';
  }

  destroy(): void {
    this.unmount();
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    const generatorPath = 'Generation/generator.json';
    const target = this.tab().rawJson() ?? {
      title: 'Raw Generator JSON',
      filePath: generatorPath,
      value: this.store.entities.generatorSettings,
      apply: (parsed: object) => {
        this.store.entities.generatorSettings = parsed as GeneratorSettings;
        saveGeneratorChange(this.store, `Raw JSON edit ${generatorPath}`);
      },
    };

    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }

    this.rawJsonModal = new RawJsonEditorComponent({
      title: target.title,
      filePath: target.filePath,
      initialValue: target.value,
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) target.apply(parsed);
      },
    });
    this.rawJsonModal.open();

  }
}
