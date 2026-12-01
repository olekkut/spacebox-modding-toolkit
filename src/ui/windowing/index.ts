// Public barrel for cohesive hybrid tiling & floating window UI helpers (`src/ui/windowing/*`).

export {
  createSnapOverlay,
  prefersReducedMotion,
  type SnapOverlayController,
} from './snap-overlay';

export {
  BSP_RATIO_MAX,
  BSP_RATIO_MIN,
  applyActivePanelHighlight,
  computeMaximizedRect,
  createBspSplitterElement,
} from './tile-interactions';

export {
  DEFAULT_WM_KEYBINDS,
  WM_RESIZE_STEP_DELTA,
  attachTilingKeybinds,
  formatKeyEventCombo,
  isEditableOrModalBlocked,
  type AttachTilingKeybindsOptions,
  type TilingKeybindActions,
} from './tiling-keybinds';
