// Protects unsaved work when the page is closed or reloaded: the browser asks before leaving while any open document
// has unsaved changes, and a recovery snapshot that is still waiting for its debounce is written as soon as the page
// is hidden (tab switched, window minimised, or the page about to unload).

export interface UnsavedGuardStore<T> {
  readonly hasActiveSession: boolean;
  readonly sessions: readonly T[];
  sessionDirty(tab: T): boolean;
  readonly autosaveTimer: unknown;
  autosaveNow(): Promise<unknown>;
}

/** True when any open document has changes that are not saved to a folder or a .zip. */
export function hasUnsavedWork<T>(store: UnsavedGuardStore<T>): boolean {
  return store.hasActiveSession && store.sessions.some((t) => store.sessionDirty(t));
}

export function installUnsavedChangesGuard<T>(
  store: UnsavedGuardStore<T>,
  win: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
  doc: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'> = document,
): () => void {
  const flushAutosave = (): void => {
    if (store.autosaveTimer) void store.autosaveNow();
  };
  const onBeforeUnload = (e: BeforeUnloadEvent): void => {
    flushAutosave();
    if (!hasUnsavedWork(store)) return;
    e.preventDefault();
    // Older browsers show the prompt only when returnValue is set.
    e.returnValue = '';
  };
  const onVisibility = (): void => {
    if (doc.visibilityState === 'hidden') flushAutosave();
  };
  win.addEventListener('beforeunload', onBeforeUnload as EventListener);
  doc.addEventListener('visibilitychange', onVisibility);
  return () => {
    win.removeEventListener('beforeunload', onBeforeUnload as EventListener);
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}
