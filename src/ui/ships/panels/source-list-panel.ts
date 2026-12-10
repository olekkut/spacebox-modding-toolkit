// Ship Builder source list (docs/architecture/ui-modules.md, Ship Builder step 3): the blocks of the opened structure,
// grouped by block or by material, filtered, with the Spacebox block each one becomes. It builds its own DOM in the
// left column and owns the row picking; the builder hears a pick through `onSelect`.

import type { SpaceboxBlock } from '../../../core/gameset';
import { mcFacts } from '../../../core/mcdb';
import { parseStateKey } from '../../../core/minecraft';
import { escapeHtml } from '../../../core/syntax-highlight';
import type { PanelDef } from '../../workspace/panel';
import { num, type Row, type ShipBuilderState } from '../ship-builder-core';

export interface SourceListContext {
  state: ShipBuilderState;
  iconUrl(b: SpaceboxBlock): string | undefined;
  /** A row was clicked (before it is selected). */
  onRowClick?(): void;
  /** The selection changed (a row, a block in the view, or none). */
  onSelect(): void;
  /** By block / By material changed; the selection was cleared. */
  onGroupChange(): void;
}

export interface SourceList {
  readonly def: PanelDef;
  /** Redraws the rows (the filtered ones unless given). */
  render(rows?: Row[]): void;
  /** Selects the row with this key, or none. */
  select(key: string | null): void;
  /** The row key for a Minecraft block id under the current grouping. */
  rowKey(id: string): string;
}

/** The filter waits this long once the structure has this many rows. */
const DEBOUNCE_ROWS = 150;
const DEBOUNCE_MS = 100;

const MARKUP = `<div class="box">
  <h2>Blocks in the structure</h2>
  <div class="tabs"><button id="tab-id" class="on">By block</button><button id="tab-family">By material</button></div>
  <input id="filter" type="text" placeholder="Filter blocks" />
</div>
<div id="rows" style="overflow:auto;flex:1"></div>`;

function family(id: string): string {
  return mcFacts(id)?.baseBlock ?? id.replace(/_(stairs|slab|wall|fence_gate|fence|button|pressure_plate|trapdoor|door|wall_sign|sign|carpet|pane)$/, '');
}

function mcSwatch(id: string): string {
  const c = mcFacts(id)?.color;
  return c ? `rgb(${c[0]},${c[1]},${c[2]})` : '#555';
}

export function createSourceList(ctx: SourceListContext): SourceList {
  const S = ctx.state;
  let host: HTMLElement | null = null;
  let cachedAllRows: Row[] = [];
  let cachedAllRowsMeta: { result: unknown; groupMode: string; rulesSig: string } | null = null;
  let cachedFilteredRows: Row[] = [];
  let cachedFilteredMeta: { allRows: Row[]; query: string } | null = null;
  let filterTimer: ReturnType<typeof setTimeout> | null = null;

  const q = <T extends HTMLElement>(id: string): T | null => (host?.querySelector(`#${id}`) as T | null) ?? null;
  const rulesSignature = () => S.profile.rules.map((r) => `${r.match}=>${r.target}`).join('|');
  const rowKey = (id: string) => (S.groupMode === 'family' ? family(id) : id);

  function allRows(): Row[] {
    if (!S.result) {
      cachedAllRows = [];
      cachedAllRowsMeta = null;
      return cachedAllRows;
    }
    const sig = rulesSignature();
    if (cachedAllRowsMeta && cachedAllRowsMeta.result === S.result && cachedAllRowsMeta.groupMode === S.groupMode && cachedAllRowsMeta.rulesSig === sig) {
      return cachedAllRows;
    }
    const map = new Map<string, Row>();
    for (const s of S.result.report.states) {
      const id = parseStateKey(s.key).id;
      const key = rowKey(id);
      let r = map.get(key);
      if (!r) { r = { key, ids: [], count: 0, targets: new Set(), ruled: false }; map.set(key, r); }
      if (!r.ids.includes(id)) r.ids.push(id);
      r.count += s.count;
      r.targets.add(s.target);
      if (S.profile.rules.some((x) => x.match === id || x.match.startsWith(`${id}[`))) r.ruled = true;
    }
    cachedAllRows = [...map.values()].sort((a, b) => b.count - a.count);
    cachedAllRowsMeta = { result: S.result, groupMode: S.groupMode, rulesSig: sig };
    return cachedAllRows;
  }

  function rows(): Row[] {
    const all = allRows();
    const query = S.filter.trim().toLowerCase();
    if (cachedFilteredMeta && cachedFilteredMeta.allRows === all && cachedFilteredMeta.query === query) return cachedFilteredRows;
    cachedFilteredRows = query ? all.filter((r) => r.key.toLowerCase().includes(query)) : all;
    cachedFilteredMeta = { allRows: all, query };
    return cachedFilteredRows;
  }

  function targetCell(r: Row): string {
    const cls = r.ruled ? ' rule' : '';
    if (r.targets.size > 1) return `<div class="tg${cls}">mixed</div>`;
    const t = [...r.targets][0] ?? null;
    if (t === null) return `<div class="tg air${cls}">air</div>`;
    const b = S.gameSet.byId.get(t);
    const icon = b ? ctx.iconUrl(b) : undefined;
    const label = b?.name || t.replace(/^[^:]*:/, '');
    return `<div class="tg${cls}" title="${escapeHtml(t)}">${icon ? `<img src="${icon}">` : ''}${escapeHtml(label)}</div>`;
  }

  function render(list?: Row[]): void {
    const el = q('rows');
    if (!el) return;
    el.innerHTML = (list ?? rows()).map((r) => {
      const on = S.selection?.key === r.key;
      return `<div class="row${on ? ' sel' : ''}" data-key="${escapeHtml(r.key)}"><span class="sw" style="background:${mcSwatch(r.ids[0]!)}"></span>` +
        `<span class="nm" title="${escapeHtml(r.ids.join(', '))}">${escapeHtml(r.key.replace(/^[a-z0-9_]+:/, ''))}</span><span class="ct">${num(r.count)}</span>${targetCell(r)}</div>`;
    }).join('');
  }

  function select(key: string | null): void {
    const visible = rows();
    if (key === null) S.selection = null;
    else {
      const row = visible.find((r) => r.key === key) ?? allRows().find((r) => r.key === key);
      S.selection = { key, ids: row?.ids ?? [key], props: {} };
    }
    ctx.onSelect();
    render(visible);
    q('rows')?.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' });
  }

  const def: PanelDef = {
    id: 'ships.source',
    title: 'Blocks in the structure',
    defaultZone: 'left',
    mount(el) {
      host = el;
      el.innerHTML = MARKUP;
      q('rows')!.addEventListener('click', (e) => {
        const row = (e.target as HTMLElement).closest<HTMLElement>('.row');
        if (!row) return;
        ctx.onRowClick?.();
        select(row.dataset.key!);
      });
      q('filter')!.addEventListener('input', (e) => {
        S.filter = (e.target as HTMLInputElement).value;
        if (filterTimer !== null) clearTimeout(filterTimer);
        filterTimer = null;
        if (allRows().length >= DEBOUNCE_ROWS) {
          filterTimer = setTimeout(() => { filterTimer = null; render(); }, DEBOUNCE_MS);
        } else render();
      });
      for (const [id, mode] of [['tab-id', 'id'], ['tab-family', 'family']] as const) {
        q(id)!.addEventListener('click', () => {
          S.groupMode = mode;
          q('tab-id')!.classList.toggle('on', mode === 'id');
          q('tab-family')!.classList.toggle('on', mode === 'family');
          S.selection = null;
          ctx.onGroupChange();
        });
      }
      return {
        dispose() {
          if (filterTimer !== null) clearTimeout(filterTimer);
          el.innerHTML = '';
          host = null;
        },
      };
    },
  };

  return { def, render, select, rowKey };
}
