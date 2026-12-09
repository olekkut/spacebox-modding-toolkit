import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bridgeField, createSlice } from '../src/ui/state/slice';
import { bridgeStudioState, createStudioState } from '../src/ui/studio/studio-state';
import { createPalettePanel, normalizeHex } from '../src/ui/studio/panels/palette-panel';
import { createHistoryPanel, historyRowsHtml } from '../src/ui/studio/panels/history-panel';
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
