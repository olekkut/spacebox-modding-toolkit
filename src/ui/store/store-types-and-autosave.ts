// Shared types, snapshot clone helpers, workspace entity synchronization, and browser recovery storage
// (IndexedDB + localStorage fallback + autosave snapshot orchestration) for StudioStore.
// Pure leaf module within src/ui/store/ (zero imports from sibling store modules).

import {
  cloneTextureSlots,
  type StudioElement,
  type StudioProject,
  type StudioTextureSlot,
  type TextureLayer,
} from '../../core/model-studio';
import {
  buildWorkspaceZip,
  type DirectoryWritable,
  type StudioWorkspace,
} from '../../core/studio-workspace';
import {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_MIN_INTERVAL_MS,
  AUTOSAVE_SKIP_ENTITY_KEYS,
  AUTOSAVE_SKIP_WORKSPACE_KEYS,
  autosaveMeta,
  deserializeAutosaveSnapshot,
  pruneAutosaves,
  serializeAutosaveSnapshot,
  type AutosaveMeta,
} from '../../core/autosave';
import { globalProgress } from '../../core/async-progress';
import type { FieldSchemaRegistry } from '../../core/field-schema';
import type { GameMode, PlayerSpawnParameters } from '../../core/player';
import type { ItemJSON } from '../../core/items';
import type { ProjectileJSON } from '../../core/projectiles';
import type { BlueprintJSON, CraftingCategories, MachineRecipeCatalog } from '../../core/recipes';
import type { DisassemblyConfig, DisassemblyItemJSON } from '../../core/disassembly';
import type { LootTable } from '../../core/loot';
import type { MobJSON } from '../../core/mobs';
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from '../../core/generation';
import type { TutorialJSON } from '../../core/tutorials';
import type { PackConfig } from '../../core/texture-pack';
import type { SpaceboxVersionId } from '../../schema/versions';

export type WorkspaceTabId = 'mod' | 'studio' | 'ships';

export type StudioChangeKind =
  | 'workspace'   // Whole workspace replaced/loaded
  | 'block'       // Block selected or block properties changed
  | 'meta'        // Mod metadata / config.json changed
  | 'paint'       // 3D block texture paint stroke
  | 'saved'       // Save completed, dirty state cleared
  | 'player'      // Player stats, starting items, spawn settings changed
  | 'item'        // Item added, edited, deleted, or reordered
  | 'projectile'  // Projectile added, edited, or deleted
  | 'recipe'      // Blueprints or processing machine recipes modified
  | 'disassembly' // Disassembly defaults or item return rules changed
  | 'loot'        // Loot drop tables modified
  | 'mob'         // Mob definitions or mob stats modified
  | 'generation'  // Asteroids, biomes, generator settings modified
  | 'tutorial'    // Tutorial chapters, steps, or tasks modified
  | 'sound'       // Sound files or sound key mappings modified
  | 'pack'        // Texture pack config, override added/removed
  | 'resources'   // External install/online Resources/ hydrated or updated
  | 'file';       // Raw file edited or added in All Files

export interface StudioChangeDetail<T = unknown> {
  kind?: StudioChangeKind;
  entityId?: string;
  filePath?: string;
  action?: 'create' | 'update' | 'delete' | 'reorder' | 'select';
  payload?: T;
  [key: string]: unknown;
}

export type StoreListener = (kind: StudioChangeKind, detail?: StudioChangeDetail) => void;

export interface ProjectSnapshot {
  /** When the snapshot was taken (History panel). */
  at?: number;
  elements: StudioElement[];
  on: Uint8Array;
  off: Uint8Array;
  em: Uint8Array;
  width: number;
  height: number;
  /** Copies of all texture slots (multi-texture models); `texture` above is the active one. */
  textures?: StudioTextureSlot[];
  activeTexture?: number;
  /** The block's 1-Face / 6-Face / Custom mode, so undoing a mode switch restores the mode too. */
  cubeMapping?: StudioProject['meta']['cubeMapping'];
}

export interface WorkspaceSnapshot {
  projects: StudioProject[];
  activeBlockIndex: number;
  selectedPartId: string | null;
}

export interface EntityHistoryEntry<T = unknown> {
  kind: StudioChangeKind;
  entityId: string;
  previousEntityId?: string;
  filePath: string;
  previousFilePath?: string;
  description: string;
  before: T;
  after: T;
  timestamp: number;
}

export interface MigrationProjectMetaSnapshot {
  blockId: string;
  rawBlockJson?: Record<string, unknown>;
  door?: Record<string, unknown>;
  drop?: string;
  ingredients: Array<{ item: string; qty: number }>;
}

export interface MigrationStoreSnapshot {
  targetVersion: SpaceboxVersionId;
  versionNotice: string | null;
  workspaceVersion: string;
  config: Record<string, unknown>;
  projects: MigrationProjectMetaSnapshot[];
  items: Array<[string, ItemJSON]>;
  itemOrder: string[];
  itemSpriteByItem: Record<string, string>;
  blueprints: Array<[string, BlueprintJSON]>;
  lootTables: Array<[string, LootTable]>;
  disassemblyConfig: DisassemblyConfig | null;
  disassemblyItems: Array<[string, DisassemblyItemJSON]>;
  dirtyFiles: string[];
  globalDirty: boolean;
}

export interface DirectoryPickerEntry {
  kind: 'file' | 'directory';
  name: string;
}

export interface ReadableDirectoryHandle extends DirectoryWritable {
  entries(): AsyncIterableIterator<[string, ReadableDirectoryHandle | { kind: 'file'; getFile(): Promise<File> }]>;
}

export interface GameSetEntities {
  player: PlayerSpawnParameters | null;
  gameModes: GameMode[];
  items: Map<string, ItemJSON>;
  itemOrder: string[];
  itemSprites: Map<string, Uint8Array>;
  /** item ID -> sprite stem found beside the item's JSON. */
  itemSpriteByItem: Record<string, string>;
  projectiles: Map<string, ProjectileJSON>;
  blueprints: Map<string, BlueprintJSON>;
  machineRecipes: Map<string, MachineRecipeCatalog>;
  categories: CraftingCategories | null;
  disassemblyConfig: DisassemblyConfig | null;
  disassemblyItems: Map<string, DisassemblyItemJSON>;
  lootTables: Map<string, LootTable>;
  mobs: Map<string, MobJSON>;
  mobAssets: Map<string, Uint8Array>;
  asteroids: Map<string, AsteroidConfig>;
  biomes: Map<string, BiomeConfig>;
  generatorSettings: GeneratorSettings | null;
  structures: Map<string, Record<string, unknown>>;
  shipPhysics: Record<string, unknown> | null;
  presets: Map<string, Record<string, unknown>>;
  languages: Map<string, Record<string, unknown>>;
  tutorials: Map<string, TutorialJSON>;
  soundFiles: Map<string, Uint8Array>;
  soundMappings: Map<string, string[]>;
  blockTextures: Map<string, Uint8Array>;
  emissionTextures: Map<string, Uint8Array>;
  packConfig: PackConfig | null;
  packOverrides: Map<string, Uint8Array>;
  rawFiles: Map<string, Uint8Array>;
  installResources: Map<string, Uint8Array>;
}

/** One open document (tab in the title bar). The active tab's live state is held on the store itself. */
export interface StudioSessionTab {
  id: string;
  /** Fixed title (e.g. a Ships-only sample); otherwise the workspace's mod name is used. */
  titleOverride?: string;
  workspaceTab: WorkspaceTabId;
  activeSection: string;
  activeBlockIndex: number;
  selectedPartId: string | null;
  activeLayer: TextureLayer;
  workspace: StudioWorkspace;
  entities: GameSetEntities;
  fieldSchema: FieldSchemaRegistry;
  fieldHelpLoadedFromInstall?: boolean;
  dirHandle: DirectoryWritable | null;
  globalDirty: boolean;
  dirtyFiles: Set<string>;
  undoMap: Map<string, { undo: ProjectSnapshot[]; redo: ProjectSnapshot[] }>;
  undoStack: WorkspaceSnapshot[];
  redoStack: WorkspaceSnapshot[];
  entityUndoStack: EntityHistoryEntry[];
  entityRedoStack: EntityHistoryEntry[];
  entityBaseline: Map<string, string>;
  targetVersion: SpaceboxVersionId;
  versionNotice: string | null;
}

export function createEmptyGameSetEntities(): GameSetEntities {
  return {
    player: null,
    gameModes: [],
    items: new Map(),
    itemOrder: [],
    itemSprites: new Map(),
    itemSpriteByItem: {},
    projectiles: new Map(),
    blueprints: new Map(),
    machineRecipes: new Map(),
    categories: null,
    disassemblyConfig: null,
    disassemblyItems: new Map(),
    lootTables: new Map(),
    mobs: new Map(),
    mobAssets: new Map(),
    asteroids: new Map(),
    biomes: new Map(),
    generatorSettings: null,
    structures: new Map(),
    shipPhysics: null,
    presets: new Map(),
    languages: new Map(),
    tutorials: new Map(),
    soundFiles: new Map(),
    soundMappings: new Map(),
    blockTextures: new Map(),
    emissionTextures: new Map(),
    packConfig: null,
    packOverrides: new Map(),
    rawFiles: new Map(),
    installResources: new Map(),
  };
}

export function cloneProjectSnapshot(p: StudioProject): ProjectSnapshot {
  const tex = cloneTextureSlots(p);
  return {
    elements: JSON.parse(JSON.stringify(p.elements)) as StudioElement[],
    on: tex.texture.on,
    off: tex.texture.off,
    em: tex.texture.em,
    width: p.texture.width,
    height: p.texture.height,
    ...(tex.textures ? { textures: tex.textures, activeTexture: tex.textures.indexOf(tex.texture as StudioTextureSlot) } : {}),
    cubeMapping: p.meta.cubeMapping,
  };
}

export function cloneStudioProject(p: StudioProject): StudioProject {
  return {
    meta: {
      ...p.meta,
      frontDirection: { ...p.meta.frontDirection },
      ingredients: p.meta.ingredients.map((g) => ({ ...g })),
    },
    elements: JSON.parse(JSON.stringify(p.elements)) as StudioElement[],
    ...cloneTextureSlots(p),
    ...(p.groups ? { groups: JSON.parse(JSON.stringify(p.groups)) as StudioProject['groups'] } : {}),
  };
}

export function downloadBytesBlob(bytes: Uint8Array, mime: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function bytesToPngUrl(bytes: Uint8Array): string {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
    try {
      return URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
    } catch {
      /* fall through */
    }
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:image/png;base64,${btoa(bin)}`;
}

export function revokeBlobUrlsLater(urls: string[], delayMs = 4000): void {
  const blobs = urls.filter((u) => u.startsWith('blob:'));
  if (!blobs.length || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  setTimeout(() => {
    for (const url of blobs) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }
  }, delayMs);
}

/** Synchronizes live GameSet entities onto `base` (defaults to `host.workspace`) and returns a shallow snapshot. */
export function syncWorkspaceSnapshotOnHost(
  host: { workspace: StudioWorkspace; entities: GameSetEntities; dirtyFiles: Set<string> },
  base: StudioWorkspace = host.workspace,
): StudioWorkspace {
  const target = base === host.workspace ? host.workspace : { ...base };
  target.player = host.entities.player;
  target.gameModes = host.entities.gameModes;
  target.items = host.entities.items;
  target.itemOrder = host.entities.itemOrder;
  target.itemSprites = host.entities.itemSprites;
  target.itemSpriteByItem = { ...host.entities.itemSpriteByItem };
  target.projectiles = host.entities.projectiles;
  target.mobs = host.entities.mobs;
  target.mobAssets = host.entities.mobAssets;
  target.blueprints = host.entities.blueprints;
  target.machineRecipes = host.entities.machineRecipes;
  target.categories = host.entities.categories;
  target.craftingCategories = host.entities.categories;
  target.disassemblyConfig = host.entities.disassemblyConfig;
  target.disassemblyItems = host.entities.disassemblyItems;
  target.lootTables = host.entities.lootTables;
  target.tutorials = host.entities.tutorials;
  target.asteroids = host.entities.asteroids;
  target.biomes = host.entities.biomes;
  target.generatorSettings = host.entities.generatorSettings;
  target.structures = host.entities.structures;
  target.shipPhysics = host.entities.shipPhysics;
  target.presets = host.entities.presets;
  target.languages = host.entities.languages;
  target.soundFiles = host.entities.soundFiles;
  target.blockTextures = host.entities.blockTextures;
  target.emissionTextures = host.entities.emissionTextures;
  target.installResources = host.entities.installResources;
  const mergedRaw = new Map(host.entities.rawFiles);
  if (
    host.entities.packConfig &&
    (host.entities.packOverrides.size > 0 || host.dirtyFiles.has('pack.json') || mergedRaw.has('pack.json'))
  ) {
    mergedRaw.set('pack.json', new TextEncoder().encode(JSON.stringify(host.entities.packConfig, null, 2)));
  }
  for (const [relPath, bytes] of host.entities.packOverrides) {
    mergedRaw.set(relPath, bytes);
  }
  target.rawFiles = mergedRaw;
  target.extraFiles = mergedRaw;
  return { ...target };
}

// ---------------------------------------------------------------------------------------------------------------
// Recovery snapshots (autosave): IndexedDB with a localStorage fallback. Pure (de)serialization lives in core/autosave.
// ---------------------------------------------------------------------------------------------------------------

const AUTOSAVE_DB = 'spacebox-studio-autosave';
const AUTOSAVE_STORE = 'snapshots';
const AUTOSAVE_LS_INDEX = 'spacebox_autosave_index_v1';
const AUTOSAVE_LS_PREFIX = 'spacebox_autosave_v1:';
const AUTOSAVE_PREF = 'spacebox_autosave_enabled_v1';

interface AutosaveRecord {
  id: string;
  at: number;
  meta: AutosaveMeta;
  data: string;
}

/** Storage for recovery snapshots. IndexedDB when present, else localStorage (small sessions only). */
export class AutosaveStorage {
  private dbp: Promise<IDBDatabase | null> | null = null;

  static available(): boolean {
    return typeof indexedDB !== 'undefined' || typeof localStorage !== 'undefined';
  }

  private db(): Promise<IDBDatabase | null> {
    if (this.dbp) return this.dbp;
    this.dbp = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(AUTOSAVE_DB, 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore(AUTOSAVE_STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbp;
  }

  private tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
    return this.db().then(
      (db) =>
        new Promise<T | null>((resolve) => {
          if (!db) {
            resolve(null);
            return;
          }
          try {
            const req = fn(db.transaction(AUTOSAVE_STORE, mode).objectStore(AUTOSAVE_STORE));
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
          } catch {
            resolve(null);
          }
        }),
    );
  }

  private lsIndex(): AutosaveMeta[] {
    try {
      return JSON.parse(localStorage.getItem(AUTOSAVE_LS_INDEX) ?? '[]') as AutosaveMeta[];
    } catch {
      return [];
    }
  }

  async put(meta: AutosaveMeta, data: string): Promise<void> {
    const rec: AutosaveRecord = { id: meta.id, at: meta.at, meta: { ...meta, bytes: data.length }, data };
    const ok = await this.tx('readwrite', (s) => s.put(rec));
    if (ok === null && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(AUTOSAVE_LS_PREFIX + meta.id, data);
        const idx = this.lsIndex().filter((m) => m.id !== meta.id);
        idx.push(rec.meta);
        localStorage.setItem(AUTOSAVE_LS_INDEX, JSON.stringify(idx));
      } catch {
        /* quota: keep going without a snapshot */
      }
    }
    const [, removed] = pruneAutosaves(await this.list());
    for (const m of removed) await this.remove(m.id);
  }

  async list(): Promise<AutosaveMeta[]> {
    const all = await this.tx('readonly', (s) => s.getAll() as IDBRequest<AutosaveRecord[]>);
    const metas = all ? all.map((r) => r.meta) : typeof localStorage !== 'undefined' ? this.lsIndex() : [];
    return metas.sort((a, b) => b.at - a.at);
  }

  async get(id: string): Promise<string | null> {
    const rec = await this.tx('readonly', (s) => s.get(id) as IDBRequest<AutosaveRecord | undefined>);
    if (rec) return rec.data;
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(AUTOSAVE_LS_PREFIX + id) : null;
    } catch {
      return null;
    }
  }

  async remove(id: string): Promise<void> {
    await this.tx('readwrite', (s) => s.delete(id));
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(AUTOSAVE_LS_PREFIX + id);
        localStorage.setItem(AUTOSAVE_LS_INDEX, JSON.stringify(this.lsIndex().filter((m) => m.id !== id)));
      } catch {
        /* ignore */
      }
    }
  }
}

export function isAutosaveEnabled(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(AUTOSAVE_PREF) !== '0';
  } catch {
    return true;
  }
}

export function setAutosaveEnabled(on: boolean): void {
  try {
    localStorage.setItem(AUTOSAVE_PREF, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export interface AutosaveHost {
  workspace: StudioWorkspace;
  entities: GameSetEntities;
  dirHandle: DirectoryWritable | null;
  dirtyFiles: Set<string>;
  dirty: boolean;
  readonly autosaves: AutosaveStorage;
  autosaveTimer: ReturnType<typeof setTimeout> | null;
  autosaveInFlight?: Promise<AutosaveMeta | null> | null;
  autosavePending?: boolean;
  lastAutosaveAt: number;
  autosaveListeners: Set<(meta: AutosaveMeta) => void>;
  getDirtyFiles(): string[];
  trackAsync<T>(task: Promise<T>, label?: string): Promise<T>;
  replaceWorkspace(ws: StudioWorkspace, handle?: DirectoryWritable | null): void;
  captureEntityBaselines(): void;
  notify(kind: StudioChangeKind, detail?: StudioChangeDetail): void;
}

export function scheduleAutosaveOnHost(host: AutosaveHost): void {
  if (!AutosaveStorage.available() || !isAutosaveEnabled()) return;
  if (host.autosaveInFlight) {
    host.autosavePending = true;
    return;
  }
  if (host.autosaveTimer) clearTimeout(host.autosaveTimer);
  const now = Date.now();
  const sinceLast = host.lastAutosaveAt > 0 ? Math.max(0, now - host.lastAutosaveAt) : AUTOSAVE_MIN_INTERVAL_MS;
  const minRemaining = Math.max(0, AUTOSAVE_MIN_INTERVAL_MS - sinceLast);
  const delay = Math.max(AUTOSAVE_DELAY_MS, minRemaining);
  host.autosaveTimer = setTimeout(() => {
    host.autosaveTimer = null;
    void host.trackAsync(autosaveNowOnHost(host), 'autosave');
  }, delay);
}

export function snapshotTextOnHost(host: AutosaveHost, now = Date.now()): { meta: AutosaveMeta; text: string } {
  syncWorkspaceSnapshotOnHost(host, host.workspace);
  const meta = autosaveMeta(host.workspace, host.getDirtyFiles(), now);
  return { meta, text: serializeAutosaveSnapshot({ meta, workspace: host.workspace, entities: host.entities }) };
}

export async function autosaveNowOnHost(host: AutosaveHost): Promise<AutosaveMeta | null> {
  if (host.autosaveInFlight) {
    host.autosavePending = true;
    return host.autosaveInFlight;
  }
  if (host.autosaveTimer) {
    clearTimeout(host.autosaveTimer);
    host.autosaveTimer = null;
  }
  host.autosavePending = false;
  const inFlight = globalProgress.runTask(
    { id: 'autosave', label: 'Saving recovery snapshot...', scope: 'global' },
    async () => {
      try {
        const { meta, text } = snapshotTextOnHost(host);
        await host.autosaves.put(meta, text);
        host.lastAutosaveAt = meta.at;
        for (const fn of host.autosaveListeners) fn(meta);
        return meta;
      } catch (e) {
        console.warn('Autosave failed', e);
        return null;
      }
    },
  );
  host.autosaveInFlight = inFlight;
  try {
    return await inFlight;
  } finally {
    host.autosaveInFlight = null;
    if (host.autosavePending) {
      host.autosavePending = false;
      scheduleAutosaveOnHost(host);
    }
  }
}

/** Copies the binary asset maps a snapshot leaves out from `from` into `snapWs`, where the snapshot has none. */
function fillSkippedWorkspaceKeys(snapWs: StudioWorkspace, from: StudioWorkspace): void {
  const cur = from as unknown as Record<string, unknown>;
  const ws = snapWs as unknown as Record<string, unknown>;
  for (const k of AUTOSAVE_SKIP_WORKSPACE_KEYS) {
    if (ws[k] === undefined && cur[k] !== undefined) ws[k] = cur[k];
  }
}

export function restoreSnapshotTextOnHost(host: AutosaveHost, text: string): AutosaveMeta {
  const snap = deserializeAutosaveSnapshot(text);
  // Snapshots leave out binary assets and the folder. Those are borrowed from the open workspace only when it is the
  // same mod: a snapshot of another mod must not be saved into this mod's folder or pick up its files.
  const sameMod = snap.workspace.modId === host.workspace.modId;
  const keepBinary: Record<string, unknown> = {};
  if (sameMod) {
    fillSkippedWorkspaceKeys(snap.workspace, host.workspace);
    for (const k of AUTOSAVE_SKIP_ENTITY_KEYS) {
      keepBinary[k] = (host.entities as unknown as Record<string, unknown>)[k];
    }
  }
  host.replaceWorkspace(snap.workspace, sameMod ? host.dirHandle : null);
  const ent = host.entities as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(snap.entities)) {
    if (v !== undefined) ent[k] = v;
  }
  for (const [k, v] of Object.entries(keepBinary)) {
    if (v !== undefined && (!(ent[k] instanceof Map) || (ent[k] as Map<unknown, unknown>).size === 0)) {
      ent[k] = v;
    }
  }
  host.captureEntityBaselines();
  for (const f of snap.meta.dirtyFiles ?? []) host.dirtyFiles.add(f);
  host.dirty = true;
  host.notify('workspace');
  host.dirty = true;
  return snap.meta;
}

export async function restoreAutosaveOnHost(host: AutosaveHost, id: string): Promise<AutosaveMeta | null> {
  const run = globalProgress.runTask(
    { id: 'restore-autosave', label: 'Restoring recovery snapshot...', scope: 'global' },
    async () => {
      const text = await host.autosaves.get(id);
      return text ? restoreSnapshotTextOnHost(host, text) : null;
    },
  );
  return host.trackAsync(run, 'restore autosave');
}

export async function autosaveZipOnHost(
  host: AutosaveHost,
  id: string,
): Promise<{ name: string; bytes: Uint8Array } | null> {
  const text = await host.autosaves.get(id);
  if (!text) return null;
  const snap = deserializeAutosaveSnapshot(text);
  if (snap.workspace.modId === host.workspace.modId) fillSkippedWorkspaceKeys(snap.workspace, host.workspace);
  const slug = (snap.meta.modName || 'mod').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
  return {
    name: `${slug}_recovered_${new Date(snap.meta.at).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.zip`,
    bytes: buildWorkspaceZip(snap.workspace),
  };
}
