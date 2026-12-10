// The World Generation section's generator settings tab, split out of generation-panel.ts (one panel per list).

import type { EntryActions } from '../../mod/mod-state';
import { escapeHtml } from '../../../core/syntax-highlight';
import { saveGeneratorChange, type GenerationContext, type GenerationTab } from './generation-shared';

/** The generator settings tab (Generation/generator.json). */
export class GeneratorSettingsTabPanel implements GenerationTab {
  private container!: HTMLElement;

  constructor(private readonly ctx: GenerationContext) {}

  private get store() {
    return this.ctx.store;
  }

  /** This tab's part of the host's reuse key: nothing beyond the store revision. */
  domKey(): string {
    return '';
  }

  /** No list here: the list commands are greyed out. */
  entryActions(): EntryActions {
    return {};
  }

  /** Raw JSON opens the generator settings. */
  rawJson(): null {
    return null;
  }

  /** The tab's HTML: the host draws it into the stage, then calls `mount`. */
  html(): string {
    return this.renderGeneratorSettingsHtml();
  }

  /** Binds the drawn tab inside `stage`. */
  mount(stage: HTMLElement): void {
    this.container = stage;
    this.mountGeneratorSettingsTab();
  }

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

  private mountGeneratorSettingsTab(): void {
    const gen = this.store.entities.generatorSettings;
    if (!gen) return;

    const minInput = this.container.querySelector('#gen-set-min') as HTMLInputElement | null;
    minInput?.addEventListener('input', () => {
      gen.MinAsteroidsInSector = Math.max(0, parseInt(minInput.value, 10) || 0);
      saveGeneratorChange(this.store, 'Update MinAsteroidsInSector');
    });

    const maxInput = this.container.querySelector('#gen-set-max') as HTMLInputElement | null;
    maxInput?.addEventListener('input', () => {
      gen.MaxAsteroidsInSector = Math.max(0, parseInt(maxInput.value, 10) || 0);
      saveGeneratorChange(this.store, 'Update MaxAsteroidsInSector');
    });

    const rejInput = this.container.querySelector('#gen-set-rejection') as HTMLInputElement | null;
    rejInput?.addEventListener('input', () => {
      gen.RejectionSamples = Math.max(0, parseInt(rejInput.value, 10) || 0);
      saveGeneratorChange(this.store, 'Update RejectionSamples');
    });

    const minDistInput = this.container.querySelector('#gen-set-mindist') as HTMLInputElement | null;
    minDistInput?.addEventListener('input', () => {
      const parsed = parseFloat(minDistInput.value);
      gen.MinDistanceBetweenAsteroids = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      saveGeneratorChange(this.store, 'Update MinDistanceBetweenAsteroids');
    });

    const noiseFreqInput = this.container.querySelector('#gen-set-noisefreq') as HTMLInputElement | null;
    noiseFreqInput?.addEventListener('input', () => {
      const parsed = parseFloat(noiseFreqInput.value);
      gen.BiomesMapNoiseFrequency = Number.isFinite(parsed) && parsed > 0 ? parsed : 0.002;
      saveGeneratorChange(this.store, 'Update BiomesMapNoiseFrequency');
    });

    const fallbackInput = this.container.querySelector('#gen-set-fallback') as HTMLInputElement | null;
    fallbackInput?.addEventListener('input', () => {
      gen.FallbackBiome = fallbackInput.value;
      saveGeneratorChange(this.store, 'Update FallbackBiome');
    });
  }
}
