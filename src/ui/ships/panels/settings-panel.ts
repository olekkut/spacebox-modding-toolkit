// Ship Builder settings column (docs/architecture/ui-modules.md, Ship Builder step 3): the block picker, the profile and
// extensions, the cross-section and the structure info. It builds its own DOM in the right column; the builder binds
// the controls once it is mounted (their logic moves here in a later step, box by box).

import type { PanelDef } from '../../workspace/panel';

const MARKUP = `<div class="box">
  <h2 id="pick-title">Remap</h2>
  <div class="muted" id="pick-sub">Select a block on the left or click it in the 3D view.</div>
  <div class="chips" id="remap-chips">
    <button id="btn-auto" disabled>Automatic</button>
    <button id="btn-air" disabled>Make Air</button>
    <button id="btn-reset-rules" style="display:none">Reset all remaps</button>
    <label><input id="chk-isolate" type="checkbox" /> Show only this</label>
  </div>
  <div class="chips"><label><input id="chk-multi" type="checkbox" /> Show multi-block</label></div>
  <div id="place-ctl"></div>
  <div id="states"></div>
  <div id="picker"></div>
</div>
<div class="box">
  <h2>Profile</h2>
  <label class="f">Target <select id="sel-profile"><option value="ship">Spaceship / station</option><option value="asteroid">Asteroid / terrain</option></select></label>
  <div class="ext-row"><label><input id="chk-chroma" type="checkbox" />ChromaHull Colors (16)</label><button id="btn-chroma-zip" title="Download ChromaHull Extension (.zip)">.zip</button></div>
  <div class="ext-row"><label><input id="chk-aero" type="checkbox" />AeroShapes Slopes</label><button id="btn-aero-zip" title="Download AeroShapes Extension (.zip)">.zip</button></div>
  <div class="ext-row"><label><input id="chk-doors" type="checkbox" />Blast Doors</label><button id="btn-doors-zip" title="Download Blast Doors Extension (.zip)">.zip</button></div>
  <div id="shapes"></div>
</div>
<div class="box">
  <h2>Cross-section (source coordinates)</h2>
  <div class="crop" id="crop"></div>
  <div class="chips"><button id="btn-crop-reset">Reset</button></div>
  <label class="f"><span>Hollow</span><span><input id="chk-hollow" type="checkbox" /> thickness <input id="num-hollow" type="number" min="1" max="3" value="1" aria-label="Hollow wall thickness" /></span></label>
  <label class="f"><span>Mirror Z</span><input id="chk-flip" type="checkbox" /></label>
</div>
<div class="box">
  <h2>Structure info</h2>
  <label class="f">Name <input id="meta-name" type="text" /></label>
  <label class="f">Author <input id="meta-author" type="text" /></label>
  <label class="f">Description <input id="meta-desc" type="text" /></label>
</div>`;

export function settingsPanel(): PanelDef {
  return {
    id: 'ships.settings',
    title: 'Settings',
    defaultZone: 'right',
    mount(host) {
      host.innerHTML = MARKUP;
      return { dispose: () => { host.innerHTML = ''; } };
    },
  };
}
