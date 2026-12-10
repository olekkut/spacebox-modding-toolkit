// History window: the undo steps of the open block, newest at the bottom. Clicking a step undoes or redoes to it.
// A module panel (docs/architecture/ui-modules.md, section 3.3); it keeps the ids the dock layout and tests use.

import { escapeHtml } from '../../../core/syntax-highlight';
import type { PanelDef } from '../../workspace/panel';

export const HISTORY_PANEL_ID = 'st-history';

export interface HistoryTimeline {
  past: ReadonlyArray<{ label: string; at?: number; parts?: number }>;
  future: number;
}

export interface HistoryDeps {
  timeline(): HistoryTimeline;
  /** Name of the open block, for the first row. */
  projectName(): string;
  undo(): boolean;
  redo(): boolean;
  /** Change sources that can alter the timeline; each returns a remover. */
  changes: ReadonlyArray<(fn: () => void) => () => void>;
  status(msg: string): void;
}

function when(at?: number): string {
  return at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
}

/** Rows as HTML. `data-hist`: steps to undo (positive) or redo (negative) to reach that row. */
export function historyRowsHtml(t: HistoryTimeline, projectName: string): string {
  const rows: string[] = [
    `<div class="hist-row${t.past.length === 0 ? ' cur' : ''}" data-hist="${t.past.length}"><span class="hist-dot"></span><span>Opened ${escapeHtml(projectName)}</span></div>`,
  ];
  t.past.forEach((e, i) =>
    rows.push(
      `<div class="hist-row${i === t.past.length - 1 ? ' cur' : ''}" data-hist="${t.past.length - 1 - i}"><span class="hist-dot"></span><span>${escapeHtml(e.label)} ${i + 1}${e.parts !== undefined ? ` <small>${e.parts} parts before</small>` : ''}</span><small>${when(e.at)}</small></div>`,
    ),
  );
  for (let i = 0; i < t.future; i++) {
    rows.push(`<div class="hist-row redo" data-hist="${-(i + 1)}"><span class="hist-dot"></span><span>Redo step ${i + 1}</span></div>`);
  }
  return rows.join('');
}

export function createHistoryPanel(deps: HistoryDeps): PanelDef {
  return {
    id: HISTORY_PANEL_ID,
    title: 'History',
    defaultZone: 'right',
    defaultTabWith: 'st-outliner',
    mount(host) {
      host.id = 'st-history-box';
      host.innerHTML =
        '<div class="st-rowhead"><h2>History</h2><small class="muted" id="st-history-count"></small></div><div id="st-history" class="st-history" role="list"></div>';
      const list = host.querySelector('#st-history') as HTMLElement;
      const count = host.querySelector('#st-history-count');
      const render = () => {
        const t = deps.timeline();
        list.innerHTML = historyRowsHtml(t, deps.projectName());
        if (count) count.textContent = `${t.past.length} steps`;
      };
      const onClick = (e: Event) => {
        const row = (e.target as HTMLElement).closest<HTMLElement>('[data-hist]');
        if (!row) return;
        const n = Number(row.dataset.hist);
        for (let i = 0; i < Math.abs(n); i++) {
          if (!(n > 0 ? deps.undo() : deps.redo())) break;
        }
        render();
        deps.status(n > 0 ? `Undid ${n} step${n === 1 ? '' : 's'}` : n < 0 ? `Redid ${-n} step${n === -1 ? '' : 's'}` : 'Already at this step');
      };
      list.addEventListener('click', onClick);
      const offs = deps.changes.map((sub) => sub(render));
      render();
      return {
        onShow: render,
        dispose() {
          list.removeEventListener('click', onClick);
          for (const off of offs) off();
        },
      };
    },
  };
}
