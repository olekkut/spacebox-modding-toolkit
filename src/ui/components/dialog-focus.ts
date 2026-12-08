/**
 * Keyboard focus for overlays (File backstage, Preferences, Raw JSON editor): move focus into the overlay when it
 * opens and give it back to the control that opened it when it closes, so Tab does not wander behind the overlay.
 */

/** Remembers the focused element; the returned function focuses it again (if it is still in the page). */
export function rememberFocus(): () => void {
  const prev = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  return () => {
    if (!prev || prev === document.body || prev.isConnected === false) return;
    prev.focus?.();
  };
}

/** Focuses the first enabled element in `root` that matches one of `selectors`, tried in order. */
export function focusFirst(root: ParentNode, ...selectors: string[]): HTMLElement | null {
  for (const sel of selectors) {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(sel))) {
      if ((el as HTMLButtonElement).disabled) continue;
      el.focus?.();
      return el;
    }
  }
  return null;
}
