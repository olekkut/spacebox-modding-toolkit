// Browser loader & IndexedDB cache for the detached `olekkut/spacebox-gamesets` GitHub Pages mirror.
// Downloads a deterministic `.zip` pack (`default` or `full`) via CORS, streams download progress to
// `globalProgress`, caches by SHA-256 in IndexedDB, and populates `install-resources-cache`.

import { globalProgress } from '../core/async-progress';
import type { FileSource } from '../core/gameset';
import {
  REMOTE_GAMESETS_BASE_URL,
  buildMemoryFileSourceFromZip,
  parseRemoteManifest,
  resolveRemotePackUrl,
  selectRemoteVersion,
  type RemoteGameSetManifest,
} from '../core/remote-gamesets';
import { saveCachedInstallResources } from './install-resources-cache';

const DB_NAME = 'sbx.remoteGameSets.v1';
const STORE_NAME = 'packs';

interface CachedRemotePack {
  version: string;
  resolvedVersion?: string;
  pack?: 'default' | 'full';
  sha256: string;
  bytes: Uint8Array;
  cachedAt: number;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'version' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedPackByKey(key: string): Promise<CachedRemotePack | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as CachedRemotePack | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedPack(version: string | undefined, pack: 'default' | 'full'): Promise<CachedRemotePack | null> {
  if (version) {
    if (pack === 'full') {
      return readCachedPackByKey(`${version}:full`);
    }
    return (await readCachedPackByKey(`${version}:default`)) ?? (await readCachedPackByKey(version));
  }

  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const all = (req.result as CachedRemotePack[] | undefined) ?? [];
        const filtered =
          pack === 'full'
            ? all.filter((e) => e.pack === 'full' || e.version.endsWith(':full'))
            : all.filter((e) => e.pack !== 'full' && !e.version.endsWith(':full'));
        const pool = filtered.length > 0 ? filtered : all;
        pool.sort((a, b) => (b.cachedAt ?? 0) - (a.cachedAt ?? 0));
        resolve(pool[0] ?? null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeCachedPack(entry: CachedRemotePack): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function readResponseBytesWithProgress(
  res: Response,
  expectedBytes: number,
  onProgress: (pct: number | null, loadedBytes: number, totalBytes: number) => void,
): Promise<Uint8Array> {
  const headerLen = Number(res.headers?.get?.('content-length') ?? 0);
  const totalBytes =
    Number.isFinite(headerLen) && headerLen > 0
      ? headerLen
      : Number.isFinite(expectedBytes) && expectedBytes > 0
      ? expectedBytes
      : 0;

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        loaded += value.byteLength;
        if (totalBytes > 0) {
          const ratio = Math.min(1, loaded / totalBytes);
          onProgress(Math.round(5 + ratio * 65), loaded, totalBytes);
        } else {
          onProgress(null, loaded, 0);
        }
      }
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }

  const buf = await res.arrayBuffer();
  onProgress(70, buf.byteLength, totalBytes || buf.byteLength);
  return new Uint8Array(buf);
}

export async function fetchRemoteManifest(baseUrl = REMOTE_GAMESETS_BASE_URL): Promise<RemoteGameSetManifest> {
  const url = resolveRemotePackUrl('manifest.json', baseUrl);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Failed to fetch Spacebox GameSet manifest (HTTP ${res.status})`);
  const parsed = parseRemoteManifest(await res.json());
  if (!parsed) throw new Error('Invalid Spacebox GameSet manifest format');
  return parsed;
}

export interface RemoteGameSetLoadResult {
  version: string;
  pack: 'default' | 'full';
  src: FileSource;
  fromCache: boolean;
  fileCount: number;
  resourceCount: number;
  resourceFiles: Map<string, Uint8Array>;
}

/**
 * Loads the official Spacebox Default GameSet or Full Resources pack from the detached
 * GitHub Pages mirror, using IndexedDB caching keyed by SHA-256 and reporting progress via `globalProgress`.
 */
export async function fetchRemoteDefaultGameSet(opts?: {
  version?: string;
  pack?: 'default' | 'full';
  baseUrl?: string;
  onStatus?: (msg: string) => void;
  onProgress?: (pct: number | null, step?: string) => void;
}): Promise<RemoteGameSetLoadResult> {
  const baseUrl = opts?.baseUrl ?? REMOTE_GAMESETS_BASE_URL;
  const requestedPack: 'default' | 'full' = opts?.pack ?? 'default';
  const taskLabel =
    requestedPack === 'full' ? 'Loading Spacebox Online Resources' : 'Loading Spacebox Default GameSet';

  return globalProgress.runTask(
    {
      label: taskLabel,
      scope: 'global',
      targetId: 'global',
      progress: 0,
    },
    async (reporter) => {
      const emit = (pct: number | null, step: string, notifyStatus = true): void => {
        reporter.update(pct, step);
        opts?.onProgress?.(pct, step);
        if (notifyStatus) {
          opts?.onStatus?.(step);
        }
      };

      let zipBytes: Uint8Array | null = null;
      let resolvedVersion = opts?.version ?? '0.1.5.1';
      let effectivePack: 'default' | 'full' = requestedPack;
      let fromCache = false;

      try {
        emit(5, 'Checking Spacebox GameSet mirror...');
        const manifest = await fetchRemoteManifest(baseUrl);
        const chosen = selectRemoteVersion(manifest, opts?.version);
        if (!chosen) throw new Error('No GameSet versions listed in remote manifest');
        resolvedVersion = chosen.version;

        const useFull = requestedPack === 'full' && Boolean(chosen.fullPack);
        const packInfo = useFull ? chosen.fullPack! : chosen.defaultPack;
        effectivePack = useFull ? 'full' : 'default';
        const packLabel = effectivePack === 'full' ? 'Full Resources Pack' : 'Default GameSet';

        const cached = await readCachedPack(chosen.version, effectivePack);
        if (cached && cached.sha256 === packInfo.sha256 && cached.bytes?.byteLength > 0) {
          zipBytes = cached.bytes instanceof Uint8Array ? cached.bytes : new Uint8Array(cached.bytes);
          fromCache = true;
          emit(70, `Loaded Spacebox ${chosen.version} ${packLabel} from browser cache...`);
        } else {
          const mb = (packInfo.bytes / (1024 * 1024)).toFixed(1);
          emit(10, `Downloading Spacebox ${chosen.version} ${packLabel} (${mb} MB)...`);
          const packUrl = resolveRemotePackUrl(packInfo.path, baseUrl);
          const res = await fetch(packUrl);
          if (!res.ok) throw new Error(`Failed to download ${packLabel} (HTTP ${res.status})`);
          zipBytes = await readResponseBytesWithProgress(res, packInfo.bytes, (pct, loaded, total) => {
            const loadedMb = (loaded / (1024 * 1024)).toFixed(1);
            const stepMsg =
              total > 0
                ? `Downloading Spacebox ${chosen.version} ${packLabel} (${loadedMb}/${(total / (1024 * 1024)).toFixed(1)} MB)...`
                : `Downloading Spacebox ${chosen.version} ${packLabel} (${loadedMb} MB)...`;
            emit(pct, stepMsg, false);
          });
          const cacheKey = effectivePack === 'full' ? `${chosen.version}:full` : chosen.version;
          await writeCachedPack({
            version: cacheKey,
            resolvedVersion: chosen.version,
            pack: effectivePack,
            sha256: packInfo.sha256,
            bytes: zipBytes,
            cachedAt: Date.now(),
          });
        }
      } catch (err) {
        const fallback = await readCachedPack(opts?.version, requestedPack);
        if (fallback && fallback.bytes?.byteLength > 0) {
          zipBytes = fallback.bytes instanceof Uint8Array ? fallback.bytes : new Uint8Array(fallback.bytes);
          resolvedVersion = fallback.resolvedVersion ?? fallback.version.replace(/:(default|full)$/, '');
          effectivePack = fallback.pack ?? (fallback.version.endsWith(':full') ? 'full' : 'default');
          fromCache = true;
          emit(70, `Offline: loaded cached Spacebox ${resolvedVersion} GameSet...`);
        } else {
          throw err;
        }
      }

      emit(80, `Unpacking Spacebox ${resolvedVersion} archive...`);
      const unpacked = buildMemoryFileSourceFromZip(zipBytes);
      if (unpacked.resourceFiles.size > 0) {
        emit(92, 'Caching Spacebox install resources...', false);
        await saveCachedInstallResources(unpacked.resourceFiles, resolvedVersion);
      }
      emit(100, `Loaded Spacebox ${resolvedVersion} (${Object.keys(unpacked.files).length} files)`, false);

      return {
        version: resolvedVersion,
        pack: effectivePack,
        src: unpacked.src,
        fromCache,
        fileCount: Object.keys(unpacked.files).length,
        resourceCount: unpacked.resourceFiles.size,
        resourceFiles: unpacked.resourceFiles,
      };
    },
  );
}
