// The World Generation section's asteroids tab, split out of generation-panel.ts (one panel per list).

import type { EntryActions } from '../../mod/mod-state';
import type { AsteroidConfig } from '../../../core/generation';
import { calculateAsteroidComposition } from '../../../core/generation';
import { AsteroidPreview } from '../../preview/asteroid-preview';
import { generateAsteroidBlocks, type AsteroidBlocksResult, type AsteroidVoxelJson } from '../../../core/asteroid-voxels';
import { rollAsteroidShape, type AsteroidShapeSettings } from '../../../core/asteroid-shape';
import { globalProgress, type ProgressReporter } from '../../../core/async-progress';
import { refChipHtml } from '../../components/ref-chip';
import { isRealBrowserDom, uiFrameScheduler } from '../../components/progress-bar';
import { escapeHtml } from '../../../core/syntax-highlight';
import { saveAsteroidChange, type GenerationContext, type GenerationTab, type GenRawJsonTarget } from './generation-shared';

/** The asteroids tab: the asteroid list, its settings and the generated 3D preview. */
export class AsteroidsTabPanel implements GenerationTab {
  private container!: HTMLElement;
  private selectedAsteroidId: string | null = null;
  private selectedLayerIndex = 0;
  private asteroidPreview: AsteroidPreview | null = null;
  private currentSeed = 12345;
  /** Last asteroid generated with the game's generator, keyed by settings + radius + seed. */
  private generated: { key: string; result: AsteroidBlocksResult } | null = null;
  /** Preview radius from the Radius slider; null means the middle of the asteroid's Min/Max radius. */
  private previewRadius: number | null = null;
  private activeRegenReporter: ProgressReporter | null = null;
  private regenFrameToken = 0;

  constructor(private readonly ctx: GenerationContext) {}

  private get store() {
    return this.ctx.store;
  }

  /** This tab's part of the host's reuse key. */
  domKey(): string {
    return [this.selectedAsteroidId || '', this.selectedLayerIndex].join('|');
  }

  /** Keeps an asteroid selected while there are any. */
  ensureSelection(): void {
    const asteroids = this.store.entities.asteroids;
    if (!this.selectedAsteroidId || !asteroids.has(this.selectedAsteroidId)) {
      this.selectedAsteroidId = Array.from(asteroids.keys())[0] ?? null;
    }
  }

  /** Selects the asteroid a store change points at. */
  select(id: string): void {
    this.selectedAsteroidId = id;
  }

  /** List actions on the asteroids, like the buttons above the list (the last one can't be deleted). */
  entryActions(): EntryActions {
    const asteroids = this.store.entities.asteroids;
    const selected = () => Boolean(this.selectedAsteroidId && asteroids.has(this.selectedAsteroidId));
    return {
      new: { enabled: () => true, run: () => this.newAsteroid() },
      duplicate: { enabled: selected, run: () => this.duplicateAsteroid() },
      delete: { enabled: () => selected() && asteroids.size > 1, run: () => this.deleteAsteroid() },
    };
  }

  rawJson(): GenRawJsonTarget | null {
    const id = this.selectedAsteroidId;
    if (!id) return null;
    const filePath = `Generation/Asteroids/${id}.json`;
    return {
      title: `Raw Asteroid JSON — ${id}`,
      filePath,
      value: this.store.entities.asteroids.get(id),
      apply: (parsed) => {
        this.store.entities.asteroids.set(id, parsed as AsteroidConfig);
        saveAsteroidChange(this.store, id, `Raw JSON edit ${filePath}`);
      },
    };
  }

  /** Back from the cache: re-attaches the 3D preview on the next frame if it was disposed meanwhile. */
  reattachPreview(): void {
    if (this.asteroidPreview && !this.asteroidPreview.isDisposed) return;
    uiFrameScheduler(() => {
      if (this.ctx.destroyed || this.ctx.hidden() || this.ctx.activeSubTab !== 'asteroids') return;
      const previewContainer = this.container.querySelector('#gen-ast-preview-container') as HTMLElement | null;
      const ast = this.selectedAsteroidId ? this.store.entities.asteroids.get(this.selectedAsteroidId) : undefined;
      if (!previewContainer || !ast) return;
      this.asteroidPreview = new AsteroidPreview(previewContainer, { autoRotate: true });
      const cached = this.generatedFor(ast);
      if (cached) this.asteroidPreview.setBlocks(cached);
      else this.scheduleAsteroidRegen(0);
    });
  }

  /** The section is going away: stop a pending regeneration and free the 3D preview. */
  dispose(): void {
    this.cancelPendingRegen();
    if (this.asteroidPreview) {
      this.asteroidPreview.destroy();
      this.asteroidPreview = null;
    }
  }

  /** The tab's HTML: the host draws it into the stage, then calls `mount`. */
  html(): string {
    return this.renderAsteroidsHtml();
  }

  /** Binds the drawn tab inside `stage`. */
  mount(stage: HTMLElement): void {
    this.container = stage;
    this.mountAsteroidTab();
  }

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
        if (this.ctx.destroyed) return;
        this.scheduleAsteroidRegen(0);
      });
      return;
    }

    const astNow = this.selectedAsteroidId ? this.store.entities.asteroids.get(this.selectedAsteroidId) : undefined;
    if (!astNow || this.ctx.activeSubTab !== 'asteroids' || this.ctx.destroyed) return;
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
      if (token !== this.regenFrameToken || this.ctx.destroyed) {
        if (this.activeRegenReporter === reporter) {
          this.activeRegenReporter = null;
        }
        reporter.finish();
        return;
      }
      try {
        const ast = this.selectedAsteroidId ? this.store.entities.asteroids.get(this.selectedAsteroidId) : undefined;
        if (!ast || this.ctx.activeSubTab !== 'asteroids') return;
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
      this.ctx.render();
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
      saveAsteroidChange(this.store, astId, 'Update asteroid Name');
    });

    const minRInput = this.container.querySelector('#gen-ast-min-radius') as HTMLInputElement | null;
    minRInput?.addEventListener('input', () => {
      ast.MinRadius = Math.max(2, Math.min(256, parseInt(minRInput.value, 10) || 2));
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Update asteroid MinRadius');
    });

    const maxRInput = this.container.querySelector('#gen-ast-max-radius') as HTMLInputElement | null;
    maxRInput?.addEventListener('input', () => {
      ast.MaxRadius = Math.max(2, Math.min(256, parseInt(maxRInput.value, 10) || 2));
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Update asteroid MaxRadius');
    });

    const densityInput = this.container.querySelector('#gen-ast-density') as HTMLInputElement | null;
    densityInput?.addEventListener('input', () => {
      ast.DensityThreshold = Math.max(0, Math.min(255, parseInt(densityInput.value, 10) || 0));
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Update asteroid DensityThreshold');
    });

    const hollowInput = this.container.querySelector('#gen-ast-hollow') as HTMLInputElement | null;
    hollowInput?.addEventListener('input', () => {
      ast.HollowCorePercent = Math.max(0, Math.min(90, parseInt(hollowInput.value, 10) || 0));
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Update asteroid HollowCorePercent');
    });

    const octavesInput = this.container.querySelector('#gen-ast-octaves') as HTMLInputElement | null;
    octavesInput?.addEventListener('input', () => {
      ast.NoiseOctaves = Math.max(1, Math.min(5, parseInt(octavesInput.value, 10) || 3));
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Update asteroid NoiseOctaves');
    });

    const scaleInput = this.container.querySelector('#gen-ast-scale') as HTMLInputElement | null;
    scaleInput?.addEventListener('input', () => {
      const parsed = parseFloat(scaleInput.value);
      ast.NoiseScale = Number.isFinite(parsed) && parsed > 0 ? parsed : 0.08;
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Update asteroid NoiseScale');
    });

    const cavitiesChk = this.container.querySelector('#gen-ast-cavities') as HTMLInputElement | null;
    cavitiesChk?.addEventListener('change', () => {
      ast.HasCavities = cavitiesChk.checked;
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Toggle asteroid HasCavities');
    });

    const oresChk = this.container.querySelector('#gen-ast-ores') as HTMLInputElement | null;
    oresChk?.addEventListener('change', () => {
      ast.HasOreDeposits = oresChk.checked;
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Toggle asteroid HasOreDeposits');
    });

    const wormsChk = this.container.querySelector('#gen-ast-worms') as HTMLInputElement | null;
    wormsChk?.addEventListener('change', () => {
      ast.UsePerlinWorms = wormsChk.checked;
      this.scheduleAsteroidRegen();
      saveAsteroidChange(this.store, astId, 'Toggle asteroid UsePerlinWorms');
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
      saveAsteroidChange(this.store, astId, 'Add asteroid layer');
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
          saveAsteroidChange(this.store, astId, 'Delete asteroid layer');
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
        saveAsteroidChange(this.store, astId, `Update layer #${idx + 1} Name`);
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
        saveAsteroidChange(this.store, astId, `Update layer #${idx + 1} FillBlockID`);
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
        saveAsteroidChange(this.store, astId, `Update layer #${idx + 1} Ratio`);
      });
    });

    // Layer selection click
    const layerItems = this.container.querySelectorAll('.gen-layer-item');
    layerItems.forEach((item) => {
      item.addEventListener('click', () => {
        this.selectedLayerIndex = parseInt((item as HTMLElement).dataset.idx || '0', 10);
        this.ctx.render();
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
        saveAsteroidChange(this.store, astId, 'Add ore vein');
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
          saveAsteroidChange(this.store, astId, 'Delete ore vein');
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
        saveAsteroidChange(this.store, astId, `Update vein #${vIdx + 1} BlockId`);
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.gen-vein-chance').forEach((inp) => {
      inp.addEventListener('change', () => {
        const vIdx = parseInt(inp.dataset.vidx || '0', 10);
        const vein = ast.Layers?.[this.selectedLayerIndex]?.Veins?.[vIdx];
        if (!vein) return;
        vein.SpawnChance = Math.max(0, Math.min(100, parseFloat(inp.value) || 0));
        this.scheduleAsteroidRegen();
        saveAsteroidChange(this.store, astId, `Update vein #${vIdx + 1} SpawnChance`);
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
        saveAsteroidChange(this.store, astId, `Update vein #${vIdx + 1} MinVeinSize`);
      });
    });

    this.container.querySelectorAll<HTMLInputElement>('.gen-vein-maxsize').forEach((inp) => {
      inp.addEventListener('change', () => {
        const vIdx = parseInt(inp.dataset.vidx || '0', 10);
        const vein = ast.Layers?.[this.selectedLayerIndex]?.Veins?.[vIdx];
        if (!vein) return;
        vein.MaxVeinSize = Math.max(vein.MinVeinSize ?? 1, Math.round(parseFloat(inp.value) || 1));
        this.scheduleAsteroidRegen();
        saveAsteroidChange(this.store, astId, `Update vein #${vIdx + 1} MaxVeinSize`);
      });
    });
  }
}
