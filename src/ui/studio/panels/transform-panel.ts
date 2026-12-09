// Transform window: the selected part's name, position, size, pivot and rotation, quick actions, and cylinder settings.
// A module panel (docs/architecture/ui-modules.md, section 3.3): it builds its own DOM, edits the part it is handed
// and tells the workspace what changed; it never redraws the 3D view itself.
// It keeps the ids the dock layout, menus and tests use (#st-el-props, #st-units, #st-el-name, data-qact, ...).

import {
  elementUvRects,
  getElementBounds,
  gridStepLabel,
  referenceDensity,
  ROTATION_SNAP_DEG,
  setElementPivot,
  setElementPosition,
  type AxisName,
  type StudioElement,
  type StudioProject,
  type V3,
} from '../../../core/model-studio';
import { escapeHtml } from '../../../core/syntax-highlight';
import { attachNumericScrubbing } from '../../components/splitter';
import { applyPartAction, isPartAction } from '../part-actions';
import { loadSizeAnchor, saveSizeAnchor, setElementSizeAnchored, type SizeAnchor } from '../size-anchor';
import { texelDensityWarning } from '../texel-density';
import type { PanelDef } from '../../workspace/panel';

export const TRANSFORM_PANEL_ID = 'st-transform';

export type TransformUnits = 'px' | 'block';

export interface TransformDeps {
  /** The selected part, edited in place; null when nothing is selected. */
  part(): StudioElement | null;
  /** The open block, for UV island counts and the texel density check. */
  project(): StudioProject;
  grid(): { steps: number; snap: boolean };
  /** Records an undo step before an edit. */
  undoPoint(): void;
  /** A value changed while typing: redraw the model and texture, leave this window alone. */
  live(): void;
  /** A one-shot edit (a button): redraw everything, this window included. */
  commit(): void;
  /** The part's name changed. */
  renamed(): void;
}

/** Remembered across parts and sessions; centre keeps the old behaviour. */
let sizeAnchor: SizeAnchor = loadSizeAnchor();

export function createTransformPanel(deps: TransformDeps): PanelDef {
  return {
    id: TRANSFORM_PANEL_ID,
    title: 'Transform',
    defaultZone: 'right',
    mount(host) {
      host.innerHTML =
        '<div class="st-rowhead"><h2>Transform</h2><select id="st-units"><option value="px">Pixels (16/blk)</option><option value="block">Block Units</option></select></div><div id="st-el-props"></div>';
      const body = host.querySelector('#st-el-props') as HTMLElement;
      const unitsSel = host.querySelector('#st-units') as HTMLSelectElement;
      let units: TransformUnits = 'px';
      const onUnits = () => {
        units = unitsSel.value as TransformUnits;
        render();
      };
      unitsSel.addEventListener('change', onUnits);

      function render(): void {
        const el = deps.part();
        if (!el) {
          body.innerHTML = '<div class="muted">Click any part in the 3D view or Outliner.</div>';
          return;
        }
        renderPart(el);
      }

      function renderPart(el: StudioElement): void {
        const { steps: gridSteps, snap } = deps.grid();
        const bounds = getElementBounds(el);
        const toUi = (v: number) => (units === 'px' ? Number((v * 16).toFixed(2)) : Number(v.toFixed(4)));
        // Typed values are kept as typed; the spinner and label scrubbing step by the grid step while snap is on.
        const fromUi = (v: number) => Number((units === 'px' ? v / 16 : v).toFixed(4));
        const stepBlocks = snap ? 1 / gridSteps : 1 / 64;
        const step = String(units === 'px' ? stepBlocks * 16 : stepBlocks);
        const rotStep = snap ? String(ROTATION_SNAP_DEG) : '1';
        const gridName = `${gridStepLabel(gridSteps)} block`;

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
          const islands = elementUvRects({ ...deps.project(), uvRegions: undefined, elements: [el] }).length;
          extraHtml = `<div class="muted" style="font-size:11px;margin-top:6px">Mesh assembly: ${Math.floor(el.indices.length / 3)} tris, ${islands} UV island${islands === 1 ? '' : 's'}</div>`;
        }

        const densityWarn = texelDensityWarning(el, referenceDensity(deps.project().elements));
        if (densityWarn) {
          extraHtml += `<div class="st-density-warn" role="note" title="Faces whose pixels per block differ from the rest of the model look sharper or blurrier in game. Resize the UV rectangle or the part to match.">Texel density: ${escapeHtml(densityWarn)}</div>`;
        }

        body.innerHTML = `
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

        // Each visit to a field is one undo step.
        let pushedOnFocus = false;
        const ensureUndo = () => {
          if (!pushedOnFocus) {
            deps.undoPoint();
            pushedOnFocus = true;
          }
        };
        const resetUndo = () => { pushedOnFocus = false; };

        body.querySelector<HTMLSelectElement>('#st-size-anchor')?.addEventListener('change', (e) => {
          sizeAnchor = (e.target as HTMLSelectElement).value as SizeAnchor;
          saveSizeAnchor(sizeAnchor);
        });

        const nameIn = body.querySelector('#st-el-name');
        nameIn?.addEventListener('focus', resetUndo);
        nameIn?.addEventListener('input', (e) => {
          ensureUndo();
          el.name = (e.target as HTMLInputElement).value;
          deps.renamed();
        });

        body.querySelectorAll<HTMLInputElement>('input[data-grp]').forEach((inp) => {
          inp.addEventListener('focus', resetUndo);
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
              const posIn = body.querySelector<HTMLInputElement>(`input[data-grp="pos"][data-a="${a}"]`);
              if (posIn) posIn.value = String(toUi(getElementBounds(el).center[a]!));
            } else if (grp === 'pivot') {
              const piv: V3 = [...el.pivot] as V3;
              piv[a] = fromUi(raw);
              setElementPivot(el, piv, true);
            } else if (grp === 'rot') {
              el.rotation[a] = raw;
            }
            deps.live();
          });
        });

        body.querySelectorAll<HTMLInputElement>('input[data-scalar]').forEach((inp) => {
          inp.addEventListener('focus', resetUndo);
          inp.addEventListener('input', () => {
            if (el.kind !== 'cylinder') return;
            ensureUndo();
            const prop = inp.dataset.scalar as 'radiusTop' | 'radiusBottom';
            el[prop] = Math.max(0, fromUi(Number(inp.value) || 0));
            // Update the Position and Size fields in place: redrawing the window here would replace the field being
            // typed in and drop focus after the first keystroke.
            const b = getElementBounds(el);
            for (const [grp, vals] of [['pos', b.center], ['size', b.size]] as const) {
              body.querySelectorAll<HTMLInputElement>(`input[data-grp="${grp}"]`).forEach((f) => {
                f.value = String(toUi(vals[Number(f.dataset.a)]!));
              });
            }
            deps.live();
          });
        });
        body.querySelector<HTMLInputElement>('input[data-raw="segments"]')?.addEventListener('input', (e) => {
          if (el.kind !== 'cylinder') return;
          ensureUndo();
          el.segments = Math.max(6, Math.min(64, Math.round(Number((e.target as HTMLInputElement).value) || 12)));
          deps.live();
        });
        body.querySelector('#st-cyl-axis')?.addEventListener('change', (e) => {
          if (el.kind !== 'cylinder') return;
          deps.undoPoint();
          el.axis = (e.target as HTMLSelectElement).value as AxisName;
          deps.live();
          render();
        });

        body.querySelectorAll<HTMLButtonElement>('button[data-qact]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const act = btn.dataset.qact!;
            if (!isPartAction(act)) return;
            deps.undoPoint();
            applyPartAction(el, act, deps.grid().steps);
            deps.commit();
          });
        });

        attachNumericScrubbing(body);
        if (el.locked) {
          body.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input, button, select').forEach((c) => {
            c.disabled = true;
          });
          body.insertAdjacentHTML('afterbegin', '<div class="muted ol-locked-note">Locked: unlock the part in the outliner to edit it.</div>');
        }
      }

      render();
      return {
        onShow: render,
        dispose() {
          unitsSel.removeEventListener('change', onUnits);
        },
      };
    },
  };
}
