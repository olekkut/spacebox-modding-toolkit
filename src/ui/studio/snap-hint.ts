// One-time on-canvas hint the first time a part is dragged: Ctrl inverts snapping.
import type { StudioContext } from './studio-state-and-shell';

const KEY = 'sbx.studio.snapHintSeen.v1';
const SHOW_MS = 4500;

function seen(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'; } catch { return true; }
}

function markSeen(): void {
  try { localStorage.setItem(KEY, '1'); } catch { /* storage unavailable */ }
}

export function snapHintText(snapOn: boolean): string {
  return snapOn ? 'Snapping to the grid. Hold Ctrl to move freely.' : 'Snap is off. Hold Ctrl to snap to the grid.';
}

/** Shows the hint once per browser profile; later calls do nothing. */
export function maybeShowSnapHint(ctx: StudioContext): void {
  if (seen()) return;
  const anchor = ctx.root.querySelector<HTMLElement>('#st-vp-readout')?.parentElement;
  if (!anchor) return;
  markSeen();
  const hint = document.createElement('div');
  hint.className = 'st-vp-hint';
  hint.setAttribute?.('role', 'status');
  hint.textContent = snapHintText(ctx.snapGrid);
  anchor.appendChild(hint);
  setTimeout(() => hint.remove?.(), SHOW_MS);
}
