import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMockDom } from './helpers/mock-dom';
import { PluginRegistry } from '../src/core/plugins';
import { listLayoutPresets } from '../src/core/window-layout';
import { DockManager, saveDockLayout } from '../src/ui/components/dock-manager';
import { DEFAULT_NAV_PREFS } from '../src/ui/components/nav-bar';
import { ToolkitPluginHost, ensureBuiltinPluginsRegistered } from '../src/ui/plugins';
import { mountAppMenusAndPalette } from '../src/ui/shell/app-menus-and-palette';
import { createWorkspaceShell } from '../src/ui/shell/workspace-shell';
import type { ShipBuilderController } from '../src/ui/ships/ship-builder-panel';
import { StudioStore } from '../src/ui/studio-store';
import type { Viewer } from '../src/viewer/viewer';

function makeDomRect(x: number, y: number, w: number, h: number): DOMRect {
  return {
    x,
    y,
    left: x,
    top: y,
    width: w,
    height: h,
    right: x + w,
    bottom: y + h,
    toJSON: () => ({}),
  };
}

function setupStageAndDock(key = `hybrid-${Math.random().toString(36).slice(2)}`) {
  const stage = document.createElement('div');
  stage.getBoundingClientRect = () => makeDomRect(0, 0, 1200, 800);
  stage.innerHTML = `
    <aside id="left">
      <div class="box" id="bx-blocks"><h2>Blocks</h2></div>
    </aside>
    <aside id="right">
      <div class="box" id="bx-outliner"><h2>Outliner</h2></div>
      <div class="box" id="bx-inspector"><h2>Inspector</h2></div>
    </aside>
    <div id="bottom"></div>
  `;
  document.body.appendChild(stage);
  const left = stage.querySelector('#left') as HTMLElement;
  const right = stage.querySelector('#right') as HTMLElement;
  const bottom = stage.querySelector('#bottom') as HTMLElement;
  left.getBoundingClientRect = () => makeDomRect(0, 0, 260, 800);
  right.getBoundingClientRect = () => makeDomRect(940, 0, 260, 800);
  bottom.getBoundingClientRect = () => makeDomRect(0, 620, 1200, 180);

  const dm = new DockManager(stage, key, { left, right, bottom }, { columns: { l: left, r: right } });
  dm.register('blocks', 'Blocks', [stage.querySelector('#bx-blocks') as HTMLElement]);
  dm.register('outliner', 'Outliner', [stage.querySelector('#bx-outliner') as HTMLElement]);
  dm.register('inspector', 'Inspector', [stage.querySelector('#bx-inspector') as HTMLElement]);
  return { stage, left, right, bottom, dm, key };
}

describe('Milestone 3C: Hybrid Tiling + Floating DockManager, Magnetic Snap & Shell Presets', () => {
  let cleanupDom: () => void;
  let storageMap: Map<string, string>;

  beforeEach(() => {
    cleanupDom = installMockDom();
    const docWithById = document as Document & {
      getElementById?: (id: string) => HTMLElement | null;
    };
    if (typeof docWithById.getElementById !== 'function') {
      docWithById.getElementById = (id: string) =>
        document.querySelector<HTMLElement>(`#${id}`);
    }
    storageMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
      setItem: (k: string, v: string) => {
        storageMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
      clear: () => {
        storageMap.clear();
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    cleanupDom();
  });

  it('1. Tracks active panel focus (.dock-active), navigates directionally (focusDirection), and swaps tiles/floating panels (swapDirection)', () => {
    const { dm, left, right } = setupStageAndDock();

    expect(dm.activePanelId).toBe('blocks');
    expect(dm.panel('blocks')!.classList.contains('dock-active')).toBe(true);

    // Focus right from left column -> focuses top panel in right column ('outliner')
    expect(dm.focusDirection('right')).toBe(true);
    expect(dm.activePanelId).toBe('outliner');
    expect(dm.panel('outliner')!.classList.contains('dock-active')).toBe(true);
    expect(dm.panel('blocks')!.classList.contains('dock-active')).toBe(false);

    // Focus down inside right column -> focuses 'inspector'
    expect(dm.focusDirection('down')).toBe(true);
    expect(dm.activePanelId).toBe('inspector');

    // Swap 'inspector' up with 'outliner' inside right column
    expect(dm.swapDirection('up')).toBe(true);
    const rightOrder = Array.from(right.querySelectorAll<HTMLElement>('.dock-panel')).map(
      (el) => el.dataset.dockId,
    );
    expect(rightOrder).toEqual(['inspector', 'outliner']);

    // Swap 'inspector' left with 'blocks' across columns
    expect(dm.swapDirection('left')).toBe(true);
    expect(dm.panel('inspector')!.parentElement).toBe(left);
    expect(dm.panel('blocks')!.parentElement).toBe(right);
  });

  it('2. Supports toggleMonocle, half & quarter grid snaps (snapPanel & window menu), toggleMaximizeFloat, split orientation toggle, and resize steps', () => {
    const { stage, right, dm } = setupStageAndDock();
    dm.setGapConfig({ innerGap: 6, outerGap: 8 });
    expect(dm.getGapConfig().innerGap).toBe(6);
    expect(dm.getGapConfig().outerGap).toBe(8);

    // Monocle expands panel to full stage inset by outerGap (8px) and restores exact docked parent on exit
    expect(dm.toggleMonocle('outliner')).toBe(true);
    expect(dm.isMonocle('outliner')).toBe(true);
    const outlinerEl = dm.panel('outliner')!;
    expect(outlinerEl.classList.contains('dock-monocle')).toBe(true);
    expect(outlinerEl.parentElement).toBe(stage);
    expect(outlinerEl.style.left).toBe('8px');
    expect(outlinerEl.style.top).toBe('8px');
    expect(outlinerEl.style.width).toBe('1184px');
    expect(outlinerEl.style.height).toBe('784px');

    expect(dm.toggleMonocle()).toBe(true);
    expect(dm.isMonocle()).toBe(false);
    expect(outlinerEl.classList.contains('dock-monocle')).toBe(false);
    expect(outlinerEl.parentElement).toBe(right);

    // Half & quarter snaps via snapPanel and window '...' menu (preserving classic data-dock-act list)
    dm.snapPanel('blocks', 'half-left');
    expect(dm.isFloating('blocks')).toBe(true);
    expect(dm.state.blocks!.rect!.x).toBe(8);
    expect(dm.state.blocks!.rect!.w).toBeGreaterThan(580);
    expect(dm.state.blocks!.rect!.w).toBeLessThan(600);

    outlinerEl.querySelector<HTMLButtonElement>('.dock-more')!.click();
    const classicActs = Array.from(
      stage.querySelectorAll<HTMLElement>('.dock-menu [data-dock-act]'),
    ).map((b) => b.dataset.dockAct);
    expect(classicActs).toEqual(['float', 'dock-left', 'dock-right', 'reset-size', 'close', 'reset']);
    stage.querySelector<HTMLButtonElement>('.dock-menu [data-dock-snap="quarter-br"]')!.click();
    expect(dm.isFloating('outliner')).toBe(true);
    expect(dm.state.outliner!.rect!.x).toBeGreaterThan(590);
    expect(dm.state.outliner!.rect!.y).toBeGreaterThan(390);

    // Double-click / toggleMaximizeFloat maximizes floating window and restores prior rect
    const priorRect = { ...dm.state.outliner!.rect! };
    expect(dm.toggleMaximizeFloat('outliner')).toBe(true);
    expect(dm.state.outliner!.rect).toEqual({ x: 8, y: 8, w: 1184, h: 784 });
    expect(dm.toggleMaximizeFloat('outliner')).toBe(true);
    expect(dm.state.outliner!.rect).toEqual(priorRect);

    // Reset layout, then toggleSplitDirection on right column ('outliner' + 'inspector' -> horizontal .dock-row)
    dm.resetLayout();
    dm.setActivePanel('outliner');
    expect(dm.toggleSplitDirection('outliner')).toBe(true);
    expect(right.querySelector('.dock-row')).not.toBeNull();
    expect(right.querySelector('.dock-bsp-splitter')).not.toBeNull();
    expect(dm.resizeActiveStep(0.1)).toBe(true);
    expect(dm.toggleSplitDirection('outliner')).toBe(true);
    expect(right.querySelector('.dock-row')).toBeNull();
  });

  it('3. Applies calm magnetic edge alignment (no default ruler crosshairs, opt-in guides), honors Shift bypass, avoids top-viewport hijacking, and snaps on corner drop', () => {
    const { stage, dm } = setupStageAndDock();
    dm.setGapConfig({ outerGap: 4, snapThreshold: 14, magneticSnap: true });

    // Place 'blocks' floating at x=300, y=120, w=240, h=220 (right edge = 540)
    dm.float('blocks', { x: 300, y: 120, w: 240, h: 220 });
    // Place 'outliner' floating at x=600, y=120, w=240, h=220
    dm.float('outliner', { x: 600, y: 120, w: 240, h: 220 });

    const outlinerBar = dm.panel('outliner')!.querySelector('.dock-titlebar') as HTMLElement;
    // Start dragging 'outliner' at (610, 130) -> grab = { dx: 10, dy: 10 }
    outlinerBar.dispatchEvent({
      type: 'pointerdown',
      button: 0,
      pointerId: 1,
      clientX: 610,
      clientY: 130,
      target: outlinerBar,
    } as unknown as Event);

    // Move to clientX=556 -> raw x = 546, within 6px of 'blocks' right edge (540): gently snaps to x=540 WITHOUT drawing default ruler crosshairs!
    outlinerBar.dispatchEvent({
      type: 'pointermove',
      pointerId: 1,
      clientX: 556,
      clientY: 130,
      shiftKey: false,
    } as unknown as Event);
    expect(dm.state.outliner!.rect!.x).toBe(540);
    expect(stage.querySelectorAll('.dock-snap-guide').length).toBe(0);

    // Opting in to showSnapGuides renders subtle alignment guide lines
    dm.setShowSnapGuides(true);
    outlinerBar.dispatchEvent({
      type: 'pointermove',
      pointerId: 1,
      clientX: 556,
      clientY: 130,
      shiftKey: false,
    } as unknown as Event);
    expect(dm.state.outliner!.rect!.x).toBe(540);
    expect(stage.querySelectorAll('.dock-snap-guide').length).toBeGreaterThan(0);

    // Hold Shift at the exact same pointer -> bypasses magnetic snap (x = 546) and clears guides!
    outlinerBar.dispatchEvent({
      type: 'pointermove',
      pointerId: 1,
      clientX: 556,
      clientY: 130,
      shiftKey: true,
    } as unknown as Event);
    expect(dm.state.outliner!.rect!.x).toBe(546);
    expect(stage.querySelectorAll('.dock-snap-guide').length).toBe(0);

    // Drag near top of 3D viewport (clientX=500, clientY=12) without Alt -> NEVER hijacks top half of viewport!
    const snapPreview = stage.querySelector('.dock-snap-preview') as HTMLElement;
    outlinerBar.dispatchEvent({
      type: 'pointermove',
      pointerId: 1,
      clientX: 500,
      clientY: 12,
      shiftKey: false,
      altKey: false,
    } as unknown as Event);
    expect(snapPreview.hidden).toBe(true);

    // Drag into top-left corner (clientX=12, clientY=12) without Shift -> shows quarter-tl preview & snaps on drop!
    outlinerBar.dispatchEvent({
      type: 'pointermove',
      pointerId: 1,
      clientX: 12,
      clientY: 12,
      shiftKey: false,
    } as unknown as Event);
    expect(snapPreview.hidden).toBe(false);
    expect(snapPreview.dataset.snapKind).toBe('quarter-tl');

    outlinerBar.dispatchEvent({
      type: 'pointerup',
      pointerId: 1,
      clientX: 12,
      clientY: 12,
    } as unknown as Event);
    expect(snapPreview.hidden).toBe(true);
    expect(dm.state.outliner!.rect!.x).toBe(4);
    expect(dm.state.outliner!.rect!.y).toBe(4);
    expect(dm.state.outliner!.rect!.w).toBeLessThan(610);
    expect(dm.state.outliner!.rect!.h).toBeLessThan(410);
  });

  it('4. Migrates legacy v2 layouts, applies built-in & captured custom presets, and cleans up on destroy()', () => {
    const key = 'migrated-ws';
    saveDockLayout(key, {
      blocks: { mode: 'floating', order: 1, rect: { x: 80, y: 90, w: 280, h: 260 } },
    });

    const { dm, left } = setupStageAndDock(key);
    dm.restore();
    expect(dm.isFloating('blocks')).toBe(true);
    expect(dm.state.blocks!.rect).toEqual({ x: 80, y: 90, w: 280, h: 260 });

    // Capture current state as custom preset, reset to default, then re-apply custom preset
    const savedPreset = dm.captureAsPreset('Floating Blocks Workspace');
    expect(listLayoutPresets().some((p) => p.id === savedPreset.id)).toBe(true);

    expect(dm.applyLayoutPreset('default-studio')).toBe(true);
    expect(dm.isFloating('blocks')).toBe(false);
    expect(dm.panel('blocks')!.parentElement).toBe(left);

    expect(dm.applyLayoutPreset('wide-3d')).toBe(true);
    expect(left.classList.contains('dock-zone-empty')).toBe(true);

    expect(dm.applyLayoutPreset(savedPreset.id)).toBe(true);
    expect(dm.isFloating('blocks')).toBe(true);
    expect(dm.state.blocks!.rect).toEqual({ x: 80, y: 90, w: 280, h: 260 });

    // Detaching multiple panels without explicit rects staggers positions so titlebars do not overlap
    dm.resetLayout();
    dm.float('blocks');
    dm.float('outliner');
    dm.float('inspector');
    const rBlocks = dm.state.blocks!.rect!;
    const rOutliner = dm.state.outliner!.rect!;
    const rInspector = dm.state.inspector!.rect!;
    expect(Math.hypot(rBlocks.x - rOutliner.x, rBlocks.y - rOutliner.y)).toBeGreaterThanOrEqual(24);
    expect(Math.hypot(rOutliner.x - rInspector.x, rOutliner.y - rInspector.y)).toBeGreaterThanOrEqual(24);

    dm.dockHome('blocks');
    dm.dockHome('outliner');
    dm.dockHome('inspector');
    expect(dm.isFloating('blocks')).toBe(false);
    expect(dm.isFloating('outliner')).toBe(false);
    expect(dm.isFloating('inspector')).toBe(false);

    dm.destroy();
  });

  it('5. Wires WorkspaceShell tiling keybinds (Alt+Arrows/F/M/V, input guard) and Window menu preset actions', () => {
    const winListeners = new Map<string, Set<(e: Event) => void>>();
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: unknown) => {
      const set = winListeners.get(type) ?? new Set<(e: Event) => void>();
      set.add(fn as (e: Event) => void);
      winListeners.set(type, set);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, fn: unknown) => {
      winListeners.get(type)?.delete(fn as (e: Event) => void);
    });
    (window as Window & { prompt?: () => string }).prompt = () => 'My Orbit Layout';

    const app = document.createElement('div');
    app.id = 'app';
    app.innerHTML = `
      <header>
        <div id="app-menubar"></div>
        <div id="doc-tabs"></div>
        <div id="ws-tabs">
          <button type="button" data-ws="mod">Mod</button>
          <button type="button" data-ws="studio">Studio</button>
          <button type="button" data-ws="ships" class="on">Ships</button>
        </div>
        <button type="button" id="ctx-mod-btn"><span id="ctx-mod-name"></span><span id="ctx-mod-cnt"></span></button>
        <input type="checkbox" id="chk-sync-mod" />
        <div id="hdr-search"><input type="text" id="hdr-cmd-search" /><div id="hdr-cmd-results"></div></div>
      </header>
      <div id="app-ribbon"></div>
      <div id="ws-stage">
        <div id="ws-mod"></div>
        <div id="ws-studio"></div>
        <div id="ws-ships" class="on">
          <aside class="left"><div class="box" id="sh-b1"><h2>Structure</h2></div></aside>
          <div id="view"></div>
          <aside class="right"><div class="box" id="sh-b2"><h2>Remap</h2></div></aside>
        </div>
      </div>
      <input type="file" id="in-gameset" style="display:none" />
      <input type="file" id="in-model" style="display:none" />
      <footer><span id="status"></span><span id="error"></span><span id="status-target-ver"></span></footer>
    `;
    document.body.appendChild(app);

    const store = new StudioStore();
    const registry = ensureBuiltinPluginsRegistered(new PluginRegistry());
    const pluginHost = new ToolkitPluginHost(registry);
    const fakeViewer = { setActive: vi.fn(), requestRender: vi.fn() } as unknown as Viewer;
    const fakeShips = {
      state: { syncModToShips: true, gameSet: { blocks: [], byId: new Map() }, placeId: '' },
      syncModToShipBuilder: vi.fn(),
      mountShipsChrome: vi.fn(),
      updateGameSetBadge: vi.fn(),
      toggleLeftSplitter: vi.fn(),
      toggleRightSplitter: vi.fn(),
      loadDemo: vi.fn(),
      renderPicker: vi.fn(),
    } as unknown as ShipBuilderController;

    const shell = createWorkspaceShell({
      store,
      viewer: fakeViewer,
      ships: fakeShips,
      initialNavPrefs: { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() },
      onStatus: () => {},
      onFail: () => {},
      pluginHost,
    });

    const shipsRoot = document.getElementById('ws-ships')!;
    const left = shipsRoot.querySelector('aside.left') as HTMLElement;
    const right = shipsRoot.querySelector('aside.right') as HTMLElement;
    const dm = new DockManager(shipsRoot, 'ships', { left, right });
    dm.register('sh-blocks', 'Structure', [shipsRoot.querySelector('#sh-b1') as HTMLElement]);
    dm.register('sh-remap', 'Remap', [shipsRoot.querySelector('#sh-b2') as HTMLElement]);
    shell.registerDockManager(dm, 'ships', { left, right });
    void shell.switchWorkspace('ships');

    const menus = mountAppMenusAndPalette({
      store,
      viewer: fakeViewer,
      ships: fakeShips,
      shell,
      openPreferences: () => false,
      openWelcomeFallback: () => {},
      loadDevGameSetSafe: async () => {},
      onStatus: () => {},
      onFail: () => {},
      pluginRegistry: registry,
      pluginHost,
    });

    const fireKey = (init: Partial<KeyboardEvent> & { target?: unknown }) => {
      const ev = {
        key: '',
        code: '',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        ...init,
      } as unknown as Event;
      for (const fn of winListeners.get('keydown') ?? []) fn(ev);
      return ev;
    };

    // Alt+ArrowRight moves focus from 'sh-blocks' to 'sh-remap'
    expect(dm.activePanelId).toBe('sh-blocks');
    fireKey({ key: 'ArrowRight', altKey: true, target: shipsRoot });
    expect(dm.activePanelId).toBe('sh-remap');

    // Editable input target blocks Alt+M from toggling monocle!
    const cmdInput = document.getElementById('hdr-cmd-search')!;
    fireKey({ key: 'm', code: 'KeyM', altKey: true, target: cmdInput });
    expect(dm.isMonocle()).toBe(false);

    // Non-input target: Alt+M toggles monocle on, Alt+F floats active panel
    fireKey({ key: 'm', code: 'KeyM', altKey: true, target: shipsRoot });
    expect(dm.isMonocle('sh-remap')).toBe(true);
    fireKey({ key: 'm', code: 'KeyM', altKey: true, target: shipsRoot });
    expect(dm.isMonocle()).toBe(false);

    fireKey({ key: 'f', code: 'KeyF', altKey: true, target: shipsRoot });
    expect(dm.isFloating('sh-remap')).toBe(true);

    // Window menu: Save Current Window Layout as Preset -> adds custom preset to Window menu & Command Palette
    menus.triggerMenuAction('window:save-preset');
    expect(menus.buildPaletteCommands().some((c) => c.label.includes('My Orbit Layout'))).toBe(true);
    expect(
      Array.from(document.querySelectorAll<HTMLElement>('.mb-item')).some((el) =>
        (el.textContent ?? '').includes('My Orbit Layout'),
      ),
    ).toBe(true);

    menus.destroy();
    shell.destroy?.();
  });
});
