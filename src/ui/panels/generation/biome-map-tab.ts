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
import { asteroidFitsRule, readStructureRules, ruleReachesSector, type StructureRule } from '../../../core/structure-info';
import { type GenerationContext, type GenerationTab } from './generation-shared';

/** Marker colours of the structure rules, in rule order. */
const RULE_COLORS = ['#ffcf4a', '#ff6ad5', '#5ce1ff', '#9dff6a', '#ff8a4a'];

/** Nearest and farthest distance of a sector's box from the world centre. */
function sectorDistances(origin: readonly number[]): [number, number] {
  let near = 0, far = 0;
  for (const o of origin) {
    const lo = o, hi = o + SECTOR_SIZE;
    const n = lo > 0 ? lo : hi < 0 ? -hi : 0;
    const f = Math.max(Math.abs(lo), Math.abs(hi));
    near += n * n;
    far += f * f;
  }
  return [Math.round(Math.sqrt(near)), Math.round(Math.sqrt(far))];
}

/** The biome map tab: a sector's biomes and asteroid plan, drawn from the generator settings. */
export class BiomeMapTabPanel implements GenerationTab {
  private container!: HTMLElement;
  private mapCanvas: HTMLCanvasElement | null = null;
  private mapState = { seed: 'spacebox', sector: [0, 0, 0] as number[], legacy: false, slice: 64, rings: true, structures: true };
  /** Structure rules hidden on the map, by index. */
  private hiddenRules = new Set<number>();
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
          <div style="padding:6px 8px;color:var(--dim);font-size:11px;line-height:1.45;">Builds the biome map of one sector (8192 blocks per side) from the loaded GameSet, the same way the game plans it. Squares are asteroids, bright when they lie near the shown height slice. Diamonds mark asteroids a structure rule can be built into.</div>
          <div class="dcc-prop-grid">
            ${row('World seed', `<input type="text" id="gen-map-seed" value="${escapeHtml(st.seed)}" title="World seed (text or number), the same as in Create World." />`)}
            ${row('Sector index', `<div class="dcc-vec3" style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px;">${[0, 1, 2].map((a) => `<input type="number" step="1" id="gen-map-sector-${a}" value="${escapeHtml(st.sector[a])}" title="Sector (x, y, z); one sector is 8192 blocks per side." />`).join('')}</div>`)}
            ${row('Old worlds', `<label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="gen-map-legacy" ${st.legacy ? 'checked' : ''} /> generator 1</label>`)}
            ${row('', `<button type="button" id="gen-map-build" style="width:100%;">Build</button>`)}
            ${row(`<span id="gen-map-slice-label">Height slice ${escapeHtml(st.slice)}</span>`, `<input type="range" id="gen-map-slice" min="0" max="127" step="1" value="${escapeHtml(st.slice)}" style="width:100%;" />`)}
            ${row('Distance rings', `<label style="display:flex;align-items:center;gap:6px;" title="Where biome distance limits cut this height slice"><input type="checkbox" id="gen-map-rings" ${st.rings ? 'checked' : ''} /> biome limits</label>`)}
            ${row('Structures', `<label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="gen-map-structures" ${st.structures ? 'checked' : ''} /> mark fitting asteroids</label>`)}
          </div>
          <div id="gen-map-count" style="padding:6px 8px;color:var(--dim);font-size:11px;line-height:1.45;">${this.countHtml()}</div>
          <div class="dcc-sec-hdr"><span>Structures</span></div>
          <div id="gen-map-structures-legend" style="padding:4px 8px;display:flex;flex-direction:column;gap:5px;">${this.structureLegendHtml()}</div>
          <div class="dcc-sec-hdr"><span>Biomes</span></div>
          <div id="gen-map-legend" style="padding:4px 8px;display:flex;flex-direction:column;gap:4px;">${this.biomeLegendHtml()}</div>
        </div>
        <div style="position:relative;overflow:hidden;background:#0a0b0e;">
          <div class="dcc-pane-hdr"><span id="gen-biome-hover-coords" style="font-family:var(--mono);text-transform:none;">${plan ? 'Hover the map for the biome' : 'Press Build to generate the biome map of a sector.'}</span></div>
          <canvas id="gen-biome-canvas" width="640" height="640" style="display:block;width:min(100%, calc(100vh - 160px));aspect-ratio:1;image-rendering:pixelated;cursor:crosshair;"></canvas>
          <div id="gen-map-tip" style="display:none;position:absolute;pointer-events:none;z-index:2;max-width:260px;padding:5px 7px;background:var(--panel);border:1px solid var(--line2);border-radius:4px;font-size:11px;line-height:1.45;white-space:pre-line;color:var(--text);box-shadow:0 2px 8px rgba(0,0,0,0.4);"></div>
        </div>
      </div>
    `;
  }

  private rules(): StructureRule[] {
    return readStructureRules(this.store.entities.generatorSettings);
  }

  /** Asteroid count, sector distance and asteroids per biome of the built sector. */
  private countHtml(): string {
    const plan = this.mapPlan;
    if (!plan) return '';
    const [near, far] = sectorDistances(plan.origin);
    const perBiome = new Map<string, number>();
    for (const a of plan.asteroids) perBiome.set(a.biome.name, (perBiome.get(a.biome.name) ?? 0) + 1);
    const biomes = [...perBiome].sort((x, y) => y[1] - x[1]).map(([n, c]) => `${escapeHtml(n)} ${c}`).join(', ');
    return `<div style="color:var(--text)">${plan.asteroids.length} asteroids, ${near}-${far} blocks from the world centre</div>${biomes ? `<div>${biomes}</div>` : ''}`;
  }

  /** One row per generator structure rule: toggle, colour, where it goes and how many fit this sector. */
  private structureLegendHtml(): string {
    const rules = this.rules();
    if (rules.length === 0) return '<div style="color:var(--dim);font-size:11px;">No Structures rules in generator.json</div>';
    const plan = this.mapPlan;
    const [near, far] = plan ? sectorDistances(plan.origin) : [0, 0];
    return rules.map((r, i) => {
      const color = RULE_COLORS[i % RULE_COLORS.length];
      const count = r.minPerSector === r.maxPerSector ? `${r.maxPerSector}` : `${r.minPerSector}-${r.maxPerSector}`;
      let status = '';
      if (plan) {
        if (!ruleReachesSector(r, near, far)) status = 'none in this sector (distance limits)';
        else if (r.placement === 'Asteroid') {
          const fits = plan.asteroids.filter((a) => asteroidFitsRule(r, a)).length;
          status = `${fits} fitting asteroid${fits === 1 ? '' : 's'} here`;
        } else status = 'in open space, positions not shown';
      }
      const shape = r.placement === 'Asteroid'
        ? `<span style="width:9px;height:9px;flex:none;transform:rotate(45deg);border:2px solid ${color};"></span>`
        : `<span style="width:10px;height:10px;flex:none;border:2px dashed ${color};"></span>`;
      return `<label style="display:flex;align-items:flex-start;gap:6px;font-size:11px;line-height:1.4;cursor:pointer;">
          <input type="checkbox" class="gen-map-rule" data-rule="${i}" ${this.hiddenRules.has(i) ? '' : 'checked'} style="margin-top:2px;" />
          <span style="display:flex;align-items:center;padding-top:3px;">${shape}</span>
          <span><strong>${escapeHtml(r.structure)}</strong>: ${count} per sector, ${r.placement === 'Asteroid' ? 'in asteroids' : 'in space'} from ${r.minDistance} blocks${status ? `<br><span style="color:var(--dim)">${escapeHtml(status)}</span>` : ''}</span>
        </label>`;
    }).join('');
  }

  /** Refreshes the count and structure legend after a build. */
  private refreshSide(): void {
    const cnt = this.container.querySelector('#gen-map-count');
    if (cnt) cnt.innerHTML = this.countHtml();
    const leg = this.container.querySelector('#gen-map-structures-legend');
    if (leg) leg.innerHTML = this.structureLegendHtml();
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
    q<HTMLInputElement>('#gen-map-structures')?.addEventListener('change', (e) => { st.structures = (e.target as HTMLInputElement).checked; this.drawBiomeMap(); });
    // Rule toggles live in a legend that is redrawn after each build, so listen on the container.
    this.container.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement | null;
      const idx = t?.getAttribute?.('data-rule');
      if (!t || idx === null || idx === undefined) return;
      if (t.checked) this.hiddenRules.delete(Number(idx)); else this.hiddenRules.add(Number(idx));
      this.drawBiomeMap();
    });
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
          this.refreshSide();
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
      const plan = this.mapPlan;
      const b = plan.map.get(x, st.slice, z);
      const wx = plan.origin[0] + x * 64, wy = plan.origin[1] + st.slice * 64, wz = plan.origin[2] + z * 64;
      hover.textContent = `${b ? `${b.name} (${b.id})` : 'No biome'}: x ${wx}, y ${wy}, z ${wz}`;
      // The nearest asteroid within 8 screen pixels gets a tooltip of its own.
      const tip = q('#gen-map-tip');
      const pxPerBlock = w / SECTOR_SIZE;
      let best: (typeof plan.asteroids)[number] | null = null, bestD = 8;
      for (const a of plan.asteroids) {
        const d = Math.hypot(a.local[0] * pxPerBlock - mx, a.local[2] * pxPerBlock - my);
        if (d < bestD) { bestD = d; best = a; }
      }
      if (!tip) return;
      if (!best) { tip.style.display = 'none'; return; }
      const rules = this.rules();
      const fits = rules.filter((r) => asteroidFitsRule(r, best!)).map((r) => r.structure);
      const [ax, ay, az] = best.world.map((v) => Math.round(v));
      tip.textContent = [
        `${best.asteroid?.name ?? 'Asteroid'} (${best.asteroid?.id ?? '?'})`,
        `Radius ${best.radius} blocks, biome ${best.biome.name}`,
        `At x ${ax}, y ${ay}, z ${az}`,
        `${Math.round(best.distance)} blocks from the world centre`,
        fits.length ? `Can hold: ${fits.join(', ')}` : '',
      ].filter(Boolean).join('\n');
      tip.style.display = 'block';
      const host = canvas.parentElement?.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 9999 };
      const left = rect.left - host.left + mx + 14;
      tip.style.left = `${Math.min(left, (host.width ?? 9999) - 270)}px`;
      tip.style.top = `${rect.top - host.top + my + 14}px`;
    };
    canvas.addEventListener('mousemove', tooltip as unknown as EventListener);
    canvas.addEventListener('mouseleave', () => {
      const tip = q('#gen-map-tip');
      if (tip) tip.style.display = 'none';
    });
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
    const rules = st.structures ? this.rules() : [];
    for (const a of plan.asteroids) {
      const inSlice = Math.abs((a.local[1] / SECTOR_SIZE) * R - st.slice) <= 3;
      const sz = inSlice ? 5 : 3;
      const px = a.local[0] * scale, pz = a.local[2] * scale;
      ctx.fillStyle = inSlice ? '#ffffff' : 'rgba(255,255,255,0.38)';
      ctx.fillRect(px - sz / 2, pz - sz / 2, sz, sz);
      // A diamond per structure rule this asteroid fits, growing outward so several stay visible.
      let ring = 0;
      rules.forEach((r, i) => {
        if (this.hiddenRules.has(i) || !asteroidFitsRule(r, a)) return;
        const d = 6 + ring++ * 3;
        ctx.globalAlpha = inSlice ? 1 : 0.5;
        ctx.beginPath();
        ctx.moveTo(px, pz - d);
        ctx.lineTo(px + d, pz);
        ctx.lineTo(px, pz + d);
        ctx.lineTo(px - d, pz);
        ctx.closePath();
        // A dark edge under the colour keeps the marker readable on any biome colour.
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.strokeStyle = RULE_COLORS[i % RULE_COLORS.length]!;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      });
    }
  }
}
