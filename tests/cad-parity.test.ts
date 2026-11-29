import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installMockDom } from './helpers/mock-dom';
import { StudioStore } from '../src/ui/studio-store';
import { createBlankWorkspace, createMechWorksDemoWorkspace } from '../src/core/studio-workspace';
import { Backstage, type BackstageCallbacks } from '../src/ui/components/backstage';
import {
  DockManager, clampFloatRect, dockPanel, floatPanel, snapTargetAt, tabPanel, type DockLayout,
} from '../src/ui/components/dock-manager';
import { PreferencesDialog, type PrefsValues } from '../src/ui/components/preferences-dialog';
import { DEFAULT_RIBBON_PREFS } from '../src/ui/components/ribbon';
import { DEFAULT_NAV_PREFS, NavBar } from '../src/ui/components/nav-bar';
import { DEFAULT_GRAPHICS_PREFS, GRAPHICS_PRESETS, graphicsPixelRatio, presetFor, withPreset } from '../src/ui/components/graphics-prefs';
import { defaultGameSetIconPng, corvetteIconPng } from '../src/core/sample-icons';
import { mechworksIconPng } from '../src/core/mechworks-icon';
import { APP_BRAND } from '../src/core/brand';

const named = (name: string, id = name.toLowerCase().replace(/\W+/g, '_')) => {
  const ws = createBlankWorkspace();
  ws.modName = name;
  ws.modId = id;
  return ws;
};

describe('document tabs (StudioStore sessions)', () => {
  it('keeps workspaces, dirty state and undo history apart per tab', () => {
    const store = new StudioStore();
    expect(store.hasActiveSession).toBe(false);
    expect(store.sessions.length).toBe(1);
    store.replaceWorkspace(named('Alpha'));
    expect(store.hasActiveSession).toBe(true);
    const a = store.activeSessionId;
    store.pushUndo();
    store.markDirty('Blocks/a.json');
    expect(store.canUndo('studio')).toBe(true);

    const b = store.createNewSessionTab({ workspace: createMechWorksDemoWorkspace() });
    expect(store.sessions.map((t) => t.id)).toEqual([a, b]);
    expect(store.activeSessionId).toBe(b);
    expect(store.workspace.modName).not.toBe('Alpha');
    expect(store.dirty).toBe(false);
    expect(store.canUndo('studio')).toBe(false);

    store.switchSessionTab(a);
    expect(store.workspace.modName).toBe('Alpha');
    expect(store.dirty).toBe(true);
    expect(store.getDirtyFiles()).toEqual(['Blocks/a.json']);
    expect(store.canUndo('studio')).toBe(true);
    const tabB = store.sessions.find((t) => t.id === b)!;
    expect(store.sessionDirty(tabB)).toBe(false);
    expect(store.sessionTitle(store.sessions[0]!)).toBe('Alpha');
  });

  it('opens Start-screen loads in a new tab, or switches to the tab that already has that mod', () => {
    const store = new StudioStore();
    store.replaceWorkspace(named('Alpha'));
    store.openNextInNewTab = true;
    store.replaceWorkspace(named('Beta'));
    expect(store.sessions.length).toBe(2);
    expect(store.workspace.modName).toBe('Beta');
    store.openNextInNewTab = true;
    store.replaceWorkspace(named('Alpha'));
    expect(store.sessions.length).toBe(2);
    expect(store.workspace.modName).toBe('Alpha');
    expect(store.openNextInNewTab).toBe(false);
    // Without the flag a load replaces the current tab.
    store.replaceWorkspace(named('Gamma'));
    expect(store.sessions.length).toBe(2);
    expect(store.sessions.map((t) => store.sessionTitle(t)).sort()).toEqual(['Beta', 'Gamma']);
  });

  it('closing tabs activates a neighbour; closing the last one ends the session', () => {
    const store = new StudioStore();
    store.replaceWorkspace(named('Alpha'));
    const a = store.activeSessionId;
    const b = store.createNewSessionTab({ title: 'Starter Corvette Mk1', workspaceTab: 'ships' });
    expect(store.sessionTitle(store.sessions[1]!)).toBe('Starter Corvette Mk1');
    expect(store.activeWorkspaceTab).toBe('ships');
    store.closeSessionTab(b);
    expect(store.activeSessionId).toBe(a);
    expect(store.workspace.modName).toBe('Alpha');
    store.closeSessionTab(a);
    expect(store.hasActiveSession).toBe(false);
    expect(store.sessions.length).toBe(1);
  });
});

describe('Start screen (backstage)', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const callbacks = (hasSession: boolean, icons: Record<string, string> = {}): BackstageCallbacks => ({
    projectName: () => "olekkut's MechWorks",
    hasSession: () => hasSession,
    sampleIcons: () => icons,
    onNew: () => {}, onSave: () => {}, onSaveAs: () => {}, onExport: () => {}, onModProperties: () => {},
    onSample: () => {}, onRecent: () => {}, listRecover: async () => [], onRestore: () => {}, onDownload: () => {}, onDelete: () => {},
    getUiScale: () => 1, setUiScale: () => {}, getAutosave: () => true, setAutosave: () => {}, getShowStart: () => true, setShowStart: () => {},
    shortcuts: () => [],
  });

  it('hides Back and disables Save / Export until a project is open', async () => {
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    const bs = new Backstage(root, callbacks(false));
    await bs.open('start');
    const back = root.querySelector('#bs-back-btn');
    expect(back).toBeTruthy();
    expect(String(back.attributes.style ?? '')).toContain('display:none');
    expect(root.querySelector('#bs-rail-save').disabled).toBe(true);
    expect(root.querySelector('#bs-rail-export').disabled).toBe(true);
    expect(root.querySelector('#bs-rail-props').disabled).toBe(true);
    expect(root.querySelector('#bs-rail-preferences').disabled).toBe(false);

    const root2 = doc.createElement('div');
    const bs2 = new Backstage(root2, callbacks(true));
    await bs2.open('start');
    expect(String(root2.querySelector('#bs-back-btn').attributes.style ?? '')).not.toContain('display:none');
    expect(root2.querySelector('#bs-back-btn').textContent).toContain("olekkut's MechWorks");
    expect(root2.querySelector('#bs-rail-save').disabled).toBe(false);
  });

  it('shows real PNG icons on the sample cards', async () => {
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    const bs = new Backstage(root, callbacks(true, { mechworks: 'data:image/png;base64,AAAA', corvette: 'blob:corvette' }));
    await bs.open('start');
    const imgs = root.querySelectorAll('.bs-samples img');
    expect(imgs.length).toBe(2);
    expect(imgs[0].attributes.src).toBe('data:image/png;base64,AAAA');
    expect(String(imgs[0].attributes.style)).toContain('image-rendering:pixelated');
    // Samples without an icon keep the vector picture.
    expect(root.querySelectorAll('.bs-samples svg').length).toBeGreaterThan(0);
  });

  it('builds PNG icons for the samples without an icon.png', () => {
    for (const png of [defaultGameSetIconPng(), corvetteIconPng(), mechworksIconPng()]) {
      expect(Array.from(png.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
      expect(png.length).toBeGreaterThan(100);
    }
  });
});

describe('dock layout state', () => {
  it('floats, docks and tabs panels', () => {
    let l: DockLayout = {};
    l = floatPanel(l, 'outliner', { x: 40, y: 30, w: 260, h: 300 });
    expect(l.outliner).toMatchObject({ mode: 'floating', rect: { x: 40, y: 30, w: 260, h: 300 } });
    l = dockPanel(l, 'outliner', 'left');
    expect(l.outliner).toMatchObject({ mode: 'docked', zone: 'left' });
    expect(l.outliner!.rect).toBeUndefined();
    l = tabPanel(l, 'textures', 'outliner');
    expect(l.textures).toMatchObject({ mode: 'docked', tabWith: 'outliner' });
    // Tabbing onto a tabbed panel joins the same set.
    l = tabPanel(l, 'transform', 'textures');
    expect(l.transform!.tabWith).toBe('outliner');
    // Floating the set's root releases the others.
    l = floatPanel(l, 'outliner', { x: 0, y: 0, w: 200, h: 200 });
    expect(l.textures!.tabWith).toBeUndefined();
    expect(l.transform!.order).toBeGreaterThan(l.textures!.order);
  });

  it('finds snap zones near the stage edges and tab targets over headers', () => {
    const stage = { x: 0, y: 0, w: 1000, h: 600 };
    const headers = [{ id: 'outliner', rect: { x: 700, y: 100, w: 280, h: 22 } }];
    expect(snapTargetAt(stage, 20, 300, headers)).toEqual({ zone: 'left' });
    expect(snapTargetAt(stage, 980, 300, headers)).toEqual({ zone: 'right' });
    expect(snapTargetAt(stage, 500, 590, headers)).toEqual({ zone: 'bottom' });
    expect(snapTargetAt(stage, 750, 110, headers)).toEqual({ tab: 'outliner' });
    expect(snapTargetAt(stage, 750, 110, headers, 56, 'outliner')).toBeNull();
    expect(snapTargetAt(stage, 500, 300, headers)).toBeNull();
    expect(clampFloatRect({ x: -50, y: 900, w: 5000, h: 10 }, 1000, 600)).toEqual({ x: 0, y: 574, w: 1000, h: 120 });
    expect(clampFloatRect({ x: 950, y: 10, w: 300, h: 200 }, 1000, 600)).toEqual({ x: 700, y: 10, w: 300, h: 200 });
  });
});

describe('DockManager', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const setup = () => {
    const doc = (globalThis as any).document;
    const stage = doc.createElement('div');
    stage.innerHTML = `
      <aside id="left"><div class="box" id="bx-a"><div class="st-rowhead"><h2>Blocks</h2></div></div><div id="list-a"></div></aside>
      <aside id="right"><div class="box" id="bx-b"><div class="st-rowhead"><h2>Outliner</h2></div></div><div class="box" id="bx-c"><h2>Transform</h2></div></aside>
      <div id="bottom"></div>`;
    const q = (s: string): any => stage.querySelector(s);
    const dm: any = new DockManager(stage, `test-${Math.random()}`, { left: q('#left'), right: q('#right'), bottom: q('#bottom') });
    dm.register('a', 'Blocks', [q('#bx-a'), q('#list-a')]);
    dm.register('b', 'Outliner', [q('#bx-b')]);
    dm.register('c', 'Transform', [q('#bx-c')]);
    return { stage, dm, q };
  };

  it('wraps panels in a window with one titlebar (grip, title, float, collapse, menu) in place', () => {
    const { dm, q } = setup();
    const a = dm.panel('a');
    expect(a.parentElement).toBe(q('#left'));
    const bar = a.children[0];
    expect(bar.classList.contains('dock-titlebar')).toBe(true);
    expect(bar.querySelector('.dock-title').textContent).toBe('Blocks');
    expect(bar.querySelector('.dock-grip')).toBeTruthy();
    expect(bar.querySelector('.dock-float')).toBeTruthy();
    expect(bar.querySelector('.dock-chev')).toBeTruthy();
    expect(bar.querySelector('.dock-more')).toBeTruthy();
    // The content keeps its nodes; their own h2 is marked so the titlebar is the only title.
    const body = a.children[1];
    expect(body.classList.contains('dock-body')).toBe(true);
    expect(body.children.length).toBe(2);
    expect(q('#bx-a h2').classList.contains('dock-title-src')).toBe(true);
  });

  it('floats (detaching from the column), moves and resizes with clamping, docks and resets', () => {
    const { stage, dm, q } = setup();
    dm.float('b', { x: 50, y: 40, w: 260, h: 220 });
    const b = dm.panel('b');
    expect(b.parentElement).toBe(stage);
    expect(b.classList.contains('dock-floating')).toBe(true);
    expect(b.style.left).toBe('50px');
    expect(Number(b.style.zIndex)).toBeGreaterThanOrEqual(500);
    expect(b.querySelectorAll('.dock-rz').length).toBe(8);
    expect(dm.state.b.mode).toBe('floating');
    expect(b.querySelector('.dock-float').title).toBe('Dock window');

    // The titlebar never leaves the viewport; resizing keeps the minimum size and the opposite edge.
    dm.moveFloat('b', -400, -300);
    expect(dm.state.b.rect).toMatchObject({ x: 0, y: 0 });
    dm.moveFloat('b', 99999, 99999);
    expect(dm.state.b.rect.x + dm.state.b.rect.w).toBeLessThanOrEqual(1280);
    expect(dm.state.b.rect.y).toBeLessThanOrEqual(800 - 26);
    dm.moveFloat('b', 100, 100);
    dm.resizeFloat('b', 'se', 40, 30);
    expect(dm.state.b.rect).toEqual({ x: 100, y: 100, w: 300, h: 250 });
    dm.resizeFloat('b', 'nw', 500, 500);
    expect(dm.state.b.rect).toEqual({ x: 200, y: 230, w: 200, h: 120 });

    dm.dock('b', 'bottom');
    expect(b.parentElement).toBe(q('#bottom'));
    expect(b.classList.contains('dock-floating')).toBe(false);
    expect(b.querySelectorAll('.dock-rz').length).toBe(0);
    expect(b.querySelector('.dock-split')).toBeTruthy();

    dm.tab('c', 'a');
    const set = dm.panel('a').parentElement;
    expect(set.classList.contains('dock-tabset')).toBe(true);
    expect(dm.panel('c').parentElement).toBe(set);
    expect(dm.panel('a').classList.contains('dock-tab-hidden')).toBe(true);
    // A tab set has one titlebar with the tabs in it.
    expect(set.children[0].classList.contains('dock-titlebar')).toBe(true);
    expect(set.querySelectorAll('.dock-tab').length).toBe(2);

    dm.float('a');
    dm.resetLayout();
    expect(dm.panel('a').parentElement).toBe(q('#left'));
    expect(dm.panel('a').classList.contains('dock-floating')).toBe(false);
    expect(dm.panel('b').parentElement).toBe(q('#right'));
    expect(dm.panel('c').parentElement).toBe(q('#right'));
    expect(stage.querySelector('.dock-tabset')).toBeNull();
    expect(dm.state).toEqual({});
  });

  it('marks a column empty while its only window floats, so the viewport takes the space', () => {
    const doc = (globalThis as any).document;
    const stage = doc.createElement('div');
    stage.innerHTML = '<div class="grid"><aside id="l"><div class="box" id="x"><h2>X</h2></div></aside><aside id="r"></aside></div>';
    const q = (s: string): any => stage.querySelector(s);
    const dm: any = new DockManager(stage, `test-${Math.random()}`, { left: q('#l'), right: q('#r') }, { columns: { c1: q('#l') } });
    dm.register('x', 'X', [q('#x')]);
    expect(q('#l').classList.contains('dock-zone-empty')).toBe(false);
    q('.dock-float').click();
    expect(dm.isFloating('x')).toBe(true);
    expect(q('#l').classList.contains('dock-zone-empty')).toBe(true);
    expect(q('.grid').classList.contains('dock-empty-c1')).toBe(true);
    // The Dock button of a floating window re-docks it where it came from.
    dm.panel('x').querySelector('.dock-float').click();
    expect(dm.panel('x').parentElement).toBe(q('#l'));
    expect(q('#l').classList.contains('dock-zone-empty')).toBe(false);
    expect(q('.grid').classList.contains('dock-empty-c1')).toBe(false);
  });

  it('collapses to the titlebar and restores the exact size', () => {
    const { dm } = setup();
    const b = dm.panel('b');
    b.style.flex = '0 0 240px';
    b.querySelector('.dock-chev').click();
    expect(b.classList.contains('dock-collapsed')).toBe(true);
    expect(b.querySelector('.box').classList.contains('collapsed')).toBe(true);
    b.querySelector('.dock-chev').click();
    expect(b.classList.contains('dock-collapsed')).toBe(false);
    expect(b.style.flex).toBe('0 0 240px');
  });

  it('window menu: Float window, Dock Left, Dock Right, Reset position & size, Close panel', () => {
    const { dm, stage, q } = setup();
    dm.panel('b').querySelector('.dock-more').click();
    const acts = Array.from(stage.querySelectorAll('.dock-menu [data-dock-act]')).map((b: any) => String(b.textContent).replace('&amp;', '&'));
    expect(acts).toEqual(['Float window', 'Dock Left', 'Dock Right', 'Reset position & size', 'Close panel', 'Reset window layout']);
    stage.querySelector('[data-dock-act="float"]').click();
    expect(dm.isFloating('b')).toBe(true);
    dm.panel('b').querySelector('.dock-more').click();
    expect(stage.querySelector('[data-dock-act="float"]').textContent).toBe('Dock window');
    stage.querySelector('[data-dock-act="dock-left"]').click();
    expect(dm.panel('b').parentElement).toBe(q('#left'));
    expect(dm.isFloating('b')).toBe(false);
  });

  it('closes, focuses, reorders tabs and restores default tabs on reset', () => {
    const { dm, q } = setup();
    dm.setDefaultTab('c', 'b');
    const set = dm.panel('b').parentElement;
    expect(set.classList.contains('dock-tabset')).toBe(true);
    expect(dm.panel('c').classList.contains('dock-tab-hidden')).toBe(true); // target stays the visible tab
    dm.focus('c');
    expect(dm.panel('c').classList.contains('dock-tab-hidden')).toBe(false);
    const order = () => Array.from(set.children).filter((c: any) => c.classList.contains('dock-panel')).map((c: any) => c.dataset.dockId);
    expect(order()).toEqual(['b', 'c']);
    dm.moveTab('c', 'left');
    expect(order()).toEqual(['c', 'b']);
    dm.moveTab('c', 'right');
    expect(order()).toEqual(['b', 'c']);
    dm.close('a');
    expect(dm.panel('a').classList.contains('dock-closed')).toBe(true);
    expect(dm.state.a.closed).toBe(true);
    dm.toggleCollapsed('b');
    dm.resetLayout();
    expect(dm.panel('a').classList.contains('dock-closed')).toBe(false);
    expect(dm.panel('a').parentElement).toBe(q('#left'));
    expect(dm.panel('b').classList.contains('dock-collapsed')).toBe(false);
    expect(dm.panel('c').parentElement.classList.contains('dock-tabset')).toBe(true);
    // Outside a tab set, "Move tab to left" docks the panel on the left.
    dm.moveTab('a', 'right');
    expect(dm.panel('a').parentElement).toBe(q('#right'));
  });
});

describe('graphics preferences', () => {
  it('presets set curved-surface, anti-aliasing and supersampling values', () => {
    const perf = withPreset(DEFAULT_GRAPHICS_PREFS, 'performance');
    expect(perf).toEqual({ preset: 'performance', ...GRAPHICS_PRESETS.performance });
    expect(presetFor(GRAPHICS_PRESETS.quality)).toBe('quality');
    expect(presetFor({ cylinderSegments: 16, antialias: 2, supersampling: 1 })).toBe('custom');
    expect(withPreset(perf, 'custom')).toEqual({ ...perf, preset: 'custom' });
    expect(graphicsPixelRatio({ ...DEFAULT_GRAPHICS_PREFS, supersampling: 2 })).toBeCloseTo(graphicsPixelRatio({ ...DEFAULT_GRAPHICS_PREFS, supersampling: 1 }) * 2);
  });

  it('brand constant names the toolkit', () => {
    expect(APP_BRAND).toMatchObject({ name: 'Modding Toolkit for Spacebox', shortName: 'Modding Toolkit', subtitle: 'for Spacebox', version: 'Epoch 0 (Alpha)' });
    expect(APP_BRAND.repoUrl).toMatch(/^https:\/\/github\.com\//);
  });
});

describe('Preferences dialog and navigation bar', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const values = (): PrefsValues => ({
    ribbon: { ...DEFAULT_RIBBON_PREFS, hiddenGroups: [], hiddenButtons: [] },
    nav: { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() },
    graphics: { ...DEFAULT_GRAPHICS_PREFS },
    uiScale: 1, autosave: true, showStart: true, sync: true,
  });

  it('edits a draft and applies it only on Apply / OK', () => {
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    const applied: PrefsValues[] = [];
    const dlg = new PreferencesDialog(root, { get: values, apply: (v) => applied.push(v), shortcuts: () => [['Ctrl+S', 'Save']], onResetLayout: () => {} });
    dlg.open('layout');
    expect(root.querySelector('#prefs-dialog')).toBeTruthy();
    const seg = (path: string, v: string) => Array.from(root.querySelectorAll(`[data-pf-seg="${path}"]`)).find((b: any) => b.dataset.v === v) as any;
    seg('ribbon.size', 'compact').click();
    seg('nav.idle', 'hover').click();
    const tabsOnly = root.querySelector('[data-pf-check="ribbon.tabsOnly"]');
    tabsOnly.checked = true;
    tabsOnly.dispatchEvent({ type: 'change', bubbles: true });
    const cluster = root.querySelector('[data-pf-group="studio:Layer"]');
    cluster.checked = false;
    cluster.dispatchEvent({ type: 'change', bubbles: true });
    root.querySelector('[data-pf-slot-remove="0"]').click();
    root.querySelector('[data-pf-slot-add="fit"]').click();
    expect(applied.length).toBe(0);
    root.querySelector('[data-pf="apply"]').click();
    const v = applied[0]!;
    expect(v.ribbon.size).toBe('compact');
    expect(v.ribbon.tabsOnly).toBe(true);
    expect(v.ribbon.hiddenGroups).toEqual(['studio:Layer']);
    expect(v.nav.idle).toBe('hover');
    expect(v.nav.slots.at(-1)).toBe('fit');
    expect(v.nav.slots[0]).not.toBe('fit');

    root.querySelector('[data-pf="defaults"]').click();
    root.querySelector('[data-pf="ok"]').click();
    expect(applied[1]!.ribbon.size).toBe(DEFAULT_RIBBON_PREFS.size);
    expect(dlg.isOpen).toBe(false);
  });

  it('filters settings across pages', () => {
    const doc = (globalThis as any).document;
    const root = doc.createElement('div');
    const dlg = new PreferencesDialog(root, { get: values, apply: () => {}, shortcuts: () => [], onResetLayout: () => {} });
    dlg.open('general');
    const search = root.querySelector('#prefs-search');
    search.value = 'navigation bar';
    search.dispatchEvent({ type: 'input', bubbles: true });
    expect(root.querySelector('[data-pf-check="nav.show"]')).toBeTruthy();
    expect(root.querySelector('[data-pf-check="showStart"]')).toBeNull();
  });

  it('navigation bar proxies viewport controls and follows its slots', () => {
    const doc = (globalThis as any).document;
    const page = doc.createElement('div');
    page.innerHTML = '<div id="st-cam-btns"><button data-cam="front">Front</button></div><button id="st-wire-vis" class="on">W</button>';
    const host = doc.createElement('div');
    let front = 0;
    page.querySelector('button[data-cam="front"]').addEventListener('click', () => front++);
    const nav = new NavBar(host, 'studio', { ...DEFAULT_NAV_PREFS, slots: ['front', 'sep', 'wire', 'spin'] }, { querySelector: (s: string) => page.querySelector(s), createElement: (t: string) => doc.createElement(t) } as any);
    expect(host.querySelectorAll('button[data-nav]').length).toBe(3);
    expect(host.querySelector('[data-nav="wire"]').classList.contains('on')).toBe(true);
    expect(host.querySelector('[data-nav="spin"]').hidden).toBe(true);
    host.querySelector('[data-nav="front"]').click();
    expect(front).toBe(1);
    nav.setPrefs({ ...DEFAULT_NAV_PREFS, slots: ['wire'], idle: 'fade' });
    expect(host.querySelectorAll('button[data-nav]').length).toBe(1);
    expect(nav.el.dataset.idle).toBe('fade');
  });
});
