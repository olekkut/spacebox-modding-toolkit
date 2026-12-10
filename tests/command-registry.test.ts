import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommandRegistry, shortcutMatches } from '../src/ui/commands/registry';
import { createStudioCommands } from '../src/ui/studio/studio-commands';
import { DEFAULT_RIBBON_PREFS, RIBBON_GROUPS, Ribbon } from '../src/ui/components/ribbon';
import { installMockDom } from './helpers/mock-dom';

describe('command shortcuts', () => {
  it('match keys and modifiers exactly, Ctrl also matching Cmd', () => {
    expect(shortcutMatches('Ctrl+Z', { key: 'z', ctrlKey: true })).toBe(true);
    expect(shortcutMatches('Ctrl+Z', { key: 'z', metaKey: true })).toBe(true);
    expect(shortcutMatches('Ctrl+Z', { key: 'Z', ctrlKey: true, shiftKey: true })).toBe(false);
    expect(shortcutMatches('Ctrl+Shift+Z', { key: 'Z', ctrlKey: true, shiftKey: true })).toBe(true);
    expect(shortcutMatches('S', { key: 's', ctrlKey: true })).toBe(false); // Ctrl+S is not the Shade tool
    expect(shortcutMatches('T', { key: 'T' })).toBe(true); // Caps Lock
    expect(shortcutMatches('1', { key: '1' })).toBe(true);
    expect(shortcutMatches('[', { key: '[' })).toBe(true);
    expect(shortcutMatches('Delete', { key: 'Delete' })).toBe(true);
  });

  it('find only enabled commands whose key condition holds', () => {
    const reg = new CommandRegistry();
    let selected = false;
    let editing = true;
    let deleted = 0;
    const remove = reg.register({
      id: 'studio.part.delete', label: 'Delete', shortcut: 'Delete',
      enabled: () => selected, keyWhen: () => editing, run: () => deleted++,
    });
    expect(reg.findByShortcut({ key: 'Delete' })).toBeUndefined();
    selected = true;
    expect(reg.findByShortcut({ key: 'Delete' }, 'studio.')?.id).toBe('studio.part.delete');
    expect(reg.findByShortcut({ key: 'Delete' }, 'ships.')).toBeUndefined();
    editing = false;
    expect(reg.findByShortcut({ key: 'Delete' })).toBeUndefined();
    expect(reg.run('studio.part.delete')).toBe(true); // the button ignores keyWhen
    expect(deleted).toBe(1);
    remove();
    expect(reg.has('studio.part.delete')).toBe(false);
    expect(reg.run('studio.part.delete')).toBe(false);
  });
});

describe('3D Design commands', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const fakeCtx = () => ({
    root: (globalThis as any).document.createElement('div'),
    editMode: 'edit', vpTool: 'translate', drawTool: 'pencil', snapGrid: true, brushSize: 1,
    store: { activeLayer: 'on', project: { elements: [] } },
  }) as any;

  it('cover every 3D Design ribbon button, with unique ids', () => {
    const cmds = createStudioCommands(fakeCtx(), { undo() {}, redo() {} });
    const ids = cmds.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of RIBBON_GROUPS.studio) {
      for (const b of g.buttons) {
        if ('command' in b.target) expect(ids, `${b.id} -> ${b.target.command}`).toContain(b.target.command);
      }
    }
    const shortcuts = cmds.flatMap((c) => (typeof c.shortcut === 'string' ? [c.shortcut] : c.shortcut ?? []));
    expect(new Set(shortcuts).size).toBe(shortcuts.length);
  });

  it('light the ribbon from command state, not from the page', () => {
    const ctx = fakeCtx();
    const reg = new CommandRegistry();
    reg.register(createStudioCommands(ctx, { undo() {}, redo() {} }));
    const host = (globalThis as any).document.createElement('div');
    const ribbon = new Ribbon(host, {
      commands: reg,
      prefs: { ...DEFAULT_RIBBON_PREFS, hiddenGroups: [], hiddenButtons: [] },
      onWorkspace: () => {}, onAction: () => {},
      doc: { querySelector: () => null } as any,
    });
    ribbon.setWorkspace('studio');
    ribbon.refresh();
    const btn = (id: string) => host.querySelector(`[data-rb-id="${id}"]`);
    expect(btn('rb-move').classList.contains('on')).toBe(true);
    expect(btn('rb-rotate').classList.contains('on')).toBe(false);
    expect(btn('rb-st-dup').disabled).toBe(true); // nothing selected
    ctx.vpTool = 'rotate';
    ribbon.refresh();
    expect(btn('rb-move').classList.contains('on')).toBe(false);
    expect(btn('rb-rotate').classList.contains('on')).toBe(true);
  });
});
