import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommandRegistry } from '../src/ui/commands/registry';
import { RIBBON_GROUPS } from '../src/ui/components/ribbon';
import { MOD_COMMAND_ACTIONS, createModCommands } from '../src/ui/mod/mod-commands';
import { installMockDom } from './helpers/mock-dom';

describe('Mod IDE commands', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const setup = (html: string) => {
    const doc = (globalThis as any).document;
    const page = doc.createElement('div');
    page.innerHTML = `<section id="ws-mod">${html}</section>`;
    const actions: string[] = [];
    const reg = new CommandRegistry();
    reg.register(createModCommands({
      action: (a) => actions.push(a),
      scope: () => page.querySelector('#ws-mod'),
      doc: () => ({ querySelector: (s: string) => page.querySelector(s) }),
    }));
    return { reg, page, actions };
  };

  it('every Mod IDE ribbon button runs a registered Mod IDE command', () => {
    const { reg } = setup('');
    for (const g of RIBBON_GROUPS.mod) {
      if (g.name === 'Window') continue;
      for (const btn of g.buttons) {
        expect('command' in btn.target, btn.id).toBe(true);
        expect(reg.has((btn.target as { command: string }).command), btn.id).toBe(true);
      }
    }
  });

  it('menu-action commands run their action and are always available', () => {
    const { reg, actions } = setup('');
    for (const [id, action] of Object.entries(MOD_COMMAND_ACTIONS)) {
      expect(reg.isEnabled(id), id).toBe(true);
      reg.run(id);
      expect(actions[actions.length - 1]).toBe(action);
    }
  });

  it('section commands are enabled only when the open section has the button, and click it', () => {
    const { reg, page } = setup('<button id="dup">Duplicate Mob</button><button id="del" disabled>Delete</button>');
    let dup = 0;
    page.querySelector('#dup').addEventListener('click', () => dup++);
    expect(reg.isEnabled('mod.entry.duplicate')).toBe(true);
    expect(reg.isEnabled('mod.entry.delete')).toBe(false); // the section's own button is disabled
    expect(reg.isEnabled('mod.entry.new')).toBe(false); // no New button here
    expect(reg.run('mod.entry.duplicate')).toBe(true);
    expect(reg.run('mod.entry.new')).toBe(false);
    expect(dup).toBe(1);
  });

  it('checkbox toggles are lit while their checkbox is ticked; Sync to Ships toggles its checkbox', () => {
    const { reg, page } = setup(
      '<label id="wf"><input type="checkbox"><span>Wireframe</span></label><input type="checkbox" id="chk-sync-mod">',
    );
    const box = page.querySelector('#wf input');
    box.attributes.type = 'checkbox';
    expect(reg.isChecked('mod.preview.wireframe')).toBe(false);
    box.checked = true;
    expect(reg.isChecked('mod.preview.wireframe')).toBe(true);
    const sync = page.querySelector('#chk-sync-mod');
    const fired: string[] = [];
    sync.dispatchEvent = (e: Event) => { fired.push(e.type); return true; };
    reg.run('mod.package.syncToShips');
    expect(sync.checked).toBe(true);
    expect(reg.isChecked('mod.package.syncToShips')).toBe(true);
    expect(fired).toEqual(['change', 'input']);
  });
});
