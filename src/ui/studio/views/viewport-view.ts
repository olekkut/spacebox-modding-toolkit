// 3D viewport markup (the contents of `#st-vp-wrap`): mode and tool switches, snap / stick / gizmo space, camera buttons, the texture mini view,
// the Paint 3D quick bar and the display toggles. Moved out of the workspace template so each window's markup lives
// on its own. panels/viewport-panel.ts builds it; viewport.ts wires it.

import { escapeHtml } from '../../../core/syntax-highlight';
import { ribbonIconSvg } from '../../components/icons';

export interface ViewportViewOptions {
  snapOn: boolean;
  snapTitle: string;
  /** `<option>`s of the grid step select. */
  gridStepOptionsHtml: string;
  stickOn: boolean;
  /** Quick colour swatches of the Paint 3D bar. */
  swatchesHtml: string;
}

export function viewportHtml(o: ViewportViewOptions): string {
  return `
  <div id="st-vp-bar" class="st-vp-bar rb-hook">
    <div class="seg" id="st-mode" title="Edit: parts, faces and UV rectangles. Paint: brushes on the texture and the model.">
      <button type="button" data-mode="edit" class="on">Edit</button>
      <button type="button" data-mode="paint">Paint</button>
    </div>
    <div class="seg" id="st-vp-tools">
      <button type="button" data-vptool="translate" class="on" title="Move selected part [1]">Move</button>
      <button type="button" data-vptool="scale" title="Resize / scale selected part [2]">Resize</button>
      <button type="button" data-vptool="rotate" title="Rotate around Pivot Point [3]">Rotate</button>
      <button type="button" data-vptool="pivot" title="Move Pivot Point without shifting mesh [4]">Pivot</button>
      <button type="button" data-vptool="paint3d" title="Paint directly on 3D surface [5], RMB orbits">Paint 3D</button>
    </div>
  </div>
  <div class="st-vp-cams" id="st-cam-btns">
    <span class="st-snap-ctl" role="group" aria-label="Grid snap">
      <button type="button" id="st-snap-grid" class="${o.snapOn ? 'on' : ''}" aria-pressed="${o.snapOn}" title="${escapeHtml(o.snapTitle)}">Snap</button>
      <select id="st-snap-step" title="Grid step in blocks (1/16 = one texel)" aria-label="Grid step">${o.gridStepOptionsHtml}</select>
    </span>
    <button type="button" id="st-stick" class="${o.stickOn ? 'on' : ''}" aria-pressed="${o.stickOn}" title="Stick to surface: + Cube and + Cyl wait for a click on a face and place the new part flush on it">Stick</button>
    <button type="button" id="st-gizmo-space" aria-pressed="false" title="Gizmo axes: World. Click or press X for Local">World</button>
    <span class="st-vp-sep"></span>
    <button type="button" data-cam="fit" title="Frame the selected part (Fit)" aria-label="Fit">${ribbonIconSvg('fit', 14)}</button>
    <button type="button" data-cam="front">Front</button>
    <button type="button" data-cam="top">Top</button>
    <button type="button" data-cam="side">Side</button>
    <button type="button" data-cam="iso">Iso</button>
  </div>
  <div class="st-3d-mini" id="st-3d-mini">
    <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;color:var(--dim);">
      <span>Texture</span>
      <button type="button" id="st-3d-back-split" style="padding:0 5px;min-height:16px;font-size:9.5px;">Split</button>
    </div>
    <canvas id="st-mini-canvas" width="96" height="96"></canvas>
  </div>
  <div class="st-3d-quickbar" id="st-3d-quickbar">
    <span>Size</span>
    <button type="button" data-qsize="1" class="on">1</button><button type="button" data-qsize="2">2</button><button type="button" data-qsize="3">3</button><button type="button" data-qsize="5">5</button>
    <span class="st-sep"></span>
    <span>Opacity</span>
    <button type="button" data-qop="1" class="on">100%</button><button type="button" data-qop="0.75">75%</button><button type="button" data-qop="0.5">50%</button>
    <span class="st-sep"></span>
    <div class="st-swatches" style="margin:0;">${o.swatchesHtml}</div>
  </div>
  <div class="st-vp-dock rb-hook" id="st-vp-dock" role="toolbar" aria-label="Viewport display">
    <button type="button" id="st-wire-vis" title="Toggle 3D wireframe overlay">${ribbonIconSvg('wireframe', 14)}Wireframe</button>
    <button type="button" id="st-paint-grid" class="on" aria-pressed="true" title="Pixel grid on the model while painting, to place each pixel">${ribbonIconSvg('grid', 14)}Pixel Grid</button>
    <button type="button" id="st-grid-vis" class="on" title="Floor grid">${ribbonIconSvg('grid', 14)}Grid</button>
    <button type="button" id="st-cell-vis" class="on" title="1x1x1 Spacebox boundary box">${ribbonIconSvg('cellBounds', 14)}Cell Bounds</button>
    <button type="button" id="st-auto-rot" title="Turntable spin">${ribbonIconSvg('turntable', 14)}Turntable</button>
    <button type="button" id="st-prev-state" title="Toggle powered Active vs Inactive texture [T]">State: Active</button>
    <button type="button" id="st-door-test" title="Slide the door open and closed along its MoveDirection" style="display:none">${ribbonIconSvg('door', 14)}Test Open / Close</button>
  </div>
  <div id="st-vp-readout" class="st-vp-readout" style="display:none"></div>
`;
}
