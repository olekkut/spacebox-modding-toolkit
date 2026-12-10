import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bridgeField, createSlice } from '../src/ui/state/slice';
import { bridgeStudioState, createStudioState } from '../src/ui/studio/studio-state';
import { createPalettePanel, normalizeHex } from '../src/ui/studio/panels/palette-panel';
import { createBrushPanel, type BrushOptions } from '../src/ui/studio/panels/brush-panel';
import { createHistoryPanel, historyRowsHtml } from '../src/ui/studio/panels/history-panel';
import { createOutlinerPanel, outlinerRowsHtml, type OutlinerView } from '../src/ui/studio/panels/outliner-panel';
import { createBlockPropsPanel, type BlockPropsView } from '../src/ui/studio/panels/block-props-panel';
import { createTransformPanel } from '../src/ui/studio/panels/transform-panel';
import { createTexturesPanel, textureRowsHtml, type TexturesView } from '../src/ui/studio/panels/textures-panel';
import { blockRowsHtml, createBlocksPanel, type BlocksView } from '../src/ui/studio/panels/blocks-panel';
import { commandToolbarHtml, mountCommandToolbar } from '../src/ui/commands/command-toolbar';
import { CommandRegistry } from '../src/ui/commands/registry';
import { textureToolbarFor } from '../src/ui/studio/studio-toolbars';
import { createTextureEditorPanel } from '../src/ui/studio/panels/texture-editor-panel';
import { createViewportPanel } from '../src/ui/studio/panels/viewport-panel';
import { StudioStore } from '../src/ui/studio-store';
import { createStudioContext } from '../src/ui/studio/studio-state-and-shell';
import {
  bindTextureEditorEvents, bindViewportPaintBar, setActiveColor, setBrushSize, syncBrushControls,
} from '../src/ui/studio/pixel-painter';
import { bindUvAndTextureSlotEvents } from '../src/ui/studio/uv-editor-2d';
import { bindViewportToolbarAndGizmos } from '../src/ui/studio/viewport-gizmos';
import { textureEditorHtml } from '../src/ui/studio/views/texture-editor-view';
import { viewportHtml } from '../src/ui/studio/views/viewport-view';
import { applyPartAction } from '../src/ui/studio/part-actions';
import { createBoxElement, createPresetProject, getElementBounds, type StudioProject } from '../src/core/model-studio';
import { mountPanel } from '../src/ui/workspace/panel';
import { installMockDom, type MockElement } from './helpers/mock-dom';

describe('state slices', () => {
  it('notify once per real change, with the previous state', () => {
    const s = createSlice({ a: 1, b: 'x' });
    const seen: Array<[number, number]> = [];
    const off = s.on((next, prev) => seen.push([prev.a, next.a]));
    s.set({ a: 1 }); // no change
    s.set({ a: 2, b: 'y' });
    off();
    s.set({ a: 3 });
    expect(seen).toEqual([[1, 2]]);
    expect(s.get()).toEqual({ a: 3, b: 'y' });
  });

  it('keep notifying the other listeners when one throws', () => {
    const s = createSlice({ n: 0 });
    let got = 0;
    const orig = console.error;
    console.error = () => {};
    s.on(() => { throw new Error('broken window'); });
    s.on((n) => { got = n.n; });
    s.set({ n: 5 });
    console.error = orig;
    expect(got).toBe(5);
  });

  it('bridge a plain field so old code reads and writes the slice', () => {
    const s = createSlice({ colorHex: '#000000' });
    const ctx: { colorHex: string } = { colorHex: '#e8a321' };
    bridgeField(ctx, 'colorHex', s, 'colorHex');
    expect(s.get().colorHex).toBe('#e8a321'); // the field's value moves into the slice
    const seen: string[] = [];
    s.on((n) => seen.push(n.colorHex));
    ctx.colorHex = '#ff0000';
    expect(s.get().colorHex).toBe('#ff0000');
    s.set({ colorHex: '#00ff00' });
    expect(ctx.colorHex).toBe('#00ff00');
    expect(seen).toEqual(['#ff0000', '#00ff00']);
  });

  it('bridge the 3D Design tool fields', () => {
    const state = createStudioState('off');
    const ctx = { editMode: 'paint', vpTool: 'rotate', drawTool: 'fill', brushSize: 3, colorHex: '#123456' } as Record<string, unknown>;
    bridgeStudioState(ctx, state);
    expect(state.tool.get()).toMatchObject({ editMode: 'paint', vpTool: 'rotate', drawTool: 'fill', brushSize: 3, colorHex: '#123456', layer: 'off' });
    ctx.drawTool = 'eraser';
    expect(state.tool.get().drawTool).toBe('eraser');
  });
});

describe('palette panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const setup = () => {
    const state = createStudioState('on');
    // A 2x1 texture: red and blue.
    let rgba: Uint8Array = new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]);
    const listeners = new Set<(k: string) => void>();
    const store = { subscribe: (fn: (k: string) => void) => { listeners.add(fn); return () => listeners.delete(fn); } };
    const picked: string[] = [];
    const def = createPalettePanel({
      state,
      store: store as never,
      textureRgba: () => rgba,
      setColor: (hex) => { picked.push(hex); state.tool.set({ colorHex: hex }); },
      presets: ['#FFFFFF', '#000000'],
    });
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    return { state, host, inst, picked, listeners, setRgba: (v: Uint8Array) => { rgba = v; } };
  };

  it('shows the texture colours and the presets, and picks a colour on click', () => {
    const { host, picked, state } = setup();
    const tex = host.querySelectorAll<MockElement>('#st-pal-tex .pal-sw').map((b) => b.dataset.col);
    expect(tex.sort()).toEqual(['#0000ff', '#ff0000']);
    expect(host.querySelectorAll('#st-pal-presets .pal-sw').length).toBe(2);
    host.querySelector<MockElement>('#st-pal-tex .pal-sw[data-col="#0000ff"]')!.click();
    expect(picked).toEqual(['#0000ff']);
    expect(state.tool.get().colorHex).toBe('#0000ff');
    expect(host.querySelector<MockElement>('#st-pal-hex')!.value).toBe('#0000ff');
    expect(host.querySelector<MockElement>('.pal-sw[data-col="#0000ff"]')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('takes a typed hex colour and puts back a bad one', () => {
    const { host, picked } = setup();
    const hex = host.querySelector<MockElement>('#st-pal-hex')!;
    hex.value = 'ABCDEF';
    hex.dispatchEvent({ type: 'change' });
    expect(picked).toEqual(['#abcdef']);
    hex.value = 'red';
    hex.dispatchEvent({ type: 'change' });
    expect(picked).toEqual(['#abcdef']);
    expect(hex.value).toBe('#abcdef');
  });

  it('follows colour changes made elsewhere and stops listening when disposed', () => {
    const { host, state, inst, listeners } = setup();
    state.tool.set({ colorHex: '#ffffff' });
    expect(host.querySelector<MockElement>('#st-pal-hex')!.value).toBe('#ffffff');
    expect(listeners.size).toBe(1);
    inst.dispose();
    expect(listeners.size).toBe(0);
    state.tool.set({ colorHex: '#000000' });
    expect(host.querySelector('#st-pal-hex')).toBeNull();
  });

  it('normalises hex input', () => {
    expect(normalizeHex(' #AbC123 ')).toBe('#abc123');
    expect(normalizeHex('abc123')).toBe('#abc123');
    expect(normalizeHex('#abc')).toBeNull();
  });
});

describe('history panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('lists the steps and undoes or redoes to the clicked one', () => {
    let past = [{ label: 'Add cube' }, { label: 'Move' }, { label: 'Paint' }];
    let future = 0;
    const listeners = new Set<() => void>();
    const said: string[] = [];
    const def = createHistoryPanel({
      timeline: () => ({ past, future }),
      projectName: () => 'Crate <1>',
      undo: () => { if (!past.length) return false; past = past.slice(0, -1); future++; return true; },
      redo: () => false,
      changes: [(fn) => { listeners.add(fn); return () => listeners.delete(fn); }],
      status: (m) => said.push(m),
    });
    expect(def.id).toBe('st-history');
    expect(def.defaultTabWith).toBe('st-outliner');
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    expect(host.id).toBe('st-history-box');
    const html = historyRowsHtml({ past, future }, 'Crate <1>');
    expect(html).toContain('Opened Crate &lt;1&gt;');
    expect(html).toContain('data-hist="2"'); // the first step: two undos away
    // Clicking the "Add cube" row undoes the two later steps.
    const list = host.querySelector('#st-history') as MockElement;
    const row = { dataset: { hist: '2' } };
    list.dispatchEvent({ type: 'click', target: { closest: () => row } } as never);
    expect(past.map((p) => p.label)).toEqual(['Add cube']);
    expect(said).toEqual(['Undid 2 steps']);
    expect(host.querySelector('#st-history-count')!.textContent).toBe('1 steps');
    inst.dispose();
    expect(listeners.size).toBe(0);
  });
});

describe('parts outliner panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  function view(over: Partial<OutlinerView> = {}): OutlinerView {
    return {
      blockName: 'Crate <1>',
      blockId: 'crate',
      slots: [{ id: '', name: 'crate.png', width: 16, height: 16, thumb: 'data:,' }],
      activeSlot: '',
      parts: [
        { id: 'a', name: 'Body', kind: 'box', visible: true, locked: false },
        { id: 'b', name: 'Lid', kind: 'cylinder', visible: false, locked: true },
      ],
      selectedPartId: 'a',
      originOn: true,
      ...over,
    };
  }

  it('draws the tree and folds nodes', () => {
    const html = outlinerRowsHtml(view(), new Set());
    expect(html).toContain('Crate &lt;1&gt;');
    expect(html).toContain('data-ol-slot=""');
    expect(html).toMatch(/ol-part sel[^"]*" data-id="a"/);
    expect(html).toMatch(/ol-part hidden-part locked" data-id="b"/);
    const folded = outlinerRowsHtml(view(), new Set(['geo']));
    expect(folded).not.toContain('data-id="a"');
    expect(folded).toContain('data-ol-slot=""');
    expect(outlinerRowsHtml(view(), new Set(['root']))).not.toContain('data-ol="meta"');
  });

  it('runs its actions from rows and buttons, renames, and lets go when disposed', () => {
    let v = view();
    const calls: string[] = [];
    const def = createOutlinerPanel({
      view: () => v,
      selectPart: (id) => { calls.push(`select ${id}`); v = { ...v, selectedPartId: id }; },
      selectSlot: (id) => calls.push(`slot ${id}`),
      openBlockProps: () => calls.push('props'),
      toggleOrigin: () => calls.push('origin'),
      togglePartVisible: (id) => calls.push(`eye ${id}`),
      togglePartLock: (id) => calls.push(`lock ${id}`),
      renamePart: (id, name) => calls.push(`rename ${id} ${name}`),
      addBox: () => calls.push('box'),
      addCylinder: () => calls.push('cyl'),
      duplicate: () => calls.push('dup'),
      remove: () => calls.push('del'),
      autoUv: () => calls.push('uv'),
    });
    expect(def.id).toBe('st-outliner');
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    const q = (sel: string) => host.querySelector<MockElement>(sel)!;
    for (const id of ['#st-add-box', '#st-add-cyl', '#st-dup-el', '#st-del-el', '#st-unwrap']) q(id).click();
    q('#st-outliner .ol-part[data-id="b"]').click();
    expect(q('#st-outliner .ol-part[data-id="b"]').className).toContain('sel'); // redrawn after the pick
    q('#st-outliner button[data-lock="a"]').click();
    q('#st-outliner [data-ol="meta"]').click();
    // Rename: double-click the name, type, Enter.
    q('#st-outliner [data-ol-rename="a"]').dispatchEvent({ type: 'dblclick', target: q('#st-outliner [data-ol-rename="a"]') });
    const inp = q('#st-outliner input.ol-rename');
    inp.value = 'Base';
    inp.dispatchEvent({ type: 'keydown', key: 'Enter', stopPropagation() {} });
    expect(calls).toEqual(['box', 'cyl', 'dup', 'del', 'uv', 'select b', 'lock a', 'props', 'rename a Base']);
    // Folding is the panel's own state.
    q('#st-outliner button[data-ol-toggle="geo"]').click();
    expect(host.querySelector('#st-outliner .ol-part')).toBeNull();
    inst.dispose();
    q('#st-add-box').click();
    expect(calls.filter((c) => c === 'box')).toHaveLength(1);
  });
});

describe('spacebox block panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('fills the form, sends edits, checks the name and shows the JSON on request', () => {
    const v: BlockPropsView = {
      blockId: 'crate', name: 'Crate', description: 'Holds things', types: ['cube', 'storage'], type: 'storage',
      typeHelp: 'Stores items', mass: 4, durability: 10, powerToDrill: 1, efficiency: 1, isTransparent: false,
      isPatch: false, recipe: 'iron_panels:2', errors: [],
    };
    const calls: string[] = [];
    const def = createBlockPropsPanel({
      view: () => v,
      json: () => ({ ID: v.blockId, Type: v.type }),
      renameId: (id) => { calls.push(`id ${id}`); if (id === 'taken') return 'Another block already uses the id "taken"'; v.blockId = id; return null; },
      setText: (f, val) => { calls.push(`${f} ${val}`); if (f === 'name') v.name = val; },
      setFlag: (f, on) => calls.push(`${f} ${on}`),
      setType: (t) => { calls.push(`type ${t}`); v.type = t; },
    });
    expect(def.id).toBe('st-blockdef');
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    const q = (sel: string) => host.querySelector<MockElement>(sel)!;
    expect(q('#st-blockid').value).toBe('crate');
    expect(q('#st-type').value).toBe('storage');
    expect(q('#st-name-cnt').textContent).toBe('5/20');
    q('#st-name').value = 'A very long crate name!';
    q('#st-name').dispatchEvent({ type: 'input' });
    expect(q('#st-name-cnt').textContent).toBe('23/20');
    q('#st-blockid').value = 'taken';
    q('#st-blockid').dispatchEvent({ type: 'input' });
    expect(q('#st-blockid').getAttribute('aria-invalid')).toBe('true');
    q('#st-transp').checked = true;
    q('#st-transp').dispatchEvent({ type: 'change' });
    q('#st-type').value = 'cube';
    q('#st-type').dispatchEvent({ type: 'change' });
    expect(calls).toEqual(['name A very long crate name!', 'id taken', 'isTransparent true', 'type cube']);
    expect(q('#st-raw-json').textContent).toBe(''); // the preview is drawn only when shown
    q('#st-raw-toggle').checked = true;
    q('#st-raw-toggle').dispatchEvent({ type: 'change' });
    expect(q('#st-form-fields').style.display).toBe('none');
    expect(q('#st-raw-json').textContent).toContain('cube');
    v.errors = ['Name is too long'];
    inst.onShow!();
    expect(q('#st-valid').textContent).toContain('Name is too long');
    inst.dispose();
    q('#st-mass').value = '9';
    q('#st-mass').dispatchEvent({ type: 'input' });
    expect(calls).toHaveLength(4);
  });
});

describe('transform panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('shows the part in pixels or blocks, edits it live and runs quick actions', () => {
    const el = createBoxElement({ name: 'Body', from: [-0.5, -0.5, -0.5], to: [0.5, 0, 0.5] });
    const project = { elements: [el] } as unknown as StudioProject;
    let part: typeof el | null = el;
    const calls: string[] = [];
    const def = createTransformPanel({
      part: () => part,
      project: () => project,
      grid: () => ({ steps: 16, snap: true }),
      undoPoint: () => calls.push('undo'),
      live: () => calls.push('live'),
      commit: () => calls.push('commit'),
      renamed: () => calls.push('renamed'),
    });
    expect(def.id).toBe('st-transform');
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    const all = (sel: string) => host.querySelectorAll<MockElement>(sel);
    const q = (sel: string) => host.querySelector<MockElement>(sel)!;
    expect([...all('input[data-grp="size"]')].map((i) => i.value)).toEqual(['16', '8', '16']);
    q('#st-units').value = 'block';
    q('#st-units').dispatchEvent({ type: 'change' });
    expect(all('input[data-grp="size"]')[1]!.value).toBe('0.5');
    // Typing a size: one undo step per visit to the field, a live redraw per keystroke.
    const sy = all('input[data-grp="size"]')[1]!;
    sy.dispatchEvent({ type: 'focus' });
    sy.value = '1';
    sy.dispatchEvent({ type: 'input' });
    sy.value = '0.75';
    sy.dispatchEvent({ type: 'input' });
    expect(calls).toEqual(['undo', 'live', 'live']);
    calls.length = 0;
    q('button[data-qact="floor-y"]').click();
    expect(calls).toEqual(['undo', 'commit']);
    part = null;
    inst.onShow!();
    expect(q('#st-el-props').textContent).toContain('Click any part');
    inst.dispose();
  });

  it('applies part actions as plain geometry', () => {
    const el = createBoxElement({ name: 'Body', from: [0, 0, 0], to: [0.25, 0.25, 0.25] });
    applyPartAction(el, 'center-xz', 16);
    applyPartAction(el, 'floor-y', 16);
    const b = getElementBounds(el);
    expect(b.center[0]).toBeCloseTo(0);
    expect(b.min[1]).toBeCloseTo(-0.5);
    applyPartAction(el, 'rot-90y', 16);
    expect(el.rotation[1]).toBe(90);
    applyPartAction(el, 'rot-zero', 16);
    expect(el.rotation).toEqual([0, 0, 0]);
  });
});

describe('textures panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('lists textures, guards deletes and assigns, and runs its actions', () => {
    const v: TexturesView = {
      rows: [
        { id: 'a', name: 'body.png', width: 32, height: 32, thumb: 'data:,', usedBy: 'Up, Down' },
        { id: 'b', name: 'spare.png', width: 16, height: 16, thumb: 'data:,', usedBy: '' },
      ],
      active: 'a', slotted: true, canAssign: false, canAssignAll: true,
    };
    const html = textureRowsHtml(v);
    expect(html).toMatch(/data-slot-del="a" disabled/); // in use
    expect(html).not.toMatch(/data-slot-del="b" disabled/);
    expect(html).toContain('unused');
    const calls: string[] = [];
    const def = createTexturesPanel({
      view: () => v,
      select: (id) => { calls.push(`select ${id}`); v.active = id; },
      remove: (id) => calls.push(`remove ${id}`),
      rename: (id, n) => calls.push(`rename ${id} ${n}`),
      add: () => calls.push('add'),
      importPng: (f) => calls.push(`import ${f.name}`),
      assign: () => calls.push('assign'),
      assignAll: () => calls.push('assignAll'),
    });
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    const q = (sel: string) => host.querySelector<MockElement>(sel)!;
    expect(host.id).toBe('st-tex-box');
    expect(q('#st-tex-assign').disabled).toBe(true);
    q('#st-tex-list .st-tex-row[data-slot="b"]').click();
    expect(q('#st-tex-list .st-tex-row[data-slot="b"]').className).toContain('sel');
    q('#st-tex-list button[data-slot-del="b"]').click();
    q('#st-tex-list button[data-slot-del="a"]').click(); // disabled: nothing happens
    q('#st-tex-add').click();
    q('#st-tex-assign-all').click();
    const span = q('#st-tex-list [data-slot-rename="b"]');
    span.dispatchEvent({ type: 'dblclick', target: span });
    const inp = q('#st-tex-list input.st-tex-rename');
    inp.value = 'lid.png';
    inp.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault() {}, stopPropagation() {} });
    expect(calls).toEqual(['select b', 'remove b', 'add', 'assignAll', 'rename b lid.png']);
    inst.dispose();
  });
});

describe('project blocks panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('filters, selects, removes and runs the file buttons', () => {
    const v: BlocksView = {
      rows: [
        { index: 0, name: 'Iron Crate', blockId: 'iron_crate', thumb: 'data:,', hasOff: true, hasEm: false },
        { index: 1, name: 'Lamp', blockId: 'lamp <x>', thumb: 'data:,', hasOff: false, hasEm: true },
      ],
      active: 0,
    };
    expect(blockRowsHtml(v, 'LAMP')).toContain('lamp &lt;x&gt;');
    expect(blockRowsHtml(v, 'lamp')).not.toContain('iron_crate');
    expect(blockRowsHtml({ rows: [v.rows[0]!], active: 0 }, '')).not.toContain('data-bdel');
    const calls: string[] = [];
    const def = createBlocksPanel({
      view: () => v,
      select: (i) => { calls.push(`select ${i}`); v.active = i; },
      remove: (i) => calls.push(`remove ${i}`),
      newBlock: () => calls.push('new'),
      importFile: () => calls.push('import'),
      exportObj: () => calls.push('obj'),
      exportBbmodel: () => calls.push('bb'),
    });
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    const q = (sel: string) => host.querySelector<MockElement>(sel)!;
    expect(q('#st-pack-badge').textContent).toBe('2');
    q('#st-block-filter').value = 'crate';
    q('#st-block-filter').dispatchEvent({ type: 'input' });
    expect(host.querySelectorAll('#st-blocks .st-brow').length).toBe(1);
    q('#st-block-filter').value = '';
    q('#st-block-filter').dispatchEvent({ type: 'input' });
    q('#st-blocks .st-brow[data-bidx="1"]').click();
    expect(q('#st-blocks .st-brow[data-bidx="1"]').className).toContain('sel');
    q('#st-blocks button[data-bdel="0"]').click();
    for (const a of ['new', 'import', 'obj', 'bb']) q(`button[data-blk-act="${a}"]`).click();
    expect(calls).toEqual(['select 1', 'remove 0', 'new', 'import', 'obj', 'bb']);
    inst.dispose();
  });
});

describe('command toolbar', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  function registry() {
    const reg = new CommandRegistry();
    let tool = 'pencil';
    const ran: string[] = [];
    reg.register([
      { id: 't.pencil', label: 'Pencil', icon: 'brush', shortcut: 'B', checked: () => tool === 'pencil', run: () => { tool = 'pencil'; ran.push('pencil'); } },
      { id: 't.eraser', label: 'Eraser', checked: () => tool === 'eraser', run: () => { tool = 'eraser'; ran.push('eraser'); } },
      { id: 't.off', label: 'Off', enabled: () => false, run: () => ran.push('off') },
      { id: 't.stamp', label: 'Stamp <b>', run: () => ran.push('stamp') },
    ]);
    return { reg, ran };
  }

  it('builds the row from command ids, drops unknown ids and stray separators, and puts the rest in More', () => {
    const { reg } = registry();
    const opts = { registry: reg, label: 'Tools', items: () => ['|', 't.pencil', 'nope', '|', '|', 't.eraser', '|', 't.off', 't.stamp', '|'], icon: (n: string) => `<svg data-i="${n}"></svg>` };
    const all = commandToolbarHtml(opts);
    expect(all.match(/cmd-tb-sep/g)).toHaveLength(2);
    expect(all).toContain('data-i="brush"'); // icon instead of the label
    expect(all).toContain('title="Pencil [B]"');
    expect(all).toMatch(/data-cmd="t.off"[^>]*disabled/);
    expect(all).toContain('Stamp &lt;b&gt;');
    expect(all).not.toContain('cmd-tb-more');
    const cut = commandToolbarHtml(opts, 2);
    expect(cut).toContain('cmd-tb-more');
    expect(cut.split('cmd-tb-menu')[1]).toContain('data-cmd="t.eraser"');
  });

  it('runs commands from the row and the menu and relights after a run', () => {
    const { reg, ran } = registry();
    const host = (globalThis as any).document.createElement('div') as MockElement;
    const tb = mountCommandToolbar(host as unknown as HTMLElement, { registry: reg, label: 'Tools', items: () => ['t.pencil', 't.eraser', 't.off'] });
    expect(host.getAttribute('role')).toBe('toolbar');
    host.querySelector<MockElement>('[data-cmd="t.eraser"]')!.click();
    host.querySelector<MockElement>('[data-cmd="t.off"]')!.click(); // disabled: not run
    expect(ran).toEqual(['eraser']);
    expect(host.querySelector<MockElement>('[data-cmd="t.eraser"]')!.className).toContain('on');
    expect(host.querySelector<MockElement>('[data-cmd="t.pencil"]')!.className).not.toContain('on');
    tb.dispose();
  });

  it('gives each mode its own toolbar of studio commands', () => {
    expect(textureToolbarFor('paint')).toContain('studio.draw.pencil');
    expect(textureToolbarFor('edit')).toContain('studio.uv.auto');
    expect(textureToolbarFor('edit')).not.toContain('studio.draw.pencil');
  });
});

describe('texture editor panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('builds its markup, wires it, refreshes when shown, and takes it all down on dispose', () => {
    const calls: string[] = [];
    const host = (globalThis as any).document.createElement('aside') as MockElement;
    const def = createTextureEditorPanel({
      html: () => '<div id="st-pane-uv"><canvas id="st-canvas"></canvas></div>',
      wire: (h) => {
        calls.push(`wire:${Boolean(h.querySelector('#st-canvas'))}`);
        return () => calls.push('unwire');
      },
      refresh: () => calls.push('refresh'),
    });
    expect(def.id).toBe('st-uv');
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    expect(host.querySelector('#st-pane-uv')).toBeTruthy();
    inst.onShow?.();
    inst.dispose();
    inst.dispose(); // twice is harmless
    expect(calls).toEqual(['wire:true', 'refresh', 'unwire']);
    expect(host.querySelector('#st-pane-uv')).toBeNull();
  });

  it('the 3D view is the same kind of panel, under its own id', () => {
    const host = (globalThis as any).document.createElement('div') as MockElement;
    let wired = 0;
    const def = createViewportPanel({ html: () => '<div id="st-vp-bar"></div>', wire: () => { wired++; return () => { wired--; }; }, refresh: () => {} });
    expect(def.id).toBe('st-viewport');
    const inst = mountPanel(def, host as unknown as HTMLElement)!;
    expect(host.querySelector('#st-vp-bar')).toBeTruthy();
    expect(wired).toBe(1);
    inst.dispose();
    expect(wired).toBe(0);
    expect(host.querySelector('#st-vp-bar')).toBeNull();
  });
});

describe('editor bindings stay inside their panel', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('bind the texture editor and the 3D view from their own host, with nothing in the workspace root', () => {
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    const store = new StudioStore();
    store.workspace.projects = [createPresetProject()];
    const ctx = createStudioContext(root, store, {
      onOpenModPack: () => {}, onAddToPalette: () => {}, onStatus: () => {}, onError: () => {}, onClose: () => {},
    });
    // The gizmo binding also listens to the 3D renderer's controls; stand-ins are enough here.
    const listenable = () => ({ addEventListener: () => {}, removeEventListener: () => {} });
    Object.assign(ctx, { transform: listenable(), orbit: listenable() });
    const texHost = doc.createElement('aside') as MockElement;
    texHost.innerHTML = textureEditorHtml({ sizeOptionsHtml: '<option value="32">32x32</option>', colorHex: '#e8a321' });
    const vpHost = doc.createElement('div') as MockElement;
    vpHost.innerHTML = viewportHtml({ snapOn: true, snapTitle: 'Snap', gridStepOptionsHtml: '', stickOn: false, swatchesHtml: '' });
    // Every lookup goes to the host: with an empty root a stray workspace-wide lookup would throw on null.
    expect(() => {
      bindUvAndTextureSlotEvents(ctx, texHost as unknown as ParentNode);
      bindTextureEditorEvents(ctx, texHost as unknown as ParentNode);
      bindViewportToolbarAndGizmos(ctx, vpHost as unknown as ParentNode);
      bindViewportPaintBar(ctx, vpHost as unknown as ParentNode);
    }).not.toThrow();
    expect(root.querySelector('#st-canvas')).toBeNull();
    ctx.colorPicker?.destroy();
  });
});

describe('brush size and opacity are shared tool state', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('shows a change made in one window in the other, each touching only its own controls', () => {
    const doc = (globalThis as any).document;
    const store = new StudioStore();
    store.workspace.projects = [createPresetProject()];
    const ctx = createStudioContext(doc.createElement('div'), store, {
      onOpenModPack: () => {}, onAddToPalette: () => {}, onStatus: () => {}, onError: () => {}, onClose: () => {},
    });
    // The Brush window follows the shared state on its own; the Paint 3D bar through syncBrushControls.
    const tex = doc.createElement('aside') as MockElement;
    const brush = createBrushPanel({
      state: ctx.state,
      setSize: (px) => setBrushSize(ctx, px),
      setOpacity: (op) => setActiveColor(ctx, ctx.colorHex, op),
      options: () => ({ strength: 0.25, shadeDir: 'lighten', fillShapes: false, symmetry: 'off', lockAlpha: false, clipToFace: false }),
      setOptions: () => {},
    }).mount(tex as unknown as HTMLElement);
    const vp = doc.createElement('div') as MockElement;
    vp.innerHTML = viewportHtml({ snapOn: true, snapTitle: 'Snap', gridStepOptionsHtml: '', stickOn: false, swatchesHtml: '' });
    const offs = [() => brush.dispose?.(), syncBrushControls(ctx, vp as unknown as ParentNode)];
    setActiveColor(ctx, ctx.colorHex, 0.5); // as the Paint 3D bar's 50% button does
    expect(ctx.state.tool.get().opacity).toBe(0.5);
    expect(tex.querySelector<MockElement>('#st-opacity-val')!.textContent).toBe('50%');
    expect(vp.querySelector<MockElement>('[data-qop="0.5"]')!.className).toContain('on');
    expect(vp.querySelector<MockElement>('[data-qop="1"]')!.className).not.toContain('on');
    setBrushSize(ctx, 3);
    expect((tex.querySelector('#st-brush-px') as unknown as { value: string }).value).toBe('3');
    expect(vp.querySelector<MockElement>('[data-qsize="3"]')!.className).toContain('on');
    for (const off of offs) off();
    setBrushSize(ctx, 5);
    expect(vp.querySelector<MockElement>('[data-qsize="3"]')!.className).toContain('on'); // no longer listening
  });
});

describe('Brush window', () => {
  let cleanup: () => void = () => {};
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('sets size, opacity and tool options, and shows only the options of the current tool', () => {
    const doc = (globalThis as any).document;
    const state = createStudioState();
    let opts: BrushOptions = { strength: 0.25, shadeDir: 'lighten', fillShapes: false, symmetry: 'off', lockAlpha: false, clipToFace: false };
    const host = doc.createElement('div') as MockElement;
    const inst = createBrushPanel({
      state,
      setSize: (px) => state.tool.set({ brushSize: px }),
      setOpacity: (op) => state.tool.set({ opacity: op }),
      options: () => opts,
      setOptions: (p) => { opts = { ...opts, ...p }; },
    }).mount(host as unknown as HTMLElement);
    const q = (sel: string) => host.querySelector<MockElement>(sel)!;

    q('[data-bsize="5"]').click();
    expect(state.tool.get().brushSize).toBe(5);
    expect(q('[data-bsize="5"]').getAttribute('aria-pressed')).toBe('true');
    (q('#st-opacity') as unknown as { value: string }).value = '40';
    q('#st-opacity').dispatchEvent({ type: 'input' });
    expect(state.tool.get().opacity).toBe(0.4);
    expect(q('#st-opacity-val').textContent).toBe('40%');

    // Strength and shading show for Shade only; filled shapes for Rectangle and Circle.
    state.tool.set({ drawTool: 'pencil' });
    expect(q('#st-strength-wrap').style.display).toBe('none');
    expect(q('#st-shape-fill-wrap').style.display).toBe('none');
    state.tool.set({ drawTool: 'shade' });
    expect(q('#st-strength-wrap').style.display).toBe('');
    expect(q('#st-shade-wrap').style.display).toBe('');
    q('[data-shade="darken"]').click();
    expect(opts.shadeDir).toBe('darken');
    state.tool.set({ drawTool: 'rect' });
    expect(q('#st-shape-fill-wrap').style.display).toBe('');

    (q('#st-sym-mode') as unknown as { value: string }).value = 'quad';
    q('#st-sym-mode').dispatchEvent({ type: 'change' });
    expect(opts.symmetry).toBe('quad');
    (q('#st-lock-alpha') as unknown as { checked: boolean }).checked = true;
    q('#st-lock-alpha').dispatchEvent({ type: 'change' });
    expect(opts.lockAlpha).toBe(true);

    inst.dispose?.();
    expect(host.children.length).toBe(0);
  });
});
