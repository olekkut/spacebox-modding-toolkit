// Unified file/asset/sound lookup, raw/pack/sound mutations, install-resource hydration,
// and folder/file/zip I/O operations for StudioStore.

import {
  buildWorkspaceFileEntries,
  buildWorkspaceFiles,
  buildWorkspaceZip,
  buildWorkspaceZipAsync,
  importWorkspaceFromFiles,
  writeWorkspaceFilesToDirectory,
  type DirectoryWritable,
  type StudioWorkspace,
  type WorkspaceFileEntry,
} from '../../core/studio-workspace';
import { globalProgress } from '../../core/async-progress';
import { findWorkspaceRootPrefix } from '../../core/workspace/workspace-types';
import { parseFieldHelpFile, type FieldSchemaRegistry } from '../../core/field-schema';
import { parseLooseJson } from '../../core/gameset';
import type { ItemJSON } from '../../core/items';
import { resolveMobAsset, type MobJSON } from '../../core/mobs';
import { buildMemoryFileSourceFromZip } from '../../core/remote-gamesets';
import { createFieldSchemaRegistry } from '../../core/spacebox-help';
import type { SpaceboxVersionId } from '../../schema/versions';
import { uiFrameScheduler, uiFrameYield } from '../components/progress-bar';
import {
  loadCachedInstallResources,
  normalizeInstallResourcePath,
  saveCachedInstallResources,
} from '../install-resources-cache';
import { findTextureBytes } from '../preview/preview-utils';
import { fetchRemoteDefaultGameSet } from '../remote-gameset-loader';
import {
  downloadBytesBlob,
  revokeBlobUrlsLater,
  syncWorkspaceSnapshotOnHost,
  type GameSetEntities,
  type ReadableDirectoryHandle,
  type StudioChangeDetail,
  type StudioChangeKind,
} from './store-types-and-autosave';

export interface WorkspaceIoHost {
  workspace: StudioWorkspace;
  entities: GameSetEntities;
  fieldSchema: FieldSchemaRegistry;
  fieldHelpLoadedFromInstall: boolean;
  targetVersion?: SpaceboxVersionId;
  _globalDirty?: boolean;
  dirHandle: DirectoryWritable | null;
  dirtyFiles: Set<string>;
  dirty: boolean;
  generatedFilesCache: Record<string, Uint8Array> | null;
  sfx: HTMLAudioElement | null;
  sfxUrls: Map<string, string>;
  markDirty(filePath: string, notifyKind?: StudioChangeKind): void;
  notify(kind: StudioChangeKind, detail?: StudioChangeDetail): void;
  invalidateIcon(id?: string): void;
  replaceWorkspace(ws: StudioWorkspace, handle?: DirectoryWritable | null): void;
  trackAsync?<T>(task: Promise<T>, label?: string): Promise<T>;
}

type DirectoryPickerFn = (opts?: { mode?: string }) => Promise<ReadableDirectoryHandle>;

function getDirectoryPicker(): DirectoryPickerFn | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { showDirectoryPicker?: DirectoryPickerFn }).showDirectoryPicker;
}

export function getGeneratedFilesOnHost(host: WorkspaceIoHost): Record<string, Uint8Array> {
  if (!host.generatedFilesCache) {
    try {
      syncWorkspaceSnapshotOnHost(host, host.workspace);
      host.generatedFilesCache = buildWorkspaceFiles(host.workspace);
    } catch {
      host.generatedFilesCache = {};
    }
  }
  return host.generatedFilesCache;
}

const jsonEnc = new TextEncoder();

export function getFileBytesOnHost(host: WorkspaceIoHost, path: string): Uint8Array | undefined {
  const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
  const e = host.entities;
  // Fast O(1) lookup for live Spacebox 0.1.6 JSON entities (avoids full buildWorkspaceFiles PNG-encode sweep)
  if (norm === 'ships.json' && e.shipPhysics && typeof e.shipPhysics === 'object') {
    return jsonEnc.encode(JSON.stringify(e.shipPhysics, null, 2) + '\n');
  }
  if (norm.startsWith('Structures/') && /\.json$/i.test(norm)) {
    const rel = norm.slice('Structures/'.length);
    const st = e.structures.get(rel);
    if (st) return jsonEnc.encode(JSON.stringify(st, null, 2) + '\n');
  }
  if (norm.startsWith('Presets/') && /\.json$/i.test(norm)) {
    const segs = norm.slice('Presets/'.length).replace(/\.json$/i, '').split('/').filter(Boolean);
    const pid = segs[segs.length - 1] ?? '';
    const pr = pid ? e.presets.get(pid) : undefined;
    if (pr) return jsonEnc.encode(JSON.stringify(pr, null, 2) + '\n');
  }
  if (norm.startsWith('Languages/') && /\.json$/i.test(norm)) {
    const rel = norm.slice('Languages/'.length);
    const lg = e.languages.get(rel);
    if (lg) return jsonEnc.encode(JSON.stringify(lg, null, 2) + '\n');
  }
  const direct = e.rawFiles.get(norm) ?? e.soundFiles.get(norm) ?? e.mobAssets.get(norm);
  if (direct && direct.byteLength > 0) return direct;
  const stem = (norm.split('/').pop() ?? '').replace(/\.png$/i, '');
  if (/\.png$/i.test(norm)) {
    const inEm = /(^|\/)Emissions\//i.test(norm);
    const bank = inEm ? e.emissionTextures : null;
    const b =
      (bank ? findTextureBytes(bank, stem) : null) ??
      (norm.startsWith('Items/') || norm.startsWith('Pictures/') ? findTextureBytes(e.itemSprites, stem) : null) ??
      findTextureBytes(e.blockTextures, stem);
    if (b && b.byteLength > 0) return b;
  }
  const gen = getGeneratedFilesOnHost(host);
  const g = gen[norm];
  if (g) return g;
  const base = (norm.split('/').pop() ?? '').toLowerCase();
  for (const [k, v] of Object.entries(gen)) {
    if (k.toLowerCase().split('/').pop() === base) return v;
  }
  return direct;
}

export function getWorkspaceFileEntriesOnHost(host: WorkspaceIoHost): WorkspaceFileEntry[] {
  syncWorkspaceSnapshotOnHost(host, host.workspace);
  return buildWorkspaceFileEntries(host.workspace);
}

export function getItemSpriteBytesOnHost(
  host: Pick<WorkspaceIoHost, 'entities'>,
  itemOrId: ItemJSON | string,
): Uint8Array | undefined {
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.ID;
  const item = typeof itemOrId === 'string' ? host.entities.items.get(itemOrId) : itemOrId;
  const sprites = host.entities.itemSprites;
  const names: string[] = [];
  if (typeof item?.Sprite === 'string' && item.Sprite) names.push(item.Sprite);
  names.push(id);
  const folder = host.entities.itemSpriteByItem[id];
  if (folder) names.push(folder);
  if (id.startsWith('picture_')) names.push(`Pictures/${id.slice('picture_'.length)}`);
  for (const n of names) {
    const hit = sprites.get(n) ?? findTextureBytes(sprites, n);
    if (hit && hit.byteLength > 0) return hit;
  }
  return undefined;
}

export function getItemEmissionBytesOnHost(
  host: Pick<WorkspaceIoHost, 'entities'>,
  itemOrId: ItemJSON | string,
): Uint8Array | undefined {
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.ID;
  const item = typeof itemOrId === 'string' ? host.entities.items.get(itemOrId) : itemOrId;
  for (const n of [item?.Sprite, id, host.entities.itemSpriteByItem[id]]) {
    if (!n) continue;
    const hit = findTextureBytes(host.entities.emissionTextures, String(n));
    if (hit) return hit;
  }
  return undefined;
}

export function findSoundBytesOnHost(
  host: Pick<WorkspaceIoHost, 'entities' | 'workspace'>,
  key: string,
): { bytes: Uint8Array; mime: string } | undefined {
  const clean = key.trim().replace(/\\/g, '/');
  if (!clean) return undefined;
  const stem = (v: string) => (v.split('/').pop() ?? v).replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase();
  const want = stem(clean);
  let hit: [string, Uint8Array] | undefined;
  for (const [path, bytes] of host.entities.soundFiles) {
    if (path === clean || path.toLowerCase().endsWith(`/${clean.toLowerCase()}`)) {
      hit = [path, bytes];
      break;
    }
    if (!hit && stem(path) === want) hit = [path, bytes];
  }
  if (!hit) {
    const resMap = host.entities.installResources ?? host.workspace?.installResources;
    if (resMap) {
      for (const [path, bytes] of resMap) {
        if (!/^Resources\/Audio\//i.test(path)) continue;
        const rel = path.replace(/^Resources\/Audio\//i, '');
        if (
          path === clean ||
          rel.toLowerCase() === clean.toLowerCase() ||
          path.toLowerCase().endsWith(`/${clean.toLowerCase()}`)
        ) {
          hit = [path, bytes];
          break;
        }
        if (!hit && stem(path) === want) hit = [path, bytes];
      }
    }
  }
  if (!hit || hit[1].byteLength === 0) return undefined;
  const mime = /\.wav$/i.test(hit[0]) ? 'audio/wav' : /\.mp3$/i.test(hit[0]) ? 'audio/mpeg' : 'audio/ogg';
  return { bytes: hit[1], mime };
}

export function getInstallResourceBytesOnHost(
  host: Pick<WorkspaceIoHost, 'entities' | 'workspace'>,
  rawPath: string,
): Uint8Array | null {
  const clean = String(rawPath ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean) return null;
  const canonical = normalizeInstallResourcePath(clean);
  const candidates = Array.from(
    new Set([
      clean,
      ...(canonical ? [canonical] : []),
      ...(clean.toLowerCase().startsWith('resources/') ? [] : [`Resources/${clean}`]),
    ]),
  );
  const banks: Array<Map<string, Uint8Array> | undefined> = [
    host.entities.installResources,
    host.workspace.installResources,
    host.entities.mobAssets,
  ];
  for (const key of candidates) {
    for (const bank of banks) {
      if (!bank) continue;
      if (bank === host.entities.mobAssets && !/^Resources\//i.test(key)) continue;
      const direct = bank.get(key);
      if (direct && direct.byteLength > 0) return direct;
    }
  }
  const lowerSet = new Set(candidates.map((c) => c.toLowerCase()));
  for (const bank of banks) {
    if (!bank) continue;
    for (const [k, v] of bank) {
      if (bank === host.entities.mobAssets && !/^Resources\//i.test(k)) continue;
      if (v && v.byteLength > 0 && lowerSet.has(k.toLowerCase())) return v;
    }
  }
  return null;
}

export function listInstallResourcesOnHost(
  host: Pick<WorkspaceIoHost, 'entities' | 'workspace'>,
  prefix = '',
): string[] {
  const normPrefix = String(prefix ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  const lowerPrefix = normPrefix.toLowerCase();
  const seen = new Set<string>();
  const banks: Array<Map<string, Uint8Array> | undefined> = [
    host.entities.installResources,
    host.workspace.installResources,
    host.entities.mobAssets,
  ];
  for (const bank of banks) {
    if (!bank) continue;
    for (const [rawKey, bytes] of bank) {
      if (!bytes || bytes.byteLength === 0) continue;
      const canon =
        normalizeInstallResourcePath(rawKey) ??
        (/^Resources\//i.test(rawKey) ? `Resources/${rawKey.replace(/\\/g, '/').slice('Resources/'.length)}` : null);
      if (!canon) continue;
      if (!normPrefix || canon.startsWith(normPrefix) || canon.toLowerCase().startsWith(lowerPrefix)) {
        seen.add(canon);
      }
    }
  }
  return Array.from(seen).sort();
}

export function getAvailableResourceSoundsOnHost(
  host: Pick<WorkspaceIoHost, 'entities' | 'workspace'>,
): string[] {
  const keys = listInstallResourcesOnHost(host, 'Resources/Audio/');
  const out = new Set<string>();
  for (const k of keys) {
    const rel = k.replace(/^Resources\/Audio\//i, '');
    if (rel && /\.(ogg|wav|mp3)$/i.test(rel)) out.add(rel);
  }
  return Array.from(out).sort();
}

function storeInstallResourceOnHost(host: WorkspaceIoHost, key: string, bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength === 0) return false;
  host.entities.installResources.set(key, bytes);
  host.workspace.installResources = host.entities.installResources;
  if (key.toLowerCase().endsWith('field-help.json')) {
    host.fieldSchema = createFieldSchemaRegistry(parseFieldHelpFile(new TextDecoder().decode(bytes)));
    host.fieldHelpLoadedFromInstall = true;
    return true;
  }
  if (/^Resources\/(?:Models|Textures)\/Mobs\//i.test(key)) {
    host.entities.mobAssets.set(key, bytes);
  }
  return true;
}

export async function loadOnlineResourcesPackOnHost(
  host: WorkspaceIoHost,
  pack: 'default' | 'full' = 'full',
): Promise<number> {
  const run = globalProgress.runTask(
    {
      id: `online-resources-${pack}`,
      label: `Loading Spacebox ${pack === 'full' ? 'Full' : 'Default'} Resources...`,
      scope: 'global',
      progress: 0,
    },
    async (reporter) => {
      const reqOpts = {
        version: host.targetVersion,
        pack,
        onProgress: (pct: number | null, step?: string) => reporter.update(pct, step),
      };
      const res = await fetchRemoteDefaultGameSet(reqOpts);
      const collected = new Map<string, Uint8Array>();
      const resWithMap = res as { resourceFiles?: Map<string, Uint8Array> };
      if (resWithMap.resourceFiles instanceof Map && resWithMap.resourceFiles.size > 0) {
        for (const [k, v] of resWithMap.resourceFiles) {
          const canon = normalizeInstallResourcePath(k) ?? (k.startsWith('Resources/') ? k : null);
          if (canon && v && v.byteLength > 0) collected.set(canon, v);
        }
      } else {
        const all = await res.src.list();
        for (const p of all) {
          const canon =
            normalizeInstallResourcePath(p) ??
            (/^Resources\//i.test(p) ? `Resources/${p.replace(/\\/g, '/').slice('Resources/'.length)}` : null);
          if (!canon) continue;
          try {
            const buf = await res.src.read(p);
            const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
            if (bytes.byteLength > 0) collected.set(canon, bytes);
          } catch {
            /* skip unreadable entry */
          }
        }
      }
      if (collected.size > 0) {
        await saveCachedInstallResources(collected, res.version || host.targetVersion);
        for (const [k, bytes] of collected) {
          storeInstallResourceOnHost(host, k, bytes);
        }
      }
      const prevGlobalDirty = host._globalDirty;
      host.notify('resources');
      host.notify('workspace');
      if (prevGlobalDirty !== undefined) host._globalDirty = prevGlobalDirty;
      reporter.update(100, `Loaded ${collected.size} resource files`);
      return collected.size;
    },
  );
  return host.trackAsync ? host.trackAsync(run, 'load online resources') : run;
}

export async function playSoundKeyOnHost(host: WorkspaceIoHost, key: string, volume = 0.8): Promise<boolean> {
  if (typeof Audio === 'undefined') return false;
  let url = host.sfxUrls.get(key);
  if (!url) {
    const local = findSoundBytesOnHost(host, key);
    if (local) {
      url = URL.createObjectURL(new Blob([local.bytes as BlobPart], { type: local.mime }));
    } else if (typeof location !== 'undefined' && typeof fetch !== 'undefined') {
      try {
        const res = await fetch(`/__dev/sound?key=${encodeURIComponent(key)}`);
        if (res.ok) url = URL.createObjectURL(await res.blob());
      } catch {
        /* no dev server */
      }
    }
    if (!url) return false;
    host.sfxUrls.set(key, url);
  }
  try {
    host.sfx?.pause();
    host.sfx = new Audio(url);
    host.sfx.volume = volume;
    await host.sfx.play();
    return true;
  } catch {
    return false;
  }
}

export function setSoundFileOnHost(host: WorkspaceIoHost, path: string, bytes: Uint8Array): string {
  const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
  host.entities.soundFiles.set(norm, new Uint8Array(bytes));
  const stemOf = (v: string) => (v.split('/').pop() ?? v).replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase();
  const wantStem = stemOf(norm);
  const stale: string[] = [];
  for (const [k, url] of Array.from(host.sfxUrls.entries())) {
    if (k === norm || stemOf(k) === wantStem) {
      host.sfxUrls.delete(k);
      stale.push(url);
    }
  }
  revokeBlobUrlsLater(stale, 1000);
  host.markDirty(norm, 'sound');
  return norm;
}

export function setRawFileOnHost(
  host: WorkspaceIoHost,
  path: string,
  bytes: Uint8Array,
  opts?: { notifyKind?: StudioChangeKind; markDirty?: boolean },
): string {
  const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
  host.entities.rawFiles.set(norm, new Uint8Array(bytes));
  if (/\.json$/i.test(norm) && (norm === 'ships.json' || norm.startsWith('Structures/') || norm.startsWith('Presets/') || norm.startsWith('Languages/'))) {
    try {
      const parsed = parseLooseJson(new TextDecoder().decode(bytes));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        if (norm === 'ships.json') {
          host.entities.shipPhysics = obj;
          host.workspace.shipPhysics = obj;
        } else if (norm.startsWith('Structures/')) {
          host.entities.structures.set(norm.slice('Structures/'.length), obj);
          host.workspace.structures = host.entities.structures;
        } else if (norm.startsWith('Presets/')) {
          const segs = norm.slice('Presets/'.length).replace(/\.json$/i, '').split('/').filter(Boolean);
          const pid = segs[segs.length - 1] ?? '';
          if (pid) {
            host.entities.presets.set(pid, obj);
            host.workspace.presets = host.entities.presets;
          }
        } else if (norm.startsWith('Languages/')) {
          host.entities.languages.set(norm.slice('Languages/'.length), obj);
          host.workspace.languages = host.entities.languages;
        }
      }
    } catch {}
  }
  host.generatedFilesCache = null;
  if (opts?.markDirty !== false) {
    host.markDirty(norm, opts?.notifyKind ?? 'file');
  }
  return norm;
}

export function deleteRawFileOnHost(
  host: WorkspaceIoHost,
  path: string,
  notifyKind: StudioChangeKind = 'workspace',
): boolean {
  const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
  let removed = host.entities.rawFiles.delete(norm);
  if (norm === 'ships.json' && host.entities.shipPhysics !== null) {
    host.entities.shipPhysics = null;
    host.workspace.shipPhysics = null;
    removed = true;
  } else if (norm.startsWith('Structures/') && /\.json$/i.test(norm)) {
    removed = host.entities.structures.delete(norm.slice('Structures/'.length)) || removed;
  } else if (norm.startsWith('Presets/') && /\.json$/i.test(norm)) {
    const segs = norm.slice('Presets/'.length).replace(/\.json$/i, '').split('/').filter(Boolean);
    const pid = segs[segs.length - 1] ?? '';
    if (pid) removed = host.entities.presets.delete(pid) || removed;
  } else if (norm.startsWith('Languages/') && /\.json$/i.test(norm)) {
    removed = host.entities.languages.delete(norm.slice('Languages/'.length)) || removed;
  }
  if (removed) {
    host.generatedFilesCache = null;
    host.markDirty(norm, notifyKind);
  }
  return removed;
}

export function setPackOverrideOnHost(
  host: WorkspaceIoHost,
  relPath: string,
  bytes: Uint8Array,
  invalidateId?: string,
): string {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  host.entities.packOverrides.set(norm, new Uint8Array(bytes));
  if (invalidateId) host.invalidateIcon(invalidateId);
  host.markDirty(norm, 'paint');
  return norm;
}

export function removePackOverrideOnHost(
  host: WorkspaceIoHost,
  relPath: string,
  invalidateId?: string,
): boolean {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const removed = host.entities.packOverrides.delete(norm);
  if (removed) {
    if (invalidateId) host.invalidateIcon(invalidateId);
    host.markDirty(norm, 'paint');
  }
  return removed;
}

export async function openFromFileListOnHost(host: WorkspaceIoHost, list: FileList): Promise<string> {
  if (list.length === 1 && /\.zip$/i.test(list[0]!.name)) {
    const zipFile = list[0]!;
    const runZip = globalProgress.runTask(
      { id: 'open-zip-file', label: `Opening "${zipFile.name}"...`, scope: 'global', targetId: 'ws-mod', progress: 0 },
      async (reporter) => {
        reporter.update(25, `Reading ${zipFile.name}...`);
        const bytes = new Uint8Array(await zipFile.arrayBuffer());
        reporter.update(60, 'Unpacking archive...');
        const unpacked = buildMemoryFileSourceFromZip(bytes);
        const ws = importWorkspaceFromFiles(unpacked.files);
        host.replaceWorkspace(ws, null);
        reporter.update(90, 'Hydrating install resources...');
        await hydrateInstallResourcesOnHost(host);
        reporter.update(100, 'Ready');
        return `Opened "${ws.modName}" (${ws.projects.length} blocks)`;
      },
    );
    return host.trackAsync ? host.trackAsync(runZip, 'open archive') : runZip;
  }
  const run = globalProgress.runTask(
    { id: 'open-file-list', label: 'Opening mod folder...', scope: 'global', targetId: 'ws-mod', progress: 0 },
    async (reporter) => {
      const entries: { rel: string; file: File }[] = [];
      for (const f of Array.from(list)) {
        const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name)
          .replace(/\\/g, '/')
          .replace(/^\/+/, '');
        entries.push({ rel, file: f });
      }
      let commonPrefix = '';
      if (entries.length > 0) {
        const firstSlash = entries[0]!.rel.indexOf('/');
        if (firstSlash > 0) {
          const candidate = entries[0]!.rel.slice(0, firstSlash + 1);
          if (entries.every((e) => e.rel.startsWith(candidate))) commonPrefix = candidate;
        }
      }
      const raw: Record<string, Uint8Array> = {};
      const total = Math.max(1, entries.length);
      for (let i = 0; i < entries.length; i++) {
        const { rel, file } = entries[i]!;
        const trimmed = commonPrefix ? rel.slice(commonPrefix.length) : rel;
        if (/\.(json|obj|png|jpe?g|ogg|wav|mp3|sbs|bin|txt|md)$/i.test(trimmed)) {
          raw[trimmed] = new Uint8Array(await file.arrayBuffer());
        }
        if ((i + 1) % 24 === 0 || i + 1 === entries.length) {
          reporter.update(Math.round(((i + 1) / total) * 60), `Reading files (${i + 1}/${entries.length})`);
        }
      }
      reporter.update(70, 'Parsing workspace...');
      const ws = importWorkspaceFromFiles(raw);
      host.replaceWorkspace(ws, null);
      reporter.update(90, 'Hydrating install resources...');
      await hydrateInstallResourcesOnHost(host);
      reporter.update(100, 'Ready');
      return `Opened "${ws.modName}" (${ws.projects.length} blocks)`;
    },
  );
  return host.trackAsync ? host.trackAsync(run, 'open folder') : run;
}

export async function openFromFileSourceOnHost(
  host: WorkspaceIoHost,
  src: {
    list(): string[] | Promise<string[]>;
    read(path: string): Uint8Array | ArrayBuffer | Promise<Uint8Array | ArrayBuffer>;
  },
): Promise<StudioWorkspace> {
  const run = globalProgress.runTask(
    { id: 'open-file-source', label: 'Loading workspace files...', scope: 'global', targetId: 'ws-mod', progress: 0 },
    async (reporter) => {
      const paths = await src.list();
      const normPaths = paths.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, ''));
      let commonPrefix = '';
      if (normPaths.length > 0) {
        const firstSlash = normPaths[0]!.indexOf('/');
        if (firstSlash > 0) {
          const candidate = normPaths[0]!.slice(0, firstSlash + 1);
          if (normPaths.every((p) => p.startsWith(candidate))) commonPrefix = candidate;
        }
      }
      const raw: Record<string, Uint8Array> = {};
      let completed = 0;
      const total = Math.max(1, paths.length);
      await Promise.all(
        paths.map(async (origPath, idx) => {
          const norm = normPaths[idx]!;
          const trimmed = commonPrefix ? norm.slice(commonPrefix.length) : norm;
          if (/\.(json|obj|png|jpe?g|ogg|wav|mp3|sbs|bin|txt|md)$/i.test(trimmed)) {
            try {
              const buf = await src.read(origPath);
              raw[trimmed] = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
            } catch {
              /* ignore unreadable file */
            }
          }
          completed++;
          if (completed % 32 === 0 || completed === paths.length) {
            reporter.update(Math.round((completed / total) * 60), `Reading files (${completed}/${paths.length})`);
          }
        }),
      );
      reporter.update(72, 'Parsing workspace...');
      const ws = importWorkspaceFromFiles(raw);
      host.replaceWorkspace(ws, null);
      reporter.update(90, 'Hydrating install resources...');
      await hydrateInstallResourcesOnHost(host);
      reporter.update(100, 'Ready');
      return ws;
    },
  );
  return host.trackAsync ? host.trackAsync(run, 'load workspace') : run;
}

export async function hydrateInstallResourcesOnHost(host: WorkspaceIoHost): Promise<void> {
  const toPersist = new Map<string, Uint8Array>();
  for (const [k, v] of host.entities.installResources.entries()) {
    if (/^Resources\//i.test(k) && v.byteLength > 0) toPersist.set(k, v);
  }
  for (const [k, v] of host.entities.mobAssets.entries()) {
    if (/^Resources\//i.test(k) && v.byteLength > 0) {
      toPersist.set(k, v);
      if (!host.entities.installResources.has(k)) {
        host.entities.installResources.set(k, v);
      }
    }
  }
  // If the opened workspace shipped its own Resources/Editor/field-help.json, persist it under the detected version too.
  if (host.fieldHelpLoadedFromInstall && host.workspace.fieldHelp && Object.keys(host.workspace.fieldHelp).length > 0 && !toPersist.has('Resources/Editor/field-help.json')) {
    toPersist.set('Resources/Editor/field-help.json', new TextEncoder().encode(JSON.stringify(host.workspace.fieldHelp)));
  }
  host.workspace.installResources = host.entities.installResources;
  if (toPersist.size > 0) {
    try {
      await saveCachedInstallResources(toPersist, host.targetVersion);
    } catch {
      /* ignore IndexedDB errors */
    }
  }

  let changed = false;
  try {
    const cached = await loadCachedInstallResources(host.targetVersion);
    for (const [k, bytes] of cached.entries()) {
      if (k.toLowerCase().endsWith('field-help.json')) {
        if (!host.fieldHelpLoadedFromInstall) {
          host.entities.installResources.set(k, bytes);
          host.workspace.installResources = host.entities.installResources;
          host.fieldSchema = createFieldSchemaRegistry(parseFieldHelpFile(new TextDecoder().decode(bytes)));
          host.fieldHelpLoadedFromInstall = true;
          changed = true;
        }
      } else {
        if (!host.entities.installResources.has(k)) {
          host.entities.installResources.set(k, bytes);
          host.workspace.installResources = host.entities.installResources;
          changed = true;
        }
        if (/^Resources\/(?:Models|Textures)\/Mobs\//i.test(k) && !host.entities.mobAssets.has(k)) {
          host.entities.mobAssets.set(k, bytes);
          changed = true;
        }
      }
    }
  } catch {
    /* ignore IndexedDB errors */
  }

  if (import.meta.env?.DEV && typeof fetch !== 'undefined' && typeof location !== 'undefined') {
    const need: string[] = [];
    for (const m of host.entities.mobs.values()) {
      for (const ref of [m.Model, m.Texture]) {
        if (typeof ref !== 'string') continue;
        const norm = ref.replace(/\\/g, '/');
        if (/^Resources\//i.test(norm) && !resolveMobAsset(host.entities.mobAssets, ref)) need.push(norm);
      }
    }
    if (!host.fieldHelpLoadedFromInstall) need.push('Resources/Editor/field-help.json');
    if (need.length > 0) {
      let availablePaths: Set<string> | null = null;
      try {
        const infoRes = await fetch('/__dev/info');
        if (infoRes.ok && !(infoRes.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) {
          const info = (await infoRes.json()) as { gameset?: boolean };
          if (info.gameset) {
            const listRes = await fetch('/__dev/list');
            if (listRes.ok && !(listRes.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) {
              const list = (await listRes.json()) as string[];
              if (Array.isArray(list)) {
                availablePaths = new Set(list.map((x) => String(x).replace(/\\/g, '/')));
              }
            }
          }
        }
      } catch {
        availablePaths = null;
      }
      const existingNeed = availablePaths ? need.filter((p) => availablePaths!.has(p)) : [];
      await Promise.all(
        existingNeed.map(async (p) => {
          try {
            const res = await fetch(`/__dev/file?p=${encodeURIComponent(p)}`);
            if (!res.ok) return;
            if ((res.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) return;
            const bytes = new Uint8Array(await res.arrayBuffer());
            if (bytes.length === 0) return;
            if (
              p.toLowerCase().endsWith('.png') &&
              !(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
            ) {
              return;
            }
            if (p.endsWith('field-help.json')) {
              host.entities.installResources.set('Resources/Editor/field-help.json', bytes);
              host.workspace.installResources = host.entities.installResources;
              host.fieldSchema.load(parseFieldHelpFile(new TextDecoder().decode(bytes)));
              host.fieldHelpLoadedFromInstall = true;
            } else {
              if (
                p.toLowerCase().endsWith('.obj') &&
                /^\s*<(!doctype|html)/i.test(new TextDecoder().decode(bytes.slice(0, 64)))
              ) {
                return;
              }
              host.entities.installResources.set(p, bytes);
              host.workspace.installResources = host.entities.installResources;
              host.entities.mobAssets.set(p, bytes);
            }
            changed = true;
          } catch {
            /* dev server not available or file missing: previews fall back */
          }
        }),
      );
    }
  }

  if (changed) {
    host.notify('mob');
    host.notify('resources');
  }
}

export async function linkInstallResourcesFolderOnHost(host: WorkspaceIoHost): Promise<string> {
  const run = globalProgress.runTask(
    { id: 'link-install-resources', label: 'Linking Spacebox Resources...', scope: 'global', progress: 0 },
    async (reporter) => {
      const collected = new Map<string, Uint8Array>();
      const ingest = (rawPath: string, bytes: Uint8Array): void => {
        if (!bytes || bytes.byteLength === 0) return;
        const key = normalizeInstallResourcePath(rawPath);
        if (!key) return;
        if (
          key.toLowerCase().endsWith('.png') &&
          !(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
        ) {
          return;
        }
        collected.set(key, bytes);
      };

      const picker = getDirectoryPicker();
      if (picker) {
        const dir = await picker({ mode: 'read' });
        const walk = async (cur: ReadableDirectoryHandle, prefix: string, depth: number): Promise<void> => {
          if (depth > 6) return;
          for await (const [name, entry] of cur.entries()) {
            const rel = prefix ? `${prefix}/${name}` : name;
            if ('entries' in entry) {
              const lower = name.toLowerCase();
              if (depth === 0 && (lower === 'saves' || lower === 'mods' || lower === 'screenshots' || lower === 'logs')) {
                continue;
              }
              await walk(entry, rel, depth + 1);
            } else if (/\.(obj|png|jpe?g|ogg|wav|mp3|json)$/i.test(name)) {
              if (!normalizeInstallResourcePath(rel)) continue;
              const file = await entry.getFile();
              ingest(rel, new Uint8Array(await file.arrayBuffer()));
              if (collected.size % 16 === 0) {
                reporter.update(null, `Scanned ${collected.size} resource files...`);
              }
            }
          }
        };
        await walk(dir, dir.name, 0);
      } else {
        const files = await new Promise<File[]>((resolve) => {
          const inp = document.createElement('input');
          inp.type = 'file';
          inp.setAttribute('webkitdirectory', '');
          inp.multiple = true;
          inp.onchange = () => resolve(Array.from(inp.files ?? []));
          inp.click();
        });
        const total = Math.max(1, files.length);
        for (let i = 0; i < files.length; i++) {
          const f = files[i]!;
          const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
          if (!normalizeInstallResourcePath(rel)) continue;
          ingest(rel, new Uint8Array(await f.arrayBuffer()));
          if ((i + 1) % 20 === 0 || i + 1 === files.length) {
            reporter.update(Math.round(((i + 1) / total) * 80), `Reading ${collected.size} resource files...`);
          }
        }
      }

      if (collected.size === 0) {
        return 'No Spacebox Resources files (.obj, .png, .jpg, .ogg, .wav, .mp3, field-help.json) found in the selected folder.';
      }

      reporter.update(90, 'Caching install resources...');
      await saveCachedInstallResources(collected);
      for (const [k, bytes] of collected.entries()) {
        storeInstallResourceOnHost(host, k, bytes);
      }
      const prevGlobalDirty = host._globalDirty;
      host.notify('mob');
      host.notify('resources');
      host.notify('workspace');
      if (prevGlobalDirty !== undefined) host._globalDirty = prevGlobalDirty;
      reporter.update(100, 'Done');
      return `Linked ${collected.size} Spacebox resource file(s) and cached locally for future sessions.`;
    },
  );
  return host.trackAsync ? host.trackAsync(run, 'link resources') : run;
}

export async function loadMobAssetFilesOnHost(
  host: WorkspaceIoHost,
  files: FileList | File[],
  mob?: MobJSON | null,
): Promise<string> {
  const arr = Array.from(files);
  if (arr.length === 0) return 'No files selected.';
  const toCache = new Map<string, Uint8Array>();
  let loaded = 0;

  for (const f of arr) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (bytes.byteLength === 0) continue;
    const lower = f.name.toLowerCase();
    if (lower.endsWith('.obj')) {
      const targetKey =
        mob?.Model && mob.Model.trim() ? mob.Model.replace(/\\/g, '/') : `Resources/Models/Mobs/${f.name}`;
      host.entities.mobAssets.set(targetKey, bytes);
      if (/^Resources\//i.test(targetKey)) toCache.set(targetKey, bytes);
      loaded++;
    } else if (lower.endsWith('.png')) {
      const targetKey =
        mob?.Texture && mob.Texture.trim() ? mob.Texture.replace(/\\/g, '/') : `Resources/Textures/Mobs/${f.name}`;
      host.entities.mobAssets.set(targetKey, bytes);
      if (/^Resources\//i.test(targetKey)) toCache.set(targetKey, bytes);
      loaded++;
    }
  }

  if (toCache.size > 0) await saveCachedInstallResources(toCache);
  if (loaded > 0) host.notify('mob');
  return loaded > 0 ? `Loaded ${loaded} mob asset file(s).` : 'Select .obj model and/or .png texture files.';
}

/** The handle of the folder `prefix` (as returned by findWorkspaceRootPrefix) below `root`. */
export async function resolveModFolder<T extends DirectoryWritable>(root: T, prefix: string): Promise<T> {
  let cur = root;
  for (const seg of prefix.split('/').filter(Boolean)) {
    cur = (await cur.getDirectoryHandle(seg)) as T;
  }
  return cur;
}

export async function openWithDirectoryPickerOnHost(host: WorkspaceIoHost): Promise<string> {
  const picker = getDirectoryPicker();
  if (!picker) throw new Error('DIRECT_PICKER_UNAVAILABLE');
  const dir = await picker({ mode: 'readwrite' });
  const run = globalProgress.runTask(
    { id: 'open-dir-picker', label: `Opening "${dir.name}"...`, scope: 'global', targetId: 'ws-mod', progress: 0 },
    async (reporter) => {
      const raw: Record<string, Uint8Array> = {};
      let count = 0;
      const walk = async (cur: ReadableDirectoryHandle, prefix: string): Promise<void> => {
        for await (const [name, entry] of cur.entries()) {
          const rel = prefix ? `${prefix}/${name}` : name;
          if ('entries' in entry) {
            await walk(entry, rel);
          } else if (/\.(json|obj|png|jpe?g|ogg|wav|mp3|sbs|bin|txt|md)$/i.test(name)) {
            const file = await entry.getFile();
            raw[rel] = new Uint8Array(await file.arrayBuffer());
            count++;
            if (count % 20 === 0) reporter.update(null, `Read ${count} files...`);
          }
        }
      };
      await walk(dir, '');
      reporter.update(72, 'Parsing workspace...');
      const ws = importWorkspaceFromFiles(raw);
      // When the picked folder holds the mod one or more levels down (a wrapper folder, Extensions/ or the install
      // root), the import reads the mod from there, so Save must write there too, not into the picked folder.
      const modDir = await resolveModFolder(dir, findWorkspaceRootPrefix(raw));
      host.replaceWorkspace(ws, modDir);
      reporter.update(90, 'Hydrating install resources...');
      await hydrateInstallResourcesOnHost(host);
      reporter.update(100, 'Ready');
      const where = modDir === dir ? `"${dir.name}"` : `"${modDir.name}" inside "${dir.name}"`;
      return `Opened folder ${where} (${ws.projects.length} blocks, direct save enabled)`;
    },
  );
  return host.trackAsync ? host.trackAsync(run, 'open directory') : run;
}

export async function saveToDirectoryOnHost(host: WorkspaceIoHost): Promise<string> {
  let target = host.dirHandle;
  if (!target) {
    const picker = getDirectoryPicker();
    if (!picker) throw new Error('Folder save requires Chrome/Edge; use Export .zip instead.');
    target = await picker({ mode: 'readwrite' });
    host.dirHandle = target;
  }
  const resolvedTarget = target;
  const run = globalProgress.runTask(
    { id: 'save-dir', label: `Saving to "${resolvedTarget.name}"...`, scope: 'global', targetId: 'ws-mod', progress: 15 },
    async (reporter) => {
      syncWorkspaceSnapshotOnHost(host, host.workspace);
      reporter.update(45, 'Compiling workspace files...');
      const files = buildWorkspaceFiles(host.workspace);
      reporter.update(75, `Writing ${Object.keys(files).length} files...`);
      const count = await writeWorkspaceFilesToDirectory(resolvedTarget, files);
      host.dirty = false;
      host.notify('saved');
      reporter.update(100, 'Saved');
      return `Saved ${count} files directly to "${resolvedTarget.name}"`;
    },
  );
  return host.trackAsync ? host.trackAsync(run, 'save directory') : run;
}

export function exportZipOnHost(host: WorkspaceIoHost): string {
  syncWorkspaceSnapshotOnHost(host, host.workspace);
  const zip = buildWorkspaceZip(host.workspace);
  const slug = host.workspace.modName.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() || host.workspace.modId;
  downloadBytesBlob(zip, 'application/zip', `${slug}_spacebox_mod.zip`);
  host.dirty = false;
  host.notify('saved');
  return `Exported "${host.workspace.modName}" (${host.workspace.projects.length} blocks)`;
}

export async function exportZipAsyncOnHost(
  host: WorkspaceIoHost,
  opts?: { download?: boolean },
): Promise<Uint8Array> {
  const run = globalProgress.runTask(
    {
      id: 'export-mod-zip',
      label: `Exporting ${host.workspace.modName || host.workspace.modId || 'mod'} (.zip)...`,
      scope: 'global',
      targetId: 'st-vp-wrap',
      progress: 0,
    },
    async (reporter) => {
      syncWorkspaceSnapshotOnHost(host, host.workspace);
      await uiFrameYield();
      const zip = await buildWorkspaceZipAsync(host.workspace, {
        reporter,
        scheduler: uiFrameScheduler,
      });
      if (opts?.download !== false) {
        const slug =
          host.workspace.modName.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() ||
          host.workspace.modId;
        downloadBytesBlob(zip, 'application/zip', `${slug}_spacebox_mod.zip`);
        host.dirty = false;
        host.notify('saved');
      }
      return zip;
    },
  );
  return host.trackAsync ? host.trackAsync(run, 'export zip') : run;
}
