// Project Blocks window: every block in the mod with its thumbnail, a search box, and remove. A module panel
// (docs/architecture/ui-modules.md, section 3.3): it builds its own DOM, reads the blocks through `view()` and
// changes them only through the actions it is given. The search text is the panel's own.
// It keeps the ids the dock layout and tests use (#st-blocks, #st-block-filter, #st-pack-badge, data-bidx, ...).

import { escapeHtml } from '../../../core/syntax-highlight';
import type { PanelDef } from '../../workspace/panel';

export const BLOCKS_PANEL_ID = 'st-blocks';

export interface BlockRow {
  /** Position in the mod's block list. */
  index: number;
  name: string;
  blockId: string;
  thumb: string;
  hasOff: boolean;
  hasEm: boolean;
}

export interface BlocksView {
  rows: BlockRow[];
  active: number;
}

export interface BlocksDeps {
  view(): BlocksView;
  select(index: number): void;
  remove(index: number): void;
  newBlock(): void;
  importFile(): void;
  exportObj(): void;
  exportBbmodel(): void;
}

/** Rows that match `filter` (block id or name, any case), as HTML. */
export function blockRowsHtml(v: BlocksView, filter: string): string {
  const f = filter.trim().toLowerCase();
  const canRemove = v.rows.length > 1;
  return v.rows
    .filter((r) => !f || r.blockId.toLowerCase().includes(f) || r.name.toLowerCase().includes(f))
    .map((r) => `<div class="st-brow ${r.index === v.active ? 'sel' : ''}" data-bidx="${r.index}" title="${escapeHtml(r.name)} (${escapeHtml(r.blockId)})">
        <img class="st-thumb" src="${r.thumb}" alt="" />
        <div class="st-bmeta">
          <div class="st-bname">${escapeHtml(r.name)}</div>
          <div class="st-bid">${escapeHtml(r.blockId)}</div>
        </div>
        <span class="st-bdots">
          ${r.hasOff ? '<span class="st-dot off" title="Has Inactive texture">OFF</span>' : ''}
          ${r.hasEm ? '<span class="st-dot em" title="Has Emissions glow map">EM</span>' : ''}
          ${canRemove ? `<button type="button" class="st-bdel" data-bdel="${r.index}" title="Remove block from pack">×</button>` : ''}
        </span>
      </div>`)
    .join('');
}

const PANEL_HTML = `
  <div class="st-rowhead"><h2>Project Blocks</h2><small id="st-pack-badge" class="muted"></small></div>
  <div class="chips rb-hook" style="margin-bottom:5px;">
    <button type="button" data-blk-act="new" title="Create a new 3D block from starter presets">+ New</button>
    <button type="button" data-blk-act="import" title="Import .bbmodel, .obj, or .png">Import</button>
    <button type="button" data-blk-act="obj" title="Download Wavefront .obj + its texture as one .png">.obj</button>
    <button type="button" data-blk-act="bb" title="Download Blockbench .bbmodel">.bbmodel</button>
  </div>
  <div class="st-bsearch"><input id="st-block-filter" type="text" placeholder="Search blocks..." /></div>
  <div id="st-blocks" class="st-blocks"></div>`;

export function createBlocksPanel(deps: BlocksDeps): PanelDef {
  return {
    id: BLOCKS_PANEL_ID,
    title: 'Project Blocks',
    defaultZone: 'left',
    mount(host) {
      host.innerHTML = PANEL_HTML;
      const list = host.querySelector('#st-blocks') as HTMLElement;
      const filterIn = host.querySelector('#st-block-filter') as HTMLInputElement;
      const badge = host.querySelector('#st-pack-badge') as HTMLElement;
      let filter = '';
      const render = () => {
        const v = deps.view();
        badge.textContent = String(v.rows.length);
        list.innerHTML = blockRowsHtml(v, filter);
      };
      const acts: Record<string, () => void> = {
        new: deps.newBlock,
        import: deps.importFile,
        obj: deps.exportObj,
        bb: deps.exportBbmodel,
      };
      const onHostClick = (e: Event) => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-blk-act]');
        if (btn?.dataset.blkAct) acts[btn.dataset.blkAct]?.();
      };
      const onListClick = (e: Event) => {
        const t = e.target as HTMLElement;
        const del = t.closest<HTMLElement>('button[data-bdel]');
        if (del) {
          deps.remove(Number(del.dataset.bdel));
          render();
          return;
        }
        const row = t.closest<HTMLElement>('.st-brow');
        if (row?.dataset.bidx !== undefined) {
          deps.select(Number(row.dataset.bidx));
          render();
        }
      };
      const onFilter = () => {
        filter = filterIn.value;
        render();
      };
      host.addEventListener('click', onHostClick);
      list.addEventListener('click', onListClick);
      filterIn.addEventListener('input', onFilter);
      render();
      return {
        onShow: render,
        dispose() {
          host.removeEventListener('click', onHostClick);
          list.removeEventListener('click', onListClick);
          filterIn.removeEventListener('input', onFilter);
        },
      };
    },
  };
}
