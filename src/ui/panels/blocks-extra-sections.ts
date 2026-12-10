// Structured DCC inspector sections & bindings for Spacebox BlockJSON (0.1.5.1 + all 22 Spacebox 0.1.6 sections/fields).
import { escapeHtml } from '../../core/syntax-highlight';
import { BLOCK_COMPONENT_IDS, type BlockRGBColor } from '../../core/blocks';
import type { StudioBlockMeta } from '../../core/model-studio';
import { getVersionProfile, isFieldAvailableInVersion, type SpaceboxVersionId } from '../../schema/versions';

type Esc = (v: string) => string;

const DOOR_DIRS = ['Up', 'Down', 'Left', 'Right', 'Forward', 'Back'] as const;
const CHARGER_RESOURCES = ['power', 'health', 'oxygen'] as const;

const OPTIONAL_016_SECTIONS: ReadonlyArray<{ key: string; label: string; defaults: () => Record<string, unknown> }> = [
  { key: 'Airlock', label: 'Airlock', defaults: () => ({ Range: 2, PullSeconds: 1.5, PowerShare: 300 }) },
  { key: 'Assembler', label: 'Assembler', defaults: () => ({ CraftTime: 4, Power: 20, InputSlots: 6, OutputSlots: 2 }) },
  { key: 'Charger', label: 'Charger', defaults: () => ({ Resource: 'power', Capacity: 200, Rate: 25 }) },
  { key: 'Consumer', label: 'Consumer', defaults: () => ({ Power: 10 }) },
  { key: 'Dispenser', label: 'Dispenser', defaults: () => ({ Cooldown: 0.5, DropSpeed: 4 }) },
  { key: 'FuelPort', label: 'FuelPort', defaults: () => ({ FuelItem: 'fuel_canister', UnitsPerItem: 100 }) },
  { key: 'Gyroscope', label: 'Gyroscope', defaults: () => ({ Torque: 40, Power: 12 }) },
  { key: 'Neon', label: 'Neon', defaults: () => ({ DefaultColor: 'cyan' }) },
  { key: 'RepairBench', label: 'RepairBench', defaults: () => ({ Power: 25 }) },
  { key: 'Repellent', label: 'Repellent', defaults: () => ({ Radius: 24, Mobs: ['mineral_parasite'] }) },
  { key: 'Seat', label: 'Seat', defaults: () => ({ Height: 0.48 }) },
  { key: 'Sorter', label: 'Sorter', defaults: () => ({ TransferInterval: 0.25, Power: 10, FilterSlots: 6, InputSides: ['Down'] }) },
  { key: 'Spotlight', label: 'Spotlight', defaults: () => ({ Power: 8, Range: 40, BeamLength: 40, Angle: 20, Intensity: 1.4 }) },
  { key: 'Tank', label: 'Tank', defaults: () => ({ Capacity: 1000, FuelItem: 'fuel_canister', UnitsPerItem: 100 }) },
  { key: 'Gravity', label: 'Gravity', defaults: () => ({ Radius: 32, Strength: 9.81, Power: 200, PlayerGravityScale: 2.5 }) },
];

export type StudioBlockMeta016Compat = StudioBlockMeta & {
  airlock?: Record<string, unknown>;
  assembler?: Record<string, unknown>;
  charger?: Record<string, unknown>;
  consumer?: Record<string, unknown>;
  dispenser?: Record<string, unknown>;
  fuelPort?: Record<string, unknown>;
  gravity?: Record<string, unknown>;
  gyroscope?: Record<string, unknown>;
  neon?: Record<string, unknown>;
  repairBench?: Record<string, unknown>;
  repellent?: Record<string, unknown>;
  seat?: Record<string, unknown>;
  sorter?: Record<string, unknown>;
  spotlight?: Record<string, unknown>;
  tank?: Record<string, unknown>;
  components?: string[];
  climbable?: boolean;
  facesPlayer?: boolean;
  glowsWhenDropped?: boolean;
  rotatable?: boolean;
  senseColor?: unknown;
  steps?: boolean;
  upright?: boolean;
  customParams?: Record<string, unknown>;
};

export type StudioBlockSecPropKey =
  | 'airlock'
  | 'assembler'
  | 'charger'
  | 'consumer'
  | 'dispenser'
  | 'fuelPort'
  | 'gravity'
  | 'gyroscope'
  | 'neon'
  | 'repairBench'
  | 'repellent'
  | 'seat'
  | 'sorter'
  | 'spotlight'
  | 'tank';

const SEC_META_PROP: Readonly<Record<string, StudioBlockSecPropKey>> = {
  Airlock: 'airlock',
  Assembler: 'assembler',
  Charger: 'charger',
  Consumer: 'consumer',
  Dispenser: 'dispenser',
  FuelPort: 'fuelPort',
  Gravity: 'gravity',
  Gyroscope: 'gyroscope',
  Neon: 'neon',
  RepairBench: 'repairBench',
  Repellent: 'repellent',
  Seat: 'seat',
  Sorter: 'sorter',
  Spotlight: 'spotlight',
  Tank: 'tank',
};

const BOOL_META_PROP: Readonly<Record<string, 'rotatable' | 'upright' | 'facesPlayer' | 'steps' | 'climbable' | 'glowsWhenDropped'>> = {
  Rotatable: 'rotatable',
  Upright: 'upright',
  FacesPlayer: 'facesPlayer',
  Steps: 'steps',
  Climbable: 'climbable',
  GlowsWhenDropped: 'glowsWhenDropped',
};

function isRec(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function ensureRaw(meta: StudioBlockMeta): Record<string, unknown> {
  if (!isRec(meta.rawBlockJson)) {
    meta.rawBlockJson = {};
  }
  return meta.rawBlockJson;
}

function getSec(meta: StudioBlockMeta016Compat, key: string): Record<string, unknown> | undefined {
  const prop = SEC_META_PROP[key];
  if (prop && isRec(meta[prop])) {
    return meta[prop] as Record<string, unknown>;
  }
  const raw = isRec(meta.rawBlockJson) ? meta.rawBlockJson : undefined;
  const v = raw?.[key];
  return isRec(v) ? v : undefined;
}

function ensureSec(
  meta: StudioBlockMeta016Compat,
  key: string,
  fallback: Record<string, unknown> = {},
): Record<string, unknown> {
  const raw = ensureRaw(meta);
  const prop = SEC_META_PROP[key];
  const existing = (prop && isRec(meta[prop]) ? (meta[prop] as Record<string, unknown>) : undefined)
    ?? (isRec(raw[key]) ? (raw[key] as Record<string, unknown>) : undefined);
  const target = existing ?? (JSON.parse(JSON.stringify(fallback)) as Record<string, unknown>);
  raw[key] = target;
  if (prop) {
    meta[prop] = target;
  }
  return target;
}

function deleteSec(meta: StudioBlockMeta016Compat, key: string): void {
  if (isRec(meta.rawBlockJson)) delete meta.rawBlockJson[key];
  const prop = SEC_META_PROP[key];
  if (prop) delete meta[prop];
}

function rgbToHex(c: Partial<BlockRGBColor> | undefined, fallback = '#ffffff'): string {
  if (!c || typeof c !== 'object') return fallback;
  const ch = (v: unknown) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0');
  return `#${ch(c.r)}${ch(c.g)}${ch(c.b)}`;
}

const row = (label: string, control: string, helpField?: string, helpSection?: string): string =>
  `<div class="dcc-prop-row"${helpField ? ` data-help-field="${helpField}"` : ''}${helpSection ? ` data-help-section="${helpSection}"` : ''}><span class="dcc-prop-label">${label}</span><div class="dcc-prop-val">${control}</div></div>`;

const sec = (title: string, body: string, helpSection?: string, removeKey?: string): string =>
  `<div class="dcc-sec-hdr"><span>${title}</span><span style="display:inline-flex;align-items:center;gap:4px;">${
    removeKey
      ? `<button type="button" class="blk-sec-remove dcc-icon-btn" data-sec="${removeKey}" title="Remove ${removeKey} section" style="padding:0 4px;font-size:10px;">Remove</button>`
      : ''
  }<span class="chev">▾</span></span></div><div class="dcc-sec-body dcc-prop-grid"${helpSection ? ` data-help-section="${helpSection}"` : ''}>${body}</div>`;

/** Resolves effective Spacebox block Type string (preserving 0.1.6 rawType when present). */
export function effectiveBlockType(meta: StudioBlockMeta): string {
  const raw = typeof meta.rawType === 'string' && meta.rawType.trim() ? meta.rawType.trim().toLowerCase() : '';
  const studio = typeof meta.type === 'string' && meta.type.trim() ? meta.type.trim().toLowerCase() : '';
  if (raw) return raw;
  // 'cube' is the editor's own word for a plain block; the game calls a block without a Type 'block'.
  return studio && studio !== 'cube' ? studio : 'block';
}

/** What draws the block: its own .obj, a shape the game builds in, or the standard cube. */
function modelSummary(meta: StudioBlockMeta): string {
  const raw = isRec(meta.rawBlockJson) ? meta.rawBlockJson : {};
  const model = typeof raw.Model === 'string' ? raw.Model.trim() : '';
  if (!model) return '';
  if (meta.modelObj) return `${model} (Models/Blocks/${model}.obj)`;
  if (model.toLowerCase() === 'sign_plate') return `${model} (thin plate, built into the game)`;
  return `${model} (model file not in this GameSet)`;
}

/** Rows appended to the core attribute grid. */
export function renderBlockCoreExtrasHtml(meta: StudioBlockMeta): string {
  const fd = meta.frontDirection ?? { x: 0, y: 0, z: 1 };
  const axis = (id: string, cls: string, ch: string, v: number) =>
    `<label class="st-axis ${cls}"><span>${ch}</span><input type="number" id="${id}" step="1" min="-1" max="1" value="${v}" /></label>`;
  const model = modelSummary(meta);
  return [
    model ? row('Model', `<input type="text" id="blk-model" readonly value="${escapeHtml(model)}" />`, 'Model') : '',
    row('IsTransparent', `<input type="checkbox" id="blk-transparent" ${meta.isTransparent ? 'checked' : ''} />`, 'IsTransparent'),
    row('FrontDirection', `<div class="dcc-vec3">${axis('blk-fd-x', 'ax', 'X', fd.x)}${axis('blk-fd-y', 'ay', 'Y', fd.y)}${axis('blk-fd-z', 'az', 'Z', fd.z)}</div>`, 'FrontDirection'),
    row('TextureFit', `<input type="checkbox" id="blk-texfit" ${meta.textureFit ? 'checked' : ''} />`, 'TextureFit'),
    meta.cellPixels !== undefined ? row('CellPixels', `<input type="number" id="blk-cellpx" min="1" max="128" value="${escapeHtml(meta.cellPixels)}" />`, 'CellPixels') : '',
  ].join('');
}

/** Collapsible type-specific, Spacebox 0.1.6 section, and Sounds inspectors. */
export function renderBlockExtraSectionsHtml(
  meta: StudioBlockMeta,
  esc: Esc,
  targetVersion: SpaceboxVersionId = '0.1.5.1',
): string {
  const out: string[] = [];
  const m016: StudioBlockMeta016Compat = meta;
  const bType = effectiveBlockType(meta);
  const raw = isRec(meta.rawBlockJson) ? meta.rawBlockJson : {};
  const rawComps = Array.isArray(m016.components) ? m016.components : Array.isArray(raw.Components) ? raw.Components : [];
  const comps = rawComps.filter((x): x is string => typeof x === 'string');
  const is016 = isFieldAvailableInVersion('Rotatable', 'block', targetVersion);

  // Frame
  if (meta.frame || bType === 'frame') {
    const f = meta.frame ?? (isRec(raw.Frame) ? raw.Frame : {});
    const pics = Array.isArray(f.Pictures) ? f.Pictures.filter((x): x is string => typeof x === 'string') : [];
    out.push(sec(`Frame { ${Object.keys(f).length} }`,
      row('Width', `<input type="number" id="blk-frame-w" min="1" max="16" value="${Number(f.Width ?? 1)}" />`, 'Width') +
      row('Height', `<input type="number" id="blk-frame-h" min="1" max="16" value="${Number(f.Height ?? 1)}" />`, 'Height') +
      row(`Pictures [ ${pics.length} ]`, `<textarea id="blk-frame-pics" rows="3" placeholder="one picture id per line">${esc(pics.join('\n'))}</textarea>`, 'Pictures'),
      'Frame'));
  }

  // Sign
  if (meta.sign || bType === 'sign' || bType === 'neonsign') {
    const g = (meta.sign ?? (isRec(raw.Sign) ? raw.Sign : {})) as Record<string, unknown>;
    out.push(sec(`Sign { ${Object.keys(g).length} }`,
      row('Width', `<input type="number" id="blk-sign-w" min="1" max="16" value="${Number(g.Width ?? 1)}" />`, 'Width') +
      row('MaxLines', `<input type="number" id="blk-sign-lines" min="1" max="32" value="${Number(g.MaxLines ?? 1)}" />`, 'MaxLines') +
      row('MaxLineLength', `<input type="number" id="blk-sign-linelen" min="1" max="128" value="${Number(g.MaxLineLength ?? 16)}" />`, 'MaxLineLength') +
      row('TextColor', `<input type="text" id="blk-sign-color" value="${esc(String(g.TextColor ?? '#ffffff'))}" />`, 'TextColor'),
      'Sign'));
  }

  // Door (0.1.5.1 + 0.1.6 extensions)
  if (meta.door || isRec(raw.Door) || bType === 'door') {
    const d = (meta.door ?? (isRec(raw.Door) ? raw.Door : {})) as Record<string, unknown>;
    const slideDirs = Array.isArray(d.SlideDirections)
      ? d.SlideDirections.filter((x): x is string => typeof x === 'string')
      : [];
    const has016DoorFields =
      is016 ||
      d.AutoCloseMode !== undefined ||
      d.PowerUsage !== undefined ||
      d.OpenInPlace !== undefined ||
      d.Key !== undefined ||
      d.NeedsPower !== undefined ||
      d.Split !== undefined ||
      slideDirs.length > 0;
    const mode = typeof d.AutoCloseMode === 'string' ? d.AutoCloseMode : '';
    const v016DoorHtml = has016DoorFields
      ? row('AutoCloseMode', `<select id="blk-v016-door-autoclose">
          <option value="" ${mode === '' ? 'selected' : ''}>(unset)</option>
          <option value="powered" ${mode === 'powered' ? 'selected' : ''}>powered</option>
          <option value="never" ${mode === 'never' ? 'selected' : ''}>never</option>
          <option value="always" ${mode === 'always' ? 'selected' : ''}>always</option>
        </select>`, 'AutoCloseMode') +
        row('PowerUsage', `<input type="number" id="blk-door-power" min="0" step="1" value="${Number(d.PowerUsage ?? 0)}" />`, 'PowerUsage') +
        row('NeedsPower', `<input type="checkbox" id="blk-door-needspower" ${d.NeedsPower ? 'checked' : ''} />`, 'NeedsPower') +
        row('OpenInPlace', `<input type="checkbox" id="blk-door-inplace" ${d.OpenInPlace ? 'checked' : ''} />`, 'OpenInPlace') +
        row('Split', `<input type="checkbox" id="blk-door-split" ${d.Split ? 'checked' : ''} />`, 'Split') +
        row('Key', `<input type="text" id="blk-door-key" value="${esc(String(d.Key ?? ''))}" placeholder="optional key item id" />`, 'Key') +
        row('SlideDirections', `<div style="display:flex;flex-wrap:wrap;gap:6px;">${DOOR_DIRS.map(
          (dir) => `<label style="display:inline-flex;align-items:center;gap:3px;font-size:10.5px;"><input type="checkbox" class="blk-door-slide-chk" data-dir="${dir}" ${slideDirs.includes(dir) ? 'checked' : ''} />${dir}</label>`,
        ).join('')}</div>`, 'SlideDirections')
      : '';
    out.push(sec(`Door { ${Object.keys(d).length} }`,
      row('MoveDirection', `<select id="blk-door-dir">${DOOR_DIRS.map((x) => `<option value="${x}" ${d.MoveDirection === x ? 'selected' : ''}>${x}</option>`).join('')}</select>`, 'MoveDirection') +
      row('Speed', `<input type="number" id="blk-door-speed" step="0.1" min="0" value="${Number(d.Speed ?? 1)}" />`, 'Speed') +
      row('OpenTime', `<input type="number" id="blk-door-time" step="0.5" min="0" value="${Number(d.OpenTime ?? 3)}" />`, 'OpenTime') +
      row('AutoClose', `<input type="checkbox" id="blk-door-auto" ${d.AutoClose ? 'checked' : ''} />`, 'AutoClose') +
      row('OpenSound', `<input type="text" id="blk-door-opensnd" data-ref="sound" value="${esc(String(d.OpenSound ?? ''))}" />`, 'OpenSound') +
      row('CloseSound', `<input type="text" id="blk-door-closesnd" data-ref="sound" value="${esc(String(d.CloseSound ?? ''))}" />`, 'CloseSound') +
      v016DoorHtml,
      'Door'));
  }

  // Airlock
  if (bType === 'airlock' || getSec(meta, 'Airlock')) {
    const a = getSec(meta, 'Airlock') ?? { Range: 2, PullSeconds: 1.5, PowerShare: 300 };
    const ps = typeof a.PowerShare === 'boolean' ? (a.PowerShare ? 300 : 0) : Number(a.PowerShare ?? 300);
    out.push(sec('Airlock Configuration',
      row('Range', `<input type="number" id="blk-airlock-range" step="0.5" min="0" value="${Number(a.Range ?? 2)}" />`, 'Range') +
      row('PullSeconds', `<input type="number" id="blk-airlock-pull" step="0.1" min="0" value="${Number(a.PullSeconds ?? 1.5)}" />`, 'PullSeconds') +
      row('PowerShare', `<input type="number" id="blk-airlock-power" step="10" min="0" value="${ps}" />`, 'PowerShare'),
      'Airlock', bType === 'airlock' ? undefined : 'Airlock'));
  }

  // Assembler
  if (bType === 'assembler' || comps.includes('assembler') || getSec(meta, 'Assembler')) {
    const a = getSec(meta, 'Assembler') ?? { CraftTime: 4, Power: 20, InputSlots: 6, OutputSlots: 2 };
    out.push(sec('Assembler Configuration',
      row('CraftTime', `<input type="number" id="blk-asm-time" step="0.25" min="0.05" value="${Number(a.CraftTime ?? 4)}" />`, 'CraftTime') +
      row('Power', `<input type="number" id="blk-asm-power" step="1" min="0" value="${Number(a.Power ?? 20)}" />`, 'Power') +
      row('InputSlots', `<input type="number" id="blk-asm-in" step="1" min="1" max="32" value="${Number(a.InputSlots ?? 6)}" />`, 'InputSlots') +
      row('OutputSlots', `<input type="number" id="blk-asm-out" step="1" min="1" max="16" value="${Number(a.OutputSlots ?? 2)}" />`, 'OutputSlots'),
      'Assembler', bType === 'assembler' ? undefined : 'Assembler'));
  }

  // Charger
  if (bType === 'charger' || getSec(meta, 'Charger')) {
    const c = getSec(meta, 'Charger') ?? { Resource: 'power', Capacity: 200, Rate: 25 };
    const curRes = typeof c.Resource === 'string' && c.Resource ? c.Resource : 'power';
    const resOpts = CHARGER_RESOURCES.includes(curRes as (typeof CHARGER_RESOURCES)[number])
      ? CHARGER_RESOURCES
      : [curRes, ...CHARGER_RESOURCES];
    out.push(sec('Charger Configuration',
      row('Resource', `<select id="blk-chg-resource">${resOpts.map((r) => `<option value="${esc(r)}" ${r === curRes ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>`, 'Resource') +
      row('Capacity', `<input type="number" id="blk-chg-cap" step="10" min="0" value="${Number(c.Capacity ?? 200)}" />`, 'Capacity') +
      row('Rate', `<input type="number" id="blk-chg-rate" step="1" min="0" value="${Number(c.Rate ?? 25)}" />`, 'Rate') +
      row('StartSound', `<input type="text" id="blk-chg-startsnd" data-ref="sound" value="${esc(String(c.StartSound ?? ''))}" />`, 'StartSound') +
      row('ChargeSound', `<input type="text" id="blk-chg-chargesnd" data-ref="sound" value="${esc(String(c.ChargeSound ?? ''))}" />`, 'ChargeSound') +
      row('EmptySound', `<input type="text" id="blk-chg-emptysnd" data-ref="sound" value="${esc(String(c.EmptySound ?? ''))}" />`, 'EmptySound'),
      'Charger', bType === 'charger' ? undefined : 'Charger'));
  }

  // Consumer
  if (bType === 'consumer' || comps.includes('consumer') || getSec(meta, 'Consumer')) {
    const c = getSec(meta, 'Consumer') ?? { Power: 10 };
    out.push(sec('Consumer Configuration',
      row('Power', `<input type="number" id="blk-cons-power" step="1" min="0" value="${Number(c.Power ?? 10)}" />`, 'Power'),
      'Consumer', bType === 'consumer' ? undefined : 'Consumer'));
  }

  // Dispenser
  if (comps.includes('dispenser') || getSec(meta, 'Dispenser')) {
    const d = getSec(meta, 'Dispenser') ?? { Cooldown: 0.5, DropSpeed: 4 };
    out.push(sec('Dispenser Configuration',
      row('Cooldown', `<input type="number" id="blk-disp-cd" step="0.1" min="0" value="${Number(d.Cooldown ?? 0.5)}" />`, 'Cooldown') +
      row('DropSpeed', `<input type="number" id="blk-disp-speed" step="0.5" min="0" value="${Number(d.DropSpeed ?? 4)}" />`, 'DropSpeed') +
      row('Sound', `<input type="text" id="blk-disp-snd" data-ref="sound" value="${esc(String(d.Sound ?? ''))}" />`, 'Sound') +
      row('EmptySound', `<input type="text" id="blk-disp-emptysnd" data-ref="sound" value="${esc(String(d.EmptySound ?? ''))}" />`, 'EmptySound'),
      'Dispenser', 'Dispenser'));
  }

  // FuelPort
  if (bType === 'fuelport' || getSec(meta, 'FuelPort')) {
    const fp = getSec(meta, 'FuelPort') ?? { FuelItem: 'fuel_canister', UnitsPerItem: 100 };
    out.push(sec('FuelPort Configuration',
      row('FuelItem', `<input type="text" id="blk-fp-item" value="${esc(String(fp.FuelItem ?? ''))}" placeholder="fuel_canister" />`, 'FuelItem') +
      row('UnitsPerItem', `<input type="number" id="blk-fp-units" step="1" min="1" value="${Number(fp.UnitsPerItem ?? 100)}" />`, 'UnitsPerItem'),
      'FuelPort', bType === 'fuelport' ? undefined : 'FuelPort'));
  }

  // Gyroscope
  if (bType === 'gyroscope' || getSec(meta, 'Gyroscope')) {
    const g = getSec(meta, 'Gyroscope') ?? { Torque: 40, Power: 12 };
    out.push(sec('Gyroscope Configuration',
      row('Torque', `<input type="number" id="blk-gyro-torque" step="1" min="0" value="${Number(g.Torque ?? 40)}" />`, 'Torque') +
      row('Power', `<input type="number" id="blk-gyro-power" step="1" min="0" value="${Number(g.Power ?? 12)}" />`, 'Power'),
      'Gyroscope', bType === 'gyroscope' ? undefined : 'Gyroscope'));
  }

  // Neon / NeonSign
  if (bType === 'neonsign' || getSec(meta, 'Neon') || getSec(meta, 'NeonSign')) {
    const n = getSec(meta, 'Neon') ?? getSec(meta, 'NeonSign') ?? { DefaultColor: 'cyan' };
    out.push(sec('Neon Sign Configuration',
      row('DefaultColor', `<input type="text" id="blk-neon-color" value="${esc(String(n.DefaultColor ?? 'cyan'))}" placeholder="pink, cyan, #ff66cc..." />`, 'DefaultColor'),
      'Neon', bType === 'neonsign' ? undefined : 'Neon'));
  }

  // RepairBench
  if (bType === 'repairbench' || getSec(meta, 'RepairBench')) {
    const rb = getSec(meta, 'RepairBench') ?? { Power: 25 };
    out.push(sec('RepairBench Configuration',
      row('Power', `<input type="number" id="blk-rb-power" step="1" min="0" value="${Number(rb.Power ?? 25)}" />`, 'Power'),
      'RepairBench', bType === 'repairbench' ? undefined : 'RepairBench'));
  }

  // Repellent
  if (bType === 'repellent' || getSec(meta, 'Repellent')) {
    const rp = getSec(meta, 'Repellent') ?? { Radius: 24, Mobs: ['mineral_parasite'] };
    const mobs = Array.isArray(rp.Mobs) ? rp.Mobs.filter((x): x is string => typeof x === 'string') : [];
    out.push(sec('Repellent Configuration',
      row('Radius', `<input type="number" id="blk-rep-radius" step="1" min="1" value="${Number(rp.Radius ?? 24)}" />`, 'Radius') +
      row('Mobs', `<input type="text" id="blk-rep-mobs" value="${esc(mobs.join(', '))}" placeholder="mineral_parasite, swarm_needle" />`, 'Mobs'),
      'Repellent', bType === 'repellent' ? undefined : 'Repellent'));
  }

  // Seat
  if (getSec(meta, 'Seat')) {
    const st = getSec(meta, 'Seat')!;
    const offsetStr = typeof st.Offset === 'number' ? String(st.Offset) : isRec(st.Offset) ? JSON.stringify(st.Offset) : '';
    out.push(sec('Seat Configuration',
      row('Height', `<input type="number" id="blk-seat-height" step="0.02" value="${Number(st.Height ?? 0.48)}" />`, 'Height') +
      row('Offset', `<input type="text" id="blk-seat-offset" value="${esc(offsetStr)}" placeholder="optional number or {x,y,z}" />`, 'Offset'),
      'Seat', 'Seat'));
  }

  // Sorter
  if (bType === 'sorter' || getSec(meta, 'Sorter')) {
    const sr = getSec(meta, 'Sorter') ?? { TransferInterval: 0.25, Power: 10, FilterSlots: 6, InputSides: ['Down'] };
    const sides = Array.isArray(sr.InputSides) ? sr.InputSides.filter((x): x is string => typeof x === 'string') : [];
    out.push(sec('Sorter Configuration',
      row('TransferInterval', `<input type="number" id="blk-sort-interval" step="0.05" min="0.01" value="${Number(sr.TransferInterval ?? 0.25)}" />`, 'TransferInterval') +
      row('Power', `<input type="number" id="blk-sort-power" step="1" min="0" value="${Number(sr.Power ?? 10)}" />`, 'Power') +
      row('FilterSlots', `<input type="number" id="blk-sort-slots" step="1" min="1" max="24" value="${Number(sr.FilterSlots ?? 6)}" />`, 'FilterSlots') +
      row('InputSides', `<div style="display:flex;flex-wrap:wrap;gap:6px;">${DOOR_DIRS.map(
        (side) => `<label style="display:inline-flex;align-items:center;gap:3px;font-size:10.5px;"><input type="checkbox" class="blk-sort-side-chk" data-side="${side}" ${sides.includes(side) ? 'checked' : ''} />${side}</label>`,
      ).join('')}</div>`, 'InputSides'),
      'Sorter', bType === 'sorter' ? undefined : 'Sorter'));
  }

  // Spotlight
  if (bType === 'spotlight' || getSec(meta, 'Spotlight')) {
    const sp = getSec(meta, 'Spotlight') ?? { Power: 8, Range: 40, BeamLength: 40, Angle: 20, Intensity: 1.4 };
    const colRec = isRec(sp.Color) ? (sp.Color as Partial<BlockRGBColor>) : undefined;
    const hex = rgbToHex(colRec, '#ffffff');
    out.push(sec('Spotlight Configuration',
      row('Power', `<input type="number" id="blk-spot-power" step="1" min="0" value="${Number(sp.Power ?? 8)}" />`, 'Power') +
      row('Range', `<input type="number" id="blk-spot-range" step="1" min="1" value="${Number(sp.Range ?? 40)}" />`, 'Range') +
      row('BeamLength', `<input type="number" id="blk-spot-beam" step="1" min="0" value="${Number(sp.BeamLength ?? 40)}" />`, 'BeamLength') +
      row('Angle', `<input type="number" id="blk-spot-angle" step="1" min="1" max="179" value="${Number(sp.Angle ?? 20)}" />`, 'Angle') +
      row('Intensity', `<input type="number" id="blk-spot-intensity" step="0.1" min="0" value="${Number(sp.Intensity ?? 1.4)}" />`, 'Intensity') +
      row('Color', `<input type="color" id="blk-spot-color-picker" value="${hex}" style="width:22px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;" /><div class="dcc-vec3"><label class="st-axis ax"><span>R</span><input type="number" id="blk-spot-r" min="0" max="255" value="${Number(colRec?.r ?? 255)}" /></label><label class="st-axis ay"><span>G</span><input type="number" id="blk-spot-g" min="0" max="255" value="${Number(colRec?.g ?? 255)}" /></label><label class="st-axis az"><span>B</span><input type="number" id="blk-spot-b" min="0" max="255" value="${Number(colRec?.b ?? 255)}" /></label></div>`, 'Color'),
      'Spotlight', bType === 'spotlight' ? undefined : 'Spotlight'));
  }

  // Tank
  if (bType === 'tank' || getSec(meta, 'Tank')) {
    const tk = getSec(meta, 'Tank') ?? { Capacity: 1000, FuelItem: 'fuel_canister', UnitsPerItem: 100 };
    out.push(sec('Tank Configuration',
      row('Capacity', `<input type="number" id="blk-tank-cap" step="50" min="1" value="${Number(tk.Capacity ?? 1000)}" />`, 'Capacity') +
      row('FuelItem', `<input type="text" id="blk-tank-item" value="${esc(String(tk.FuelItem ?? ''))}" placeholder="fuel_canister" />`, 'FuelItem') +
      row('UnitsPerItem', `<input type="number" id="blk-tank-units" step="1" min="1" value="${Number(tk.UnitsPerItem ?? 100)}" />`, 'UnitsPerItem') +
      row('GaugeTop', `<input type="number" id="blk-tank-gtop" step="0.05" value="${Number(tk.GaugeTop ?? 0.85)}" />`, 'GaugeTop') +
      row('GaugeBottom', `<input type="number" id="blk-tank-gbot" step="0.05" value="${Number(tk.GaugeBottom ?? 0.15)}" />`, 'GaugeBottom'),
      'Tank', bType === 'tank' ? undefined : 'Tank'));
  }

  // Gravity + Gravity.FallDamage + Gravity.Presets + Gravity.BlackHole
  if (bType === 'gravity' || getSec(meta, 'Gravity')) {
    const gr = getSec(meta, 'Gravity') ?? { Radius: 32, Strength: 9.81, Power: 200 };
    const fd = isRec(gr.FallDamage) ? gr.FallDamage : {};
    const bh = isRec(gr.BlackHole) ? gr.BlackHole : undefined;
    const bhExp = bh && isRec(bh.Explosion) ? bh.Explosion : {};
    const presets = Array.isArray(gr.Presets) ? gr.Presets : [];
    const bhHtml = bh
      ? `<div class="dcc-prop-grid" data-help-section="Gravity.BlackHole" style="grid-column:1 / -1;border-top:1px solid var(--line);padding-top:4px;margin-top:2px;">` +
        row('Power', `<input type="number" id="blk-bh-power" step="100" min="0" value="${Number(bh.Power ?? 9999)}" />`, 'Power') +
        row('Delay', `<input type="number" id="blk-bh-delay" step="0.5" min="0" value="${Number(bh.Delay ?? 6)}" />`, 'Delay') +
        row('CollapseSound', `<input type="text" id="blk-bh-collapse-snd" data-ref="sound" value="${esc(String(bh.CollapseSound ?? ''))}" />`, 'CollapseSound') +
        row('ImplodeSound', `<input type="text" id="blk-bh-implode-snd" data-ref="sound" value="${esc(String(bh.ImplodeSound ?? ''))}" />`, 'ImplodeSound') +
        row('Explosion.Radius', `<input type="number" id="blk-bh-exp-radius" step="1" min="0" value="${Number(bhExp.Radius ?? 32)}" />`, 'Radius', 'Explosion') +
        row('Explosion.Damage', `<input type="number" id="blk-bh-exp-damage" step="10" min="0" value="${Number(bhExp.Damage ?? 500)}" />`, 'Damage', 'Explosion') +
        row('Explosion.Penetration', `<input type="number" id="blk-bh-exp-pen" step="10" min="0" value="${Number(bhExp.Penetration ?? 400)}" />`, 'Penetration', 'Explosion') +
        row('Explosion.PushStrength', `<input type="number" id="blk-bh-exp-push" step="5" min="0" value="${Number(bhExp.PushStrength ?? 80)}" />`, 'PushStrength', 'Explosion') +
        row('Explosion.DropBlocks', `<input type="checkbox" id="blk-bh-exp-drop" ${bhExp.DropBlocks ? 'checked' : ''} />`, 'DropBlocks', 'Explosion') +
        row('Explosion.DestroyStorageItems', `<input type="checkbox" id="blk-bh-exp-destroy-items" ${bhExp.DestroyStorageItems ? 'checked' : ''} />`, 'DestroyStorageItems', 'Explosion') +
        `</div>`
      : '';
    out.push(sec('Gravity Configuration',
      row('Radius', `<input type="number" id="blk-grav-radius" step="1" min="1" value="${Number(gr.Radius ?? 32)}" />`, 'Radius') +
      row('MinRadius', `<input type="number" id="blk-grav-minr" step="1" min="1" value="${Number(gr.MinRadius ?? 4)}" />`, 'MinRadius') +
      row('MaxRadius', `<input type="number" id="blk-grav-maxr" step="1" min="1" value="${Number(gr.MaxRadius ?? 512)}" />`, 'MaxRadius') +
      row('Strength', `<input type="number" id="blk-grav-str" step="0.1" value="${Number(gr.Strength ?? 9.81)}" />`, 'Strength') +
      row('MinStrength', `<input type="number" id="blk-grav-minstr" step="0.1" value="${Number(gr.MinStrength ?? 0.5)}" />`, 'MinStrength') +
      row('MaxStrength', `<input type="number" id="blk-grav-maxstr" step="0.5" value="${Number(gr.MaxStrength ?? 30)}" />`, 'MaxStrength') +
      row('Power', `<input type="number" id="blk-grav-power" step="10" min="0" value="${Number(gr.Power ?? 200)}" />`, 'Power') +
      row('StrengthPowerFactor', `<input type="number" id="blk-grav-pfactor" step="0.05" min="0" value="${Number(gr.StrengthPowerFactor ?? 0.25)}" />`, 'StrengthPowerFactor') +
      row('MaxRoomCells', `<input type="number" id="blk-grav-maxcells" step="1000" min="1" value="${Number(gr.MaxRoomCells ?? 200000)}" />`, 'MaxRoomCells') +
      row('PlayerGravityScale', `<input type="number" id="blk-grav-pscale" step="0.1" min="0" value="${Number(gr.PlayerGravityScale ?? 2.5)}" />`, 'PlayerGravityScale') +
      row('InsideOnly', `<input type="checkbox" id="blk-grav-inside" ${gr.InsideOnly ? 'checked' : ''} />`, 'InsideOnly') +
      row('EnabledOnPlace', `<input type="checkbox" id="blk-grav-enabled" ${gr.EnabledOnPlace !== false ? 'checked' : ''} />`, 'EnabledOnPlace') +
      row('FallDamage.SafeHeight', `<input type="number" id="blk-grav-fd-safe" step="0.5" min="0" value="${Number(fd.SafeHeight ?? 3)}" />`, 'SafeHeight', 'FallDamage') +
      row('FallDamage.DamagePerBlock', `<input type="number" id="blk-grav-fd-dmg" step="0.5" min="0" value="${Number(fd.DamagePerBlock ?? 6)}" />`, 'DamagePerBlock', 'FallDamage') +
      row(`Presets [ ${presets.length} ]`, `<textarea id="blk-grav-presets" class="mono" rows="2" placeholder="[{&quot;Name&quot;:&quot;Earth&quot;,&quot;Strength&quot;:9.81}]">${esc(presets.length ? JSON.stringify(presets) : '')}</textarea>`, 'Presets') +
      row('BlackHole', `<label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;"><input type="checkbox" id="blk-bh-enable" ${bh ? 'checked' : ''} /> Overload collapse</label>`, 'BlackHole') +
      bhHtml,
      'Gravity', bType === 'gravity' ? undefined : 'Gravity'));
  }

  // Marker-only 0.1.6 types (vent, waypointbeacon, bait, modular) quick info banner
  if (bType === 'vent' || bType === 'waypointbeacon' || bType === 'bait' || bType === 'modular') {
    const descMap: Record<string, string> = {
      vent: 'Equalizes oxygen between adjacent ship/station rooms without extra JSON section.',
      waypointbeacon: 'Broadcasts a configurable HUD waypoint marker powered by ship/grid energy.',
      bait: 'Attracts mobs whose BaitBlocks list includes this block ID within BaitRadius.',
      modular: 'Combines multiple behaviours via the Components list (storage, processing, consumer, dispenser, assembler).',
    };
    out.push(sec(`${bType.toUpperCase()} Behaviour`, `<div style="grid-column:1 / -1;padding:4px 8px;font-size:11px;color:var(--dim);">${esc(descMap[bType] ?? '')}</div>`));
  }

  // Sounds
  const s = meta.sounds ?? (isRec(raw.Sounds) ? (raw.Sounds as StudioBlockMeta['sounds']) ?? {} : {});
  const steps = Array.isArray(s.Footsteps) ? s.Footsteps : [];
  const sndRow = (label: string, id: string, v: unknown) =>
    row(label, `<input type="text" id="${id}" data-ref="sound" value="${esc(String(v ?? ''))}" />`, label);
  out.push(sec(`Sounds { ${Object.keys(s).length} }`,
    sndRow('Place', 'blk-snd-place', s.Place) + sndRow('Destroy', 'blk-snd-destroy', s.Destroy) + sndRow('Working', 'blk-snd-working', s.Working) +
    sndRow('Open', 'blk-snd-open', s.Open) + sndRow('Close', 'blk-snd-close', s.Close) +
    row(`Footsteps [ ${steps.length} ]`, `<div style="display:flex;flex-direction:column;gap:2px;width:100%;">${steps.map((v, i) =>
      `<div style="display:flex;gap:4px;"><input type="text" class="blk-foot-in" data-ref="sound" data-idx="${i}" value="${esc(v)}" style="flex:1;" /><button type="button" class="blk-foot-del dcc-icon-btn" data-idx="${i}" title="Remove">x</button></div>`).join('')}
      <button type="button" id="blk-foot-add" class="dcc-icon-btn" style="align-self:flex-start;">+ Add element</button></div>`, 'Footsteps'),
    'Sounds'));

  return out.join('');
}

/** Renders the Spacebox 0.1.6 Placement, SenseColor, Components & Optional Section toggles block (`#blk-v016-section`). */
export function renderBlock016OptionsHtml(
  meta: StudioBlockMeta,
  esc: Esc,
  targetVersion: SpaceboxVersionId,
): string {
  if (!isFieldAvailableInVersion('Rotatable', 'block', targetVersion)) return '';
  const m016: StudioBlockMeta016Compat = meta;
  const raw = isRec(meta.rawBlockJson) ? meta.rawBlockJson : {};
  const rawComps = Array.isArray(m016.components) ? m016.components : Array.isArray(raw.Components) ? raw.Components : [];
  const comps = rawComps.filter((x): x is string => typeof x === 'string');
  const allowedComps = getVersionProfile(targetVersion).components.map((c) => c.id);
  const compList = Array.from(new Set([...allowedComps, ...comps, ...BLOCK_COMPONENT_IDS]));
  const senseSrc = isRec(m016.senseColor) ? m016.senseColor : isRec(raw.SenseColor) ? raw.SenseColor : undefined;
  const sense = senseSrc as Partial<BlockRGBColor> | undefined;
  const senseHex = rgbToHex(sense, '#8c8c91');
  const boolRow = (id: string, key: string) => {
    const prop = BOOL_META_PROP[key];
    const checked = (prop && m016[prop] === true) || raw[key] === true;
    return row(key, `<input type="checkbox" id="${id}" data-v016-bool="${key}" ${checked ? 'checked' : ''} />`, key);
  };

  return `
    <div id="blk-v016-section">
      <div class="dcc-sec-hdr"><span>Spacebox 0.1.6 Placement &amp; Components</span><span class="chev">▾</span></div>
      <div class="dcc-sec-body dcc-prop-grid">
        ${boolRow('blk-v016-rotatable', 'Rotatable')}
        ${boolRow('blk-v016-upright', 'Upright')}
        ${boolRow('blk-v016-faces-player', 'FacesPlayer')}
        ${boolRow('blk-v016-steps', 'Steps')}
        ${boolRow('blk-v016-climbable', 'Climbable')}
        ${boolRow('blk-v016-glow-drop', 'GlowsWhenDropped')}
        ${row(
          'SenseColor',
          `<input type="checkbox" id="blk-sense-enable" title="Enable SenseColor" ${sense ? 'checked' : ''} />` +
            (sense
              ? `<input type="color" id="blk-sense-picker" value="${senseHex}" style="width:22px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;" /><div class="dcc-vec3"><label class="st-axis ax"><span>R</span><input type="number" id="blk-sense-r" min="0" max="255" value="${Number(sense.r ?? 140)}" /></label><label class="st-axis ay"><span>G</span><input type="number" id="blk-sense-g" min="0" max="255" value="${Number(sense.g ?? 140)}" /></label><label class="st-axis az"><span>B</span><input type="number" id="blk-sense-b" min="0" max="255" value="${Number(sense.b ?? 145)}" /></label></div>`
              : `<span style="font-size:10.5px;color:var(--dim);">disabled</span>`),
          'SenseColor',
        )}
        ${row(
          'Components',
          `<div style="display:flex;flex-wrap:wrap;gap:6px;">${compList
            .map(
              (cid) =>
                `<label style="display:inline-flex;align-items:center;gap:3px;font-size:10.5px;"><input type="checkbox" class="blk-comp-chk" data-comp="${esc(cid)}" ${comps.includes(cid) ? 'checked' : ''} />${esc(cid)}</label>`,
            )
            .join('')}</div>`,
          'Components',
        )}
        <div class="dcc-prop-row" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
          <span class="dcc-prop-label">Optional 0.1.6 Sections</span>
          <div class="dcc-prop-val" style="flex-wrap:wrap;gap:4px;">
            ${OPTIONAL_016_SECTIONS.map((s) => {
              const active = Boolean(getSec(meta, s.key));
              return `<button type="button" class="blk-opt-sec-btn dcc-icon-btn" data-sec="${escapeHtml(s.key)}" style="font-size:10px;padding:1px 5px;${active ? 'border-color:var(--accent);color:var(--accent);' : ''}">${active ? `- ${s.label}` : `+ ${s.label}`}</button>`;
            }).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

export interface BlockExtraHooks {
  /** Snapshots undo state before mutating `meta` (coalesced for rapid inputs). */
  beforeEdit?: (key: string, discrete?: boolean) => void;
  /** Marks the block dirty without re-rendering the inspector. */
  touch: () => void;
  /** Refreshes the 3D preview (transparency, front direction). */
  preview: () => void;
  /** Rebuilds the inspector (array length / optional section changed). */
  rerender: () => void;
}

export function bindBlockExtras(container: HTMLElement, meta: StudioBlockMeta, h: BlockExtraHooks): void {
  const $ = <T extends HTMLElement>(sel: string) => container.querySelector(sel) as T | null;
  const pre = (key: string, discrete = false) => h.beforeEdit?.(key, discrete);

  const num = (sel: string, apply: (v: number) => void, after?: () => void) => {
    const el = $<HTMLInputElement>(sel);
    el?.addEventListener('input', () => {
      const v = Number(el.value);
      if (Number.isFinite(v)) {
        pre(sel, false);
        apply(v);
        h.touch();
        after?.();
      }
    });
    el?.addEventListener('change', () => {
      const v = Number(el.value);
      if (Number.isFinite(v)) {
        pre(sel, true);
        apply(v);
        h.touch();
        after?.();
      }
    });
  };
  const txt = (sel: string, apply: (v: string) => void) => {
    const el = $<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(sel);
    el?.addEventListener('input', () => { pre(sel, false); apply(el.value); h.touch(); });
    el?.addEventListener('change', () => { pre(sel, true); apply(el.value); h.touch(); });
  };
  const chk = (sel: string, apply: (v: boolean) => void, after?: () => void) => {
    const el = $<HTMLInputElement>(sel);
    el?.addEventListener('change', () => { pre(sel, true); apply(el.checked); h.touch(); after?.(); });
  };

  chk('#blk-transparent', (v) => { meta.isTransparent = v; ensureRaw(meta).IsTransparent = v; }, h.preview);
  chk('#blk-texfit', (v) => { meta.textureFit = v; ensureRaw(meta).TextureFit = v; });
  num('#blk-cellpx', (v) => { const n = Math.max(1, Math.round(v)); meta.cellPixels = n; ensureRaw(meta).CellPixels = n; });
  for (const [id, key] of [['#blk-fd-x', 'x'], ['#blk-fd-y', 'y'], ['#blk-fd-z', 'z']] as const) {
    num(id, (v) => {
      meta.frontDirection = { ...meta.frontDirection, [key]: v };
      ensureRaw(meta).FrontDirection = { ...meta.frontDirection };
    }, h.preview);
  }

  const frame = () => {
    meta.frame ??= isRec(meta.rawBlockJson?.Frame) ? { ...(meta.rawBlockJson!.Frame as Record<string, unknown>) } : {};
    ensureRaw(meta).Frame = meta.frame;
    return meta.frame;
  };
  num('#blk-frame-w', (v) => { frame().Width = Math.max(1, Math.round(v)); }, h.preview);
  num('#blk-frame-h', (v) => { frame().Height = Math.max(1, Math.round(v)); }, h.preview);
  txt('#blk-frame-pics', (v) => { frame().Pictures = v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); });

  const sign = () => {
    meta.sign ??= isRec(meta.rawBlockJson?.Sign) ? { ...(meta.rawBlockJson!.Sign as Record<string, unknown>) } : {};
    ensureRaw(meta).Sign = meta.sign;
    return meta.sign;
  };
  num('#blk-sign-w', (v) => { sign().Width = Math.max(1, Math.round(v)); }, h.preview);
  num('#blk-sign-lines', (v) => { sign().MaxLines = Math.max(1, Math.round(v)); });
  num('#blk-sign-linelen', (v) => { sign().MaxLineLength = Math.max(1, Math.round(v)); });
  txt('#blk-sign-color', (v) => { sign().TextColor = v; });

  const door = () => {
    meta.door ??= isRec(meta.rawBlockJson?.Door) ? { ...(meta.rawBlockJson!.Door as Record<string, unknown>) } : {};
    ensureRaw(meta).Door = meta.door;
    return meta.door;
  };
  txt('#blk-door-dir', (v) => { door().MoveDirection = v; });
  num('#blk-door-speed', (v) => { door().Speed = v; });
  num('#blk-door-time', (v) => { door().OpenTime = v; });
  chk('#blk-door-auto', (v) => { door().AutoClose = v; });
  txt('#blk-door-opensnd', (v) => { if (v) door().OpenSound = v; else delete door().OpenSound; });
  txt('#blk-door-closesnd', (v) => { if (v) door().CloseSound = v; else delete door().CloseSound; });
  txt('#blk-v016-door-autoclose', (v) => { if (v) door().AutoCloseMode = v; else delete door().AutoCloseMode; });
  num('#blk-door-power', (v) => { door().PowerUsage = Math.max(0, v); });
  chk('#blk-door-needspower', (v) => { door().NeedsPower = v; });
  chk('#blk-door-inplace', (v) => { door().OpenInPlace = v; });
  chk('#blk-door-split', (v) => { door().Split = v; });
  txt('#blk-door-key', (v) => { if (v.trim()) door().Key = v.trim(); else delete door().Key; });
  container.querySelectorAll<HTMLInputElement>('.blk-door-slide-chk').forEach((el) => {
    el.addEventListener('change', () => {
      pre('door-slide', true);
      const d = door();
      const cur = new Set(Array.isArray(d.SlideDirections) ? (d.SlideDirections as string[]) : []);
      const dir = el.dataset.dir;
      if (dir) {
        if (el.checked) cur.add(dir);
        else cur.delete(dir);
      }
      if (cur.size > 0) d.SlideDirections = Array.from(cur);
      else delete d.SlideDirections;
      h.touch();
    });
  });

  // Airlock
  const airlock = () => ensureSec(meta, 'Airlock', { Range: 2, PullSeconds: 1.5, PowerShare: 300 });
  num('#blk-airlock-range', (v) => { airlock().Range = Math.max(0, v); });
  num('#blk-airlock-pull', (v) => { airlock().PullSeconds = Math.max(0, v); });
  num('#blk-airlock-power', (v) => { airlock().PowerShare = Math.max(0, v); });

  // Assembler
  const assembler = () => ensureSec(meta, 'Assembler', { CraftTime: 4, Power: 20, InputSlots: 6, OutputSlots: 2 });
  num('#blk-asm-time', (v) => { assembler().CraftTime = Math.max(0.05, v); });
  num('#blk-asm-power', (v) => { assembler().Power = Math.max(0, v); });
  num('#blk-asm-in', (v) => { assembler().InputSlots = Math.max(1, Math.round(v)); });
  num('#blk-asm-out', (v) => { assembler().OutputSlots = Math.max(1, Math.round(v)); });

  // Charger
  const charger = () => ensureSec(meta, 'Charger', { Resource: 'power', Capacity: 200, Rate: 25 });
  txt('#blk-chg-resource', (v) => { charger().Resource = v; });
  num('#blk-chg-cap', (v) => { charger().Capacity = Math.max(0, v); });
  num('#blk-chg-rate', (v) => { charger().Rate = Math.max(0, v); });
  txt('#blk-chg-startsnd', (v) => { if (v.trim()) charger().StartSound = v.trim(); else delete charger().StartSound; });
  txt('#blk-chg-chargesnd', (v) => { if (v.trim()) charger().ChargeSound = v.trim(); else delete charger().ChargeSound; });
  txt('#blk-chg-emptysnd', (v) => { if (v.trim()) charger().EmptySound = v.trim(); else delete charger().EmptySound; });

  // Consumer
  const consumer = () => ensureSec(meta, 'Consumer', { Power: 10 });
  num('#blk-cons-power', (v) => { consumer().Power = Math.max(0, v); });

  // Dispenser
  const dispenser = () => ensureSec(meta, 'Dispenser', { Cooldown: 0.5, DropSpeed: 4 });
  num('#blk-disp-cd', (v) => { dispenser().Cooldown = Math.max(0, v); });
  num('#blk-disp-speed', (v) => { dispenser().DropSpeed = Math.max(0, v); });
  txt('#blk-disp-snd', (v) => { if (v.trim()) dispenser().Sound = v.trim(); else delete dispenser().Sound; });
  txt('#blk-disp-emptysnd', (v) => { if (v.trim()) dispenser().EmptySound = v.trim(); else delete dispenser().EmptySound; });

  // FuelPort
  const fuelPort = () => ensureSec(meta, 'FuelPort', { FuelItem: 'fuel_canister', UnitsPerItem: 100 });
  txt('#blk-fp-item', (v) => { fuelPort().FuelItem = v.trim(); });
  num('#blk-fp-units', (v) => { fuelPort().UnitsPerItem = Math.max(1, v); });

  // Gyroscope
  const gyro = () => ensureSec(meta, 'Gyroscope', { Torque: 40, Power: 12 });
  num('#blk-gyro-torque', (v) => { gyro().Torque = Math.max(0, v); });
  num('#blk-gyro-power', (v) => { gyro().Power = Math.max(0, v); });

  // Neon
  const neon = () => ensureSec(meta, 'Neon', { DefaultColor: 'cyan' });
  txt('#blk-neon-color', (v) => { neon().DefaultColor = v.trim(); });

  // RepairBench
  const repairBench = () => ensureSec(meta, 'RepairBench', { Power: 25 });
  num('#blk-rb-power', (v) => { repairBench().Power = Math.max(0, v); });

  // Repellent
  const repellent = () => ensureSec(meta, 'Repellent', { Radius: 24, Mobs: [] });
  num('#blk-rep-radius', (v) => { repellent().Radius = Math.max(1, v); });
  txt('#blk-rep-mobs', (v) => {
    repellent().Mobs = v.split(',').map((s) => s.trim()).filter(Boolean);
  });

  // Seat
  const seat = () => ensureSec(meta, 'Seat', { Height: 0.48 });
  num('#blk-seat-height', (v) => { seat().Height = v; });
  txt('#blk-seat-offset', (v) => {
    const t = v.trim();
    if (!t) { delete seat().Offset; return; }
    const asNum = Number(t);
    if (Number.isFinite(asNum)) { seat().Offset = asNum; return; }
    try {
      const parsed: unknown = JSON.parse(t);
      if (isRec(parsed)) seat().Offset = parsed;
    } catch {
      /* ignore partial JSON while typing */
    }
  });

  // Sorter
  const sorter = () => ensureSec(meta, 'Sorter', { TransferInterval: 0.25, Power: 10, FilterSlots: 6, InputSides: ['Down'] });
  num('#blk-sort-interval', (v) => { sorter().TransferInterval = Math.max(0.01, v); });
  num('#blk-sort-power', (v) => { sorter().Power = Math.max(0, v); });
  num('#blk-sort-slots', (v) => { sorter().FilterSlots = Math.max(1, Math.round(v)); });
  container.querySelectorAll<HTMLInputElement>('.blk-sort-side-chk').forEach((el) => {
    el.addEventListener('change', () => {
      pre('sorter-side', true);
      const sr = sorter();
      const cur = new Set(Array.isArray(sr.InputSides) ? (sr.InputSides as string[]) : []);
      const side = el.dataset.side;
      if (side) {
        if (el.checked) cur.add(side);
        else cur.delete(side);
      }
      sr.InputSides = Array.from(cur);
      h.touch();
    });
  });

  // Spotlight
  const spotlight = () => ensureSec(meta, 'Spotlight', { Power: 8, Range: 40, BeamLength: 40, Angle: 20, Intensity: 1.4 });
  num('#blk-spot-power', (v) => { spotlight().Power = Math.max(0, v); });
  num('#blk-spot-range', (v) => { spotlight().Range = Math.max(1, v); });
  num('#blk-spot-beam', (v) => { spotlight().BeamLength = Math.max(0, v); });
  num('#blk-spot-angle', (v) => { spotlight().Angle = Math.max(1, Math.min(179, v)); });
  num('#blk-spot-intensity', (v) => { spotlight().Intensity = Math.max(0, v); });
  const bindRgbGroup = (
    pickerSel: string,
    rSel: string,
    gSel: string,
    bSel: string,
    write: (col: BlockRGBColor) => void,
  ) => {
    const picker = $<HTMLInputElement>(pickerSel);
    const rIn = $<HTMLInputElement>(rSel);
    const gIn = $<HTMLInputElement>(gSel);
    const bIn = $<HTMLInputElement>(bSel);
    const applyRgb = (r: number, g: number, b: number, discrete: boolean) => {
      pre(pickerSel, discrete);
      const clampB = (n: number) => Math.max(0, Math.min(255, Math.round(Number(n) || 0)));
      const col = { r: clampB(r), g: clampB(g), b: clampB(b) };
      write(col);
      if (picker) picker.value = rgbToHex(col);
      if (rIn) rIn.value = String(col.r);
      if (gIn) gIn.value = String(col.g);
      if (bIn) bIn.value = String(col.b);
      h.touch();
    };
    picker?.addEventListener('input', () => {
      const hex = picker.value;
      if (hex.startsWith('#') && hex.length === 7) {
        applyRgb(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), false);
      }
    });
    [rIn, gIn, bIn].forEach((inp) => {
      inp?.addEventListener('change', () => {
        applyRgb(Number(rIn?.value || 0), Number(gIn?.value || 0), Number(bIn?.value || 0), true);
      });
    });
  };
  bindRgbGroup('#blk-spot-color-picker', '#blk-spot-r', '#blk-spot-g', '#blk-spot-b', (col) => {
    spotlight().Color = col;
  });

  // Tank
  const tank = () => ensureSec(meta, 'Tank', { Capacity: 1000, FuelItem: 'fuel_canister', UnitsPerItem: 100 });
  num('#blk-tank-cap', (v) => { tank().Capacity = Math.max(1, v); });
  txt('#blk-tank-item', (v) => { tank().FuelItem = v.trim(); });
  num('#blk-tank-units', (v) => { tank().UnitsPerItem = Math.max(1, v); });
  num('#blk-tank-gtop', (v) => { tank().GaugeTop = v; });
  num('#blk-tank-gbot', (v) => { tank().GaugeBottom = v; });

  // Gravity & Gravity.BlackHole
  const gravity = () => ensureSec(meta, 'Gravity', { Radius: 32, Strength: 9.81, Power: 200 });
  const gravFall = () => {
    const gr = gravity();
    if (!isRec(gr.FallDamage)) gr.FallDamage = { SafeHeight: 3, DamagePerBlock: 6 };
    return gr.FallDamage as Record<string, unknown>;
  };
  const gravBh = () => {
    const gr = gravity();
    if (!isRec(gr.BlackHole)) gr.BlackHole = { Power: 9999, Delay: 6, Explosion: { Radius: 32, Damage: 500, Penetration: 400 } };
    return gr.BlackHole as Record<string, unknown>;
  };
  const gravBhExp = () => {
    const bh = gravBh();
    if (!isRec(bh.Explosion)) bh.Explosion = { Radius: 32, Damage: 500, Penetration: 400 };
    return bh.Explosion as Record<string, unknown>;
  };
  num('#blk-grav-radius', (v) => { gravity().Radius = Math.max(1, v); });
  num('#blk-grav-minr', (v) => { gravity().MinRadius = Math.max(1, v); });
  num('#blk-grav-maxr', (v) => { gravity().MaxRadius = Math.max(1, v); });
  num('#blk-grav-str', (v) => { gravity().Strength = v; });
  num('#blk-grav-minstr', (v) => { gravity().MinStrength = v; });
  num('#blk-grav-maxstr', (v) => { gravity().MaxStrength = v; });
  num('#blk-grav-power', (v) => { gravity().Power = Math.max(0, v); });
  num('#blk-grav-pfactor', (v) => { gravity().StrengthPowerFactor = Math.max(0, v); });
  num('#blk-grav-maxcells', (v) => { gravity().MaxRoomCells = Math.max(1, Math.round(v)); });
  num('#blk-grav-pscale', (v) => { gravity().PlayerGravityScale = Math.max(0, v); });
  chk('#blk-grav-inside', (v) => { gravity().InsideOnly = v; });
  chk('#blk-grav-enabled', (v) => { gravity().EnabledOnPlace = v; });
  num('#blk-grav-fd-safe', (v) => { gravFall().SafeHeight = Math.max(0, v); });
  num('#blk-grav-fd-dmg', (v) => { gravFall().DamagePerBlock = Math.max(0, v); });
  const presetsTa = $<HTMLTextAreaElement>('#blk-grav-presets');
  presetsTa?.addEventListener('change', () => {
    const t = presetsTa.value.trim();
    if (!t) {
      pre('#blk-grav-presets', true);
      delete gravity().Presets;
      presetsTa.style.outline = '';
      h.touch();
      return;
    }
    try {
      const parsed: unknown = JSON.parse(t);
      if (Array.isArray(parsed)) {
        pre('#blk-grav-presets', true);
        gravity().Presets = parsed;
        presetsTa.style.outline = '';
        h.touch();
      }
    } catch {
      presetsTa.style.outline = '1px solid var(--bad)';
    }
  });
  chk('#blk-bh-enable', (v) => {
    if (v) gravBh();
    else delete gravity().BlackHole;
  }, h.rerender);
  num('#blk-bh-power', (v) => { gravBh().Power = Math.max(0, v); });
  num('#blk-bh-delay', (v) => { gravBh().Delay = Math.max(0, v); });
  txt('#blk-bh-collapse-snd', (v) => { if (v.trim()) gravBh().CollapseSound = v.trim(); else delete gravBh().CollapseSound; });
  txt('#blk-bh-implode-snd', (v) => { if (v.trim()) gravBh().ImplodeSound = v.trim(); else delete gravBh().ImplodeSound; });
  num('#blk-bh-exp-radius', (v) => { gravBhExp().Radius = Math.max(0, v); });
  num('#blk-bh-exp-damage', (v) => { gravBhExp().Damage = Math.max(0, v); });
  num('#blk-bh-exp-pen', (v) => { gravBhExp().Penetration = Math.max(0, v); });
  num('#blk-bh-exp-push', (v) => { gravBhExp().PushStrength = Math.max(0, v); });
  chk('#blk-bh-exp-drop', (v) => { gravBhExp().DropBlocks = v; });
  chk('#blk-bh-exp-destroy-items', (v) => { gravBhExp().DestroyStorageItems = v; });

  // 0.1.6 Placement booleans, SenseColor, Components, and Optional section buttons
  const m016: StudioBlockMeta016Compat = meta;
  container.querySelectorAll<HTMLInputElement>('input[data-v016-bool]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const key = inp.dataset.v016Bool;
      if (!key) return;
      pre(`v016:${key}`, true);
      const raw = ensureRaw(meta);
      const prop = BOOL_META_PROP[key];
      if (inp.checked) {
        raw[key] = true;
        if (prop) m016[prop] = true;
      } else {
        delete raw[key];
        if (prop) delete m016[prop];
      }
      h.touch();
    });
  });

  chk('#blk-sense-enable', (v) => {
    const raw = ensureRaw(meta);
    if (v) {
      const col = { r: 140, g: 140, b: 145 };
      raw.SenseColor = col;
      m016.senseColor = col;
    } else {
      delete raw.SenseColor;
      delete m016.senseColor;
    }
  }, h.rerender);
  bindRgbGroup('#blk-sense-picker', '#blk-sense-r', '#blk-sense-g', '#blk-sense-b', (col) => {
    ensureRaw(meta).SenseColor = col;
    m016.senseColor = col;
  });

  container.querySelectorAll<HTMLInputElement>('.blk-comp-chk').forEach((el) => {
    el.addEventListener('change', () => {
      pre('blk-comp', true);
      const raw = ensureRaw(meta);
      const baseList = Array.isArray(m016.components) ? m016.components : Array.isArray(raw.Components) ? raw.Components : [];
      const cur = new Set(baseList.filter((x): x is string => typeof x === 'string'));
      const cid = el.dataset.comp;
      if (cid) {
        if (el.checked) cur.add(cid);
        else cur.delete(cid);
      }
      if (cur.size > 0) {
        const arr = Array.from(cur);
        raw.Components = arr;
        m016.components = [...arr];
      } else {
        delete raw.Components;
        delete m016.components;
      }
      h.touch();
      h.rerender();
    });
  });

  container.querySelectorAll<HTMLElement>('.blk-opt-sec-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.sec;
      if (!key) return;
      const spec = OPTIONAL_016_SECTIONS.find((s) => s.key === key);
      if (!spec) return;
      pre(`opt-sec:${key}`, true);
      if (getSec(m016, key)) deleteSec(m016, key);
      else ensureSec(m016, key, spec.defaults());
      h.touch();
      h.rerender();
    });
  });

  container.querySelectorAll<HTMLElement>('.blk-sec-remove').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.sec;
      if (!key) return;
      pre(`rm-sec:${key}`, true);
      deleteSec(m016, key);
      h.touch();
      h.rerender();
    });
  });

  // Sounds
  const sounds = () => {
    meta.sounds ??= {};
    ensureRaw(meta).Sounds = meta.sounds;
    return meta.sounds;
  };
  const snd = (sel: string, key: 'Place' | 'Destroy' | 'Working' | 'Open' | 'Close') =>
    txt(sel, (v) => { if (v) sounds()[key] = v; else delete sounds()[key]; });
  snd('#blk-snd-place', 'Place'); snd('#blk-snd-destroy', 'Destroy'); snd('#blk-snd-working', 'Working');
  snd('#blk-snd-open', 'Open'); snd('#blk-snd-close', 'Close');
  container.querySelectorAll<HTMLInputElement>('.blk-foot-in').forEach((el) => {
    el.addEventListener('input', () => {
      const i = Number(el.dataset.idx);
      const list = (sounds().Footsteps ??= []);
      if (i >= 0 && i < list.length) { pre('footstep', false); list[i] = el.value; h.touch(); }
    });
  });
  container.querySelectorAll<HTMLElement>('.blk-foot-del').forEach((el) => {
    el.addEventListener('click', () => {
      pre('footstep-del', true);
      (sounds().Footsteps ??= []).splice(Number(el.dataset.idx), 1);
      h.touch();
      h.rerender();
    });
  });
  $('#blk-foot-add')?.addEventListener('click', () => {
    pre('footstep-add', true);
    (sounds().Footsteps ??= []).push('');
    h.touch();
    h.rerender();
  });
}
