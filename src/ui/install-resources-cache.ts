// Persistent browser-local IndexedDB cache for linked Spacebox install Resources/ assets
// (Editor/field-help.json, Models/Mobs, Textures/Mobs, Models/Player, Textures/Skins, Audio, Textures/{UI,Effects,Items}).
// Engine-internal files (Shaders/, Settings.json, Dashboard/, Fonts/, default_input.json, theme.json) are rejected.

const DB_NAME = 'sbx.installResources.v1';
const STORE_NAME = 'files';
const VERSIONED_FIELD_HELP_PREFIX = '__versioned_field_help__:';
const UNVERSIONED_FIELD_HELP_META_KEY = '__meta_field_help_version__';

const REJECTED_PATH_RE =
  /(?:^|\/)(?:shaders|dashboard|fonts)(?:\/|$)|(?:^|\/)(?:settings\.json|default_input\.json|theme\.json)$/i;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function canonicalizeSubpath(sub: string): string | null {
  if (REJECTED_PATH_RE.test(sub)) return null;
  let m: RegExpMatchArray | null;
  if (/^editor\/field-help\.json$/i.test(sub)) {
    return 'Resources/Editor/field-help.json';
  }
  if ((m = sub.match(/^models\/mobs\/([^/]+\.obj)$/i))) {
    return `Resources/Models/Mobs/${m[1]}`;
  }
  if ((m = sub.match(/^textures\/mobs\/([^/]+\.png)$/i))) {
    return `Resources/Textures/Mobs/${m[1]}`;
  }
  if ((m = sub.match(/^models\/player\/([^/]+\.obj)$/i))) {
    return `Resources/Models/Player/${m[1]}`;
  }
  if ((m = sub.match(/^textures\/skins\/([^/]+\.(?:png|jpg|jpeg))$/i))) {
    return `Resources/Textures/Skins/${m[1]}`;
  }
  if ((m = sub.match(/^audio\/(.+\.(?:ogg|wav|mp3))$/i))) {
    return `Resources/Audio/${m[1]}`;
  }
  if ((m = sub.match(/^textures\/(ui|effects|items)\/(.+\.png)$/i))) {
    const folder =
      m[1]!.toLowerCase() === 'ui'
        ? 'UI'
        : m[1]!.toLowerCase() === 'effects'
        ? 'Effects'
        : 'Items';
    return `Resources/Textures/${folder}/${m[2]}`;
  }
  return null;
}

/** Normalizes any picked path from Spacebox root, Resources/, or supported subfolders into a canonical Resources/... key. */
export function normalizeInstallResourcePath(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.endsWith('/') || /[\x00-\x1f\x7f:]/.test(norm)) return null;
  const segs = norm.split('/');
  if (segs.some((s) => !s || s === '.' || s === '..')) return null;

  if (REJECTED_PATH_RE.test(norm)) return null;

  const full = norm.match(/(?:^|\/)resources\/(.+)$/i);
  if (full && full[1]) {
    return canonicalizeSubpath(full[1]);
  }

  const sub = norm.match(
    /(?:^|\/)((?:editor|models\/mobs|textures\/mobs|models\/player|textures\/skins|audio|textures\/(?:ui|effects|items))\/.+)$/i,
  );
  if (sub && sub[1]) {
    return canonicalizeSubpath(sub[1]);
  }

  const lower = norm.toLowerCase();
  const base = norm.slice(norm.lastIndexOf('/') + 1);
  if (lower === 'field-help.json' || lower.endsWith('/field-help.json')) {
    return 'Resources/Editor/field-help.json';
  }
  if (/\.obj$/i.test(base) && (lower.includes('mob') || lower.includes('parasite') || lower.includes('spacer'))) {
    return `Resources/Models/Mobs/${base}`;
  }
  if (/\.png$/i.test(base) && (lower.includes('mob') || lower.includes('parasite') || lower.includes('spacer'))) {
    return `Resources/Textures/Mobs/${base}`;
  }
  return null;
}

function toBytes(val: unknown): Uint8Array | null {
  if (val instanceof Uint8Array && val.byteLength > 0) return val;
  if (val instanceof ArrayBuffer && val.byteLength > 0) return new Uint8Array(val);
  return null;
}

export async function loadCachedInstallResources(preferredVersion?: string): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const db = await openDb();
  if (!db) return out;
  const wantVer = preferredVersion?.trim() || '';
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      let versionedHelp: Uint8Array | null = null;
      let metaVer = '';
      req.onsuccess = () => {
        const cur = req.result;
        if (cur) {
          if (typeof cur.key === 'string') {
            const bytes = toBytes(cur.value);
            if (cur.key === UNVERSIONED_FIELD_HELP_META_KEY && bytes) {
              metaVer = new TextDecoder().decode(bytes).trim();
            } else if (wantVer && cur.key === `${VERSIONED_FIELD_HELP_PREFIX}${wantVer}` && bytes) {
              versionedHelp = bytes;
            } else if (!cur.key.startsWith('__') && bytes) {
              out.set(cur.key, bytes);
            }
          }
          cur.continue();
        } else {
          if (wantVer) {
            if (versionedHelp) {
              out.set('Resources/Editor/field-help.json', versionedHelp);
            } else if (metaVer && metaVer !== wantVer) {
              out.delete('Resources/Editor/field-help.json');
            }
          }
          resolve(out);
        }
      };
      req.onerror = () => resolve(out);
    } catch {
      resolve(out);
    }
  });
}

export async function loadCachedFieldHelpForVersion(version: string): Promise<Uint8Array | null> {
  const wantVer = version.trim();
  if (!wantVer) return null;
  const cached = await loadCachedInstallResources(wantVer);
  return cached.get('Resources/Editor/field-help.json') ?? null;
}

export async function saveCachedInstallResources(
  entries: Map<string, Uint8Array> | Record<string, Uint8Array>,
  opts?: { version?: string } | string,
): Promise<number> {
  const list = entries instanceof Map ? Array.from(entries.entries()) : Object.entries(entries);
  if (list.length === 0) return 0;
  const db = await openDb();
  if (!db) return 0;
  const versionTag = typeof opts === 'string' ? opts.trim() : opts?.version?.trim() || '';
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      let count = 0;
      for (const [k, v] of list) {
        const canonical = normalizeInstallResourcePath(k);
        if (canonical && v && v.byteLength > 0) {
          store.put(v, canonical);
          if (canonical === 'Resources/Editor/field-help.json') {
            if (versionTag) {
              store.put(v, `${VERSIONED_FIELD_HELP_PREFIX}${versionTag}`);
              store.put(new TextEncoder().encode(versionTag), UNVERSIONED_FIELD_HELP_META_KEY);
            } else {
              store.delete(UNVERSIONED_FIELD_HELP_META_KEY);
            }
          }
          count++;
        }
      }
      tx.oncomplete = () => resolve(count);
      tx.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

export async function clearCachedInstallResources(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function resourceCategoryForPath(path: string): string {
  const norm = path.replace(/^Resources\//i, '');
  if (/^Audio\//i.test(norm)) return 'Audio';
  if (/^Editor\//i.test(norm)) return 'Editor';
  if (/^Models\/Mobs\//i.test(norm)) return 'Models/Mobs';
  if (/^Textures\/Mobs\//i.test(norm)) return 'Textures/Mobs';
  if (/^Models\/Player\//i.test(norm)) return 'Models/Player';
  if (/^Textures\/Skins\//i.test(norm)) return 'Textures/Skins';
  if (/^Textures\/UI\//i.test(norm)) return 'Textures/UI';
  if (/^Textures\/Effects\//i.test(norm)) return 'Textures/Effects';
  if (/^Textures\/Items\//i.test(norm)) return 'Textures/Items';
  return 'Other';
}

export async function getCachedResourceStats(): Promise<{
  fileCount: number;
  totalBytes: number;
  byCategory: Record<string, number>;
}> {
  const cached = await loadCachedInstallResources();
  let fileCount = 0;
  let totalBytes = 0;
  const byCategory: Record<string, number> = {};
  for (const [path, bytes] of cached.entries()) {
    fileCount++;
    totalBytes += bytes.byteLength;
    const cat = resourceCategoryForPath(path);
    byCategory[cat] = (byCategory[cat] ?? 0) + 1;
  }
  return { fileCount, totalBytes, byCategory };
}
