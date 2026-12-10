import { describe, expect, it } from 'vitest';
import { CommandRegistry } from '../src/ui/commands/registry';
import { RIBBON_GROUPS } from '../src/ui/components/ribbon';
import { createShipCommands } from '../src/ui/ships/ship-commands';
import type { ShipActions } from '../src/ui/ships/ship-builder-panel';

/** A stand-in for the builder's actions that records what ran. */
function fakeActions() {
  const ran: string[] = [];
  const st = { tool: 'remap', hollow: false, mirror: false, autoRotate: false, undo: false, exportable: false };
  const actions: ShipActions = {
    openStructure: () => ran.push('open'),
    generate: () => ran.push('generate'),
    loadDemo: () => ran.push('demo'),
    tool: () => st.tool as ReturnType<ShipActions['tool']>,
    setTool: (t) => { st.tool = t; },
    undo: () => ran.push('undo'),
    redo: () => ran.push('redo'),
    canUndo: () => st.undo,
    canRedo: () => false,
    hollow: () => st.hollow,
    setHollow: (on) => { st.hollow = on; },
    mirror: () => st.mirror,
    setMirror: (on) => { st.mirror = on; },
    resetCrop: () => ran.push('crop'),
    autoRotate: () => st.autoRotate,
    setAutoRotate: (on) => { st.autoRotate = on; },
    view: (v) => ran.push(`view:${v}`),
    saveProfile: () => ran.push('saveProfile'),
    canSaveProfile: () => st.exportable,
    loadProfile: () => ran.push('loadProfile'),
    exportSbs: () => ran.push('export'),
    canExport: () => st.exportable,
  };
  return { actions, ran, st };
}

describe('Ship Builder commands', () => {
  it('every Ships ribbon button runs a registered Ship Builder command', () => {
    const reg = new CommandRegistry();
    reg.register(createShipCommands(() => null));
    for (const g of RIBBON_GROUPS.ships) {
      if (g.name === 'Window') continue;
      for (const btn of g.buttons) {
        expect('command' in btn.target, btn.id).toBe(true);
        const id = (btn.target as { command: string }).command;
        expect(id.startsWith('ships.'), id).toBe(true);
        expect(reg.get(id), id).toBeDefined();
      }
    }
  });

  it('greys every command out until the builder exists', () => {
    const reg = new CommandRegistry();
    reg.register(createShipCommands(() => null));
    for (const c of reg.list()) expect(reg.isEnabled(c.id), c.id).toBe(false);
  });

  it('runs the builder actions and lights tools and toggles from its state', () => {
    const { actions, ran, st } = fakeActions();
    const reg = new CommandRegistry();
    reg.register(createShipCommands(() => actions));

    expect(reg.isChecked('ships.tool.remap')).toBe(true);
    reg.run('ships.tool.erase');
    expect(st.tool).toBe('erase');
    expect(reg.isChecked('ships.tool.erase')).toBe(true);
    expect(reg.isChecked('ships.tool.remap')).toBe(false);

    reg.run('ships.shape.hollow');
    reg.run('ships.shape.mirror');
    reg.run('ships.view.autoRotate');
    expect([st.hollow, st.mirror, st.autoRotate]).toEqual([true, true, true]);
    expect(reg.isChecked('ships.shape.hollow')).toBe(true);
    reg.run('ships.shape.hollow');
    expect(st.hollow).toBe(false);

    expect(reg.isEnabled('ships.history.undo')).toBe(false);
    expect(reg.isEnabled('ships.export.sbs')).toBe(false);
    st.undo = true;
    st.exportable = true;
    expect(reg.isEnabled('ships.history.undo')).toBe(true);
    expect(reg.isEnabled('ships.export.sbs')).toBe(true);

    for (const id of ['ships.source.open', 'ships.source.demo', 'ships.history.undo', 'ships.view.top', 'ships.export.sbs']) reg.run(id);
    expect(ran).toEqual(['open', 'demo', 'undo', 'view:top', 'export']);
  });
});
