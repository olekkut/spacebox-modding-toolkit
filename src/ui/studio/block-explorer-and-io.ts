// Col 1 Project Blocks explorer/search/delete, Spacebox Block window wiring (the form is panels/block-props-panel.ts),
// starter template modal, .png/.obj/.bbmodel import + drag-drop, and .zip/.obj/.bbmodel exports.

import {
  STUDIO_BLOCK_TYPES,
  buildCustomBlockModZip,
  buildObjPngExport,
  createBoxElement,
  createPresetProject,
  createStudioTexture,
  decodePngToRgba,
  exportBbmodel,
  importBbmodel,
  layerHasPixels,
  parseObjToStudioMesh,
  stampBevel,
  validateStudioProject,
  type StudioBlockType,
  type StudioIngredient,
  type StudioPresetKey,
  type StudioProject,
  type StudioTextureSlot,
} from '../../core/model-studio';
import { decode as decodePngHeader } from 'fast-png';
import { globalProgress } from '../../core/async-progress';
import { BLOCK_TYPE_HELP } from '../../core/spacebox-help';
import { buildWorkspaceZip, splitMeshComponents } from '../../core/studio-workspace';
import { escapeHtml, highlightJsonHtml } from '../../core/syntax-highlight';
import { UV_FACES } from '../../core/uv-edit';
import { blockThumbCache } from '../block-thumb-renderer';
import { blockIdProblem, markIdField, resetIdField } from '../components/id-field';
import { downloadBlob } from '../components/render-preserve';
import { captureCompareSnap, renderCanvas2d, syncTexSizeSelect } from './canvas-2d-renderer';
import {
  effectiveStudioBlockType,
  emitStoreChange,
  getStudioAvailableBlockTypes,
  pushStudioUndo,
  q,
  refreshActiveBlockThumb,
  syncLayerButtons,
  thumbSrcFor,
  type InspectorTab,
  type StudioContext,
} from './studio-state-and-shell';
import { allocateGpuTextures, syncGpuTextures } from './viewport-3d';
import { setPressed } from './pressed';
import type { PanelDef } from '../workspace/panel';
import { createBlockPropsPanel, type BlockPropsView } from './panels/block-props-panel';

export function selectWorkspaceBlock(ctx: StudioContext, idx: number): void {
  const ws = ctx.store.workspace;
  if (idx < 0 || idx >= ws.projects.length || idx === ctx.store.activeBlockIndex) return;
  ctx.store.activeBlockIndex = idx;
  const proj = ctx.store.project;
  ctx.store.selectedPartId = proj.elements[0]?.id ?? null;
  if (ctx.store.activeLayer !== 'on' && !layerHasPixels(proj.texture, ctx.store.activeLayer)) {
    ctx.store.activeLayer = 'on';
    syncLayerButtons(ctx);
  }
  ctx.compareSnap = null;
  ctx.compareCrossTex = null;
  captureCompareSnap(ctx, true);
  allocateGpuTextures(ctx);
  ctx.syncAll();
}

/** Thumbnail each block row showed last, so an edit can keep it while the new one waits. */
const shownThumbs = new WeakMap<StudioProject, string>();
const staleThumbs = new Set<StudioProject>();
let thumbTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * The block's thumbnail for its row. A thumbnail is a WebGL render of the whole model (a big texture is first packed
 * into an atlas), which took most of the time of every edit. A block that already has one keeps showing it, and the
 * new one is drawn once edits pause.
 */
function blockRowThumb(ctx: StudioContext, p: StudioProject): string {
  const cached = blockThumbCache.peekProjectThumb(p);
  if (cached) {
    shownThumbs.set(p, cached);
    return cached;
  }
  const shown = shownThumbs.get(p);
  if (shown) {
    staleThumbs.add(p);
    if (thumbTimer) clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => refreshStaleThumbs(ctx), 400);
    return shown;
  }
  const url = thumbSrcFor(ctx, p);
  shownThumbs.set(p, url);
  return url;
}

function refreshStaleThumbs(ctx: StudioContext): void {
  thumbTimer = null;
  const projects = ctx.store.workspace.projects;
  for (const p of staleThumbs) {
    const idx = projects.indexOf(p);
    if (idx < 0) continue;
    const url = thumbSrcFor(ctx, p);
    shownThumbs.set(p, url);
    const img = ctx.root.querySelector<HTMLImageElement>(`.st-brow[data-bidx="${idx}"] img.st-thumb`);
    if (img) img.src = url;
  }
  staleThumbs.clear();
}

export function renderBlockList(ctx: StudioContext): void {
  const host = q(ctx, '#st-blocks');
  const ws = ctx.store.workspace;
  const filter = ctx.blockFilter;
  const rows = ws.projects
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => !filter || p.meta.blockId.toLowerCase().includes(filter) || p.meta.name.toLowerCase().includes(filter));

  host.innerHTML = rows
    .map(({ p, idx }) => {
      const sel = idx === ctx.store.activeBlockIndex ? 'sel' : '';
      const hasOff = layerHasPixels(p.texture, 'off');
      const hasEm = layerHasPixels(p.texture, 'em');
      return `<div class="st-brow ${sel}" data-bidx="${idx}" title="${escapeHtml(p.meta.name)} (${escapeHtml(p.meta.blockId)})">
        <img class="st-thumb" src="${blockRowThumb(ctx, p)}" alt="" />
        <div class="st-bmeta">
          <div class="st-bname">${escapeHtml(p.meta.name)}</div>
          <div class="st-bid">${escapeHtml(p.meta.blockId)}</div>
        </div>
        <span class="st-bdots">
          ${hasOff ? '<span class="st-dot off" title="Has Inactive texture">OFF</span>' : ''}
          ${hasEm ? '<span class="st-dot em" title="Has Emissions glow map">EM</span>' : ''}
          ${ws.projects.length > 1 ? `<button type="button" class="st-bdel" data-bdel="${idx}" title="Remove block from pack">×</button>` : ''}
        </span>
      </div>`;
    })
    .join('');

  host.querySelectorAll<HTMLElement>('.st-brow').forEach((row) => {
    const idx = Number(row.dataset.bidx);
    const p = ws.projects[idx]!;
    row.addEventListener('click', (ev) => {
      const delBtn = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-bdel]');
      if (delBtn && ws.projects.length > 1) {
        const removedName = p.meta.blockId;
        ctx.selfNotifying = true;
        let ok = false;
        try {
          ok = ctx.store.deleteBlock(idx);
        } finally {
          ctx.selfNotifying = false;
        }
        if (ok) {
          blockThumbCache.invalidate();
          allocateGpuTextures(ctx);
          ctx.syncAll();
          emitStoreChange(ctx, 'workspace');
          ctx.cb.onStatus(`Removed "${removedName}" from pack`);
        }
        return;
      }
      selectWorkspaceBlock(ctx, idx);
    });
  });
}

function isKnownStudioBlockType(val: string): val is StudioBlockType {
  return (STUDIO_BLOCK_TYPES as readonly string[]).includes(val);
}

/** The block's JSON as the game will read it (the Raw JSON preview). */
export function blockJson(proj: StudioProject): Record<string, unknown> {
  const m = proj.meta;
  const model = m.modelName || m.blockId;
  const tex = m.texName || `${m.blockId}Tex`;
  const hasOff = layerHasPixels(proj.texture, 'off');
  const offName = tex.endsWith('_off') ? tex : m.isPatch ? `${tex}_off` : `${tex}Off`;
  const faces = (n: string) => ({ All: n, Up: n, Down: n, Left: n, Right: n, Forward: n, Back: n });
  const resolvedJsonType = m.rawType?.trim() || (m.type === 'cube' ? 'block' : m.type);
  const preservedExtra =
    m.rawBlockJson && typeof m.rawBlockJson === 'object' ? m.rawBlockJson : {};
  const obj = m.isPatch
    ? {
        ...preservedExtra,
        ID: m.blockId,
        Model: model,
        IsTransparent: m.isTransparent,
        FrontDirection: m.frontDirection,
        Textures: hasOff ? { Active: faces(tex), Inactive: faces(offName) } : { Active: faces(tex) },
      }
    : {
        ...preservedExtra,
        ID: m.blockId,
        Name: m.name,
        Description: m.description,
        Category: m.category,
        Type: resolvedJsonType,
        Model: model,
        IsTransparent: m.isTransparent,
        FrontDirection: m.frontDirection,
        Mass: m.mass,
        Durability: m.durability,
        PowerToDrill: m.powerToDrill,
        Textures: hasOff ? { Active: faces(tex), Inactive: faces(offName) } : { Active: faces(tex) },
      };
  return obj;
}

/** Redraws the Spacebox Block window (a module panel, see panels/block-props-panel.ts) when it is mounted. */
export function renderMeta(ctx: StudioContext): void {
  syncTexSizeSelect(ctx);
  ctx.blockPropsPanel?.onShow?.();
}

/** What the Spacebox Block window shows, read from the open block. */
export function blockPropsView(ctx: StudioContext): BlockPropsView {
  const proj = ctx.store.project;
  const m = proj.meta;
  const type = effectiveStudioBlockType(m, ctx.store.targetVersion);
  const helpMap = BLOCK_TYPE_HELP as Record<string, string>;
  const check = validateStudioProject(proj);
  return {
    blockId: m.blockId,
    name: m.name,
    description: m.description,
    types: getStudioAvailableBlockTypes(ctx),
    type,
    typeHelp: helpMap[type] ?? helpMap[m.type] ?? '',
    mass: m.mass,
    durability: m.durability,
    powerToDrill: m.powerToDrill,
    efficiency: m.efficiency ?? 1,
    isTransparent: m.isTransparent,
    isPatch: Boolean(m.isPatch),
    recipe: m.ingredients.map((r) => `${r.item}:${r.qty}`).join(', '),
    errors: check.valid ? [] : check.errors,
  };
}

function parseRecipe(v: string): StudioIngredient[] {
  const items: StudioIngredient[] = [];
  for (const tok of v.split(',')) {
    const [item, qty] = tok.split(':').map((s) => s.trim());
    if (item) items.push({ item, qty: Math.max(1, Math.min(255, Math.round(Number(qty) || 1))) });
  }
  return items.length ? items : [{ item: 'iron_panels', qty: 2 }];
}

/** The Spacebox Block window bound to this studio. */
export function createStudioBlockPropsPanel(ctx: StudioContext): PanelDef {
  /** A field that shows in the block list (id, name, ...) changed. */
  const metaEdited = () => {
    blockThumbCache.invalidate();
    renderBlockList(ctx);
    emitStoreChange(ctx, 'meta');
  };
  return createBlockPropsPanel({
    view: () => blockPropsView(ctx),
    json: () => blockJson(ctx.store.project),
    renameId: (id) => {
      const ok = ctx.store.renameProjectBlockId(ctx.store.project, id);
      metaEdited();
      return ok ? null : blockIdProblem(id, ctx.store.blockIdTaken(id, ctx.store.project));
    },
    setText: (field, v) => {
      const m = ctx.store.project.meta;
      if (field === 'name') m.name = v;
      else if (field === 'description') m.description = v;
      else if (field === 'efficiency') m.efficiency = Number(v) || 1;
      else if (field === 'recipe') m.ingredients = parseRecipe(v);
      else m[field] = Math.round(Number(v) || 0);
      metaEdited();
    },
    setFlag: (field, on) => {
      ctx.store.project.meta[field] = on;
      emitStoreChange(ctx, 'meta');
    },
    setType: (nextType) => {
      const m = ctx.store.project.meta;
      m.rawType = nextType === 'cube' ? 'block' : nextType;
      m.type = isKnownStudioBlockType(nextType) ? nextType : 'cube';
      if (m.rawBlockJson && typeof m.rawBlockJson === 'object') m.rawBlockJson.Type = m.rawType;
      emitStoreChange(ctx, 'meta');
    },
  });
}

export function bindBlockExplorerAndIo(ctx: StudioContext): void {
  // Starter template modal
  q(ctx, '#st-new-block').addEventListener('click', () => {
    q(ctx, '#st-tpl-mod').textContent = ctx.store.workspace.modName || ctx.store.workspace.modId;
    q(ctx, '#st-starter-modal').classList.add('show');
  });
  q(ctx, '#st-tpl-cancel').addEventListener('click', () => q(ctx, '#st-starter-modal').classList.remove('show'));
  q(ctx, '#st-starter-modal').addEventListener('mousedown', (e) => {
    if (e.target === q(ctx, '#st-starter-modal')) q(ctx, '#st-starter-modal').classList.remove('show');
  });
  q(ctx, '#st-tpl-cards').addEventListener('click', (e) => {
    const card = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tpl]');
    if (!card) return;
    const tpl = card.dataset.tpl!;
    const append = q<HTMLInputElement>(ctx, '#st-tpl-append').checked;
    let nextProj: StudioProject;
    if (tpl === '__blank') {
      nextProj = createPresetProject('hull_wedge');
      const box = createBoxElement({ name: 'Main Body', from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] });
      box.uvMode = 'face';
      for (const f of UV_FACES) {
        box.faces[f].uv = [0, 0, 32, 32];
        box.faces[f].rotation = 0;
        delete box.faces[f].textureId;
      }
      nextProj.elements = [box];
      nextProj.textures = undefined;
      nextProj.texture = createStudioTexture(32);
      stampBevel(nextProj.texture, undefined, 'on', 28);
      nextProj.meta.cubeMapping = 'single';
      nextProj.meta.blockId = `custom_block_${ctx.store.workspace.projects.length + 1}`;
      nextProj.meta.name = 'Custom Block';
      nextProj.meta.description = 'Clean block ready for sculpting and painting.';
      nextProj.meta.type = 'cube';
    } else {
      nextProj = createPresetProject(tpl as StudioPresetKey);
    }
    nextProj.meta.isPatch = false;
    q(ctx, '#st-starter-modal').classList.remove('show');
    ctx.selfNotifying = true;
    try {
      ctx.store.addProject(nextProj, append);
    } finally {
      ctx.selfNotifying = false;
    }
    captureCompareSnap(ctx, true);
    allocateGpuTextures(ctx);
    ctx.syncAll();
    emitStoreChange(ctx, 'workspace');
    ctx.cb.onStatus(`Created "${ctx.store.project.meta.name}"`);
  });

  // File import (.bbmodel / .obj / .png) + Viewport Drag & Drop
  const importSingleFile = async (f: File) => {
    try {
      await globalProgress.runTask(
        {
          id: 'studio-import',
          label: `Importing ${f.name}...`,
          scope: 'viewport',
          targetId: 'st-vp-wrap',
          progress: 15,
        },
        async (reporter) => {
          pushStudioUndo(ctx);
          const proj = ctx.store.project;
          if (/\.png$/i.test(f.name)) {
            const bytes = new Uint8Array(await f.arrayBuffer());
            reporter.update(60, 'Decoding PNG texture...');
            const { width: W, height: H } = proj.texture;
            const src = decodePngHeader(bytes);
            proj.texture[ctx.store.activeLayer] = decodePngToRgba(bytes, W, H);
            ctx.activeCrossSession = null;
            blockThumbCache.invalidate(proj.meta.blockId);
            syncGpuTextures(ctx);
            renderCanvas2d(ctx);
            refreshActiveBlockThumb(ctx);
            emitStoreChange(ctx, 'paint');
            reporter.update(100, 'Imported');
            const target = proj.textures?.length ? (proj.texture as StudioTextureSlot).name || 'the texture' : 'the texture';
            const layerName = { on: 'Active', off: 'Inactive', em: 'Emissions' }[ctx.store.activeLayer];
            const scaled = src.width !== W || src.height !== H;
            ctx.cb.onStatus(
              `Imported ${f.name} onto ${target} (${layerName} layer)` +
              (scaled ? `, scaled from ${src.width}x${src.height} to ${W}x${H}. Textures > Import PNG keeps its own size.` : ''),
            );
          } else if (/\.obj$/i.test(f.name)) {
            const text = new TextDecoder().decode(new Uint8Array(await f.arrayBuffer()));
            reporter.update(55, 'Parsing Wavefront .obj mesh...');
            const rawMesh = parseObjToStudioMesh(text, f.name.replace(/\.obj$/i, ''));
            const parts = splitMeshComponents(rawMesh);
            proj.elements.push(...parts);
            ctx.store.selectedPartId = parts[0]?.id ?? null;
            blockThumbCache.invalidate(proj.meta.blockId);
            reporter.update(85, 'Rebuilding viewport geometry...');
            ctx.syncAll();
            reporter.update(100, 'Imported');
            ctx.cb.onStatus(`Imported .obj mesh "${rawMesh.name}" (${parts.length} parts)`);
          } else {
            const text = new TextDecoder().decode(new Uint8Array(await f.arrayBuffer()));
            reporter.update(55, 'Importing Blockbench .bbmodel...');
            const imported = importBbmodel(text);
            imported.meta.modId = ctx.store.workspace.modId;
            imported.meta.modName = ctx.store.workspace.modName;
            ctx.store.workspace.projects[ctx.store.activeBlockIndex] = imported;
            ctx.store.selectedPartId = imported.elements[0]?.id ?? null;
            blockThumbCache.invalidate();
            reporter.update(85, 'Uploading GPU textures...');
            allocateGpuTextures(ctx);
            ctx.syncAll();
            reporter.update(100, 'Imported');
            ctx.cb.onStatus(`Imported Blockbench model "${imported.meta.name}"`);
          }
        },
      );
    } catch (err) {
      ctx.cb.onError(err instanceof Error ? err.message : String(err));
    }
  };
  q(ctx, '#st-import').addEventListener('click', () => q<HTMLInputElement>(ctx, '#st-in-import').click());
  q<HTMLInputElement>(ctx, '#st-in-import').addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) void importSingleFile(f);
    (e.target as HTMLInputElement).value = '';
  });

  const vp = q<HTMLElement>(ctx, '#st-vp-wrap');
  vp.addEventListener('dragover', (e) => {
    e.preventDefault();
    vp.classList.add('over');
  });
  vp.addEventListener('dragleave', () => vp.classList.remove('over'));
  vp.addEventListener('drop', (e) => {
    e.preventDefault();
    vp.classList.remove('over');
    const f = e.dataTransfer?.files[0];
    if (f) void importSingleFile(f);
  });

  // Col 1 Search & Proxy Buttons
  q(ctx, '#st-block-filter').addEventListener('input', (e) => {
    ctx.blockFilter = (e.target as HTMLInputElement).value.trim().toLowerCase();
    renderBlockList(ctx);
  });
  ctx.root.querySelectorAll<HTMLButtonElement>('[data-proxy-click]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.proxyClick;
      if (targetId) (ctx.root.querySelector(`#${targetId}`) as HTMLElement | null)?.click();
    });
  });

  // Right inspector tabs & Raw JSON toggle
  q(ctx, '#st-rtabs').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-rtab]');
    if (!btn) return;
    ctx.inspectorTab = btn.dataset.rtab as InspectorTab;
    ctx.root.querySelectorAll('#st-rtabs button').forEach((b) => setPressed(b, b === btn));
    if (typeof CustomEvent === 'function') {
      ctx.root.dispatchEvent(
        new CustomEvent('st:focus-panel', {
          detail: ctx.inspectorTab === 'block' ? 'st-blockdef' : 'st-transform',
          bubbles: true,
        }),
      );
    }
  });
  // Exports
  q(ctx, '#st-btn-packzip').addEventListener('click', () => {
    void ctx.store
      .exportZipAsync()
      .then(() => {
        ctx.cb.onStatus(`Exported "${ctx.store.workspace.modName}" (${ctx.store.workspace.projects.length} blocks)`);
      })
      .catch((err) => {
        ctx.cb.onError(err instanceof Error ? err.message : String(err));
      });
  });
  q(ctx, '#st-btn-zip').addEventListener('click', () => {
    try {
      const proj = ctx.store.project;
      const zip = proj.meta.isPatch
        ? buildWorkspaceZip({ ...ctx.store.workspace, projects: [proj] })
        : buildCustomBlockModZip(proj);
      downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${proj.meta.modId}_${proj.meta.blockId}.zip`);
      ctx.cb.onStatus(`Exported single block mod "${proj.meta.blockId}"`);
    } catch (err) {
      ctx.cb.onError(err instanceof Error ? err.message : String(err));
    }
  });
  q(ctx, '#st-btn-obj').addEventListener('click', () => {
    const proj = ctx.store.project;
    const { obj, png } = buildObjPngExport(proj);
    downloadBlob(new Blob([obj], { type: 'text/plain' }), `${proj.meta.modelName || proj.meta.blockId}.obj`);
    downloadBlob(new Blob([png as BlobPart], { type: 'image/png' }), `${proj.meta.texName || proj.meta.blockId}.png`);
    ctx.cb.onStatus(proj.textures && proj.textures.length > 1
      ? `Exported .obj + .png (${proj.textures.length} textures baked into one image)`
      : 'Exported .obj + .png');
  });
  q(ctx, '#st-btn-bb').addEventListener('click', () => {
    const proj = ctx.store.project;
    const bb = exportBbmodel(proj);
    downloadBlob(new Blob([bb], { type: 'application/json' }), `${proj.meta.blockId}.bbmodel`);
    ctx.cb.onStatus(`Exported ${proj.meta.blockId}.bbmodel`);
  });
}
