// Full-window Start / File backstage: a blue navigation rail (Back, Start, New, Open, Recover, Save, Save As,
// Export, Mod Properties, Preferences, Keyboard shortcuts, About) and a content area with New cards, Recent sessions,
// Samples, recovery snapshots and inline preferences.

import { escapeHtml } from '../../core/syntax-highlight';
import { ribbonIconSvg } from './icons';
import { APP_BRAND, buildDescription, buildTag, detectReleaseChannel } from '../../core/brand';
import { focusFirst, rememberFocus } from './dialog-focus';
import { loadRecent, type RecentEntry, type WelcomeAction } from './welcome-modal';
import type { AutosaveMeta } from '../../core/autosave';
import {
  LATEST_VERSION_ID,
  SUPPORTED_VERSIONS,
  isSupportedVersionId,
  type SpaceboxVersionId,
} from '../../schema/versions';

export type BackstageView = 'start' | 'new' | 'recover' | 'preferences' | 'shortcuts' | 'about';
export type BackstageSample = 'mechworks' | 'doors' | 'aero' | 'chroma' | 'default' | 'corvette';
export type BackstageNew = 'mod' | 'block' | 'open' | 'import';

export interface BackstageCallbacks {
  projectName: () => string;
  /** False before any project is opened: "Back" is hidden and Save / Export are disabled. */
  hasSession?: () => boolean;
  /** PNG data/blob URLs for the sample cards (vector art is used when missing). */
  sampleIcons?: () => Partial<Record<BackstageSample, string>>;
  /** Opens the Preferences dialog (otherwise the inline preferences page is shown). */
  onPreferences?: () => void;
  onNew: (kind: BackstageNew) => void;
  onSave: () => void;
  onSaveAs: () => void;
  onExport: () => void;
  onModProperties: () => void;
  onSample: (key: BackstageSample) => void;
  onRecent: (entry: RecentEntry) => void;
  listRecover: () => Promise<AutosaveMeta[]>;
  onRestore: (id: string) => Promise<void> | void;
  onDownload: (id: string) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
  getUiScale: () => number;
  setUiScale: (v: number) => void;
  getAutosave: () => boolean;
  setAutosave: (v: boolean) => void;
  getShowStart: () => boolean;
  setShowStart: (v: boolean) => void;
  getNewModVersion?: () => SpaceboxVersionId;
  setNewModVersion?: (v: SpaceboxVersionId) => void;
  shortcuts: () => Array<[string, string]>;
}


const NEW_CARDS: Array<{ key: BackstageNew; icon: string; title: string; sub: string }> = [
  { key: 'mod', icon: 'plus', title: 'New Extension Mod', sub: 'Blank Spacebox v0.1.5.1 mod - opens in Mod IDE' },
  { key: 'block', icon: 'cube', title: 'New 3D Block Model', sub: 'Volumetric .obj + 3-layer texture - opens in 3D Studio' },
  { key: 'open', icon: 'folderOpen', title: 'Open GameSet / Mod Folder...', sub: 'Mods/GameSets/Default or an Extension folder (Ctrl+O)' },
  { key: 'import', icon: 'importObj', title: 'Import Structure or Mesh...', sub: '.sbs, .schem, .litematic, .obj or .bbmodel file' },
];

/** Small isometric illustration for a sample card (pure SVG, tinted per sample). */
function samplePic(kind: BackstageSample): string {
  const c: Record<BackstageSample, [string, string, string]> = {
    mechworks: ['#8a96a8', '#5f6b7d', '#d9a54c'],
    doors: ['#5b5fd6', '#3b3fa8', '#9aa0ff'],
    aero: ['#9aa7b4', '#6d7987', '#c8d2dc'],
    chroma: ['#d9822b', '#3f8fd0', '#68b86a'],
    default: ['#8b8378', '#655e55', '#a9cfe6'],
    corvette: ['#c4ccd6', '#6d798b', '#5cc8f0'],
  };
  const [top, side, accent] = c[kind];
  const block = (x: number, y: number, t = top, s = side) =>
    `<path d="M${x} ${y} l18 -10 l18 10 l-18 10z" fill="${t}"/><path d="M${x} ${y} l18 10 v20 l-18 -10z" fill="${s}"/><path d="M${x + 36} ${y} l-18 10 v20 l18 -10z" fill="${s}" opacity="0.75"/>`;
  const body = kind === 'corvette'
    ? `<polygon points="108,52 38,30 22,38 38,52 22,66 38,74" fill="${side}"/><polygon points="106,52 46,39 30,52 46,65" fill="${top}"/><polygon points="88,52 68,46 68,58" fill="${accent}"/><rect x="18" y="34" width="14" height="6" fill="${side}"/><rect x="18" y="64" width="14" height="6" fill="${side}"/><rect x="14" y="35" width="4" height="4" fill="${accent}"/><rect x="14" y="65" width="4" height="4" fill="${accent}"/>`
    : kind === 'doors'
      ? `${block(24, 44)}${block(60, 44)}<path d="M60 34 v40" stroke="${accent}" stroke-width="2"/>`
      : kind === 'aero'
        ? `<path d="M20 70 l40 -24 l40 24 l-40 18z" fill="${side}"/><path d="M20 70 l40 -36 v12z" fill="${top}"/><path d="M60 34 l40 36 l-40 -24z" fill="${accent}" opacity="0.8"/>`
        : kind === 'chroma'
          ? `${block(22, 50, c.chroma[0], '#9c5d1f')}${block(58, 50, c.chroma[1], '#2b6497')}${block(40, 40, c.chroma[2], '#4a8a4c')}`
          : `${block(30, 46)}${block(54, 46)}${block(42, 33, top)}<rect x="52" y="52" width="16" height="4" fill="${accent}"/>`;
  return `<svg viewBox="0 0 120 100" width="150" height="110" style="width:150px;height:110px" aria-hidden="true">${body}</svg>`;
}

const SAMPLES: Array<{ key: BackstageSample; title: string; desc: string }> = [
  { key: 'mechworks', title: "olekkut's MechWorks", desc: '26 volumetric 3D industrial machines with Active, Inactive, and Emissions states' },
  { key: 'doors', title: "olekkut's Blast Doors", desc: '14 functional sliding airlocks, reactor doors, and capital hangar gates' },
  { key: 'aero', title: "olekkut's AeroShapes", desc: '21 procedural 3D slopes, corner wedges, slabs, stairs, and catwalks' },
  { key: 'chroma', title: "olekkut's ChromaHull", desc: '34 colored composite hull blocks, hazard trim, and survival paint recipes' },
  { key: 'default', title: 'Spacebox Default GameSet', desc: 'Load official Spacebox blocks, items, textures & 3D mobs in 1 click (cached offline)' },
  { key: 'corvette', title: 'Starter Corvette Mk1', desc: '989-block original procedural corvette in Ship Builder' },
];

/** Format badge for a recent entry. */
export function recentFormat(a: WelcomeAction): string {
  return a === 'open-gameset' || a === 'load-dev-gameset' ? 'GAMESET'
    : a === 'demo-ship' || a === 'open-ships' ? 'SBS'
      : a === 'open-studio' ? 'OBJ'
        : 'MOD';
}

/** Display path for a recent entry (online/local GameSets always resolve under Mods/GameSets/Default, never Mods/Extensions/). */
export function recentEntryPath(r: Pick<RecentEntry, 'label' | 'action' | 'path'>): string {
  if (r.path) return r.path;
  if (r.action === 'load-dev-gameset') return 'Mods/GameSets/Default';
  if (r.action === 'open-gameset') {
    return /^spacebox default\b/i.test(r.label) ? 'Mods/GameSets/Default' : `Mods/GameSets/${r.label}`;
  }
  if (r.action === 'demo-ship') return 'Ship & World Builder demo';
  return `Mods/Extensions/${r.label}`;
}

const when = (t: number) => {
  const d = new Date(t);
  return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export class Backstage {
  private view: BackstageView = 'start';
  private recoverCount = 0;
  /** Gives focus back to the control that opened the backstage. */
  private restoreFocus: (() => void) | null = null;
  private keyHandler = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !this.isOpen) return;
    e.preventDefault();
    if (this.hasSession()) this.close();
  };

  private hasSession(): boolean { return this.cb.hasSession ? this.cb.hasSession() : true; }

  constructor(private root: HTMLElement, private cb: BackstageCallbacks) {
    this.root.addEventListener('click', (e) => void this.onClick(e));
    this.root.addEventListener('change', (e) => this.onChange(e));
  }

  get isOpen(): boolean { return !this.root.hidden; }

  async open(view: BackstageView = 'start'): Promise<void> {
    if (!this.isOpen) this.restoreFocus = rememberFocus();
    this.view = view;
    this.root.hidden = false;
    window.addEventListener('keydown', this.keyHandler);
    this.render();
    focusFirst(this.root, '.bs-rail button.on', '.bs-rail button');
    try { this.recoverCount = (await this.cb.listRecover()).length; } catch { this.recoverCount = 0; }
    this.render();
  }

  close(): void {
    this.root.hidden = true;
    window.removeEventListener('keydown', this.keyHandler);
    this.restoreFocus?.();
    this.restoreFocus = null;
  }

  toggle(view: BackstageView = 'start'): void {
    if (this.isOpen && this.view === view) this.close();
    else void this.open(view);
  }

  private rail(): string {
    const open = this.hasSession();
    const item = (id: string, label: string, kbd = '', on = false, extra = '', needsDoc = false) =>
      `<button type="button" id="bs-rail-${id}" data-bs="${id}" class="${on ? 'on' : ''}"${needsDoc && !open ? ' disabled' : ''}><span>${label}${extra}</span>${kbd ? `<kbd>${kbd}</kbd>` : ''}</button>`;
    const v = this.view;
    return `
      <nav class="bs-rail" aria-label="File">
        <button type="button" id="bs-back-btn" class="bs-back" data-bs="back"${open ? '' : ' hidden style="display:none"'}><span>&lsaquo;&nbsp; Back to ${escapeHtml(this.cb.projectName())}</span><kbd>Esc</kbd></button>
        ${open ? '' : `<div class="bs-rail-brand">${APP_BRAND.shortName} <small>${APP_BRAND.subtitle}</small>${this.channelPill()}</div>`}
        ${item('start', 'Start', '', v === 'start')}
        ${item('new', 'New', 'Ctrl+N', v === 'new')}
        ${item('open', 'Open...', 'Ctrl+O')}
        ${item('recover', 'Recover', '', v === 'recover', this.recoverCount ? ` <span class="bs-badge">${this.recoverCount}</span>` : '')}
        <hr />
        ${item('save', 'Save', 'Ctrl+S', false, '', true)}
        ${item('saveas', 'Save As (.zip)', 'Ctrl+Shift+S', false, '', true)}
        ${item('export', 'Export (.sbs / .obj)', '', false, '', true)}
        ${item('props', 'Mod Properties', '', false, '', true)}
        <hr />
        ${item('preferences', 'Preferences', 'Ctrl+,', v === 'preferences')}
        ${item('shortcuts', 'Keyboard shortcuts', '', v === 'shortcuts')}
        ${item('about', `About ${APP_BRAND.shortName}`, '', v === 'about')}
      </nav>`;
  }

  /** Channel and build number pill under the brand, e.g. `dev-nightly-build #412`. */
  private channelPill(): string {
    const label = [detectReleaseChannel() === 'dev' ? 'dev-nightly-build' : '', buildTag()].filter(Boolean).join(' ');
    return label ? `<span class="bs-channel-pill" title="${escapeHtml(buildDescription())}">${escapeHtml(label)}</span>` : '';
  }

  private newCards(): string {
    const targetVer = this.cb.getNewModVersion?.() ?? LATEST_VERSION_ID;
    const verRow = `<div style="display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:12px;color:var(--dim);">
      <label for="bs-target-version">Target Spacebox Version</label>
      <select id="bs-target-version" value="${targetVer}" style="min-width:150px;padding:3px 6px;background:var(--panel2);color:var(--text);border:1px solid var(--line2);border-radius:3px;">
        ${SUPPORTED_VERSIONS.map((p) => `<option value="${p.id}" ${p.id === targetVer ? 'selected' : ''}>${p.label}</option>`).join('')}
      </select>
    </div>`;
    return `${verRow}<div class="bs-cards">${NEW_CARDS.map((c) => {
      const sub = c.key === 'mod' ? `Blank Spacebox v${targetVer} mod - opens in Mod IDE` : c.sub;
      return `
      <button type="button" class="bs-card" data-bs-new="${c.key}">${ribbonIconSvg(c.icon, 28)}<span><b>${c.title}</b><small>${sub}</small></span></button>`;
    }).join('')}</div>`;
  }

  private recent(): string {
    const list = loadRecent();
    if (!list.length) return '<div class="bs-empty">No recent sessions yet. Open a GameSet or mod folder to see it here.</div>';
    return `<div class="bs-recent">${list.map((r, i) => `
      <div class="bs-row">
        <span class="bs-thumb">${ribbonIconSvg(r.action === 'demo-ship' ? 'ship' : r.action === 'open-studio' ? 'cube' : 'gameset', 20)}</span>
        <b>${escapeHtml(r.label)}</b>
        <span class="bs-path">${escapeHtml(recentEntryPath(r))}</span>
        <span>${when(r.at)}</span>
        <span class="bs-fmt">${recentFormat(r.action)}</span>
        <span class="bs-acts"><button type="button" data-bs-recent="${i}">Open</button></span>
      </div>`).join('')}</div>`;
  }

  private samples(): string {
    const icons = this.cb.sampleIcons?.() ?? {};
    const targetVer = this.cb.getNewModVersion?.() ?? LATEST_VERSION_ID;
    return `<div class="bs-samples">${SAMPLES.map((s) => {
      const url = icons[s.key];
      const pic = url
        ? `<img class="bs-icon" src="${escapeHtml(url)}" alt="${escapeHtml(s.title)} icon" width="96" height="96" style="image-rendering:pixelated;width:96px;height:96px;object-fit:contain;border-radius:4px" />`
        : samplePic(s.key);
      const desc =
        s.key === 'default'
          ? `Load official Spacebox v${targetVer} blocks, items, textures & 3D mobs in 1 click (cached offline)`
          : s.desc;
      return `
      <button type="button" class="bs-sample" data-bs-sample="${s.key}"><span class="bs-pic">${pic}</span><b>${s.title}</b><small>${desc}</small></button>`;
    }).join('')}</div>`;
  }

  /** Re-renders the sample cards once icons that load asynchronously are ready. */
  refreshIcons(): void {
    if (this.isOpen && this.view === 'start') this.render();
  }

  private async recoverHtml(): Promise<string> {
    let list: AutosaveMeta[] = [];
    try { list = await this.cb.listRecover(); } catch { list = []; }
    this.recoverCount = list.length;
    if (!list.length) return '<div class="bs-empty">No recovery snapshots. Edits are saved here automatically about a second after you stop typing or painting.</div>';
    return `<div class="bs-recent">${list.map((m) => `
      <div class="bs-row" data-recover-id="${escapeHtml(m.id)}">
        <span class="bs-thumb">${ribbonIconSvg('recover', 20)}</span>
        <b>${escapeHtml(m.modName)}</b>
        <span class="bs-path">${m.blockCount} blocks, ${m.dirtyFiles.length} modified file${m.dirtyFiles.length === 1 ? '' : 's'}${m.bytes ? `, ${(m.bytes / 1024).toFixed(0)} KB` : ''}</span>
        <span>${when(m.at)}</span>
        <span class="bs-fmt">AUTOSAVE</span>
        <span class="bs-acts">
          <button type="button" class="primary" data-bs-restore="${escapeHtml(m.id)}">Restore Session</button>
          <button type="button" data-bs-download="${escapeHtml(m.id)}">Download .zip</button>
          <button type="button" class="btn-danger" data-bs-delete="${escapeHtml(m.id)}">Delete</button>
        </span>
      </div>`).join('')}</div>`;
  }

  private prefs(): string {
    const scale = Math.round(this.cb.getUiScale() * 100);
    return `<div class="bs-pref">
      <label for="bs-pref-scale">UI scale</label>
      <select id="bs-pref-scale">${[90, 100, 110, 125, 140].map((v) => `<option value="${v}"${v === scale ? ' selected' : ''}>${v}%</option>`).join('')}</select>
      <label for="bs-pref-autosave">Autosave recovery snapshots</label>
      <span><input id="bs-pref-autosave" type="checkbox"${this.cb.getAutosave() ? ' checked' : ''} /> keep the last 10 sessions for Recover</span>
      <label for="bs-pref-start">Show Start on launch</label>
      <span><input id="bs-pref-start" type="checkbox"${this.cb.getShowStart() ? ' checked' : ''} /></span>
    </div>`;
  }

  private shortcutsHtml(): string {
    return `<table class="bs-table"><tbody>${this.cb.shortcuts().map(([k, d]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(d)}</td></tr>`).join('')}</tbody></table>`;
  }

  private render(): void {
    const v = this.view;
    let main: string;
    if (v === 'start' || v === 'new') {
      main = `<h1>Start</h1><p class="bs-sub">Create a mod or block, open a recent session, recover autosaved work, or explore a sample.</p>
        <h3>New</h3>${this.newCards()}
        ${v === 'start' ? `<h3>Recent</h3>${this.recent()}<h3>Samples</h3>${this.samples()}` : ''}`;
    } else if (v === 'recover') {
      main = `<h1>Recover</h1><p class="bs-sub">Automatic snapshots of your edits (newest first, up to 10).</p><div id="bs-recover-list"><div class="bs-empty">Loading...</div></div>`;
    } else if (v === 'preferences') {
      main = `<h1>Preferences</h1><p class="bs-sub">Stored in this browser.</p>${this.prefs()}`;
    } else if (v === 'shortcuts') {
      main = `<h1>Keyboard shortcuts</h1><p class="bs-sub">Work in every workspace unless noted.</p>${this.shortcutsHtml()}`;
    } else {
      main = `<h1>About ${APP_BRAND.name}</h1><p class="bs-sub">${APP_BRAND.version}: Mod IDE, 3D block designer and ship builder for Spacebox v0.1.5.1 &amp; v0.1.6.</p>
        ${buildDescription() ? `<p class="bs-build">${escapeHtml(buildDescription())}</p>` : ''}
        <p><a href="${APP_BRAND.repoUrl}" target="_blank" rel="noopener noreferrer">${APP_BRAND.repoUrl.replace('https://', '')}</a></p>
        <p>Licensed under AGPL-3.0-only. Includes ports of FastNoiseLite (MIT). Made by olekkut.</p>`;
    }
    // Re-rendering replaces the rail; keep keyboard focus on the same rail button.
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    let keepId = '';
    for (let n = active; n; n = n.parentElement) if (n === this.root) { keepId = active?.id ?? ''; break; }
    this.root.innerHTML = `${this.rail()}<section class="bs-main">${main}</section>`;
    if (keepId) (this.root.querySelector(`#${keepId}`) as HTMLElement | null)?.focus?.();
    const backSpan = this.root.querySelector('#bs-back-btn span');
    if (backSpan) backSpan.textContent = `\u2039\u00a0 Back to ${this.cb.projectName()}`;
    if (v === 'recover') {
      void this.recoverHtml().then((html) => {
        const host = this.root.querySelector('#bs-recover-list');
        if (host && this.view === 'recover') host.innerHTML = html;
        const badge = this.root.querySelector('[data-bs="recover"] span');
        if (badge) badge.innerHTML = `Recover${this.recoverCount ? ` <span class="bs-badge">${this.recoverCount}</span>` : ''}`;
      });
    }
  }

  private async onClick(e: Event): Promise<void> {
    const el = (e.target as HTMLElement).closest?.('button') as HTMLButtonElement | null;
    if (!el) return;
    const d = el.dataset;
    if (d.bs) {
      switch (d.bs) {
        case 'back': if (this.hasSession()) this.close(); return;
        case 'preferences':
          if (this.cb.onPreferences) { this.cb.onPreferences(); return; }
          this.view = d.bs; this.render(); return;
        case 'start': case 'new': case 'recover': case 'shortcuts': case 'about':
          this.view = d.bs; this.render(); return;
        case 'open': this.close(); this.cb.onNew('open'); return;
        case 'save': this.close(); this.cb.onSave(); return;
        case 'saveas': this.close(); this.cb.onSaveAs(); return;
        case 'export': this.close(); this.cb.onExport(); return;
        case 'props': this.close(); this.cb.onModProperties(); return;
      }
    }
    if (d.bsNew) { this.close(); this.cb.onNew(d.bsNew as BackstageNew); return; }
    if (d.bsSample) { this.close(); this.cb.onSample(d.bsSample as BackstageSample); return; }
    if (d.bsRecent) {
      const entry = loadRecent()[Number(d.bsRecent)];
      if (entry) { this.close(); this.cb.onRecent(entry); }
      return;
    }
    if (d.bsRestore) { await this.cb.onRestore(d.bsRestore); this.close(); return; }
    if (d.bsDownload) { await this.cb.onDownload(d.bsDownload); return; }
    if (d.bsDelete) { await this.cb.onDelete(d.bsDelete); this.render(); return; }
  }

  private onChange(e: Event): void {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.id === 'bs-target-version' && isSupportedVersionId(t.value)) {
      this.cb.setNewModVersion?.(t.value);
      this.render();
    }
    else if (t.id === 'bs-pref-scale') this.cb.setUiScale(Number(t.value) / 100);
    else if (t.id === 'bs-pref-autosave') this.cb.setAutosave((t as HTMLInputElement).checked);
    else if (t.id === 'bs-pref-start') this.cb.setShowStart((t as HTMLInputElement).checked);
  }
}
