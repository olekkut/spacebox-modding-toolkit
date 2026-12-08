// DynamicParamsEditor: Reusable UI component for viewing, editing, and appending dynamic/custom schema parameters.
// Renders compact 2-column DCC property rows matching Blockbench / Blender / Unreal inspector standards.

import { RawJsonEditorComponent } from './raw-json-editor';
import { escapeHtml } from '../../core/syntax-highlight';

export interface DynamicParamDef {
  key: string;
  label?: string;
  type: 'string' | 'number' | 'boolean' | 'json';
  description?: string;
  defaultValue?: unknown;
}

import type { FieldSchemaRegistry } from '../../core/field-schema';

export interface DynamicParamsOptions {
  /** Schema source for the `+ Add parameter (N)` dropdown (optional fields not present on the object). */
  schema?: { registry: FieldSchemaRegistry; type: string };
  container: HTMLElement;
  target?: Record<string, unknown>;
  record?: Record<string, unknown>;
  knownKeys?: Array<DynamicParamDef | string>;
  excludeKeys?: string[];
  suggestions?: string[];
  title?: string;
  onChange?: (updatedTarget: Record<string, unknown>, changedKey?: string) => void;
}

export class DynamicParamsEditor {
  private container: HTMLElement;
  private target: Record<string, unknown>;
  private knownKeys: DynamicParamDef[];
  private excludeKeys: Set<string>;
  private title: string;
  private onChange?: (updatedTarget: Record<string, unknown>, changedKey?: string) => void;
  private rootEl: HTMLElement | null = null;
  private schema?: { registry: FieldSchemaRegistry; type: string };

  constructor(options: DynamicParamsOptions) {
    this.container = options.container;
    this.target = options.target ?? options.record ?? {};
    const rawKnown = options.knownKeys ?? [];
    const stringKnown = rawKnown.filter((k): k is string => typeof k === 'string');
    const defKnown = rawKnown.filter((k): k is DynamicParamDef => typeof k === 'object' && k !== null);
    const suggestionDefs: DynamicParamDef[] = (options.suggestions ?? []).map((s) => ({
      key: s,
      type: 'string',
    }));

    this.knownKeys = [...defKnown, ...suggestionDefs];
    this.excludeKeys = new Set([...(options.excludeKeys ?? []), ...stringKnown]);
    this.title = options.title ?? 'Custom Parameters';
    this.onChange = options.onChange;
    this.schema = options.schema;

    if (options.record && !options.target) {
      this.render();
    }
  }

  mount(): void {
    this.render();
  }

  setTarget(newTarget: Record<string, unknown>): void {
    this.target = newTarget;
    this.render();
  }

  render(): void {
    if (this.rootEl) {
      this.rootEl.remove();
      this.rootEl = null;
    }

    const root = document.createElement('div');
    root.className = 'st-dynamic-params dcc-prop-grid';
    this.rootEl = root;

    const dynamicKeys = Object.keys(this.target).filter((k) => !this.excludeKeys.has(k));

    // Compact Header Row
    const head = document.createElement('div');
    head.className = 'st-dyn-head';
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:2px 8px;border-bottom:1px solid #19191d;';
    head.innerHTML = `
      <span style="font-size:10.5px;font-weight:600;color:var(--dim);text-transform:uppercase;">${escapeHtml(this.title)}</span>
      <span class="badge ${dynamicKeys.length > 0 ? 'ok' : ''}" style="font-size:9.5px;">${dynamicKeys.length} params</span>
    `;
    root.appendChild(head);

    // Params List (2-column DCC Property Grid rows)
    const list = document.createElement('div');
    list.className = 'st-dyn-list dcc-prop-grid';

    for (const key of dynamicKeys) {
      const val = this.target[key];
      const knownDef = this.knownKeys.find((d) => d.key === key);
      const isCustom = !knownDef;

      const row = document.createElement('div');
      row.className = 'st-dyn-row dcc-prop-row';

      const keyLabel = document.createElement('span');
      keyLabel.className = `dcc-prop-label mono ${isCustom ? 'warn' : 'ok'}`;
      keyLabel.textContent = key;
      keyLabel.title = knownDef?.description || (isCustom ? 'Custom parameter' : key);
      row.appendChild(keyLabel);

      const valWrapper = document.createElement('div');
      valWrapper.className = 'dcc-prop-val';

      if (typeof val === 'boolean') {
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'st-dyn-chk';
        chk.checked = val;
        chk.addEventListener('change', () => {
          this.target[key] = chk.checked;
          this.onChange?.(this.target, key);
        });
        valWrapper.appendChild(chk);
      } else if (typeof val === 'number') {
        const numInput = document.createElement('input');
        numInput.type = 'number';
        numInput.step = 'any';
        numInput.className = 'st-dyn-val dcc-input';
        numInput.value = String(val);
        numInput.addEventListener('input', () => {
          const parsed = parseFloat(numInput.value);
          this.target[key] = isNaN(parsed) ? 0 : parsed;
          this.onChange?.(this.target, key);
        });
        valWrapper.appendChild(numInput);
      } else if (typeof val === 'object' && val !== null) {
        const jsonBtn = document.createElement('button');
        jsonBtn.type = 'button';
        jsonBtn.className = 'st-dyn-json-btn dcc-icon-btn';
        jsonBtn.textContent = 'Edit JSON...';
        jsonBtn.addEventListener('click', () => {
          const editor = new RawJsonEditorComponent({
            title: `Edit Parameter: ${key}`,
            initialValue: val,
            isModal: true,
            onApply: (updated) => {
              this.target[key] = updated;
              this.onChange?.(this.target, key);
              this.render();
            },
          });
          editor.open();
        });
        valWrapper.appendChild(jsonBtn);
      } else {
        const textInput = document.createElement('input');
        textInput.type = 'text';
        textInput.className = 'st-dyn-val dcc-input';
        textInput.value = String(val ?? '');
        textInput.addEventListener('input', () => {
          this.target[key] = textInput.value;
          this.onChange?.(this.target, key);
        });
        valWrapper.appendChild(textInput);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'st-dyn-del dcc-icon-btn btn-danger';
      delBtn.innerHTML = '&times;';
      delBtn.title = 'Remove parameter';
      delBtn.addEventListener('click', () => {
        delete this.target[key];
        this.onChange?.(this.target, key);
        this.render();
      });
      valWrapper.appendChild(delBtn);

      row.appendChild(valWrapper);
      list.appendChild(row);
    }
    root.appendChild(list);

    // Add row: schema fields in the dropdown, or any key (with suggestions) and a value.
    const addWrap = document.createElement('div');
    addWrap.style.cssText = 'padding:4px 8px;display:flex;flex-direction:column;gap:4px;';

    const quickAddRow = document.createElement('div');
    quickAddRow.style.cssText = 'display:flex;align-items:center;gap:4px;';

    const quickKeyInput = document.createElement('input');
    quickKeyInput.type = 'text';
    quickKeyInput.className = 'dp-add-key-input dcc-input mono';
    quickKeyInput.placeholder = 'key';
    quickKeyInput.title = 'Parameter name: pick a suggestion or type your own';
    quickKeyInput.style.flex = '1';
    const unassignedKnown = this.knownKeys.filter((k) => !(k.key in this.target) && !this.excludeKeys.has(k.key));
    if (unassignedKnown.length > 0) {
      const listId = `dp-known-${Math.random().toString(36).slice(2, 8)}`;
      const dl = document.createElement('datalist');
      dl.id = listId;
      for (const k of unassignedKnown) {
        const o = document.createElement('option');
        o.value = k.key;
        o.label = k.type;
        dl.appendChild(o);
      }
      quickKeyInput.setAttribute?.('list', listId);
      addWrap.appendChild(dl);
    }

    const quickValInput = document.createElement('input');
    quickValInput.type = 'text';
    quickValInput.className = 'dp-add-val-input dcc-input';
    quickValInput.placeholder = 'value';
    quickValInput.style.flex = '1';

    const quickAddBtn = document.createElement('button');
    quickAddBtn.type = 'button';
    quickAddBtn.className = 'dp-add-btn dcc-icon-btn';
    quickAddBtn.textContent = 'Add';
    quickAddBtn.addEventListener('click', () => {
      const k = quickKeyInput.value.trim();
      if (!k) return;
      const rawV = quickValInput.value.trim();
      const known = this.knownKeys.find((d) => d.key === k);
      let parsedV: unknown = rawV;
      if (rawV === '') {
        // Empty value: start known keys at a value of their type.
        parsedV = known?.type === 'number' ? 0 : known?.type === 'boolean' ? false : known?.type === 'json' ? {} : '';
      } else if (rawV === 'true') parsedV = true;
      else if (rawV === 'false') parsedV = false;
      else if (!Number.isNaN(Number(rawV))) parsedV = Number(rawV);
      else if (/^[[{]/.test(rawV)) {
        try { parsedV = JSON.parse(rawV); } catch { parsedV = rawV; }
      }
      this.target[k] = parsedV;
      this.onChange?.(this.target, k);
      this.render();
    });

    for (const input of [quickKeyInput, quickValInput]) {
      input.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter') quickAddBtn.click();
      });
    }
    quickAddRow.appendChild(quickKeyInput);
    quickAddRow.appendChild(quickValInput);
    quickAddRow.appendChild(quickAddBtn);
    // "+ Add parameter (N)": optional schema fields that are not on the object yet.
    if (this.schema) {
      const { registry, type } = this.schema;
      const missing = registry.fields(type).filter((f) => !(f in this.target) && !this.excludeKeys.has(f));
      const sel = document.createElement('select');
      sel.className = 'dp-schema-add dcc-input';
      sel.style.cssText = 'flex:1;min-width:0;';
      const head = document.createElement('option');
      head.value = '';
      head.textContent = `+ Add parameter (${missing.length})`;
      sel.appendChild(head);
      for (const f of missing) {
        const o = document.createElement('option');
        o.value = f;
        o.textContent = f;
        o.title = registry.describe(type, f);
        sel.appendChild(o);
      }
      sel.addEventListener('change', () => {
        const f = sel.value;
        if (!f) return;
        const d = registry.defaultValue(type, f);
        this.target[f] = d === undefined ? '' : d;
        this.onChange?.(this.target, f);
        this.render();
      });
      quickAddRow.insertBefore(sel, quickAddRow.firstChild);
    }
    addWrap.appendChild(quickAddRow);

    root.appendChild(addWrap);
    this.container.appendChild(root);
  }

  destroy(): void {
    if (this.rootEl) {
      this.rootEl.remove();
      this.rootEl = null;
    }
  }
}
