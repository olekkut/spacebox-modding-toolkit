// Persistent browser-local IndexedDB cache for linked Spacebox install Resources/ assets
// (e.g. Resources/Models/Mobs/*.obj, Resources/Textures/Mobs/*.png, Resources/Editor/field-help.json).
// Lets hosted web users (Cloudflare Pages / GitHub Pages) link their local Spacebox Resources folder ONCE
// so real in-game 3D mob models render automatically across sessions without bundling proprietary game assets.

const DB_NAME = 'sbx.installResources.v1';
const STORE_NAME = 'files';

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

/** Normalizes any picked path from Spacebox root, Resources/, Models/Mobs/, or Textures/Mobs/ into a canonical Resources/... key. */
export function normalizeInstallResourcePath(rawPath: string): string | null {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const full = norm.match(/(?:^|\/)(Resources\/(?:Models\/Mobs|Textures\/Mobs|Editor)\/.+)$/i);
  if (full && full[1]) {
    const rest = full[1].slice('Resources/'.length);
    return `Resources/${rest}`;
  }
  const sub = norm.match(/(?:^|\/)((?:Models\/Mobs|Textures\/Mobs|Editor)\/.+)$/i);
  if (sub && sub[1]) {
    return `Resources/${sub[1]}`;
  }
  const lower = norm.toLowerCase();
  const base = norm.slice(norm.lastIndexOf('/') + 1);
  if (lower.endsWith('field-help.json')) return 'Resources/Editor/field-help.json';
  if (/\.obj$/i.test(base) && (lower.includes('mob') || lower.includes('parasite') || lower.includes('spacer'))) {
    return `Resources/Models/Mobs/${base}`;
  }
  if (/\.png$/i.test(base) && (lower.includes('mob') || lower.includes('parasite') || lower.includes('spacer'))) {
    return `Resources/Textures/Mobs/${base}`;
  }
  return null;
}

export async function loadCachedInstallResources(): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const db = await openDb();
  if (!db) return out;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (cur) {
          const val = cur.value;
          if (typeof cur.key === 'string' && val instanceof Uint8Array && val.byteLength > 0) {
            out.set(cur.key, val);
          } else if (typeof cur.key === 'string' && val instanceof ArrayBuffer && val.byteLength > 0) {
            out.set(cur.key, new Uint8Array(val));
          }
          cur.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => resolve(out);
    } catch {
      resolve(out);
    }
  });
}

export async function saveCachedInstallResources(entries: Map<string, Uint8Array> | Record<string, Uint8Array>): Promise<number> {
  const list = entries instanceof Map ? Array.from(entries.entries()) : Object.entries(entries);
  if (list.length === 0) return 0;
  const db = await openDb();
  if (!db) return 0;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      let count = 0;
      for (const [k, v] of list) {
        if (v && v.byteLength > 0) {
          store.put(v, k);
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
