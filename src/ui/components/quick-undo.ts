import type { StudioStore, WorkspaceTabId } from '../studio-store';

/** History scope for the active workspace: Studio undo only walks model/paint history, the hub prefers entity edits. */
export function undoScopeFor(ws: WorkspaceTabId): 'studio' | 'mod' {
  return ws === 'studio' ? 'studio' : 'mod';
}

/** Runs undo or redo on the store for the given workspace. Returns true when something changed. */
export function runStoreHistory(store: StudioStore, ws: WorkspaceTabId, dir: 'undo' | 'redo'): boolean {
  const scope = undoScopeFor(ws);
  return dir === 'undo' ? store.undo(scope) : store.redo(scope);
}

/**
 * Wires `#hdr-quick-undo` / `#hdr-quick-redo` style buttons. `onAction` receives the direction; main.ts routes it
 * to the Ships history or to {@link runStoreHistory}.
 */
export function bindQuickUndoButtons(
  undoBtn: { addEventListener(t: string, fn: () => void): void } | null,
  redoBtn: { addEventListener(t: string, fn: () => void): void } | null,
  onAction: (dir: 'undo' | 'redo') => void,
): void {
  undoBtn?.addEventListener('click', () => onAction('undo'));
  redoBtn?.addEventListener('click', () => onAction('redo'));
}
