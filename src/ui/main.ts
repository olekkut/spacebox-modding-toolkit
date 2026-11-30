// Browser app: load a Spacebox GameSet folder and a Minecraft structure, preview the converted result in 3D,
// remap blocks by clicking, place or erase blocks by hand, then export an .sbs file. All files stay in the browser.
import { convert, type ConversionResult } from '../core/convert';
import { applyEdits, type ManualEdit } from '../core/edits';
import { fallbackGameSet } from '../core/fallback';
import { loadGameSet, type FileSource, type GameSet, type SpaceboxBlock } from '../core/gameset';
import { cellIndex, countBlocks, decodeOrient, type Vec3, type VoxelGrid } from '../core/grid';
import { PRESETS, generate, type LayerMode } from '../core/generator';
import { History } from '../core/history';
import type { MappingProfile } from '../core/mapper';
import { mcFacts } from '../core/mcdb';
import { loadMinecraft, parseStateKey, type SourceGrid, type SourceState } from '../core/minecraft';
import { DIR_NAMES, anchorForBox, anchorFromCell, footprint, worldExtent } from '../core/orientation';
import { BUILTIN_PROFILES, cloneProfile, parseProfile, serializeProfile } from '../core/profiles';
import { chunkCount, readSbs, writeSbs } from '../core/sbs';
import { Viewer, type BlockLook, type Hit, type Tool } from '../viewer/viewer';
import { fileListSource } from './browser-source';
import { CHROMA_FOLDER_NAME, CHROMA_MOD_ID, buildChromaHullFiles, chromaTextureBytes, withChromaHull } from '../core/chromahull';
import { AERO_FOLDER_NAME, AERO_MOD_ID, aeroTextureBytes, buildAeroShapesFiles, withAeroShapes } from '../core/aeroshapes';
import { DOORS_FOLDER_NAME, DOORS_MOD_ID, buildDoorsFiles, doorsTextureBytes, withDoors } from '../core/doors';
import { type TextureLayer } from '../core/model-studio';
import { importWorkspaceFromFiles, registerWorkspaceInGameSet } from '../core/studio-workspace';
import { StudioStore, isAutosaveEnabled, setAutosaveEnabled, type WorkspaceTabId } from './studio-store';
import { blockThumbCache } from './block-thumb-renderer';
import type { ModHubSection, ModPackHubPanel } from './mod-hub-panel';
import type { ModelStudioPanel } from './studio-panel';
import { Splitter, attachCollapsibleBoxes, attachNumericScrubbing } from './components/splitter';
import { DesktopMenuBar, STUDIO_MENUS, showInfoModal, type MenuActionId } from './components/menu-bar';
import { RIBBON_HOOK_CSS, Ribbon, loadRibbonPrefs, saveRibbonPrefs } from './components/ribbon';
import { NavBar, loadNavPrefs, saveNavPrefs, type NavBarPrefs } from './components/nav-bar';
import { PreferencesDialog } from './components/preferences-dialog';
import { loadGraphicsPrefs, saveGraphicsPrefs } from './components/graphics-prefs';
import { DockManager } from './components/dock-manager';
import { ribbonIconSvg } from './components/icons';
import { APP_BRAND, detectReleaseChannel } from '../core/brand';
import { DEFAULT_WIKI_ADDON_PREFS, isWikiAddonActiveForWorkspace, loadWikiAddonPrefs, saveWikiAddonPrefs } from '../core/wiki-prefs';
import { DEFAULT_VERSION_ID, getVersionProfile, type SpaceboxVersionId } from '../schema/versions';
import { canMigrate, previewMigration } from '../schema/migrator';
import { loadStudioKeymap, saveStudioKeymap, studioShortcutsForPreset } from '../studio/keymap';
import { mechworksIconPng } from '../core/mechworks-icon';
import { defaultGameSetIconPng, corvetteIconPng } from '../core/sample-icons';
import { Backstage, type BackstageSample } from './components/backstage';
import { attachCommandPalette, type PaletteCommand } from './components/command-palette';
import { zipSync } from 'fflate';
import { isGlassBlock } from '../core/block-shapes';
import {
  WelcomeModal,
  loadStartupScreenMode,
  rememberRecent,
  saveStartupScreenMode,
  setShowWelcomeOnStartup,
  shouldShowWelcomeOnStartup,
  type WelcomeAction,
} from './components/welcome-modal';
import { applyUiScale, getUiScale, handleUiScaleAction, loadUiScale } from './components/ui-scale';
import { bindQuickUndoButtons, runStoreHistory } from './components/quick-undo';
import { handleDynamicImportFailure, installChunkRecovery, scheduleChunkWarmup } from './components/chunk-recovery';
import { exportWikiPackZip } from './components/wiki-modal';
import { escapeHtml } from '../core/syntax-highlight';
import { fetchRemoteDefaultGameSet } from './remote-gameset-loader';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = escapeHtml;
const num = (n: number) => n.toLocaleString('en-US');

interface Row { key: string; ids: string[]; count: number; targets: Set<string | null>; ruled: boolean }

type BootApi = { set(pct: number, msg?: string): void; done(): void };
const boot = (window as unknown as { __boot?: BootApi }).__boot;
boot?.set(25, 'Initializing Workspaces...');

/** Revokes an object URL after images that are still loading from it have had time to finish. */
function revokeLater(url: string): void {
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const S = {
  /** Starts as a stand-in block list (coloured cubes) until the user picks their Spacebox GameSet folder. */
  gameSet: fallbackGameSet() as GameSet,
  /** The GameSet as loaded; `gameSet` adds the optional ChromaHull blocks on top. */
  baseGameSet: null as GameSet | null,
  chroma: false,
  aero: false,
  doors: false,
  demo: true,
  syncModToShips: true,
  texUrls: new Map<string, string>(),
  thumbUrls: new Map<string, string>(),
  modBlockIds: new Set<string>(),
  source: null as SourceGrid | null,
  profile: cloneProfile(BUILTIN_PROFILES.ship!),
  edits: [] as ManualEdit[],
  result: null as ConversionResult | null,
  /** The converted grid with manual edits applied. This is what is shown and exported. */
  final: null as VoxelGrid | null,
  /** `key` is the row key (block id or material family); `ids` are the Minecraft block ids it covers. */
  selection: null as { key: string; ids: string[]; props: Record<string, string> } | null,
  groupMode: 'id' as 'id' | 'family',
  filter: '',
  isolate: false,
  showMulti: false,
  descTouched: false,
  tool: 'remap' as Tool,
  placeId: null as string | null,
  placeDir: 5,
  placeRot: 0,
  lastHit: null as Hit | null,
};

const viewer = new Viewer($('view'));
boot?.set(55, 'Creating 3D viewport...');
const status = (msg: string) => { $('status').textContent = msg; $('error').textContent = ''; };
const fail = (msg: string) => { $('error').textContent = msg; };
const sizeOf = (id: string): Vec3 => S.gameSet.byId.get(id)?.size ?? [1, 1, 1];
const isMulti = (b: SpaceboxBlock) => b.size[0] * b.size[1] * b.size[2] > 1;

// ---------- history (rules, shape, crop, hollow and manual edits) ----------
let history = new History();
let recTimer = 0;
const snapshot = () => JSON.stringify({ profile: S.profile, edits: S.edits });
function updateUndo() {
  ($('btn-undo') as HTMLButtonElement).disabled = !history.canUndo;
  ($('btn-redo') as HTMLButtonElement).disabled = !history.canRedo;
}
function recordSoon() {
  clearTimeout(recTimer);
  recTimer = window.setTimeout(() => { history.record(snapshot()); updateUndo(); }, 350);
}
function restore(s: string) {
  const o = JSON.parse(s) as { profile: MappingProfile; edits: ManualEdit[] };
  S.profile = o.profile;
  S.edits = o.edits;
  syncControls();
  renderCropValues();
  run(false);
}
function undo() {
  clearTimeout(recTimer);
  history.record(snapshot());
  const s = history.undo();
  if (s) restore(s);
  updateUndo();
}
function redo() {
  clearTimeout(recTimer);
  const s = history.redo();
  if (s) restore(s);
  updateUndo();
}

// ---------- loading ----------
const decoder = new TextDecoder();
function updateGameSetBadge() {
  const b = $('gs-badge');
  b.textContent = S.demo ? 'Demo Cubes' : 'Loaded';
  b.className = `badge ${S.demo ? 'warn' : 'ok'}`;
  $('demo').style.display = S.demo ? 'block' : 'none';
}

/** Rebuilds the active GameSet: the loaded one, plus the ChromaHull Extension's blocks when the checkbox is on. */
const studioStore = new StudioStore();

function applyChroma() {
  const base = S.baseGameSet ?? fallbackGameSet();
  if (S.chroma) for (const [path, bytes] of chromaTextureBytes()) if (!S.texUrls.has(path)) S.texUrls.set(path, URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' })));
  if (S.aero) for (const [path, bytes] of aeroTextureBytes()) if (!S.texUrls.has(path)) S.texUrls.set(path, URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' })));
  if (S.doors) for (const [path, bytes] of doorsTextureBytes()) if (!S.texUrls.has(path)) S.texUrls.set(path, URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' })));
  let gs = S.chroma ? withChromaHull(base) : base;
  if (S.aero) gs = withAeroShapes(gs);
  if (S.doors) gs = withDoors(gs);
  S.thumbUrls.clear();
  S.modBlockIds.clear();
  if (S.syncModToShips) {
    const reg = registerWorkspaceInGameSet(gs, studioStore.workspace);
    gs = reg.gameSet;
    for (const { path: texPath, png } of reg.textures) {
      const oldUrl = S.texUrls.get(texPath);
      if (oldUrl) revokeLater(oldUrl);
      S.texUrls.set(texPath, URL.createObjectURL(new Blob([png as BlobPart], { type: 'image/png' })));
    }
    for (const { modelName, meshData } of reg.models) {
      viewer.registerModel(modelName, meshData);
    }
    for (const proj of studioStore.workspace.projects) {
      const fullId = proj.meta.isPatch
        ? (gs.blocks.find((b) => b.localId === proj.meta.blockId)?.id ?? proj.meta.blockId)
        : `${studioStore.workspace.modId}:${proj.meta.blockId}`;
      S.modBlockIds.add(fullId);
      const isoThumb = blockThumbCache.renderProjectThumb(proj);
      if (isoThumb) S.thumbUrls.set(fullId, isoThumb);
    }
  }
  S.gameSet = gs;
}

async function setGameSet(src: FileSource) {
  try {
    status('Reading GameSet');
    const gs = await loadGameSet(src);
    for (const url of S.texUrls.values()) revokeLater(url);
    S.texUrls.clear();
    for (const b of gs.blocks) {
      for (const path of Object.values(b.textures)) {
        if (S.texUrls.has(path) || !/\.png$/i.test(path)) continue;
        try { S.texUrls.set(path, URL.createObjectURL(new Blob([(await src.read(path)) as BlobPart], { type: 'image/png' }))); } catch { /* no texture */ }
      }
    }
    S.baseGameSet = gs;
    try {
      await studioStore.trackAsync(studioStore.openFromFileSource(src), 'loading folder');
    } catch {
      /* GameSet may be a synthetic minimal test fixture without raw block JSON files */
    }
    applyChroma();
    S.demo = false;
    updateGameSetBadge();
    updateWorkspaceHeader();
    status(`GameSet "${gs.modName}" ${gs.version} loaded: ${gs.blocks.length} blocks in ${gs.categories.length} categories`);
    renderPicker();
    run(true);
  } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
}

/** An opened .sbs file as a source: its Spacebox ids pass through the mapper unchanged unless a rule remaps them. */
function sbsToSource(bytes: Uint8Array) {
  const { grid, meta } = readSbs(bytes);
  const palette: SourceState[] = grid.palette.map((n) => ({ id: n, props: {}, key: n }));
  palette[0] = { id: 'minecraft:air', props: {}, key: 'minecraft:air' };
  const src: SourceGrid = { size: [...grid.size], palette, data: grid.data.slice(), orient: grid.orient.slice(), offsets: new Map(grid.offsets) };
  return { src, meta };
}

interface SourceMeta { name?: string; author?: string; description?: string }

function useSource(src: SourceGrid, name: string, meta: SourceMeta = {}) {
  S.source = src;
  S.selection = null;
  S.edits = [];
  S.profile.crop = undefined;
  S.profile.rules = []; // overrides from the previous structure must not leak into this one
  const base = name.replace(/\.[^.]+$/, '');
  ($('meta-name') as HTMLInputElement).value = meta.name || base.replace(/[_-]+/g, ' ');
  if (meta.author) ($('meta-author') as HTMLInputElement).value = meta.author;
  if (meta.description) ($('meta-desc') as HTMLInputElement).value = meta.description;
  else if (!S.descTouched) ($('meta-desc') as HTMLInputElement).value = `Converted from ${name} with Spacebox Studio`;
  renderCrop();
  history = new History();
  run(true);
  clearTimeout(recTimer);
  history.record(snapshot());
  updateUndo();
  status(`${name} loaded`);
}

async function setModel(bytes: Uint8Array, name: string) {
  try {
    status(`Reading ${name}`);
    await new Promise((r) => setTimeout(r, 20));
    if (/\.sbs$/i.test(name)) {
      const { src, meta } = sbsToSource(bytes);
      useSource(src, name, { name: meta.name, author: meta.author, description: meta.description });
    } else useSource(loadMinecraft(bytes, name), name);
  } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
}

// ---------- conversion and rendering ----------
function texOf(b: SpaceboxBlock, face: string): string | undefined {
  const p = b.textures[face];
  return p ? S.texUrls.get(p) : undefined;
}

function iconUrl(b: SpaceboxBlock): string | undefined {
  return S.thumbUrls.get(b.id) ?? texOf(b, 'All') ?? texOf(b, 'Forward') ?? texOf(b, 'Side') ?? [...Object.keys(b.textures)].map((f) => texOf(b, f)).find(Boolean);
}

function looks(): Map<string, BlockLook> {
  const m = new Map<string, BlockLook>();
  for (const b of S.gameSet.blocks) {
    m.set(b.id, {
      color: b.color,
      transparent: isGlassBlock({ blockId: b.localId, category: b.category, isTransparent: b.transparent, model: b.model }),
      size: b.size, model: b.model,
      faces: { all: texOf(b, 'All') ?? texOf(b, 'Side') ?? texOf(b, 'Walls') ?? iconUrl(b), up: texOf(b, 'Up'), down: texOf(b, 'Down'), forward: texOf(b, 'Forward') },
    });
  }
  return m;
}

/** Does this Minecraft state belong to the current selection (block ids plus optional state filters)? */
function inSelection(state: { id: string; props: Record<string, string> }): boolean {
  const sel = S.selection;
  return !!sel && sel.ids.includes(state.id) && Object.entries(sel.props).every(([k, v]) => state.props[k] === v);
}

/** Palette index of the Minecraft block that produced the cell at a world position, or 0 if it was edited or is outside. */
function sourceIndexAt(world: Vec3): number {
  const r = S.result, f = S.final;
  if (!r || !f) return 0;
  const g = r.grid;
  const x = world[0] - g.min[0], y = world[1] - g.min[1], z = world[2] - g.min[2];
  if (x < 0 || y < 0 || z < 0 || x >= g.size[0] || y >= g.size[1] || z >= g.size[2]) return 0;
  const fx = world[0] - f.min[0], fy = world[1] - f.min[1], fz = world[2] - f.min[2];
  const fi = cellIndex(f, fx, fy, fz);
  if (g.palette[g.data[cellIndex(g, x, y, z)]!] !== f.palette[f.data[fi]!]) return 0; // replaced by an edit
  return r.sourceAt(x, y, z);
}

function worldOf(g: VoxelGrid, ci: number): Vec3 {
  const [sx, , sz] = g.size;
  return [g.min[0] + (ci % sx), g.min[1] + Math.floor(ci / (sx * sz)), g.min[2] + (Math.floor(ci / sx) % sz)];
}

function selectedCells(): Set<number> {
  const out = new Set<number>();
  const f = S.final;
  if (!f || !S.source || !S.selection) return out;
  const match = S.source.palette.map((st) => inSelection(st));
  for (let ci = 0; ci < f.data.length; ci++) {
    if (f.data[ci] !== 0 && match[sourceIndexAt(worldOf(f, ci))]) out.add(ci);
  }
  return out;
}

function draw(refit: boolean) {
  if (!S.final) return;
  const cells = S.selection && S.tool === 'remap' ? selectedCells() : null;
  viewer.setGrid(S.final, looks(), { visible: S.isolate && cells ? cells : null, refit });
  viewer.setHighlight(S.isolate ? null : cells);
}

function cropActive(): boolean {
  const c = S.profile.crop;
  return !!c && [...(c.min ?? []), ...(c.max ?? [])].some((v) => v !== null && v !== undefined);
}

function renderStats() {
  const r = S.result?.report, f = S.final;
  if (!r || !f) { $('stats').innerHTML = ''; return; }
  const pill = (label: string, value: string, cls = '') => `<span class="pill ${cls}"><b>${label}</b><span>${value}</span></span>`;
  $('stats').innerHTML = [
    pill('Input', num(r.inputBlocks)),
    pill('Output Blocks', num(countBlocks(f))),
    pill('Dropped', num(r.dropped), r.dropped > 0 ? 'bad' : ''),
    pill('Dimensions', f.size.join('×')),
    pill('Chunks', num(chunkCount(f))),
  ].join('');
}

function run(refit: boolean) {
  if (!S.source) {
    $('empty').style.display = 'flex';
    return;
  }
  $('empty').style.display = 'none';
  try {
    S.result = convert(S.source, S.gameSet, S.profile);
    S.final = applyEdits(S.result.grid, S.edits, sizeOf);
  } catch (e) { fail(e instanceof Error ? e.message : String(e)); return; }
  draw(refit);
  viewer.setCropBox(cropActive() ? S.result.window : null);
  ($('btn-export') as HTMLButtonElement).disabled = countBlocks(S.final) === 0;
  ($('btn-save-profile') as HTMLButtonElement).disabled = false;
  renderStats();
  renderRows();
  renderPickerState();
  recordSoon();
}

// ---------- left panel ----------
function family(id: string): string {
  const base = mcFacts(id)?.baseBlock;
  return base ?? id.replace(/_(stairs|slab|wall|fence_gate|fence|button|pressure_plate|trapdoor|door|wall_sign|sign|carpet|pane)$/, '');
}

function buildRows(): Row[] {
  if (!S.result) return [];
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
  const q = S.filter.trim().toLowerCase();
  return [...map.values()].filter((r) => !q || r.key.toLowerCase().includes(q)).sort((a, b) => b.count - a.count);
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
  const icon = b ? iconUrl(b) : undefined;
  const label = b?.name || t.replace(/^[^:]*:/, '');
  return `<div class="tg${cls}" title="${esc(t)}">${icon ? `<img src="${icon}">` : ''}${esc(label)}</div>`;
}

function renderRows() {
  $('rows').innerHTML = buildRows().map((r) => {
    const on = S.selection?.key === r.key;
    return `<div class="row${on ? ' sel' : ''}" data-key="${esc(r.key)}"><span class="sw" style="background:${mcSwatch(r.ids[0]!)}"></span>` +
      `<span class="nm" title="${esc(r.ids.join(', '))}">${esc(r.key.replace(/^[a-z0-9_]+:/, ''))}</span><span class="ct">${num(r.count)}</span>${targetCell(r)}</div>`;
  }).join('');
}

function select(key: string | null) {
  if (key === null) S.selection = null;
  else {
    const row = buildRows().find((r) => r.key === key);
    S.selection = { key, ids: row?.ids ?? [key], props: {} };
  }
  draw(false);
  renderRows();
  renderPickerState();
  document.querySelector('#rows .row.sel')?.scrollIntoView({ block: 'nearest' });
}

$('rows').addEventListener('click', (e) => {
  const row = (e.target as HTMLElement).closest<HTMLElement>('.row');
  if (row) { setTool('remap'); select(row.dataset.key!); }
});
$('filter').addEventListener('input', (e) => { S.filter = (e.target as HTMLInputElement).value; renderRows(); });
for (const [id, mode] of [['tab-id', 'id'], ['tab-family', 'family']] as const) {
  $(id).addEventListener('click', () => {
    S.groupMode = mode;
    $('tab-id').classList.toggle('on', mode === 'id');
    $('tab-family').classList.toggle('on', mode === 'family');
    S.selection = null;
    run(false);
  });
}

// ---------- tools and viewport ----------
function setTool(t: Tool) {
  S.tool = t;
  viewer.tool = t;
  viewer.setGhost(null);
  S.lastHit = null;
  document.querySelectorAll<HTMLElement>('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  $('view').className = `tool-${t}`;
  if (t !== 'remap') viewer.setHighlight(null); else draw(false);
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
  if (b.dataset.view === 'fit') viewer.fit(); else viewer.snap(b.dataset.view as 'front' | 'top' | 'side' | 'iso');
});
$('cam-rotate').addEventListener('click', (e) => {
  const on = !(e.currentTarget as HTMLElement).classList.contains('on');
  (e.currentTarget as HTMLElement).classList.toggle('on', on);
  viewer.setAutoRotate(on);
});

function needsOrientation(b: SpaceboxBlock): boolean {
  return isMulti(b) || b.type !== undefined || b.model !== undefined;
}

interface Placement { min: Vec3; size: Vec3; anchor: Vec3; direction: number; rotation: number; valid: boolean; block: SpaceboxBlock }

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

function showGhost() {
  const p = S.tool === 'place' && S.lastHit ? placementFor(S.lastHit) : null;
  viewer.setGhost(p ? { min: p.min, size: p.size, direction: p.direction, valid: p.valid, rotation: p.rotation, model: p.block.model } : null);
}

function addEdit(e: ManualEdit) {
  S.edits = [...S.edits, e];
  run(false);
  showGhost(); // the spot is now taken, so the preview turns red
}

viewer.onHover = (hit) => {
  S.lastHit = hit;
  if (S.tool === 'place') showGhost();
  else if (S.tool === 'erase') {
    const cells = hit ? blockCellsAt(hit.cell) : [];
    viewer.setHighlight(cells.length ? cells : null, 0xe0686b);
  }
};

/** Grid indexes of every cell of the block at a world cell (all of a multi-block's cells, or just the one). */
function blockCellsAt(cell: Vec3): number[] {
  const f = S.final;
  const ci = viewer.indexOfCell(cell);
  if (!f || ci < 0 || f.data[ci] === 0) return [];
  const size = sizeOf(f.palette[f.data[ci]!]!);
  if (size[0] * size[1] * size[2] <= 1) return [ci];
  const o = decodeOrient(f.orient[ci]!) ?? { direction: 5, rotation: 0 };
  const anchor = anchorFromCell(cell, f.offsets.get(ci) ?? 0, o.direction, o.rotation);
  const out = footprint(anchor, size, o.direction, o.rotation).map((c) => viewer.indexOfCell(c.pos)).filter((i) => i >= 0);
  return out.length ? out : [ci];
}

viewer.onPick = (hit) => {
  if (S.tool === 'remap') {
    if (!hit || !S.final) return select(null);
    const id = S.source?.palette[sourceIndexAt(hit.cell)]?.id;
    if (!id) return select(null);
    return select(S.groupMode === 'family' ? family(id) : id);
  }
  if (!hit) return;
  if (S.tool === 'erase') {
    viewer.setHighlight(null);
    addEdit({ type: 'erase', pos: hit.cell });
    return;
  }
  const p = placementFor(hit);
  if (!p) return status('Choose a Spacebox block on the right first');
  if (!p.valid) return status('That space is occupied. Erase the blocks in the way first');
  addEdit({ type: 'place', pos: p.anchor, blockId: p.block.id, direction: needsOrientation(p.block) ? p.direction : -1, rotation: p.rotation });
};

// ---------- right panel: block picker and remapping ----------
function iconHtml(b: SpaceboxBlock): string {
  const url = iconUrl(b);
  return url ? `<img src="${url}" alt="">` : `<div class="dot" style="background:${b.color ? `rgb(${b.color})` : '#555'}"></div>`;
}

function renderPicker() {
  const cats = new Map<string, SpaceboxBlock[]>();
  const showMulti = S.showMulti || S.tool === 'place';
  for (const b of S.gameSet.blocks) {
    if (isMulti(b) && !showMulti) continue;
    let l = cats.get(b.category);
    if (!l) { l = []; cats.set(b.category, l); }
    l.push(b);
  }
  $('picker').innerHTML = [...cats].map(([cat, list]) =>
    `<div class="cat">${esc(cat)}</div><div class="grid">${list.map((b) =>
      `<button data-id="${esc(b.id)}" title="${esc(b.name)} (${esc(b.id)})">${iconHtml(b)}${S.modBlockIds.has(b.id) ? '<span class="mod-dot" title="Active Mod Pack"></span>' : ''}${isMulti(b) ? `<span class="sz-badge">${b.size.join('×')}</span>` : ''}</button>`).join('')}</div>`).join('');
  renderPickerState();
}

function currentTargets(): Set<string | null> {
  const out = new Set<string | null>();
  if (!S.selection || !S.result) return out;
  for (const s of S.result.report.states) if (inSelection(parseStateKey(s.key))) out.add(s.target);
  return out;
}

/** Buttons for every state property that varies in the selected blocks (half, type, facing, ...). */
function renderStates() {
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
      `<div class="facet"><span>${esc(k)}</span>${[...m].sort((a, b) => b[1] - a[1]).map(([v, n]) =>
        `<button data-prop="${esc(k)}" data-val="${esc(v)}" class="${sel.props[k] === v ? 'on' : ''}" title="${num(n)} blocks">${esc(v)}</button>`).join('')}</div>`).join('')
    : '';
}

$('states').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-prop]');
  if (!b || !S.selection) return;
  const k = b.dataset.prop!, v = b.dataset.val!;
  if (S.selection.props[k] === v) delete S.selection.props[k]; else S.selection.props[k] = v;
  draw(false);
  renderPickerState();
});

function selectionLabel(): string {
  const sel = S.selection!;
  const filter = Object.entries(sel.props).map(([k, v]) => `${k}=${v}`).join(', ');
  return sel.key.replace(/^[a-z0-9_]+:/, '') + (filter ? ` [${filter}]` : '');
}

const ROLLS = [0, 90, 180, 270];
function renderPlaceCtl() {
  const el = $('place-ctl');
  if (S.tool === 'remap') { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.style.display = 'block';
  let h = '';
  if (S.tool === 'place') {
    h += `<div class="row2"><span>Direction</span><div class="seg">${DIR_NAMES.map((n, i) => `<button data-dir="${i}" class="${S.placeDir === i ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
    h += `<div class="row2"><span>Roll</span><div class="seg">${ROLLS.map((d, i) => `<button data-roll="${i}" class="${S.placeRot === i ? 'on' : ''}">${d}&deg;</button>`).join('')}</div></div>`;
  }
  if (S.edits.length) h += `<button id="btn-clear-edits">Clear manual edits (${S.edits.length})</button>`;
  el.innerHTML = h;
}

$('place-ctl').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!b) return;
  if (b.dataset.dir !== undefined) S.placeDir = Number(b.dataset.dir);
  else if (b.dataset.roll !== undefined) S.placeRot = Number(b.dataset.roll);
  else if (b.id === 'btn-clear-edits') { S.edits = []; run(false); showGhost(); return; }
  renderPickerState();
  showGhost();
});

function renderPickerState() {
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

function applyTarget(target: string | null) {
  if (!S.selection) return;
  const { ids, props } = S.selection;
  const filter = Object.keys(props).sort().map((k) => `${k}=${props[k]}`).join(',');
  const matches = ids.map((id) => (filter ? `${id}[${filter}]` : id));
  const set = new Set(matches);
  S.profile.rules = S.profile.rules.filter((r) => !set.has(r.match));
  if (target !== null) for (const match of matches) S.profile.rules.unshift({ match, target });
  run(false);
  clearTimeout(recTimer);
  history.record(snapshot());
  updateUndo();
}

function chooseBlockToPlace(id: string) {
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
    // A multi-block cannot replace single cells: that would write pieces without their offsets.
    setTool('place');
    chooseBlockToPlace(id);
    status(`${blk.name} is a ${blk.size.join('x')} block, so it is placed instead of remapped. Click a face in the 3D view.`);
    return;
  }
  applyTarget(id);
});
$('btn-reset-rules').addEventListener('click', () => { S.profile.rules = []; run(false); });
$('btn-auto').addEventListener('click', () => applyTarget(null));
$('btn-air').addEventListener('click', () => applyTarget('air'));
$('chk-isolate').addEventListener('change', (e) => { S.isolate = (e.target as HTMLInputElement).checked; draw(false); });
$('chk-multi').addEventListener('change', (e) => { S.showMulti = (e.target as HTMLInputElement).checked; renderPicker(); });

// ---------- settings ----------
const SHAPES: [keyof MappingProfile['shapes'], string, [string, string][]][] = [
  ['slab', 'Slabs', [['full', 'All as full blocks'], ['top-full', 'Top slabs only'], ['bottom-full', 'Bottom slabs only'], ['drop', 'Drop all']]],
  ['stair', 'Stairs', [['full', 'Full block'], ['drop', 'Drop']]],
  ['wall', 'Walls', [['full', 'Full block'], ['drop', 'Drop']]],
  ['fence', 'Fences and bars', [['drop', 'Drop'], ['full', 'Full block']]],
  ['pane', 'Glass panes', [['window', 'Window block'], ['full', 'Full block'], ['drop', 'Drop']]],
  ['door', 'Doors', [['drop', 'Drop'], ['lower-full', 'Lower half as block']]],
  ['decor', 'Other decor', [['drop', 'Drop'], ['full', 'Full block']]],
];

function renderShapes() {
  $('shapes').innerHTML = SHAPES.map(([key, label, opts]) =>
    `<label class="f">${label}<select data-shape="${key}">${opts.map(([v, t]) => `<option value="${v}"${S.profile.shapes[key] === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('');
}
$('shapes').addEventListener('change', (e) => {
  const sel = e.target as HTMLSelectElement;
  (S.profile.shapes as Record<string, string>)[sel.dataset.shape!] = sel.value;
  run(false);
});

$('sel-profile').addEventListener('change', (e) => {
  const next = cloneProfile(BUILTIN_PROFILES[(e.target as HTMLSelectElement).value]!);
  next.rules = S.profile.rules;
  next.crop = S.profile.crop;
  next.flipZ = S.profile.flipZ;
  S.profile = next;
  syncControls();
  run(false);
});

// Cross-section: a slider and a number box per bound, kept in sync.
const AXES = ['X', 'Y', 'Z'];
const maxOf = (i: number) => Math.max(0, (S.source?.size[i] ?? 1) - 1);

function renderCrop() {
  const row = (a: string, i: number) =>
    `<span>${a}</span>` +
    `<input type="range" data-crop="min" data-axis="${i}" min="0" max="${maxOf(i)}" value="0" aria-label="${a} min" />` +
    `<input type="number" data-crop="min" data-axis="${i}" min="0" max="${maxOf(i)}" value="0" aria-label="${a} min value" />` +
    `<input type="range" data-crop="max" data-axis="${i}" min="0" max="${maxOf(i)}" value="${maxOf(i)}" aria-label="${a} max" />` +
    `<input type="number" data-crop="max" data-axis="${i}" min="0" max="${maxOf(i)}" value="${maxOf(i)}" aria-label="${a} max value" />`;
  $('crop').innerHTML = `<span></span><span class="hd">Min</span><span></span><span class="hd">Max</span><span></span>` + AXES.map(row).join('');
}

function cropInputs(side: 'min' | 'max', i: number) {
  return [...document.querySelectorAll<HTMLInputElement>(`[data-crop="${side}"][data-axis="${i}"]`)];
}

function renderCropValues() {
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
  run(false);
});
$('btn-crop-reset').addEventListener('click', () => { S.profile.crop = undefined; renderCropValues(); run(false); });
$('chk-hollow').addEventListener('change', (e) => { S.profile.hollow.enabled = (e.target as HTMLInputElement).checked; run(false); });
$('num-hollow').addEventListener('input', (e) => { S.profile.hollow.thickness = Math.min(3, Math.max(1, Number((e.target as HTMLInputElement).value) || 1)); run(false); });
$('chk-flip').addEventListener('change', (e) => { S.profile.flipZ = (e.target as HTMLInputElement).checked; run(true); });

function syncControls() {
  ($('chk-hollow') as HTMLInputElement).checked = S.profile.hollow.enabled;
  ($('num-hollow') as HTMLInputElement).value = String(S.profile.hollow.thickness);
  ($('chk-flip') as HTMLInputElement).checked = S.profile.flipZ;
  renderShapes();
}

// ---------- file buttons, drag and drop ----------
$('btn-gameset').addEventListener('click', () => $('in-gameset').click());
$('in-gameset').addEventListener('change', (e) => {
  const files = (e.target as HTMLInputElement).files;
  if (files?.length) void setGameSet(fileListSource(files));
});
$('btn-model').addEventListener('click', () => $('in-model').click());
async function openModel(f: File) { await setModel(new Uint8Array(await f.arrayBuffer()), f.name); }
$('in-model').addEventListener('change', (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void openModel(f); });

const view = $('view');
view.addEventListener('dragover', (e) => { e.preventDefault(); view.classList.add('over'); });
view.addEventListener('dragleave', () => view.classList.remove('over'));
view.addEventListener('drop', (e) => {
  e.preventDefault();
  view.classList.remove('over');
  const f = e.dataTransfer?.files[0];
  if (f) void openModel(f);
});

const usesMod = (g: VoxelGrid, modId: string) => g.palette.some((n) => n.startsWith(`${modId}:`));
$('chk-chroma').addEventListener('change', (e) => {
  S.chroma = (e.target as HTMLInputElement).checked;
  applyChroma();
  renderPicker();
  run(false);
});
$('chk-aero').addEventListener('change', (e) => {
  S.aero = (e.target as HTMLInputElement).checked;
  applyChroma();
  renderPicker();
  run(false);
});
$('btn-aero-zip').addEventListener('click', () => {
  const files: Record<string, Uint8Array> = {};
  for (const [rel, bytes] of Object.entries(buildAeroShapesFiles())) files[`${AERO_FOLDER_NAME}/${rel}`] = bytes;
  download(new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), 'olekkuts_AeroShapes.zip');
});
$('chk-doors').addEventListener('change', (e) => {
  S.doors = (e.target as HTMLInputElement).checked;
  applyChroma();
  renderPicker();
  run(false);
});
$('btn-doors-zip').addEventListener('click', () => {
  const files: Record<string, Uint8Array> = {};
  for (const [rel, bytes] of Object.entries(buildDoorsFiles())) files[`${DOORS_FOLDER_NAME}/${rel}`] = bytes;
  download(new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), 'olekkuts_Blast_Doors.zip');
});
$('btn-chroma-zip').addEventListener('click', () => {
  const files: Record<string, Uint8Array> = {};
  for (const [rel, bytes] of Object.entries(buildChromaHullFiles())) files[`${CHROMA_FOLDER_NAME}/${rel}`] = bytes;
  download(new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), 'olekkuts_ChromaHull.zip');
});

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

$('btn-save-profile').addEventListener('click', () => download(new Blob([serializeProfile(S.profile)], { type: 'application/json' }), 'spacebox-profile.json'));
$('btn-load-profile').addEventListener('click', () => $('in-profile').click());
$('in-profile').addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try { S.profile = parseProfile(decoder.decode(new Uint8Array(await f.arrayBuffer()))); syncControls(); renderCropValues(); run(false); }
  catch (err) { fail(`Not a valid profile: ${err instanceof Error ? err.message : String(err)}`); }
});

$('meta-desc').addEventListener('input', () => { S.descTouched = true; });
{
  let author = 'Spacebox Modder';
  try { author = localStorage.getItem('spacebox-studio-author') || localStorage.getItem('blockport-author') || author; } catch { /* storage unavailable */ }
  ($('meta-author') as HTMLInputElement).value = author;
}
$('meta-author').addEventListener('input', (e) => { try { localStorage.setItem('spacebox-studio-author', (e.target as HTMLInputElement).value); } catch { /* ignore */ } });

// ---------- export ----------
async function thumbnail(): Promise<{ bytes: Uint8Array; url: string }> {
  const url = viewer.captureClean((src) => {
    const w = 320, h = Math.max(1, Math.round((src.height / src.width) * w));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(src, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.85);
  });
  return { bytes: Uint8Array.from(atob(url.split(',')[1]!), (ch) => ch.charCodeAt(0)), url };
}

let toastTimer = 0;
// Resolves after a paint, or after 60 ms when the tab is in the background and the browser pauses animation frames.
const nextFrame = () => new Promise<void>((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(() => setTimeout(go, 0));
  setTimeout(go, 60);
});
let lastBytes: { bytes: Uint8Array; name: string } | null = null;

function openToast(): void {
  clearTimeout(toastTimer);
  $('toast').classList.add('on');
  $('toast').classList.remove('done');
  ($('toast-note') as HTMLElement).style.display = 'none';
  $('toast-title').className = '';
  $('toast-title').textContent = 'Exporting...';
}

async function progress(pct: number, text: string) {
  ($('toast-bar') as HTMLElement).style.width = `${pct}%`;
  $('toast-step').textContent = `${pct}% - ${text}`;
  await nextFrame(); // let the browser paint before the next heavy step
}

interface ToastDone { file: string; sizeKb: number; blocks: number; chunks: number; thumb: string }
function finishToast(d: ToastDone) {
  $('toast').classList.add('done');
  $('toast-title').textContent = 'Export complete';
  $('toast-title').className = '';
  const noteEl = $('toast-note') as HTMLElement;
  noteEl.textContent = `Downloaded ${d.file} (${num(d.sizeKb)} KB). Move it from your browser downloads into Spacebox/Structures/ (or click "Open folder" in Spacebox's in-game Structures menu).`;
  noteEl.style.display = 'block';
  ($('toast-img') as HTMLImageElement).src = d.thumb;
  $('toast-file').textContent = d.file;
  $('toast-info').textContent = `${num(d.blocks)} blocks in ${num(d.chunks)} chunk${d.chunks === 1 ? '' : 's'}`;
  toastTimer = window.setTimeout(() => {
    $('toast').classList.remove('on', 'done');
    noteEl.style.display = 'none';
  }, 30000);
}
$('toast-x').addEventListener('click', () => {
  $('toast').classList.remove('on', 'done');
  ($('toast-note') as HTMLElement).style.display = 'none';
});
$('toast-dl').addEventListener('click', () => {
  if (lastBytes) download(new Blob([lastBytes.bytes as BlobPart], { type: 'application/octet-stream' }), lastBytes.name);
});

const describe = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

// A standard browser download always works and shows up in the browser's downloads list. (The file picker API is
// blocked by Chrome for folders such as Downloads, where many people keep the game.)
$('btn-export').addEventListener('click', async () => {
  const f = S.final;
  if (!f) return;
  const name = ($('meta-name') as HTMLInputElement).value.trim() || 'Structure';
  const file = (name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Structure') + '.sbs';

  openToast();
  try {
    await progress(20, 'Rendering clean 3D thumbnail...');
    const thumb = await thumbnail();
    await progress(60, 'Packing chunks & compressing .sbs...');
    const bytes = writeSbs(f, {
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'structure',
      name,
      author: ($('meta-author') as HTMLInputElement).value,
      description: ($('meta-desc') as HTMLInputElement).value,
      gameVersion: S.gameSet.version,
      gamesets: [
        S.gameSet.modId,
        ...(usesMod(f, CHROMA_MOD_ID) ? [CHROMA_MOD_ID] : []),
        ...(usesMod(f, AERO_MOD_ID) ? [AERO_MOD_ID] : []),
        ...(usesMod(f, DOORS_MOD_ID) ? [DOORS_MOD_ID] : []),
        ...(S.syncModToShips && studioStore.workspace.modId && studioStore.workspace.modId !== S.gameSet.modId && usesMod(f, studioStore.workspace.modId)
          ? [studioStore.workspace.modId] : []),
      ],
      voidName: `${S.gameSet.modId}:void`,
      picture: thumb.bytes,
    });
    lastBytes = { bytes, name: file };
    await progress(90, 'Starting browser download...');
    download(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), file);
    await progress(100, 'Export complete!');
    finishToast({ file, sizeKb: Math.max(1, Math.round(bytes.length / 1024)), blocks: countBlocks(f), chunks: chunkCount(f), thumb: thumb.url });
    status(`Exported ${file}`);
  } catch (e) {
    $('toast').classList.remove('on', 'done');
    ($('toast-note') as HTMLElement).style.display = 'none';
    fail(`Export failed: ${describe(e)}`);
  }
});

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  if (activeWs !== 'ships') return;
  const t = e.target as HTMLElement;
  if (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'checkbox' && (t as HTMLInputElement).type !== 'range') return;
  if (t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
  if ($('gen-modal').classList.contains('on')) { if (e.key === 'Escape') closeGen(); return; }
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (e.key.toLowerCase() === 'r' && !ctrl && S.tool === 'place') {
    e.preventDefault();
    if (e.shiftKey) S.placeRot = (S.placeRot + 1) % 4; else S.placeDir = (S.placeDir + 1) % 6;
    renderPickerState();
    showGhost();
  }
  if (e.key === 'Escape') setTool('remap');
});
$('btn-undo').addEventListener('click', undo);
$('btn-redo').addEventListener('click', redo);

// ---------- demo ship ----------
async function loadDemo() {
  try {
    status('Loading the demo ship');
    const res = await fetch(`${import.meta.env.BASE_URL}demo/starter_corvette.sbs`);
    if (!res.ok) throw new Error(`Demo file not found (${res.status})`);
    await setModel(new Uint8Array(await res.arrayBuffer()), 'starter_corvette.sbs');
  } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
}
$('btn-demo').addEventListener('click', () => void loadDemo());
if (new URLSearchParams(location.search).has('demo')) void loadDemo();

// ---------- generator ----------
const genEl = {
  preset: $('gen-preset') as HTMLSelectElement, expr: $('gen-expr') as HTMLTextAreaElement, size: $('gen-size') as HTMLSelectElement,
  scale: $('gen-scale') as HTMLInputElement, t: $('gen-t') as HTMLInputElement, layers: $('gen-layers') as HTMLSelectElement,
};
function closeGen() { $('gen-modal').classList.remove('on'); }
function applyPreset() {
  const p = PRESETS.find((x) => x.id === genEl.preset.value);
  genEl.expr.readOnly = !!p?.field;
  if (p) {
    genEl.expr.value = p.field ? `(built-in ${p.name.toLowerCase()} shape)` : p.expr;
    genEl.scale.value = String(p.scale);
    genEl.t.value = String(p.t);
  } else if (genEl.expr.readOnly || genEl.expr.value.startsWith('(built-in')) genEl.expr.value = '';
  $('gen-t-val').textContent = genEl.t.value;
}
genEl.preset.innerHTML = PRESETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('') + '<option value="">Custom expression</option>';
applyPreset();
genEl.preset.addEventListener('change', applyPreset);
genEl.expr.addEventListener('input', () => {
  const p = PRESETS.find((x) => x.id === genEl.preset.value);
  if (p) genEl.preset.value = '';
});
genEl.t.addEventListener('input', () => { $('gen-t-val').textContent = genEl.t.value; });
genEl.size.addEventListener('change', () => { $('gen-custom').style.display = genEl.size.value === 'custom' ? 'block' : 'none'; });
$('btn-generate').addEventListener('click', () => { $('gen-err').textContent = ''; $('gen-modal').classList.add('on'); });
$('gen-cancel').addEventListener('click', closeGen);
$('gen-modal').addEventListener('mousedown', (e) => { if (e.target === $('gen-modal')) closeGen(); });
$('gen-go').addEventListener('click', async () => {
  const btn = $('gen-go') as HTMLButtonElement;
  const n = genEl.size.value === 'custom'
    ? (['gen-x', 'gen-y', 'gen-z'].map((id) => Number(($(id) as HTMLInputElement).value) || 1) as Vec3)
    : ([1, 2, 3].map(() => Number(genEl.size.value)) as Vec3);
  btn.disabled = true;
  btn.textContent = 'Generating...';
  $('gen-err').textContent = '';
  await nextFrame();
  try {
    const preset = PRESETS.find((x) => x.id === genEl.preset.value);
    const g = generate({ expr: genEl.expr.value, preset: preset?.id, size: n, scale: Number(genEl.scale.value) || 1, t: Number(genEl.t.value), layers: genEl.layers.value as LayerMode });
    S.profile.flipZ = false;
    ($('chk-flip') as HTMLInputElement).checked = false;
    const label = g.label === 'Expression' ? 'Generated structure' : g.label;
    useSource(g.grid, `${label}.generated`, { name: label, description: `Generated with Spacebox Studio: ${label}` });
    closeGen();
    status(`Generated ${num(g.blocks)} blocks (${g.grid.size.join('x')} grid)`);
  } catch (e) {
    $('gen-err').textContent = e instanceof Error ? e.message : String(e);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Generate';
  }
});

syncControls();
renderCrop();
renderPicker();
updateGameSetBadge();
updateUndo();

// ---------- dev server shortcut: /?dev loads files named by BLOCKPORT_DEV_* (see vite.config.ts) ----------
if (import.meta.env.DEV && new URLSearchParams(location.search).has('dev')) {
  void (async () => {
    const info = await (await fetch('/__dev/info')).json() as { gameset: boolean; model: string | null };
    if (info.gameset && new URLSearchParams(location.search).get('dev') !== 'model') {
      const files = await (await fetch('/__dev/list')).json() as string[];
      await setGameSet({
        list: () => files,
        read: async (p) => new Uint8Array(await (await fetch(`/__dev/file?p=${encodeURIComponent(p)}`)).arrayBuffer()),
      });
    }
    if (info.model) await setModel(new Uint8Array(await (await fetch('/__dev/model')).arrayBuffer()), info.model);
  })();
}

// ---------- Unified Spacebox Studio Workspace Orchestration ----------
boot?.set(75, 'Preparing editors...');
await nextFrame(); // let the browser paint the progress bar before the remaining setup
let activeWs: WorkspaceTabId = 'mod';
let modHubPanel: ModPackHubPanel | null = null;
let modHubLoading: Promise<ModPackHubPanel> | null = null;
let studioPanel: ModelStudioPanel | null = null;
let studioLoading: Promise<ModelStudioPanel> | null = null;
let modShipsStale = true;

let ribbon: Ribbon | null = null;
let backstage: Backstage | null = null;
let prefsDialog: PreferencesDialog | null = null;
let navPrefs: NavBarPrefs = loadNavPrefs();
const navBars: NavBar[] = [];
const dockManagers: DockManager[] = [];

// Hidden panel controls the ribbon now drives (kept in the DOM for handlers and tests).
{
  const st = document.createElement('style');
  st.id = 'ribbon-hook-css';
  st.textContent = RIBBON_HOOK_CSS;
  document.head.appendChild(st);
}

const WS_TAB_ICON: Record<WorkspaceTabId, string> = { mod: 'modIde', studio: 'studio', ships: 'ship' };
let docTabsSig = '';

/** One title-bar tab per open document; the active one keeps the `#doc-tab-active` / `#doc-tab-name` ids. */
function renderDocTabs() {
  const host = document.getElementById('doc-tabs');
  if (!host) return;
  const tabs = studioStore.hasActiveSession ? studioStore.sessions : [];
  const rows = tabs.map((t) => {
    const on = t.id === studioStore.activeSessionId;
    return { id: t.id, on, title: studioStore.sessionTitle(t), dirty: studioStore.sessionDirty(t), icon: WS_TAB_ICON[on ? activeWs : t.workspaceTab] };
  });
  const sig = JSON.stringify(rows);
  if (sig === docTabsSig && host.querySelector('#doc-tab-new')) return;
  docTabsSig = sig;
  host.innerHTML = rows.map((r) => `
    <div class="doc-tab${r.on ? ' on' : ''}"${r.on ? ' id="doc-tab-active"' : ''} data-session="${r.id}" role="tab" aria-selected="${r.on}" title="${esc(r.title)}">
      ${ribbonIconSvg(r.icon, 13)}
      <span class="doc-tab-title"${r.on ? ' id="doc-tab-name"' : ''}>${esc(r.title)}</span>
      <span class="doc-dirty"${r.on ? ' id="doc-tab-dirty"' : ''} title="Unsaved changes"${r.dirty ? '' : ' hidden'}>&#8226;</span>
      <button type="button" class="doc-tab-close" data-close-session="${r.id}" title="Close ${esc(r.title)}">&times;</button>
    </div>`).join('') + '<button type="button" id="doc-tab-new" class="doc-tab-new" title="New document (opens Start)">+</button>';
}

/** Opens the Start/File backstage; false when it is not mounted yet. */
function openStartScreen(view: 'start' | 'new' | 'recover' = 'start'): boolean {
  if (!backstage) return false;
  void backstage.open(view);
  return true;
}

function updateWorkspaceHeader() {
  const ws = studioStore.workspace;
  renderDocTabs();
  ribbon?.setWorkspace(activeWs);
  const modBtn = $('ctx-mod-btn');
  modBtn.classList.toggle('dirty', studioStore.dirty);
  $('ctx-mod-name').textContent = ws.modName || ws.modId;
  $('ctx-mod-cnt').textContent = `${ws.projects.length} blk`;
  const chkSync = $('chk-sync-mod') as HTMLInputElement;
  if (chkSync.checked !== S.syncModToShips) chkSync.checked = S.syncModToShips;
  document.querySelectorAll('#ws-tabs button[data-ws]').forEach((b) => {
    const on = (b as HTMLButtonElement).dataset.ws === activeWs;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function syncModToShipBuilder(refit = false) {
  applyChroma();
  renderPicker();
  if (S.source) run(refit);
  else viewer.requestRender();
  modShipsStale = false;
}

let staleUpdateShownAt = 0;
function notifyStaleDeploy(context: string): void {
  const now = Date.now();
  if (now - staleUpdateShownAt < 4000) return;
  staleUpdateShownAt = now;
  if (studioStore.hasActiveSession && studioStore.dirty) {
    void studioStore.autosaveNow();
  }
  status(`Update deployed on server; reload to open ${context}`);
  showInfoModal(
    'App Update Available',
    `<p style="margin:0 0 10px">A newer version of <b>${esc(APP_BRAND.name)}</b> was deployed while this tab was open, so <code>${esc(context)}</code> could not load from the previous build.</p>
     <p style="margin:0 0 12px;color:var(--dim)">Your open session is untouched and a browser recovery snapshot (<code>File &gt; Recover</code>) has been saved if you have unsaved edits. Save or export any local changes first if needed, then reload.</p>
     <div style="display:flex;justify-content:flex-end;gap:8px">
       <button type="button" id="app-stale-dismiss">Keep Working</button>
       <button type="button" id="app-stale-reload" class="primary">Reload Now</button>
     </div>`,
  );
  document.getElementById('app-stale-dismiss')?.addEventListener('click', () => document.getElementById('app-info-modal')?.remove());
  document.getElementById('app-stale-reload')?.addEventListener('click', () => location.reload());
}

installChunkRecovery({ onStaleChunk: notifyStaleDeploy });
scheduleChunkWarmup([
  () => import('./mod-hub-panel'),
  () => import('./studio-panel'),
]);

async function ensureModHub(sec?: ModHubSection): Promise<ModPackHubPanel> {
  if (modHubPanel) return modHubPanel;
  if (!modHubLoading) {
    modHubLoading = import('./mod-hub-panel').then(({ ModPackHubPanel: Ctor }) => {
      const p = new Ctor($('ws-mod'), studioStore, {
        onOpenInStudio: (blockIndex, layer, paintMode) => {
          void switchWorkspace('studio', { blockIndex, layer, paintMode });
        },
        onOpenInShips: () => {
          void switchWorkspace('ships');
        },
        onStatus: (msg) => status(msg),
        onError: (msg) => fail(msg),
      });
      modHubPanel = p;
      p.mount(sec);
      return p;
    }).catch((err) => {
      modHubLoading = null;
      if (handleDynamicImportFailure(err, 'Mod IDE', notifyStaleDeploy)) {
        throw err;
      }
      fail(err instanceof Error ? err.message : String(err));
      throw err;
    });
  }
  return modHubLoading;
}

async function ensureStudioPanel(): Promise<ModelStudioPanel> {
  if (studioPanel) return studioPanel;
  if (!studioLoading) {
    studioLoading = import('./studio-panel').then(({ ModelStudioPanel: Ctor }) => {
      const p = new Ctor($('ws-studio'), studioStore, {
        onOpenModPack: (section) => {
          void switchWorkspace('mod', { modSection: section ?? 'overview' });
        },
        onAddToPalette: (project) => {
          S.syncModToShips = true;
          ($('chk-sync-mod') as HTMLInputElement).checked = true;
          modShipsStale = true;
          void switchWorkspace('ships').then(() => {
            const blkId = project.meta.blockId;
            const targetKey = project.meta.isPatch
              ? (S.gameSet.blocks.find((b) => b.localId === blkId)?.id ?? blkId)
              : `${studioStore.workspace.modId}:${blkId}`;
            if (S.gameSet.byId.has(targetKey)) {
              S.placeId = targetKey;
              renderPicker();
            }
            status(`Synced ${studioStore.workspace.modName} (${studioStore.workspace.projects.length} blocks) to Ship Builder — selected ${targetKey}`);
          });
        },
        onStatus: (msg) => status(msg),
        onError: (msg) => fail(msg),
        onClose: () => { void switchWorkspace('mod'); },
      });
      studioPanel = p;
      return p;
    }).catch((err) => {
      studioLoading = null;
      if (handleDynamicImportFailure(err, '3D Design Studio', notifyStaleDeploy)) {
        throw err;
      }
      fail(err instanceof Error ? err.message : String(err));
      throw err;
    });
  }
  return studioLoading;
}

async function switchWorkspace(
  tab: WorkspaceTabId,
  opts?: { blockIndex?: number; layer?: TextureLayer; paintMode?: boolean; modSection?: ModHubSection; updateHash?: boolean },
): Promise<void> {
  if (opts?.blockIndex !== undefined && opts.blockIndex >= 0 && opts.blockIndex < studioStore.workspace.projects.length) {
    studioStore.activeBlockIndex = opts.blockIndex;
    const p = studioStore.project;
    studioStore.selectedPartId = p.elements[0]?.id ?? null;
    if (opts.layer) studioStore.activeLayer = opts.layer;
    studioStore.notify('block');
  } else if (opts?.layer) {
    studioStore.activeLayer = opts.layer;
  }

  activeWs = tab;
  studioStore.activeWorkspaceTab = tab;
  $('ws-mod').classList.toggle('on', tab === 'mod');
  $('ws-studio').classList.toggle('on', tab === 'studio');
  $('ws-ships').classList.toggle('on', tab === 'ships');
  updateWorkspaceHeader();

  if (opts?.updateHash !== false) {
    const nextHash = `#${tab}`;
    if (window.location.hash !== nextHash) window.history.replaceState(null, '', nextHash);
  }

  if (modHubPanel && tab !== 'mod') modHubPanel.setActive(false);
  if (studioPanel && tab !== 'studio') studioPanel.setActive(false);
  if (tab !== 'ships') viewer.setActive?.(false);

  if (tab === 'mod') {
    try {
      const p = await ensureModHub(opts?.modSection);
      if (activeWs === 'mod') p.setActive(true, opts?.modSection);
    } catch {
      return;
    }
  } else if (tab === 'studio') {
    try {
      const p = await ensureStudioPanel();
      if (activeWs === 'studio') p.setActive(true);
      if (opts?.paintMode) p.enterPaintMode(opts.layer);
      mountStudioChrome();
    } catch {
      return;
    }
  } else if (tab === 'ships') {
    viewer.setActive?.(true);
    mountShipsChrome();
    if (modShipsStale) syncModToShipBuilder(false);
    else viewer.requestRender();
    requestAnimationFrame(() => viewer.requestRender());
  }
  // The panel is mounted now: light up the ribbon toggles that mirror its state.
  requestAnimationFrame(() => { ribbon?.refresh(); for (const n of navBars) n.refresh(); });
}

let studioChromeMounted = false;
/** 3D Studio: navigation bar in the viewport and dockable tool windows. */
function mountStudioChrome() {
  if (studioChromeMounted) return;
  const root = document.getElementById('ws-studio');
  const vp = document.getElementById('st-vp-dock')?.parentElement as HTMLElement | null;
  if (!root || !vp) return;
  studioChromeMounted = true;
  navBars.push(new NavBar(vp, 'studio', navPrefs));
  const cols = Array.from(root.querySelectorAll<HTMLElement>('.st-main > .st-col'));
  const bottom = document.createElement('div');
  bottom.className = 'dock-zone-bottom';
  vp.appendChild(bottom);
  const dm = new DockManager(root, 'studio', { left: cols[0], right: cols[cols.length - 1], bottom }, {
    onChange: () => { requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); },
    // A column left without windows gives its width to the 3D viewport (`.st-main.dock-empty-c1` etc.).
    columns: { c1: cols[0], c2: cols.length > 2 ? cols[1] : null, c4: cols[cols.length - 1] },
  });
  const box = (sel: string) => (root.querySelector(sel)?.closest('.box') as HTMLElement | null);
  const reg = (id: string, title: string, nodes: Array<HTMLElement | null>) => {
    const list = nodes.filter((n): n is HTMLElement => Boolean(n));
    if (list.length === nodes.length) dm.register(id, title, list);
  };
  reg('st-blocks', 'Project Blocks', [box('#st-block-filter'), root.querySelector<HTMLElement>('#st-blocks')]);
  reg('st-textures', 'Textures', [root.querySelector<HTMLElement>('#st-tex-box')]);
  reg('st-uv', 'Texture & UV Editor', [root.querySelector<HTMLElement>('#st-pane-uv')]);
  reg('st-outliner', 'Parts Outliner', [box('#st-outliner')]);
  // History: the clickable undo / redo timeline of the active block, a tab next to the Parts Outliner.
  const olBox = box('#st-outliner');
  if (olBox?.parentElement) {
    const hist = document.createElement('div');
    hist.className = 'box';
    hist.id = 'st-history-box';
    hist.innerHTML = '<div class="st-rowhead"><h2>History</h2><small class="muted" id="st-history-count"></small></div><div id="st-history" class="st-history" role="list"></div>';
    olBox.parentElement.insertBefore(hist, olBox.nextSibling);
    reg('st-history', 'History', [hist]);
    dm.setDefaultTab('st-history', 'st-outliner');
    const list = hist.querySelector('#st-history') as HTMLElement;
    const render = () => {
      const t = studioStore.historyTimeline();
      const when = (at?: number) => (at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
      const rows: string[] = [];
      rows.push(`<div class="hist-row${t.past.length === 0 ? ' cur' : ''}" data-hist="${t.past.length}"><span class="hist-dot"></span><span>Opened ${esc(studioStore.project.meta.name || studioStore.project.meta.blockId)}</span></div>`);
      t.past.forEach((e, i) => rows.push(`<div class="hist-row${i === t.past.length - 1 ? ' cur' : ''}" data-hist="${t.past.length - 1 - i}"><span class="hist-dot"></span><span>${esc(e.label)} ${i + 1}${e.parts !== undefined ? ` <small>${e.parts} parts before</small>` : ''}</span><small>${when(e.at)}</small></div>`));
      for (let i = 0; i < t.future; i++) rows.push(`<div class="hist-row redo" data-hist="${-(i + 1)}"><span class="hist-dot"></span><span>Redo step ${i + 1}</span></div>`);
      list.innerHTML = rows.join('');
      const cnt = hist.querySelector('#st-history-count');
      if (cnt) cnt.textContent = `${t.past.length} steps`;
    };
    // data-hist: >0 = undo that many steps, <0 = redo that many.
    list.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-hist]');
      if (!row) return;
      const n = Number(row.dataset.hist);
      for (let i = 0; i < Math.abs(n); i++) if (!(n > 0 ? studioStore.undo('studio') : studioStore.redo('studio'))) break;
      render();
      status(n > 0 ? `Undid ${n} step${n === 1 ? '' : 's'}` : n < 0 ? `Redid ${-n} step${n === -1 ? '' : 's'}` : 'Already at this step');
    });
    studioStore.subscribe(() => render());
    studioStore.onWorkChange(() => render());
    render();
  }
  reg('st-transform', 'Transform', [box('#st-el-props')]);
  reg('st-blockdef', 'Spacebox Block', [box('#st-form-fields')]);
  // One window with Transform | Spacebox Block tabs; the old Parts / Spacebox Block switch now focuses these tabs.
  dm.setDefaultTab('st-blockdef', 'st-transform');
  root.addEventListener('st:focus-panel', (e) => dm.focus((e as CustomEvent<string>).detail));
  dm.restore();
  dockManagers.push(dm);
}

let shipsChromeMounted = false;
/** Ship & World Builder: navigation bar over the 3D view and dockable side boxes. */
function mountShipsChrome() {
  if (shipsChromeMounted) return;
  const root = document.getElementById('ws-ships');
  const view = document.getElementById('view');
  if (!root || !view) return;
  shipsChromeMounted = true;
  navBars.push(new NavBar(view, 'ships', navPrefs));
  const left = root.querySelector<HTMLElement>('aside.left');
  const right = root.querySelector<HTMLElement>('aside.right');
  const bottom = document.createElement('div');
  bottom.className = 'dock-zone-bottom';
  view.appendChild(bottom);
  const dm = new DockManager(root, 'ships', { left: left ?? undefined, right: right ?? undefined, bottom }, {
    columns: { shl: left, shr: right },
  });
  const leftBox = left?.querySelector<HTMLElement>(':scope > .box') ?? null;
  const rows = document.getElementById('rows');
  if (leftBox && rows) dm.register('sh-blocks', 'Blocks in the structure', [leftBox, rows]);
  const titles = ['sh-remap', 'sh-profile', 'sh-crop', 'sh-info'];
  Array.from(right?.querySelectorAll<HTMLElement>(':scope > .box') ?? []).forEach((b, i) => {
    dm.register(titles[i] ?? `sh-box-${i}`, b.querySelector('h2')?.textContent?.trim() || `Panel ${i + 1}`, [b]);
  });
  dm.restore();
  dockManagers.push(dm);
}

studioStore.onWorkChange((working, label) => {
  const dot = document.getElementById('app-state-dot');
  const text = document.getElementById('app-state-text');
  const pill = document.getElementById('app-state-pill');
  const recentAutosave = studioStore.lastAutosaveAt > 0 && Date.now() - studioStore.lastAutosaveAt < 30000;
  const msg = working ? (label ? `Applying: ${label}...` : 'Applying changes...') : recentAutosave ? 'Autosaved · Ready' : 'Ready';
  if (dot) dot.style.background = working ? '#d9a54c' : '#68b86a';
  if (text) { text.textContent = msg; text.style.color = working ? '#d9a54c' : ''; }
  if (pill) pill.classList.toggle('busy', working);
  // Studio edits mark the store dirty without a notify: keep the document tab's unsaved dot current.
  updateWorkspaceHeader();
});

studioStore.subscribe((kind) => {
  updateWorkspaceHeader();
  updateGameSetBadge();
  if (kind !== 'saved' && kind !== 'block') {
    modShipsStale = true;
    if (activeWs === 'ships' && S.syncModToShips) syncModToShipBuilder(false);
    else if (activeWs !== 'ships' && studioStore.dirty) status('Unsaved mod edits — Export or Save Folder');
  }
});

$('ws-tabs').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-ws]') as HTMLButtonElement | null;
  if (btn?.dataset.ws) void switchWorkspace(btn.dataset.ws as WorkspaceTabId);
});
$('ctx-mod-btn').addEventListener('click', () => void switchWorkspace('mod', { modSection: 'overview' }));
$('chk-sync-mod').addEventListener('change', (e) => {
  S.syncModToShips = (e.target as HTMLInputElement).checked;
  modShipsStale = true;
  if (activeWs === 'ships') syncModToShipBuilder(false);
  status(S.syncModToShips
    ? `Included ${studioStore.workspace.modName} blocks in Ship Builder palette`
    : 'Custom Mod Pack blocks hidden from Ship Builder');
});

// Attach splitters to Workspace 3 (#ws-ships) and wire collapsible boxes / scrubbable inputs
let shipsLeftSplitter: Splitter | null = null;
let shipsRightSplitter: Splitter | null = null;
{
  const shipsMain = document.querySelector<HTMLElement>('#ws-ships main');
  const leftAside = document.querySelector<HTMLElement>('#ws-ships aside.left');
  const rightAside = document.querySelector<HTMLElement>('#ws-ships aside.right');
  if (shipsMain && leftAside) {
    shipsLeftSplitter = new Splitter({
      id: 'ships-left',
      container: shipsMain,
      targetPanel: leftAside,
      cssVar: '--ships-left-w',
      defaultPx: 290,
      minPx: 160,
      maxPx: 540,
      direction: 'left',
      onResize: () => viewer.requestRender(),
    });
  }
  if (shipsMain && rightAside) {
    shipsRightSplitter = new Splitter({
      id: 'ships-right',
      container: shipsMain,
      targetPanel: rightAside,
      cssVar: '--ships-right-w',
      defaultPx: 320,
      minPx: 180,
      maxPx: 560,
      direction: 'right',
      onResize: () => viewer.requestRender(),
    });
  }
  attachCollapsibleBoxes(document.body);
  attachNumericScrubbing(document.body);
}

// Mount Top Desktop Application Menu Bar
{
  let newModTargetVersion: SpaceboxVersionId = DEFAULT_VERSION_ID;
  const syncStatusTargetVersion = () => {
    const el = document.getElementById('status-target-ver');
    if (el) el.textContent = `Target: ${getVersionProfile(studioStore.targetVersion).label}`;
  };
  studioStore.subscribe((kind) => {
    if (kind === 'workspace' || kind === 'meta') syncStatusTargetVersion();
  });
  studioStore.onSessionChange(() => syncStatusTargetVersion());
  syncStatusTargetVersion();

  const triggerMenuAction = (action: MenuActionId) => {
    if (handleUiScaleAction(action)) return;
    switch (action) {
      // File
      case 'file:new-mod':
        void switchWorkspace('mod', { modSection: 'overview' }).then(() => {
          studioStore.loadBlankMod(newModTargetVersion);
          status(`Created new blank Mod Workspace (${getVersionProfile(newModTargetVersion).label})`);
        });
        break;
      case 'file:open-folder':
        void switchWorkspace('mod').then(() => {
          const btn = document.getElementById('mh-open-dir') as HTMLButtonElement | null;
          if (btn) btn.click();
          else (document.getElementById('mh-in-folder') as HTMLInputElement | null)?.click();
        });
        break;
      case 'file:demo-mechworks':
        void switchWorkspace('mod', { modSection: 'overview' }).then(() => {
          studioStore.loadDemoMechWorks();
          status('Loaded MechWorks Demo Workspace');
        });
        break;
      case 'file:save-folder':
        void switchWorkspace('mod').then(() => {
          (document.getElementById('mh-save-dir') as HTMLButtonElement | null)?.click();
        });
        break;
      case 'file:load-gameset':
        $('in-gameset').click();
        break;
      case 'file:load-default-online':
        void loadDevGameSetSafe();
        break;
      case 'file:open-structure':
        void switchWorkspace('ships').then(() => $('in-model').click());
        break;
      case 'file:import-model':
        void switchWorkspace('studio').then(() => {
          (document.getElementById('st-in-import') as HTMLInputElement | null)?.click();
        });
        break;
      case 'file:export-mod-zip':
        try {
          status(studioStore.exportZip());
        } catch (err) {
          fail(err instanceof Error ? err.message : String(err));
        }
        break;
      case 'file:export-sbs':
        void switchWorkspace('ships').then(() => $('btn-export').click());
        break;

      // Edit
      case 'edit:undo':
        if (activeWs === 'ships') {
          $('btn-undo').click();
        } else {
          if (runStoreHistory(studioStore, activeWs, 'undo')) {
            status('Undo');
          } else {
            status('Nothing to undo');
          }
        }
        break;
      case 'edit:redo':
        if (activeWs === 'ships') {
          $('btn-redo').click();
        } else {
          if (runStoreHistory(studioStore, activeWs, 'redo')) {
            status('Redo');
          } else {
            status('Nothing to redo');
          }
        }
        break;
      case 'edit:reset-remaps':
        void switchWorkspace('ships').then(() => {
          (document.getElementById('btn-reset-rules') as HTMLButtonElement | null)?.click();
        });
        break;
      case 'edit:auto-unwrap-uvs':
        void switchWorkspace('studio').then(() => {
          (document.getElementById('st-unwrap') as HTMLButtonElement | null)?.click();
        });
        break;
      case 'edit:bake-rotation':
        void switchWorkspace('studio').then(() => {
          (document.querySelector('button[data-qact="rot-bake"]') as HTMLButtonElement | null)?.click();
        });
        break;

      // View
      case 'view:cam-fit':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="fit"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="iso"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:cam-front':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="front"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="front"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:cam-top':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="top"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="top"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:cam-side':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="side"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="side"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:cam-iso':
        if (activeWs === 'ships') (document.querySelector('#cams button[data-view="iso"]') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.querySelector('#st-cam-btns button[data-cam="iso"]') as HTMLButtonElement | null)?.click();
        break;
      case 'view:toggle-autorotate':
        if (activeWs === 'ships') (document.getElementById('cam-rotate') as HTMLButtonElement | null)?.click();
        else if (activeWs === 'studio') (document.getElementById('st-auto-rot') as HTMLButtonElement | null)?.click();
        break;
      case 'view:toggle-wireframe':
        if (activeWs === 'studio') (document.getElementById('st-wire-vis') as HTMLButtonElement | null)?.click();
        else void switchWorkspace('studio').then(() => (document.getElementById('st-wire-vis') as HTMLButtonElement | null)?.click());
        break;
      case 'view:preview-inactive':
        if (activeWs === 'studio') {
          (document.getElementById('st-prev-state') as HTMLButtonElement | null)?.click();
        } else {
          const chk = document.getElementById('blk-preview-inactive-toggle') as HTMLInputElement | null;
          if (chk) {
            chk.checked = !chk.checked;
            chk.dispatchEvent(new Event('change'));
          }
        }
        break;

      // Window
      case 'window:toggle-left':
        if (activeWs === 'ships') shipsLeftSplitter?.toggleCollapsed();
        else if (activeWs === 'studio') Splitter.toggleById('studio-col1');
        else Splitter.toggleById('mod-nav');
        break;
      case 'window:toggle-right':
        if (activeWs === 'ships') shipsRightSplitter?.toggleCollapsed();
        else if (activeWs === 'studio') document.querySelector<HTMLElement>('.ui-splitter[data-splitter-id="studio-col4"]')?.dispatchEvent(new MouseEvent('dblclick'));
        break;
      case 'window:reset-layout':
        for (const dm of dockManagers) dm.resetLayout();
        Splitter.resetAll();
        viewer.requestRender();
        status('Window layout reset: every panel is back in its default dock');
        break;
      case 'app:preferences':
        prefsDialog?.open('general');
        break;
      case 'window:reset-splitters':
        Splitter.resetAll();
        viewer.requestRender();
        status('Reset all panel splitter widths to default');
        break;

      // Tools
      case 'tools:generate-sdf':
        void switchWorkspace('ships').then(() => $('btn-generate').click());
        break;
      case 'tools:compile-atlas':
        void switchWorkspace('mod', { modSection: 'atlases' }).then(() => {
          studioStore.cachedAtlas = null;
          studioStore.getAtlas();
          status('Compiled texture atlases (Active, Emissions, Items)');
        });
        break;
      case 'tools:export-wiki-pack':
        if (!isWikiAddonActiveForWorkspace(loadWikiAddonPrefs(), studioStore.workspace.extendsMod)) {
          status('MediaWiki Exporter add-on is disabled for this workspace (configure in Preferences > Add-ons).');
          break;
        }
        try {
          status(exportWikiPackZip(studioStore, true));
        } catch (err) {
          fail(err instanceof Error ? err.message : String(err));
        }
        break;
      case 'tools:toggle-sync-mod': {
        const chk = $('chk-sync-mod') as HTMLInputElement;
        chk.checked = !chk.checked;
        chk.dispatchEvent(new Event('change'));
        break;
      }

      // Help
      case 'help:shortcuts': {
        const preset = loadStudioKeymap();
        const rows = studioShortcutsForPreset(preset);
        showInfoModal(
          `Keyboard Shortcuts (3D Studio: ${preset === 'blender' ? 'Blender' : 'Default'})`,
          `<div style="display:grid;grid-template-columns:150px 1fr;gap:6px 12px">
            ${rows.map(([k, v]) => `<kbd>${esc(k)}</kbd><span>${esc(v)}</span>`).join('')}
          </div>`,
        );
        break;
      }
      case 'help:schema-rules': {
        const prof = getVersionProfile(studioStore.targetVersion);
        const val = studioStore.validateActiveWorkspace();
        const mig = studioStore.targetVersion === '0.1.5.1' && canMigrate('0.1.5.1', '0.1.6')
          ? previewMigration(studioStore.getValidationInput(), '0.1.5.1', '0.1.6')
          : null;
        const escHtml = escapeHtml;
        const diagHtml = val.diagnostics.length === 0
          ? `<div style="color:var(--ok);margin-bottom:10px;">All active workspace entries pass ${prof.label} schema validation (0 errors, 0 warnings).</div>`
          : `<div style="margin-bottom:10px;">
              <div style="margin-bottom:6px;font-weight:600;">Active Workspace Diagnostics (${val.counts.error} errors, ${val.counts.warning} warnings, ${val.counts.deprecated} deprecated):</div>
              <div style="max-height:210px;overflow:auto;display:grid;gap:4px;">
                ${val.diagnostics.slice(0, 40).map((d) => `<div style="padding:4px 6px;background:var(--panel2);border-left:2px solid ${d.severity === 'error' ? 'var(--bad)' : 'var(--warn)'};font-size:11.5px;">
                  <b>${d.severity.toUpperCase()}</b> <code>${escHtml(d.entityId)}${d.field ? `.${escHtml(d.field)}` : ''}</code>: ${escHtml(d.message)}
                  ${d.suggestion ? `<div style="color:var(--dim);font-size:11px;">Hint: ${escHtml(d.suggestion)}</div>` : ''}
                </div>`).join('')}
              </div>
            </div>`;
        const migHtml = mig && mig.changes.length > 0
          ? `<div style="margin-bottom:10px;padding:6px 8px;background:var(--panel2);border:1px solid var(--line2);font-size:11.5px;"><b>0.1.5.1 -> 0.1.6 Migration Preview:</b> ${mig.changes.length} planned update(s) ready for Epoch 1 migrator.</div>`
          : '';
        showInfoModal(
          `${prof.label} Schema Rules & Validation`,
          `${diagHtml}${migHtml}
          <ul style="margin:0;padding-left:18px;display:grid;gap:6px">
            <li><b>Active Profile:</b> <code>${prof.id}</code> (${prof.blockTypes.length} block types, ${prof.itemTypes.length} item types, ${prof.components.length} components, ${prof.mobBehaviours.length} mob behaviours).</li>
            <li><b>Block Name / Description:</b> Max 20 / 72 chars; Mass &amp; Durability <code>1..255</code>; PowerToDrill <code>0..255</code>.</li>
            <li><b>3D Bounds:</b> Volumetric <code>.obj</code> vertices fit within <code>[-0.5, 0.5]</code> (centered) or <code>[0, 1]</code> (Spacebox patch convention).</li>
            <li><b>Textures:</b> <code>16px..1024px</code> PNG (Active, Inactive, and Emissions glow layer; <code>4096px</code> atlases).</li>
          </ul>`,
        );
        break;
      }
      case 'help:welcome':
        (openStartScreen() || void welcome.open());
        break;
      case 'help:github':
        window.open('https://github.com/PasterLak/SpaceboxModding', '_blank', 'noopener,noreferrer');
        break;
    }
  };

  const loadDevGameSet = async () => {
    const files = await (await fetch('/__dev/list')).json() as string[];
    await setGameSet({
      list: () => files,
      read: async (p) => new Uint8Array(await (await fetch(`/__dev/file?p=${encodeURIComponent(p)}`)).arrayBuffer()),
    });
  };
  const loadDevGameSetSafe = async () => {
    let dev = false;
    if (import.meta.env.DEV) {
      try { dev = !!((await (await fetch('/__dev/info')).json()) as { gameset?: boolean }).gameset; } catch { dev = false; }
    }
    if (dev) {
      try { await loadDevGameSet(); return; } catch { /* fall through to remote mirror */ }
    }
    try {
      const res = await fetchRemoteDefaultGameSet({ onStatus: status });
      await setGameSet(res.src);
      rememberRecent(`Spacebox Default (${res.version})`, 'load-dev-gameset');
      void switchWorkspace('mod', { modSection: 'overview' });
      status(
        `Spacebox ${res.version} Default GameSet loaded (${studioStore.workspace.projects.length} blocks, ${studioStore.entities.items.size} items${res.fromCache ? ', cached' : ''})`,
      );
      return;
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    }
    triggerMenuAction('file:load-gameset');
  };
  const welcome = new WelcomeModal(
    (a: WelcomeAction) => {
      switch (a) {
        case 'open-gameset': triggerMenuAction('file:load-gameset'); break;
        case 'open-extension': triggerMenuAction('file:open-folder'); break;
        case 'new-extension': triggerMenuAction('file:new-mod'); break;
        case 'load-mechworks': triggerMenuAction('file:demo-mechworks'); break;
        case 'open-studio': void switchWorkspace('studio'); break;
        case 'open-ships': void switchWorkspace('ships'); break;
        case 'load-dev-gameset': void loadDevGameSetSafe(); break;
        case 'demo-ship': void switchWorkspace('ships').then(() => loadDemo()); break;
      }
    },
    async () => {
      if (!import.meta.env.DEV) return false;
      const info = await (await fetch('/__dev/info')).json() as { gameset?: boolean };
      return !!info.gameset;
    },
  );
  document.querySelector('header .brand')?.addEventListener('click', () => (openStartScreen() || void welcome.open()));
  (document.querySelector('header .brand') as HTMLElement | null)?.setAttribute('style', 'cursor:pointer');
  studioStore.subscribe((kind) => {
    if (kind !== 'workspace') return;
    const w = studioStore.workspace;
    if (w.config && w.projects.length > 0) rememberRecent(w.modName || w.modId, w.extendsMod === 'empty' ? 'open-gameset' : 'open-extension');
  });

  const menuEl = document.getElementById('app-menubar');
  if (menuEl) {
    new DesktopMenuBar(menuEl, { onAction: triggerMenuAction });
  }

  document.getElementById('hdr-ui-scale-down')?.addEventListener('click', () => triggerMenuAction('view:ui-scale-down'));
  document.getElementById('hdr-ui-scale-up')?.addEventListener('click', () => triggerMenuAction('view:ui-scale-up'));
  document.getElementById('hdr-ui-scale-reset')?.addEventListener('click', () => triggerMenuAction('view:ui-scale-reset'));
  applyUiScale(loadUiScale(), false);
  document.getElementById('hdr-quick-open')?.addEventListener('click', () => triggerMenuAction('file:open-folder'));
  document.getElementById('hdr-quick-save')?.addEventListener('click', () => triggerMenuAction('file:save-folder'));
  document.getElementById('hdr-quick-export')?.addEventListener('click', () => {
    if (activeWs === 'ships') triggerMenuAction('file:export-sbs');
    else triggerMenuAction('file:export-mod-zip');
  });
  // ---- CAD chrome: ribbon, Start/File backstage, document tab, command search, global shortcuts ----
  const ribbonEl = document.getElementById('app-ribbon');
  if (ribbonEl) {
    ribbon = new Ribbon(ribbonEl, {
      onWorkspace: (ws) => void switchWorkspace(ws),
      onAction: (a) => {
        if (a === 'studio:toggle-uv-pane') {
          const main = document.querySelector('#ws-studio .st-main');
          const hidden = main?.classList.toggle('uv-hidden') ?? false;
          window.dispatchEvent(new Event('resize'));
          status(hidden ? '2D UV pane hidden: full-width 3D viewport' : '2D UV pane shown');
        } else if (a === 'app:preferences-layout') {
          prefsDialog?.open('layout');
        } else {
          triggerMenuAction(a as MenuActionId);
        }
      },
      onStatus: status,
      prefs: loadRibbonPrefs(),
      searchEl: document.getElementById('hdr-search'),
    });
    ribbon.setWorkspace(activeWs);
    // Keep toggle/disabled states in step with the panels.
    const refresh = () => requestAnimationFrame(() => { ribbon?.refresh(); for (const n of navBars) n.refresh(); });
    document.getElementById('ws-stage')?.addEventListener('click', refresh, true);
    document.getElementById('ws-stage')?.addEventListener('change', refresh, true);
    studioStore.subscribe(refresh);
  }

  /** The next workspace load from the Start screen opens in a new document tab (or switches to it when open). */
  const inNewTab = () => { if (studioStore.hasActiveSession) studioStore.openNextInNewTab = true; };
  const runWelcomeAction = (a: WelcomeAction) => {
    if (a === 'open-gameset' || a === 'open-extension' || a === 'load-mechworks' || a === 'load-dev-gameset' || a === 'new-extension') inNewTab();
    switch (a) {
      case 'open-gameset': triggerMenuAction('file:load-gameset'); break;
      case 'open-extension': triggerMenuAction('file:open-folder'); break;
      case 'new-extension': triggerMenuAction('file:new-mod'); break;
      case 'load-mechworks': triggerMenuAction('file:demo-mechworks'); break;
      case 'open-studio': void switchWorkspace('studio'); break;
      case 'open-ships': void switchWorkspace('ships'); break;
      case 'load-dev-gameset': void loadDevGameSetSafe(); break;
      case 'demo-ship': openDemoShip(); break;
    }
  };

  const openDemoShip = () => {
    if (studioStore.hasActiveSession) studioStore.createNewSessionTab({ title: 'Starter Corvette Mk1', workspaceTab: 'ships' });
    else studioStore.hasActiveSession = true;
    void switchWorkspace('ships').then(() => loadDemo());
  };

  // Sample card icons: the packs' own icon.png, plus procedural PNGs for the GameSet and the demo ship.
  const sampleIcons: Partial<Record<BackstageSample, string>> = {};
  const pngUrl = (b: Uint8Array | undefined) => (b ? URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/png' })) : undefined);
  setTimeout(() => {
    const put = (k: BackstageSample, f: () => Uint8Array | undefined) => {
      try { const u = pngUrl(f()); if (u) sampleIcons[k] = u; } catch { /* keep the vector art */ }
    };
    put('mechworks', () => mechworksIconPng());
    put('doors', () => buildDoorsFiles()['icon.png']);
    put('aero', () => buildAeroShapesFiles()['icon.png']);
    put('chroma', () => buildChromaHullFiles()['icon.png']);
    put('default', () => defaultGameSetIconPng());
    put('corvette', () => corvetteIconPng());
    backstage?.refreshIcons();
    if (import.meta.env.DEV) {
      void fetch('/__dev/info')
        .then(async (infoRes) => {
          if (!infoRes.ok) return;
          const info = (await infoRes.json()) as { gameset?: boolean };
          if (!info.gameset) return;
          const listRes = await fetch('/__dev/list');
          if (!listRes.ok) return;
          const list = (await listRes.json()) as string[];
          if (!Array.isArray(list) || !list.includes('icon.png')) return;
          const r = await fetch('/__dev/file?p=icon.png');
          if (!r.ok || !(r.headers.get('content-type') ?? 'image/png').includes('png')) return;
          const b = new Uint8Array(await r.arrayBuffer());
          if (b[0] === 0x89 && b[1] === 0x50) { sampleIcons.default = pngUrl(b)!; backstage?.refreshIcons(); }
        })
        .catch(() => { /* no dev GameSet */ });
    }
  }, 50);

  const loadPack = (label: string, files: Record<string, Uint8Array>) => {
    inNewTab();
    void switchWorkspace('mod', { modSection: 'overview' }).then(() => {
      studioStore.replaceWorkspace(importWorkspaceFromFiles(files), null);
      rememberRecent(label, 'open-extension');
      status(`Loaded ${label} (${studioStore.workspace.projects.length} blocks)`);
    });
  };

  /** Import from the Start screen: structures go to Ships, meshes/models/textures to the 3D Studio. */
  const importAnyFile = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.sbs,.schem,.litematic,.schematic,.nbt,.mcstructure,.obj,.bbmodel,.json,.png';
    inp.addEventListener('change', () => {
      const f = inp.files?.[0];
      if (!f) return;
      const structure = /\.(sbs|schem|litematic|schematic|nbt|mcstructure)$/i.test(f.name);
      const targetId = structure ? 'in-model' : 'st-in-import';
      void switchWorkspace(structure ? 'ships' : 'studio').then(() => {
        const target = document.getElementById(targetId) as HTMLInputElement | null;
        if (!target) return;
        const dt = new DataTransfer();
        dt.items.add(f);
        target.files = dt.files;
        target.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
    inp.click();
  };

  const backstageEl = document.getElementById('backstage');
  if (backstageEl) {
    backstage = new Backstage(backstageEl, {
      projectName: () => {
        const cur = studioStore.sessions.find((t) => t.id === studioStore.activeSessionId);
        return cur ? studioStore.sessionTitle(cur) : 'Untitled';
      },
      hasSession: () => studioStore.hasActiveSession,
      sampleIcons: () => sampleIcons,
      onPreferences: () => prefsDialog?.open('general'),
      getNewModVersion: () => newModTargetVersion,
      setNewModVersion: (v) => { newModTargetVersion = v; },
      onNew: (kind) => {
        if (kind === 'mod') {
          if (studioStore.hasActiveSession) {
            studioStore.createNewSessionTab({ title: undefined, targetVersion: newModTargetVersion });
            void switchWorkspace('mod', { modSection: 'overview' });
            status(`New blank mod opened (${getVersionProfile(newModTargetVersion).label})`);
          } else triggerMenuAction('file:new-mod');
        } else if (kind === 'block') {
          if (studioStore.hasActiveSession) studioStore.createNewSessionTab({ workspaceTab: 'studio', targetVersion: newModTargetVersion });
          else studioStore.loadBlankMod(newModTargetVersion);
          void switchWorkspace('studio').then(() => (document.getElementById('st-new-block') as HTMLButtonElement | null)?.click());
        } else if (kind === 'open') { inNewTab(); triggerMenuAction('file:open-folder'); }
        else { studioStore.hasActiveSession = true; importAnyFile(); }
      },
      onSave: () => triggerMenuAction('file:save-folder'),
      onSaveAs: () => triggerMenuAction('file:export-mod-zip'),
      onExport: () => {
        if (activeWs === 'ships') triggerMenuAction('file:export-sbs');
        else if (activeWs === 'studio') (document.getElementById('st-btn-obj') as HTMLButtonElement | null)?.click();
        else triggerMenuAction('file:export-mod-zip');
      },
      onModProperties: () => void switchWorkspace('mod', { modSection: 'overview' }),
      onSample: (key) => {
        if (key === 'mechworks') { inNewTab(); triggerMenuAction('file:demo-mechworks'); }
        else if (key === 'doors') loadPack(DOORS_FOLDER_NAME, buildDoorsFiles());
        else if (key === 'aero') loadPack(AERO_FOLDER_NAME, buildAeroShapesFiles());
        else if (key === 'chroma') loadPack(CHROMA_FOLDER_NAME, buildChromaHullFiles());
        else if (key === 'corvette') openDemoShip();
        else { inNewTab(); void loadDevGameSetSafe(); }
      },
      onRecent: (entry) => runWelcomeAction(entry.action),
      listRecover: () => studioStore.autosaves.list(),
      onRestore: async (id) => {
        const meta = await studioStore.restoreAutosave(id);
        if (meta) status(`Restored "${meta.modName}" from ${new Date(meta.at).toLocaleString()}`);
        else fail('That recovery snapshot could not be read');
      },
      onDownload: async (id) => {
        const z = await studioStore.autosaveZip(id);
        if (z) download(new Blob([z.bytes as BlobPart], { type: 'application/zip' }), z.name);
      },
      onDelete: async (id) => { await studioStore.autosaves.remove(id); status('Recovery snapshot deleted'); },
      getUiScale: () => getUiScale(),
      setUiScale: (v) => { applyUiScale(v); window.dispatchEvent(new Event('resize')); },
      getAutosave: () => isAutosaveEnabled(),
      setAutosave: (v) => setAutosaveEnabled(v),
      getShowStart: () => shouldShowWelcomeOnStartup(),
      setShowStart: (v) => setShowWelcomeOnStartup(v),
      shortcuts: () => [
        ['Ctrl+N', 'New (Start screen)'], ['Ctrl+O', 'Open a Mod or GameSet folder'], ['Ctrl+S', 'Save folder'],
        ['Ctrl+Shift+S', 'Save As (.zip)'], ['Ctrl+,', 'Preferences'], ['Esc', 'Close the Start screen'],
        ['/ or Ctrl+K', 'Search commands'],
        ...studioShortcutsForPreset(loadStudioKeymap()),
      ],
    });
    document.getElementById('btn-home-backstage')?.addEventListener('click', () => backstage?.toggle('start'));
    document.getElementById('hdr-help-btn')?.addEventListener('click', () => backstage?.toggle('shortcuts'));
    document.getElementById('btn-file-backstage')?.addEventListener('click', () => backstage?.toggle('start'));
    // Document tabs: switch, close (the last one returns to Start), "+" opens New.
    document.getElementById('doc-tabs')?.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('#doc-tab-new')) { studioStore.openNextInNewTab = false; void backstage?.open('new'); return; }
      const close = t.closest<HTMLButtonElement>('button[data-close-session]');
      if (close) {
        const id = close.dataset.closeSession!;
        const tab = studioStore.sessions.find((x) => x.id === id);
        if (tab && studioStore.sessionDirty(tab) && !window.confirm(`Close "${studioStore.sessionTitle(tab)}"? Its unsaved changes stay only in File > Recover.`)) return;
        studioStore.closeSessionTab(id);
        if (!studioStore.hasActiveSession) { renderDocTabs(); void backstage?.open('start'); }
        else void switchWorkspace(studioStore.activeWorkspaceTab, studioStore.activeWorkspaceTab === 'mod' ? { modSection: studioStore.activeSection as ModHubSection } : undefined);
        return;
      }
      const tabEl = t.closest<HTMLElement>('[data-session]');
      if (tabEl?.dataset.session && tabEl.dataset.session !== studioStore.activeSessionId) {
        studioStore.openNextInNewTab = false;
        studioStore.switchSessionTab(tabEl.dataset.session);
        void switchWorkspace(studioStore.activeWorkspaceTab, studioStore.activeWorkspaceTab === 'mod' ? { modSection: studioStore.activeSection as ModHubSection } : undefined);
      }
    });
    studioStore.onSessionChange(() => renderDocTabs());
  }

  // Launch startup screen after Backstage is initialized so "Start Hub" and "Compact Splash" both work deterministically.
  if (!new URLSearchParams(location.search).has('dev')) {
    void (async () => {
      let dev = false;
      if (import.meta.env.DEV) {
        try { dev = !!((await (await fetch('/__dev/info')).json()) as { gameset?: boolean }).gameset; } catch { dev = false; }
      }
      if (dev) {
        try { await loadDevGameSet(); return; } catch { /* fall through to startup screen */ }
      }
      const mode = loadStartupScreenMode();
      if (mode === 'hub') {
        if (!openStartScreen('start')) {
          studioStore.hasActiveSession = true;
          renderDocTabs();
          void welcome.open();
        }
      } else if (mode === 'splash') {
        studioStore.hasActiveSession = true;
        renderDocTabs();
        void welcome.open();
      } else {
        studioStore.hasActiveSession = true;
        renderDocTabs();
      }
    })();
  } else {
    studioStore.hasActiveSession = true;
  }

  // Title bar & Release Channel visual theme (deep purple Nightly styling for dev builds).
  const releaseChannel = detectReleaseChannel();
  document.documentElement.classList.toggle('channel-dev', releaseChannel === 'dev');
  document.title =
    releaseChannel === 'dev'
      ? `${APP_BRAND.name} (dev-nightly-build) - Mod IDE, 3D Block Designer & Ship Builder`
      : `${APP_BRAND.name} - Mod IDE, 3D Block Designer & Ship Builder`;
  const ver = document.getElementById('hdr-version');
  if (ver) ver.textContent = releaseChannel === 'dev' ? `${APP_BRAND.version} dev-nightly-build` : APP_BRAND.version;
  const footVer = document.getElementById('status-app-version');
  if (footVer) footVer.textContent = releaseChannel === 'dev' ? 'Epoch 0 Alpha dev-nightly-build' : 'Epoch 0 Alpha';
  document.getElementById('hdr-toggle-browser')?.addEventListener('click', () => triggerMenuAction('window:toggle-left'));
  document.getElementById('hdr-prefs-btn')?.addEventListener('click', () => prefsDialog?.open('general'));

  // Preferences dialog (Ctrl+, / Window > Preferences / ribbon gear).
  const prefsRoot = document.getElementById('prefs-root');
  if (prefsRoot) {
    prefsDialog = new PreferencesDialog(prefsRoot, {
      get: () => ({
        ribbon: ribbon?.preferences ?? loadRibbonPrefs(),
        nav: { ...navPrefs, slots: navPrefs.slots.slice() },
        graphics: loadGraphicsPrefs(),
        uiScale: getUiScale(),
        autosave: isAutosaveEnabled(),
        showStart: shouldShowWelcomeOnStartup(),
        startupScreen: loadStartupScreenMode(),
        sync: S.syncModToShips,
        studioKeymap: loadStudioKeymap(),
        wikiAddon: loadWikiAddonPrefs(),
      }),
      apply: (v) => {
        saveRibbonPrefs(v.ribbon);
        ribbon?.applyPrefs(v.ribbon);
        navPrefs = v.nav;
        saveNavPrefs(v.nav);
        for (const n of navBars) n.setPrefs(v.nav);
        if (Math.abs(v.uiScale - getUiScale()) > 1e-3) { applyUiScale(v.uiScale); window.dispatchEvent(new Event('resize')); }
        setAutosaveEnabled(v.autosave);
        saveStartupScreenMode(v.startupScreen ?? (v.showStart ? 'hub' : 'off'));
        saveStudioKeymap(v.studioKeymap ?? 'default');
        saveWikiAddonPrefs(v.wikiAddon ?? DEFAULT_WIKI_ADDON_PREFS);
        if (v.sync !== S.syncModToShips) {
          const chk = $('chk-sync-mod') as HTMLInputElement;
          chk.checked = v.sync;
          chk.dispatchEvent(new Event('change'));
        }
        const oldGfx = loadGraphicsPrefs();
        saveGraphicsPrefs(v.graphics);
        status(oldGfx.antialias !== v.graphics.antialias
          ? 'Preferences applied. Anti-aliasing reaches 3D views opened from now on; reload to update the open ones.'
          : 'Preferences applied');
      },
      shortcuts: () => [
        ['Ctrl+N', 'New (Start screen)'], ['Ctrl+O', 'Open a Mod or GameSet folder'], ['Ctrl+S', 'Save folder'],
        ['Ctrl+Shift+S', 'Save As (.zip)'], ['Ctrl+,', 'Preferences'], ['Esc', 'Close the Start screen / dialogs'],
        ['/ or Ctrl+K', 'Search commands'],
        ...studioShortcutsForPreset(loadStudioKeymap()),
        ['Double-click a ribbon tab', "Show only the ribbon's tabs"], ['Right-click the ribbon', 'Show / hide clusters'],
      ],
      onResetLayout: () => triggerMenuAction('window:reset-layout'),
    });
  }

  const cmdInput = document.getElementById('hdr-cmd-search') as HTMLInputElement | null;
  const cmdResults = document.getElementById('hdr-cmd-results');
  const palette = cmdInput && cmdResults ? attachCommandPalette(cmdInput, cmdResults, () => {
    const out: PaletteCommand[] = [];
    const wsName = { mod: 'Mod IDE', studio: '3D Studio', ships: 'Ships' } as const;
    for (const c of Ribbon.allCommands()) {
      if (c.group === 'Window' && c.ws !== 'mod') continue;
      out.push({
        id: `rb:${c.ws}:${c.button.id}`, label: c.button.label, hint: `${wsName[c.ws]} / ${c.group}`, keywords: c.button.title,
        run: () => void switchWorkspace(c.ws).then(() => requestAnimationFrame(() => ribbon?.run(c.button.id))),
      });
    }
    for (const g of STUDIO_MENUS) {
      for (const it of g.items) {
        if (it.separator || !it.id) continue;
        out.push({ id: `menu:${it.id}`, label: it.label ?? String(it.id), hint: `${g.label}${it.shortcut ? `  ${it.shortcut}` : ''}`, run: () => triggerMenuAction(it.id as MenuActionId) });
      }
    }
    out.push({ id: 'bs:start', label: 'Start screen', hint: 'File', run: () => void backstage?.open('start') });
    out.push({ id: 'bs:recover', label: 'Recover autosaved session', hint: 'File', keywords: 'restore autosave backup', run: () => void backstage?.open('recover') });
    studioStore.workspace.projects.forEach((p, i) => out.push({
      id: `block:${p.meta.blockId}`, label: p.meta.name || p.meta.blockId, hint: `Block ${p.meta.blockId}`, keywords: p.meta.blockId,
      run: () => void switchWorkspace('studio', { blockIndex: i }),
    }));
    for (const [id, it] of studioStore.entities.items) {
      out.push({ id: `item:${id}`, label: String((it as { Name?: string }).Name ?? id), hint: `Item ${id}`, keywords: id, run: () => void switchWorkspace('mod', { modSection: 'items' }) });
    }
    return out;
  }) : null;

  // "Show search results in the ribbon": typing in the command search also narrows the ribbon.
  cmdInput?.addEventListener('input', () => { if (ribbon?.preferences.searchInRibbon) ribbon.filter(cmdInput.value); });
  cmdInput?.addEventListener('blur', () => { setTimeout(() => { if (ribbon?.preferences.searchInRibbon) ribbon.filter(''); }, 200); });

  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (!typing && !ctrl && e.key === '/') { e.preventDefault(); palette?.focus(); return; }
    if (!ctrl) return;
    if (k === 'k') { e.preventDefault(); palette?.focus(); }
    else if (k === 'n' && !e.shiftKey && !e.altKey) { e.preventDefault(); void backstage?.open('new'); }
    else if (k === 'o' && !e.shiftKey) { e.preventDefault(); triggerMenuAction('file:open-folder'); }
    else if (k === 's' && e.shiftKey) { e.preventDefault(); triggerMenuAction('file:export-mod-zip'); }
    else if (k === 's') { e.preventDefault(); triggerMenuAction('file:save-folder'); }
    else if (e.key === ',') { e.preventDefault(); prefsDialog ? prefsDialog.open('general') : void backstage?.open('preferences'); }
  });

  // Footer: "Autosaved" once a recovery snapshot was written and nothing is pending.
  studioStore.onAutosave(() => {
    if (studioStore.isWorking()) return;
    const text = document.getElementById('app-state-text');
    if (text) text.textContent = 'Autosaved · Ready';
  });

  bindQuickUndoButtons(
    document.getElementById('hdr-quick-undo'),
    document.getElementById('hdr-quick-redo'),
    (dir) => triggerMenuAction(dir === 'undo' ? 'edit:undo' : 'edit:redo'),
  );
}

updateWorkspaceHeader();
{
  const params = new URLSearchParams(location.search);
  const rawHash = location.hash.replace(/^#/, '').toLowerCase();
  const initialTab: WorkspaceTabId =
    rawHash === 'studio' ? 'studio'
    : (rawHash === 'ships' || params.has('dev') || params.has('demo')) ? 'ships'
    : 'mod';
  void switchWorkspace(initialTab, { updateHash: false });
}

boot?.set(100, 'Ready');
await nextFrame();
boot?.done();
