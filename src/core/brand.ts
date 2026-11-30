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
