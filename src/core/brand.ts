// Product name, version, and release channel detection (Main Stable vs Dev Nightly).

export type ReleaseChannel = 'main' | 'dev';

declare const __APP_CHANNEL__: string | undefined;

export function detectReleaseChannel(opts?: {
  buildChannel?: string;
  hostname?: string;
  search?: string;
}): ReleaseChannel {
  const search = opts?.search ?? (typeof location !== 'undefined' ? location.search : '');
  if (search) {
    const q = new URLSearchParams(search).get('channel')?.toLowerCase();
    if (q === 'dev' || q === 'nightly') return 'dev';
    if (q === 'main' || q === 'stable') return 'main';
  }
  const host = (opts?.hostname ?? (typeof location !== 'undefined' ? location.hostname : '')).toLowerCase();
  if (host.startsWith('dev.') || host.includes('-dev.')) return 'dev';
  if (host === 'olekkut.github.io' || host === 'spacebox-modding-toolkit.pages.dev') return 'main';

  const buildCh = (opts?.buildChannel ?? (typeof __APP_CHANNEL__ !== 'undefined' ? __APP_CHANNEL__ : 'main')).toLowerCase();
  return buildCh === 'dev' || buildCh.startsWith('feat/') || buildCh.startsWith('fix/') ? 'dev' : 'main';
}

export const APP_BRAND = {
  name: 'Modding Toolkit for Spacebox',
  shortName: 'Modding Toolkit',
  subtitle: 'for Spacebox',
  version: 'Epoch 0 (Alpha)',
  repoUrl: 'https://github.com/olekkut/spacebox-modding-toolkit',
} as const;

/** Build stamp baked in by Vite (`__APP_BUILD__`): commit count on the built branch, short commit, commit date. */
export interface BuildInfo {
  /** Number of commits on the built branch; null when the clone had no full history. */
  number: number | null;
  /** Short commit hash, or '' when unknown. */
  sha: string;
  /** ISO date of the built commit (the last update), or '' when unknown. */
  date: string;
}

declare const __APP_BUILD__: BuildInfo | undefined;

export const BUILD_INFO: BuildInfo =
  typeof __APP_BUILD__ !== 'undefined' && __APP_BUILD__ ? __APP_BUILD__ : { number: null, sha: '', date: '' };

/** `2026-12-08` (UTC) from an ISO date, or '' when it can't be parsed. */
export function formatBuildDate(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '';
}

/** Short build tag for badges: `#412`, or the short commit when no number is known. */
export function buildTag(info: BuildInfo = BUILD_INFO): string {
  if (info.number != null) return `#${info.number}`;
  return info.sha ? `@${info.sha}` : '';
}

/** Version label for the title bar and status bar, e.g. `Epoch 0 (Alpha) dev-nightly-build #412`. */
export function versionLabel(channel: ReleaseChannel, info: BuildInfo = BUILD_INFO, base: string = APP_BRAND.version): string {
  return [base, channel === 'dev' ? 'dev-nightly-build' : '', buildTag(info)].filter(Boolean).join(' ');
}

/** One-line build description for tooltips and About, e.g. `Build 412 · commit a0181e7 · updated 2026-12-08`. */
export function buildDescription(info: BuildInfo = BUILD_INFO): string {
  const parts: string[] = [];
  if (info.number != null) parts.push(`Build ${info.number}`);
  if (info.sha) parts.push(`commit ${info.sha}`);
  const d = formatBuildDate(info.date);
  if (d) parts.push(`updated ${d}`);
  return parts.join(' · ');
}
