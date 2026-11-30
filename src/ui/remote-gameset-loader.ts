// Browser loader & IndexedDB cache for the detached `olekkut/spacebox-gamesets` GitHub Pages mirror.
// Downloads a single deterministic `.zip` pack (~3.5 MB) via CORS, caches it by SHA-256 in IndexedDB
// for instant offline reloads, and also populates `install-resources-cache` so 3D mob models render immediately.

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

async function readCachedPack(version?: string): Promise<CachedRemotePack | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      if (version) {
        const req = store.get(version);
        req.onsuccess = () => resolve((req.result as CachedRemotePack | undefined) ?? null);
        req.onerror = () => resolve(null);
      } else {
        const req = store.getAll();
        req.onsuccess = () => {
          const all = (req.result as CachedRemotePack[] | undefined) ?? [];
          all.sort((a, b) => (b.cachedAt ?? 0) - (a.cachedAt ?? 0));
          resolve(all[0] ?? null);
        };
        req.onerror = () => resolve(null);
      }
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
  src: FileSource;
  fromCache: boolean;
  fileCount: number;
}

/**
 * Loads the official Spacebox Default GameSet (with Mob 3D models & field-help metadata)
 * from the detached GitHub Pages mirror, using IndexedDB caching keyed by SHA-256.
 */
export async function fetchRemoteDefaultGameSet(opts?: {
  version?: string;
  baseUrl?: string;
  onStatus?: (msg: string) => void;
}): Promise<RemoteGameSetLoadResult> {
  const baseUrl = opts?.baseUrl ?? REMOTE_GAMESETS_BASE_URL;
  let zipBytes: Uint8Array | null = null;
  let resolvedVersion = opts?.version ?? '0.1.5.1';
  let fromCache = false;

  try {
    opts?.onStatus?.('Checking Spacebox GameSet mirror...');
    const manifest = await fetchRemoteManifest(baseUrl);
    const chosen = selectRemoteVersion(manifest, opts?.version);
    if (!chosen) throw new Error('No GameSet versions listed in remote manifest');
    resolvedVersion = chosen.version;

    const cached = await readCachedPack(chosen.version);
    if (cached && cached.sha256 === chosen.defaultPack.sha256 && cached.bytes?.byteLength > 0) {
      zipBytes = cached.bytes instanceof Uint8Array ? cached.bytes : new Uint8Array(cached.bytes);
      fromCache = true;
      opts?.onStatus?.(`Loaded Spacebox ${chosen.version} Default GameSet from browser cache...`);
    } else {
      const mb = (chosen.defaultPack.bytes / (1024 * 1024)).toFixed(1);
      opts?.onStatus?.(`Downloading Spacebox ${chosen.version} Default GameSet (${mb} MB)...`);
      const packUrl = resolveRemotePackUrl(chosen.defaultPack.path, baseUrl);
      const res = await fetch(packUrl);
      if (!res.ok) throw new Error(`Failed to download Default GameSet pack (HTTP ${res.status})`);
      zipBytes = new Uint8Array(await res.arrayBuffer());
      await writeCachedPack({
        version: chosen.version,
        sha256: chosen.defaultPack.sha256,
        bytes: zipBytes,
        cachedAt: Date.now(),
      });
    }
  } catch (err) {
    // Offline fallback: use the most recent cached GameSet pack if available
    const fallback = await readCachedPack(opts?.version);
    if (fallback && fallback.bytes?.byteLength > 0) {
      zipBytes = fallback.bytes instanceof Uint8Array ? fallback.bytes : new Uint8Array(fallback.bytes);
      resolvedVersion = fallback.version;
      fromCache = true;
      opts?.onStatus?.(`Offline: loaded cached Spacebox ${fallback.version} Default GameSet...`);
    } else {
      throw err;
    }
  }

  opts?.onStatus?.(`Unpacking Spacebox ${resolvedVersion} Default GameSet...`);
  const unpacked = buildMemoryFileSourceFromZip(zipBytes);
  if (unpacked.resourceFiles.size > 0) {
    void saveCachedInstallResources(unpacked.resourceFiles);
  }
  return {
    version: resolvedVersion,
    src: unpacked.src,
    fromCache,
    fileCount: Object.keys(unpacked.files).length,
  };
}
