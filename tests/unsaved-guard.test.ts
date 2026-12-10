import { describe, expect, it, vi } from 'vitest';
import { hasUnsavedWork, installUnsavedChangesGuard, type UnsavedGuardStore } from '../src/ui/unsaved-guard';

type Tab = { dirty: boolean };

function setup(tabs: Tab[], timer: unknown = null) {
  const store: UnsavedGuardStore<Tab> & { autosaveNow: ReturnType<typeof vi.fn> } = {
    hasActiveSession: true,
    sessions: tabs,
    sessionDirty: (t) => t.dirty,
    autosaveTimer: timer,
    autosaveNow: vi.fn(async () => null),
  };
  const winHandlers = new Map<string, (e: unknown) => void>();
  const docHandlers = new Map<string, (e: unknown) => void>();
  const doc = { visibilityState: 'visible' as DocumentVisibilityState, addEventListener: (t: string, f: (e: unknown) => void) => docHandlers.set(t, f), removeEventListener: (t: string) => docHandlers.delete(t) };
  const win = { addEventListener: (t: string, f: (e: unknown) => void) => winHandlers.set(t, f), removeEventListener: (t: string) => winHandlers.delete(t) };
  const off = installUnsavedChangesGuard(store, win as never, doc as never);
  const leave = () => {
    const e = { defaultPrevented: false, returnValue: undefined as unknown, preventDefault() { this.defaultPrevented = true; } };
    winHandlers.get('beforeunload')!(e);
    return e;
  };
  return { store, leave, doc, docHandlers, winHandlers, off };
}

describe('unsaved changes guard', () => {
  it('asks before leaving only while a document has unsaved changes', () => {
    expect(setup([{ dirty: false }, { dirty: false }]).leave().defaultPrevented).toBe(false);
    const e = setup([{ dirty: false }, { dirty: true }]).leave();
    expect(e.defaultPrevented).toBe(true);
    expect(e.returnValue).toBe('');
  });

  it('does not ask on the Start screen with no document open', () => {
    const tabs = [{ dirty: true }];
    expect(hasUnsavedWork({ hasActiveSession: false, sessions: tabs, sessionDirty: (t) => t.dirty, autosaveTimer: null, autosaveNow: async () => null })).toBe(false);
  });

  it('writes a waiting recovery snapshot when the page is hidden or unloads, and none when nothing waits', () => {
    const idle = setup([{ dirty: true }]);
    idle.doc.visibilityState = 'hidden';
    idle.docHandlers.get('visibilitychange')!({});
    expect(idle.store.autosaveNow).not.toHaveBeenCalled();

    const waiting = setup([{ dirty: true }], 123);
    waiting.doc.visibilityState = 'hidden';
    waiting.docHandlers.get('visibilitychange')!({});
    expect(waiting.store.autosaveNow).toHaveBeenCalledTimes(1);
    waiting.leave();
    expect(waiting.store.autosaveNow).toHaveBeenCalledTimes(2);
  });

  it('removes its listeners', () => {
    const g = setup([{ dirty: true }]);
    g.off();
    expect(g.winHandlers.size).toBe(0);
    expect(g.docHandlers.size).toBe(0);
  });
});
