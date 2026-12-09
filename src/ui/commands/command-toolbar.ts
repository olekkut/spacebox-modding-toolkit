// One-row toolbar built from a list of command ids (docs/architecture/ui-modules.md, section 3.5). Each button shows
// its command's icon or label, greys out and lights up from the command's state, and runs it. Items that do not fit
// the row move into a More menu at its end. A toolbar is just data, so a mode, a plugin or a user can supply one.

import { escapeHtml } from '../../core/syntax-highlight';
import type { CommandRegistry } from './registry';

/** `'|'` draws a separator. */
export type ToolbarItem = string;

export interface CommandToolbarOptions {
  registry: CommandRegistry;
  /** Command ids in order; read again on every refresh, so it can follow the mode. */
  items(): readonly ToolbarItem[];
  /** Accessible name of the toolbar. */
  label: string;
  /** SVG for a command's `icon`; without it buttons show their labels. */
  icon?(name: string): string;
  /** Sources that change command state (selection, mode, ...); each returns a remover. */
  changes?: ReadonlyArray<(fn: () => void) => () => void>;
}

export interface CommandToolbar {
  /** Redraws the buttons and their state. */
  refresh(): void;
  dispose(): void;
}

function buttonHtml(opts: CommandToolbarOptions, id: string, inMenu: boolean): string {
  const c = opts.registry.get(id);
  if (!c) return '';
  const on = opts.registry.isChecked(id);
  const enabled = opts.registry.isEnabled(id);
  const shortcut = typeof c.shortcut === 'string' ? c.shortcut : c.shortcut?.[0];
  const tip = `${c.title ?? c.label}${shortcut ? ` [${shortcut}]` : ''}`;
  const icon = c.icon && opts.icon ? opts.icon(c.icon) : '';
  const face = inMenu ? `${icon}<span>${escapeHtml(c.label)}</span>` : icon || escapeHtml(c.label);
  return `<button type="button" class="cmd-tb-btn${on ? ' on' : ''}" data-cmd="${escapeHtml(id)}"${inMenu ? ' role="menuitem"' : ''} aria-pressed="${on}" title="${escapeHtml(tip)}"${icon && !inMenu ? ` aria-label="${escapeHtml(c.label)}"` : ''}${enabled ? '' : ' disabled'}>${face}</button>`;
}

/** The row's HTML with the first `fit` items shown (the rest go into the More menu). */
export function commandToolbarHtml(opts: CommandToolbarOptions, fit = Infinity): string {
  const ids = opts.items().filter((id) => id === '|' || opts.registry.has(id));
  // No separator at either end, and none twice in a row.
  const clean = ids.filter((id, i) => id !== '|' || (i > 0 && i < ids.length - 1 && ids[i - 1] !== '|'));
  const shown = clean.slice(0, fit);
  while (shown[shown.length - 1] === '|') shown.pop();
  const rest = clean.slice(fit).filter((id) => id !== '|');
  const row = shown.map((id) => (id === '|' ? '<span class="cmd-tb-sep" aria-hidden="true"></span>' : buttonHtml(opts, id, false))).join('');
  const more = rest.length
    ? `<span class="cmd-tb-morewrap"><button type="button" class="cmd-tb-more" aria-haspopup="menu" aria-expanded="false" title="More commands">More &#9662;</button><div class="cmd-tb-menu" role="menu" hidden>${rest.map((id) => buttonHtml(opts, id, true)).join('')}</div></span>`
    : '';
  return row + more;
}

export function mountCommandToolbar(host: HTMLElement, opts: CommandToolbarOptions): CommandToolbar {
  host.classList.add('cmd-tb');
  host.setAttribute('role', 'toolbar');
  host.setAttribute('aria-label', opts.label);
  let fit = Infinity;

  const draw = () => {
    host.innerHTML = commandToolbarHtml(opts, fit);
  };
  /** Shows as many items as fit the row's width; the rest go into More. */
  const layout = () => {
    fit = Infinity;
    draw();
    const width = host.clientWidth;
    // Hidden or not laid out yet (and the test DOM): keep everything in the row.
    if (!width || host.scrollWidth <= width) return;
    const total = opts.items().length;
    for (let n = total - 1; n >= 1; n--) {
      fit = n;
      draw();
      if (host.scrollWidth <= width) return;
    }
  };
  const closeMenu = () => {
    const menu = host.querySelector<HTMLElement>('.cmd-tb-menu');
    if (menu) menu.hidden = true;
    host.querySelector('.cmd-tb-more')?.setAttribute('aria-expanded', 'false');
  };
  const onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    if (t.closest('.cmd-tb-more')) {
      const menu = host.querySelector<HTMLElement>('.cmd-tb-menu');
      if (!menu) return;
      const more = host.querySelector<HTMLElement>('.cmd-tb-more');
      menu.hidden = !menu.hidden;
      more?.setAttribute('aria-expanded', String(!menu.hidden));
      // The menu floats above the panels, under the More button and inside the window.
      const r = more?.getBoundingClientRect?.();
      if (!menu.hidden && r && r.width) {
        menu.style.top = `${Math.round(r.bottom + 2)}px`;
        menu.style.left = `${Math.max(4, Math.round(r.right - 170))}px`;
      }
      return;
    }
    const btn = t.closest<HTMLElement>('[data-cmd]');
    if (!btn?.dataset.cmd) return;
    closeMenu();
    opts.registry.run(btn.dataset.cmd);
  };
  const onKey = (e: Event) => {
    if ((e as KeyboardEvent).key === 'Escape') closeMenu();
  };
  // A click anywhere else closes the menu.
  const doc = host.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  const onOutside = (e: Event) => {
    if (!host.contains?.(e.target as Node)) closeMenu();
  };
  host.addEventListener('click', onClick);
  host.addEventListener('keydown', onKey);
  doc?.addEventListener?.('pointerdown', onOutside);
  const offs = [opts.registry.onRun(() => draw()), ...(opts.changes ?? []).map((sub) => sub(() => draw()))];
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => layout()) : null;
  ro?.observe(host);
  layout();
  return {
    refresh: layout,
    dispose() {
      host.removeEventListener('click', onClick);
      host.removeEventListener('keydown', onKey);
      doc?.removeEventListener?.('pointerdown', onOutside);
      ro?.disconnect();
      for (const off of offs) off();
    },
  };
}
