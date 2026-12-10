// The World Generation section's biome map tab, split out of generation-panel.ts (one panel per list).

import type { EntryActions } from '../../mod/mod-state';
import { globalProgress } from '../../../core/async-progress';
import { escapeHtml } from '../../../core/syntax-highlight';
import {
  BIOME_MAP_RESOLUTION,
  SECTOR_SIZE,
  buildPlanGenerator,
  planSector,
  type PlanGenerator,
  type SectorPlan,
} from '../../../core/biome-map';
import { type GenerationContext, type GenerationTab } from './generation-shared';

/** The biome map tab: a sector's biomes and asteroid plan, drawn from the generator settings. */
export class BiomeMapTabPanel implements GenerationTab {
  private container!: HTMLElement;
  private mapCanvas: HTMLCanvasElement | null = null;
  private mapState = { seed: 'spacebox', sector: [0, 0, 0] as number[], legacy: false, slice: 64, rings: true };
  private mapPlan: SectorPlan | null = null;

  constructor(private readonly ctx: GenerationContext) {}

  private get store() {
    return this.ctx.store;
  }

  private get callbacks() {
    return this.ctx.callbacks;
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
    return this.renderBiomeMapHtml();
  }

  /** Binds the drawn tab inside `stage`. */
  mount(stage: HTMLElement): void {
    this.container = stage;
    this.mountBiomeMapTab();
  }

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
}
