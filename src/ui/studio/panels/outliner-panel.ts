// Parts Outliner window: the block as a tree (block definition, origin, textures, parts) with add, duplicate, delete,
// Auto-UV, hide, lock and rename. A module panel (docs/architecture/ui-modules.md, section 3.3): it builds its own
// DOM, reads the block through `view()` and changes it only through the actions it is given.
// It keeps the ids the dock layout, menus and tests use (#st-outliner, #st-add-box, #st-unwrap, ...).

import { escapeHtml } from '../../../core/syntax-highlight';
import { iconSvg, treeIconSvg } from '../../components/icons';
import type { PanelDef } from '../../workspace/panel';

export const OUTLINER_PANEL_ID = 'st-outliner';

export interface OutlinerPart {
  id: string;
  name: string;
  kind: 'box' | 'cylinder' | string;
  visible: boolean;
  locked: boolean;
}

export interface OutlinerSlot {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Image URL for the 14 px thumbnail. */
  thumb: string;
}

export interface OutlinerView {
  blockName: string;
  blockId: string;
  slots: OutlinerSlot[];
  activeSlot: string;
  parts: OutlinerPart[];
  selectedPartId: string | null;
  /** Origin axes and FrontDirection arrow shown in the 3D view. */
  originOn: boolean;
}

export interface OutlinerDeps {
  view(): OutlinerView;
  selectPart(id: string): void;
  selectSlot(id: string): void;
  /** Opens the Spacebox block properties. */
  openBlockProps(): void;
  toggleOrigin(): void;
  togglePartVisible(id: string): void;
  togglePartLock(id: string): void;
  /** Gives a part a new name (one undo step); the panel redraws afterwards either way. */
  renamePart(id: string, name: string): void;
  addBox(): void;
  addCylinder(): void;
  duplicate(): void;
  remove(): void;
  autoUv(): void;
}

/** Tree rows as HTML. `closed` holds the keys of folded nodes: root, tex, geo. */
export function outlinerRowsHtml(v: OutlinerView, closed: ReadonlySet<string>): string {
  const open = (k: string) => !closed.has(k);
  const tri = (k: string) =>
    `<button type="button" class="ol-tri" data-ol-toggle="${k}" title="Expand / collapse">${open(k) ? '&#9662;' : '&#9656;'}</button>`;
  const pad = (depth: number) => `style="padding-left:${4 + depth * 14}px"`;
  const rows: string[] = [
    `<div class="ol-row ol-root" ${pad(0)}>${tri('root')}${treeIconSvg('assembly')}<span class="ol-name"><b>${escapeHtml(v.blockName)}</b> <small>(${escapeHtml(v.blockId)})</small></span></div>`,
  ];
  if (!open('root')) return rows.join('');
  rows.push(
    `<div class="ol-row" data-ol="meta" tabindex="0" ${pad(1)} title="Spacebox block properties"><span class="ol-tri"></span>${treeIconSvg('settings')}<span class="ol-name">Block Definition</span></div>`,
    `<div class="ol-row" data-ol="origin" ${pad(1)} title="Origin and FrontDirection arrow"><span class="ol-tri"></span>${treeIconSvg('origin')}<span class="ol-name">Origin / FrontDirection</span><span class="ol-acts"><button type="button" class="ol-eye${v.originOn ? '' : ' off'}" data-ol-origin="1" title="Show / hide the origin axes">${iconSvg('eye', 12)}</button></span></div>`,
    `<div class="ol-row" ${pad(1)}>${tri('tex')}${treeIconSvg('textures')}<span class="ol-name">Textures <small>${v.slots.length}</small></span></div>`,
  );
  if (open('tex')) {
    for (const sl of v.slots) {
      rows.push(
        `<div class="ol-row ol-tex${sl.id === v.activeSlot ? ' sel' : ''}" data-ol-slot="${escapeHtml(sl.id)}" tabindex="0" ${pad(2)} title="Edit ${escapeHtml(sl.name)}"><span class="ol-tri"></span><img src="${sl.thumb}" alt="" width="14" height="14" class="ol-thumb" /><span class="ol-name">${escapeHtml(sl.name)}</span><small class="ol-dim">${sl.width}x${sl.height}</small></div>`,
      );
    }
  }
  rows.push(`<div class="ol-row" ${pad(1)}>${tri('geo')}${treeIconSvg('group')}<span class="ol-name">Parts <small>${v.parts.length}</small></span></div>`);
  if (open('geo')) {
    for (const el of v.parts) {
      const sel = el.id === v.selectedPartId ? ' sel' : '';
      const icon = el.kind === 'box' ? treeIconSvg('box') : el.kind === 'cylinder' ? treeIconSvg('cylinder') : treeIconSvg('mesh');
      rows.push(`<div class="st-el ol-row ol-part${sel}${el.visible ? '' : ' hidden-part'}${el.locked ? ' locked' : ''}" data-id="${escapeHtml(el.id)}" tabindex="0" ${pad(2)} title="${escapeHtml(el.kind)} part (double-click the name or press F2 to rename)">
          <span class="ol-tri"></span>${icon}
          <span class="st-elname ol-name" data-ol-rename="${escapeHtml(el.id)}">${escapeHtml(el.name)}</span>
          <span class="ol-acts">
            <button type="button" class="st-eye ol-eye${el.visible ? '' : ' off'}" data-eye="${escapeHtml(el.id)}" title="Show / hide part">${iconSvg('eye', 12)}</button>
            <button type="button" class="ol-lock${el.locked ? ' on' : ''}" data-lock="${escapeHtml(el.id)}" title="Lock / unlock part">${iconSvg('lock', 12)}</button>
          </span>
        </div>`);
    }
  }
  return rows.join('');
}

const PANEL_HTML = `
  <div class="st-rowhead"><h2>Parts Outliner</h2><button id="st-unwrap" type="button" class="rb-hook" style="padding:2px 7px;font-size:11px" title="Give every part its own UV island and keep its current look">Auto-UV</button></div>
  <div class="chips rb-hook">
    <button id="st-add-box" type="button">+ Cube</button><button id="st-add-cyl" type="button">+ Cyl</button>
    <button id="st-dup-el" type="button" title="Duplicate part [Ctrl+D]">Dup</button><button id="st-del-el" type="button" title="Delete part">Del</button>
  </div>
  <div id="st-outliner" class="st-outliner ol-tree"></div>`;

export function createOutlinerPanel(deps: OutlinerDeps): PanelDef {
  return {
    id: OUTLINER_PANEL_ID,
    title: 'Parts Outliner',
    defaultZone: 'right',
    mount(host) {
      host.innerHTML = PANEL_HTML;
      const list = host.querySelector('#st-outliner') as HTMLElement;
      /** Folded tree nodes; kept while the panel lives. */
      const closed = new Set<string>();
      const render = () => {
        list.innerHTML = outlinerRowsHtml(deps.view(), closed);
      };
      const rowKey = (r: HTMLElement) => r.dataset.id ?? r.dataset.olSlot ?? r.dataset.ol;
      const tabRows = () => [...list.querySelectorAll<HTMLElement>('.ol-row[tabindex]')];

      const buttons: Array<[string, () => void]> = [
        ['#st-add-box', deps.addBox],
        ['#st-add-cyl', deps.addCylinder],
        ['#st-dup-el', deps.duplicate],
        ['#st-del-el', deps.remove],
        ['#st-unwrap', deps.autoUv],
      ];
      const offs: Array<() => void> = [];
      for (const [sel, run] of buttons) {
        const b = host.querySelector<HTMLElement>(sel);
        if (!b) continue;
        const fn = () => run();
        b.addEventListener('click', fn);
        offs.push(() => b.removeEventListener('click', fn));
      }

      const onClick = (ev: Event) => {
        const t = ev.target as HTMLElement;
        const btn = t.closest<HTMLButtonElement>('button');
        if (btn?.dataset.olToggle) {
          const k = btn.dataset.olToggle;
          if (closed.has(k)) closed.delete(k);
          else closed.add(k);
          render();
          return;
        }
        if (btn?.dataset.olOrigin) return void (deps.toggleOrigin(), render());
        if (btn?.dataset.eye) return void (deps.togglePartVisible(btn.dataset.eye), render());
        if (btn?.dataset.lock) return void (deps.togglePartLock(btn.dataset.lock), render());
        const row = t.closest<HTMLElement>('.ol-row');
        if (!row) return;
        if (row.dataset.ol === 'meta') return deps.openBlockProps();
        if (row.dataset.olSlot !== undefined) return void (deps.selectSlot(row.dataset.olSlot), render());
        if (row.dataset.id) {
          deps.selectPart(row.dataset.id);
          render();
        }
      };
      // Keyboard: Enter / Space picks the focused row, Up / Down move between rows, F2 renames a part.
      const onKey = (ev: Event) => {
        const e = ev as KeyboardEvent;
        const row = e.target as HTMLElement;
        if (!row.classList?.contains('ol-row')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          const key = rowKey(row);
          row.click();
          if (key !== undefined) tabRows().find((r) => rowKey(r) === key)?.focus();
        } else if (e.key === 'F2' && row.dataset.id) {
          e.preventDefault();
          e.stopPropagation();
          const span = row.querySelector<HTMLElement>('[data-ol-rename]');
          if (span) startRename(span);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const rows = tabRows();
          const next = rows[rows.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)];
          if (next) {
            e.preventDefault();
            next.focus();
          }
        }
      };
      const onDbl = (ev: Event) => {
        const span = (ev.target as HTMLElement).closest<HTMLElement>('[data-ol-rename]');
        if (span) startRename(span);
      };
      /** Swaps a part's name for a text field (double-click or F2). */
      function startRename(span: HTMLElement): void {
        const id = span.dataset.olRename;
        const part = id ? deps.view().parts.find((p) => p.id === id) : undefined;
        if (!id || !part) return;
        const doc = host.ownerDocument ?? document;
        const inp = doc.createElement('input');
        inp.type = 'text';
        inp.value = part.name;
        inp.className = 'ol-rename';
        span.replaceWith(inp);
        inp.focus();
        inp.select();
        let done = false;
        const finish = (commit: boolean) => {
          if (done) return;
          done = true;
          const v = inp.value.trim();
          if (commit && v && v !== part.name) deps.renamePart(id, v);
          render();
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

      list.addEventListener('click', onClick);
      list.addEventListener('keydown', onKey);
      list.addEventListener('dblclick', onDbl);
      render();
      return {
        onShow: render,
        dispose() {
          list.removeEventListener('click', onClick);
          list.removeEventListener('keydown', onKey);
          list.removeEventListener('dblclick', onDbl);
          for (const off of offs) off();
        },
      };
    },
  };
}
