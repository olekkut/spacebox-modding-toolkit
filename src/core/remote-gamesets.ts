// Detached remote Spacebox Default GameSet mirror parser & in-memory ZIP FileSource adapter.
// Pure TypeScript (zero DOM / Three.js imports). Points to the separate `olekkut/spacebox-gamesets`
// repository (hosted with PasterLak's explicit permission; All Rights Reserved by PasterLak).
// Kept isolated in one file so the link can be changed, disabled, or detached cleanly at any time.

import { unzipSync } from 'fflate';
import type { FileSource } from './gameset';

export const REMOTE_GAMESETS_BASE_URL = 'https://olekkut.github.io/spacebox-gamesets';

export interface RemotePackInfo {
  path: string;
  sha256: string;
  bytes: number;
  files: number;
}

export interface RemoteGameSetVersion {
  version: string;
  defaultPack: RemotePackInfo;
  fullPack?: RemotePackInfo;
}

export interface RemoteGameSetManifest {
  schemaVersion: number;
  attribution?: string;
  latest: string | null;
  versions: RemoteGameSetVersion[];
}

function isValidPack(v: unknown): v is RemotePackInfo {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  if (typeof r.path !== 'string' || r.path.length === 0 || /[\x00-\x1f\x7f:]/.test(r.path)) return false;
  const segs = r.path.replace(/\\/g, '/').split('/').filter(Boolean);
  if (segs.length === 0 || segs.some((s) => s === '.' || s === '..')) return false;
  return (
    typeof r.sha256 === 'string' &&
    typeof r.bytes === 'number' &&
    Number.isFinite(r.bytes) &&
    r.bytes >= 0 &&
    typeof r.files === 'number' &&
    Number.isFinite(r.files) &&
    r.files >= 0
  );
}

/** Validates and normalizes a parsed `manifest.json` from `spacebox-gamesets`. */
export function parseRemoteManifest(raw: unknown): RemoteGameSetManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.versions)) return null;
  const versions: RemoteGameSetVersion[] = [];
  for (const entry of r.versions) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.version !== 'string' || !e.version.trim()) continue;
    if (!isValidPack(e.defaultPack)) continue;
    versions.push({
      version: e.version.trim(),
      defaultPack: e.defaultPack,
      ...(isValidPack(e.fullPack) ? { fullPack: e.fullPack } : {}),
    });
  }
  if (versions.length === 0) return null;
  const latest =
    typeof r.latest === 'string' && versions.some((v) => v.version === r.latest)
      ? r.latest
      : versions[versions.length - 1]!.version;
  return {
    schemaVersion: typeof r.schemaVersion === 'number' ? r.schemaVersion : 1,
    attribution: typeof r.attribution === 'string' ? r.attribution : undefined,
    latest,
    versions,
  };
}

/** Builds a safe HTTPS pack URL from a manifest pack path and base URL. */
export function resolveRemotePackUrl(packPath: string, baseUrl = REMOTE_GAMESETS_BASE_URL): string {
  const base = baseUrl.replace(/\/+$/, '');
  const rel = packPath.replace(/^\/+/, '');
  return `${base}/${rel}`;
}

/** Picks the requested Spacebox version from the manifest, falling back to `latest`. */
export function selectRemoteVersion(
  manifest: RemoteGameSetManifest,
  preferredVersion?: string,
): RemoteGameSetVersion | null {
  if (manifest.versions.length === 0) return null;
  if (preferredVersion) {
    const exact = manifest.versions.find((v) => v.version === preferredVersion);
    if (exact) return exact;
  }
  if (manifest.latest) {
    const lat = manifest.versions.find((v) => v.version === manifest.latest);
    if (lat) return lat;
  }
  return manifest.versions[manifest.versions.length - 1] ?? null;
}

/**
 * Unpacks a `default-<ver>.zip` archive into a `FileSource` compatible with BOTH `loadGameSet()`
 * (Ship Builder, expecting `config.json` & `Blocks/` at root) AND `studioStore.openFromFileSource()`
 * (Mod IDE, also preserving sibling `Resources/Models/Mobs/*`, `Resources/Textures/Mobs/*`, and `Resources/Editor/*`).
 */
export function buildMemoryFileSourceFromZip(zipBytes: Uint8Array): {
  src: FileSource;
  files: Record<string, Uint8Array>;
  resourceFiles: Map<string, Uint8Array>;
} {
  const raw = unzipSync(zipBytes);
  const files: Record<string, Uint8Array> = {};
  const resourceFiles = new Map<string, Uint8Array>();

  const defaultPrefixRe = /^mods\/gamesets\/default\//i;
  const rejectedResourceRe =
    /^resources\/(?:shaders|dashboard|fonts)(?:\/|$)|^resources\/(?:settings\.json|default_input\.json|theme\.json)$/i;
  const resourceRe =
    /^resources\/((?:audio|models\/player|textures\/skins|textures\/ui|textures\/effects|textures\/items|models\/mobs|textures\/mobs|editor)\/.+)$/i;
  const blockResourceRe = /^resources\/((?:models\/blocks|textures\/blocks|textures\/emissions)\/.+)$/i;

  const canonicalizeResourceSub = (sub: string): string => {
    let m: RegExpMatchArray | null;
    if (/^editor\/field-help\.json$/i.test(sub)) return 'Resources/Editor/field-help.json';
    if ((m = sub.match(/^editor\/(.+)$/i))) return `Resources/Editor/${m[1]}`;
    if ((m = sub.match(/^audio\/(.+)$/i))) return `Resources/Audio/${m[1]}`;
    if ((m = sub.match(/^models\/player\/(.+)$/i))) return `Resources/Models/Player/${m[1]}`;
    if ((m = sub.match(/^textures\/skins\/(.+)$/i))) return `Resources/Textures/Skins/${m[1]}`;
    if ((m = sub.match(/^textures\/ui\/(.+)$/i))) return `Resources/Textures/UI/${m[1]}`;
    if ((m = sub.match(/^textures\/effects\/(.+)$/i))) return `Resources/Textures/Effects/${m[1]}`;
    if ((m = sub.match(/^textures\/items\/(.+)$/i))) return `Resources/Textures/Items/${m[1]}`;
    if ((m = sub.match(/^models\/mobs\/(.+)$/i))) return `Resources/Models/Mobs/${m[1]}`;
    if ((m = sub.match(/^textures\/mobs\/(.+)$/i))) return `Resources/Textures/Mobs/${m[1]}`;
    if ((m = sub.match(/^models\/blocks\/(.+)$/i))) return `Resources/Models/Blocks/${m[1]}`;
    if ((m = sub.match(/^textures\/blocks\/(.+)$/i))) return `Resources/Textures/Blocks/${m[1]}`;
    if ((m = sub.match(/^textures\/emissions\/(.+)$/i))) return `Resources/Textures/Emissions/${m[1]}`;
    return `Resources/${sub}`;
  };

  for (const [origKey, bytes] of Object.entries(raw)) {
    if (!bytes || bytes.byteLength === 0) continue;
    const norm = origKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm || norm.endsWith('/') || /[\x00-\x1f\x7f:]/.test(norm)) continue;
    const segs = norm.split('/');
    if (segs.some((s) => !s || s === '.' || s === '..')) continue;

    if (defaultPrefixRe.test(norm)) {
      const rel = norm.replace(defaultPrefixRe, '');
      if (rel) files[rel] = bytes;
      continue;
    }

    if (rejectedResourceRe.test(norm)) {
      continue;
    }

    const resMatch = norm.match(resourceRe);
    if (resMatch && resMatch[1]) {
      const canonical = canonicalizeResourceSub(resMatch[1]);
      files[canonical] = bytes;
      resourceFiles.set(canonical, bytes);
      continue;
    }

    const blockResMatch = norm.match(blockResourceRe);
    if (blockResMatch && blockResMatch[1]) {
      const canonical = canonicalizeResourceSub(blockResMatch[1]);
      files[canonical] = bytes;
      continue;
    }

    if (/^resources\//i.test(norm)) {
      continue;
    }

    // Also support flat packs where config.json is already at archive root
    if (!files[norm]) files[norm] = bytes;
  }

  const keys = Object.keys(files).sort();
  const src: FileSource = {
    list: () => keys,
    read: (p: string) => {
      const norm = p.replace(/\\/g, '/').replace(/^\/+/, '');
      const hit = files[norm];
      if (!hit) throw new Error(`File not found in remote pack: ${norm}`);
      return hit;
    },
  };

  return { src, files, resourceFiles };
}
