// Ship & Structure Builder UI panel controller: source block list, remap/place/erase viewport tools,
// Spacebox block picker & state facets, profile/crop/hollow settings, file/drop I/O, shortcuts, and dock chrome.

import { zipSync } from 'fflate';
import type { ManualEdit } from '../../core/edits';
import type { FileSource, SpaceboxBlock } from '../../core/gameset';
import { decodeOrient, type Vec3 } from '../../core/grid';
import type { MappingProfile } from '../../core/mapper';
import { mcFacts } from '../../core/mcdb';
import { parseStateKey } from '../../core/minecraft';
import { DIR_NAMES, anchorForBox, anchorFromCell, footprint, worldExtent } from '../../core/orientation';
import { BUILTIN_PROFILES, cloneProfile, parseProfile, serializeProfile } from '../../core/profiles';
import { CHROMA_FOLDER_NAME, buildChromaHullFiles } from '../../core/chromahull';
import { AERO_FOLDER_NAME, buildAeroShapesFiles } from '../../core/aeroshapes';
import { DOORS_FOLDER_NAME, buildDoorsFiles } from '../../core/doors';
import { escapeHtml } from '../../core/syntax-highlight';
import type { Viewer, Hit, Tool } from '../../viewer/viewer';
import { fileListSource } from '../browser-source';
import type { StudioStore, WorkspaceTabId } from '../studio-store';
import { Splitter } from '../components/splitter';
import { NavBar, type NavBarPrefs } from '../components/nav-bar';
import { DockManager } from '../components/dock-manager';
import { mountInlineProgress } from '../components/progress-bar';
import { downloadBlob } from '../components/render-preserve';
import { globalPluginRegistry } from '../../core/plugins';
import {
  bindEntityPluginActions,
  ensureBuiltinPluginsRegistered,
  renderEntityPluginActionsHtml,
} from '../plugins';
import type { ShipState } from './ship-state';
import { $, num, isMulti, needsOrientation, createShipBuilderCore, type Placement, type Row, type ShipBuilderState } from './ship-builder-core';

const ROLLS = [0, 90, 180, 270];
const AXES = ['X', 'Y', 'Z'];
const SHAPES: [keyof MappingProfile['shapes'], string, [string, string][]][] = [
  ['slab', 'Slabs', [['full', 'All as full blocks'], ['top-full', 'Top slabs only'], ['bottom-full', 'Bottom slabs only'], ['drop', 'Drop all']]],
  ['stair', 'Stairs', [['full', 'Full block'], ['drop', 'Drop']]],
  ['wall', 'Walls', [['full', 'Full block'], ['drop', 'Drop']]],
  ['fence', 'Fences and bars', [['drop', 'Drop'], ['full', 'Full block']]],
  ['pane', 'Glass panes', [['window', 'Window block'], ['full', 'Full block'], ['drop', 'Drop']]],
  ['door', 'Doors', [['drop', 'Drop'], ['lower-full', 'Lower half as block']]],
  ['decor', 'Other decor', [['drop', 'Drop'], ['full', 'Full block']]],
];

/** Camera views of the Ship Builder viewport. */
export type ShipView = 'fit' | 'front' | 'top' | 'side' | 'iso';

/**
 * What the Ship Builder can do, for its commands (`src/ui/ships/ship-commands.ts`). The ribbon, the command search
 * and plugins run these instead of clicking the builder's controls.
 */
export interface ShipActions {
  openStructure(): void;
  generate(): void;
  loadDemo(): void;
  tool(): Tool;
  setTool(tool: Tool): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  hollow(): boolean;
  setHollow(on: boolean): void;
  mirror(): boolean;
  setMirror(on: boolean): void;
  resetCrop(): void;
  autoRotate(): boolean;
  setAutoRotate(on: boolean): void;
  view(view: ShipView): void;
  saveProfile(): void;
  canSaveProfile(): boolean;
  loadProfile(): void;
  exportSbs(): void;
  canExport(): boolean;
}

export interface ShipBuilderController {
  readonly state: ShipBuilderState;
  /** Shared slices: the tool, the selection and the view. */
  readonly shipState: ShipState;
  readonly actions: ShipActions;
  setGameSet: (src: FileSource) => Promise<void>;
  setModel: (bytes: Uint8Array, name: string) => Promise<void>;
  loadDemo: () => Promise<void>;
  syncModToShipBuilder: (refit?: boolean) => void;
  updateGameSetBadge: () => void;
  renderPicker: () => void;
  mountShipsChrome: () => void;
  toggleLeftSplitter: () => void;
  toggleRightSplitter: () => void;
}

export function createShipBuilderController(opts: {
  store: StudioStore; viewer: Viewer; getActiveWs: () => WorkspaceTabId; getNavPrefs: () => NavBarPrefs;
  registerNavBar: (nb: NavBar) => void; registerDockManager: (dm: DockManager) => void;
  onUpdateWorkspaceHeader: () => void; onStatus: (msg: string) => void; onFail: (msg: string) => void;
}): ShipBuilderController {
  const { viewer, onStatus: status, onFail: fail } = opts;
  const decoder = new TextDecoder();
  const core = createShipBuilderCore({
    store: opts.store, viewer,
    callbacks: {
      syncControls: () => syncControls(), renderCrop: () => renderCrop(), renderCropValues: () => renderCropValues(),
      renderRows: () => renderRows(), renderPicker: () => renderPicker(), renderPickerState: () => renderPickerState(),
      onUpdateWorkspaceHeader: opts.onUpdateWorkspaceHeader, onStatus: status, onFail: fail,
    },
  });
  const S = core.state;

  // ---------- left panel: source block rows, grouping, and filtering ----------
  function family(id: string): string {
    return mcFacts(id)?.baseBlock ?? id.replace(/_(stairs|slab|wall|fence_gate|fence|button|pressure_plate|trapdoor|door|wall_sign|sign|carpet|pane)$/, '');
  }

  let cachedAllRows: Row[] = [];
  let cachedAllRowsMeta: { result: unknown; groupMode: string; rulesSig: string } | null = null;
  let cachedFilteredRows: Row[] = [];
  let cachedFilteredMeta: { allRows: Row[]; query: string } | null = null;
  let filterDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  function rulesSignature(): string {
    return S.profile.rules.map((r) => `${r.match}=>${r.target}`).join('|');
  }

  function getUnfilteredRows(): Row[] {
    if (!S.result) {
      cachedAllRows = [];
      cachedAllRowsMeta = null;
      return cachedAllRows;
    }
    const sig = rulesSignature();
    if (
      cachedAllRowsMeta &&
      cachedAllRowsMeta.result === S.result &&
      cachedAllRowsMeta.groupMode === S.groupMode &&
      cachedAllRowsMeta.rulesSig === sig
    ) {
      return cachedAllRows;
    }
    const map = new Map<string, Row>();
    for (const s of S.result.report.states) {
      const id = parseStateKey(s.key).id;
      const key = S.groupMode === 'family' ? family(id) : id;
      let r = map.get(key);
      if (!r) { r = { key, ids: [], count: 0, targets: new Set(), ruled: false }; map.set(key, r); }
      if (!r.ids.includes(id)) r.ids.push(id);
      r.count += s.count;
      r.targets.add(s.target);
      if (S.profile.rules.some((x) => x.match === id || x.match.startsWith(`${id}[`))) r.ruled = true;
    }
    cachedAllRows = [...map.values()].sort((a, b) => b.count - a.count);
    cachedAllRowsMeta = { result: S.result, groupMode: S.groupMode, rulesSig: sig };
    return cachedAllRows;
  }

  function buildRows(): Row[] {
    const allRows = getUnfilteredRows();
    const q = S.filter.trim().toLowerCase();
    if (cachedFilteredMeta && cachedFilteredMeta.allRows === allRows && cachedFilteredMeta.query === q) {
      return cachedFilteredRows;
    }
    cachedFilteredRows = q ? allRows.filter((r) => r.key.toLowerCase().includes(q)) : allRows;
    cachedFilteredMeta = { allRows, query: q };
    return cachedFilteredRows;
  }

  function mcSwatch(id: string): string {
    const c = mcFacts(id)?.color;
    return c ? `rgb(${c[0]},${c[1]},${c[2]})` : '#555';
  }

  function targetCell(r: Row): string {
    const cls = r.ruled ? ' rule' : '';
    if (r.targets.size > 1) return `<div class="tg${cls}">mixed</div>`;
    const t = [...r.targets][0] ?? null;
    if (t === null) return `<div class="tg air${cls}">air</div>`;
    const b = S.gameSet.byId.get(t);
    const icon = b ? core.iconUrl(b) : undefined;
    const label = b?.name || t.replace(/^[^:]*:/, '');
    return `<div class="tg${cls}" title="${escapeHtml(t)}">${icon ? `<img src="${icon}">` : ''}${escapeHtml(label)}</div>`;
  }

  function renderRows(rowsOverride?: Row[]): void {
    const rows = rowsOverride ?? buildRows();
    $('rows').innerHTML = rows.map((r) => {
      const on = S.selection?.key === r.key;
      return `<div class="row${on ? ' sel' : ''}" data-key="${escapeHtml(r.key)}"><span class="sw" style="background:${mcSwatch(r.ids[0]!)}"></span>` +
        `<span class="nm" title="${escapeHtml(r.ids.join(', '))}">${escapeHtml(r.key.replace(/^[a-z0-9_]+:/, ''))}</span><span class="ct">${num(r.count)}</span>${targetCell(r)}</div>`;
    }).join('');
  }

  function select(key: string | null): void {
    const visibleRows = buildRows();
    if (key === null) S.selection = null;
    else {
      const row = visibleRows.find((r) => r.key === key) ?? getUnfilteredRows().find((r) => r.key === key);
      S.selection = { key, ids: row?.ids ?? [key], props: {} };
    }
    core.draw(false);
    renderRows(visibleRows);
    renderPickerState();
    document.querySelector('#rows .row.sel')?.scrollIntoView({ block: 'nearest' });
  }

  $('rows').addEventListener('click', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.row');
    if (row) { setTool('remap'); select(row.dataset.key!); }
  });
  $('filter').addEventListener('input', (e) => {
    S.filter = (e.target as HTMLInputElement).value;
    if (filterDebounceTimer !== null) {
      clearTimeout(filterDebounceTimer);
      filterDebounceTimer = null;
    }
    if (getUnfilteredRows().length >= 150) {
      filterDebounceTimer = setTimeout(() => {
        filterDebounceTimer = null;
        renderRows();
      }, 100);
    } else {
      renderRows();
    }
  });
  for (const [id, mode] of [['tab-id', 'id'], ['tab-family', 'family']] as const) {
    $(id).addEventListener('click', () => {
      S.groupMode = mode;
      $('tab-id').classList.toggle('on', mode === 'id');
      $('tab-family').classList.toggle('on', mode === 'family');
      S.selection = null;
      core.run(false);
    });
  }

  // ---------- tools and 3D viewport picking ----------
  /** Picks a tool. A change of `shipState.tool` from anywhere (a command, a plugin) applies it the same way. */
  function setTool(t: Tool): void {
    if (S.tool === t) applyTool(t);
    else S.tool = t;
  }
  core.shipState.tool.on((next, prev) => {
    if (next.tool !== prev.tool) applyTool(next.tool);
  });
  function applyTool(t: Tool): void {
    viewer.tool = t;
    viewer.setGhost(null);
    S.lastHit = null;
    document.querySelectorAll<HTMLElement>('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    $('view').className = `tool-${t}`;
    if (t !== 'remap') viewer.setHighlight(null); else core.draw(false);
    renderPicker();
    renderPickerState();
  }

  $('tools').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-tool]');
    if (b) setTool(b.dataset.tool as Tool);
  });
  $('cams').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-view]');
    if (!b) return;
    setView(b.dataset.view as ShipView);
  });
  function setView(v: ShipView): void {
    if (v === 'fit') viewer.fit(); else viewer.snap(v);
  }
  const viewState = core.shipState.view;
  viewState.on((next) => {
    $('cam-rotate').classList.toggle('on', next.autoRotate);
    viewer.setAutoRotate(next.autoRotate);
  });
  const setAutoRotate = (on: boolean) => viewState.set({ autoRotate: on });
  $('cam-rotate').addEventListener('click', () => setAutoRotate(!viewState.get().autoRotate));

  function placementFor(hit: Hit): Placement | null {
    const b = S.placeId ? S.gameSet.byId.get(S.placeId) : undefined;
    if (!b) return null;
    const ext = worldExtent(b.size, S.placeDir, S.placeRot);
    const target: Vec3 = [hit.cell[0] + hit.normal[0], hit.cell[1] + hit.normal[1], hit.cell[2] + hit.normal[2]];
    const min: Vec3 = [0, 1, 2].map((a) => (hit.normal[a]! < 0 ? target[a]! - ext[a]! + 1 : target[a]!)) as Vec3;
    const anchor = anchorForBox(min, b.size, S.placeDir, S.placeRot);
    let valid = true;
    for (const c of footprint(anchor, b.size, S.placeDir, S.placeRot)) {
      if (viewer.indexOfCell(c.pos) >= 0 && S.final!.data[viewer.indexOfCell(c.pos)] !== 0) { valid = false; break; }
    }
    return { min, size: ext, anchor, direction: S.placeDir, rotation: S.placeRot, valid, block: b };
  }

  function showGhost(): void {
    const p = S.tool === 'place' && S.lastHit ? placementFor(S.lastHit) : null;
    viewer.setGhost(p ? { min: p.min, size: p.size, direction: p.direction, valid: p.valid, rotation: p.rotation, model: p.block.model } : null);
  }

  function addEdit(e: ManualEdit): void {
    S.edits = [...S.edits, e];
    core.run(false);
    showGhost();
  }

  function blockCellsAt(cell: Vec3): number[] {
    const f = S.final;
    const ci = viewer.indexOfCell(cell);
    if (!f || ci < 0 || f.data[ci] === 0) return [];
    const size = core.sizeOf(f.palette[f.data[ci]!]!);
    if (size[0] * size[1] * size[2] <= 1) return [ci];
    const o = decodeOrient(f.orient[ci]!) ?? { direction: 5, rotation: 0 };
    const anchor = anchorFromCell(cell, f.offsets.get(ci) ?? 0, o.direction, o.rotation);
    const out = footprint(anchor, size, o.direction, o.rotation).map((c) => viewer.indexOfCell(c.pos)).filter((i) => i >= 0);
    return out.length ? out : [ci];
  }

  viewer.onHover = (hit) => {
    S.lastHit = hit;
    if (S.tool === 'place') showGhost();
    else if (S.tool === 'erase') {
      const cells = hit ? blockCellsAt(hit.cell) : [];
      viewer.setHighlight(cells.length ? cells : null, 0xe0686b);
    }
  };

  viewer.onPick = (hit) => {
    if (S.tool === 'remap') {
      if (!hit || !S.final) return select(null);
      const id = S.source?.palette[core.sourceIndexAt(hit.cell)]?.id;
      if (!id) return select(null);
      return select(S.groupMode === 'family' ? family(id) : id);
    }
    if (!hit) return;
    if (S.tool === 'erase') { viewer.setHighlight(null); addEdit({ type: 'erase', pos: hit.cell }); return; }
    const p = placementFor(hit);
    if (!p) return status('Choose a Spacebox block on the right first');
    if (!p.valid) return status('That space is occupied. Erase the blocks in the way first');
    addEdit({ type: 'place', pos: p.anchor, blockId: p.block.id, direction: needsOrientation(p.block) ? p.direction : -1, rotation: p.rotation });
  };

  // ---------- right panel: Spacebox block picker and remapping ----------
  function iconHtml(b: SpaceboxBlock): string {
    const url = core.iconUrl(b);
    return url ? `<img src="${url}" alt="">` : `<div class="dot" style="background:${b.color ? `rgb(${b.color})` : '#555'}"></div>`;
  }

  function renderPicker(): void {
    const cats = new Map<string, SpaceboxBlock[]>();
    const showMulti = S.showMulti || S.tool === 'place';
    for (const b of S.gameSet.blocks) {
      if (isMulti(b) && !showMulti) continue;
      let l = cats.get(b.category);
      if (!l) { l = []; cats.set(b.category, l); }
      l.push(b);
    }
    $('picker').innerHTML = [...cats].map(([cat, list]) =>
      `<div class="cat">${escapeHtml(cat)}</div><div class="grid">${list.map((b) =>
        `<button data-id="${escapeHtml(b.id)}" title="${escapeHtml(b.name)} (${escapeHtml(b.id)})">${iconHtml(b)}${S.modBlockIds.has(b.id) ? '<span class="mod-dot" title="Active Mod Pack"></span>' : ''}${isMulti(b) ? `<span class="sz-badge">${b.size.join('×')}</span>` : ''}</button>`).join('')}</div>`).join('');
    renderPickerState();
  }

  function currentTargets(): Set<string | null> {
    const out = new Set<string | null>();
    if (!S.selection || !S.result) return out;
    for (const s of S.result.report.states) if (core.inSelection(parseStateKey(s.key))) out.add(s.target);
    return out;
  }

  function renderStates(): void {
    const el = $('states');
    const sel = S.selection;
    if (!sel || !S.result || S.tool !== 'remap') { el.innerHTML = ''; return; }
    const props = new Map<string, Map<string, number>>();
    for (const s of S.result.report.states) {
      const st = parseStateKey(s.key);
      if (!sel.ids.includes(st.id)) continue;
      for (const [k, v] of Object.entries(st.props)) {
        let m = props.get(k);
        if (!m) { m = new Map(); props.set(k, m); }
        m.set(v, (m.get(v) ?? 0) + s.count);
      }
    }
    const varying = [...props].filter(([k, m]) => m.size > 1 || k in sel.props);
    el.innerHTML = varying.length
      ? `<div class="cat">Only these states (optional)</div>` + varying.map(([k, m]) =>
        `<div class="facet"><span>${escapeHtml(k)}</span>${[...m].sort((a, b) => b[1] - a[1]).map(([v, n]) =>
          `<button data-prop="${escapeHtml(k)}" data-val="${escapeHtml(v)}" class="${sel.props[k] === v ? 'on' : ''}" title="${num(n)} blocks">${escapeHtml(v)}</button>`).join('')}</div>`).join('')
      : '';
  }

  $('states').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-prop]');
    if (!b || !S.selection) return;
    const k = b.dataset.prop!, v = b.dataset.val!;
    const props = { ...S.selection.props };
    if (props[k] === v) delete props[k]; else props[k] = v;
    S.selection = { ...S.selection, props };
    core.draw(false);
    renderPickerState();
  });

  function selectionLabel(): string {
    const sel = S.selection!;
    const filter = Object.entries(sel.props).map(([k, v]) => `${k}=${v}`).join(', ');
    return sel.key.replace(/^[a-z0-9_]+:/, '') + (filter ? ` [${filter}]` : '');
  }

  function renderPlaceCtl(): void {
    const el = $('place-ctl');
    if (S.tool === 'remap') { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = 'block';
    let h = '';
    if (S.tool === 'place') {
      h += `<div class="row2"><span>Direction</span><div class="seg">${DIR_NAMES.map((n, i) => `<button data-dir="${i}" class="${S.placeDir === i ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
      h += `<div class="row2"><span>Roll</span><div class="seg">${ROLLS.map((d, i) => `<button data-roll="${i}" class="${S.placeRot === i ? 'on' : ''}">${d}&deg;</button>`).join('')}</div></div>`;
    }
    if (S.edits.length) h += `<button id="btn-clear-edits">Clear manual edits (${escapeHtml(S.edits.length)})</button>`;
    el.innerHTML = h;
  }

  $('place-ctl').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.dir !== undefined) S.placeDir = Number(b.dataset.dir);
    else if (b.dataset.roll !== undefined) S.placeRot = Number(b.dataset.roll);
    else if (b.id === 'btn-clear-edits') { S.edits = []; core.run(false); showGhost(); return; }
    renderPickerState();
    showGhost();
  });

  function renderPickerState(): void {
    const remap = S.tool === 'remap', place = S.tool === 'place';
    renderPlaceCtl();
    const has = !!S.selection;
    const n = S.selection ? S.selection.ids.length : 0;
    if (remap) {
      $('pick-title').textContent = has ? `Remap: ${selectionLabel()}` : 'Remap';
      $('pick-sub').textContent = !S.source
        ? 'Open a structure or click Generate 3D first.'
        : has
          ? `${n} block type${n === 1 ? '' : 's'} selected. Click a Spacebox block below to map it.`
          : 'Select a block on the left or click it in the 3D view.';
    } else if (place) {
      const b = S.placeId ? S.gameSet.byId.get(S.placeId) : undefined;
      $('pick-title').textContent = b ? `Place: ${b.name}` : 'Place';
      $('pick-sub').textContent = b
        ? `Facing ${DIR_NAMES[S.placeDir]}, roll ${S.placeRot * 90}°. Press R to turn, Shift+R to roll, then click a face.`
        : 'Choose a Spacebox block below, then click a face in the 3D view to attach it.';
    } else {
      $('pick-title').textContent = 'Erase';
      $('pick-sub').textContent = 'Click a block in the 3D view to remove it.';
    }
    $('remap-chips').style.display = remap && !!S.source ? 'flex' : 'none';
    const nRules = S.profile.rules.length;
    const reset = $('btn-reset-rules');
    reset.style.display = remap && nRules > 0 ? '' : 'none';
    reset.textContent = `Reset all remaps (${nRules})`;
    $('picker').style.display = S.tool === 'erase' ? 'none' : 'block';
    ($('btn-auto') as HTMLButtonElement).disabled = !has;
    ($('btn-air') as HTMLButtonElement).disabled = !has;
    renderStates();
    const cur = place ? new Set<string | null>([S.placeId]) : currentTargets();
    document.querySelectorAll<HTMLElement>('#picker button').forEach((b) => b.classList.toggle('cur', cur.size === 1 && cur.has(b.dataset.id!)));
  }

  function applyTarget(target: string | null): void {
    if (!S.selection) return;
    const { ids, props } = S.selection;
    const filter = Object.keys(props).sort().map((k) => `${k}=${props[k]}`).join(',');
    const matches = ids.map((id) => (filter ? `${id}[${filter}]` : id));
    const set = new Set(matches);
    S.profile.rules = S.profile.rules.filter((r) => !set.has(r.match));
    if (target !== null) for (const match of matches) S.profile.rules.unshift({ match, target });
    core.run(false);
    core.recordNow();
  }

  function chooseBlockToPlace(id: string): void {
    S.placeId = id;
    const b = S.gameSet.byId.get(id);
    S.placeDir = b?.type === 'thruster' ? 4 : 5;
    S.placeRot = 0;
    renderPickerState();
    showGhost();
  }

  $('picker').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-id]');
    if (!b) return;
    const id = b.dataset.id!;
    if (S.tool === 'place') return chooseBlockToPlace(id);
    const blk = S.gameSet.byId.get(id);
    if (blk && isMulti(blk)) {
      setTool('place');
      chooseBlockToPlace(id);
      status(`${blk.name} is a ${blk.size.join('x')} block, so it is placed instead of remapped. Click a face in the 3D view.`);
      return;
    }
    applyTarget(id);
  });
  $('btn-reset-rules').addEventListener('click', () => { S.profile.rules = []; core.run(false); core.recordNow(); });
  $('btn-auto').addEventListener('click', () => applyTarget(null));
  $('btn-air').addEventListener('click', () => applyTarget('air'));
  $('chk-isolate').addEventListener('change', (e) => { S.isolate = (e.target as HTMLInputElement).checked; core.draw(false); });
  $('chk-multi').addEventListener('change', (e) => { S.showMulti = (e.target as HTMLInputElement).checked; renderPicker(); });

  // ---------- profile, shapes, crop, hollow, and mirror settings ----------
  function renderShapes(): void {
    $('shapes').innerHTML = SHAPES.map(([key, label, shapeOpts]) =>
      `<label class="f">${label}<select data-shape="${key}">${shapeOpts.map(([v, t]) => `<option value="${v}"${S.profile.shapes[key] === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('');
  }
  $('shapes').addEventListener('change', (e) => {
    const sel = e.target as HTMLSelectElement;
    (S.profile.shapes as Record<string, string>)[sel.dataset.shape!] = sel.value;
    core.run(false);
  });
  /** Shows the built-in target whose block pools the profile uses, or "Custom: name" for a loaded profile that matches none. */
  function syncProfileSelect(): void {
    const sel = $('sel-profile') as HTMLSelectElement;
    const pools = JSON.stringify(S.profile.pools);
    const key = Object.keys(BUILTIN_PROFILES).find((k) => JSON.stringify(BUILTIN_PROFILES[k]!.pools) === pools);
    sel.innerHTML = Object.entries(BUILTIN_PROFILES).map(([k, p]) => `<option value="${k}">${escapeHtml(p.name)}</option>`).join('') +
      (key ? '' : `<option value="custom">Custom: ${escapeHtml(S.profile.name)}</option>`);
    sel.value = key ?? 'custom';
  }
  $('sel-profile').addEventListener('change', (e) => {
    const builtin = BUILTIN_PROFILES[(e.target as HTMLSelectElement).value];
    if (!builtin) return;
    const next = cloneProfile(builtin);
    next.rules = S.profile.rules; next.crop = S.profile.crop; next.flipZ = S.profile.flipZ;
    S.profile = next;
    syncControls();
    core.run(false);
  });

  const maxOf = (i: number): number => Math.max(0, (S.source?.size[i] ?? 1) - 1);
  function renderCrop(): void {
    const row = (a: string, i: number) =>
      `<span>${a}</span>` +
      `<input type="range" data-crop="min" data-axis="${i}" min="0" max="${maxOf(i)}" value="0" aria-label="${a} min" />` +
      `<input type="number" data-crop="min" data-axis="${i}" min="0" max="${maxOf(i)}" value="0" aria-label="${a} min value" />` +
      `<input type="range" data-crop="max" data-axis="${i}" min="0" max="${maxOf(i)}" value="${maxOf(i)}" aria-label="${a} max" />` +
      `<input type="number" data-crop="max" data-axis="${i}" min="0" max="${maxOf(i)}" value="${maxOf(i)}" aria-label="${a} max value" />`;
    $('crop').innerHTML = `<span></span><span class="hd">Min</span><span></span><span class="hd">Max</span><span></span>` + AXES.map(row).join('');
  }
  function cropInputs(side: 'min' | 'max', i: number): HTMLInputElement[] {
    return [...document.querySelectorAll<HTMLInputElement>(`[data-crop="${side}"][data-axis="${i}"]`)];
  }
  function renderCropValues(): void {
    for (let i = 0; i < 3; i++) {
      const lo = S.profile.crop?.min?.[i] ?? 0, hi = S.profile.crop?.max?.[i] ?? maxOf(i);
      for (const el of cropInputs('min', i)) el.value = String(lo);
      for (const el of cropInputs('max', i)) el.value = String(hi);
    }
  }
  $('crop').addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const i = Number(t.dataset.axis), side = t.dataset.crop as 'min' | 'max';
    let v = Math.min(maxOf(i), Math.max(0, Number(t.value) || 0));
    const other = Number(cropInputs(side === 'min' ? 'max' : 'min', i)[0]!.value);
    if (side === 'min' && v > other) v = other;
    if (side === 'max' && v < other) v = other;
    for (const el of cropInputs(side, i)) el.value = String(v);
    const read = (s: 'min' | 'max') => AXES.map((_, a) => {
      const val = Number(cropInputs(s, a)[0]!.value);
      return val === (s === 'min' ? 0 : maxOf(a)) ? null : val;
    });
    const min = read('min'), max = read('max');
    S.profile.crop = [...min, ...max].some((x) => x !== null) ? { min, max } : undefined;
    core.run(false);
  });
  function resetCrop(): void { S.profile.crop = undefined; renderCropValues(); core.run(false); }
  function setHollow(on: boolean): void {
    S.profile.hollow.enabled = on;
    ($('chk-hollow') as HTMLInputElement).checked = on;
    core.run(false);
  }
  function setMirror(on: boolean): void {
    S.profile.flipZ = on;
    ($('chk-flip') as HTMLInputElement).checked = on;
    core.run(true);
  }
  $('btn-crop-reset').addEventListener('click', resetCrop);
  $('chk-hollow').addEventListener('change', (e) => setHollow((e.target as HTMLInputElement).checked));
  $('num-hollow').addEventListener('input', (e) => { S.profile.hollow.thickness = Math.min(3, Math.max(1, Number((e.target as HTMLInputElement).value) || 1)); core.run(false); });
  $('chk-flip').addEventListener('change', (e) => setMirror((e.target as HTMLInputElement).checked));

  function syncControls(): void {
    ($('chk-hollow') as HTMLInputElement).checked = S.profile.hollow.enabled;
    ($('num-hollow') as HTMLInputElement).value = String(S.profile.hollow.thickness);
    ($('chk-flip') as HTMLInputElement).checked = S.profile.flipZ;
    syncProfileSelect();
    renderShapes();
    renderShipPluginActions();
  }

  // ---------- ship entity plugin context actions ----------
  let shipPluginHostEl: HTMLElement | null = null;
  let renderingShipPlugins = false;

  function ensureShipPluginHost(): HTMLElement | null {
    if (shipPluginHostEl && shipPluginHostEl.parentElement) return shipPluginHostEl;
    const existing = document.getElementById('ship-plugin-actions') as HTMLElement | null;
    if (existing) {
      shipPluginHostEl = existing;
      return existing;
    }
    const bar =
      document.querySelector<HTMLElement>('#ws-ships .ship-bar') ??
      $('tools')?.parentElement ??
      document.getElementById('ws-ships');
    if (!bar) return null;
    const host = document.createElement('span');
    host.id = 'ship-plugin-actions';
    host.className = 'ship-plugin-actions';
    host.style.display = 'none';
    host.style.alignItems = 'center';
    host.style.gap = '4px';
    const saveProfileBtn = bar.querySelector('#btn-save-profile');
    if (saveProfileBtn && typeof bar.insertBefore === 'function') {
      bar.insertBefore(host, saveProfileBtn);
    } else {
      bar.appendChild(host);
    }
    shipPluginHostEl = host;
    return host;
  }

  function getShipEntityPayload(): Record<string, unknown> {
    const grid = S.final ?? S.source ?? null;
    let blockCount = 0;
    if (S.final?.data) {
      for (let i = 0; i < S.final.data.length; i++) {
        if (S.final.data[i] !== 0) blockCount++;
      }
    }
    return { grid, blockCount, state: S };
  }

  function renderShipPluginActions(): void {
    if (renderingShipPlugins) return;
    renderingShipPlugins = true;
    try {
      const host = ensureShipPluginHost();
      if (!host) return;
      const html = renderEntityPluginActionsHtml(opts.store, 'ship', getShipEntityPayload());
      host.innerHTML = html;
      host.style.display = html ? 'inline-flex' : 'none';
      if (html) {
        bindEntityPluginActions(host, opts.store, 'ship', getShipEntityPayload, {
          onStatus: status,
          onError: fail,
        });
      }
    } finally {
      renderingShipPlugins = false;
    }
  }

  ensureBuiltinPluginsRegistered();
  globalPluginRegistry.subscribe(() => {
    renderShipPluginActions();
  });
  opts.store.subscribe((kind) => {
    if (kind === 'workspace' || kind === 'meta') {
      renderShipPluginActions();
    }
  });

  // ---------- file buttons, drag & drop, extension zips, and profile I/O ----------
  $('btn-gameset').addEventListener('click', () => $('in-gameset').click());
  // Each file input is cleared once read, so picking the same file again (to start over from it) still fires `change`.
  $('in-gameset').addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const files = input.files;
    if (files?.length) {
      const src = fileListSource(files);
      input.value = '';
      void core.setGameSet(src);
    }
  });
  $('btn-model').addEventListener('click', () => $('in-model').click());
  async function openModel(f: File): Promise<void> { await core.setModel(new Uint8Array(await f.arrayBuffer()), f.name); }
  $('in-model').addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) void openModel(f);
  });

  const view = $('view');
  if (view) {
    mountInlineProgress(view, 'view');
  }
  view.addEventListener('dragover', (e) => { e.preventDefault(); view.classList.add('over'); });
  view.addEventListener('dragleave', () => view.classList.remove('over'));
  view.addEventListener('drop', (e) => { e.preventDefault(); view.classList.remove('over'); const f = e.dataTransfer?.files[0]; if (f) void openModel(f); });

  $('chk-chroma').addEventListener('change', (e) => { S.chroma = (e.target as HTMLInputElement).checked; core.applyChroma(); renderPicker(); core.run(false); });
  $('chk-aero').addEventListener('change', (e) => { S.aero = (e.target as HTMLInputElement).checked; core.applyChroma(); renderPicker(); core.run(false); });
  $('btn-aero-zip').addEventListener('click', () => {
    const files: Record<string, Uint8Array> = {};
    for (const [rel, bytes] of Object.entries(buildAeroShapesFiles())) files[`${AERO_FOLDER_NAME}/${rel}`] = bytes;
    downloadBlob(new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), 'olekkuts_AeroShapes.zip');
  });
  $('chk-doors').addEventListener('change', (e) => { S.doors = (e.target as HTMLInputElement).checked; core.applyChroma(); renderPicker(); core.run(false); });
  $('btn-doors-zip').addEventListener('click', () => {
    const files: Record<string, Uint8Array> = {};
    for (const [rel, bytes] of Object.entries(buildDoorsFiles())) files[`${DOORS_FOLDER_NAME}/${rel}`] = bytes;
    downloadBlob(new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), 'olekkuts_Blast_Doors.zip');
  });
  $('btn-chroma-zip').addEventListener('click', () => {
    const files: Record<string, Uint8Array> = {};
    for (const [rel, bytes] of Object.entries(buildChromaHullFiles())) files[`${CHROMA_FOLDER_NAME}/${rel}`] = bytes;
    downloadBlob(new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), 'olekkuts_ChromaHull.zip');
  });

  const saveProfile = () => downloadBlob(new Blob([serializeProfile(S.profile)], { type: 'application/json' }), 'spacebox-profile.json');
  $('btn-save-profile').addEventListener('click', saveProfile);
  $('btn-load-profile').addEventListener('click', () => $('in-profile').click());
  $('in-profile').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try { S.profile = parseProfile(decoder.decode(new Uint8Array(await f.arrayBuffer()))); syncControls(); renderCropValues(); core.run(false); }
    catch (err) { fail(`Not a valid profile: ${err instanceof Error ? err.message : String(err)}`); }
  });

  $('meta-desc').addEventListener('input', () => { S.descTouched = true; });
  {
    let author = 'Spacebox Modder';
    try { author = localStorage.getItem('spacebox-studio-author') || localStorage.getItem('blockport-author') || author; } catch { /* storage unavailable */ }
    ($('meta-author') as HTMLInputElement).value = author;
  }
  $('meta-author').addEventListener('input', (e) => { try { localStorage.setItem('spacebox-studio-author', (e.target as HTMLInputElement).value); } catch { /* ignore */ } });

  core.bindExportAndToastControls();
  core.bindShipGeneratorModal();

  // ---------- keyboard shortcuts & history buttons ----------
  window.addEventListener('keydown', (e) => {
    if (opts.getActiveWs() !== 'ships') return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'checkbox' && (t as HTMLInputElement).type !== 'range') return;
    if (t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
    if ($('gen-modal').classList.contains('on')) { if (e.key === 'Escape') core.closeGen(); return; }
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) core.redo(); else core.undo(); return; }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); core.redo(); return; }
    if (e.key.toLowerCase() === 'r' && !ctrl && S.tool === 'place') {
      e.preventDefault();
      if (e.shiftKey) S.placeRot = (S.placeRot + 1) % 4; else S.placeDir = (S.placeDir + 1) % 6;
      renderPickerState();
      showGhost();
    }
    if (e.key === 'Escape') setTool('remap');
  });
  $('btn-undo').addEventListener('click', core.undo);
  $('btn-redo').addEventListener('click', core.redo);
  $('btn-demo').addEventListener('click', () => void core.loadDemo());

  // ---------- initial controls & Workspace 3 chrome / splitters ----------
  syncControls();
  renderCrop();
  renderPicker();
  core.updateGameSetBadge();
  core.updateUndo();

  let shipsLeftSplitter: Splitter | null = null;
  let shipsRightSplitter: Splitter | null = null;
  {
    const shipsMain = document.querySelector<HTMLElement>('#ws-ships main');
    const leftAside = document.querySelector<HTMLElement>('#ws-ships aside.left');
    const rightAside = document.querySelector<HTMLElement>('#ws-ships aside.right');
    if (shipsMain && leftAside) {
      shipsLeftSplitter = new Splitter({ id: 'ships-left', container: shipsMain, targetPanel: leftAside, cssVar: '--ships-left-w', defaultPx: 290, minPx: 160, maxPx: 540, direction: 'left', onResize: () => viewer.requestRender() });
    }
    if (shipsMain && rightAside) {
      shipsRightSplitter = new Splitter({ id: 'ships-right', container: shipsMain, targetPanel: rightAside, cssVar: '--ships-right-w', defaultPx: 320, minPx: 180, maxPx: 560, direction: 'right', onResize: () => viewer.requestRender() });
    }
  }

  let shipsChromeMounted = false;
  function mountShipsChrome(): void {
    if (shipsChromeMounted) return;
    const root = document.getElementById('ws-ships');
    const viewEl = document.getElementById('view');
    if (!root || !viewEl) return;
    shipsChromeMounted = true;
    opts.registerNavBar(new NavBar(viewEl, 'ships', opts.getNavPrefs()));
    const left = root.querySelector<HTMLElement>('aside.left');
    const right = root.querySelector<HTMLElement>('aside.right');
    const bottom = document.createElement('div');
    bottom.className = 'dock-zone-bottom';
    viewEl.appendChild(bottom);
    const dm = new DockManager(root, 'ships', { left: left ?? undefined, right: right ?? undefined, bottom }, { columns: { shl: left, shr: right } });
    const leftBox = left?.querySelector<HTMLElement>(':scope > .box') ?? null;
    const rows = document.getElementById('rows');
    if (leftBox && rows) dm.register('sh-blocks', 'Blocks in the structure', [leftBox, rows]);
    const titles = ['sh-remap', 'sh-profile', 'sh-crop', 'sh-info'];
    Array.from(right?.querySelectorAll<HTMLElement>(':scope > .box') ?? []).forEach((b, i) => {
      dm.register(titles[i] ?? `sh-box-${i}`, b.querySelector('h2')?.textContent?.trim() || `Panel ${i + 1}`, [b]);
    });
    dm.restore();
    opts.registerDockManager(dm);
  }

  function syncModToShipBuilder(refit = false): void {
    core.applyChroma();
    renderPicker();
    if (S.source) core.run(refit);
    else viewer.requestRender();
  }

  const actions: ShipActions = {
    openStructure: () => $('in-model').click(),
    generate: () => core.openGen(),
    loadDemo: () => void core.loadDemo(),
    tool: () => S.tool,
    setTool,
    undo: () => core.undo(),
    redo: () => core.redo(),
    canUndo: () => core.canUndo(),
    canRedo: () => core.canRedo(),
    hollow: () => S.profile.hollow.enabled,
    setHollow,
    mirror: () => Boolean(S.profile.flipZ),
    setMirror,
    resetCrop,
    autoRotate: () => viewState.get().autoRotate,
    setAutoRotate,
    view: setView,
    saveProfile,
    canSaveProfile: () => Boolean(S.final),
    loadProfile: () => $('in-profile').click(),
    exportSbs: () => void core.exportSbs(),
    canExport: () => core.canExport(),
  };

  return {
    state: S, shipState: core.shipState, actions, setGameSet: core.setGameSet, setModel: core.setModel, loadDemo: core.loadDemo,
    syncModToShipBuilder, updateGameSetBadge: core.updateGameSetBadge, renderPicker, mountShipsChrome,
    toggleLeftSplitter: () => shipsLeftSplitter?.toggleCollapsed(),
    toggleRightSplitter: () => shipsRightSplitter?.toggleCollapsed(),
  };
}
