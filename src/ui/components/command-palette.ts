// "Search commands..." box in the title bar: ranks ribbon tools, menu actions and loaded blocks/items by a query and
// runs the chosen one. `/` or Ctrl+K focuses it; arrows move; Enter runs; Esc closes.

export interface PaletteCommand {
  id: string;
  label: string;
  /** Right-aligned hint: group, workspace or kind. */
  hint: string;
  /** Extra words that match (ids, synonyms). */
  keywords?: string;
  run: () => void;
}

/** Scores and orders commands for a query (prefix > word start > substring; all query words must match). */
export function searchCommands(list: readonly PaletteCommand[], query: string, limit = 30): PaletteCommand[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list.slice(0, limit);
  const scored: Array<[number, PaletteCommand]> = [];
  for (const c of list) {
    const label = c.label.toLowerCase();
    const hay = `${label} ${c.hint.toLowerCase()} ${(c.keywords ?? '').toLowerCase()}`;
    let score = 0;
    let ok = true;
    for (const w of words) {
      const i = hay.indexOf(w);
      if (i < 0) { ok = false; break; }
      score += label.startsWith(w) ? 30 : new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(label) ? 20 : i < label.length ? 10 : 4;
    }
    if (ok) scored.push([score - label.length * 0.01, c]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, c]) => c);
}

const esc = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Wires the search input and its result list. `commands()` is called on every open so the list stays current. */
export function attachCommandPalette(input: HTMLInputElement, results: HTMLElement, commands: () => PaletteCommand[]): { focus: () => void } {
  let shown: PaletteCommand[] = [];
  let active = 0;
  const render = () => {
    shown = searchCommands(commands(), input.value);
    active = Math.min(active, Math.max(0, shown.length - 1));
    results.innerHTML = shown.length
      ? shown.map((c, i) => `<button type="button" class="cmd-item${i === active ? ' active' : ''}" data-cmd="${i}">${esc(c.label)}<small>${esc(c.hint)}</small></button>`).join('')
      : '<div class="cmd-item">No matching command</div>';
    results.classList.add('open');
  };
  const close = () => { results.classList.remove('open'); };
  const runAt = (i: number) => {
    const c = shown[i];
    if (!c) return;
    close();
    input.value = '';
    input.blur();
    c.run();
  };
  input.addEventListener('focus', () => { active = 0; render(); });
  input.addEventListener('input', () => { active = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); runAt(active); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); input.blur(); }
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  results.addEventListener('mousedown', (e) => {
    const b = (e.target as HTMLElement).closest?.('[data-cmd]') as HTMLElement | null;
    if (b) { e.preventDefault(); runAt(Number(b.dataset.cmd)); }
  });
  return { focus: () => { input.focus(); input.select?.(); } };
}
