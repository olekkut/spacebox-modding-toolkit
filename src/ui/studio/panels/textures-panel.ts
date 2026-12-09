// Textures window: the model's texture files with thumbnails, which faces use each, add / import / rename / delete,
// and "use for face / for all". A module panel (docs/architecture/ui-modules.md, section 3.3): it builds its own DOM,
// reads the textures through `view()` and changes them only through the actions it is given.
// It keeps the ids the dock layout and tests use (#st-tex-box, #st-tex-list, #st-tex-add, ...).

import { escapeHtml } from '../../../core/syntax-highlight';
import type { PanelDef } from '../../workspace/panel';

export const TEXTURES_PANEL_ID = 'st-textures';

export interface TextureRow {
  id: string;
  name: string;
  width: number;
  height: number;
  thumb: string;
  /** Faces and parts that use it ("Up, Down"); empty when none do. */
  usedBy: string;
}

export interface TexturesView {
  rows: TextureRow[];
  active: string;
  /** The model has texture files of its own (not just the block's single texture). */
  slotted: boolean;
  canAssign: boolean;
  canAssignAll: boolean;
}

export interface TexturesDeps {
  view(): TexturesView;
  select(id: string): void;
  remove(id: string): void;
  rename(id: string, name: string): void;
  add(): void;
  importPng(file: File): void;
  assign(): void;
  assignAll(): void;
}

/** Rows as HTML. */
export function textureRowsHtml(v: TexturesView): string {
  const count = v.rows.length;
  return v.rows
    .map((s) => {
      const used = v.slotted ? s.usedBy : '';
      const name = escapeHtml(s.name);
      const rowTitle = (!v.slotted ? `Edit ${s.name}` : used ? `Edit ${s.name}. Used by ${used}` : `Edit ${s.name}. Not used by any face`) +
        (v.slotted ? '. F2 renames' : '');
      const delTitle = used
        ? `Used by ${used}. Give those faces another texture first`
        : count < 2 ? 'A model needs at least one texture' : `Delete ${s.name} (not used by any face)`;
      const sel = s.id === v.active;
      return `
      <div class="dcc-outliner-row st-tex-row${sel ? ' sel' : ''}" data-slot="${escapeHtml(s.id)}" tabindex="0"${sel ? ' aria-current="true"' : ''} title="${escapeHtml(rowTitle)}" style="display:flex;align-items:center;gap:6px;cursor:pointer;">
        <img src="${s.thumb}" alt="" width="24" height="24" style="image-rendering:pixelated;flex:none;border:1px solid var(--line2);background:var(--bg);" />
        <span class="st-tex-name"${v.slotted ? ` data-slot-rename="${escapeHtml(s.id)}" title="${escapeHtml(`${s.name}. Double-click to rename`)}"` : ''} style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${name}</span>
        ${v.slotted && !used ? '<small style="color:#d9822b">unused</small>' : ''}
        <small class="muted mono">${s.width}x${s.height}px</small>
        ${v.slotted ? `<button type="button" class="st-tex-del" data-slot-del="${escapeHtml(s.id)}"${used || count < 2 ? ' disabled' : ''} title="${escapeHtml(delTitle)}" aria-label="Delete texture ${name}" style="flex:none;padding:0 5px;line-height:16px;">&times;</button>` : ''}
      </div>`;
    })
    .join('');
}

const PANEL_HTML = `
  <div class="st-rowhead">
    <h2>Textures</h2>
    <span>
      <button id="st-tex-add" type="button" style="padding:2px 6px;font-size:10px" title="Add an empty texture file to this model">+ Add Texture</button>
      <button id="st-tex-import" type="button" style="padding:2px 6px;font-size:10px" title="Add a PNG as a new texture at its own size">Import PNG</button>
    </span>
    <input id="st-tex-in" type="file" accept=".png" hidden />
  </div>
  <div id="st-tex-list" class="dcc-outliner"></div>
  <div class="chips" style="margin-top:4px;">
    <button id="st-tex-assign" type="button" title="Map the selected texture onto the selected surface">Use for face</button>
    <button id="st-tex-assign-all" type="button" title="Map the selected texture onto every surface of the selected part">Use for all</button>
  </div>`;

export function createTexturesPanel(deps: TexturesDeps): PanelDef {
  return {
    id: TEXTURES_PANEL_ID,
    title: 'Textures',
    defaultZone: 'left',
    mount(host) {
      host.id = 'st-tex-box';
      host.innerHTML = PANEL_HTML;
      const $ = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector(sel) as T;
      const list = $('#st-tex-list');
      const fileIn = $<HTMLInputElement>('#st-tex-in');
      const assign = $<HTMLButtonElement>('#st-tex-assign');
      const assignAll = $<HTMLButtonElement>('#st-tex-assign-all');

      const render = () => {
        const v = deps.view();
        list.innerHTML = textureRowsHtml(v);
        assign.disabled = !v.canAssign;
        assignAll.disabled = !v.canAssignAll;
      };
      const rows = () => [...list.querySelectorAll<HTMLElement>('.st-tex-row')];
      const refocus = (id: string) => rows().find((r) => r.dataset.slot === id)?.focus();

      function startRename(span: HTMLElement, id: string): void {
        const row = deps.view().rows.find((r) => r.id === id);
        if (!row) return;
        const doc = host.ownerDocument ?? document;
        const input = doc.createElement('input');
        input.type = 'text';
        input.value = row.name;
        input.className = 'st-tex-rename';
        input.setAttribute('aria-label', `Rename ${row.name}`);
        input.style.cssText = 'flex:1;min-width:0;font:inherit;padding:0 3px;';
        span.replaceWith(input);
        input.focus();
        input.select();
        let done = false;
        const finish = (apply: boolean) => {
          if (done) return;
          done = true;
          const next = input.value.trim();
          if (apply && next !== row.name) deps.rename(id, input.value);
          render();
        };
        input.addEventListener('keydown', (ev) => {
          ev.stopPropagation();
          // Enter and Esc hand focus back to the texture's row, so the list can be used on from the keyboard.
          if (ev.key === 'Enter') { ev.preventDefault(); finish(true); refocus(id); }
          else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); refocus(id); }
        });
        input.addEventListener('blur', () => finish(true));
      }

      const offs: Array<() => void> = [];
      const on = (el: HTMLElement, type: string, fn: (e: Event) => void) => {
        el.addEventListener(type, fn);
        offs.push(() => el.removeEventListener(type, fn));
      };
      on(list, 'click', (e) => {
        const target = e.target as HTMLElement;
        if (target.closest('.st-tex-rename')) return;
        const del = target.closest<HTMLButtonElement>('[data-slot-del]');
        if (del) {
          if (!del.disabled && del.dataset.slotDel) deps.remove(del.dataset.slotDel);
          render();
          return;
        }
        const row = target.closest<HTMLElement>('[data-slot]');
        if (row && row.dataset.slot !== undefined) {
          deps.select(row.dataset.slot);
          render();
        }
      });
      on(list, 'dblclick', (e) => {
        const span = (e.target as HTMLElement).closest<HTMLElement>('[data-slot-rename]');
        if (span && span.dataset.slotRename) startRename(span, span.dataset.slotRename);
      });
      // Keyboard: Enter / Space edits the focused texture, F2 renames it, Delete removes an unused one, Up / Down move.
      // Handled keys stop here so the 3D Design shortcuts (Delete removes a part, Space pans) do not also run.
      on(list, 'keydown', (ev) => {
        const e = ev as KeyboardEvent;
        const row = e.target as HTMLElement;
        if (!row.classList?.contains('st-tex-row')) return;
        const id = row.dataset.slot ?? '';
        if (e.key === 'Enter' || e.key === ' ') {
          deps.select(id);
          render();
          refocus(id);
        } else if (e.key === 'F2') {
          const span = row.querySelector<HTMLElement>('[data-slot-rename]');
          if (!span) return;
          startRename(span, id);
        } else if (e.key === 'Delete') {
          if (!id) return;
          const all = rows();
          const next = all[all.indexOf(row) + 1] ?? all[all.indexOf(row) - 1];
          deps.remove(id);
          render();
          refocus(deps.view().rows.some((r) => r.id === id) ? id : next?.dataset.slot ?? '');
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const all = rows();
          all[all.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
        } else {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      });
      on($('#st-tex-add'), 'click', () => { deps.add(); render(); });
      on($('#st-tex-import'), 'click', () => fileIn.click());
      on(fileIn, 'change', () => {
        const f = fileIn.files?.[0];
        fileIn.value = '';
        if (f) deps.importPng(f);
      });
      on(assign, 'click', () => { deps.assign(); render(); });
      on(assignAll, 'click', () => { deps.assignAll(); render(); });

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
