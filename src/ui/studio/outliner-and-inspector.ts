// Col 4 Parts Outliner tree (inline rename, hide, lock, origin toggle, part add/duplicate/delete/unwrap),
// 3D Element Transform Inspector, and 3-column Splitter setup for ModelStudioPanel.

import {
  activeTextureSlotId,
  allocateElementUv,
  autoUnwrapProject,
  bakeElementRotation,
  createBoxElement,
  createCylinderElement,
  duplicateElement,
  elementUvRects,
  getElementBounds,
  getElementWorldCenter,
  mirrorElementAxis,
  setElementPivot,
  setElementPosition,
  setElementSize,
  ROTATION_SNAP_DEG,
  gridStepLabel,
  snapBoundsToGrid,
  translateElementBy,
  referenceDensity,
  type AxisName,
  type StudioElement,
  type StudioTextureSlot,
  type V3,
} from '../../core/model-studio';
import { escapeHtml } from '../../core/syntax-highlight';
import { loadGraphicsPrefs } from '../components/graphics-prefs';
import { iconSvg, treeIconSvg } from '../components/icons';
import { Splitter, attachNumericScrubbing } from '../components/splitter';
import { renderCanvas2d, slotThumbUrl } from './canvas-2d-renderer';
import {
  emitStoreChange,
  pushStudioUndo,
  q,
  selectedElement,
  type StudioContext,
} from './studio-state-and-shell';
import { loadSizeAnchor, saveSizeAnchor, setElementSizeAnchored, type SizeAnchor } from './size-anchor';
import { isStickToSurface, setPendingPlacement } from './surface-placement';
import { texelDensityWarning } from './texel-density';
import { redetectCubeMapping, selectTextureSlot } from './uv-editor-2d';
import { allocateGpuTextures, rebuildMeshOnly, resizeViewport, syncTransformGizmo } from './viewport-3d';

export function deleteSelectedPart(ctx: StudioContext): void {
  const proj = ctx.store.project;
  const sel = selectedElement(ctx);
  if (!sel) return;
  if (sel.locked) {
    ctx.cb.onStatus(`"${sel.name}" is locked: unlock it in the outliner to delete it`);
    return;
  }
  if (proj.elements.length <= 1) {
    ctx.cb.onStatus('A block needs at least one part: add another part before deleting this one');
    return;
  }
  pushStudioUndo(ctx);
  proj.elements = proj.elements.filter((e) => e.id !== sel.id);
  ctx.store.selectedPartId = proj.elements[0]?.id ?? null;
  ctx.syncAll();
  ctx.cb.onStatus(`Deleted "${sel.name}" (Ctrl+Z to undo)`);
}

export function duplicateSelected(ctx: StudioContext): void {
  const sel = selectedElement(ctx);
  if (!sel) return;
  const proj = ctx.store.project;
  pushStudioUndo(ctx);
  const copy = duplicateElement(sel);
  proj.elements.push(copy);
  ctx.store.selectedPartId = copy.id;
  allocateElementUv(proj, copy);
  allocateGpuTextures(ctx);
  ctx.syncAll();
  ctx.cb.onStatus(`Duplicated "${sel.name}"`);
}

export function renderOutliner(ctx: StudioContext): void {
  const list = q(ctx, '#st-outliner');
  const p = ctx.store.project;
  const open = (k: string) => !ctx.olClosed.has(k);
  const tri = (k: string) =>
    `<button type="button" class="ol-tri" data-ol-toggle="${k}" title="Expand / collapse">${open(k) ? '&#9662;' : '&#9656;'}</button>`;
  const pad = (depth: number) => `style="padding-left:${4 + depth * 14}px"`;
  const originOn = ctx.originHelpers[0]?.visible !== false;
  const slots: StudioTextureSlot[] = p.textures?.length
    ? p.textures
    : [{ ...(p.texture as StudioTextureSlot), id: '', name: `${p.meta.texName || p.meta.blockId}.png` }];
  const activeSlot = activeTextureSlotId(p);
  const rows: string[] = [];
  rows.push(
    `<div class="ol-row ol-root" ${pad(0)}>${tri('root')}${treeIconSvg('assembly')}<span class="ol-name"><b>${escapeHtml(p.meta.name || p.meta.blockId)}</b> <small>(${escapeHtml(p.meta.blockId)})</small></span></div>`,
  );
  if (open('root')) {
    rows.push(
      `<div class="ol-row" data-ol="meta" tabindex="0" ${pad(1)} title="Spacebox block properties"><span class="ol-tri"></span>${treeIconSvg('settings')}<span class="ol-name">Block Definition</span></div>`,
    );
    rows.push(
      `<div class="ol-row" data-ol="origin" ${pad(1)} title="Origin and FrontDirection arrow"><span class="ol-tri"></span>${treeIconSvg('origin')}<span class="ol-name">Origin / FrontDirection</span><span class="ol-acts"><button type="button" class="ol-eye${originOn ? '' : ' off'}" data-ol-origin="1" title="Show / hide the origin axes">${iconSvg('eye', 12)}</button></span></div>`,
    );
    rows.push(
      `<div class="ol-row" ${pad(1)}>${tri('tex')}${treeIconSvg('textures')}<span class="ol-name">Textures <small>${slots.length}</small></span></div>`,
    );
    if (open('tex')) {
      for (const sl of slots) {
        rows.push(
          `<div class="ol-row ol-tex${sl.id === activeSlot ? ' sel' : ''}" data-ol-slot="${escapeHtml(sl.id)}" tabindex="0" ${pad(2)} title="Edit ${escapeHtml(sl.name)}"><span class="ol-tri"></span><img src="${slotThumbUrl(ctx, sl)}" alt="" width="14" height="14" class="ol-thumb" /><span class="ol-name">${escapeHtml(sl.name)}</span><small class="ol-dim">${sl.width}x${sl.height}</small></div>`,
        );
      }
    }
    rows.push(
      `<div class="ol-row" ${pad(1)}>${tri('geo')}${treeIconSvg('group')}<span class="ol-name">Parts <small>${p.elements.length}</small></span></div>`,
    );
    if (open('geo')) {
      for (const el of p.elements) {
        const sel = el.id === ctx.store.selectedPartId ? ' sel' : '';
        const vis = el.visible !== false;
        const icon =
          el.kind === 'box' ? treeIconSvg('box') : el.kind === 'cylinder' ? treeIconSvg('cylinder') : treeIconSvg('mesh');
        rows.push(`<div class="st-el ol-row ol-part${sel}${vis ? '' : ' hidden-part'}${el.locked ? ' locked' : ''}" data-id="${el.id}" tabindex="0" ${pad(2)} title="${el.kind} part (double-click the name or press F2 to rename)">
          <span class="ol-tri"></span>${icon}
          <span class="st-elname ol-name" data-ol-rename="${el.id}">${escapeHtml(el.name)}</span>
          <span class="ol-acts">
            <button type="button" class="st-eye ol-eye${vis ? '' : ' off'}" data-eye="${el.id}" title="Show / hide part">${iconSvg('eye', 12)}</button>
            <button type="button" class="ol-lock${el.locked ? ' on' : ''}" data-lock="${el.id}" title="Lock / unlock part">${iconSvg('lock', 12)}</button>
          </span>
        </div>`);
      }
    }
  }
  list.innerHTML = rows.join('');
  list.classList.add('ol-tree');
}

export function bindOutliner(ctx: StudioContext): void {
  const list = q(ctx, '#st-outliner');
  list.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    const btn = t.closest<HTMLButtonElement>('button');
    if (btn?.dataset.olToggle) {
      const k = btn.dataset.olToggle;
      if (ctx.olClosed.has(k)) ctx.olClosed.delete(k);
      else ctx.olClosed.add(k);
      renderOutliner(ctx);
      return;
    }
    if (btn?.dataset.olOrigin) {
      const on = !(ctx.originHelpers[0]?.visible !== false);
      for (const h of ctx.originHelpers) h.visible = on;
      renderOutliner(ctx);
      return;
    }
    if (btn?.dataset.eye) {
      const el = ctx.store.project.elements.find((x) => x.id === btn.dataset.eye);
      if (el) {
        pushStudioUndo(ctx);
        el.visible = el.visible === false;
        ctx.syncAll();
      }
      return;
    }
    if (btn?.dataset.lock) {
      const el = ctx.store.project.elements.find((x) => x.id === btn.dataset.lock);
      if (el) {
        pushStudioUndo(ctx);
        el.locked = !el.locked;
        renderOutliner(ctx);
        renderElementProps(ctx);
        syncTransformGizmo(ctx);
        ctx.cb.onStatus(`${el.name} ${el.locked ? 'locked' : 'unlocked'}`);
      }
      return;
    }
    const row = t.closest<HTMLElement>('.ol-row');
    if (!row) return;
    if (row.dataset.ol === 'meta') {
      ctx.root.querySelector<HTMLButtonElement>('#st-rtabs button[data-rtab="block"]')?.click();
      return;
    }
    if (row.dataset.olSlot !== undefined) {
      selectTextureSlot(ctx, row.dataset.olSlot);
      renderOutliner(ctx);
      return;
    }
    if (row.dataset.id) {
      ctx.store.selectedPartId = row.dataset.id;
      renderOutliner(ctx);
      renderElementProps(ctx);
      rebuildMeshOnly(ctx);
      syncTransformGizmo(ctx);
      renderCanvas2d(ctx);
    }
  });
  // Keyboard: Enter / Space picks the focused row, Up / Down move between rows.
  list.addEventListener('keydown', (ev) => {
    const row = ev.target as HTMLElement;
    if (!row.classList?.contains('ol-row')) return;
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      ev.stopPropagation();
      const key = row.dataset.id ?? row.dataset.olSlot ?? row.dataset.ol;
      row.click();
      if (key !== undefined) {
        const again = [...list.querySelectorAll<HTMLElement>('.ol-row[tabindex]')].find(
          (r) => (r.dataset.id ?? r.dataset.olSlot ?? r.dataset.ol) === key,
        );
        again?.focus();
      }
    } else if (ev.key === 'F2' && row.dataset.id) {
      ev.preventDefault();
      ev.stopPropagation();
      const span = row.querySelector<HTMLElement>('[data-ol-rename]');
      if (span) startPartRename(span);
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const rows = [...list.querySelectorAll<HTMLElement>('.ol-row[tabindex]')];
      const next = rows[rows.indexOf(row) + (ev.key === 'ArrowDown' ? 1 : -1)];
      if (next) {
        ev.preventDefault();
        next.focus();
      }
    }
  });
  list.addEventListener('dblclick', (ev) => {
    const span = (ev.target as HTMLElement).closest<HTMLElement>('[data-ol-rename]');
    if (span) startPartRename(span);
  });
  /** Swaps a part's name in the outliner for a text field (double-click or F2). */
  function startPartRename(span: HTMLElement): void {
    const id = span.dataset.olRename;
    const el = id ? ctx.store.project.elements.find((x) => x.id === id) : undefined;
    if (!el) return;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = el.name;
    inp.className = 'ol-rename';
    span.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      if (commit && v && v !== el.name) {
        pushStudioUndo(ctx);
        el.name = v;
        ctx.syncAll();
      } else {
        renderOutliner(ctx);
      }
    };
    // Enter and Esc hand focus back to the part's row, so the outliner can be used on from the keyboard.
    const refocus = () => [...list.querySelectorAll<HTMLElement>('.ol-part')].find((r) => r.dataset.id === id)?.focus();
    inp.addEventListener('keydown', (k) => {
      if (k.key === 'Enter') { finish(true); refocus(); }
      else if (k.key === 'Escape') { finish(false); refocus(); }
      k.stopPropagation();
    });
    inp.addEventListener('blur', () => finish(true));
  }
}

/** Remembered across parts and sessions; centre keeps the old behaviour. */
let sizeAnchor: SizeAnchor = loadSizeAnchor();

export function renderElementProps(ctx: StudioContext): void {
  const host = q(ctx, '#st-el-props');
  const el = selectedElement(ctx);
  if (!el) {
    host.innerHTML = '<div class="muted">Click any part in the 3D view or Outliner.</div>';
    return;
  }

  const bounds = getElementBounds(el);
  const toUi = (v: number) => (ctx.unitMode === 'px' ? Number((v * 16).toFixed(2)) : Number(v.toFixed(4)));
  // Typed values are kept as typed; the spinner and label scrubbing step by the grid step while snap is on.
  const fromUi = (v: number) => Number((ctx.unitMode === 'px' ? v / 16 : v).toFixed(4));
  const stepBlocks = ctx.snapGrid ? 1 / ctx.gridSteps : 1 / 64;
  const step = String(ctx.unitMode === 'px' ? stepBlocks * 16 : stepBlocks);
  const rotStep = ctx.snapGrid ? String(ROTATION_SNAP_DEG) : '1';
  const gridName = `${gridStepLabel(ctx.gridSteps)} block`;

  const axisGroup = (group: string, vals: readonly [number, number, number], st: string, isDeg = false) => {
    const f = (n: number) => (isDeg ? Math.round(n * 10) / 10 : toUi(n));
    return `<div class="st-trow">
      <label class="st-axis ax"><span>X</span><input type="number" step="${st}" data-grp="${group}" data-a="0" value="${f(vals[0])}" /></label>
      <label class="st-axis ay"><span>Y</span><input type="number" step="${st}" data-grp="${group}" data-a="1" value="${f(vals[1])}" /></label>
      <label class="st-axis az"><span>Z</span><input type="number" step="${st}" data-grp="${group}" data-a="2" value="${f(vals[2])}" /></label>
    </div>`;
  };

  let extraHtml = '';
  if (el.kind === 'cylinder') {
    extraHtml = `
      <div class="st-tgroup">
        <div class="st-thead"><b>Cylinder Geometry</b></div>
        <div class="st-triple">
          <label>R Top <input type="number" step="${step}" min="0" data-scalar="radiusTop" value="${toUi(el.radiusTop)}" /></label>
          <label>R Bot <input type="number" step="${step}" min="0" data-scalar="radiusBottom" value="${toUi(el.radiusBottom)}" /></label>
          <label>Segs <input type="number" step="1" min="6" max="64" data-raw="segments" value="${el.segments}" /></label>
        </div>
        <div class="st-triple">
          <label>Axis <select id="st-cyl-axis">
            <option value="x" ${el.axis === 'x' ? 'selected' : ''}>X</option>
            <option value="y" ${el.axis === 'y' ? 'selected' : ''}>Y</option>
            <option value="z" ${el.axis === 'z' ? 'selected' : ''}>Z</option>
          </select></label>
        </div>
      </div>`;
  } else if (el.kind === 'mesh') {
    const islands = elementUvRects({ ...ctx.store.project, uvRegions: undefined, elements: [el] }).length;
    extraHtml = `<div class="muted" style="font-size:11px;margin-top:6px">Mesh assembly: ${Math.floor(el.indices.length / 3)} tris, ${islands} UV island${islands === 1 ? '' : 's'}</div>`;
  }

  const densityWarn = texelDensityWarning(el, referenceDensity(ctx.store.project.elements));
  if (densityWarn) {
    extraHtml += `<div class="st-density-warn" role="note" title="Faces whose pixels per block differ from the rest of the model look sharper or blurrier in game. Resize the UV rectangle or the part to match.">Texel density: ${escapeHtml(densityWarn)}</div>`;
  }

  host.innerHTML = `
    <label class="f">Part Name <input id="st-el-name" type="text" value="${escapeHtml(el.name)}" /></label>
    <div class="st-tgroup">
      <div class="st-thead"><b>Position</b>
        <span class="st-tacts">
          <button type="button" data-qact="center-xz" title="Center part horizontally on X=0, Z=0">Center XZ</button>
          <button type="button" data-qact="floor-y" title="Rest bottom of part cleanly on block floor (Y = -8px)">Floor</button>
        </span>
      </div>
      ${axisGroup('pos', bounds.center, step)}
    </div>
    <div class="st-tgroup">
      <div class="st-thead"><b>Size</b>
        <span class="st-tacts">
          <select id="st-size-anchor" title="Typed sizes grow from the centre, or keep the min or max edge fixed" aria-label="Size edits keep">
            ${(['center', 'min', 'max'] as const).map((a) => `<option value="${a}"${a === sizeAnchor ? ' selected' : ''}>${a === 'min' ? 'Min' : a === 'max' ? 'Max' : 'Centre'}</option>`).join('')}
          </select>
          <button type="button" data-qact="snap-px" title="Move every edge of the part onto the ${gridName} grid">To Grid</button>
        </span>
      </div>
      ${axisGroup('size', bounds.size, step)}
    </div>
    <div class="st-tgroup">
      <div class="st-thead"><b>Pivot Point</b>
        <span class="st-tacts">
          <button type="button" data-qact="piv-center" title="Move pivot to part center">Center</button>
          <button type="button" data-qact="piv-origin" title="Move pivot to block origin (0,0,0)">Origin</button>
        </span>
      </div>
      ${axisGroup('pivot', el.pivot, step)}
    </div>
    <div class="st-tgroup">
      <div class="st-thead"><b>Rotation (°)</b>
        <span class="st-tacts">
          <button type="button" data-qact="rot-90y" title="Rotate +90° around Y">+90°Y</button>
          <button type="button" data-qact="rot-zero" title="Reset rotation to 0°">Zero</button>
          <button type="button" data-qact="rot-bake" title="Bake rotation into coordinates and zero angle">Bake</button>
        </span>
      </div>
      ${axisGroup('rot', el.rotation, rotStep, true)}
    </div>
    <div class="st-qstrip">
      <button type="button" data-qact="mirror-x">Mirror X</button>
      <button type="button" data-qact="mirror-y">Mirror Y</button>
      <button type="button" data-qact="mirror-z">Mirror Z</button>
    </div>
    ${extraHtml}
  `;

  let pushedOnFocus = false;
  const ensureUndo = () => {
    if (!pushedOnFocus) {
      pushStudioUndo(ctx);
      pushedOnFocus = true;
    }
  };

  host.querySelector<HTMLSelectElement>('#st-size-anchor')?.addEventListener('change', (e) => {
    sizeAnchor = (e.target as HTMLSelectElement).value as SizeAnchor;
    saveSizeAnchor(sizeAnchor);
  });

  // Each visit to the name field is one undo step, like the number fields.
  host.querySelector('#st-el-name')?.addEventListener('focus', () => { pushedOnFocus = false; });
  host.querySelector('#st-el-name')?.addEventListener('input', (e) => {
    ensureUndo();
    el.name = (e.target as HTMLInputElement).value;
    renderOutliner(ctx);
  });

  host.querySelectorAll<HTMLInputElement>('input[data-grp]').forEach((inp) => {
    inp.addEventListener('focus', () => { pushedOnFocus = false; });
    inp.addEventListener('input', () => {
      ensureUndo();
      const grp = inp.dataset.grp!;
      const a = Number(inp.dataset.a!);
      const raw = Number(inp.value);
      if (!Number.isFinite(raw)) return;

      if (grp === 'pos') {
        const cur = getElementBounds(el).center;
        cur[a] = fromUi(raw);
        setElementPosition(el, cur);
      } else if (grp === 'size') {
        setElementSizeAnchored(el, a as 0 | 1 | 2, Math.max(1 / 64, Math.abs(fromUi(raw))), sizeAnchor);
        // An edge-anchored edit moves the centre; keep the Position field in step while typing.
        const posIn = host.querySelector<HTMLInputElement>(`input[data-grp="pos"][data-a="${a}"]`);
        if (posIn) posIn.value = String(toUi(getElementBounds(el).center[a]!));
      } else if (grp === 'pivot') {
        const piv: V3 = [...el.pivot] as V3;
        piv[a] = fromUi(raw);
        setElementPivot(el, piv, true);
      } else if (grp === 'rot') {
        el.rotation[a] = raw;
      }
      rebuildMeshOnly(ctx);
      syncTransformGizmo(ctx);
      renderCanvas2d(ctx);
    });
  });

  host.querySelectorAll<HTMLInputElement>('input[data-scalar]').forEach((inp) => {
    inp.addEventListener('focus', () => { pushedOnFocus = false; });
    inp.addEventListener('input', () => {
      if (el.kind !== 'cylinder') return;
      ensureUndo();
      const prop = inp.dataset.scalar as 'radiusTop' | 'radiusBottom';
      el[prop] = Math.max(0, fromUi(Number(inp.value) || 0));
      rebuildMeshOnly(ctx);
      // Update the Position and Size fields in place: re-rendering the inspector here would replace the field being
      // typed in and drop focus after the first keystroke.
      const b = getElementBounds(el);
      for (const [grp, vals] of [['pos', b.center], ['size', b.size]] as const) {
        host.querySelectorAll<HTMLInputElement>(`input[data-grp="${grp}"]`).forEach((f) => {
          f.value = String(toUi(vals[Number(f.dataset.a)]!));
        });
      }
      syncTransformGizmo(ctx);
      renderCanvas2d(ctx);
    });
  });
  host.querySelector<HTMLInputElement>('input[data-raw="segments"]')?.addEventListener('input', (e) => {
    if (el.kind !== 'cylinder') return;
    ensureUndo();
    el.segments = Math.max(6, Math.min(64, Math.round(Number((e.target as HTMLInputElement).value) || 12)));
    rebuildMeshOnly(ctx);
    renderCanvas2d(ctx);
  });
  host.querySelector('#st-cyl-axis')?.addEventListener('change', (e) => {
    if (el.kind !== 'cylinder') return;
    pushStudioUndo(ctx);
    el.axis = (e.target as HTMLSelectElement).value as AxisName;
    rebuildMeshOnly(ctx);
    syncTransformGizmo(ctx);
    renderElementProps(ctx);
  });

  host.querySelectorAll<HTMLButtonElement>('button[data-qact]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushStudioUndo(ctx);
      const act = btn.dataset.qact!;
      const b = getElementBounds(el);
      if (act === 'center-xz') setElementPosition(el, [0, b.center[1], 0]);
      else if (act === 'floor-y') translateElementBy(el, [0, -0.5 - b.min[1], 0]);
      else if (act === 'snap-px') {
        const g = snapBoundsToGrid(b.min, b.max, ctx.gridSteps);
        setElementSize(el, [g.max[0] - g.min[0], g.max[1] - g.min[1], g.max[2] - g.min[2]]);
        setElementPosition(el, [(g.min[0] + g.max[0]) / 2, (g.min[1] + g.max[1]) / 2, (g.min[2] + g.max[2]) / 2]);
      } else if (act === 'piv-center') setElementPivot(el, getElementWorldCenter(el), true);
      else if (act === 'piv-origin') setElementPivot(el, [0, 0, 0], true);
      else if (act === 'rot-90y') el.rotation[1] = (el.rotation[1] + 90) % 360;
      else if (act === 'rot-zero') el.rotation = [0, 0, 0];
      else if (act === 'rot-bake') bakeElementRotation(el);
      else if (act === 'mirror-x' || act === 'mirror-y' || act === 'mirror-z') {
        mirrorElementAxis(el, act.slice(-1) as AxisName);
      }
      ctx.syncAll();
      emitStoreChange(ctx, 'paint');
    });
  });

  attachNumericScrubbing(host);
  if (el.locked) {
    host.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input, button, select').forEach((c) => {
      c.disabled = true;
    });
    host.insertAdjacentHTML('afterbegin', '<div class="muted ol-locked-note">Locked: unlock the part in the outliner to edit it.</div>');
  }
}

export function attachSplitters(ctx: StudioContext): void {
  const main = ctx.root.querySelector<HTMLElement>('.st-main');
  if (!main) return;
  const cols = main.querySelectorAll<HTMLElement>('.st-col');
  const col1 = cols[0];
  const col2 = cols[1];
  const col4 = cols[2];

  if (col1 && !col1.querySelector('.ui-splitter[data-splitter-id="studio-col1"]')) {
    new Splitter({
      id: 'studio-col1',
      container: main,
      targetPanel: col1,
      cssVar: '--st-col1-w',
      defaultPx: 200,
      minPx: 140,
      maxPx: 380,
      direction: 'left',
      onResize: () => resizeViewport(ctx),
    });
  }
  if (col2 && !col2.querySelector('.ui-splitter[data-splitter-id="studio-col2"]')) {
    new Splitter({
      id: 'studio-col2',
      container: main,
      targetPanel: col2,
      cssVar: '--st-col2-w',
      defaultPx: Math.max(260, Math.round(((main.clientWidth || 1600) - 200 - 304) / 2)),
      minPx: 180,
      maxPx: 1400,
      direction: 'left',
      onResize: () => resizeViewport(ctx),
    });
  }
  if (col4 && !col4.querySelector('.ui-splitter[data-splitter-id="studio-col4"]')) {
    new Splitter({
      id: 'studio-col4',
      container: main,
      targetPanel: col4,
      cssVar: '--st-col4-w',
      defaultPx: 304,
      minPx: 190,
      maxPx: 500,
      direction: 'right',
      onResize: () => resizeViewport(ctx),
    });
  }
}

/** With "Stick to surface" on in Edit mode, the new part waits for a click on another part's face. */
function armSurfacePlacement(ctx: StudioContext, el: StudioElement): void {
  const others = ctx.store.project.elements.some((x) => x.id !== el.id && x.visible !== false);
  if (!isStickToSurface() || ctx.editMode !== 'edit' || !others) return;
  setPendingPlacement(ctx, el.id);
  ctx.cb.onStatus(`Click a face to place "${el.name}" on it (Esc keeps it here)`);
}

export function bindOutlinerToolbar(ctx: StudioContext): void {
  bindOutliner(ctx);
  q(ctx, '#st-add-box').addEventListener('click', () => {
    const proj = ctx.store.project;
    pushStudioUndo(ctx);
    const b = createBoxElement({ name: `Cube ${proj.elements.length + 1}` });
    proj.elements.push(b);
    ctx.store.selectedPartId = b.id;
    allocateElementUv(proj, b);
    allocateGpuTextures(ctx);
    ctx.syncAll();
    armSurfacePlacement(ctx, b);
  });
  q(ctx, '#st-add-cyl').addEventListener('click', () => {
    const proj = ctx.store.project;
    pushStudioUndo(ctx);
    const c = createCylinderElement({
      name: `Cylinder ${proj.elements.length + 1}`,
      segments: loadGraphicsPrefs().cylinderSegments,
    });
    proj.elements.push(c);
    ctx.store.selectedPartId = c.id;
    allocateElementUv(proj, c);
    allocateGpuTextures(ctx);
    ctx.syncAll();
    armSurfacePlacement(ctx, c);
  });
  q(ctx, '#st-dup-el').addEventListener('click', () => duplicateSelected(ctx));
  q(ctx, '#st-del-el').addEventListener('click', () => deleteSelectedPart(ctx));
  q(ctx, '#st-unwrap').addEventListener('click', () => {
    pushStudioUndo(ctx);
    autoUnwrapProject(ctx.store.project, { preservePixels: true });
    redetectCubeMapping(ctx);
    allocateGpuTextures(ctx);
    ctx.syncAll();
    emitStoreChange(ctx, 'paint');
    ctx.cb.onStatus('Auto-unwrapped: each part has its own UV island, pixels preserved');
  });
  q(ctx, '#st-units').addEventListener('change', (e) => {
    ctx.unitMode = (e.target as HTMLSelectElement).value as 'px' | 'block';
    renderElementProps(ctx);
  });
}
