// The World Generation section's structures tab, split out of generation-panel.ts (one panel per list).

import { StudioStore } from '../../studio-store';
import type { EntryActions } from '../../mod/mod-state';
import { uiFrameScheduler } from '../../components/progress-bar';
import { escapeHtml } from '../../../core/syntax-highlight';
import { parseLooseJson } from '../../../core/gameset';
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
} from '../../../core/structures';
import { StructurePreview } from '../../preview/structure-preview';
import { iconSvg } from '../../components/icons';
import { describeStructureRule, readStructureRules, structureInfo } from '../../../core/structure-info';
import { type GenerationContext, type GenerationTab, type GenRawJsonTarget } from './generation-shared';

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

/** The structures tab: structure files by group, the selected piece's layers, inspector and 3D preview. */
export class StructuresTabPanel implements GenerationTab {
  private container!: HTMLElement;
  private selectedStructurePath: string | null = null;
  private structureGroupFilter = '__all__';
  private structureSearch = '';
  private structureYSlice: number | null = null;
  private structureOpts = { showBounds: true, showAnchor: true, showSlots: true, wireframe: false };
  private structurePreview: StructurePreview | null = null;
  private fallbackStructureUndo: Array<{
    relPath: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }> = [];

  constructor(private readonly ctx: GenerationContext) {}

  private get store() {
    return this.ctx.store;
  }

  private get callbacks() {
    return this.ctx.callbacks;
  }

  /** This tab's part of the host's reuse key. */
  domKey(): string {
    return [this.selectedStructurePath || '', this.structureGroupFilter, this.structureSearch].join('|');
  }

  /** How many structure files there are (the tab button shows it). */
  count(): number {
    return this.collectStructuresMap().size;
  }

  /** List actions on the structures, like the buttons above the list. */
  entryActions(): EntryActions {
    return {
      new: { enabled: () => true, run: () => this.newStructurePiece() },
      delete: { enabled: () => Boolean(this.selectedStructurePath), run: () => this.deleteStructure() },
    };
  }

  rawJson(): GenRawJsonTarget | null {
    const path = this.selectedStructurePath;
    if (!path) return null;
    const filePath = `Structures/${path}`;
    return {
      title: `Raw Structure JSON: Structures/${path}`,
      filePath,
      value: this.collectStructuresMap().get(path) ?? {},
      apply: (parsed) => {
        this.commitStructureRecord(path, parsed as Record<string, unknown>, `Raw JSON edit ${filePath}`);
        this.ctx.render();
      },
    };
  }

  /** Back from the cache: re-attaches the 3D preview on the next frame if it was disposed meanwhile. */
  reattachPreview(): void {
    if (this.structurePreview && !this.structurePreview.isDisposed) return;
    uiFrameScheduler(() => {
      if (this.ctx.destroyed || this.ctx.hidden() || this.ctx.activeSubTab !== 'structures') return;
      this.mountStructurePreview();
    });
  }

  /** The section is going away: free the 3D preview. */
  dispose(): void {
    if (this.structurePreview) {
      this.structurePreview.destroy();
      this.structurePreview = null;
    }
  }

  /** The tab's HTML: the host draws it into the stage, then calls `mount`. */
  html(): string {
    return this.renderStructuresHtml();
  }

  /** Binds the drawn tab inside `stage`. */
  mount(stage: HTMLElement): void {
    this.container = stage;
    this.mountStructuresTab();
  }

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
                  ? `<span class="badge" style="font-size:9.5px;color:#8cc8ff;border-color:rgba(110,165,224,0.35);">Pool of ${escapeHtml(entry.pieces.length)}</span>`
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
          ${this.renderStructureInspectorHtml(parsedEntry, sMap)}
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
          Palette: ${escapeHtml(entry.palette.length)}, slots: ${escapeHtml(entry.slots.length)}${entry.underlay ? `, underlay: ${escapeHtml(entry.underlay)}` : ''}
        </span>
      </div>
    `;
  }

  /** Where the game uses the structure and what it holds: generator rules, cells, loot, pools, mobs. */
  private renderStructureInfoHtml(entry: ParsedStructureEntry, sMap: Map<string, Record<string, unknown>>): string {
    const all = [...sMap].flatMap(([path, raw]) => {
      try {
        return [parseStructureEntry(path, raw)];
      } catch {
        return [];
      }
    });
    const spawns = new Map<string, string[]>();
    for (const [id, mob] of this.store.entities.mobs) {
      const ids = (mob as { Spawn?: { Structures?: unknown } }).Spawn?.Structures;
      if (Array.isArray(ids)) spawns.set(id, ids.filter((x): x is string => typeof x === 'string'));
    }
    const info = structureInfo(entry, all, readStructureRules(this.store.entities.generatorSettings), spawns);
    const list = (items: readonly string[], none: string) =>
      items.length ? items.map((x) => `<code>${escapeHtml(x)}</code>`).join(' ') : `<span style="color:var(--dim)">${none}</span>`;
    const row = (label: string, value: string, title = '') =>
      `<div class="dcc-prop-row"${title ? ` title="${escapeHtml(title)}"` : ''}><span class="dcc-prop-label">${label}</span><div class="dcc-prop-val" style="font-size:11px;line-height:1.45;white-space:normal;">${value}</div></div>`;
    const rules = info.rules.length
      ? info.rules.map((r) => `<div><strong>${r.placement === 'Space' ? 'In space' : 'In asteroids'}:</strong> ${escapeHtml(describeStructureRule(r))}</div>`).join('')
      : `<span style="color:var(--dim)">${entry.kind === 'pool' ? 'Picked by the slots of the pieces below' : info.usedInPools.length ? 'Only as a piece of the pools below' : 'Not generated: no rule in generator.json and no pool uses it'}</span>`;
    const rows = [row('Placement', rules, 'generator.json Structures rules for this id')];
    if (entry.kind === 'piece') {
      const loot = info.lootTables.map((l) => `${l.table} ×${l.crates}`);
      rows.push(
        row('Cells', `${info.solidCells} blocks, ${info.airCells} carved air, ${info.keepCells} kept as they are`, 'Air cells carve rooms into rock; keep cells leave rock or space as it is'),
        row('Loot crates', info.lootCrates ? `${info.lootCrates}: ${list(loot, '')}` : '<span style="color:var(--dim)">None</span>'),
        row('Attaches from', list(info.pools, 'No slots'), 'Pools its slots pick pieces from'),
      );
      if (info.mobs.length) rows.push(row('Placed mobs', list(info.mobs, '')));
    }
    if (entry.kind === 'pool') rows.push(row('Attached by', list(info.attachedBy, 'No piece has a slot for it'), 'Pieces whose slots pick from this pool'));
    rows.push(
      row('Used in', list(info.usedInPools, 'No pool'), 'Pools that can pick this structure, as a piece or as their fallback'),
      row('Mobs spawning', list(info.spawnedMobs, 'None'), 'Mobs whose Spawn.Structures lists this structure'),
    );
    return `<div class="dcc-sec-hdr"><span>In the game</span><span class="chev">▾</span></div>
      <div class="dcc-sec-body dcc-prop-grid" id="gen-str-info">${rows.join('')}</div>`;
  }

  private renderStructureInspectorHtml(entry: ParsedStructureEntry | null, sMap?: Map<string, Record<string, unknown>>): string {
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
        ${sMap ? this.renderStructureInfoHtml(entry, sMap) : ''}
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
      ${sMap ? this.renderStructureInfoHtml(entry, sMap) : ''}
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
      this.ctx.render();
    });

    const searchIn = this.container.querySelector('#gen-str-search') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.structureSearch = searchIn.value;
      this.ctx.render();
      const refocused = this.container.querySelector('#gen-str-search') as HTMLInputElement | null;
      refocused?.focus?.();
    });

    this.container.querySelectorAll<HTMLElement>('.gen-str-row').forEach((row) => {
      row.addEventListener('click', () => {
        const path = row.dataset.strPath;
        if (path && path !== this.selectedStructurePath) {
          this.selectedStructurePath = path;
          this.structureYSlice = null;
          this.ctx.render();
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
          this.ctx.render();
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
      this.ctx.render();
    });

    this.container.querySelector('#gen-str-undo-btn')?.addEventListener('click', () => {
      if (this.undoFallbackStructureChange()) {
        this.callbacks?.onStatus('Undid structure edit');
        this.ctx.render();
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
        if (rerender) this.ctx.render();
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
      if (rerender) this.ctx.render();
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
    this.ctx.render();
  }

  private deleteStructure(): void {
    if (!this.selectedStructurePath) return;
    const victim = this.selectedStructurePath;
    this.selectedStructurePath = null;
    this.removeStructureRecord(victim, `Deleted Structures/${victim}`);
    this.ctx.render();
  }
}
