// Extra block inspector sections that mirror the block JSON: transparency, front direction, texture fit,
// cell pixels, Frame / Sign / Door sections, and Sounds with its Footsteps array.
import type { StudioBlockMeta } from '../../core/model-studio';

type Esc = (v: string) => string;

const DOOR_DIRS = ['Up', 'Down', 'Left', 'Right', 'Forward', 'Back'];

const row = (label: string, control: string): string =>
  `<div class="dcc-prop-row"><span class="dcc-prop-label">${label}</span><div class="dcc-prop-val">${control}</div></div>`;

const sec = (title: string, body: string): string =>
  `<div class="dcc-sec-hdr"><span>${title}</span><span class="chev">▾</span></div><div class="dcc-sec-body dcc-prop-grid">${body}</div>`;

/** Rows appended to the core attribute grid. */
export function renderBlockCoreExtrasHtml(meta: StudioBlockMeta): string {
  const fd = meta.frontDirection ?? { x: 0, y: 0, z: 1 };
  const axis = (id: string, cls: string, ch: string, v: number) =>
    `<label class="st-axis ${cls}"><span>${ch}</span><input type="number" id="${id}" step="1" min="-1" max="1" value="${v}" /></label>`;
  return [
    row('IsTransparent', `<input type="checkbox" id="blk-transparent" ${meta.isTransparent ? 'checked' : ''} />`),
    row('FrontDirection', `<div class="dcc-vec3">${axis('blk-fd-x', 'ax', 'X', fd.x)}${axis('blk-fd-y', 'ay', 'Y', fd.y)}${axis('blk-fd-z', 'az', 'Z', fd.z)}</div>`),
    row('TextureFit', `<input type="checkbox" id="blk-texfit" ${meta.textureFit ? 'checked' : ''} />`),
    meta.cellPixels !== undefined ? row('CellPixels', `<input type="number" id="blk-cellpx" min="1" max="128" value="${meta.cellPixels}" />`) : '',
  ].join('');
}

/** Collapsible type-specific and Sounds sections. */
export function renderBlockExtraSectionsHtml(meta: StudioBlockMeta, esc: Esc): string {
  const out: string[] = [];
  if (meta.frame) {
    const f = meta.frame;
    out.push(sec(`Frame { ${Object.keys(f).length} }`,
      row('Width', `<input type="number" id="blk-frame-w" min="1" max="16" value="${f.Width ?? 1}" />`) +
      row('Height', `<input type="number" id="blk-frame-h" min="1" max="16" value="${f.Height ?? 1}" />`) +
      row(`Pictures [ ${(f.Pictures ?? []).length} ]`, `<textarea id="blk-frame-pics" rows="3" placeholder="one picture id per line">${esc((f.Pictures ?? []).join('\n'))}</textarea>`)));
  }
  if (meta.sign) {
    const g = meta.sign as Record<string, unknown>;
    out.push(sec(`Sign { ${Object.keys(g).length} }`,
      row('Width', `<input type="number" id="blk-sign-w" min="1" max="16" value="${Number(g.Width ?? 1)}" />`) +
      row('MaxLines', `<input type="number" id="blk-sign-lines" min="1" max="32" value="${Number(g.MaxLines ?? 1)}" />`) +
      row('MaxLineLength', `<input type="number" id="blk-sign-linelen" min="1" max="128" value="${Number(g.MaxLineLength ?? 16)}" />`) +
      row('TextColor', `<input type="text" id="blk-sign-color" value="${esc(String(g.TextColor ?? '#ffffff'))}" />`)));
  }
  if (meta.door) {
    const d = meta.door as Record<string, unknown>;
    out.push(sec(`Door { ${Object.keys(d).length} }`,
      row('MoveDirection', `<select id="blk-door-dir">${DOOR_DIRS.map((x) => `<option ${d.MoveDirection === x ? 'selected' : ''}>${x}</option>`).join('')}</select>`) +
      row('Speed', `<input type="number" id="blk-door-speed" step="0.1" min="0" value="${Number(d.Speed ?? 1)}" />`) +
      row('OpenTime', `<input type="number" id="blk-door-time" step="0.5" min="0" value="${Number(d.OpenTime ?? 3)}" />`) +
      row('AutoClose', `<input type="checkbox" id="blk-door-auto" ${d.AutoClose ? 'checked' : ''} />`) +
      row('OpenSound', `<input type="text" id="blk-door-opensnd" data-ref="sound" value="${esc(String(d.OpenSound ?? ''))}" />`) +
      row('CloseSound', `<input type="text" id="blk-door-closesnd" data-ref="sound" value="${esc(String(d.CloseSound ?? ''))}" />`)));
  }
  const s = meta.sounds ?? {};
  const steps = s.Footsteps ?? [];
  const sndRow = (label: string, id: string, v: unknown) => row(label, `<input type="text" id="${id}" data-ref="sound" value="${esc(String(v ?? ''))}" />`);
  out.push(sec(`Sounds { ${Object.keys(s).length} }`,
    sndRow('Place', 'blk-snd-place', s.Place) + sndRow('Destroy', 'blk-snd-destroy', s.Destroy) + sndRow('Working', 'blk-snd-working', s.Working) +
    sndRow('Open', 'blk-snd-open', s.Open) + sndRow('Close', 'blk-snd-close', s.Close) +
    row(`Footsteps [ ${steps.length} ]`, `<div style="display:flex;flex-direction:column;gap:2px;width:100%;">${steps.map((v, i) =>
      `<div style="display:flex;gap:4px;"><input type="text" class="blk-foot-in" data-ref="sound" data-idx="${i}" value="${esc(v)}" style="flex:1;" /><button type="button" class="blk-foot-del dcc-icon-btn" data-idx="${i}" title="Remove">x</button></div>`).join('')}
      <button type="button" id="blk-foot-add" class="dcc-icon-btn" style="align-self:flex-start;">+ Add element</button></div>`)));
  return out.join('');
}

export interface BlockExtraHooks {
  /** Marks the block dirty without re-rendering the inspector. */
  touch: () => void;
  /** Refreshes the 3D preview (transparency, front direction). */
  preview: () => void;
  /** Rebuilds the inspector (array length changed). */
  rerender: () => void;
}

export function bindBlockExtras(container: HTMLElement, meta: StudioBlockMeta, h: BlockExtraHooks): void {
  const $ = <T extends HTMLElement>(sel: string) => container.querySelector(sel) as T | null;
  const num = (sel: string, apply: (v: number) => void, after?: () => void) => {
    const el = $<HTMLInputElement>(sel);
    el?.addEventListener('input', () => { const v = Number(el.value); if (Number.isFinite(v)) { apply(v); h.touch(); after?.(); } });
  };
  const txt = (sel: string, apply: (v: string) => void) => {
    const el = $<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(sel);
    el?.addEventListener('input', () => { apply(el.value); h.touch(); });
    el?.addEventListener('change', () => { apply(el.value); h.touch(); });
  };
  const chk = (sel: string, apply: (v: boolean) => void, after?: () => void) => {
    const el = $<HTMLInputElement>(sel);
    el?.addEventListener('change', () => { apply(el.checked); h.touch(); after?.(); });
  };

  chk('#blk-transparent', (v) => { meta.isTransparent = v; }, h.preview);
  chk('#blk-texfit', (v) => { meta.textureFit = v; });
  num('#blk-cellpx', (v) => { meta.cellPixels = Math.max(1, Math.round(v)); });
  for (const [id, key] of [['#blk-fd-x', 'x'], ['#blk-fd-y', 'y'], ['#blk-fd-z', 'z']] as const) {
    num(id, (v) => { meta.frontDirection = { ...meta.frontDirection, [key]: v }; }, h.preview);
  }

  const frame = () => (meta.frame ??= {});
  num('#blk-frame-w', (v) => { frame().Width = Math.max(1, Math.round(v)); }, h.preview);
  num('#blk-frame-h', (v) => { frame().Height = Math.max(1, Math.round(v)); }, h.preview);
  txt('#blk-frame-pics', (v) => { frame().Pictures = v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); });

  const sign = () => (meta.sign ??= {});
  num('#blk-sign-w', (v) => { sign().Width = Math.max(1, Math.round(v)); }, h.preview);
  num('#blk-sign-lines', (v) => { sign().MaxLines = Math.max(1, Math.round(v)); });
  num('#blk-sign-linelen', (v) => { sign().MaxLineLength = Math.max(1, Math.round(v)); });
  txt('#blk-sign-color', (v) => { sign().TextColor = v; });

  const door = () => (meta.door ??= {});
  txt('#blk-door-dir', (v) => { door().MoveDirection = v; });
  num('#blk-door-speed', (v) => { door().Speed = v; });
  num('#blk-door-time', (v) => { door().OpenTime = v; });
  chk('#blk-door-auto', (v) => { door().AutoClose = v; });
  txt('#blk-door-opensnd', (v) => { door().OpenSound = v; });
  txt('#blk-door-closesnd', (v) => { door().CloseSound = v; });

  const sounds = () => (meta.sounds ??= {});
  const snd = (sel: string, key: 'Place' | 'Destroy' | 'Working' | 'Open' | 'Close') =>
    txt(sel, (v) => { if (v) sounds()[key] = v; else delete sounds()[key]; });
  snd('#blk-snd-place', 'Place'); snd('#blk-snd-destroy', 'Destroy'); snd('#blk-snd-working', 'Working');
  snd('#blk-snd-open', 'Open'); snd('#blk-snd-close', 'Close');
  container.querySelectorAll<HTMLInputElement>('.blk-foot-in').forEach((el) => {
    el.addEventListener('input', () => {
      const i = Number(el.dataset.idx);
      const list = (sounds().Footsteps ??= []);
      if (i >= 0 && i < list.length) { list[i] = el.value; h.touch(); }
    });
  });
  container.querySelectorAll<HTMLElement>('.blk-foot-del').forEach((el) => {
    el.addEventListener('click', () => {
      (sounds().Footsteps ??= []).splice(Number(el.dataset.idx), 1);
      h.touch();
      h.rerender();
    });
  });
  $('#blk-foot-add')?.addEventListener('click', () => {
    (sounds().Footsteps ??= []).push('');
    h.touch();
    h.rerender();
  });
}
