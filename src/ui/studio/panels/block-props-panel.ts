// Spacebox Block window: the block's id, name, type, stats and recipe, a Raw JSON preview and the problems that would
// stop the game loading it. A module panel (docs/architecture/ui-modules.md, section 3.3): it builds its own form,
// reads the block through `view()` and changes it only through the actions it is given.
// It keeps the ids the dock layout and tests use (#st-form-fields, #st-blockid, #st-raw-json, ...).

import { BLOCK_FIELD_HELP } from '../../../core/spacebox-help';
import { escapeHtml, highlightJsonHtml } from '../../../core/syntax-highlight';
import { markIdField, resetIdField } from '../../components/id-field';
import type { PanelDef } from '../../workspace/panel';

export const BLOCK_PROPS_PANEL_ID = 'st-blockdef';

/** Block name length the game shows in full. */
export const BLOCK_NAME_MAX = 20;

export interface BlockPropsView {
  blockId: string;
  name: string;
  description: string;
  /** Types this game version knows, and the one the block uses. */
  types: string[];
  type: string;
  typeHelp: string;
  mass: number;
  durability: number;
  powerToDrill: number;
  efficiency: number;
  isTransparent: boolean;
  isPatch: boolean;
  /** `item:qty, item:qty` */
  recipe: string;
  /** Problems that would stop the game loading the block. */
  errors: string[];
}

export type BlockTextField = 'name' | 'description' | 'mass' | 'durability' | 'powerToDrill' | 'efficiency' | 'recipe';
export type BlockFlagField = 'isTransparent' | 'isPatch';

export interface BlockPropsDeps {
  view(): BlockPropsView;
  /** The block's JSON as the game will read it. */
  json(): unknown;
  /** Tries a new id; returns why it cannot be used, or null when it was taken. */
  renameId(id: string): string | null;
  setText(field: BlockTextField, value: string): void;
  setFlag(field: BlockFlagField, on: boolean): void;
  setType(type: string): void;
}

const help = (k: keyof typeof BLOCK_FIELD_HELP) => escapeHtml(BLOCK_FIELD_HELP[k]);

const PANEL_HTML = `
  <div class="st-rowhead">
    <h2>Block Definition</h2>
    <label style="font-size:11px;display:inline-flex;gap:4px;align-items:center"><input id="st-raw-toggle" type="checkbox" /> Raw JSON</label>
  </div>
  <div id="st-form-fields">
    <label class="f" title="${help('ID')}">Block ID <input id="st-blockid" type="text" /></label>
    <label class="f" title="${help('Name')}">Name <span class="st-namewrap"><input id="st-name" type="text" maxlength="24" /><small id="st-name-cnt"></small></span></label>
    <label class="f" title="${help('Description')}">Description <input id="st-desc" type="text" /></label>
    <label class="f" title="${help('Type')}">Type <select id="st-type"></select></label>
    <div id="st-type-help" class="mh-typehelp" style="margin:2px 0 6px"></div>
    <div class="st-triple" style="grid-template-columns:1fr 1fr">
      <label title="${help('Mass')}">Mass <input id="st-mass" type="number" min="1" max="255" /></label>
      <label title="${help('Durability')}">Durability <input id="st-dur" type="number" min="1" max="255" /></label>
      <label title="${help('PowerToDrill')}">Drill Tier <input id="st-drill" type="number" min="0" max="255" /></label>
      <label title="${help('Efficiency')}">Efficiency <input id="st-eff" type="number" min="0.1" max="20" step="0.1" /></label>
    </div>
    <label class="f" title="${help('IsTransparent')}"><span>IsTransparent</span><input id="st-transp" type="checkbox" /></label>
    <label class="f" title="${help('IsPatch')}"><span>Patch Block</span><input id="st-ispatch" type="checkbox" title="Patch existing Default block vs add Custom block" /></label>
    <label class="f" title="${help('Recipe')}"><span>Recipe</span><input id="st-recipe" type="text" placeholder="iron_panels:4, plastic:1" /></label>
  </div>
  <pre id="st-raw-json" class="st-rawjson mono" style="display:none;margin:0;padding:8px;overflow:auto;background:#0a0d13;color:#d6deeb;white-space:pre;"></pre>
  <div id="st-valid" class="st-valid" style="display:none"></div>`;

const TEXT_FIELDS: Array<[string, BlockTextField]> = [
  ['#st-name', 'name'],
  ['#st-desc', 'description'],
  ['#st-mass', 'mass'],
  ['#st-dur', 'durability'],
  ['#st-drill', 'powerToDrill'],
  ['#st-eff', 'efficiency'],
  ['#st-recipe', 'recipe'],
];
const FLAG_FIELDS: Array<[string, BlockFlagField]> = [
  ['#st-transp', 'isTransparent'],
  ['#st-ispatch', 'isPatch'],
];

export function createBlockPropsPanel(deps: BlockPropsDeps): PanelDef {
  return {
    id: BLOCK_PROPS_PANEL_ID,
    title: 'Spacebox Block',
    defaultZone: 'right',
    mount(host) {
      host.innerHTML = PANEL_HTML;
      const $ = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector(sel) as T;
      const fields = $('#st-form-fields');
      const raw = $('#st-raw-json');
      const rawToggle = $<HTMLInputElement>('#st-raw-toggle');
      const idIn = $<HTMLInputElement>('#st-blockid');
      const typeSel = $<HTMLSelectElement>('#st-type');
      let showRaw = false;

      /** Name counter, problems and the JSON preview: safe to redraw while the user types. */
      const renderChecks = (v: BlockPropsView = deps.view()) => {
        const cnt = $('#st-name-cnt');
        const len = v.name.length;
        cnt.textContent = `${len}/${BLOCK_NAME_MAX}`;
        cnt.style.color = len > BLOCK_NAME_MAX || len === 0 ? 'var(--bad)' : 'var(--dim)';
        const box = $('#st-valid');
        if (!v.errors.length) {
          box.style.display = 'none';
          box.textContent = '';
        } else {
          box.style.display = '';
          box.className = 'st-valid bad';
          box.innerHTML = v.errors.map((e) => `<div>${escapeHtml(e)}</div>`).join('');
        }
        $('#st-type-help').textContent = v.typeHelp;
        if (showRaw) raw.innerHTML = highlightJsonHtml(JSON.stringify(deps.json(), null, 2));
      };
      /** Every field from the block (another block opened, undo, ...). */
      const render = () => {
        const v = deps.view();
        typeSel.innerHTML = v.types
          .map((t) => `<option value="${escapeHtml(t)}" ${t === v.type ? 'selected' : ''}>${escapeHtml(t)}</option>`)
          .join('');
        typeSel.value = v.type;
        idIn.value = v.blockId;
        $<HTMLInputElement>('#st-name').value = v.name;
        $<HTMLInputElement>('#st-desc').value = v.description;
        $<HTMLInputElement>('#st-mass').value = String(v.mass);
        $<HTMLInputElement>('#st-dur').value = String(v.durability);
        $<HTMLInputElement>('#st-drill').value = String(v.powerToDrill);
        $<HTMLInputElement>('#st-eff').value = String(v.efficiency);
        $<HTMLInputElement>('#st-transp').checked = v.isTransparent;
        $<HTMLInputElement>('#st-ispatch').checked = v.isPatch;
        $<HTMLInputElement>('#st-recipe').value = v.recipe;
        renderChecks(v);
      };

      const offs: Array<() => void> = [];
      const on = (el: HTMLElement, type: string, fn: (e: Event) => void) => {
        el.addEventListener(type, fn);
        offs.push(() => el.removeEventListener(type, fn));
      };
      on(rawToggle, 'change', () => {
        showRaw = rawToggle.checked;
        fields.style.display = showRaw ? 'none' : 'block';
        raw.style.display = showRaw ? 'block' : 'none';
        renderChecks();
      });
      on(idIn, 'input', () => {
        const id = idIn.value.trim();
        markIdField(idIn, deps.renameId(id));
        renderChecks();
      });
      // On leaving the field, a refused id goes back to the one in use.
      resetIdField(idIn, () => deps.view().blockId);
      for (const [sel, field] of TEXT_FIELDS) {
        const el = $<HTMLInputElement>(sel);
        on(el, 'input', () => {
          deps.setText(field, el.value);
          renderChecks();
        });
      }
      for (const [sel, field] of FLAG_FIELDS) {
        const el = $<HTMLInputElement>(sel);
        on(el, 'change', () => {
          deps.setFlag(field, el.checked);
          renderChecks();
        });
      }
      on(typeSel, 'change', () => {
        deps.setType(typeSel.value);
        renderChecks();
      });

      render();
      return {
        onShow: render,
        dispose() {
          for (const off of offs) off();
        },
      };
    },
  };
}
