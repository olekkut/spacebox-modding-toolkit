import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { installMockDom, MockElement } from './helpers/mock-dom';

const viewerSpies = {
  fit: vi.fn(),
  snap: vi.fn(),
  setAutoRotate: vi.fn(),
  setGrid: vi.fn(),
  setHighlight: vi.fn(),
  setCropBox: vi.fn(),
  setGhost: vi.fn(),
  requestRender: vi.fn(),
  registerModel: vi.fn(),
  indexOfCell: vi.fn(() => -1),
  captureClean: vi.fn((cb: (src: { width: number; height: number }) => string) => {
    void cb({ width: 64, height: 64 });
    return `data:image/jpeg;base64,${Buffer.from('mockjpeg').toString('base64')}`;
  }),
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
    requestRender = viewerSpies.requestRender;
    registerModel = viewerSpies.registerModel;
    indexOfCell = viewerSpies.indexOfCell;
    captureClean = viewerSpies.captureClean;
  },
}));

vi.mock('../src/ui/mod-hub-panel', () => ({
  ModPackHubPanel: class StubModPackHubPanel {
    mount(): void {}
    setActive(): void {}
  },
}));

describe('Wave 2A Commit 2: Ship Builder Modal/Toast Visibility and Menu Commands', () => {
  let cleanupDom: () => void;
  let indexCss = '';
  const unhandledErrors: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandledErrors.push(reason);
  };

  beforeAll(async () => {
    process.on('unhandledRejection', onUnhandled);
    cleanupDom = installMockDom();

    const rawHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const styleMatch = /<style>([\s\S]*?)<\/style>/i.exec(rawHtml);
    indexCss = styleMatch?.[1] ?? '';

    const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
    const bodyInner = (bodyMatch?.[1] ?? '')
      .replace(/<script[\s\S]*?<\/script>/gi, '');

    const doc = document as unknown as {
      documentElement: MockElement;
      body: MockElement;
      head?: MockElement;
      title?: string;
      getElementById?: (id: string) => MockElement | null;
      addEventListener?: (ev: string, fn: (e: unknown) => void) => void;
      removeEventListener?: (ev: string, fn: (e: unknown) => void) => void;
      contains?: (n: unknown) => boolean;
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
    win.innerWidth = 1440;
    win.innerHeight = 900;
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

    const storeMap = new Map<string, string>();
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => { storeMap.set(k, String(v)); },
      removeItem: (k: string) => { storeMap.delete(k); },
    };

    await import('../src/ui/main');
    await new Promise((r) => setTimeout(r, 40));
  });

  afterAll(async () => {
    await new Promise((r) => setTimeout(r, 30));
    process.off('unhandledRejection', onUnhandled);
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. index.html requires .on/.done on #gen-modal and #toast, and Generate 3D + Export .sbs toggle those exact classes', async () => {
    expect(indexCss).toContain('#gen-modal.on { display: flex; }');
    expect(indexCss).toContain('#toast.on { display: block; }');
    expect(indexCss).toContain('#toast.done .done-only { display: block; }');

    const doc = document as unknown as { getElementById: (id: string) => MockElement | null };
    const genModal = doc.getElementById('gen-modal')!;
    const btnGen = doc.getElementById('btn-generate')!;
    expect(genModal.classList.contains('on')).toBe(false);

    // Click Generate 3D -> #gen-modal.on must be added so CSS displays the dialog
    btnGen.click();
    expect(genModal.classList.contains('on')).toBe(true);

    // Pressing Escape in Ship Builder closes #gen-modal (.on removed)
    (window as unknown as { dispatchEvent: (e: Record<string, unknown>) => boolean }).dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      target: doc.getElementById('view')!,
    });
    expect(genModal.classList.contains('on')).toBe(false);

    // Re-open, generate small 8x8x8 SDF structure, and export .sbs -> #toast.on.done must become visible
    btnGen.click();
    expect(genModal.classList.contains('on')).toBe(true);
    const genPreset = doc.getElementById('gen-preset')!;
    genPreset.value = genPreset.children[0]?.attributes['value'] ?? 'sphere';
    genPreset.dispatchEvent({ type: 'change' });
    const genSize = doc.getElementById('gen-size')!;
    genSize.value = 'custom';
    genSize.dispatchEvent({ type: 'change' });
    doc.getElementById('gen-x')!.value = '8';
    doc.getElementById('gen-y')!.value = '8';
    doc.getElementById('gen-z')!.value = '8';
    doc.getElementById('gen-layers')!.value = 'single';
    doc.getElementById('gen-go')!.click();
    await new Promise((r) => setTimeout(r, 80));
    expect(genModal.classList.contains('on')).toBe(false);

    const toast = doc.getElementById('toast')!;
    const btnExport = doc.getElementById('btn-export')!;
    expect(btnExport.disabled).toBe(false);
    btnExport.click();
    await new Promise((r) => setTimeout(r, 120));

    expect(toast.classList.contains('on')).toBe(true);
    expect(toast.classList.contains('done')).toBe(true);
    expect(doc.getElementById('toast-note')!.style.display).toBe('block');

    // Close button hides toast cleanly
    doc.getElementById('toast-x')!.click();
    expect(toast.classList.contains('on')).toBe(false);
  });

  it('2. All 7 Ship Builder menu actions dispatch to real DOM controls without throwing TypeError', async () => {
    unhandledErrors.length = 0;
    viewerSpies.fit.mockClear();
    viewerSpies.snap.mockClear();
    viewerSpies.setAutoRotate.mockClear();

    const clickMenu = (actionId: string) => {
      const btn = document.querySelector(`.mb-item[data-menu-action="${actionId}"]`) as unknown as MockElement | null;
      expect(btn).not.toBeNull();
      btn!.click();
    };

    // Camera fit + snap + autorotate menu commands in Ship Builder
    expect(() => clickMenu('view:cam-fit')).not.toThrow();
    expect(viewerSpies.fit).toHaveBeenCalledTimes(1);

    expect(() => clickMenu('view:cam-front')).not.toThrow();
    expect(viewerSpies.snap).toHaveBeenLastCalledWith('front');

    expect(() => clickMenu('view:cam-top')).not.toThrow();
    expect(viewerSpies.snap).toHaveBeenLastCalledWith('top');

    expect(() => clickMenu('view:cam-side')).not.toThrow();
    expect(viewerSpies.snap).toHaveBeenLastCalledWith('side');

    expect(() => clickMenu('view:cam-iso')).not.toThrow();
    expect(viewerSpies.snap).toHaveBeenLastCalledWith('iso');

    expect(() => clickMenu('view:toggle-autorotate')).not.toThrow();
    expect(viewerSpies.setAutoRotate).toHaveBeenCalledWith(true);

    // Select a row, apply Make Air remap so a rule exists, then run edit:reset-remaps via menu
    const firstRow = document.querySelector('#rows .row') as unknown as MockElement | null;
    expect(firstRow).not.toBeNull();
    firstRow!.click();
    const btnAir = (document as unknown as { getElementById: (id: string) => MockElement | null }).getElementById('btn-air')!;
    btnAir.click();
    const btnResetRules = (document as unknown as { getElementById: (id: string) => MockElement | null }).getElementById('btn-reset-rules')!;
    expect(btnResetRules.textContent).toContain('(1)');

    clickMenu('edit:reset-remaps');
    await new Promise((r) => setTimeout(r, 30));

    expect(unhandledErrors).toEqual([]);
    expect(btnResetRules.style.display).toBe('none');
  });
});
