import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { createHistoryPanel } from '../src/ui/studio/panels/history-panel';

const bootCalls: Array<{ pct: number; msg?: string } | 'done'> = [];

const viewerSpies = {
  fit: vi.fn(),
  snap: vi.fn(),
  setAutoRotate: vi.fn(),
  setGrid: vi.fn(),
  setHighlight: vi.fn(),
  setCropBox: vi.fn(),
  setGhost: vi.fn(),
  setActive: vi.fn(),
  requestRender: vi.fn(),
  registerModel: vi.fn(),
  indexOfCell: vi.fn(() => -1),
  captureClean: vi.fn((cb: (src: { width: number; height: number }) => string) => {
    void cb({ width: 64, height: 64 });
    return `data:image/jpeg;base64,${Buffer.from('mockjpeg').toString('base64')}`;
  }),
};

const modHubSpies = {
  mount: vi.fn(),
  setActive: vi.fn(),
};

const studioPanelSpies = {
  setActive: vi.fn(),
  enterPaintMode: vi.fn(),
};

vi.mock('../src/viewer/viewer', () => ({
  Viewer: class MockViewer {
    tool = 'remap';
    onPick: (hit: unknown) => void = () => {};
    onHover: (hit: unknown) => void = () => {};
    fit = viewerSpies.fit;
    snap = viewerSpies.snap;
    setAutoRotate = viewerSpies.setAutoRotate;
    setGrid = viewerSpies.setGrid;
    setHighlight = viewerSpies.setHighlight;
    setCropBox = viewerSpies.setCropBox;
    setGhost = viewerSpies.setGhost;
    setActive = viewerSpies.setActive;
    requestRender = viewerSpies.requestRender;
    registerModel = viewerSpies.registerModel;
    indexOfCell = viewerSpies.indexOfCell;
    captureClean = viewerSpies.captureClean;
  },
}));

vi.mock('../src/ui/mod-hub-panel', () => ({
  ModPackHubPanel: class StubModPackHubPanel {
    mount(sec?: string): void {
      modHubSpies.mount(sec);
    }
    setActive(active: boolean, sec?: string): void {
      modHubSpies.setActive(active, sec);
    }
  },
}));

vi.mock('../src/ui/studio-panel', () => ({
  ModelStudioPanel: class StubModelStudioPanel {
    constructor(root: HTMLElement) {
      root.innerHTML = `
        <div class="st-main">
          <div class="st-col">
            <div class="box"><input id="st-block-filter" /></div>
            <div id="st-blocks"></div>
            <div id="st-tex-box"></div>
          </div>
          <div class="st-col"><div id="st-pane-uv"></div></div>
          <div class="st-col"><div class="st-vp-host"><div id="st-vp-dock"></div></div></div>
          <div class="st-col">
            <div class="box"><div id="st-outliner"></div></div>
            <div class="box"><div id="st-el-props"></div></div>
            <div class="box"><div id="st-form-fields"></div></div>
          </div>
        </div>
      `;
    }
    setActive(active: boolean): void {
      studioPanelSpies.setActive(active);
    }
    enterPaintMode(layer?: string): void {
      studioPanelSpies.enterPaintMode(layer);
    }
    // The shell docks the windows the panel builds as modules (History is one).
    modulePanels() {
      return [
        createHistoryPanel({
          timeline: () => ({ past: [], future: 0 }),
          projectName: () => 'Test',
          undo: () => false,
          redo: () => false,
          changes: [],
          status: () => {},
        }),
      ];
    }
  },
}));

describe('Phase 5 Target #5 Characterization: Ship Builder Controller & App Shell', () => {
  let cleanupDom: () => void;
  const unhandledErrors: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandledErrors.push(reason);
  };

  const getEl = (id: string): MockElement => {
    const doc = document as unknown as { getElementById: (k: string) => MockElement | null };
    const el = doc.getElementById(id);
    if (!el) throw new Error(`Missing #${id}`);
    return el;
  };

  const clickMenu = (actionId: string): void => {
    const btn = document.querySelector(`.mb-item[data-menu-action="${actionId}"]`) as unknown as MockElement | null;
    expect(btn, `Expected menu action ${actionId}`).not.toBeNull();
    btn!.click();
  };

  beforeAll(async () => {
    process.on('unhandledRejection', onUnhandled);
    cleanupDom = installMockDom();

    const rawHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
    const bodyInner = (bodyMatch?.[1] ?? '').replace(/<script[\s\S]*?<\/script>/gi, '');

    const doc = document as unknown as {
      documentElement: MockElement;
      body: MockElement;
      head?: MockElement;
      title?: string;
      getElementById?: (id: string) => MockElement | null;
      addEventListener?: (ev: string, fn: (e: unknown) => void) => void;
      removeEventListener?: (ev: string, fn: (e: unknown) => void) => void;
    };

    const head = new MockElement('HEAD');
    doc.documentElement.insertBefore(head, doc.body);
    doc.head = head;
    doc.title = '';
    doc.body.innerHTML = bodyInner;
    doc.getElementById = (id: string) => doc.documentElement.querySelector(`#${id}`);
    doc.addEventListener = (ev: string, fn: (e: unknown) => void) => doc.documentElement.addEventListener(ev, fn);
    doc.removeEventListener = (ev: string, fn: (e: unknown) => void) => doc.documentElement.removeEventListener(ev, fn);

    const proto = MockElement.prototype as unknown as {
      contains?: (other: unknown) => boolean;
      setAttribute?: (k: string, v: string) => void;
      getAttribute?: (k: string) => string | null;
      removeAttribute?: (k: string) => void;
      scrollIntoView?: () => void;
    };
    proto.contains = function (this: MockElement, other: unknown): boolean {
      let cur = other as MockElement | null | undefined;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    };
    proto.setAttribute = function (this: MockElement, k: string, v: string): void {
      this.attributes[k] = String(v);
    };
    proto.getAttribute = function (this: MockElement, k: string): string | null {
      return k in this.attributes ? this.attributes[k]! : null;
    };
    proto.removeAttribute = function (this: MockElement, k: string): void {
      delete this.attributes[k];
    };
    proto.scrollIntoView = () => {};

    const win = window as unknown as Record<string, unknown>;
    const winTarget = new MockElement('WINDOW');
    win.addEventListener = (ev: string, fn: (e: unknown) => void) => winTarget.addEventListener(ev, fn);
    win.removeEventListener = (ev: string, fn: (e: unknown) => void) => winTarget.removeEventListener(ev, fn);
    win.dispatchEvent = (ev: { type: string; [k: string]: unknown }) =>
      winTarget.dispatchEvent(ev instanceof Event ? { type: ev.type } : ev);
    win.setTimeout = setTimeout;
    win.clearTimeout = clearTimeout;
    win.confirm = () => true;
    win.innerWidth = 1440;
    win.innerHeight = 900;
    win.__boot = {
      set: (pct: number, msg?: string) => bootCalls.push({ pct, msg }),
      done: () => bootCalls.push('done'),
    };
    const loc = { search: '', hash: '#ships', hostname: '127.0.0.1', href: 'http://127.0.0.1:5173/#ships' };
    win.location = loc;
    win.history = {
      replaceState: (_s: unknown, _t: string, url?: string) => {
        if (typeof url === 'string' && url.startsWith('#')) loc.hash = url;
      },
    };
    (globalThis as Record<string, unknown>).location = loc;
    (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
    (globalThis as Record<string, unknown>).cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);
    (globalThis as Record<string, unknown>).fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ gameset: false, model: null }),
      arrayBuffer: async () => new ArrayBuffer(0),
    }));

    const storeMap = new Map<string, string>([['spacebox_startup_mode_v1', 'off']]);
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        storeMap.delete(k);
      },
    };

    await import('../src/ui/main');
    await new Promise((r) => setTimeout(r, 60));
  });

  afterAll(async () => {
    await new Promise((r) => setTimeout(r, 30));
    process.off('unhandledRejection', onUnhandled);
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. Preserves window.__boot progression order, #ribbon-hook-css injection, brand title, and initial #ships routing', () => {
    const pcts = bootCalls.filter((x): x is { pct: number; msg?: string } => typeof x === 'object').map((x) => x.pct);
    expect(pcts).toEqual([25, 55, 75, 100]);
    expect(bootCalls[bootCalls.length - 1]).toBe('done');

    expect(getEl('ribbon-hook-css').textContent).toContain('display: none');
    expect(getEl('ws-ships').classList.contains('on')).toBe(true);
    expect(getEl('ws-mod').classList.contains('on')).toBe(false);
    expect(getEl('gs-badge').textContent).toBe('Demo Cubes');
    expect(getEl('status-target-ver').textContent).toContain('Target:');
  });

  it('2. Preserves Ship Builder procedural generation, row grouping/filtering, remap + undo/redo, and extension block toggles', async () => {
    getEl('btn-generate').click();
    expect(getEl('gen-modal').classList.contains('on')).toBe(true);

    const genPreset = getEl('gen-preset');
    genPreset.value = genPreset.children[0]?.attributes['value'] ?? 'sphere';
    genPreset.dispatchEvent({ type: 'change' });
    const genSize = getEl('gen-size');
    genSize.value = 'custom';
    genSize.dispatchEvent({ type: 'change' });
    getEl('gen-x').value = '8';
    getEl('gen-y').value = '8';
    getEl('gen-z').value = '8';
    getEl('gen-layers').value = 'hull';
    getEl('gen-go').click();
    await new Promise((r) => setTimeout(r, 80));

    expect(getEl('gen-modal').classList.contains('on')).toBe(false);
    expect(getEl('stats').innerHTML).toContain('Output Blocks');
    expect(getEl('stats').innerHTML).toContain('Dimensions');

    const initialRows = document.querySelectorAll('#rows .row');
    expect(initialRows.length).toBeGreaterThan(0);

    // Filter rows and clear filter
    const filterIn = getEl('filter');
    filterIn.value = 'zzz_no_match_block';
    filterIn.dispatchEvent({ type: 'input' });
    expect(document.querySelectorAll('#rows .row').length).toBe(0);
    filterIn.value = '';
    filterIn.dispatchEvent({ type: 'input' });
    expect(document.querySelectorAll('#rows .row').length).toBe(initialRows.length);

    // Group mode toggle (#tab-family -> #tab-id)
    getEl('tab-family').click();
    expect(getEl('tab-family').classList.contains('on')).toBe(true);
    getEl('tab-id').click();
    expect(getEl('tab-id').classList.contains('on')).toBe(true);

    // Select first row, remap to Air, then Undo & Redo
    const firstRow = document.querySelector('#rows .row') as unknown as MockElement;
    firstRow.click();
    expect(getEl('pick-title').textContent).toContain('Remap:');
    getEl('btn-air').click();
    expect(getEl('btn-undo').disabled).toBe(false);
    expect(getEl('btn-reset-rules').textContent).toContain('(1)');

    getEl('btn-undo').click();
    expect(getEl('btn-reset-rules').style.display).toBe('none');
    expect(getEl('btn-redo').disabled).toBe(false);

    getEl('btn-redo').click();
    expect(getEl('btn-reset-rules').textContent).toContain('(1)');

    // Clean up rule via Ctrl+Z keyboard shortcut in Ship Builder
    (window as unknown as { dispatchEvent: (e: Record<string, unknown>) => boolean }).dispatchEvent({
      type: 'keydown',
      key: 'z',
      ctrlKey: true,
      shiftKey: false,
      preventDefault: () => {},
      target: getEl('view'),
    });
    expect(getEl('btn-reset-rules').style.display).toBe('none');

    // Extension palette toggles (ChromaHull)
    const baseCount = document.querySelectorAll('#picker button[data-id]').length;
    const chkChroma = getEl('chk-chroma');
    chkChroma.checked = true;
    chkChroma.dispatchEvent({ type: 'change' });
    expect(document.querySelectorAll('#picker button[data-id]').length).toBeGreaterThan(baseCount);
    chkChroma.checked = false;
    chkChroma.dispatchEvent({ type: 'change' });
    expect(document.querySelectorAll('#picker button[data-id]').length).toBe(baseCount);
  });

  it('3. Preserves Ship Builder Place/Erase tools, R / Shift+R orientation hotkeys, and .sbs export toast + re-download', async () => {
    const placeToolBtn = document.querySelector('#tools button[data-tool="place"]') as unknown as MockElement;
    placeToolBtn.click();
    expect(getEl('view').className).toBe('tool-place');
    expect(getEl('place-ctl').style.display).toBe('block');

    const firstPickerBtn = document.querySelector('#picker button[data-id]') as unknown as MockElement;
    firstPickerBtn.click();
    const beforeSub = getEl('pick-sub').textContent;

    (window as unknown as { dispatchEvent: (e: Record<string, unknown>) => boolean }).dispatchEvent({
      type: 'keydown',
      key: 'r',
      ctrlKey: false,
      shiftKey: false,
      preventDefault: () => {},
      target: getEl('view'),
    });
    expect(getEl('pick-sub').textContent).not.toBe(beforeSub);

    // Escape returns tool to remap
    (window as unknown as { dispatchEvent: (e: Record<string, unknown>) => boolean }).dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      ctrlKey: false,
      shiftKey: false,
      preventDefault: () => {},
      target: getEl('view'),
    });
    expect(getEl('view').className).toBe('tool-remap');

    // Export .sbs and verify #toast completion state + #toast-dl re-download
    getEl('meta-name').value = 'Characterization Corvette';
    getEl('btn-export').click();
    // Export awaits several nextFrame() ticks; poll for completion instead of a fixed sleep
    // (timer resolution differs between platforms, e.g. ~15 ms on Windows).
    await vi.waitFor(() => {
      expect(getEl('toast').classList.contains('done')).toBe(true);
    }, { timeout: 5000, interval: 20 });

    expect(getEl('toast').classList.contains('on')).toBe(true);
    expect(getEl('toast').classList.contains('done')).toBe(true);
    expect(getEl('toast-file').textContent).toBe('Characterization_Corvette.sbs');
    expect(() => getEl('toast-dl').click()).not.toThrow();
    getEl('toast-x').click();
    expect(getEl('toast').classList.contains('on')).toBe(false);
  });

  it('4. Preserves workspace shell switching (#ws-mod, #ws-studio, #ws-ships), hash sync, and 3D Studio #st-history dock', async () => {
    const modTabBtn = document.querySelector('#ws-tabs button[data-ws="mod"]') as unknown as MockElement;
    modTabBtn.click();
    await new Promise((r) => setTimeout(r, 40));

    expect(getEl('ws-mod').classList.contains('on')).toBe(true);
    expect((window.location as { hash: string }).hash).toBe('#mod');
    expect(modHubSpies.mount).toHaveBeenCalled();
    expect(modHubSpies.setActive).toHaveBeenLastCalledWith(true, undefined);

    const studioTabBtn = document.querySelector('#ws-tabs button[data-ws="studio"]') as unknown as MockElement;
    studioTabBtn.click();
    await new Promise((r) => setTimeout(r, 40));

    expect(getEl('ws-studio').classList.contains('on')).toBe(true);
    expect((window.location as { hash: string }).hash).toBe('#studio');
    expect(studioPanelSpies.setActive).toHaveBeenLastCalledWith(true);
    expect(document.querySelector('#st-history-box #st-history')).not.toBeNull();

    const shipsTabBtn = document.querySelector('#ws-tabs button[data-ws="ships"]') as unknown as MockElement;
    shipsTabBtn.click();
    await new Promise((r) => setTimeout(r, 40));

    expect(getEl('ws-ships').classList.contains('on')).toBe(true);
    expect((window.location as { hash: string }).hash).toBe('#ships');
    expect(viewerSpies.setActive).toHaveBeenLastCalledWith(true);
  });

  it('5. Preserves STUDIO_MENUS actions, multi-session #doc-tabs switching/closing, and Help info modals', async () => {
    clickMenu('file:new-mod');
    await new Promise((r) => setTimeout(r, 40));
    expect(getEl('ws-mod').classList.contains('on')).toBe(true);
    expect(document.querySelectorAll('#doc-tabs .doc-tab').length).toBe(1);

    // Open Start Hub and create a second blank Extension Mod session tab
    getEl('btn-home-backstage').click();
    await new Promise((r) => setTimeout(r, 20));
    const newModCard = document.querySelector('#backstage [data-bs-new="mod"]') as unknown as MockElement | null;
    expect(newModCard).not.toBeNull();
    newModCard!.click();
    await new Promise((r) => setTimeout(r, 40));

    const tabs = document.querySelectorAll('#doc-tabs .doc-tab') as unknown as MockElement[];
    expect(tabs.length).toBe(2);
    expect(getEl('doc-tab-active')).toBeTruthy();

    // Switch back to the first session tab and then close the second session tab
    tabs[0]!.click();
    await new Promise((r) => setTimeout(r, 30));
    expect(tabs[0]!.attributes['id'] ?? getEl('doc-tab-active').attributes['data-session']).toBe(tabs[0]!.attributes['data-session']);

    const closeBtns = document.querySelectorAll('#doc-tabs button[data-close-session]') as unknown as MockElement[];
    expect(closeBtns.length).toBe(2);
    closeBtns[1]!.click();
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelectorAll('#doc-tabs .doc-tab').length).toBe(1);

    // Help -> Keyboard Shortcuts & Schema Rules modals
    clickMenu('help:shortcuts');
    expect(document.querySelector('#app-info-modal')).not.toBeNull();
    document.querySelector('#app-info-modal')?.remove();

    clickMenu('help:schema-rules');
    expect(document.querySelector('#app-info-modal')?.innerHTML).toContain('Schema Rules');
    document.querySelector('#app-info-modal')?.remove();

    expect(unhandledErrors).toEqual([]);
  });
});
