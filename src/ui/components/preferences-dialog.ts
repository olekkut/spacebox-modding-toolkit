// Preferences dialog: a page list on the left (General, Appearance, Layout, Graphics, Shortcuts), a search box that
// filters settings across pages, and Restore page defaults / Cancel / Apply / OK. Edits go to a draft that is only
// written when applied; every value is stored in localStorage by its owner.

import { ribbonIconSvg } from './icons';
import { escapeHtml } from '../../core/syntax-highlight';
import { DEFAULT_RIBBON_PREFS, RIBBON_GROUPS, RIBBON_WORKSPACES, type RibbonPrefs, type RibbonWorkspace } from './ribbon';
import { DEFAULT_NAV_PREFS, NAV_SLOTS, NAV_SLOT_MAX, type NavBarPrefs, type NavSlot } from './nav-bar';
import { DEFAULT_GRAPHICS_PREFS, presetFor, withPreset, type GraphicsPrefs, type GraphicsPreset } from './graphics-prefs';
import type { StudioKeymapPreset } from '../../studio/keymap';
import type { StartupScreenMode } from './welcome-modal';
import {
  DEFAULT_WIKI_ADDON_PREFS,
  cloneWikiAddonPrefs,
  createCustomWikiPreset,
  getActiveWikiPreset,
  getAllWikiPresets,
  type WikiAddonPrefs,
} from '../../core/wiki-prefs';

export type PrefsPage = 'general' | 'appearance' | 'layout' | 'graphics' | 'addons' | 'shortcuts';

export interface PrefsValues {
  ribbon: RibbonPrefs;
  nav: NavBarPrefs;
  graphics: GraphicsPrefs;
  uiScale: number;
  autosave: boolean;
  showStart: boolean;
  startupScreen?: StartupScreenMode;
  sync: boolean;
  studioKeymap?: StudioKeymapPreset;
  wikiAddon?: WikiAddonPrefs;
}

export interface PrefsCallbacks {
  get: () => PrefsValues;
  apply: (v: PrefsValues) => void;
  shortcuts: () => Array<[string, string]>;
  onResetLayout: () => void;
}

const PAGES: Array<{ id: PrefsPage; label: string; icon: string; section: string }> = [
  { id: 'general', label: 'General', icon: 'settings', section: '' },
  { id: 'appearance', label: 'Appearance', icon: 'paintMode', section: 'Look' },
  { id: 'layout', label: 'Layout', icon: 'uvPane', section: 'Look' },
  { id: 'graphics', label: 'Graphics', icon: 'studio', section: 'Look' },
  { id: 'addons', label: 'Add-ons', icon: 'addons', section: 'Core Plugins' },
  { id: 'shortcuts', label: 'Shortcuts', icon: 'json', section: 'Input' },
];

const PAGE_DEFAULTS: Record<PrefsPage, (v: PrefsValues) => void> = {
  general: (v) => { v.showStart = true; v.startupScreen = 'hub'; v.autosave = true; v.sync = true; v.studioKeymap = 'default'; },
  appearance: (v) => { v.ribbon.highlightActive = true; v.ribbon.size = DEFAULT_RIBBON_PREFS.size; v.ribbon.buttons = DEFAULT_RIBBON_PREFS.buttons; },
  layout: (v) => {
    v.ribbon = { ...DEFAULT_RIBBON_PREFS, hiddenGroups: [], hiddenButtons: [], hiddenTabs: [] };
    v.nav = { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() };
  },
  graphics: (v) => { v.uiScale = 1; v.graphics = { ...DEFAULT_GRAPHICS_PREFS }; },
  addons: (v) => { v.wikiAddon = cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS); },
  shortcuts: () => { /* read-only */ },
};

const clone = (v: PrefsValues): PrefsValues => ({
  ...v,
  ribbon: { ...v.ribbon, hiddenGroups: v.ribbon.hiddenGroups.slice(), hiddenButtons: v.ribbon.hiddenButtons.slice(), hiddenTabs: (v.ribbon.hiddenTabs ?? []).slice() },
  nav: { ...v.nav, slots: v.nav.slots.slice() },
  graphics: { ...(v.graphics ?? DEFAULT_GRAPHICS_PREFS) },
  startupScreen: v.startupScreen ?? (v.showStart ? 'hub' : 'off'),
  studioKeymap: v.studioKeymap ?? 'default',
  wikiAddon: cloneWikiAddonPrefs(v.wikiAddon ?? DEFAULT_WIKI_ADDON_PREFS),
});

/** Regular polygon outline: how round a cylinder with `n` segments looks. */
function segmentsPic(n: number): string {
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    pts.push(`${(32 + Math.cos(a) * 22).toFixed(1)},${(30 + Math.sin(a) * 22).toFixed(1)}`);
  }
  return `<svg viewBox="0 0 64 60" width="64" height="60" style="width:64px;height:60px" aria-hidden="true"><polygon points="${pts.join(' ')}" fill="rgba(63,167,232,0.18)" stroke="#6fb1e8" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
}

const PRESET_CARDS: Array<{ id: GraphicsPreset; icon: string; title: string; sub: string }> = [
  { id: 'performance', icon: 'power', title: 'Performance', sub: 'Fastest' },
  { id: 'quality', icon: 'studio', title: 'Quality', sub: 'Sharpest' },
  { id: 'custom', icon: 'sliders', title: 'Custom', sub: 'Your own mix' },
];

const SEGMENT_CARDS: Array<{ n: 8 | 16 | 32 | 64; title: string; sub: string }> = [
  { n: 8, title: 'Coarse', sub: '8 segments' },
  { n: 16, title: 'Normal', sub: '16 (default)' },
  { n: 32, title: 'Fine', sub: '32 segments' },
  { n: 64, title: 'Ultra', sub: '64 segments' },
];

export class PreferencesDialog {
  private page: PrefsPage = 'general';
  private draft: PrefsValues;
  private query = '';
  private keyHandler = (e: KeyboardEvent) => {
    if (!this.isOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); this.close(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); (this.root.querySelector('#prefs-search') as HTMLInputElement | null)?.focus(); }
  };

  constructor(private root: HTMLElement, private cb: PrefsCallbacks) {
    this.draft = clone(cb.get());
    this.root.classList.add('prefs-overlay');
    this.root.hidden = true;
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('change', (e) => this.onChange(e));
    this.root.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.id === 'prefs-search') {
        this.query = t.value.trim().toLowerCase();
        this.renderBody();
        return;
      }
      const field = t.dataset?.pfWpField;
      if (field) {
        this.updateCustomWikiPresetField(field, t.value);
      }
    });
  }

  get isOpen(): boolean { return !this.root.hidden; }
  get currentPage(): PrefsPage { return this.page; }
  get values(): PrefsValues { return clone(this.draft); }

  open(page: PrefsPage = 'general'): void {
    this.page = page;
    this.draft = clone(this.cb.get());
    this.query = '';
    this.root.hidden = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.keyHandler);
      window.addEventListener('keydown', this.keyHandler);
    }
    this.render();
  }

  close(): void {
    this.root.hidden = true;
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this.keyHandler);
  }

  destroy(): void {
    this.close();
  }

  apply(): void { this.cb.apply(clone(this.draft)); }

  private render(): void {
    let lastSection = '';
    const nav = PAGES.map((p) => {
      const head = p.section && p.section !== lastSection ? `<div class="pf-nav-h">${p.section}</div>` : '';
      lastSection = p.section || lastSection;
      return `${head}<button type="button" class="pf-nav-btn${p.id === this.page && !this.query ? ' on' : ''}" data-pf-page="${p.id}">${ribbonIconSvg(p.icon, 15)}<span>${p.label}</span></button>`;
    }).join('');
    this.root.innerHTML = `
      <div class="prefs-dialog" id="prefs-dialog" role="dialog" aria-modal="true" aria-label="Preferences">
        <div class="pf-head">
          ${ribbonIconSvg('settings', 16)}<b>Preferences</b>
          <span class="sp"></span>
          <label class="pf-search">${ribbonIconSvg('search', 13)}<input id="prefs-search" type="text" placeholder="Search preferences" value="${escapeHtml(this.query)}" autocomplete="off" /><kbd>Ctrl F</kbd></label>
          <button type="button" class="pf-x" data-pf="cancel" title="Close (Esc)">&times;</button>
        </div>
        <div class="pf-cols">
          <nav class="pf-nav">${nav}</nav>
          <div class="pf-body" id="prefs-body"></div>
        </div>
        <div class="pf-foot">
          <button type="button" data-pf="defaults">Restore page defaults</button>
          <span class="sp"></span>
          <button type="button" data-pf="cancel">Cancel</button>
          <button type="button" data-pf="apply">Apply</button>
          <button type="button" class="primary" data-pf="ok">OK</button>
        </div>
      </div>`;
    this.renderBody();
  }

  private renderBody(): void {
    const body = this.root.querySelector('#prefs-body') as HTMLElement | null;
    if (!body) return;
    const pages: PrefsPage[] = this.query ? PAGES.map((p) => p.id) : [this.page];
    const parts: string[] = [];
    for (const pg of pages) {
      const rows = this.rows(pg).filter((r) => !this.query || r.k.toLowerCase().includes(this.query));
      if (!rows.length) continue;
      if (this.query) parts.push(`<div class="pf-sec">${PAGES.find((p) => p.id === pg)!.label}</div>`);
      for (const r of rows) parts.push(r.html);
    }
    body.innerHTML = parts.join('') || '<div class="pf-empty">No preference matches.</div>';
    this.root.querySelectorAll<HTMLButtonElement>('.pf-nav-btn').forEach((b) => b.classList.toggle('on', !this.query && b.dataset.pfPage === this.page));
  }

  private check(path: string, label: string, on: boolean, hint = ''): { k: string; html: string } {
    return { k: `${label} ${hint}`, html: `<label class="pf-row pf-check"><input type="checkbox" data-pf-check="${path}"${on ? ' checked' : ''} /><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</label>` };
  }

  private seg(path: string, label: string, value: string, opts: Array<[string, string]>): { k: string; html: string } {
    return {
      k: `${label} ${opts.map((o) => o[1]).join(' ')}`,
      html: `<div class="pf-row pf-seg-row"><span class="pf-lbl">${label}</span><div class="pf-seg">${opts.map(([v, l]) => `<button type="button" data-pf-seg="${path}" data-v="${v}" class="${v === value ? 'on' : ''}">${l}</button>`).join('')}</div></div>`,
    };
  }

  private rows(pg: PrefsPage): Array<{ k: string; html: string }> {
    const d = this.draft;
    const out: Array<{ k: string; html: string }> = [];
    if (pg === 'general') {
      out.push({ k: 'startup', html: '<div class="pf-sec">Startup and saving</div>' });
      const startupMode: StartupScreenMode = d.startupScreen ?? (d.showStart ? 'hub' : 'off');
      out.push(this.seg('startupScreen', 'Startup screen', startupMode, [['hub', 'Start Hub'], ['splash', 'Compact Splash'], ['off', 'Off']]));
      out.push({ k: 'startup hub splash blender welcome screen', html: '<div class="pf-row pf-hint">Start Hub: full start page with samples &amp; recovery. Compact Splash: minimalist Blender-style popup over the workspace.</div>' });
      out.push(this.check('autosave', 'Autosave recovery snapshots', d.autosave, 'keeps the last 10 sessions for File > Recover'));
      out.push({ k: 'ships sync', html: '<div class="pf-sec">Ship &amp; World Builder</div>' });
      out.push(this.check('sync', 'Sync Mod to Ships', d.sync, "merge the open mod's custom blocks into the ship palette"));
      out.push({ k: '3d studio keymap blender navigation shortcuts', html: '<div class="pf-sec">3D Design Studio</div>' });
      out.push(this.seg('studioKeymap', '3D Studio Keymap', d.studioKeymap ?? 'default', [['default', 'Default'], ['blender', 'Blender']]));
      out.push({ k: 'keymap blender orbit modal grab rotate scale numpad', html: '<div class="pf-row pf-hint">Default: LMB orbit, 1-5 tools. Blender: MMB orbit, Shift+MMB pan, G/R/S modal transforms with X/Y/Z axis locks, Numpad 1/3/7 views.</div>' });
    } else if (pg === 'appearance') {
      out.push({ k: 'ribbon look', html: '<div class="pf-sec">Ribbon</div>' });
      out.push(this.check('ribbon.highlightActive', 'Highlight active commands', d.ribbon.highlightActive));
      out.push(this.seg('ribbon.size', 'Size', d.ribbon.size, [['compact', 'Compact'], ['regular', 'Regular']]));
      out.push(this.seg('ribbon.buttons', 'Buttons', d.ribbon.buttons, [['icons', 'Icons'], ['labels', 'Icons + labels']]));
    } else if (pg === 'layout') {
      out.push({ k: 'ribbon', html: '<div class="pf-sec">Ribbon</div>' });
      out.push(this.check('ribbon.highlightActive', 'Highlight active commands', d.ribbon.highlightActive));
      out.push(this.check('ribbon.searchInRibbon', 'Show search results in the ribbon', d.ribbon.searchInRibbon));
      out.push(this.check('ribbon.tabsOnly', "Show only the ribbon's tabs", d.ribbon.tabsOnly, 'double-click a tab to toggle'));
      out.push(this.seg('ribbon.size', 'Size', d.ribbon.size, [['compact', 'Compact'], ['regular', 'Regular']]));
      out.push(this.seg('ribbon.buttons', 'Buttons', d.ribbon.buttons, [['icons', 'Icons'], ['labels', 'Icons + labels']]));
      for (const w of RIBBON_WORKSPACES) {
        const chips = RIBBON_GROUPS[w.ws as RibbonWorkspace].map((g) => {
          const key = `${w.ws}:${g.name}`;
          const on = !d.ribbon.hiddenGroups.includes(key);
          return `<label class="pf-chip-check"><input type="checkbox" data-pf-group="${escapeHtml(key)}"${on ? ' checked' : ''} />${escapeHtml(g.name)}</label>`;
        }).join('');
        out.push({ k: `clusters ${w.short} ${RIBBON_GROUPS[w.ws].map((g) => g.name).join(' ')}`, html: `<div class="pf-row pf-clusters"><span class="pf-lbl">${w.short} clusters</span><div class="pf-chips">${chips}</div></div>` });
      }
      out.push({ k: 'navigation bar', html: '<div class="pf-sec">Navigation bar</div>' });
      out.push(this.check('nav.show', 'Show navigation bar', d.nav.show));
      out.push(this.seg('nav.idle', 'When idle', d.nav.idle, [['always', 'Always visible'], ['fade', 'Fade'], ['hover', 'Hide until hovered']]));
      const used = d.nav.slots.filter((s) => s !== 'sep').length;
      const active = d.nav.slots.map((s, i) => s === 'sep'
        ? `<button type="button" class="pf-slot sep" data-pf-slot-remove="${i}" title="Remove separator">|</button>`
        : `<button type="button" class="pf-slot" data-pf-slot-remove="${i}" title="Remove ${NAV_SLOTS[s].label}">${ribbonIconSvg(NAV_SLOTS[s].icon, 15)}<span>${NAV_SLOTS[s].label}</span><i>&times;</i></button>`).join('');
      out.push({ k: 'navigation bar slots preview', html: `<div class="pf-row pf-nav-preview"><div class="pf-slots-count">${used} of ${NAV_SLOT_MAX} slots</div><div class="pf-slots">${active || '<span class="pf-empty">Empty</span>'}</div></div>` });
      const avail = (Object.keys(NAV_SLOTS) as Array<Exclude<NavSlot, 'sep'>>).filter((s) => !d.nav.slots.includes(s));
      out.push({
        k: `available ${avail.map((s) => NAV_SLOTS[s].label).join(' ')} separator`,
        html: `<div class="pf-row pf-avail"><span class="pf-lbl">Available</span><div class="pf-chips">${avail.map((s) => `<button type="button" class="pf-chip" data-pf-slot-add="${s}">${ribbonIconSvg(NAV_SLOTS[s].icon, 14)}${NAV_SLOTS[s].label} <b>+</b></button>`).join('')}<button type="button" class="pf-chip dashed" data-pf-slot-add="sep">Separator <b>+</b></button></div></div>`,
      });
      out.push(this.seg('nav.size', 'Size', d.nav.size, [['compact', 'Compact'], ['regular', 'Regular']]));
      out.push(this.seg('nav.buttons', 'Buttons', d.nav.buttons, [['icons', 'Icons'], ['labels', 'Icons + labels']]));
      out.push({ k: 'navigation bar reset default', html: '<div class="pf-row"><span class="pf-lbl"></span><button type="button" data-pf="nav-reset">Reset navigation bar to default</button></div>' });
      out.push({ k: 'window layout reset docking panels', html: '<div class="pf-sec">Windows</div><div class="pf-row"><span class="pf-lbl">Panel layout</span><button type="button" data-pf="reset-layout">Reset Window Layout</button></div>' });
    } else if (pg === 'graphics') {
      const g = d.graphics;
      out.push({ k: 'preset performance quality custom', html: '<div class="pf-sec">Preset</div>' });
      out.push({
        k: 'preset performance fastest quality sharpest custom mix',
        html: `<div class="pf-row pf-cards">${PRESET_CARDS.map((c) => `<button type="button" class="pf-card${g.preset === c.id ? ' on' : ''}" data-pf-preset="${c.id}">${ribbonIconSvg(c.icon === 'sliders' ? 'settings' : c.icon, 20)}<span><b>${c.title}</b><small>${c.sub}</small></span></button>`).join('')}</div>`,
      });
      out.push({ k: 'curved surfaces cylinder segments', html: '<div class="pf-sec">Curved surfaces</div>' });
      out.push({
        k: 'curved surfaces cylinder segments coarse normal fine ultra resolution',
        html: `<div class="pf-row pf-cards">${SEGMENT_CARDS.map((c) => `<button type="button" class="pf-card pf-seg-card${g.cylinderSegments === c.n ? ' on' : ''}" data-pf-segs="${c.n}">${segmentsPic(c.n)}<span><b>${c.title}</b><small>${c.sub}</small></span></button>`).join('')}</div>
          <div class="pf-row pf-hint">Segments of new cylinder parts in 3D Design. Existing parts keep theirs (Transform &gt; Segs).</div>`,
      });
      out.push({ k: 'edges shading', html: '<div class="pf-sec">Edges and shading</div>' });
      out.push(this.seg('graphics.antialias', 'Anti-aliasing', String(g.antialias), [['0', 'Off'], ['2', '2x'], ['4', '4x'], ['8', '8x']]));
      out.push(this.seg('graphics.supersampling', 'Supersampling', String(g.supersampling), [['1', 'Off'], ['1.5', '1.5x'], ['2', '2x']]));
      out.push({ k: 'anti-aliasing supersampling note reload', html: '<div class="pf-row pf-hint">Supersampling applies to every 3D view at once. Anti-aliasing applies to 3D views opened after Apply; reload to update the ones already open. The browser picks the exact sample count.</div>' });
      out.push({ k: 'display', html: '<div class="pf-sec">Display</div>' });
      const scale = Math.round(d.uiScale * 100);
      out.push({
        k: 'ui scale zoom size',
        html: `<div class="pf-row pf-seg-row"><span class="pf-lbl">UI scale</span><select data-pf-scale="1">${[80, 90, 100, 110, 125, 140, 160].map((v) => `<option value="${v}"${v === scale ? ' selected' : ''}>${v}%</option>`).join('')}</select></div>`,
      });
    } else if (pg === 'addons') {
      const wa = d.wikiAddon ?? cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS);
      const presets = getAllWikiPresets(wa);
      const active = getActiveWikiPreset(wa);
      const isCustom = !active.builtIn;
      const dis = isCustom ? '' : ' disabled';

      out.push({ k: 'addons core plugins built-in extensions', html: '<div class="pf-sec">Core Plugins (Built-in Add-ons)</div>' });

      const scopeSeg = this.seg('wikiAddon.scope', 'Active scope', wa.scope, [
        ['all', 'All'],
        ['gamesets', 'GameSets Only'],
        ['mods', 'Mods Only'],
      ]).html;

      const sizeSeg = this.seg('wikiAddon.imageSize', 'Export image size', String(wa.imageSize), [
        ['256', '256 x 256'],
        ['512', '512 x 512'],
        ['600', '600 x 600'],
        ['1024', '1,024 x 1,024'],
      ]).html;

      const presetOpts = presets
        .map((p) => `<option value="${escapeHtml(p.id)}"${p.id === active.id ? ' selected' : ''}>${escapeHtml(p.name)}${p.builtIn ? ' (Built-in)' : ' (Custom)'}</option>`)
        .join('');

      const presetEditorHtml = `
        <div class="pf-addon-subsec">Wiki Parser Preset</div>
        <div class="pf-row pf-seg-row">
          <span class="pf-lbl">Active preset</span>
          <div style="display:flex;gap:6px;align-items:center;flex:1;flex-wrap:wrap;">
            <select data-pf-wiki-preset="1" style="flex:1;min-width:210px;">${presetOpts}</select>
            <button type="button" data-pf="wiki-preset-new">+ New / Clone Preset</button>
            ${isCustom ? '<button type="button" data-pf="wiki-preset-del" title="Delete this custom preset">Delete</button>' : ''}
          </div>
        </div>
        ${
          !isCustom
            ? '<div class="pf-row pf-hint">Built-in preset is read-only. Click "+ New / Clone Preset" to create and customize your own wiki parser rules.</div>'
            : '<div class="pf-row pf-hint">Editing custom preset. Changes are saved when you click Apply or OK.</div>'
        }
        <div class="pf-wp-grid">
          <label><span>Preset name</span><input type="text" data-pf-wp-field="name" value="${escapeHtml(active.name)}"${dis} /></label>
          <label><span>Wiki base URL</span><input type="text" data-pf-wp-field="baseUrl" value="${escapeHtml(active.baseUrl)}"${dis} /></label>
          <label><span>Image syntax</span>
            <select data-pf-wp-field="imageSyntax"${dis}>
              <option value="plain"${active.imageSyntax === 'plain' ? ' selected' : ''}>Plain filename (Dense_ice.png)</option>
              <option value="file-thumb"${active.imageSyntax === 'file-thumb' ? ' selected' : ''}>Wiki file tag ([[File:Dense_ice.png|thumb]])</option>
            </select>
          </label>
          <label><span>Block template</span><input type="text" data-pf-wp-field="blockTemplate" value="${escapeHtml(active.blockTemplate)}"${dis} /></label>
          <label><span>Item template</span><input type="text" data-pf-wp-field="itemTemplate" value="${escapeHtml(active.itemTemplate)}"${dis} /></label>
          <label><span>Mob template</span><input type="text" data-pf-wp-field="mobTemplate" value="${escapeHtml(active.mobTemplate)}"${dis} /></label>
          <label><span>Block category</span><input type="text" data-pf-wp-field="blockCategory" value="${escapeHtml(active.blockCategory)}"${dis} /></label>
          <label><span>Item category</span><input type="text" data-pf-wp-field="itemCategory" value="${escapeHtml(active.itemCategory)}"${dis} /></label>
          <label><span>Mob category</span><input type="text" data-pf-wp-field="mobCategory" value="${escapeHtml(active.mobCategory)}"${dis} /></label>
        </div>
        <div class="pf-wp-checks">
          <label class="pf-chip-check"><input type="checkbox" data-pf-wp-check="includeSpecs"${active.includeSpecs ? ' checked' : ''}${dis} />Specifications</label>
          <label class="pf-chip-check"><input type="checkbox" data-pf-wp-check="includeObtaining"${active.includeObtaining ? ' checked' : ''}${dis} />Obtaining</label>
          <label class="pf-chip-check"><input type="checkbox" data-pf-wp-check="includeUsage"${active.includeUsage ? ' checked' : ''}${dis} />Usage</label>
          <label class="pf-chip-check"><input type="checkbox" data-pf-wp-check="includeMobDrops"${active.includeMobDrops ? ' checked' : ''}${dis} />Mob Drops &amp; Loot</label>
          <label class="pf-chip-check"><input type="checkbox" data-pf-wp-check="includeRecipeInInfobox"${active.includeRecipeInInfobox ? ' checked' : ''}${dis} />Recipe in Infobox</label>
        </div>
      `;

      const addonCardHtml = `
        <div class="pf-addon-card${wa.enabled ? ' on' : ''}">
          <div class="pf-addon-head">
            <label class="pf-addon-toggle">
              <input type="checkbox" data-pf-check="wikiAddon.enabled"${wa.enabled ? ' checked' : ''} />
              <b>MediaWiki Exporter</b>
            </label>
            <span class="pf-addon-pill">Core Plugin</span>
            <span class="pf-addon-state ${wa.enabled ? 'on' : 'off'}">${wa.enabled ? 'Enabled' : 'Disabled'}</span>
          </div>
          <div class="pf-addon-desc">Generate MediaWiki articles, Infobox templates, 600px 3D PNG renders, and Special:Import XML bundles for Blocks, Items, and Mobs.</div>
          <div class="pf-addon-meta">
            <span><b>Type</b> Core Built-in</span>
            <span><b>Target</b> ${escapeHtml(active.baseUrl)}</span>
            <span><b>Preset</b> ${escapeHtml(active.name)}</span>
          </div>
          ${
            wa.enabled
              ? `<div class="pf-addon-body">
                  <div class="pf-addon-subsec">Integration &amp; Scope</div>
                  ${this.check('wikiAddon.showListLinks', 'Show Spacebox Wiki links (↗) next to entries in Blocks, Items & Mobs lists', wa.showListLinks).html}
                  ${scopeSeg}
                  <div class="pf-row pf-hint">GameSets Only: active for base GameSets (Extends = empty). Mods Only: active only for extension mods.</div>
                  ${sizeSeg}
                  <div class="pf-row pf-hint">3D Blocks &amp; Mobs render at this PNG resolution. Pixel-art Items upscale using exact integer multipliers (nearest-neighbor, zero blur).</div>
                  ${presetEditorHtml}
                </div>`
              : ''
          }
        </div>
      `;

      out.push({
        k: 'mediawiki wiki exporter plugin addon links list gamesets mods scope preset parser template infobox category image file thumb',
        html: addonCardHtml,
      });
    } else {
      out.push({
        k: `shortcuts keyboard ${this.cb.shortcuts().map((s) => s.join(' ')).join(' ')}`,
        html: `<table class="bs-table pf-table"><tbody>${this.cb.shortcuts().map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join('')}</tbody></table>`,
      });
    }
    return out;
  }

  private ensureWikiAddon(): WikiAddonPrefs {
    if (!this.draft.wikiAddon) this.draft.wikiAddon = cloneWikiAddonPrefs(DEFAULT_WIKI_ADDON_PREFS);
    return this.draft.wikiAddon;
  }

  private updateCustomWikiPresetField(field: string, value: string | boolean): void {
    const wa = this.ensureWikiAddon();
    const target = wa.customPresets.find((p) => p.id === wa.activePresetId);
    if (!target) return;
    if (field === 'imageSyntax') {
      target.imageSyntax = value === 'file-thumb' ? 'file-thumb' : 'plain';
    } else if (typeof value === 'boolean') {
      (target as unknown as Record<string, unknown>)[field] = value;
    } else {
      (target as unknown as Record<string, unknown>)[field] = value;
    }
  }

  private set(path: string, value: unknown): void {
    const [a, b] = path.split('.') as [string, string | undefined];
    const d = this.draft as unknown as Record<string, Record<string, unknown> | unknown>;
    if (b) {
      if (!d[a]) d[a] = {};
      (d[a] as Record<string, unknown>)[b] = value;
    } else {
      d[a] = value;
    }
  }

  private onClick(e: Event): void {
    if (e.target === this.root) { this.close(); return; }
    const el = (e.target as HTMLElement).closest?.('button') as HTMLButtonElement | null;
    if (!el) return;
    const ds = el.dataset;
    if (ds.pfPage) { this.page = ds.pfPage as PrefsPage; this.query = ''; this.render(); return; }
    if (ds.pfSeg) {
      if (ds.pfSeg.startsWith('graphics.')) {
        this.set(ds.pfSeg, Number(ds.v));
        this.draft.graphics.preset = presetFor(this.draft.graphics);
      } else if (ds.pfSeg === 'wikiAddon.imageSize') {
        this.set(ds.pfSeg, Number(ds.v));
      } else {
        this.set(ds.pfSeg, ds.v);
        if (ds.pfSeg === 'startupScreen') this.draft.showStart = ds.v !== 'off';
      }
      this.renderBody();
      return;
    }
    if (ds.pfPreset) { this.draft.graphics = withPreset(this.draft.graphics, ds.pfPreset as GraphicsPreset); this.renderBody(); return; }
    if (ds.pfSegs) {
      this.draft.graphics = { ...this.draft.graphics, cylinderSegments: Number(ds.pfSegs) as GraphicsPrefs['cylinderSegments'] };
      this.draft.graphics.preset = presetFor(this.draft.graphics);
      this.renderBody();
      return;
    }
    if (ds.pfSlotRemove !== undefined) { this.draft.nav.slots.splice(Number(ds.pfSlotRemove), 1); this.renderBody(); return; }
    if (ds.pfSlotAdd) {
      if (this.draft.nav.slots.filter((s) => s !== 'sep').length >= NAV_SLOT_MAX && ds.pfSlotAdd !== 'sep') return;
      this.draft.nav.slots.push(ds.pfSlotAdd as NavSlot);
      this.renderBody();
      return;
    }
    switch (ds.pf) {
      case 'cancel': this.close(); return;
      case 'apply': this.apply(); return;
      case 'ok': this.apply(); this.close(); return;
      case 'defaults': PAGE_DEFAULTS[this.page](this.draft); this.renderBody(); return;
      case 'nav-reset': this.draft.nav = { ...DEFAULT_NAV_PREFS, slots: DEFAULT_NAV_PREFS.slots.slice() }; this.renderBody(); return;
      case 'reset-layout': this.cb.onResetLayout(); return;
      case 'wiki-preset-new': {
        const wa = this.ensureWikiAddon();
        const active = getActiveWikiPreset(wa);
        const created = createCustomWikiPreset(`${active.name.replace(/\s*\(Custom\)$/i, '')} Copy`, active);
        wa.customPresets.push(created);
        wa.activePresetId = created.id;
        this.renderBody();
        return;
      }
      case 'wiki-preset-del': {
        const wa = this.ensureWikiAddon();
        const idx = wa.customPresets.findIndex((p) => p.id === wa.activePresetId);
        if (idx >= 0) {
          wa.customPresets.splice(idx, 1);
          wa.activePresetId = 'spacebox-miraheze';
          this.renderBody();
        }
        return;
      }
    }
  }

  private onChange(e: Event): void {
    const t = e.target as HTMLInputElement;
    const ds = t.dataset ?? {};
    if (ds.pfCheck) {
      this.set(ds.pfCheck, t.checked);
      if (ds.pfCheck === 'wikiAddon.enabled') this.renderBody();
    } else if (ds.pfGroup) {
      const key = ds.pfGroup;
      const hidden = this.draft.ribbon.hiddenGroups.filter((k) => k !== key);
      if (!t.checked) hidden.push(key);
      this.draft.ribbon.hiddenGroups = hidden;
    } else if (ds.pfScale) {
      this.draft.uiScale = Number(t.value) / 100;
    } else if (ds.pfWikiPreset) {
      const wa = this.ensureWikiAddon();
      wa.activePresetId = t.value;
      this.renderBody();
    } else if (ds.pfWpField) {
      this.updateCustomWikiPresetField(ds.pfWpField, t.value);
      if (ds.pfWpField === 'name') {
        const sel = this.root.querySelector<HTMLSelectElement>('select[data-pf-wiki-preset="1"]');
        const opt = sel?.selectedOptions?.[0];
        if (opt) opt.textContent = `${t.value || 'Custom Wiki Preset'} (Custom)`;
      }
    } else if (ds.pfWpCheck) {
      this.updateCustomWikiPresetField(ds.pfWpCheck, t.checked);
    }
  }
}
