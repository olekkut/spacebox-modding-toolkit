// Ship & Structure Builder core state, GameSet/extension registration, voxel conversion,
// history undo/redo, .sbs blueprint export with progress toast, and 3D SDF/WorldEdit generator.

import { globalProgress } from '../../core/async-progress';
import { convert, type ConversionResult } from '../../core/convert';
import { applyEdits, type ManualEdit } from '../../core/edits';
import { fallbackGameSet } from '../../core/fallback';
import { loadGameSet, type FileSource, type GameSet, type SpaceboxBlock } from '../../core/gameset';
import { cellIndex, countBlocks, type Vec3, type VoxelGrid } from '../../core/grid';
import { PRESETS, generate, type LayerMode } from '../../core/generator';
import { History } from '../../core/history';
import type { MappingProfile } from '../../core/mapper';
import { loadMinecraft, type SourceGrid, type SourceState } from '../../core/minecraft';
import { BUILTIN_PROFILES, cloneProfile } from '../../core/profiles';
import { chunkCount, readSbs, writeSbs } from '../../core/sbs';
import { CHROMA_MOD_ID, chromaTextureBytes, withChromaHull } from '../../core/chromahull';
import { AERO_MOD_ID, aeroTextureBytes, withAeroShapes } from '../../core/aeroshapes';
import { DOORS_MOD_ID, doorsTextureBytes, withDoors } from '../../core/doors';
import { isGlassBlock } from '../../core/block-shapes';
import { registerWorkspaceInGameSet } from '../../core/studio-workspace';
import { escapeHtml } from '../../core/syntax-highlight';
import type { Viewer, BlockLook, Hit, Tool } from '../../viewer/viewer';
import type { StudioStore } from '../studio-store';
import { blockThumbCache } from '../block-thumb-renderer';
import { downloadBlob } from '../components/render-preserve';
import { bridgeShipState, createShipState } from './ship-state';

export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
export const num = (n: number): string => n.toLocaleString('en-US');
/** An input of the settings column, or null while that panel is not mounted. */
const field = (id: string): HTMLInputElement | null => document.getElementById(id) as HTMLInputElement | null;

/** Revokes an object URL after images that are still loading from it have had time to finish. */
export function revokeLater(url: string): void {
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Resolves after a paint, or after 60 ms when the tab is in the background and the browser pauses animation frames. */
export const nextFrame = (): Promise<void> => new Promise<void>((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(() => setTimeout(go, 0));
  setTimeout(go, 60);
});

export interface Row { key: string; ids: string[]; count: number; targets: Set<string | null>; ruled: boolean }
export interface Placement { min: Vec3; size: Vec3; anchor: Vec3; direction: number; rotation: number; valid: boolean; block: SpaceboxBlock }
export interface SourceMeta { name?: string; author?: string; description?: string }
interface ToastDone { file: string; sizeKb: number; blocks: number; chunks: number; thumb: string }

export interface ShipBuilderState {
  /** Starts as a stand-in block list (coloured cubes) until the user picks their Spacebox GameSet folder. */
  gameSet: GameSet;
  /** The GameSet as loaded; `gameSet` adds the optional ChromaHull blocks on top. */
  baseGameSet: GameSet | null;
  chroma: boolean;
  aero: boolean;
  doors: boolean;
  demo: boolean;
  syncModToShips: boolean;
  texUrls: Map<string, string>;
  thumbUrls: Map<string, string>;
  modBlockIds: Set<string>;
  source: SourceGrid | null;
  profile: MappingProfile;
  edits: ManualEdit[];
  result: ConversionResult | null;
  /** The converted grid with manual edits applied. This is what is shown and exported. */
  final: VoxelGrid | null;
  /** `key` is the row key (block id or material family); `ids` are the Minecraft block ids it covers. */
  selection: { key: string; ids: string[]; props: Record<string, string> } | null;
  groupMode: 'id' | 'family';
  filter: string;
  isolate: boolean;
  showMulti: boolean;
  descTouched: boolean;
  tool: Tool;
  placeId: string | null;
  placeDir: number;
  placeRot: number;
  lastHit: Hit | null;
}

export function createShipBuilderState(): ShipBuilderState {
  return {
    gameSet: fallbackGameSet(), baseGameSet: null, chroma: false, aero: false, doors: false, demo: true, syncModToShips: true,
    texUrls: new Map<string, string>(), thumbUrls: new Map<string, string>(), modBlockIds: new Set<string>(),
    source: null, profile: cloneProfile(BUILTIN_PROFILES.ship!), edits: [], result: null, final: null,
    selection: null, groupMode: 'id', filter: '', isolate: false, showMulti: false, descTouched: false,
    tool: 'remap', placeId: null, placeDir: 5, placeRot: 0, lastHit: null,
  };
}

export interface ShipBuilderCoreCallbacks {
  syncControls: () => void;
  renderCrop: () => void;
  renderCropValues: () => void;
  renderRows: () => void;
  renderPicker: () => void;
  renderPickerState: () => void;
  onUpdateWorkspaceHeader: () => void;
  onStatus: (msg: string) => void;
  onFail: (msg: string) => void;
}

export const isMulti = (b: SpaceboxBlock): boolean => b.size[0] * b.size[1] * b.size[2] > 1;
export const needsOrientation = (b: SpaceboxBlock): boolean => isMulti(b) || b.type !== undefined || b.model !== undefined;
export const usesMod = (g: VoxelGrid, modId: string): boolean => g.palette.some((n) => n.startsWith(`${modId}:`));

export function createShipBuilderCore(deps: { store: StudioStore; viewer: Viewer; callbacks: ShipBuilderCoreCallbacks }) {
  const { store: studioStore, viewer, callbacks: cb } = deps;
  const S = createShipBuilderState();
  // The tool, the selection and the view are shared slices; `S.tool`, `S.placeId` and `S.selection` read and write them.
  const shipState = createShipState();
  bridgeShipState(S, shipState);
  const sizeOf = (id: string): Vec3 => S.gameSet.byId.get(id)?.size ?? [1, 1, 1];

  // ---------- history (rules, shape, crop, hollow and manual edits) ----------
  let history = new History();
  let recTimer = 0;
  const snapshot = (): string => JSON.stringify({ profile: S.profile, edits: S.edits });
  function updateUndo(): void {
    ($('btn-undo') as HTMLButtonElement).disabled = !history.canUndo;
    ($('btn-redo') as HTMLButtonElement).disabled = !history.canRedo;
  }
  function recordSoon(): void {
    clearTimeout(recTimer);
    recTimer = window.setTimeout(() => { history.record(snapshot()); updateUndo(); }, 350);
  }
  function recordNow(): void {
    clearTimeout(recTimer);
    history.record(snapshot());
    updateUndo();
  }
  function restore(s: string): void {
    const o = JSON.parse(s) as { profile: MappingProfile; edits: ManualEdit[] };
    S.profile = o.profile;
    S.edits = o.edits;
    cb.syncControls();
    cb.renderCropValues();
    run(false);
  }
  function undo(): void {
    clearTimeout(recTimer);
    history.record(snapshot());
    const s = history.undo();
    if (s) restore(s);
    updateUndo();
  }
  function redo(): void {
    clearTimeout(recTimer);
    const s = history.redo();
    if (s) restore(s);
    updateUndo();
  }

  let looksRev = 0;
  let cachedLooks: Map<string, BlockLook> | null = null;
  let cachedLooksMeta: { gs: GameSet; texSize: number; thumbSize: number; rev: number } | null = null;

  function invalidateLooks(): void {
    looksRev++;
    cachedLooks = null;
    cachedLooksMeta = null;
  }

  // ---------- GameSet & extension loading ----------
  function updateGameSetBadge(): void {
    const b = $('gs-badge');
    b.textContent = S.demo ? 'Demo Cubes' : 'Loaded';
    b.className = `badge ${S.demo ? 'warn' : 'ok'}`;
    $('demo').style.display = S.demo ? 'block' : 'none';
  }

  function applyChroma(): void {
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
      for (const { modelName, meshData } of reg.models) viewer.registerModel(modelName, meshData);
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
    invalidateLooks();
  }

  async function setGameSet(src: FileSource): Promise<void> {
    const reporter = globalProgress.beginTask({
      label: 'Loading GameSet',
      scope: 'viewport',
      targetId: 'view',
      progress: 0,
    });
    try {
      cb.onStatus('Reading GameSet');
      reporter.update(20, 'Reading GameSet definitions...');
      const gs = await loadGameSet(src);
      for (const url of S.texUrls.values()) revokeLater(url);
      S.texUrls.clear();
      reporter.update(55, `Loading block textures (${gs.blocks.length} blocks)...`);
      for (const b of gs.blocks) {
        for (const path of Object.values(b.textures)) {
          if (S.texUrls.has(path) || !/\.png$/i.test(path)) continue;
          try { S.texUrls.set(path, URL.createObjectURL(new Blob([(await src.read(path)) as BlobPart], { type: 'image/png' }))); } catch { /* no texture */ }
        }
      }
      S.baseGameSet = gs;
      reporter.update(80, 'Syncing workspace...');
      try { await studioStore.trackAsync(studioStore.openFromFileSource(src), 'loading folder'); } catch { /* synthetic minimal GameSet */ }
      applyChroma();
      S.demo = false;
      updateGameSetBadge();
      cb.onUpdateWorkspaceHeader();
      cb.onStatus(`GameSet "${gs.modName}" ${gs.version} loaded: ${gs.blocks.length} blocks in ${gs.categories.length} categories`);
      cb.renderPicker();
      run(true);
      reporter.update(100, 'GameSet ready');
    } catch (e) {
      cb.onFail(e instanceof Error ? e.message : String(e));
    } finally {
      reporter.finish();
    }
  }

  /** An opened .sbs file as a source: its Spacebox ids pass through the mapper unchanged unless a rule remaps them. */
  function sbsToSource(bytes: Uint8Array) {
    const { grid, meta } = readSbs(bytes);
    const palette: SourceState[] = grid.palette.map((n) => ({ id: n, props: {}, key: n }));
    palette[0] = { id: 'minecraft:air', props: {}, key: 'minecraft:air' };
    const src: SourceGrid = { size: [...grid.size], palette, data: grid.data.slice(), orient: grid.orient.slice(), offsets: new Map(grid.offsets) };
    return { src, meta };
  }

  function useSource(src: SourceGrid, name: string, meta: SourceMeta = {}): void {
    clearTimeout(recTimer);
    recTimer = 0;
    S.source = src;
    S.selection = null;
    S.edits = [];
    S.profile.crop = undefined;
    S.profile.rules = [];
    const base = name.replace(/\.[^.]+$/, '');
    const nameEl = field('meta-name'), authorEl = field('meta-author'), descEl = field('meta-desc');
    if (nameEl) nameEl.value = meta.name || base.replace(/[_-]+/g, ' ');
    if (meta.author && authorEl) authorEl.value = meta.author;
    if (descEl) {
      if (meta.description) descEl.value = meta.description;
      else if (!S.descTouched) descEl.value = `Converted from ${name} with Spacebox Studio`;
    }
    cb.renderCrop();
    history = new History();
    run(true);
    recordNow();
    cb.onStatus(`${name} loaded`);
  }

  async function setModel(bytes: Uint8Array, name: string): Promise<void> {
    const reporter = globalProgress.beginTask({
      label: `Opening ${name}`,
      scope: 'viewport',
      targetId: 'view',
      progress: 15,
    });
    try {
      cb.onStatus(`Reading ${name}`);
      await new Promise((r) => setTimeout(r, 20));
      reporter.update(55, 'Decoding structure blocks...');
      if (/\.sbs$/i.test(name)) {
        const { src, meta } = sbsToSource(bytes);
        useSource(src, name, { name: meta.name, author: meta.author, description: meta.description });
      } else {
        useSource(loadMinecraft(bytes, name), name);
      }
      reporter.update(100, 'Structure ready');
    } catch (e) {
      cb.onFail(e instanceof Error ? e.message : String(e));
    } finally {
      reporter.finish();
    }
  }

  async function loadDemo(): Promise<void> {
    const reporter = globalProgress.beginTask({
      label: 'Loading demo ship',
      scope: 'viewport',
      targetId: 'view',
      progress: 10,
    });
    try {
      cb.onStatus('Loading the demo ship');
      reporter.update(35, 'Fetching starter_corvette.sbs...');
      const res = await fetch(`${import.meta.env.BASE_URL}demo/starter_corvette.sbs`);
      if (!res.ok) throw new Error(`Demo file not found (${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      reporter.update(75, 'Building ship grid...');
      await setModel(bytes, 'starter_corvette.sbs');
      reporter.update(100, 'Demo ship loaded');
    } catch (e) {
      cb.onFail(e instanceof Error ? e.message : String(e));
    } finally {
      reporter.finish();
    }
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
    if (
      cachedLooks &&
      cachedLooksMeta &&
      cachedLooksMeta.gs === S.gameSet &&
      cachedLooksMeta.texSize === S.texUrls.size &&
      cachedLooksMeta.thumbSize === S.thumbUrls.size &&
      cachedLooksMeta.rev === looksRev
    ) {
      return cachedLooks;
    }
    const m = new Map<string, BlockLook>();
    for (const b of S.gameSet.blocks) {
      m.set(b.id, {
        color: b.color,
        transparent: isGlassBlock({ blockId: b.localId, category: b.category, isTransparent: b.transparent, model: b.model }),
        size: b.size, model: b.model,
        faces: { all: texOf(b, 'All') ?? texOf(b, 'Side') ?? texOf(b, 'Walls') ?? iconUrl(b), up: texOf(b, 'Up'), down: texOf(b, 'Down'), forward: texOf(b, 'Forward') },
      });
    }
    cachedLooks = m;
    cachedLooksMeta = {
      gs: S.gameSet,
      texSize: S.texUrls.size,
      thumbSize: S.thumbUrls.size,
      rev: looksRev,
    };
    return m;
  }

  function inSelection(state: { id: string; props: Record<string, string> }): boolean {
    const sel = S.selection;
    return !!sel && sel.ids.includes(state.id) && Object.entries(sel.props).every(([k, v]) => state.props[k] === v);
  }

  function sourceIndexAt(world: Vec3): number {
    const r = S.result, f = S.final;
    if (!r || !f) return 0;
    const g = r.grid;
    const x = world[0] - g.min[0], y = world[1] - g.min[1], z = world[2] - g.min[2];
    if (x < 0 || y < 0 || z < 0 || x >= g.size[0] || y >= g.size[1] || z >= g.size[2]) return 0;
    const fx = world[0] - f.min[0], fy = world[1] - f.min[1], fz = world[2] - f.min[2];
    const fi = cellIndex(f, fx, fy, fz);
    if (g.palette[g.data[cellIndex(g, x, y, z)]!] !== f.palette[f.data[fi]!]) return 0;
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

  function draw(refit: boolean): void {
    if (!S.final) return;
    const cells = S.selection && S.tool === 'remap' ? selectedCells() : null;
    viewer.setGrid(S.final, looks(), { visible: S.isolate && cells ? cells : null, refit });
    viewer.setHighlight(S.isolate ? null : cells);
  }

  function cropActive(): boolean {
    const c = S.profile.crop;
    return !!c && [...(c.min ?? []), ...(c.max ?? [])].some((v) => v !== null && v !== undefined);
  }

  function renderStats(): void {
    const r = S.result?.report, f = S.final;
    const statsEl = $('stats') as HTMLElement | null;
    if (!statsEl) return;
    if (!r || !f) { statsEl.innerHTML = ''; return; }
    const pill = (label: string, value: string, cls = '') => `<span class="pill ${cls}"><b>${label}</b><span>${value}</span></span>`;
    statsEl.innerHTML = [
      pill('Input', num(r.inputBlocks)),
      pill('Output Blocks', num(countBlocks(f))),
      pill('Dropped', num(r.dropped), r.dropped > 0 ? 'bad' : ''),
      pill('Dimensions', f.size.join('×')),
      pill('Chunks', num(chunkCount(f))),
    ].join('');
  }

  // Listeners for a new conversion result (the mode line).
  const resultListeners = new Set<() => void>();
  function onResult(fn: () => void): () => void {
    resultListeners.add(fn);
    return () => resultListeners.delete(fn);
  }
  function emitResult(): void {
    for (const fn of [...resultListeners]) {
      try { fn(); } catch (err) { console.error(err); }
    }
  }

  function run(refit: boolean): void {
    if (!S.source) { $('empty').style.display = 'flex'; emitResult(); return; }
    $('empty').style.display = 'none';
    try {
      S.result = convert(S.source, S.gameSet, S.profile);
      S.final = applyEdits(S.result.grid, S.edits, sizeOf);
    } catch (e) { cb.onFail(e instanceof Error ? e.message : String(e)); return; }
    draw(refit);
    viewer.setCropBox(cropActive() ? S.result.window : null);
    ($('btn-export') as HTMLButtonElement).disabled = countBlocks(S.final) === 0;
    ($('btn-save-profile') as HTMLButtonElement).disabled = false;
    renderStats();
    cb.renderRows();
    cb.renderPickerState();
    emitResult();
    recordSoon();
  }

  // ---------- export & progress toast ----------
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
  let lastBytes: { bytes: Uint8Array; name: string } | null = null;

  function openToast(): void {
    clearTimeout(toastTimer);
    $('toast').classList.add('on');
    $('toast').classList.remove('done');
    ($('toast-note') as HTMLElement).style.display = 'none';
    $('toast-title').className = '';
    $('toast-title').textContent = 'Exporting...';
  }

  async function progress(pct: number, text: string): Promise<void> {
    ($('toast-bar') as HTMLElement).style.width = `${pct}%`;
    $('toast-step').textContent = `${pct}% - ${text}`;
    await nextFrame();
  }

  function finishToast(d: ToastDone): void {
    $('toast').classList.add('done');
    $('toast-title').textContent = 'Export complete';
    $('toast-title').className = '';
    const noteEl = $('toast-note') as HTMLElement;
    noteEl.textContent = `Downloaded ${d.file} (${num(d.sizeKb)} KB). Move it from your browser downloads into Spacebox/Structures/ (or click "Open folder" in Spacebox's in-game Structures menu).`;
    noteEl.style.display = 'block';
    ($('toast-img') as HTMLImageElement).src = d.thumb;
    $('toast-file').textContent = d.file;
    $('toast-info').textContent = `${num(d.blocks)} blocks in ${num(d.chunks)} chunk${d.chunks === 1 ? '' : 's'}`;
    toastTimer = window.setTimeout(() => { $('toast').classList.remove('on', 'done'); noteEl.style.display = 'none'; }, 30000);
  }

  const describe = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

  /** Exports the structure as a Spacebox .sbs blueprint (the Export button and the ribbon run this). */
  async function exportSbs(): Promise<void> {
    const f = S.final;
    if (!f) return;
    const name = field('meta-name')?.value.trim() || 'Structure';
    const file = (name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Structure') + '.sbs';
    openToast();
    const reporter = globalProgress.beginTask({
      label: `Exporting ${file}`,
      scope: 'viewport',
      targetId: 'view',
      progress: 0,
    });
    const stepProgress = async (pct: number, text: string): Promise<void> => {
      reporter.update(pct, text);
      await progress(pct, text);
    };
    try {
      await stepProgress(20, 'Rendering clean 3D thumbnail...');
      const thumb = await thumbnail();
      await stepProgress(60, 'Packing chunks & compressing .sbs...');
      const bytes = writeSbs(f, {
        id: name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'structure',
        name,
        author: field('meta-author')?.value ?? '',
        description: field('meta-desc')?.value ?? '',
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
      await stepProgress(90, 'Starting browser download...');
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), file);
      await stepProgress(100, 'Export complete!');
      finishToast({ file, sizeKb: Math.max(1, Math.round(bytes.length / 1024)), blocks: countBlocks(f), chunks: chunkCount(f), thumb: thumb.url });
      cb.onStatus(`Exported ${file}`);
    } catch (e) {
      $('toast').classList.remove('on', 'done');
      ($('toast-note') as HTMLElement).style.display = 'none';
      cb.onFail(`Export failed: ${describe(e)}`);
    } finally {
      reporter.finish();
    }

  }

  function bindExportAndToastControls(): void {
    $('toast-x').addEventListener('click', () => { $('toast').classList.remove('on', 'done'); ($('toast-note') as HTMLElement).style.display = 'none'; });
    $('toast-dl').addEventListener('click', () => { if (lastBytes) downloadBlob(new Blob([lastBytes.bytes as BlobPart], { type: 'application/octet-stream' }), lastBytes.name); });

    $('btn-export').addEventListener('click', () => void exportSbs());
  }

  // ---------- procedural 3D SDF / WorldEdit generator modal ----------
  function closeGen(): void { $('gen-modal').classList.remove('on'); }
  /** Opens the 3D generator (the Generate button and the ribbon run this). */
  function openGen(): void { $('gen-err').textContent = ''; $('gen-modal').classList.add('on'); }

  function bindShipGeneratorModal(): void {
    const genEl = {
      preset: $('gen-preset') as HTMLSelectElement, expr: $('gen-expr') as HTMLTextAreaElement, size: $('gen-size') as HTMLSelectElement,
      scale: $('gen-scale') as HTMLInputElement, t: $('gen-t') as HTMLInputElement, layers: $('gen-layers') as HTMLSelectElement,
    };
    const applyPreset = () => {
      const p = PRESETS.find((x) => x.id === genEl.preset.value);
      genEl.expr.readOnly = !!p?.field;
      if (p) {
        genEl.expr.value = p.field ? `(built-in ${p.name.toLowerCase()} shape)` : p.expr;
        genEl.scale.value = String(p.scale);
        genEl.t.value = String(p.t);
      } else if (genEl.expr.readOnly || genEl.expr.value.startsWith('(built-in')) genEl.expr.value = '';
      $('gen-t-val').textContent = genEl.t.value;
    };
    genEl.preset.innerHTML = PRESETS.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('') + '<option value="">Custom expression</option>';
    applyPreset();
    genEl.preset.addEventListener('change', applyPreset);
    genEl.expr.addEventListener('input', () => { if (PRESETS.find((x) => x.id === genEl.preset.value)) genEl.preset.value = ''; });
    genEl.t.addEventListener('input', () => { $('gen-t-val').textContent = genEl.t.value; });
    genEl.size.addEventListener('change', () => { $('gen-custom').style.display = genEl.size.value === 'custom' ? 'block' : 'none'; });
    $('btn-generate').addEventListener('click', openGen);
    $('gen-cancel').addEventListener('click', closeGen);
    $('gen-modal').addEventListener('mousedown', (e) => { if (e.target === $('gen-modal')) closeGen(); });
    $('gen-go').addEventListener('click', async () => {
      const btn = $('gen-go') as HTMLButtonElement;
      const n = genEl.size.value === 'custom'
        ? (['gen-x', 'gen-y', 'gen-z'].map((id) => Number(($(id) as HTMLInputElement).value) || 1) as Vec3)
        : ([1, 2, 3].map(() => Number(genEl.size.value)) as Vec3);
      btn.disabled = true; btn.textContent = 'Generating...'; $('gen-err').textContent = '';
      const reporter = globalProgress.beginTask({
        label: 'Generating 3D structure',
        step: `Evaluating ${n.join('x')} voxel field...`,
        scope: 'viewport',
        targetId: 'view',
        progress: 20,
      });
      await nextFrame();
      try {
        const preset = PRESETS.find((x) => x.id === genEl.preset.value);
        const g = generate({ expr: genEl.expr.value, preset: preset?.id, size: n, scale: Number(genEl.scale.value) || 1, t: Number(genEl.t.value), layers: genEl.layers.value as LayerMode });
        reporter.update(75, 'Converting generated grid...');
        S.profile.flipZ = false;
        const flipEl = field('chk-flip');
        if (flipEl) flipEl.checked = false;
        const label = g.label === 'Expression' ? 'Generated structure' : g.label;
        useSource(g.grid, `${label}.generated`, { name: label, description: `Generated with Spacebox Studio: ${label}` });
        reporter.update(100, 'Generation complete');
        closeGen();
        cb.onStatus(`Generated ${num(g.blocks)} blocks (${g.grid.size.join('x')} grid)`);
      } catch (e) {
        $('gen-err').textContent = e instanceof Error ? e.message : String(e);
      } finally {
        reporter.finish();
        btn.disabled = false; btn.textContent = 'Generate';
      }
    });
  }

  return {
    state: S, shipState, onResult, sizeOf, updateUndo, recordNow, undo, redo, updateGameSetBadge, applyChroma, setGameSet,
    useSource, setModel, loadDemo, iconUrl, looks, invalidateLooks, inSelection, sourceIndexAt, draw, run,
    bindExportAndToastControls, bindShipGeneratorModal, closeGen, openGen, exportSbs,
    canUndo: () => history.canUndo, canRedo: () => history.canRedo, canExport: () => (S.final ? countBlocks(S.final) > 0 : false),
  };
}
