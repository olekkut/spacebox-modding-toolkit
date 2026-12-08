import { decode as decodePng } from 'fast-png';
import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import { packAtlas, hitTestAtlasTile, type AtlasTarget, type PackedAtlas, type AtlasTile } from '../../core/atlases';
import { chunkedLoop, globalProgress } from '../../core/async-progress';
import { decodePngToRgba } from '../../core/model-studio';
import { escapeHtml } from '../../core/syntax-highlight';
import { iconSvg } from '../components/icons';
import {
  createLazyMediaHydrator,
  isRealBrowserDom,
  mountInlineProgress,
  runProgressiveBatches,
  uiFrameScheduler,
  uiFrameYield,
  type LazyMediaHydrator,
  type ProgressiveBatchHandle,
} from '../components/progress-bar';
import { Splitter } from '../components/splitter';

export interface DecodedTilePixels {
  width: number;
  height: number;
  rgba: Uint8Array;
  thumbUrl?: string;
  tileCanvas?: HTMLCanvasElement;
}

export function fastTileChecksum(bytes: Uint8Array): number {
  let h = 2166136261;
  const len = bytes.byteLength;
  if (len <= 4096) {
    for (let i = 0; i < len; i++) {
      h ^= bytes[i]!;
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  const head = Math.min(32, len);
  for (let i = 0; i < head; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 16777619);
  }
  const step = Math.max(1, Math.floor(len / 512));
  for (let i = head; i < len - 32; i += step) {
    h ^= bytes[i]!;
    h = Math.imul(h, 16777619);
  }
  for (let i = Math.max(head, len - 32); i < len; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const MAX_DECODED_CACHE = 2048;
const decodedTileCache = new Map<string, { sig: string; decoded: DecodedTilePixels }>();

/**
 * Decodes PNG or raw RGBA bytes once per `(key, byteLength, fastChecksum)` and reuses
 * both the RGBA pixel buffer and any rendered data-URL thumbnail across filter/search/re-renders.
 */
export function getCachedDecodedTile(
  key: string,
  bytes: Uint8Array,
  defaultW = 32,
  defaultH = 32,
): DecodedTilePixels {
  const safeBytes = bytes ?? new Uint8Array(0);
  const sig = `${safeBytes.byteLength}:${fastTileChecksum(safeBytes)}:${defaultW}x${defaultH}`;
  const existing = decodedTileCache.get(key);
  if (existing && existing.sig === sig) {
    return existing.decoded;
  }
  const decoded = decodeTileBytesToRgba(safeBytes, defaultW, defaultH);
  if (decodedTileCache.size >= MAX_DECODED_CACHE) {
    const oldestKey = decodedTileCache.keys().next().value;
    if (oldestKey !== undefined) decodedTileCache.delete(oldestKey);
  }
  decodedTileCache.set(key, { sig, decoded });
  return decoded;
}

export function clearDecodedTileCache(): void {
  decodedTileCache.clear();
}

export function decodeTileBytesToRgba(bytes: Uint8Array, defaultW = 32, defaultH = 32): DecodedTilePixels {
  if (bytes && bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    try {
      const info = decodePng(bytes);
      const w = Math.max(1, info.width);
      const h = Math.max(1, info.height);
      const rgba = decodePngToRgba(bytes, w, h);
      return { width: w, height: h, rgba };
    } catch {
      // Fallback below
    }
  }
  if (bytes && bytes.length === defaultW * defaultH * 4) {
    return { width: defaultW, height: defaultH, rgba: bytes };
  }
  if (bytes && bytes.length >= 4) {
    const sq = Math.max(1, Math.round(Math.sqrt(bytes.length / 4)));
    const out = new Uint8Array(sq * sq * 4);
    out.set(bytes.subarray(0, out.length));
    return { width: sq, height: sq, rgba: out };
  }
  const fallback = new Uint8Array(defaultW * defaultH * 4);
  return { width: defaultW, height: defaultH, rgba: fallback };
}

export function renderRgbaThumbDataUrl(pix: DecodedTilePixels): string {
  if (pix.thumbUrl !== undefined) return pix.thumbUrl;
  try {
    const c = document.createElement('canvas');
    c.width = pix.width;
    c.height = pix.height;
    const ctx = c.getContext('2d');
    if (ctx && typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function') {
      const imgData = ctx.createImageData(pix.width, pix.height);
      imgData.data.set(pix.rgba.subarray(0, imgData.data.length));
      ctx.putImageData(imgData, 0, 0);
      if (typeof c.toDataURL === 'function') {
        const url = c.toDataURL('image/png');
        pix.thumbUrl = url.startsWith('data:image/') ? url : '';
        return pix.thumbUrl;
      }
    }
  } catch {
    // Ignore in headless/mock DOM
  }
  pix.thumbUrl = '';
  return '';
}

export function blitTilePixelsToCanvas(
  ctx: CanvasRenderingContext2D,
  pix: DecodedTilePixels,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  try {
    if (typeof ctx.createImageData === 'function' && typeof ctx.drawImage === 'function') {
      let off = pix.tileCanvas;
      if (!off || off.width !== pix.width || off.height !== pix.height) {
        const created = document.createElement('canvas');
        created.width = pix.width;
        created.height = pix.height;
        const offCtx = created.getContext('2d');
        if (offCtx && typeof offCtx.createImageData === 'function' && typeof offCtx.putImageData === 'function') {
          const imgData = offCtx.createImageData(pix.width, pix.height);
          imgData.data.set(pix.rgba.subarray(0, imgData.data.length));
          offCtx.putImageData(imgData, 0, 0);
          pix.tileCanvas = created;
          off = created;
        }
      }
      if (off) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, dx, dy, dw, dh);
        return;
      }
    }
  } catch {
    // Fallback for mock DOM
  }
  ctx.fillStyle = '#2e2e35';
  ctx.fillRect(dx, dy, dw, dh);
}

const ASYNC_TILE_THRESHOLD = 32;
const INITIAL_TILE_BATCH = 56;
const TILE_CHUNK_SIZE = 64;

interface RawAtlasInput {
  cacheKey: string;
  name: string;
  bytes: Uint8Array;
  defaultW: number;
  defaultH: number;
}

export class AtlasesPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private unsubProgress: (() => void) | null = null;
  private activeTarget: AtlasTarget = 'Blocks';
  private zoomPercent = 100;
  private searchQuery = '';
  private showGrid = false;
  private selectedTileName: string | null = null;
  private hoveredTile: AtlasTile | null = null;
  private packedAtlases: Map<AtlasTarget, PackedAtlas> = new Map();
  private tilePixels: Map<string, DecodedTilePixels> = new Map();
  private leftSplitter: Splitter | null = null;
  private needsRecompile = false;
  private needsAsyncInitialCompile = false;
  private isCompilingAsync = false;
  private compileRev = 0;
  private tileBatchJob: ProgressiveBatchHandle | null = null;
  private lazyHydrator: LazyMediaHydrator | null = null;
  private progressiveComplete = true;
  private renderedDomKey: string | null = null;
  private baseCanvasCache: { key: string; canvas: HTMLCanvasElement } | null = null;
  private destroyed = false;

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    if (this.estimateTotalTiles() >= ASYNC_TILE_THRESHOLD && isRealBrowserDom(container)) {
      this.needsAsyncInitialCompile = true;
    } else {
      this.recompileAll();
    }
    this.unsub = this.store.subscribe((kind) => {
      if (kind === 'paint' || kind === 'block' || kind === 'workspace' || kind === 'saved') {
        this.renderedDomKey = null;
        this.baseCanvasCache = null;
        if (this.container.dataset?.hubHidden === '1') {
          this.needsRecompile = true;
          return;
        }
        if (this.estimateTotalTiles() >= ASYNC_TILE_THRESHOLD) {
          void this.recompileAllAsync();
        } else {
          this.recompileAll();
          this.render();
        }
      }
    });
  }

  private estimateTotalTiles(): number {
    return (
      this.store.workspace.projects.length * 2 +
      this.store.entities.blockTextures.size +
      this.store.entities.emissionTextures.size +
      this.store.entities.itemSprites.size
    );
  }

  private collectRawTargetInputs(target: AtlasTarget): RawAtlasInput[] {
    const rawInputs: RawAtlasInput[] = [];
    const seen = new Set<string>();

    if (target === 'Blocks' || target === 'Blocks emission') {
      const isEmission = target === 'Blocks emission';
      for (const proj of this.store.workspace.projects) {
        const tex = proj.texture;
        const w = tex.width || 32;
        const h = tex.height || 32;
        const rawRgba = isEmission ? tex.em : tex.on;
        const name = isEmission ? `${proj.meta.blockId}_emission` : proj.meta.blockId;
        if (!seen.has(name)) {
          seen.add(name);
          const bytes = rawRgba || new Uint8Array(w * h * 4);
          rawInputs.push({ cacheKey: `atl:${target}:${name}`, name, bytes, defaultW: w, defaultH: h });
        }
      }

      const bank = isEmission ? this.store.entities.emissionTextures : this.store.entities.blockTextures;
      for (const [texName, bytes] of bank.entries()) {
        if (seen.has(texName)) continue;
        seen.add(texName);
        rawInputs.push({ cacheKey: `atl:${target}:${texName}`, name: texName, bytes, defaultW: 32, defaultH: 32 });
      }
    } else {
      const isEmission = target === 'Items emission';
      for (const [id, spriteBytes] of this.store.entities.itemSprites.entries()) {
        const name = isEmission ? `${id}_emission` : id;
        if (seen.has(name)) continue;
        seen.add(name);
        rawInputs.push({ cacheKey: `atl:${target}:${name}`, name, bytes: spriteBytes, defaultW: 32, defaultH: 32 });
      }

      if (rawInputs.length === 0) {
        for (const [itemId] of this.store.entities.items) {
          const name = isEmission ? `${itemId}_emission` : itemId;
          if (seen.has(name)) continue;
          seen.add(name);
          const bytes = new Uint8Array(32 * 32 * 4);
          for (let y = 0; y < 32; y++) {
            for (let x = 0; x < 32; x++) {
              const i = (y * 32 + x) * 4;
              const border = x < 2 || x >= 30 || y < 2 || y >= 30;
              bytes[i] = border ? 217 : 56;
              bytes[i + 1] = border ? 130 : 56;
              bytes[i + 2] = border ? 43 : 66;
              bytes[i + 3] = 255;
            }
          }
          rawInputs.push({ cacheKey: `atl:fallback:${target}:${name}`, name, bytes, defaultW: 32, defaultH: 32 });
        }
      }
    }

    if (rawInputs.length === 0) {
      const bytes = new Uint8Array(32 * 32 * 4);
      for (let i = 0; i < bytes.length; i += 4) {
        bytes[i] = 65;
        bytes[i + 1] = 65;
        bytes[i + 2] = 75;
        bytes[i + 3] = 255;
      }
      rawInputs.push({ cacheKey: `atl:default:${target}`, name: 'default_tile', bytes, defaultW: 32, defaultH: 32 });
    }

    return rawInputs;
  }

  private recompileAll(): void {
    const targets: AtlasTarget[] = ['Blocks', 'Blocks emission', 'Items', 'Items emission'];
    for (const target of targets) {
      this.packedAtlases.set(target, this.compileTarget(target));
    }
    this.compileRev++;
    this.baseCanvasCache = null;
    this.renderedDomKey = null;
  }

  public async recompileAllAsync(): Promise<void> {
    if (this.isCompilingAsync) return;
    this.isCompilingAsync = true;
    const targets: AtlasTarget[] = ['Blocks', 'Blocks emission', 'Items', 'Items emission'];
    const allWork: Array<{ target: AtlasTarget; item: RawAtlasInput }> = [];
    const grouped = new Map<AtlasTarget, Array<{ id: string; name: string; width: number; height: number; bytes: Uint8Array }>>();
    for (const t of targets) {
      grouped.set(t, []);
      for (const raw of this.collectRawTargetInputs(t)) {
        allWork.push({ target: t, item: raw });
      }
    }

    let compiledOk = false;
    try {
      await globalProgress.runTask(
        {
          id: 'atlases-panel-compile',
          label: 'Compiling texture atlases',
          scope: 'panel',
          targetId: 'mh-sec-atlases',
          progress: 5,
          cancellable: true,
        },
        async (reporter) => {
          if (isRealBrowserDom(this.container)) {
            await uiFrameYield();
          }
          if (reporter.isCancelled() || this.destroyed) return;
          await chunkedLoop(
            allWork,
            16,
            ({ target, item }) => {
              const decoded = getCachedDecodedTile(item.cacheKey, item.bytes, item.defaultW, item.defaultH);
              this.tilePixels.set(`${target}:${item.name}`, decoded);
              grouped.get(target)!.push({
                id: item.name,
                name: item.name,
                width: decoded.width,
                height: decoded.height,
                bytes: decoded.rgba,
              });
            },
            { reporter, labelPrefix: 'Decoding tiles', scheduler: uiFrameScheduler },
          );
          if (reporter.isCancelled() || this.destroyed) return;
          for (const t of targets) {
            this.packedAtlases.set(t, packAtlas(grouped.get(t)!, t));
          }
          this.needsAsyncInitialCompile = false;
          this.compileRev++;
          this.baseCanvasCache = null;
          this.renderedDomKey = null;
          compiledOk = true;
        },
      );
    } finally {
      this.isCompilingAsync = false;
    }

    if (compiledOk && !this.destroyed && this.container.dataset?.hubHidden !== '1') {
      this.render();
    }
  }

  private compileTarget(target: AtlasTarget): PackedAtlas {
    const rawInputs = this.collectRawTargetInputs(target);
    const inputTextures: Array<{ id: string; name: string; width: number; height: number; bytes: Uint8Array }> = [];
    for (const item of rawInputs) {
      const decoded = getCachedDecodedTile(item.cacheKey, item.bytes, item.defaultW, item.defaultH);
      this.tilePixels.set(`${target}:${item.name}`, decoded);
      inputTextures.push({
        id: item.name,
        name: item.name,
        width: decoded.width,
        height: decoded.height,
        bytes: decoded.rgba,
      });
    }
    return packAtlas(inputTextures, target);
  }

  private computeDomKey(): string {
    return [
      this.compileRev,
      this.activeTarget,
      this.zoomPercent,
      this.searchQuery,
      this.showGrid ? 1 : 0,
      this.selectedTileName || '',
    ].join('|');
  }

  /** Fast revision-checked revisit path (<2 ms when unchanged). */
  activateCached(): boolean {
    if (
      this.destroyed ||
      this.needsRecompile ||
      this.needsAsyncInitialCompile ||
      this.isCompilingAsync ||
      !this.progressiveComplete ||
      this.container.children.length === 0
    ) {
      return false;
    }
    return this.renderedDomKey === this.computeDomKey();
  }

  private cancelProgressiveWork(): void {
    if (this.tileBatchJob) {
      this.tileBatchJob.cancel();
      this.tileBatchJob = null;
    }
    if (this.lazyHydrator) {
      this.lazyHydrator.disconnect();
      this.lazyHydrator = null;
    }
  }

  private renderTileRowHtml(tile: AtlasTile, realBrowser: boolean): string {
    const pixKey = `${this.activeTarget}:${tile.name}`;
    const pix = this.tilePixels.get(pixKey);
    const thumbUrl = pix ? (realBrowser ? pix.thumbUrl ?? '' : renderRgbaThumbDataUrl(pix)) : '';
    const isSel = this.selectedTileName === tile.name;
    const needsLazy = Boolean(realBrowser && pix && pix.thumbUrl === undefined);
    return `
      <div class="atl-tile-item dcc-outliner-row ${isSel ? 'sel' : ''}" data-name="${escapeHtml(tile.name)}">
        ${
          thumbUrl
            ? `<img src="${thumbUrl}" alt="" style="width:20px;height:20px;image-rendering:pixelated;border:1px solid var(--line2);background:#141416;border-radius:1px;flex-shrink:0;" />`
            : `<span ${needsLazy ? `class="atl-thumb-slot" data-pix-key="${escapeHtml(pixKey)}"` : ''} style="width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line2);background:#141416;border-radius:1px;flex-shrink:0;">${iconSvg('fileImage', 11)}</span>`
        }
        <span class="mono" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;">${escapeHtml(tile.name)}</span>
        <span class="mono" style="font-size:10px;color:var(--dim);flex-shrink:0;">${escapeHtml(tile.width)}×${escapeHtml(tile.height)}</span>
      </div>
    `;
  }

  private observeLazyTileThumbs(scope: HTMLElement): void {
    const hydrator = this.lazyHydrator;
    if (!hydrator) return;
    scope.querySelectorAll<HTMLElement>('.atl-thumb-slot').forEach((slot) => {
      hydrator.observe(slot);
    });
  }

  mount(): void {
    this.destroyed = false;
    this.render();
  }

  render(): void {
    this.cancelProgressiveWork();
    const realBrowser = isRealBrowserDom(this.container);
    if (this.needsRecompile) {
      this.needsRecompile = false;
      if (this.estimateTotalTiles() >= ASYNC_TILE_THRESHOLD && realBrowser) {
        this.needsAsyncInitialCompile = true;
      } else {
        this.recompileAll();
      }
    }
    if (this.leftSplitter) {
      this.leftSplitter.destroy();
      this.leftSplitter = null;
    }

    const targets: AtlasTarget[] = ['Blocks', 'Blocks emission', 'Items', 'Items emission'];
    const pendingInitialAsync = this.needsAsyncInitialCompile && !this.packedAtlases.has(this.activeTarget);
    const currentAtlas: PackedAtlas = pendingInitialAsync
      ? { target: this.activeTarget, width: 64, height: 64, tiles: [], textureCount: 0 }
      : this.packedAtlases.get(this.activeTarget) || this.compileTarget(this.activeTarget);
    const qLower = this.searchQuery.trim().toLowerCase();
    const filteredTiles = currentAtlas.tiles.filter((t) => {
      if (!qLower) return true;
      return t.name.toLowerCase().includes(qLower);
    });

    const needsChunking = filteredTiles.length > INITIAL_TILE_BATCH;
    const initialTiles = needsChunking ? filteredTiles.slice(0, INITIAL_TILE_BATCH) : filteredTiles;
    let extraSelectedTile: AtlasTile | null = null;
    if (needsChunking && this.selectedTileName && !initialTiles.some((t) => t.name === this.selectedTileName)) {
      extraSelectedTile = filteredTiles.find((t) => t.name === this.selectedTileName) ?? null;
    }
    const rowsNow = extraSelectedTile ? [...initialTiles, extraSelectedTile] : initialTiles;

    this.container.innerHTML = `
      <div id="atl-layout-root" class="atlases-panel" style="display:grid;grid-template-columns:var(--atl-left, 240px) minmax(0, 1fr);height:100%;width:100%;min-height:0;overflow:hidden;background:var(--bg);">
        <!-- LEFT PANE: Tile Outliner -->
        <aside id="atl-left-pane" class="dcc-pane" style="border-right:1px solid var(--line);position:relative;">
          <div class="dcc-pane-hdr">
            <span>Packed Tiles <small style="color:var(--dim);font-weight:400;">(${escapeHtml(filteredTiles.length)})</small></span>
            <span class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(currentAtlas.width)}×${escapeHtml(currentAtlas.height)}</span>
          </div>
          <div class="dcc-subbar">
            <input type="text" id="atl-search-input" class="dcc-input" placeholder="Search texture tiles..." value="${escapeHtml(this.searchQuery)}" />
          </div>
          <div id="atl-tiles-list" class="dcc-outliner">
            ${rowsNow.map((tile) => this.renderTileRowHtml(tile, realBrowser)).join('')}
          </div>
        </aside>

        <!-- RIGHT PANE: Interactive Atlas Viewport -->
        <section class="dcc-pane" style="background:var(--bg);display:flex;flex-direction:column;">
          <div class="dcc-pane-hdr" style="background:var(--panel);flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:2px;">
              ${targets
                .map(
                  (t) => `
                <button type="button" class="atl-target-tab dcc-icon-btn ${this.activeTarget === t ? 'on' : ''}" data-target="${t}">
                  ${t}
                </button>
              `,
                )
                .join('')}
            </div>

            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:11px;color:var(--dim);">Zoom</label>
              <input type="range" id="atl-zoom-slider" min="25" max="400" step="25" value="${escapeHtml(this.zoomPercent)}" style="width:90px;accent-color:var(--accent);cursor:pointer;" />
              <span id="atl-zoom-display" class="mono" style="font-size:11px;color:var(--text);min-width:38px;">${escapeHtml(this.zoomPercent)}%</span>
              <button type="button" id="atl-fit-btn" class="dcc-icon-btn">Fit</button>
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--dim);cursor:pointer;">
                <input type="checkbox" id="atl-grid-toggle" ${this.showGrid ? 'checked' : ''} />
                Grid
              </label>
              <button type="button" id="atl-recompile-btn" class="dcc-icon-btn" title="Rebuild Texture Atlases">${iconSvg('refresh', 12)} Recompile</button>
            </div>
          </div>

          <div id="atl-canvas-viewport" style="flex:1;overflow:auto;padding:12px;display:flex;align-items:flex-start;justify-content:flex-start;background:var(--bg);">
            <canvas id="atl-canvas" width="${escapeHtml(currentAtlas.width)}" height="${escapeHtml(currentAtlas.height)}" style="border:1px solid var(--line2);image-rendering:pixelated;width:${Math.round((currentAtlas.width * this.zoomPercent) / 100)}px;height:${Math.round((currentAtlas.height * this.zoomPercent) / 100)}px;cursor:crosshair;"></canvas>
          </div>

          <div class="dcc-subbar" style="border-top:1px solid var(--line);border-bottom:0;justify-content:space-between;font-size:11px;color:var(--dim);">
            <span id="atl-hover-info" class="mono">
              ${
                this.hoveredTile
                  ? `Tile: ${escapeHtml(this.hoveredTile.name)} | (${this.hoveredTile.x}, ${this.hoveredTile.y}) | ${this.hoveredTile.width}×${this.hoveredTile.height}px`
                  : 'Hover or click any tile on the atlas canvas to inspect coordinates'
              }
            </span>
            <span class="mono">${escapeHtml(this.activeTarget)} (${escapeHtml(currentAtlas.width)}×${escapeHtml(currentAtlas.height)}px)</span>
          </div>
        </section>
      </div>
    `;

    const layoutRoot = this.container.querySelector('#atl-layout-root') as HTMLElement | null;
    const leftPane = this.container.querySelector('#atl-left-pane') as HTMLElement | null;
    if (layoutRoot && leftPane) {
      this.leftSplitter = new Splitter({
        id: 'atl-left',
        container: layoutRoot,
        targetPanel: leftPane,
        cssVar: '--atl-left',
        defaultPx: 240,
        minPx: 160,
        maxPx: 420,
        direction: 'left',
      });
    }

    this.unsubProgress?.();
    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-atlases');

    const tilesListEl = this.container.querySelector('#atl-tiles-list') as HTMLElement | null;
    if (realBrowser && tilesListEl) {
      this.lazyHydrator = createLazyMediaHydrator({
        root: tilesListEl,
        batchPerFrame: 12,
        idleBatch: 8,
        hydrate: (slot) => {
          const pixKey = slot.dataset.pixKey || '';
          const pix = this.tilePixels.get(pixKey);
          if (!pix) return;
          const url = renderRgbaThumbDataUrl(pix);
          if (!url) return;
          slot.innerHTML = `<img src="${url}" alt="" style="width:100%;height:100%;display:block;image-rendering:pixelated;" />`;
        },
      });
      this.observeLazyTileThumbs(tilesListEl);
    }

    if (needsChunking && tilesListEl) {
      this.progressiveComplete = false;
      this.tileBatchJob = runProgressiveBatches({
        items: filteredTiles,
        startIndex: INITIAL_TILE_BATCH,
        chunkSize: TILE_CHUNK_SIZE,
        taskId: 'atlases-panel-tiles',
        label: 'Indexing packed atlas tiles',
        targetId: 'mh-sec-atlases',
        unitLabel: 'tiles',
        onBatch: (slice) => {
          if (this.destroyed || !tilesListEl) return;
          if (extraSelectedTile) {
            const dup = tilesListEl.querySelector<HTMLElement>(
              `.atl-tile-item[data-name="${CSS?.escape ? CSS.escape(extraSelectedTile.name) : extraSelectedTile.name.replace(/"/g, '\\"')}"]`,
            );
            if (dup && slice.some((t) => t.name === extraSelectedTile!.name)) {
              dup.remove();
              extraSelectedTile = null;
            }
          }
          const scratch = tilesListEl.ownerDocument
            ? tilesListEl.ownerDocument.createElement('div')
            : document.createElement('div');
          scratch.innerHTML = slice.map((tile) => this.renderTileRowHtml(tile, realBrowser)).join('');
          const created = Array.from(scratch.children) as HTMLElement[];
          for (const node of created) {
            node.remove?.();
            tilesListEl.appendChild(node);
          }
          if (realBrowser) {
            for (const node of created) {
              const slot = node.querySelector<HTMLElement>('.atl-thumb-slot');
              if (slot) this.lazyHydrator?.observe(slot);
            }
          }
        },
        onComplete: (done) => {
          this.tileBatchJob = null;
          if (done) {
            this.progressiveComplete = true;
            this.renderedDomKey = this.computeDomKey();
          }
        },
      });
    } else {
      this.progressiveComplete = !this.needsAsyncInitialCompile;
      this.renderedDomKey = this.needsAsyncInitialCompile ? null : this.computeDomKey();
    }

    this.mountCanvas(currentAtlas);
    this.attachEvents(currentAtlas);

    if (this.needsAsyncInitialCompile && !this.isCompilingAsync) {
      void this.recompileAllAsync();
    }
  }

  private renderBaseAtlasLayer(ctx: CanvasRenderingContext2D, atlas: PackedAtlas): void {
    ctx.imageSmoothingEnabled = false;

    // Subtle dark checkerboard background
    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, atlas.width, atlas.height);
    const cell = 8;
    ctx.fillStyle = '#1c1c20';
    for (let y = 0; y < atlas.height; y += cell) {
      for (let x = 0; x < atlas.width; x += cell) {
        if ((x / cell + y / cell) % 2 === 1) {
          ctx.fillRect(x, y, Math.min(cell, atlas.width - x), Math.min(cell, atlas.height - y));
        }
      }
    }

    const q = this.searchQuery.trim().toLowerCase();

    for (const tile of atlas.tiles) {
      const matchesSearch = !q || tile.name.toLowerCase().includes(q);
      const pix = this.tilePixels.get(`${this.activeTarget}:${tile.name}`);
      if (pix) {
        blitTilePixelsToCanvas(ctx, pix, tile.x, tile.y, tile.width, tile.height);
      } else {
        ctx.fillStyle = '#25252a';
        ctx.fillRect(tile.x, tile.y, tile.width, tile.height);
      }

      if (!matchesSearch) {
        ctx.fillStyle = 'rgba(20, 20, 22, 0.72)';
        ctx.fillRect(tile.x, tile.y, tile.width, tile.height);
      }

      if (this.showGrid) {
        ctx.strokeStyle = 'rgba(220, 220, 224, 0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(tile.x + 0.5, tile.y + 0.5, Math.max(1, tile.width - 1), Math.max(1, tile.height - 1));
      }
    }
  }

  private mountCanvas(atlas: PackedAtlas): void {
    const canvas = this.container.querySelector('#atl-canvas') as HTMLCanvasElement | null;
    if (!canvas || typeof canvas.getContext !== 'function') return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    const baseKey = `${this.compileRev}|${this.activeTarget}|${atlas.width}x${atlas.height}|${this.searchQuery.trim().toLowerCase()}|${this.showGrid ? 1 : 0}`;
    let drewCachedBase = false;
    if (isRealBrowserDom(this.container) && typeof ctx.drawImage === 'function') {
      if (!this.baseCanvasCache || this.baseCanvasCache.key !== baseKey) {
        try {
          const baseCanvas = document.createElement('canvas');
          baseCanvas.width = atlas.width;
          baseCanvas.height = atlas.height;
          const baseCtx = baseCanvas.getContext('2d');
          if (baseCtx) {
            this.renderBaseAtlasLayer(baseCtx, atlas);
            this.baseCanvasCache = { key: baseKey, canvas: baseCanvas };
          }
        } catch {
          this.baseCanvasCache = null;
        }
      }
      if (this.baseCanvasCache && this.baseCanvasCache.key === baseKey) {
        ctx.drawImage(this.baseCanvasCache.canvas, 0, 0);
        drewCachedBase = true;
      }
    }

    if (!drewCachedBase) {
      this.renderBaseAtlasLayer(ctx, atlas);
    }

    const strokeActiveTile = (tile: AtlasTile | null | undefined) => {
      if (!tile) return;
      ctx.strokeStyle = '#d9822b';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(tile.x + 0.5, tile.y + 0.5, Math.max(1, tile.width - 1), Math.max(1, tile.height - 1));
    };

    if (this.selectedTileName) {
      const sel = atlas.tiles.find((t) => t.name === this.selectedTileName);
      strokeActiveTile(sel);
    }
    if (this.hoveredTile && this.hoveredTile.name !== this.selectedTileName) {
      strokeActiveTile(this.hoveredTile);
    }
  }

  private attachEvents(atlas: PackedAtlas): void {
    // Target tabs
    this.container.querySelectorAll<HTMLElement>('.atl-target-tab').forEach((el) => {
      el.addEventListener('click', () => {
        const t = el.dataset.target as AtlasTarget;
        if (t) {
          this.activeTarget = t;
          this.hoveredTile = null;
          this.render();
        }
      });
    });

    // Zoom slider
    const zoomSlider = this.container.querySelector('#atl-zoom-slider') as HTMLInputElement | null;
    const zoomDisplay = this.container.querySelector('#atl-zoom-display') as HTMLElement | null;
    const canvas = this.container.querySelector('#atl-canvas') as HTMLCanvasElement | null;
    zoomSlider?.addEventListener('input', () => {
      this.zoomPercent = parseInt(zoomSlider.value, 10) || 100;
      this.renderedDomKey = this.progressiveComplete ? this.computeDomKey() : null;
      if (zoomDisplay) zoomDisplay.textContent = `${this.zoomPercent}%`;
      if (canvas) {
        canvas.style.width = `${Math.round((atlas.width * this.zoomPercent) / 100)}px`;
        canvas.style.height = `${Math.round((atlas.height * this.zoomPercent) / 100)}px`;
      }
    });

    // Fit button
    const fitBtn = this.container.querySelector('#atl-fit-btn') as HTMLButtonElement | null;
    fitBtn?.addEventListener('click', () => {
      this.zoomPercent = 100;
      this.render();
    });

    // Grid toggle
    const gridToggle = this.container.querySelector('#atl-grid-toggle') as HTMLInputElement | null;
    gridToggle?.addEventListener('change', () => {
      this.showGrid = gridToggle.checked;
      this.renderedDomKey = this.progressiveComplete ? this.computeDomKey() : null;
      this.mountCanvas(atlas);
    });

    // Search input (uses already-cached tilePixels, zero fast-png re-decode!)
    const searchInput = this.container.querySelector('#atl-search-input') as HTMLInputElement | null;
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      this.render();
    });

    // Recompile button
    const recompileBtn = this.container.querySelector('#atl-recompile-btn') as HTMLButtonElement | null;
    recompileBtn?.addEventListener('click', () => {
      if (this.estimateTotalTiles() >= ASYNC_TILE_THRESHOLD) {
        void this.recompileAllAsync().then(() => {
          this.callbacks?.onStatus(`Recompiled ${this.activeTarget} atlas`);
        });
      } else {
        this.recompileAll();
        this.render();
        this.callbacks?.onStatus(`Recompiled ${this.activeTarget} atlas`);
      }
    });

    // Canvas hover & click inspection
    canvas?.addEventListener('mousemove', (e: MouseEvent) => {
      const scale = this.zoomPercent / 100;
      const x = Math.floor((e.offsetX || 0) / scale);
      const y = Math.floor((e.offsetY || 0) / scale);
      const tile = hitTestAtlasTile(atlas, x, y);
      if (tile?.name !== this.hoveredTile?.name) {
        this.hoveredTile = tile;
        const hoverInfo = this.container.querySelector('#atl-hover-info');
        if (hoverInfo) {
          hoverInfo.textContent = tile
            ? `Tile: ${tile.name} | (${tile.x}, ${this.hoveredTile?.y ?? tile.y}) | ${tile.width}×${tile.height}px`
            : 'Hover or click any tile on the atlas canvas to inspect coordinates';
        }
        this.mountCanvas(atlas);
      }
    });

    canvas?.addEventListener('click', (e: MouseEvent) => {
      const scale = this.zoomPercent / 100;
      const x = Math.floor((e.offsetX || 0) / scale);
      const y = Math.floor((e.offsetY || 0) / scale);
      const tile = hitTestAtlasTile(atlas, x, y);
      this.selectedTileName = tile ? tile.name : null;
      this.renderedDomKey = this.progressiveComplete ? this.computeDomKey() : null;
      this.mountCanvas(atlas);
    });

    // Delegated tile list click (handles initial and progressively appended rows)
    const tilesListEl = this.container.querySelector('#atl-tiles-list') as HTMLElement | null;
    tilesListEl?.addEventListener('click', (e: Event) => {
      const row = (e.target as HTMLElement | null)?.closest?.('.atl-tile-item') as HTMLElement | null;
      if (!row) return;
      const name = row.dataset.name || '';
      const found = atlas.tiles.find((t) => t.name === name) || null;
      this.hoveredTile = found;
      this.selectedTileName = found ? found.name : null;
      tilesListEl.querySelectorAll<HTMLElement>('.atl-tile-item').forEach((el) => el.classList.remove('sel'));
      if (found) row.classList.add('sel');
      const hoverInfo = this.container.querySelector('#atl-hover-info');
      if (hoverInfo) {
        hoverInfo.textContent = found
          ? `Tile: ${found.name} | (${found.x}, ${found.y}) | ${found.width}×${found.height}px`
          : 'Hover or click any tile on the atlas canvas to inspect coordinates';
      }
      this.renderedDomKey = this.progressiveComplete ? this.computeDomKey() : null;
      this.mountCanvas(atlas);
    });
  }

  unmount(): void {
    this.destroyed = true;
    this.renderedDomKey = null;
    this.baseCanvasCache = null;
    this.cancelProgressiveWork();
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.leftSplitter) {
      this.leftSplitter.destroy();
      this.leftSplitter = null;
    }
    this.container.innerHTML = '';
  }

  destroy(): void {
    this.unmount();
  }
}
