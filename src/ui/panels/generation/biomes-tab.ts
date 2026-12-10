// The World Generation section's biomes tab, split out of generation-panel.ts (one panel per list).

import type { EntryActions } from '../../mod/mod-state';
import type { BiomeConfig } from '../../../core/generation';
import { escapeHtml } from '../../../core/syntax-highlight';
import { saveBiomeChange, type GenerationContext, type GenerationTab, type GenRawJsonTarget } from './generation-shared';

/** The biomes tab: the biome list and the selected biome's settings. */
export class BiomesTabPanel implements GenerationTab {
  private container!: HTMLElement;
  private selectedBiomeId: string | null = null;

  constructor(private readonly ctx: GenerationContext) {}

  private get store() {
    return this.ctx.store;
  }

  /** This tab's part of the host's reuse key. */
  domKey(): string {
    return this.selectedBiomeId || '';
  }

  /** Keeps a biome selected while there are any. */
  ensureSelection(): void {
    const biomes = this.store.entities.biomes;
    if (!this.selectedBiomeId || !biomes.has(this.selectedBiomeId)) {
      this.selectedBiomeId = Array.from(biomes.keys())[0] ?? null;
    }
  }

  /** Selects the biome a store change points at. */
  select(id: string): void {
    this.selectedBiomeId = id;
  }

  selectedId(): string | null {
    return this.selectedBiomeId;
  }

  /** List actions on the biomes, like the buttons above the list (the last one can't be deleted). */
  entryActions(): EntryActions {
    const biomes = this.store.entities.biomes;
    const selected = () => Boolean(this.selectedBiomeId && biomes.has(this.selectedBiomeId));
    return {
      new: { enabled: () => true, run: () => this.newBiome() },
      delete: { enabled: () => selected() && biomes.size > 1, run: () => this.deleteBiome() },
    };
  }

  rawJson(): GenRawJsonTarget | null {
    const id = this.selectedBiomeId;
    if (!id) return null;
    const filePath = `Generation/Biomes/${id}.json`;
    return {
      title: `Raw Biome JSON — ${id}`,
      filePath,
      value: this.store.entities.biomes.get(id),
      apply: (parsed) => {
        this.store.entities.biomes.set(id, parsed as BiomeConfig);
        saveBiomeChange(this.store, id, `Raw JSON edit ${filePath}`);
      },
    };
  }

  /** The tab's HTML: the host draws it into the stage, then calls `mount`. */
  html(): string {
    return this.renderBiomesHtml();
  }

  /** Binds the drawn tab inside `stage`. */
  mount(stage: HTMLElement): void {
    this.container = stage;
    this.mountBiomesTab();
  }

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
        this.ctx.render();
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
      saveBiomeChange(this.store, bioId, 'Update biome Name');
    });

    const chanceInput = this.container.querySelector('#gen-b-chance') as HTMLInputElement | null;
    chanceInput?.addEventListener('input', () => {
      b.SpawnChance = Math.max(0, Math.min(255, parseInt(chanceInput.value, 10) || 0));
      saveBiomeChange(this.store, bioId, 'Update biome SpawnChance');
    });

    const colorInput = this.container.querySelector('#gen-b-color') as HTMLInputElement | null;
    colorInput?.addEventListener('input', () => {
      b.DebugColor = colorInput.value;
      saveBiomeChange(this.store, bioId, 'Update biome DebugColor');
    });

    const minDistInput = this.container.querySelector('#gen-b-mindist') as HTMLInputElement | null;
    minDistInput?.addEventListener('input', () => {
      b.MinDistanceFromCenter = parseFloat(minDistInput.value) || 0;
      saveBiomeChange(this.store, bioId, 'Update biome MinDistanceFromCenter');
    });

    const maxDistInput = this.container.querySelector('#gen-b-maxdist') as HTMLInputElement | null;
    maxDistInput?.addEventListener('input', () => {
      b.MaxDistanceFromCenter = parseFloat(maxDistInput.value) || 0;
      saveBiomeChange(this.store, bioId, 'Update biome MaxDistanceFromCenter');
    });

    const densityInput = this.container.querySelector('#gen-b-density') as HTMLInputElement | null;
    densityInput?.addEventListener('input', () => {
      const parsed = parseFloat(densityInput.value);
      b.Density = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      saveBiomeChange(this.store, bioId, 'Update biome Density');
    });

    const oreMultInput = this.container.querySelector('#gen-b-oremult') as HTMLInputElement | null;
    oreMultInput?.addEventListener('input', () => {
      const parsed = parseFloat(oreMultInput.value);
      b.OreMultiplier = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      saveBiomeChange(this.store, bioId, 'Update biome OreMultiplier');
    });
  }
}
