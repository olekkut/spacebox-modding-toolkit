import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installMockDom } from './helpers/mock-dom';
import { DEFAULT_RIBBON_PREFS, RIBBON_GROUPS, RIBBON_TABS, Ribbon, type RibbonPrefs } from '../src/ui/components/ribbon';
import { searchCommands } from '../src/ui/components/command-palette';
import { RIBBON_ICON_NAMES } from '../src/ui/components/icons';
import { CommandRegistry } from '../src/ui/commands/registry';
import { MOD_SECTION_CONTROLS, createModCommands } from '../src/ui/mod/mod-commands';

describe('ribbon', () => {
  let cleanup: () => void;
  beforeEach(() => { cleanup = installMockDom(); });
  afterEach(() => cleanup());

  const setup = () => {
    const doc = (globalThis as any).document;
    const page = doc.createElement('div');
    page.innerHTML = `
      <section id="ws-mod"><button id="blk-new">+ New</button><button id="mv-up" title="Move up">Move up</button><button id="btn-gameset">Load GameSet</button></section>
      <section id="ws-studio"><button id="st-add-box">+ Cube</button><button id="st-unwrap" disabled>Auto-UV</button></section>`;
    const host = doc.createElement('div');
    const byId = (id: string) => page.querySelector(`#${id}`);
    const fakeDoc = { querySelector: (sel: string) => page.querySelector(sel) };
    const seen: string[] = [];
    // 3D Design ribbon buttons run commands; these stand in for the ones the workspace registers when it mounts.
    const commands = new CommandRegistry();
    let tool = 'translate';
    commands.register([
      { id: 'studio.part.addBox', label: '+ Cube', run: () => byId('st-add-box').click() },
      { id: 'studio.uv.auto', label: 'Auto-UV', enabled: () => !byId('st-unwrap').disabled, run: () => byId('st-unwrap').click() },
      ...['translate', 'scale', 'rotate', 'pivot'].map((t) => ({
        id: `studio.tool.${t}`, label: t, checked: () => tool === t, run: () => { tool = t; },
      })),
    ]);
    // The Mod IDE ribbon runs the real Mod IDE commands, here over the test page.
    commands.register(createModCommands({
      action: (a) => seen.push(`action:${a}`),
      scope: () => byId('ws-mod'),
      doc: () => fakeDoc as any,
    }));
    const ribbon = new Ribbon(host, {
      commands,
      prefs: { ...DEFAULT_RIBBON_PREFS, hiddenGroups: [], hiddenButtons: [] },
      onWorkspace: (ws) => seen.push(`ws:${ws}`),
      onAction: (a) => seen.push(`action:${a}`),
      doc: fakeDoc as any,
      scopeFor: (ws) => byId(`ws-${ws}`),
    });
    return { ribbon, host, page, byId, seen, commands, tool: () => tool };
  };

  it('renders the workspace tile and the groups of the active workspace', () => {
    const { ribbon, host } = setup();
    expect(host.querySelector('#ribbon-ws-switcher')).toBeTruthy();
    expect(host.querySelectorAll('.rb-group').length).toBe(RIBBON_TABS.mod[0]!.groups.length);
    ribbon.setWorkspace('studio');
    expect(host.querySelectorAll('.rb-group').length).toBe(RIBBON_TABS.studio[0]!.groups.length);
    expect(host.querySelector('#rb-cube')).toBeTruthy();
  });

  it('switches workspace from the switcher menu', () => {
    const { host, seen } = setup();
    host.querySelector('[data-rb="ws-menu"]').click();
    expect(host.querySelector('#ribbon-ws-menu').classList.contains('open')).toBe(true);
    host.querySelector('[data-rb-ws="ships"]').click();
    expect(seen).toContain('ws:ships');
  });

  it('runs menu actions, clicks proxied controls and finds section buttons by label', () => {
    const { ribbon, byId, seen } = setup();
    let gs = 0, created = 0, moved = 0;
    byId('btn-gameset').addEventListener('click', () => gs++);
    byId('blk-new').addEventListener('click', () => created++);
    byId("mv-up").addEventListener('click', () => moved++);
    expect(ribbon.run('rb-open')).toBe(true);
    expect(seen).toContain('action:file:open-folder');
    expect(ribbon.run('rb-gameset')).toBe(true);
    expect(ribbon.run('rb-new')).toBe(true);
    expect(ribbon.run('rb-up')).toBe(true);
    expect([gs, created, moved]).toEqual([1, 1, 1]);
    expect(ribbon.run('rb-mesh')).toBe(false); // no "Edit 3D Mesh" button in this section
  });

  it('mirrors disabled targets and toggle state', () => {
    const { ribbon, host, byId } = setup();
    ribbon.setWorkspace('studio');
    expect(host.querySelector('[data-rb-id="rb-autouv"]').disabled).toBe(true);
    expect(host.querySelector('[data-rb-id="rb-cube"]').disabled).toBe(false);
    let added = 0;
    byId('st-add-box').addEventListener('click', () => added++);
    host.querySelector('[data-rb-id="rb-cube"]').click();
    expect(added).toBe(1);
  });

  const byData = (host: any, sel: string, key: string, val: string) =>
    Array.from(host.querySelectorAll(sel)).find((e: any) => String(e.dataset[key]).replace(/&amp;/g, '&') === val) as any;

  it('switches ribbon tabs and keeps every tab group defined', () => {
    const { ribbon, host } = setup();
    for (const ws of Object.keys(RIBBON_TABS) as Array<keyof typeof RIBBON_TABS>) {
      for (const t of RIBBON_TABS[ws]) for (const g of t.groups) expect(RIBBON_GROUPS[ws].map((x) => x.name), `${ws}/${t.name}`).toContain(g);
    }
    expect(RIBBON_TABS.mod.map((t) => t.name)).toEqual(['Edit', 'Blocks & 3D', 'Validate & Inspect', 'Package & Sync', 'View']);
    expect(RIBBON_TABS.studio.map((t) => t.name)).toEqual(['Model', 'UV & Paint', 'Construct & Stamp', 'Inspect', 'View']);
    expect(RIBBON_TABS.ships.map((t) => t.name)).toEqual(['Structure', 'Sculpt & Place', 'Cross-Section & Hollow', 'View']);
    expect(host.querySelectorAll('[data-rb-tab]').length).toBe(RIBBON_TABS.mod.length);
    byData(host, '[data-rb-tab]', 'rbTab', 'Package & Sync').click();
    expect(ribbon.activeTab).toBe('Package & Sync');
    expect(Array.from(host.querySelectorAll('.rb-group')).map((g: any) => g.dataset.group)).toEqual(['Package', 'Project']);
    host.querySelector('[data-rb-tab="View"]').click();
    expect(host.querySelector('[data-group="Window"]')).toBeTruthy();
  });

  it('applies size, button style, tabs-only and cluster visibility', () => {
    const { ribbon, host } = setup();
    const changed: RibbonPrefs[] = [];
    (ribbon as any).opts.onPrefsChange = (p: RibbonPrefs) => changed.push(p);
    ribbon.applyPrefs({ ...DEFAULT_RIBBON_PREFS, size: 'compact', buttons: 'icons', hiddenGroups: ['mod:Entity'], hiddenButtons: ['rb-gameset'] });
    expect(host.classList.contains('rb-compact')).toBe(true);
    expect(host.classList.contains('rb-icons-only')).toBe(true);
    expect(host.querySelector('[data-group="Entity"]')).toBeNull();
    expect(host.querySelector('[data-rb-id="rb-gameset"]')).toBeNull();
    expect(host.querySelector('[data-rb-id="rb-open"]')).toBeTruthy();
    ribbon.toggleCollapsed();
    expect(host.classList.contains('rb-collapsed')).toBe(true);
    expect(changed.at(-1)?.tabsOnly).toBe(true);
    // A tab click while collapsed opens the tools until the next command runs.
    host.querySelector('[data-rb-tab="Edit"]').click();
    expect(host.classList.contains('rb-collapsed')).toBe(false);
    ribbon.run('rb-open');
    expect(host.classList.contains('rb-collapsed')).toBe(true);
  });

  it('+ opens the Toolbar Tabs menu: hide a tab, Ribbon Tabs Only, Customize, Reset Toolbar', () => {
    const { ribbon, host, seen } = setup();
    host.querySelector('.rb-tabs-plus-btn').click();
    const menu = host.querySelector('#ribbon-tabs-menu');
    expect(menu).toBeTruthy();
    expect(menu.textContent).toContain('Toolbar tabs');
    expect(menu.querySelectorAll('[data-rb-toggle-tab]').length).toBe(RIBBON_TABS.mod.length);
    byData(host, '[data-rb-toggle-tab]', 'rbToggleTab', 'Validate & Inspect').click();
    expect(ribbon.preferences.hiddenTabs).toEqual(['mod:Validate & Inspect']);
    expect(byData(host, '[data-rb-tab]', 'rbTab', 'Validate & Inspect')).toBeUndefined();
    host.querySelector('[data-rb="toggle-collapse"]').click();
    expect(host.classList.contains('rb-collapsed')).toBe(true);
    host.dispatchEvent({ type: 'contextmenu', preventDefault: () => {}, clientX: 40 });
    host.querySelector('[data-rb="customize"]').click();
    expect(seen).toContain('action:app:preferences-layout');
    host.querySelector('.rb-tabs-plus-btn').click();
    host.querySelector('[data-rb="reset-toolbar"]').click();
    expect(ribbon.preferences).toMatchObject({ hiddenTabs: [], hiddenButtons: [], tabsOnly: false });
    // The last visible tab cannot be hidden.
    for (const t of RIBBON_TABS.mod) ribbon.toggleTab(t.name);
    expect(ribbon.visibleTabs().length).toBe(1);
  });

  it('cluster dropdown lists every command with shortcuts and pins / unpins them', () => {
    const { ribbon, host, page } = setup();
    ribbon.setWorkspace('studio');
    host.querySelector('[data-rb-cluster="Transform"]').click();
    const menu = host.querySelector('#ribbon-cluster-menu');
    expect(menu).toBeTruthy();
    expect(menu.querySelectorAll('[data-rb-run]').length).toBe(RIBBON_GROUPS.studio.find((g) => g.name === 'Transform')!.buttons.length);
    expect(menu.textContent).toContain('Pinned commands show on the ribbon. Hover a row to pin or unpin it.');
    expect(menu.textContent).toContain('Options');
    expect(byData(menu, '[data-rb-run]', 'rbRun', 'rb-move').querySelector('kbd').textContent).toBe('1');
    host.querySelector('[data-rb-pin="rb-pivot"]').click();
    expect(ribbon.isPinned('rb-pivot')).toBe(false);
    expect(host.querySelector('[data-rb-id="rb-pivot"]')).toBeNull();
    expect(byData(host, '[data-rb-run]', 'rbRun', 'rb-pivot')).toBeTruthy();
    host.querySelector('[data-rb-pin="rb-pivot"]').click();
    expect(host.querySelector('[data-rb-id="rb-pivot"]')).toBeTruthy();
    // A row click runs the command and closes the menu.
    let added = 0;
    page.querySelector('#st-add-box').addEventListener('click', () => added++);
    host.querySelector('[data-rb-cluster="Create"]').click();
    byData(host, '[data-rb-run]', 'rbRun', 'rb-cube').click();
    expect(added).toBe(1);
    expect(host.querySelector('#ribbon-cluster-menu')).toBeNull();
  });

  it('search narrows the ribbon to matching commands', () => {
    const { ribbon, host } = setup();
    ribbon.filter('export zip');
    expect(Array.from(host.querySelectorAll('.rb-btn')).map((b: any) => b.dataset.rbId)).toEqual(['rb-zip']);
    ribbon.filter('');
    expect(host.querySelectorAll('.rb-group').length).toBe(RIBBON_TABS.mod[0]!.groups.length);
  });

  it('finds hidden hook controls that the ribbon replaces', () => {
    const { ribbon, page } = setup();
    const mod = page.querySelector('#ws-mod');
    const doc = (globalThis as any).document;
    const hook = doc.createElement('button');
    hook.id = 'blk-dup-btn';
    hook.className = 'rb-hook';
    hook.title = 'Duplicate Selected Block';
    let dup = 0;
    hook.addEventListener('click', () => dup++);
    mod.appendChild(hook);
    expect(ribbon.run('rb-dup')).toBe(true);
    expect(dup).toBe(1);
  });

  it('closes the workspace menu on Escape and on a click outside the ribbon', () => {
    const doc = (globalThis as any).document;
    const docListeners: Record<string, Array<(e: any) => void>> = {};
    doc.addEventListener = (t: string, fn: (e: any) => void) => { (docListeners[t] ??= []).push(fn); };
    const { host } = setup();
    const menu = () => host.querySelector('#ribbon-ws-menu').classList.contains('open');
    host.querySelector('[data-rb="ws-menu"]').click();
    expect(menu()).toBe(true);
    for (const fn of docListeners.keydown ?? []) fn({ key: 'Escape', preventDefault() {} });
    expect(menu()).toBe(false);
    host.querySelector('[data-rb="ws-menu"]').click();
    expect(menu()).toBe(true);
    const outside = doc.createElement('div');
    for (const fn of docListeners.mousedown ?? []) fn({ target: outside });
    expect(menu()).toBe(false);
    delete doc.addEventListener;
  });

  it('Duplicate only matches duplicate labels, not other Copy actions', async () => {
    const { DUPLICATE_LABEL } = await import('../src/ui/components/ribbon');
    for (const ok of ['Duplicate', 'Copy', 'Duplicate Mob', 'Duplicate Selected Block', 'Duplicate Chapter']) expect(DUPLICATE_LABEL.test(ok), ok).toBe(true);
    for (const no of ['Copy Sound Key', 'Copy to Pack', 'Duplicates found here']) expect(DUPLICATE_LABEL.test(no), no).toBe(false);
  });

  it('Raw JSON finds the "{ } Raw JSON" section buttons', () => {
    const raw = RIBBON_GROUPS.mod.flatMap((g) => g.buttons).find((b) => b.id === 'rb-raw')!;
    expect(raw.target).toEqual({ command: 'mod.inspector.rawJson' });
    const re = MOD_SECTION_CONTROLS.find(([id]) => id === 'mod.inspector.rawJson')![2];
    for (const label of ['{ } Raw JSON', '{ } JSON', 'Raw JSON']) expect(re.test(label), label).toBe(true);
  });

  it('checkbox toggles found by label show the checkbox state', () => {
    const { ribbon, page } = setup();
    const mod = page.querySelector('#ws-mod');
    const doc = (globalThis as any).document;
    const label = doc.createElement('label');
    const box = doc.createElement('input');
    box.attributes.type = 'checkbox';
    label.appendChild(box);
    const text = doc.createElement('span');
    text.textContent = 'Wireframe';
    label.appendChild(text);
    mod.appendChild(label);
    ribbon.setTab('View');
    const btn = () => (ribbon as any).root.querySelector('[data-rb-id="rb-wire"]');
    ribbon.refresh();
    expect(btn().classList.contains('on')).toBe(false);
    box.checked = true;
    ribbon.refresh();
    expect(btn().classList.contains('on')).toBe(true);
  });

  it('every ribbon button has an icon', () => {
    for (const ws of Object.values(RIBBON_GROUPS)) {
      for (const g of ws) for (const btn of g.buttons) expect(RIBBON_ICON_NAMES, btn.id).toContain(btn.icon);
    }
  });
});

describe('command search', () => {
  const cmd = (label: string, hint = '', keywords = '') => ({ id: label, label, hint, keywords, run: () => {} });
  it('ranks prefix matches first and needs every word', () => {
    const list = [cmd('Export .obj', '3D Studio / Export'), cmd('Auto-UV', '3D Studio / UV & Stamp'), cmd('Open Folder', 'Mod IDE / Project'), cmd('Export Mod .zip', 'Export')];
    expect(searchCommands(list, 'exp').map((c) => c.label)[0]).toMatch(/^Export/);
    expect(searchCommands(list, 'export zip').map((c) => c.label)).toEqual(['Export Mod .zip']);
    expect(searchCommands(list, 'uv').map((c) => c.label)).toContain('Auto-UV');
    expect(searchCommands(list, 'nothing-here')).toEqual([]);
  });
});
