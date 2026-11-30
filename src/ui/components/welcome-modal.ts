// Startup welcome screen: quick starts on the left, recent files and demos on the right.
import { APP_BRAND } from '../../core/brand';

export type WelcomeAction =
  | 'open-gameset'
  | 'open-extension'
  | 'new-extension'
  | 'load-mechworks'
  | 'open-studio'
  | 'open-ships'
  | 'load-dev-gameset'
  | 'demo-ship';

export interface RecentEntry {
  label: string;
  action: WelcomeAction;
  at: number;
}

const RECENT_KEY = 'spacebox_recent_v1';
const SHOW_KEY = 'spacebox_welcome_show_v1';
const STARTUP_MODE_KEY = 'spacebox_startup_screen_v1';

export type StartupScreenMode = 'hub' | 'splash' | 'off';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function loadStartupScreenMode(): StartupScreenMode {
  if (typeof navigator !== 'undefined' && navigator.webdriver) return 'off';
  try {
    const stored = localStorage.getItem(STARTUP_MODE_KEY);
    if (stored === 'hub' || stored === 'splash' || stored === 'off') return stored;
  } catch { /* storage unavailable */ }
  return readJson<boolean>(SHOW_KEY, true) === false ? 'off' : 'hub';
}

export function saveStartupScreenMode(mode: StartupScreenMode): void {
  const clean: StartupScreenMode = mode === 'splash' || mode === 'off' ? mode : 'hub';
  try {
    localStorage.setItem(STARTUP_MODE_KEY, clean);
    localStorage.setItem(SHOW_KEY, JSON.stringify(clean !== 'off'));
  } catch { /* storage unavailable */ }
}

export function loadRecent(): RecentEntry[] {
  const v = readJson<RecentEntry[]>(RECENT_KEY, []);
  return Array.isArray(v) ? v.filter((e) => e && typeof e.label === 'string') : [];
}

/** Remembers an opened folder/mod/file (most recent first, max 8, no duplicates by label). */
export function rememberRecent(label: string, action: WelcomeAction): void {
  const list = loadRecent().filter((e) => e.label !== label);
  list.unshift({ label, action, at: Date.now() });
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8))); } catch { /* storage unavailable */ }
}

export function shouldShowWelcomeOnStartup(): boolean {
  return loadStartupScreenMode() !== 'off';
}

export function setShowWelcomeOnStartup(show: boolean): void {
  if (!show) {
    saveStartupScreenMode('off');
  } else if (loadStartupScreenMode() === 'off') {
    saveStartupScreenMode('hub');
  }
}

function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const LEFT: Array<[WelcomeAction, string]> = [
  ['open-gameset', 'Open Spacebox GameSet Folder...'],
  ['open-extension', 'Open Extension Mod Folder...'],
  ['new-extension', 'New Blank Extension Mod'],
  ['load-mechworks', "Load olekkut's MechWorks (26 3D Blocks)"],
  ['open-studio', '3D Model & Paint Studio'],
  ['open-ships', 'Ship & Blueprint Converter (.schem / .sbs)'],
];

export class WelcomeModal {
  private el: HTMLElement | null = null;
  private keyHandler = (e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); };

  constructor(private readonly onAction: (a: WelcomeAction) => void, private readonly devGameSet: () => Promise<boolean>) {}

  get isOpen(): boolean {
    return !!this.el;
  }

  async open(): Promise<void> {
    if (this.el) return;
    const dev = await this.devGameSet().catch(() => false);
    const recent = loadRecent();
    const wrap = document.createElement('div');
    wrap.className = 'welcome-backdrop';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;';
    const btn = (a: WelcomeAction, label: string) =>
      `<button type="button" class="welcome-btn" data-wa="${a}" style="display:block;width:100%;text-align:left;margin:0 0 3px;padding:5px 8px;background:var(--panel2,#25252a);border:1px solid var(--line2,#383842);color:var(--text,#dcdce0);cursor:pointer;">${esc(label)}</button>`;
    const checked = readJson<boolean>(SHOW_KEY, true) !== false;
    wrap.innerHTML = `
      <div class="welcome-card" role="dialog" aria-label="Welcome" style="width:560px;max-width:96vw;background:#1e1e22;border:1px solid #383842;color:var(--text,#dcdce0);font-size:12px;">
        <div style="height:96px;position:relative;border-bottom:1px solid #2c2f3a;background:#0b0c10;overflow:hidden;">
          <svg viewBox="0 0 560 96" width="560" height="96" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;display:block;" aria-hidden="true">
            <defs>
              <radialGradient id="wm-flare-amber" cx="12%" cy="10%" r="58%">
                <stop offset="0%" stop-color="#d9822b" stop-opacity="0.38"/>
                <stop offset="60%" stop-color="#d9822b" stop-opacity="0.10"/>
                <stop offset="100%" stop-color="#d9822b" stop-opacity="0"/>
              </radialGradient>
              <radialGradient id="wm-flare-cyan" cx="88%" cy="15%" r="55%">
                <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.36"/>
                <stop offset="58%" stop-color="#38bdf8" stop-opacity="0.10"/>
                <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
              </radialGradient>
              <radialGradient id="wm-flare-emerald" cx="54%" cy="110%" r="48%">
                <stop offset="0%" stop-color="#34d399" stop-opacity="0.24"/>
                <stop offset="65%" stop-color="#34d399" stop-opacity="0.05"/>
                <stop offset="100%" stop-color="#34d399" stop-opacity="0"/>
              </radialGradient>
              <linearGradient id="wm-cube-stroke" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#f2a84c"/>
                <stop offset="100%" stop-color="#38bdf8"/>
              </linearGradient>
              <pattern id="wm-showcase-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(255,255,255,0.075)" stroke-width="1"/>
              </pattern>
            </defs>
            <rect width="560" height="96" fill="#0b0c10"/>
            <rect width="560" height="96" fill="url(#wm-flare-amber)"/>
            <rect width="560" height="96" fill="url(#wm-flare-cyan)"/>
            <rect width="560" height="96" fill="url(#wm-flare-emerald)"/>
            <rect width="560" height="96" fill="url(#wm-showcase-grid)"/>
            <g stroke-linejoin="round" stroke-linecap="round">
              <polygon points="478,14 508,31 478,48 448,31" fill="#38bdf8" fill-opacity="0.10"/>
              <polygon points="448,31 478,48 478,82 448,65" fill="#d9822b" fill-opacity="0.10"/>
              <polygon points="508,31 478,48 478,82 508,65" fill="#34d399" fill-opacity="0.06"/>
              <polygon points="478,14 508,31 508,65 478,82 448,65 448,31" fill="none" stroke="url(#wm-cube-stroke)" stroke-width="1.6"/>
              <path d="M448 31 L478 48 L508 31 M478 48 L478 82" fill="none" stroke="url(#wm-cube-stroke)" stroke-width="1.35" opacity="0.9"/>
            </g>
          </svg>
          <div style="position:absolute;left:16px;bottom:14px;font-size:21px;font-weight:700;letter-spacing:.02em;color:#f6f7fa;">${APP_BRAND.name}</div>
          <span style="position:absolute;left:16px;top:12px;font-size:10px;font-weight:600;padding:2px 7px;border-radius:3px;background:rgba(36,28,20,0.88);border:1px solid #af6c2a;color:#f2a84c;">${esc(APP_BRAND.version)}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:14px 16px;">
          <div><div style="color:var(--dim,#8c8c96);margin-bottom:6px;">New / Start</div>${LEFT.map(([a, l]) => btn(a, l)).join('')}</div>
          <div><div style="color:var(--dim,#8c8c96);margin-bottom:6px;">Recent &amp; Quick Demos</div>
            ${recent.length ? recent.map((r) => btn(r.action, r.label)).join('') : '<div style="color:var(--dim,#8c8c96);margin-bottom:6px;">No recent files yet.</div>'}
            ${btn('load-dev-gameset', dev ? 'Load Default GameSet (Local Dev)' : 'Load Spacebox Default GameSet (Online)')}
            ${btn('demo-ship', 'Try Demo Ship (Starter Corvette Mk1)')}
          </div>
        </div>
        <div style="padding:8px 16px;border-top:1px solid #111113;display:flex;align-items:center;gap:6px;">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" id="welcome-show" ${checked ? 'checked' : ''}/> Show Welcome Screen on startup</label>
        </div>
      </div>`;
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) this.close(); });
    wrap.querySelectorAll<HTMLButtonElement>('.welcome-btn').forEach((b) =>
      b.addEventListener('click', () => { const a = b.dataset.wa as WelcomeAction; this.close(); this.onAction(a); }));
    wrap.querySelector<HTMLInputElement>('#welcome-show')?.addEventListener('change', (e) => {
      saveStartupScreenMode((e.target as HTMLInputElement).checked ? 'splash' : 'off');
    });
    document.body.appendChild(wrap);
    document.addEventListener('keydown', this.keyHandler);
    this.el = wrap;
  }

  close(): void {
    this.el?.remove();
    this.el = null;
    document.removeEventListener('keydown', this.keyHandler);
  }
}
