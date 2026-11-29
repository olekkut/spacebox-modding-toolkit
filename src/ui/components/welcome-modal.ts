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

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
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
  if (typeof navigator !== 'undefined' && navigator.webdriver) return false; // automated runs are never blocked
  return readJson<boolean>(SHOW_KEY, true) !== false;
}

export function setShowWelcomeOnStartup(show: boolean): void {
  try { localStorage.setItem(SHOW_KEY, JSON.stringify(show)); } catch { /* storage unavailable */ }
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
        <div style="height:88px;position:relative;border-bottom:1px solid #111113;background:
          linear-gradient(#383842 1px,transparent 1px) 0 0/16px 16px,linear-gradient(90deg,#383842 1px,transparent 1px) 0 0/16px 16px,#141416;overflow:hidden;">
          <svg viewBox="0 0 560 88" width="560" height="88" style="position:absolute;inset:0;max-width:100%;" aria-hidden="true">
            <g fill="none" stroke="#d9822b" stroke-width="1.5"><path d="M380 62 456 24l76 38-76 38z" transform="translate(0,-14)"/><path d="M380 48v28l76 38V62M532 48v28l-76 38" transform="translate(0,-14)"/></g>
          </svg>
          <div style="position:absolute;left:16px;bottom:12px;font-size:22px;font-weight:700;letter-spacing:.02em;">${APP_BRAND.name}</div>
          <span style="position:absolute;left:16px;top:10px;font-size:10px;padding:1px 6px;border:1px solid #d9822b;color:#d9822b;">v0.1.5.1</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:14px 16px;">
          <div><div style="color:var(--dim,#8c8c96);margin-bottom:6px;">New / Start</div>${LEFT.map(([a, l]) => btn(a, l)).join('')}</div>
          <div><div style="color:var(--dim,#8c8c96);margin-bottom:6px;">Recent &amp; Quick Demos</div>
            ${recent.length ? recent.map((r) => btn(r.action, r.label)).join('') : '<div style="color:var(--dim,#8c8c96);margin-bottom:6px;">No recent files yet.</div>'}
            ${dev ? btn('load-dev-gameset', 'Load Default GameSet (Dev Server)') : ''}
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
      try { localStorage.setItem(SHOW_KEY, JSON.stringify((e.target as HTMLInputElement).checked)); } catch { /* storage unavailable */ }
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
