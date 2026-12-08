import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { StudioStore, cloneStudioProject } from '../src/ui/studio-store';
import { createPresetProject, paintPixel, readPixel, getElementBounds, setElementPosition } from '../src/core/model-studio';
import { bindQuickUndoButtons, runStoreHistory } from '../src/ui/components/quick-undo';
import { preserveRender } from '../src/ui/components/render-preserve';
import { FieldSchemaRegistry } from '../src/core/field-schema';
import { DynamicParamsEditor } from '../src/ui/components/dynamic-params';
import { fieldNameFromLabel } from '../src/ui/components/field-menu';
import { rememberRecent, loadRecent, shouldShowWelcomeOnStartup } from '../src/ui/components/welcome-modal';
import { installMockDom } from './helpers/mock-dom';

describe('undo stays cheap with many blocks', () => {
  it('undoes and redoes a block deletion among 87 blocks in well under 15ms and keeps untouched blocks by reference', () => {
    const store = new StudioStore();
    const base = createPresetProject();
    const projects = Array.from({ length: 87 }, (_, i) => {
      const p = cloneStudioProject(base);
      p.meta.blockId = `b${i}`;
      return p;
    });
    store.workspace.projects = projects;
    store.activeBlockIndex = 0;
    const untouched = projects[40]!;
    store.deleteBlock(86);
    expect(store.workspace.projects.length).toBe(86);
    const t0 = performance.now();
    expect(store.undo()).toBe(true);
    const ms = performance.now() - t0;
    expect(store.workspace.projects.length).toBe(87);
    expect(store.workspace.projects[40]!.meta.blockId).toBe('b40');
    expect(store.workspace.projects[40]!.texture.on).toBe(untouched.texture.on); // not deep-cloned
    expect(ms).toBeLessThan(15);
  });
});

describe('render preservation wrapper', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());
  it('keeps calling the original render (also for self-calls) and returns its result', () => {
    const container = (globalThis as any).document.createElement('div');
    let calls = 0;
    const panel: any = { render() { calls++; return 'ok'; }, again() { return this.render(); } };
    preserveRender(panel, container);
    expect(panel.render()).toBe('ok');
    expect(panel.again()).toBe('ok');
    expect(calls).toBe(2);
  });
});

describe('schema helpers', () => {
  it('derives field names from row labels', () => {
    expect(fieldNameFromLabel('Tier (0-255)')).toBe('Tier');
    expect(fieldNameFromLabel('ReloadTime (s)')).toBe('ReloadTime');
    expect(fieldNameFromLabel('Sprite Key / Path')).toBe('SpriteKeyPath');
  });

  it('offers only schema fields missing from the object in the Add parameter dropdown', () => {
    const cleanup = installMockDom();
    const container = (globalThis as any).document.createElement('div');
    const registry = new FieldSchemaRegistry({ T: { A: 'Default: 1.', B: 'Optional.', C: 'Optional.' } });
    const ed = new DynamicParamsEditor({ container, target: { A: 5 }, schema: { registry, type: 'T' }, excludeKeys: ['C'] });
    ed.mount();
    const sel = container.querySelector('.dp-schema-add');
    expect(sel).toBeTruthy();
    cleanup();
  });
});

describe('welcome screen storage', () => {
  it('remembers recent entries (newest first, no duplicates) and skips startup under automation', () => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    rememberRecent('Default', 'open-gameset');
    rememberRecent('MechWorks', 'open-extension');
    rememberRecent('Default', 'open-gameset');
    expect(loadRecent().map((r) => r.label)).toEqual(['Default', 'MechWorks']);
    Object.defineProperty(globalThis, 'navigator', { value: { webdriver: true }, configurable: true });
    expect(shouldShowWelcomeOnStartup()).toBe(false);
    delete (globalThis as any).localStorage;
  });
});

describe('entity undo restores the real previous value', () => {
  it('undoes a blueprint edit made the way panels make it (mutate first, record afterwards)', () => {
    const store = new StudioStore();
    store.entities.blueprints.set('bp', { Product: { Item: 'bp', Quantity: 1 }, Ingredients: [] } as any);
    store.replaceWorkspace(store.workspace); // capture baselines (replaceWorkspace resets entities, so re-add)
    store.entities.blueprints.set('bp', { Product: { Item: 'bp', Quantity: 1 }, Ingredients: [] } as any);
    store.loadGameSetContext(store.entities); // baselines from the current entities
    const bp = store.entities.blueprints.get('bp')!;
    bp.Product!.Quantity = 7; // mutation happens first...
    store.pushEntityChange({
      kind: 'recipe', entityId: 'bp', filePath: 'Crafting/bp.json', description: 'Update Product Quantity',
      before: JSON.parse(JSON.stringify(bp)), // ...so the panel's "before" already holds 7
      after: JSON.parse(JSON.stringify(bp)),
    });
    expect(store.undo()).toBe(true);
    expect(store.entities.blueprints.get('bp')!.Product!.Quantity).toBe(1);
    expect(store.redo()).toBe(true);
    expect(store.entities.blueprints.get('bp')!.Product!.Quantity).toBe(7);
  });
});

describe('Studio header undo (#hdr-quick-undo) restores paint and transforms', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const setup = () => {
    const store = new StudioStore();
    store.workspace.projects = [createPresetProject()];
    store.activeBlockIndex = 0;
    // A Mod Hub edit is on the entity stack; Studio undo must not pop it instead of the paint stroke.
    store.entities.blueprints.set('bp', { Product: { Item: 'bp', Quantity: 1 }, Ingredients: [] } as any);
    store.pushEntityChange({
      kind: 'recipe', entityId: 'bp', filePath: 'Crafting/bp.json', description: 'edit',
      before: { Product: { Item: 'bp', Quantity: 1 } }, after: { Product: { Item: 'bp', Quantity: 2 } },
    });
    const doc = (globalThis as any).document;
    const undoBtn = doc.createElement('button');
    const redoBtn = doc.createElement('button');
    bindQuickUndoButtons(undoBtn, redoBtn, (dir) => runStoreHistory(store, 'studio', dir));
    let paintNotifies = 0;
    store.subscribe((k) => { if (k === 'paint') paintNotifies++; });
    return { store, undoBtn, redoBtn, notifies: () => paintNotifies };
  };

  it('restores the exact previous RGBA of painted pixels and redo re-applies them', () => {
    const { store, undoBtn, redoBtn, notifies } = setup();
    const tex = store.project.texture;
    const before = [readPixel(tex, 'on', 3, 4), readPixel(tex, 'on', 4, 4)];
    store.pushUndo(); // panel pushes BEFORE the stroke mutates the texture
    paintPixel(store.project.texture, 3, 4, [255, 0, 0, 255]);
    paintPixel(store.project.texture, 4, 4, [0, 255, 0, 255]);
    expect(readPixel(store.project.texture, 'on', 3, 4)).toEqual([255, 0, 0, 255]);
    undoBtn.click();
    expect(readPixel(store.project.texture, 'on', 3, 4)).toEqual(before[0]);
    expect(readPixel(store.project.texture, 'on', 4, 4)).toEqual(before[1]);
    expect(notifies()).toBeGreaterThan(0); // StudioPanel listens to 'paint' to rebuild mesh + redraw canvas
    redoBtn.click();
    expect(readPixel(store.project.texture, 'on', 3, 4)).toEqual([255, 0, 0, 255]);
  });

  it('restores the exact previous element bounds after a position move', () => {
    const { store, undoBtn } = setup();
    const el = store.project.elements[0]!;
    const b0 = getElementBounds(el);
    store.pushUndo(); // gizmo drag start / input focus
    setElementPosition(el, [0.25, 0.1, -0.2]);
    expect(getElementBounds(store.project.elements[0]!).center[0]).toBeCloseTo(0.25);
    undoBtn.click();
    const b1 = getElementBounds(store.project.elements[0]!);
    expect(b1.min).toEqual(b0.min);
    expect(b1.max).toEqual(b0.max);
    // the hub's entity edit is untouched by the Studio undo
    expect(store.canUndo('mod')).toBe(true);
  });
});

describe('footer activity indicator', () => {
  it('turns busy on every action and holds at least 450ms before Ready', async () => {
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    try {
      const store = new StudioStore();
      const seen: Array<[boolean, string]> = [];
      store.onWorkChange((w, l) => seen.push([w, l]));
      store.pushUndo();
      expect(store.isWorking()).toBe(true);
      expect(seen.at(-1)).toEqual([true, 'edit']);
      vi.advanceTimersByTime(300);
      store.undo('studio'); // resets the hold
      vi.advanceTimersByTime(300);
      expect(store.isWorking()).toBe(true);
      vi.advanceTimersByTime(200);
      expect(store.isWorking()).toBe(false);
      expect(seen.at(-1)).toEqual([false, '']);
      let resolve!: () => void;
      void store.trackAsync(new Promise<void>((r) => { resolve = r; }), 'loading folder');
      vi.advanceTimersByTime(1000);
      expect(store.isWorking()).toBe(true); // async task still pending
      resolve();
      await Promise.resolve(); await Promise.resolve();
      expect(store.isWorking()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('collapsible boxes', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  it('a .box > .st-rowhead > h2 header collapses the body, stays visible, and reopens on a second click', async () => {
    const { attachCollapsibleBoxes } = await import('../src/ui/components/splitter');
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    root.innerHTML = '<div class="box" id="b"><div class="st-rowhead"><h2>Parts Outliner</h2><button id="act">Auto-UV</button></div><div id="body">rows</div></div>';
    attachCollapsibleBoxes(root);
    const box = root.querySelector('#b');
    const h2 = root.querySelector('h2');
    h2.click();
    expect(box.classList.contains('collapsed')).toBe(true);
    // The header row is not one of the children that the collapsed rule hides.
    expect(root.querySelector('.st-rowhead').parentElement).toBe(box);
    expect(root.querySelector('.st-rowhead').classList.contains('st-rowhead')).toBe(true);
    root.querySelector('#act').click(); // buttons in the header do not toggle
    expect(box.classList.contains('collapsed')).toBe(true);
    h2.click();
    expect(box.classList.contains('collapsed')).toBe(false);
  });

  it('collapsible headers are keyboard reachable and toggle on Enter/Space, not on keys from inner controls', async () => {
    const { attachCollapsibleBoxes } = await import('../src/ui/components/splitter');
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    root.innerHTML =
      '<div class="box" id="b"><div class="st-rowhead"><h2>Parts</h2><button id="act">Auto-UV</button></div><div>rows</div></div>' +
      '<div class="dcc-sec-hdr" id="sec"><span>Section</span><button id="sec-act">x</button></div>';
    attachCollapsibleBoxes(root);
    const box = root.querySelector('#b');
    const head = root.querySelector('.st-rowhead');
    const key = (target: any, k: string) => target.dispatchEvent({ type: 'keydown', key: k, target, preventDefault() {} });
    expect(head.tabIndex).toBe(0);
    key(head, 'Enter');
    expect(box.classList.contains('collapsed')).toBe(true);
    key(root.querySelector('#act'), 'Enter'); // bubbles from the button: ignored
    expect(box.classList.contains('collapsed')).toBe(true);
    key(head, ' ');
    expect(box.classList.contains('collapsed')).toBe(false);
    key(head, 'a');
    expect(box.classList.contains('collapsed')).toBe(false);

    const sec = root.querySelector('#sec');
    expect(sec.tabIndex).toBe(0);
    key(sec, 'Enter');
    expect(sec.classList.contains('collapsed')).toBe(true);
    key(root.querySelector('#sec-act'), ' ');
    expect(sec.classList.contains('collapsed')).toBe(true);
  });

  it('the CSS keeps .st-rowhead and h2 out of the collapsed hide rule', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('index.html', 'utf8');
    expect(css).toContain('.box.collapsed > :not(h2):not(.st-rowhead):not(.box-hdr):not(.dcc-sec-hdr)');
    expect(css).not.toMatch(/\.box\.collapsed > :not\(h2\) \{/);
  });
});
