// Texture & UV editor markup: view switch, texture size, layers, cube map modes, UV face tools, paint options, tool
// rail, the 2D canvas and Quick Fill. Moved out of the workspace template so each window's markup lives on its own.
// Its behaviour is still wired by uv-editor-2d.ts, pixel-painter.ts and canvas-2d-renderer.ts through these ids; turning
// it into a full module panel needs the 2D renderer as a service first (docs/architecture/ui-modules.md, step 6).

import { SPACEBOX_FACE_LABEL, SPACEBOX_FACE_SHORT, UV_FACES } from '../../../core/uv-edit';
import { iconSvg } from '../../components/icons';

export interface TextureEditorViewOptions {
  /** `<option>`s of the texture size select. */
  sizeOptionsHtml: string;
  colorHex: string;
}

export function textureEditorHtml(o: TextureEditorViewOptions): string {
  return `
<div id="st-pane-uv" style="display:flex;flex-direction:column;flex:1;min-height:0">
  <div class="box" style="padding:4px 6px;">
    <div class="st-rowhead" style="margin-bottom:3px;">
      <h2>Texture &amp; UV</h2>
      <div class="seg" id="st-view-layout" title="Switch layout focus: 2D Canvas | Split 2D+3D | 3D Paint">
        <button type="button" data-view="2d">${iconSvg('view2d', 11)} 2D</button>
        <button type="button" data-view="split" class="on">${iconSvg('splitView', 11)} Split</button>
        <button type="button" data-view="3d">${iconSvg('view3d', 11)} 3D</button>
      </div>
      <select id="st-tex-size" title="Texture resolution">${o.sizeOptionsHtml}</select>
    </div>
    <div class="seg st-layers rb-hook" id="st-layers">
      <button type="button" data-layer="on" class="on" title="Daylight Active texture">Active</button>
      <button type="button" data-layer="off" title="Unpowered Inactive texture">Inactive</button>
      <button type="button" data-layer="em" title="Self-illuminated Glow mask">Emissions</button>
    </div>
    <div class="seg st-layers" id="st-uv-layer-pills">
      <button type="button" data-layer="on" class="on" title="Daylight Active layer">Active</button>
      <button type="button" data-layer="off" title="Unpowered Inactive layer">Inactive</button>
      <button type="button" data-layer="em" title="Self-illuminated Glow mask">Emissions</button>
    </div>
  </div>
  <div class="tp-cubebar" id="st-cube-map-bar">
    <span style="font-size:10px;color:var(--dim);font-weight:600;">CUBE MAP</span>
    <div class="seg" id="st-cubemap-seg">
      <button type="button" data-cubemap="single" title="One texture on all six faces. Switching here keeps the Forward face's art (asks first if other faces differ).">1-Face (All)</button>
      <button type="button" data-cubemap="six_face" title="Each face has its own texture, shown on an unfolded cross in the block's real proportions. Switching here copies every face 1:1, nothing is resized.">6-Face Cross</button>
      <button type="button" data-cubemap="custom" title="Free UV rectangles: place each face anywhere on the texture (Box Net, atlases). Switching here keeps the current UVs.">Custom UV</button>
    </div>
  </div>
  <div class="box" id="st-uv-edit-bar" style="padding:5px 6px;">
    <div class="chips" id="st-uv-surfaces" style="margin-bottom:4px;">
      ${UV_FACES.map((f) => `<button type="button" data-uvface="${f}" title="${SPACEBOX_FACE_LABEL[f]} (${f})">${SPACEBOX_FACE_SHORT[f]}</button>`).join('')}
    </div>
    <div class="chips" style="margin-bottom:4px;">
      <button type="button" data-uvact="rot" title="Rotate the face UV by 90 degrees">Rot 90</button>
      <button type="button" data-uvact="flipu" title="Mirror the face UV horizontally">Flip U</button>
      <button type="button" data-uvact="flipv" title="Mirror the face UV vertically">Flip V</button>
      <button type="button" data-uvact="full" title="Map the whole texture onto this surface">Fill</button>
      <select id="st-uv-mode" title="Per-face UV: every face has its own rectangle. Box UV: one unfolded net, dragging moves all faces.">
        <option value="face">Per-face UV</option><option value="box">Box UV</option>
      </select>
    </div>
    <div class="tp-uv-numrow" id="st-uv-numrow">
      <label title="Left pixel X"><span>X</span><input id="st-uv-x" type="number" step="1" /></label>
      <label title="Top pixel Y"><span>Y</span><input id="st-uv-y" type="number" step="1" /></label>
      <label title="Rect width in px"><span>W</span><input id="st-uv-w" type="number" step="1" min="1" /></label>
      <label title="Rect height in px"><span>H</span><input id="st-uv-h" type="number" step="1" min="1" /></label>
    </div>
    <div class="st-uvbar">
      <label><input id="st-uv-all" type="checkbox" /> Show All UVs</label>
      <span id="st-uv-face-info" class="muted mono" style="font-size:10px;"></span>
    </div>
  </div>
  <!-- One-row toolbar for the mode, built from command lists (studio-toolbars.ts). -->
  <div id="st-tex-toolbar"></div>
  <div class="tp-opts" id="st-paint-opts">
    <label class="tp-paint-only">Px
      <select id="st-brush" style="display:none"><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="5">5</option><option value="8">8</option></select>
      <input id="st-brush-px" type="number" min="1" max="16" value="1" style="width:36px;" title="Brush size (1..16 px)" />
    </label>
    <label class="tp-paint-only">Op <input id="st-opacity" type="range" min="5" max="100" step="5" value="100" /><span id="st-opacity-val" class="mono">100%</span></label>
    <label id="st-strength-wrap" class="tp-paint-only" style="display:none">Str <input id="st-strength" type="range" min="5" max="100" step="5" value="25" /></label>
    <button type="button" id="st-shade-dir" class="tp-paint-only" style="display:none" title="Toggle Lighten / Darken">Lighten</button>
    <label id="st-shape-fill-wrap" class="tp-paint-only" style="display:none"><input id="st-shape-fill" type="checkbox" /> Fill</label>
    <label class="tp-paint-only">Sym <select id="st-sym-mode" title="Mirror symmetry axis"><option value="off">Off</option><option value="h">H</option><option value="v">V</option><option value="quad">Quad</option></select></label>
    <label class="tp-paint-only" title="Preserve transparent pixels"><input id="st-lock-alpha" type="checkbox" /> Lock α</label>
    <label id="st-clip-face-wrap" class="tp-paint-only" title="Restrict brush strokes inside clicked face/UV rect"><input id="st-clip-face" type="checkbox" /> Clip Face</label>
    <label title="Show the parts' UV outlines on the texture"><input id="st-uv-vis" type="checkbox" checked /> UV</label>
    <label title="Show atlas tile guides on the texture"><input id="st-tiles-vis" type="checkbox" checked /> Tiles</label>
    <label><input id="st-grid2d-toggle" type="checkbox" checked /> Grid</label>
    <button type="button" id="st-compare-btn" title="Hold to compare against pre-edit texture">${iconSvg('compare', 11)} Compare</button>
    <label style="margin-left:auto;">Zoom <select id="st-zoom"><option value="fit" selected>Fit</option><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option><option value="4">4x</option><option value="6">6x</option><option value="8">8x</option><option value="12">12x</option><option value="16">16x</option><option value="24">24x</option><option value="32">32x</option></select></label>
  </div>
  <div class="tp-split">
    <div class="tp-rail" id="st-draw-tools">
      <button type="button" data-dtool="pencil" class="on" title="Brush [B]">${iconSvg('brush', 13)}</button>
      <button type="button" data-dtool="glow" title="Glow Pen: Active + Emissions + dimmed Inactive [G]">${iconSvg('glow', 13)}</button>
      <button type="button" data-dtool="eraser" title="Eraser [E]">${iconSvg('eraser', 13)}</button>
      <button type="button" data-dtool="fill" title="Bucket Fill [F]">${iconSvg('fill', 13)}</button>
      <button type="button" data-dtool="line" title="Line [L]">${iconSvg('lineTool', 13)}</button>
      <button type="button" data-dtool="rect" title="Rectangle [R]">${iconSvg('rectTool', 13)}</button>
      <button type="button" data-dtool="circle" title="Circle / Ellipse [O]">${iconSvg('circleTool', 13)}</button>
      <button type="button" data-dtool="shade" title="Lighten / Darken Shading Brush [S]">${iconSvg('shade', 13)}</button>
      <button type="button" data-dtool="noise" title="Noise / Texturize Brush [N]">${iconSvg('noise', 13)}</button>
      <button type="button" data-dtool="eyedropper" title="Eyedropper [I]">${iconSvg('eyedropper', 13)}</button>
      <button type="button" data-dtool="shift" title="Drag to shift/wrap texture pixels">${iconSvg('shift', 13)}</button>
    </div>
    <div class="tp-stage-col">
      <div class="st-canvas-wrap" id="st-canvas-wrap">
        <canvas id="st-canvas"></canvas>
        <div id="st-px-readout" class="muted mono" style="font-size:11px;margin-top:5px;text-align:center;min-height:15px"></div>
      </div>
    </div>
  </div>
  <input id="st-color" type="color" value="${o.colorHex}" style="display:none" />
  <div id="st-color-picker-host"></div>
  <div class="box rb-hook" id="st-quickfill-box">
    <div class="st-rowhead">
      <h2>Quick Fill</h2>
      <button id="st-auto-off" type="button" style="padding:2px 6px;font-size:10px" title="Generate dimmed Inactive map from Active layer">Gen Inactive</button>
    </div>
    <div class="chips">
      <button id="st-stamp-bevel" type="button">Bevel</button>
      <button id="st-stamp-rivets" type="button">Rivets</button>
      <button id="st-stamp-hazard" type="button">Hazard</button>
    </div>
  </div>
</div>`;
}
