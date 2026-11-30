// Unified shared project state across the Spacebox Studio workspaces
// (1. Mod Hub & GameSet, 2. 3D Model & Paint, 3. Ship & Blueprints).

import {
  cloneTextureSlots,
  layerHasPixels,
  type StudioTextureSlot,
  type StudioElement,
  type StudioProject,
  type StudioTexSize,
  type TextureLayer,
} from '../core/model-studio';
import {
  buildWorkspaceAtlas,
  buildWorkspaceFileEntries,
  buildWorkspaceFiles,
  buildWorkspaceZip,
  createBlankWorkspace,
  createMechWorksDemoWorkspace,
  importWorkspaceFromFiles,
  writeWorkspaceFilesToDirectory,
  type DirectoryWritable,
  type StudioWorkspace,
  type WorkspaceAtlas,
  type WorkspaceFileEntry,
} from '../core/studio-workspace';

import { createPresetProject } from '../core/model-studio';
import {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_SKIP_ENTITY_KEYS,
  AUTOSAVE_SKIP_WORKSPACE_KEYS,
  autosaveMeta,
  deserializeAutosaveSnapshot,
  pruneAutosaves,
  serializeAutosaveSnapshot,
  type AutosaveMeta,
} from '../core/autosave';
import { blockThumbCache } from './block-thumb-renderer';
import { createFieldSchemaRegistry } from '../core/spacebox-help';
import { parseFieldHelpFile, type FieldSchemaRegistry } from '../core/field-schema';
import { resolveMobAsset } from '../core/mobs';
import {
  loadCachedInstallResources,
  normalizeInstallResourcePath,
  saveCachedInstallResources,
} from './install-resources-cache';
import { findTextureBytes } from './preview/preview-utils';
import type { PlayerSpawnParameters, GameMode } from '../core/player';
import type { ItemJSON } from '../core/items';
import type { ProjectileJSON } from '../core/projectiles';
import type { BlueprintJSON, MachineRecipeCatalog, CraftingCategories } from '../core/recipes';
import type { DisassemblyConfig, DisassemblyItemJSON } from '../core/disassembly';
import type { LootTable } from '../core/loot';
import type { MobJSON } from '../core/mobs';
import type { AsteroidConfig, BiomeConfig, GeneratorSettings } from '../core/generation';
import type { TutorialJSON } from '../core/tutorials';
import type { PackConfig } from '../core/texture-pack';
import {
  DEFAULT_VERSION_ID,
  detectTargetVersionFromConfig,
  type SpaceboxVersionId,
} from '../schema/versions';
import {
  validateWorkspaceForVersion,
  type WorkspaceValidationInput,
  type WorkspaceValidationResult,
} from '../schema/validator';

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
  tutorials: Map<string, TutorialJSON>;
  soundFiles: Map<string, Uint8Array>;
  soundMappings: Map<string, string[]>;
  blockTextures: Map<string, Uint8Array>;
  emissionTextures: Map<string, Uint8Array>;
  packConfig: PackConfig | null;
  packOverrides: Map<string, Uint8Array>;
  rawFiles: Map<string, Uint8Array>;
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
    tutorials: new Map(),
    soundFiles: new Map(),
    soundMappings: new Map(),
    blockTextures: new Map(),
    emissionTextures: new Map(),
    packConfig: null,
    packOverrides: new Map(),
    rawFiles: new Map(),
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

// ---------------------------------------------------------------------------------------------------------------
// Recovery snapshots (autosave): IndexedDB with a localStorage fallback. Pure (de)serialization lives in core/autosave.
// ---------------------------------------------------------------------------------------------------------------

const AUTOSAVE_DB = 'spacebox-studio-autosave';
const AUTOSAVE_STORE = 'snapshots';
const AUTOSAVE_LS_INDEX = 'spacebox_autosave_index_v1';
const AUTOSAVE_LS_PREFIX = 'spacebox_autosave_v1:';
const AUTOSAVE_PREF = 'spacebox_autosave_enabled_v1';

interface AutosaveRecord { id: string; at: number; meta: AutosaveMeta; data: string }

/** Storage for recovery snapshots. IndexedDB when present, else localStorage (small sessions only). */
export class AutosaveStorage {
  private dbp: Promise<IDBDatabase | null> | null = null;

  static available(): boolean {
    return typeof indexedDB !== 'undefined' || typeof localStorage !== 'undefined';
  }

  private db(): Promise<IDBDatabase | null> {
    if (this.dbp) return this.dbp;
    this.dbp = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      try {
        const req = indexedDB.open(AUTOSAVE_DB, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(AUTOSAVE_STORE, { keyPath: 'id' }); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    return this.dbp;
  }

  private tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
    return this.db().then((db) => new Promise<T | null>((resolve) => {
      if (!db) { resolve(null); return; }
      try {
        const req = fn(db.transaction(AUTOSAVE_STORE, mode).objectStore(AUTOSAVE_STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    }));
  }

  private lsIndex(): AutosaveMeta[] {
    try { return JSON.parse(localStorage.getItem(AUTOSAVE_LS_INDEX) ?? '[]') as AutosaveMeta[]; } catch { return []; }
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
      } catch { /* quota: keep going without a snapshot */ }
    }
    const [, removed] = pruneAutosaves(await this.list());
    for (const m of removed) await this.remove(m.id);
  }

  async list(): Promise<AutosaveMeta[]> {
    const all = await this.tx('readonly', (s) => s.getAll() as IDBRequest<AutosaveRecord[]>);
    const metas = all ? all.map((r) => r.meta) : (typeof localStorage !== 'undefined' ? this.lsIndex() : []);
    return metas.sort((a, b) => b.at - a.at);
  }

  async get(id: string): Promise<string | null> {
    const rec = await this.tx('readonly', (s) => s.get(id) as IDBRequest<AutosaveRecord | undefined>);
    if (rec) return rec.data;
    try { return typeof localStorage !== 'undefined' ? localStorage.getItem(AUTOSAVE_LS_PREFIX + id) : null; } catch { return null; }
  }

  async remove(id: string): Promise<void> {
    await this.tx('readwrite', (s) => s.delete(id));
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(AUTOSAVE_LS_PREFIX + id);
        localStorage.setItem(AUTOSAVE_LS_INDEX, JSON.stringify(this.lsIndex().filter((m) => m.id !== id)));
      } catch { /* ignore */ }
    }
  }
}

export function isAutosaveEnabled(): boolean {
  try { return typeof localStorage === 'undefined' || localStorage.getItem(AUTOSAVE_PREF) !== '0'; } catch { return true; }
}

export function setAutosaveEnabled(on: boolean): void {
  try { localStorage.setItem(AUTOSAVE_PREF, on ? '1' : '0'); } catch { /* ignore */ }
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

export class StudioStore {
  // Existing 3D Model Studio Workspace
  workspace: StudioWorkspace = createMechWorksDemoWorkspace();
  targetVersion: SpaceboxVersionId = DEFAULT_VERSION_ID;
  versionNotice: string | null = null;
  activeBlockIndex = 0;
  selectedPartId: string | null = this.workspace.projects[0]?.elements[0]?.id ?? null;
  activeLayer: TextureLayer = 'on';
  dirHandle: DirectoryWritable | null = null;
  cachedAtlas: WorkspaceAtlas | null = null;
  undoMap = new Map<string, { undo: ProjectSnapshot[]; redo: ProjectSnapshot[] }>();
  private wsUndo: WorkspaceSnapshot[] = [];
  private wsRedo: WorkspaceSnapshot[] = [];

  // Active workspace / section context
  activeWorkspaceTab: WorkspaceTabId = 'mod';
  activeSection = 'overview';

  // GameSet Entity Collections
  entities: GameSetEntities = createEmptyGameSetEntities();
  /** Field descriptions, defaults and ranges; extended by the field-help file of the loaded GameSet. */
  fieldSchema: FieldSchemaRegistry = createFieldSchemaRegistry();

  // Dirty Tracking
  private _globalDirty = false;
  private dirtyFiles = new Set<string>();

  // Multi-Entity Undo / Redo History
  private entityUndo: EntityHistoryEntry[] = [];
  private entityRedo: EntityHistoryEntry[] = [];

  // Listeners & Batching
  private listeners = new Set<StoreListener>();
  private typedListeners = new Map<StudioChangeKind, Set<(detail: StudioChangeDetail) => void>>();
  private batchDepth = 0;
  private batchedKinds = new Set<StudioChangeKind>();
  private batchedDetails: StudioChangeDetail[] = [];

  get dirty(): boolean {
    return this._globalDirty || this.dirtyFiles.size > 0;
  }

  set dirty(val: boolean) {
    this._globalDirty = val;
    if (!val) {
      this.dirtyFiles.clear();
    }
  }

  get project(): StudioProject {
    // A workspace without blocks (Empty GameSet, texture pack) gets one blank block the first time an editor needs one.
    if (this.workspace.projects.length === 0) this.workspace.projects = [createPresetProject()];
    return this.workspace.projects[this.activeBlockIndex] ?? this.workspace.projects[0]!;
  }

  // --- Document tabs (multi-session) ---

  /** False until the user opens, creates, restores or samples something (the Start screen hides "Back"). */
  hasActiveSession = false;
  /** Set by the Start screen: the next `replaceWorkspace` opens in a new tab instead of overwriting this one. */
  openNextInNewTab = false;
  private sessionSeq = 1;
  private sessionList: StudioSessionTab[] = [];
  activeSessionId = 's1';
  private sessionListeners = new Set<() => void>();

  onSessionChange(fn: () => void): () => void {
    this.sessionListeners.add(fn);
    return () => this.sessionListeners.delete(fn);
  }

  private emitSessions(): void {
    for (const fn of this.sessionListeners) fn();
  }

  private blankSession(id: string): StudioSessionTab {
    return {
      id, workspaceTab: 'mod', activeSection: 'overview', activeBlockIndex: 0, selectedPartId: null, activeLayer: 'on',
      workspace: this.workspace, entities: this.entities, fieldSchema: this.fieldSchema, dirHandle: null,
      globalDirty: false, dirtyFiles: new Set(), undoMap: new Map(), undoStack: [], redoStack: [],
      entityUndoStack: [], entityRedoStack: [], entityBaseline: new Map(),
      targetVersion: this.targetVersion, versionNotice: this.versionNotice,
    };
  }

  /** Copies the live store state into a tab record. */
  private captureSession(t: StudioSessionTab): void {
    t.workspaceTab = this.activeWorkspaceTab;
    t.activeSection = this.activeSection;
    t.activeBlockIndex = this.activeBlockIndex;
    t.selectedPartId = this.selectedPartId;
    t.activeLayer = this.activeLayer;
    t.workspace = this.workspace;
    t.entities = this.entities;
    t.fieldSchema = this.fieldSchema;
    t.dirHandle = this.dirHandle;
    t.globalDirty = this._globalDirty;
    t.dirtyFiles = this.dirtyFiles;
    t.undoMap = this.undoMap;
    t.undoStack = this.wsUndo;
    t.redoStack = this.wsRedo;
    t.entityUndoStack = this.entityUndo;
    t.entityRedoStack = this.entityRedo;
    t.entityBaseline = this.entityBaseline;
    t.targetVersion = this.targetVersion;
    t.versionNotice = this.versionNotice;
  }

  /** Makes a tab record the live store state. */
  private loadSession(t: StudioSessionTab): void {
    this.activeSessionId = t.id;
    this.activeWorkspaceTab = t.workspaceTab;
    this.activeSection = t.activeSection;
    this.workspace = t.workspace;
    this.activeBlockIndex = Math.min(t.activeBlockIndex, Math.max(0, t.workspace.projects.length - 1));
    this.selectedPartId = t.selectedPartId;
    this.activeLayer = t.activeLayer;
    this.entities = t.entities;
    this.fieldSchema = t.fieldSchema;
    this.dirHandle = t.dirHandle;
    this._globalDirty = t.globalDirty;
    this.dirtyFiles = t.dirtyFiles;
    this.undoMap = t.undoMap;
    this.wsUndo = t.undoStack;
    this.wsRedo = t.redoStack;
    this.entityUndo = t.entityUndoStack;
    this.entityRedo = t.entityRedoStack;
    this.entityBaseline = t.entityBaseline;
    this.targetVersion = t.targetVersion ?? DEFAULT_VERSION_ID;
    this.versionNotice = t.versionNotice ?? null;
    this.cachedAtlas = null;
    this.generatedFilesCache = null;
    this.clearIconCache();
  }

  private ensureSessions(): void {
    if (!this.sessionList.length) this.sessionList.push(this.blankSession(this.activeSessionId));
  }

  /** All open tabs; the active one reflects the live state. */
  get sessions(): StudioSessionTab[] {
    this.ensureSessions();
    const cur = this.sessionList.find((t) => t.id === this.activeSessionId);
    if (cur) this.captureSession(cur);
    return this.sessionList;
  }

  sessionTitle(t: StudioSessionTab): string {
    return t.titleOverride || t.workspace.modName || t.workspace.modId || 'Untitled';
  }

  sessionDirty(t: StudioSessionTab): boolean {
    return t.id === this.activeSessionId ? this.dirty : t.globalDirty || t.dirtyFiles.size > 0;
  }

  /** Opens a new document tab (blank mod unless a workspace is given) and makes it active. */
  createNewSessionTab(options: { title?: string; workspace?: StudioWorkspace; workspaceTab?: WorkspaceTabId; targetVersion?: SpaceboxVersionId } = {}): string {
    const list = this.sessions;
    const id = `s${++this.sessionSeq}`;
    const tab = this.blankSession(id);
    if (options.title) tab.titleOverride = options.title;
    tab.workspaceTab = options.workspaceTab ?? 'mod';
    list.push(tab);
    this.activeSessionId = id;
    this.activeWorkspaceTab = tab.workspaceTab;
    this.activeSection = 'overview';
    this.entityUndo = [];
    this.entityRedo = [];
    this.dirtyFiles = new Set();
    this.entityBaseline = new Map();
    this.undoMap = new Map();
    this.hasActiveSession = true;
    this.replaceWorkspaceNow(options.workspace ?? createBlankWorkspace(undefined, options.targetVersion), null);
    this.captureSession(tab);
    this.emitSessions();
    return id;
  }

  switchSessionTab(tabId: string): void {
    const list = this.sessions;
    const t = list.find((x) => x.id === tabId);
    if (!t || tabId === this.activeSessionId) return;
    this.loadSession(t);
    this.notify('workspace');
    this.emitSessions();
  }

  /** Closes a tab. Closing the last one leaves a blank tab and `hasActiveSession = false` (show the Start screen). */
  closeSessionTab(tabId: string): void {
    const list = this.sessions;
    const idx = list.findIndex((x) => x.id === tabId);
    if (idx < 0) return;
    if (list.length === 1) {
      this.hasActiveSession = false;
      this.activeSessionId = `s${++this.sessionSeq}`;
      this.sessionList = [];
      this.entityUndo = [];
      this.entityRedo = [];
      this.dirtyFiles = new Set();
      this.entityBaseline = new Map();
      this.undoMap = new Map();
      this.activeWorkspaceTab = 'mod';
      this.activeSection = 'overview';
      this.replaceWorkspaceNow(createBlankWorkspace(), null);
      this.ensureSessions();
      this.captureSession(this.sessionList[0]!);
      this.emitSessions();
      return;
    }
    list.splice(idx, 1);
    if (tabId === this.activeSessionId) {
      this.loadSession(list[Math.min(idx, list.length - 1)]!);
      this.notify('workspace');
    }
    this.emitSessions();
  }

  // --- Subscriptions & Reactivity ---

  subscribe(fn: StoreListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  on(kind: StudioChangeKind, fn: (detail: StudioChangeDetail) => void): () => void {
    let set = this.typedListeners.get(kind);
    if (!set) {
      set = new Set();
      this.typedListeners.set(kind, set);
    }
    set.add(fn);
    return () => set.delete(fn);
  }

  notify(kind: StudioChangeKind, detail?: StudioChangeDetail): void {
    this.generatedFilesCache = null;
    if (this.batchDepth > 0) {
      this.batchedKinds.add(kind);
      if (detail) this.batchedDetails.push({ kind, ...detail });
      return;
    }

    if (kind === 'saved') {
      this.dirty = false;
    } else if (kind !== 'block') {
      this._globalDirty = true;
      this.cachedAtlas = null;
    }

    if (kind !== 'saved') this.pulseActivity();
    const payloadDetail: StudioChangeDetail = detail ?? { kind };

    for (const fn of Array.from(this.listeners)) {
      try {
        fn(kind, payloadDetail);
      } catch (e) {
        console.error(e);
      }
    }

    const typedSet = this.typedListeners.get(kind);
    if (typedSet) {
      for (const fn of Array.from(typedSet)) {
        try {
          fn(payloadDetail);
        } catch (e) {
          console.error(e);
        }
      }
    }
  }

  batch(fn: () => void): void {
    this.batchDepth++;
    try {
      fn();
    } finally {
      this.batchDepth--;
      if (this.batchDepth === 0) {
        const kinds = Array.from(this.batchedKinds);
        this.batchedKinds.clear();
        this.batchedDetails = [];
        for (const k of kinds) {
          this.notify(k);
        }
      }
    }
  }

  // --- Fine-Grained Dirty Tracking ---

  isDirty(filePath?: string): boolean {
    if (filePath) {
      return this.dirtyFiles.has(filePath.replace(/\\/g, '/'));
    }
    return this.dirty;
  }

  // --- Background work indicator ("Applying changes..." / "Ready") ---

  private bgTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private workListeners = new Set<(working: boolean, label: string) => void>();
  private lastWorking = false;

  private pendingAsync = 0;
  private activityLabel = '';
  /** Minimum time the footer stays on "Applying changes..." after each action, so the state is visible. */
  static readonly ACTIVITY_HOLD_MS = 450;

  /** True while any edit is settling, a debounced background job is pending or an async task is running. */
  isWorking(): boolean {
    return this.bgTimers.size > 0 || this.pendingAsync > 0;
  }

  /** Label of the latest action while working ("" when idle or unnamed). */
  workLabel(): string {
    return this.isWorking() ? this.activityLabel : '';
  }

  onWorkChange(fn: (working: boolean, label: string) => void): () => void {
    this.workListeners.add(fn);
    return () => this.workListeners.delete(fn);
  }

  private lastLabel = '';
  private emitWork(): void {
    const w = this.isWorking();
    const label = w ? this.activityLabel : '';
    if (w === this.lastWorking && label === this.lastLabel) return;
    this.lastWorking = w;
    this.lastLabel = label;
    if (!w) this.activityLabel = '';
    for (const fn of this.workListeners) fn(w, label);
  }

  /**
   * Marks a user action: the footer switches to "Applying changes..." immediately and holds for at least
   * {@link StudioStore.ACTIVITY_HOLD_MS} after the last action (the hold restarts on every call).
   */
  pulseActivity(label?: string): void {
    if (label) this.activityLabel = label;
    this.scheduleBackground('activity-hold', StudioStore.ACTIVITY_HOLD_MS, () => {});
  }

  /** Keeps the footer busy until `task` settles (thumbnail renders, folder loads, sync). */
  trackAsync<T>(task: Promise<T>, label?: string): Promise<T> {
    this.pendingAsync++;
    this.pulseActivity(label);
    const done = () => { this.pendingAsync = Math.max(0, this.pendingAsync - 1); this.emitWork(); };
    task.then(done, done);
    return task;
  }

  /** Runs `fn` after `delayMs` of quiet for this key (debounced); the app shows "Applying changes..." until it ran. */
  scheduleBackground(key: string, delayMs: number, fn: () => void): void {
    const old = this.bgTimers.get(key);
    if (old) clearTimeout(old);
    this.bgTimers.set(key, setTimeout(() => {
      this.bgTimers.delete(key);
      try { fn(); } finally { this.emitWork(); }
    }, delayMs));
    this.emitWork();
  }

  markDirty(filePath: string, notifyKind?: StudioChangeKind): void {
    const norm = filePath.replace(/\\/g, '/');
    this.dirtyFiles.add(norm);
    this.pulseActivity('edit');
    this.scheduleAutosave();
    this.scheduleBackground('edit-settle', 400, () => {});
    if (notifyKind) {
      this.notify(notifyKind, { filePath: norm, action: 'update' });
    } else {
      this.notify('file', { filePath: norm, action: 'update' });
    }
  }

  clearDirty(filePath?: string): void {
    if (filePath) {
      this.dirtyFiles.delete(filePath.replace(/\\/g, '/'));
    } else {
      this.dirtyFiles.clear();
      this._globalDirty = false;
    }
  }

  getDirtyFiles(): string[] {
    return Array.from(this.dirtyFiles).sort();
  }

  markEntityDirty(kind: StudioChangeKind, entityId: string): void {
    this.markDirty(`${kind}/${entityId}`, kind);
  }

  // --- Multi-Entity Undo / Redo Stacks ---

  historyForCurrent(): { undo: ProjectSnapshot[]; redo: ProjectSnapshot[] } {
    const key = this.project.meta.blockId;
    let h = this.undoMap.get(key);
    if (!h) {
      h = { undo: [], redo: [] };
      this.undoMap.set(key, h);
    }
    return h;
  }

  /** Updates a block's ID while migrating its per-block 3D Studio undo/redo stack to the new key. */
  renameProjectBlockId(project: StudioProject, nextId: string): void {
    const prevId = project.meta.blockId;
    project.meta.blockId = nextId;
    if (prevId !== nextId && this.undoMap.has(prevId)) {
      const hist = this.undoMap.get(prevId)!;
      this.undoMap.delete(prevId);
      if (!this.undoMap.has(nextId)) {
        this.undoMap.set(nextId, hist);
      }
    }
  }

  /**
   * 3D Design history of the active block for the History panel: past steps (oldest first; block list changes come
   * before the block's own edits, matching the order `undo('studio')` walks them) and how many redo steps exist.
   */
  historyTimeline(): { past: Array<{ label: string; at?: number; parts?: number }>; future: number } {
    const h = this.historyForCurrent();
    const past = [
      ...this.wsUndo.map(() => ({ label: 'Block list change' })),
      ...h.undo.map((sn) => ({ label: 'Edit', at: sn.at, parts: sn.elements.length })),
    ];
    return { past, future: h.redo.length + this.wsRedo.length };
  }

  pushUndo(): void {
    this.pulseActivity('edit');
    this.scheduleAutosave();
    const h = this.historyForCurrent();
    h.undo.push({ ...cloneProjectSnapshot(this.project), at: Date.now() });
    if (h.undo.length > 30) h.undo.shift();
    h.redo = [];
    this.wsRedo = [];
  }

  /**
   * Cheap workspace snapshot: only the active block is deep-cloned (elements and texture buffers); the others are
   * kept by reference with a copied `meta`. Paint/geometry edits of other blocks have their own per-block history.
   */
  private lightSnapshot(): WorkspaceSnapshot {
    const active = this.activeBlockIndex;
    return {
      projects: this.workspace.projects.map((p, i) => (i === active ? cloneStudioProject(p) : { ...p, meta: { ...p.meta } })),
      activeBlockIndex: active,
      selectedPartId: this.selectedPartId,
    };
  }

  private pushWorkspaceUndo(): void {
    this.wsUndo.push(this.lightSnapshot());
    if (this.wsUndo.length > 15) this.wsUndo.shift();
    this.wsRedo = [];
  }

  /**
   * Last committed JSON of each entity, keyed "kind:id". Panels mutate an entity first and clone it for the history
   * entry afterwards, so their recorded "before" equals "after"; the baseline supplies the true previous state.
   */
  private entityBaseline = new Map<string, string>();

  private populateBaselines(overwrite: boolean): void {
    const b = this.entityBaseline;
    if (overwrite) b.clear();
    const put = (kind: string, id: string, v: unknown) => {
      const key = `${kind}:${id}`;
      if (overwrite || !b.has(key)) b.set(key, JSON.stringify(v ?? null));
    };
    const e = this.entities;
    if (e.player) put('player', 'spawn_parameters', e.player);
    if (e.gameModes && e.gameModes.length > 0) {
      put('player', 'game_modes', e.gameModes);
      for (const m of e.gameModes) put('player', `mode_${m.Key}`, m);
    }
    for (const [id, v] of e.items) put('item', id, v);
    if (e.itemOrder.length > 0 || e.items.size > 0) put('item', 'order', e.itemOrder);
    for (const [id, v] of e.projectiles) put('projectile', id, v);
    for (const [id, v] of e.blueprints) put('recipe', id, v);
    for (const [t, v] of e.machineRecipes) put('recipe', `machine:${t}`, v);
    if (e.categories) put('recipe', 'categories', e.categories);
    if (e.disassemblyConfig) put('disassembly', 'config', e.disassemblyConfig);
    for (const [id, v] of e.disassemblyItems) put('disassembly', id, v);
    for (const [id, v] of e.lootTables) put('loot', id, v);
    for (const [id, v] of e.mobs) put('mob', id, v);
    for (const [id, v] of e.asteroids) put('generation', id, v);
    for (const [id, v] of e.biomes) put('generation', `biome:${id}`, v);
    if (e.generatorSettings) put('generation', 'generator', e.generatorSettings);
    for (const [id, v] of e.tutorials) put('tutorial', id, v);
    if (e.packConfig) put('pack', 'config', e.packConfig);
  }

  private captureEntityBaselines(): void {
    this.populateBaselines(true);
  }

  /** Seeds missing entity baselines after lazy panel default initialization without overwriting active baselines. */
  seedMissingEntityBaselines(): void {
    this.populateBaselines(false);
  }

  pushEntityChange<T>(entry: Omit<EntityHistoryEntry<T>, 'timestamp'>): void {
    const key = `${entry.kind}:${entry.entityId}`;
    const beforeJson = JSON.stringify(entry.before ?? null);
    const afterJson = JSON.stringify(entry.after ?? null);
    const known = this.entityBaseline.get(key);
    if (beforeJson === afterJson && !entry.previousEntityId) {
      if (known !== undefined && known !== afterJson) {
        entry = { ...entry, before: JSON.parse(known) as T };
      } else if (known === undefined && entry.after !== null && entry.after !== undefined) {
        entry = { ...entry, before: null as unknown as T };
      }
    }
    const resolvedBeforeJson = JSON.stringify(entry.before ?? null);
    if (resolvedBeforeJson === afterJson && (!entry.previousEntityId || entry.previousEntityId === entry.entityId)) {
      return;
    }
    if (entry.previousEntityId && entry.previousEntityId !== entry.entityId) {
      this.entityBaseline.set(`${entry.kind}:${entry.previousEntityId}`, 'null');
      if (entry.previousFilePath) {
        this.dirtyFiles.add(entry.previousFilePath.replace(/\\/g, '/'));
      }
    }
    this.entityBaseline.set(key, afterJson);
    const fullEntry: EntityHistoryEntry = {
      ...entry,
      timestamp: Date.now(),
    };
    this.entityUndo.push(fullEntry);
    if (this.entityUndo.length > 50) this.entityUndo.shift();
    this.entityRedo = [];
    this.markDirty(entry.filePath, entry.kind);
  }

  canUndo(scope?: 'studio' | 'mod'): boolean {
    return (scope !== 'studio' && this.entityUndo.length > 0) || this.historyForCurrent().undo.length > 0 || this.wsUndo.length > 0;
  }

  canRedo(scope?: 'studio' | 'mod'): boolean {
    return (scope !== 'studio' && this.entityRedo.length > 0) || this.historyForCurrent().redo.length > 0 || this.wsRedo.length > 0;
  }

  private applySnapshot(snap: ProjectSnapshot): void {
    this.project.elements = JSON.parse(JSON.stringify(snap.elements)) as StudioElement[];
    if (snap.textures?.length) {
      const restored = cloneTextureSlots({ ...this.project, textures: snap.textures, texture: snap.textures[snap.activeTexture ?? 0] ?? snap.textures[0]! });
      this.project.textures = restored.textures;
      this.project.texture = restored.texture;
    } else {
      this.project.textures = undefined;
      this.project.texture = {
        width: snap.width,
        height: snap.height,
        on: snap.on.slice(),
        off: snap.off.slice(),
        em: snap.em.slice(),
      };
    }
    if (!this.project.elements.some((e) => e.id === this.selectedPartId)) {
      this.selectedPartId = this.project.elements[0]?.id ?? null;
    }
    this.notify('paint');
  }

  private applyWorkspaceSnapshot(snap: WorkspaceSnapshot): void {
    this.workspace.projects = snap.projects.slice();
    this.activeBlockIndex = Math.max(0, Math.min(snap.activeBlockIndex, this.workspace.projects.length - 1));
    this.selectedPartId = snap.selectedPartId;
    if (!this.project.elements.some((e) => e.id === this.selectedPartId)) {
      this.selectedPartId = this.project.elements[0]?.id ?? null;
    }
    this.activeLayer = 'on';
    this.notify('workspace');
  }

  private applyEntitySnapshot(kind: StudioChangeKind, entityId: string, value: unknown): void {
    const cloned = value === undefined || value === null ? null : (JSON.parse(JSON.stringify(value)) as unknown);
    switch (kind) {
      case 'item':
        if (entityId === 'order') {
          this.entities.itemOrder = Array.isArray(cloned) ? (cloned as string[]) : [];
        } else if (cloned === null) {
          this.entities.items.delete(entityId);
          const idx = this.entities.itemOrder.indexOf(entityId);
          if (idx >= 0) this.entities.itemOrder.splice(idx, 1);
        } else {
          this.entities.items.set(entityId, cloned as ItemJSON);
          if (!this.entities.itemOrder.includes(entityId)) {
            this.entities.itemOrder.push(entityId);
          }
        }
        break;
      case 'projectile':
        if (cloned === null) this.entities.projectiles.delete(entityId);
        else this.entities.projectiles.set(entityId, cloned as ProjectileJSON);
        break;
      case 'recipe':
        if (entityId === 'categories') {
          this.entities.categories = (cloned as CraftingCategories) ?? null;
        } else if (entityId.startsWith('machine:')) {
          const type = entityId.slice('machine:'.length);
          if (cloned === null) this.entities.machineRecipes.delete(type);
          else this.entities.machineRecipes.set(type, cloned as MachineRecipeCatalog);
        } else {
          if (cloned === null) this.entities.blueprints.delete(entityId);
          else this.entities.blueprints.set(entityId, cloned as BlueprintJSON);
        }
        break;
      case 'disassembly':
        if (entityId === 'config') {
          this.entities.disassemblyConfig = cloned as DisassemblyConfig | null;
          this.entities.disassemblyItems.clear();
          for (const item of this.entities.disassemblyConfig?.Items ?? []) {
            if (item && item.Item) this.entities.disassemblyItems.set(item.Item, item);
          }
        } else if (cloned === null) {
          this.entities.disassemblyItems.delete(entityId);
        } else {
          this.entities.disassemblyItems.set(entityId, cloned as DisassemblyItemJSON);
        }
        break;
      case 'loot':
        if (cloned === null) this.entities.lootTables.delete(entityId);
        else this.entities.lootTables.set(entityId, cloned as LootTable);
        break;
      case 'mob':
        if (cloned === null) this.entities.mobs.delete(entityId);
        else this.entities.mobs.set(entityId, cloned as MobJSON);
        break;
      case 'generation':
        if (entityId === 'generator') this.entities.generatorSettings = cloned as GeneratorSettings | null;
        else if (entityId.startsWith('biome:')) {
          const id = entityId.slice(6);
          if (cloned === null) this.entities.biomes.delete(id);
          else this.entities.biomes.set(id, cloned as BiomeConfig);
        } else {
          if (cloned === null) this.entities.asteroids.delete(entityId);
          else this.entities.asteroids.set(entityId, cloned as AsteroidConfig);
        }
        break;
      case 'tutorial':
        if (cloned === null) this.entities.tutorials.delete(entityId);
        else this.entities.tutorials.set(entityId, cloned as TutorialJSON);
        break;
      case 'player':
        if (entityId === 'game_modes') {
          this.entities.gameModes = Array.isArray(cloned) ? (cloned as GameMode[]) : [];
        } else if (entityId.startsWith('mode_')) {
          const modeKey = entityId.slice('mode_'.length);
          const idx = this.entities.gameModes.findIndex((m) => m.Key === modeKey);
          if (cloned === null) {
            if (idx >= 0) this.entities.gameModes.splice(idx, 1);
          } else {
            const modeVal = cloned as GameMode;
            if (idx >= 0) this.entities.gameModes[idx] = modeVal;
            else this.entities.gameModes.push(modeVal);
          }
        } else {
          this.entities.player = cloned as PlayerSpawnParameters | null;
        }
        break;
      case 'pack':
        this.entities.packConfig = cloned as PackConfig | null;
        break;
      case 'meta':
        if (cloned && typeof cloned === 'object') {
          const m = cloned as Record<string, unknown>;
          if (m.Version) this.workspace.version = String(m.Version);
          if (m.ModName) this.workspace.modName = String(m.ModName);
          if (m.Description) this.workspace.description = String(m.Description);
          if (m.Author) this.workspace.author = String(m.Author);
        }
        break;
    }
  }

  /**
   * Undo the last change. `scope: 'studio'` only touches the 3D model / paint history (per block, then workspace),
   * so a Studio undo never pops a Mod Hub entity edit; `scope: 'mod'` (and the default) prefers entity history.
   */
  undo(scope?: 'studio' | 'mod'): boolean {
    this.pulseActivity('undo');
    if (scope !== 'studio' && this.entityUndo.length > 0) {
      return this.undoEntity();
    }
    const h = this.historyForCurrent();
    const prev = h.undo.pop();
    if (prev) {
      h.redo.push(cloneProjectSnapshot(this.project));
      this.applySnapshot(prev);
      return true;
    }
    const wsPrev = this.wsUndo.pop();
    if (!wsPrev) return false;
    this.wsRedo.push(this.lightSnapshot());
    this.applyWorkspaceSnapshot(wsPrev);
    return true;
  }

  redo(scope?: 'studio' | 'mod'): boolean {
    this.pulseActivity('redo');
    if (scope !== 'studio' && this.entityRedo.length > 0) {
      return this.redoEntity();
    }
    const h = this.historyForCurrent();
    const next = h.redo.pop();
    if (next) {
      h.undo.push(cloneProjectSnapshot(this.project));
      this.applySnapshot(next);
      return true;
    }
    const wsNext = this.wsRedo.pop();
    if (!wsNext) return false;
    this.wsUndo.push(this.lightSnapshot());
    this.applyWorkspaceSnapshot(wsNext);
    return true;
  }

  undoEntity(): boolean {
    const entry = this.entityUndo.pop();
    if (!entry) return false;
    this.entityRedo.push(entry);
    if (entry.previousEntityId && entry.previousEntityId !== entry.entityId) {
      const prevOrderIdx = entry.kind === 'item' ? this.entities.itemOrder.indexOf(entry.entityId) : -1;
      if (entry.kind === 'item' && Object.prototype.hasOwnProperty.call(this.entities.itemSpriteByItem, entry.entityId)) {
        this.entities.itemSpriteByItem[entry.previousEntityId] = this.entities.itemSpriteByItem[entry.entityId]!;
        delete this.entities.itemSpriteByItem[entry.entityId];
      }
      this.entityBaseline.set(`${entry.kind}:${entry.entityId}`, 'null');
      this.applyEntitySnapshot(entry.kind, entry.entityId, null);
      this.entityBaseline.set(`${entry.kind}:${entry.previousEntityId}`, JSON.stringify(entry.before ?? null));
      this.applyEntitySnapshot(entry.kind, entry.previousEntityId, entry.before);
      if (prevOrderIdx >= 0) {
        const curIdx = this.entities.itemOrder.indexOf(entry.previousEntityId);
        if (curIdx >= 0) this.entities.itemOrder.splice(curIdx, 1);
        this.entities.itemOrder.splice(prevOrderIdx, 0, entry.previousEntityId);
      }
      this.notify(entry.kind, {
        entityId: entry.previousEntityId,
        filePath: entry.previousFilePath ?? entry.filePath,
        action: 'update',
        payload: entry.before,
      });
      return true;
    }
    this.entityBaseline.set(`${entry.kind}:${entry.entityId}`, JSON.stringify(entry.before ?? null));
    this.applyEntitySnapshot(entry.kind, entry.entityId, entry.before);
    this.notify(entry.kind, {
      entityId: entry.before == null ? undefined : entry.entityId,
      filePath: entry.filePath,
      action: entry.before == null ? 'delete' : 'update',
      payload: entry.before,
    });
    return true;
  }

  redoEntity(): boolean {
    const entry = this.entityRedo.pop();
    if (!entry) return false;
    this.entityUndo.push(entry);
    if (entry.previousEntityId && entry.previousEntityId !== entry.entityId) {
      const prevOrderIdx = entry.kind === 'item' ? this.entities.itemOrder.indexOf(entry.previousEntityId) : -1;
      if (entry.kind === 'item' && Object.prototype.hasOwnProperty.call(this.entities.itemSpriteByItem, entry.previousEntityId)) {
        this.entities.itemSpriteByItem[entry.entityId] = this.entities.itemSpriteByItem[entry.previousEntityId]!;
        delete this.entities.itemSpriteByItem[entry.previousEntityId];
      }
      this.entityBaseline.set(`${entry.kind}:${entry.previousEntityId}`, 'null');
      this.applyEntitySnapshot(entry.kind, entry.previousEntityId, null);
      this.entityBaseline.set(`${entry.kind}:${entry.entityId}`, JSON.stringify(entry.after ?? null));
      this.applyEntitySnapshot(entry.kind, entry.entityId, entry.after);
      if (prevOrderIdx >= 0) {
        const curIdx = this.entities.itemOrder.indexOf(entry.entityId);
        if (curIdx >= 0) this.entities.itemOrder.splice(curIdx, 1);
        this.entities.itemOrder.splice(prevOrderIdx, 0, entry.entityId);
      }
      this.notify(entry.kind, {
        entityId: entry.entityId,
        filePath: entry.filePath,
        action: 'update',
        payload: entry.after,
      });
      return true;
    }
    this.entityBaseline.set(`${entry.kind}:${entry.entityId}`, JSON.stringify(entry.after ?? null));
    this.applyEntitySnapshot(entry.kind, entry.entityId, entry.after);
    this.notify(entry.kind, {
      entityId: entry.after == null ? undefined : entry.entityId,
      filePath: entry.filePath,
      action: entry.after == null ? 'delete' : 'update',
      payload: entry.after,
    });
    return true;
  }

  /** Renames an item ID across `entities.items`, `itemOrder`, and `itemSpriteByItem` with a reversible undo entry. */
  renameItem(oldId: string, newId: string, description?: string): boolean {
    const cur = this.entities.items.get(oldId);
    if (!cur || !newId || oldId === newId || this.entities.items.has(newId)) return false;
    const before = JSON.parse(JSON.stringify(cur)) as ItemJSON;
    const after: ItemJSON = { ...(JSON.parse(JSON.stringify(cur)) as ItemJSON), ID: newId };
    this.entities.items.delete(oldId);
    this.entities.items.set(newId, after);
    const orderIdx = this.entities.itemOrder.indexOf(oldId);
    if (orderIdx >= 0) this.entities.itemOrder[orderIdx] = newId;
    else this.entities.itemOrder.push(newId);
    if (Object.prototype.hasOwnProperty.call(this.entities.itemSpriteByItem, oldId)) {
      this.entities.itemSpriteByItem[newId] = this.entities.itemSpriteByItem[oldId]!;
      delete this.entities.itemSpriteByItem[oldId];
    }
    this.invalidateIcon(oldId);
    this.invalidateIcon(newId);
    const cat = after.Category ?? 'Materials';
    const prevCat = before.Category ?? 'Materials';
    this.pushEntityChange({
      kind: 'item',
      entityId: newId,
      previousEntityId: oldId,
      filePath: `Items/${cat}/${newId}/${newId}.json`,
      previousFilePath: `Items/${prevCat}/${oldId}/${oldId}.json`,
      description: description ?? `Rename item ${oldId} to ${newId}`,
      before,
      after,
    });
    return true;
  }

  /** Stores or updates a sound file, invalidating any cached playback object URL for that path or stem. */
  setSoundFile(path: string, bytes: Uint8Array): string {
    const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
    this.entities.soundFiles.set(norm, new Uint8Array(bytes));
    const stemOf = (v: string) => (v.split('/').pop() ?? v).replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase();
    const wantStem = stemOf(norm);
    for (const [k, url] of Array.from(this.sfxUrls.entries())) {
      if (k === norm || stemOf(k) === wantStem) {
        this.sfxUrls.delete(k);
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function' && url.startsWith('blob:')) {
          setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 1000);
        }
      }
    }
    this.markDirty(norm, 'sound');
    return norm;
  }

  /** Stores or updates a raw file in `entities.rawFiles`, optionally marking it dirty and notifying subscribers. */
  setRawFile(
    path: string,
    bytes: Uint8Array,
    opts?: { notifyKind?: StudioChangeKind; markDirty?: boolean },
  ): string {
    const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
    this.entities.rawFiles.set(norm, new Uint8Array(bytes));
    this.generatedFilesCache = null;
    if (opts?.markDirty !== false) {
      this.markDirty(norm, opts?.notifyKind ?? 'file');
    }
    return norm;
  }

  /** Deletes a raw file from `entities.rawFiles` and marks the path dirty when an entry was removed. */
  deleteRawFile(path: string, notifyKind: StudioChangeKind = 'workspace'): boolean {
    const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
    const removed = this.entities.rawFiles.delete(norm);
    if (removed) {
      this.generatedFilesCache = null;
      this.markDirty(norm, notifyKind);
    }
    return removed;
  }

  /** Updates `entities.packConfig` and records a reversible `'pack'` undo entry for `pack.json`. */
  updatePackConfig(nextConfig: PackConfig, description = 'Update pack.json'): void {
    const prev = this.entities.packConfig
      ? (JSON.parse(JSON.stringify(this.entities.packConfig)) as PackConfig)
      : null;
    if (prev && !this.entityBaseline.has('pack:config')) {
      this.entityBaseline.set('pack:config', JSON.stringify(prev));
    }
    const after = JSON.parse(JSON.stringify(nextConfig)) as PackConfig;
    this.entities.packConfig = after;
    this.pushEntityChange({
      kind: 'pack',
      entityId: 'config',
      filePath: 'pack.json',
      description,
      before: prev,
      after,
    });
  }

  /** Sets a Texture Pack PNG override and marks its relative path dirty. */
  setPackOverride(relPath: string, bytes: Uint8Array, invalidateId?: string): string {
    const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    this.entities.packOverrides.set(norm, new Uint8Array(bytes));
    if (invalidateId) this.invalidateIcon(invalidateId);
    this.markDirty(norm, 'paint');
    return norm;
  }

  /** Removes a Texture Pack PNG override and marks its relative path dirty if present. */
  removePackOverride(relPath: string, invalidateId?: string): boolean {
    const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const removed = this.entities.packOverrides.delete(norm);
    if (removed) {
      if (invalidateId) this.invalidateIcon(invalidateId);
      this.markDirty(norm, 'paint');
    }
    return removed;
  }

  // --- Block Selection & Editing ---

  selectBlock(idx: number, layer?: TextureLayer): void {
    if (idx < 0 || idx >= this.workspace.projects.length) return;
    const changed = idx !== this.activeBlockIndex;
    this.activeBlockIndex = idx;
    const proj = this.project;
    if (changed || !proj.elements.some((e) => e.id === this.selectedPartId)) {
      this.selectedPartId = proj.elements[0]?.id ?? null;
    }
    if (layer) {
      this.activeLayer = layerHasPixels(proj.texture, layer) || layer === 'on' ? layer : 'on';
    } else if (this.activeLayer !== 'on' && !layerHasPixels(proj.texture, this.activeLayer)) {
      this.activeLayer = 'on';
    }
    this.notify('block');
  }

  addProject(proj: StudioProject, appendToCurrent = true): void {
    if (!appendToCurrent) {
      this.workspace = {
        modId: proj.meta.modId,
        modName: proj.meta.modName,
        description: proj.meta.description || 'Custom volumetric block mod created with Spacebox Studio.',
        author: proj.meta.author,
        version: proj.meta.version,
        extendsMod: 'default',
        iconPng: this.workspace.iconPng,
        projects: [proj],
      };
      this.dirHandle = null;
      this.undoMap.clear();
      this.wsUndo = [];
      this.wsRedo = [];
      this.activeBlockIndex = 0;
    } else {
      this.pushWorkspaceUndo();
      proj.meta.modId = this.workspace.modId;
      proj.meta.modName = this.workspace.modName;
      proj.meta.author = this.workspace.author;
      proj.meta.version = this.workspace.version;
      const baseId = proj.meta.blockId;
      let n = 2;
      while (this.workspace.projects.some((p) => p.meta.blockId === proj.meta.blockId)) {
        proj.meta.blockId = `${baseId}_${n++}`;
        proj.meta.modelName = proj.meta.blockId;
        proj.meta.texName = `${proj.meta.blockId}Tex`;
      }
      this.workspace.projects.push(proj);
      this.activeBlockIndex = this.workspace.projects.length - 1;
    }
    this.selectedPartId = proj.elements[0]?.id ?? null;
    this.activeLayer = 'on';
    this.notify('workspace');
  }

  deleteBlock(idx: number): boolean {
    if (this.workspace.projects.length <= 1 || idx < 0 || idx >= this.workspace.projects.length) return false;
    this.pushWorkspaceUndo();
    this.workspace.projects.splice(idx, 1);
    this.activeBlockIndex = Math.max(0, Math.min(idx, this.workspace.projects.length - 1));
    this.selectedPartId = this.project.elements[0]?.id ?? null;
    this.notify('workspace');
    return true;
  }

  replaceWorkspace(ws: StudioWorkspace, handle: DirectoryWritable | null = null): void {
    if (this.openNextInNewTab) {
      this.openNextInNewTab = false;
      if (this.hasActiveSession) {
        const same = this.sessions.find((t) => !t.titleOverride && t.workspace.modId === ws.modId && (t.workspace.modName || '') === (ws.modName || ''));
        if (same) {
          if (same.id !== this.activeSessionId) this.switchSessionTab(same.id);
          return;
        }
        this.createNewSessionTab({ workspace: ws });
        this.dirHandle = handle;
        return;
      }
    }
    this.hasActiveSession = true;
    this.replaceWorkspaceNow(ws, handle);
    this.emitSessions();
  }

  private replaceWorkspaceNow(ws: StudioWorkspace, handle: DirectoryWritable | null): void {
    this.workspace = ws;
    this.dirHandle = handle;
    this.undoMap.clear();
    this.wsUndo = [];
    this.wsRedo = [];
    this.entityUndo = [];
    this.entityRedo = [];
    this.activeBlockIndex = 0;
    this.selectedPartId = this.workspace.projects[0]?.elements[0]?.id ?? null;
    this.activeLayer = 'on';
    this.dirty = false;
    this.cachedAtlas = null;

    this.clearIconCache();
    if (ws.targetVersion) {
      this.targetVersion = ws.targetVersion;
      this.versionNotice = null;
    } else {
      const detected = detectTargetVersionFromConfig(
        ws.config ?? { ModId: ws.modId, Version: ws.version, Extends: ws.extendsMod },
      );
      this.targetVersion = detected.versionId;
      ws.targetVersion = detected.versionId;
      this.versionNotice = detected.detected ? null : detected.reason;
    }
    this.fieldSchema = createFieldSchemaRegistry(ws.fieldHelp);
    this.entities = createEmptyGameSetEntities();
    if (ws.player !== undefined) this.entities.player = ws.player;
    if (ws.gameModes) this.entities.gameModes = ws.gameModes;
    if (ws.items) {
      this.entities.items = ws.items instanceof Map ? new Map(ws.items) : new Map(ws.items.map((it) => [it.ID, it]));
      this.entities.itemOrder = ws.itemOrder?.slice() ?? Array.from(this.entities.items.keys());
    }
    if (ws.itemSpriteByItem) this.entities.itemSpriteByItem = { ...ws.itemSpriteByItem };
    if (ws.itemSprites) {
      this.entities.itemSprites = ws.itemSprites instanceof Map ? new Map(ws.itemSprites) : new Map(Object.entries(ws.itemSprites));
    }
    if (ws.projectiles) {
      this.entities.projectiles = ws.projectiles instanceof Map ? new Map(ws.projectiles) : new Map(Object.entries(ws.projectiles));
    }
    if (ws.mobs) {
      this.entities.mobs = ws.mobs instanceof Map ? new Map(ws.mobs) : new Map(Object.entries(ws.mobs));
    }
    if (ws.mobAssets) {
      this.entities.mobAssets = ws.mobAssets instanceof Map ? new Map(ws.mobAssets) : new Map(Object.entries(ws.mobAssets));
    }
    if (ws.blueprints) this.entities.blueprints = new Map(ws.blueprints);
    if (ws.machineRecipes) this.entities.machineRecipes = new Map(ws.machineRecipes);
    if (ws.craftingCategories !== undefined) this.entities.categories = ws.craftingCategories;
    else if (ws.categories !== undefined) this.entities.categories = ws.categories;
    if (ws.disassemblyConfig !== undefined) this.entities.disassemblyConfig = ws.disassemblyConfig;
    if (ws.disassemblyItems) this.entities.disassemblyItems = new Map(ws.disassemblyItems);
    if (ws.lootTables) this.entities.lootTables = new Map(ws.lootTables);
    if (ws.tutorials) this.entities.tutorials = new Map(ws.tutorials);
    if (ws.asteroids) {
      this.entities.asteroids = ws.asteroids instanceof Map ? new Map(ws.asteroids) : new Map(Object.entries(ws.asteroids));
    }
    if (ws.biomes) {
      this.entities.biomes = ws.biomes instanceof Map ? new Map(ws.biomes) : new Map(Object.entries(ws.biomes));
    }
    if (ws.generatorSettings !== undefined) this.entities.generatorSettings = ws.generatorSettings;
    if (ws.soundFiles) {
      this.entities.soundFiles = ws.soundFiles instanceof Map ? new Map(ws.soundFiles) : new Map(Object.entries(ws.soundFiles));
    }
    if (ws.blockTextures) {
      this.entities.blockTextures = new Map(ws.blockTextures);
    }
    if (ws.emissionTextures) {
      this.entities.emissionTextures = new Map(ws.emissionTextures);
    }
    if (ws.rawFiles || ws.extraFiles) {
      const rf = ws.rawFiles ?? ws.extraFiles;
      this.entities.rawFiles = rf instanceof Map ? new Map(rf) : new Map(Object.entries(rf!));
    }

    this.captureEntityBaselines();
    this.notify('workspace');
    this.dirty = false;
  }

  getAtlas(): WorkspaceAtlas {
    if (!this.cachedAtlas) {
      this.cachedAtlas = buildWorkspaceAtlas(this.workspace);
    }
    return this.cachedAtlas!;
  }

  loadDemoMechWorks(): void {
    this.replaceWorkspace(createMechWorksDemoWorkspace(), null);
  }

  loadBlankMod(targetVersion: SpaceboxVersionId = DEFAULT_VERSION_ID): void {
    this.replaceWorkspace(createBlankWorkspace(undefined, targetVersion), null);
  }

  /** Switches the active workspace's target Spacebox schema version profile and updates config.json MinBaseVersion when applicable. */
  setTargetVersion(versionId: SpaceboxVersionId): void {
    this.targetVersion = versionId;
    this.workspace.targetVersion = versionId;
    this.versionNotice = null;
    if (!this.workspace.config || typeof this.workspace.config !== 'object') {
      this.workspace.config = {};
    }
    const cfg = this.workspace.config as Record<string, unknown>;
    const ext = String(cfg.Extends ?? this.workspace.extendsMod ?? '').trim().toLowerCase();
    if (ext && ext !== 'empty') {
      cfg.MinBaseVersion = versionId === '0.1.6' ? '0.1.6' : '0.1.5';
    }
    this.markDirty('config.json', 'meta');
    this.emitSessions();
  }

  /** Builds a plain validation snapshot of the active workspace and validates it against `this.targetVersion`. */
  getValidationInput(): WorkspaceValidationInput {
    const ws = this.workspace;
    const cfg: Record<string, unknown> = {
      ...(ws.config && typeof ws.config === 'object' ? ws.config : {}),
      ...(ws.modId ? { ModId: ws.modId } : {}),
      ...(ws.modName ? { ModName: ws.modName } : {}),
      ...(ws.version ? { Version: ws.version } : {}),
      ...(ws.extendsMod ? { Extends: ws.extendsMod } : {}),
    };
    const blocks = ws.projects.map((p) => {
      const m = p.meta;
      const raw: Record<string, unknown> = {
        ...(m.rawBlockJson && typeof m.rawBlockJson === 'object' ? m.rawBlockJson : {}),
        ID: m.blockId,
        Name: m.name,
        Type: m.rawType ?? m.type,
        ...(m.door ? { Door: m.door } : {}),
      };
      return { id: m.blockId, raw };
    });
    const items = Array.from(this.entities.items.entries()).map(([id, raw]) => ({
      id,
      raw: raw as unknown as Record<string, unknown>,
    }));
    const projectiles = Array.from(this.entities.projectiles.entries()).map(([id, raw]) => ({
      id,
      raw: raw as unknown as Record<string, unknown>,
    }));
    const mobs = Array.from(this.entities.mobs.entries()).map(([id, raw]) => ({
      id,
      raw: raw as unknown as Record<string, unknown>,
    }));
    return { config: cfg, blocks, items, projectiles, mobs };
  }

  validateActiveWorkspace(): WorkspaceValidationResult {
    return validateWorkspaceForVersion(this.getValidationInput(), this.targetVersion);
  }

  loadGameSetContext(entities: GameSetEntities): void {
    this.entities = entities;
    this.captureEntityBaselines();
    this.notify('workspace');
    this.dirty = false;
  }

  // --- Sound playback ---

  private sfx: HTMLAudioElement | null = null;
  private sfxUrls = new Map<string, string>();

  /** Bytes of a sound by exact path or by file-name stem (case-insensitive), e.g. "placeMetal" -> Sounds/.../placeMetal.ogg. */
  findSoundBytes(key: string): { bytes: Uint8Array; mime: string } | undefined {
    const clean = key.trim().replace(/\\/g, '/');
    if (!clean) return undefined;
    const stem = (v: string) => (v.split('/').pop() ?? v).replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase();
    const want = stem(clean);
    let hit: [string, Uint8Array] | undefined;
    for (const [path, bytes] of this.entities.soundFiles) {
      if (path === clean || path.toLowerCase().endsWith(`/${clean.toLowerCase()}`)) { hit = [path, bytes]; break; }
      if (!hit && stem(path) === want) hit = [path, bytes];
    }
    if (!hit || hit[1].byteLength === 0) return undefined;
    const mime = /\.wav$/i.test(hit[0]) ? 'audio/wav' : /\.mp3$/i.test(hit[0]) ? 'audio/mpeg' : 'audio/ogg';
    return { bytes: hit[1], mime };
  }

  /**
   * Plays a sound key (a path or a bare name). Looks in the loaded GameSet first; with the dev server it also finds
   * sounds that belong to the base set (for example Empty's placeMetal). Returns false when nothing was found.
   */
  async playSoundKey(key: string, volume = 0.8): Promise<boolean> {
    if (typeof Audio === 'undefined') return false;
    let url = this.sfxUrls.get(key);
    if (!url) {
      const local = this.findSoundBytes(key);
      if (local) {
        url = URL.createObjectURL(new Blob([local.bytes as BlobPart], { type: local.mime }));
      } else if (typeof location !== 'undefined' && typeof fetch !== 'undefined') {
        try {
          const res = await fetch(`/__dev/sound?key=${encodeURIComponent(key)}`);
          if (res.ok) url = URL.createObjectURL(await res.blob());
        } catch { /* no dev server */ }
      }
      if (!url) return false;
      this.sfxUrls.set(key, url);
    }
    try {
      this.sfx?.pause();
      this.sfx = new Audio(url);
      this.sfx.volume = volume;
      await this.sfx.play();
      return true;
    } catch {
      return false;
    }
  }

  // --- Unified file access ---

  private generatedFilesCache: Record<string, Uint8Array> | null = null;

  /** Files the workspace would write (block JSON/PNG/OBJ, config, ...); built lazily and dropped on any change. */
  getGeneratedFiles(): Record<string, Uint8Array> {
    if (!this.generatedFilesCache) {
      try {
        this.syncEntitiesToWorkspace();
        this.generatedFilesCache = buildWorkspaceFiles(this.workspace);
      } catch {
        this.generatedFilesCache = {};
      }
    }
    return this.generatedFilesCache;
  }

  /**
   * Bytes of any file path the UI can list: raw files, sounds, mob assets, item sprites, block textures, and the
   * files generated from the workspace. Falls back to a case-insensitive file-name match among generated files.
   */
  getFileBytes(path: string): Uint8Array | undefined {
    const norm = path.replace(/\\/g, '/').replace(/^\/+/, '');
    const e = this.entities;
    const direct = e.rawFiles.get(norm) ?? e.soundFiles.get(norm) ?? e.mobAssets.get(norm);
    if (direct && direct.byteLength > 0) return direct;
    const stem = (norm.split('/').pop() ?? '').replace(/\.png$/i, '');
    if (/\.png$/i.test(norm)) {
      const inEm = /(^|\/)Emissions\//i.test(norm);
      const bank = inEm ? e.emissionTextures : null;
      const b = (bank ? findTextureBytes(bank, stem) : null) ?? (norm.startsWith('Items/') ? findTextureBytes(e.itemSprites, stem) : null) ?? findTextureBytes(e.blockTextures, stem);
      if (b && b.byteLength > 0) return b;
    }
    const gen = this.getGeneratedFiles();
    const g = gen[norm];
    if (g) return g;
    const base = (norm.split('/').pop() ?? '').toLowerCase();
    for (const [k, v] of Object.entries(gen)) if (k.toLowerCase().split('/').pop() === base) return v;
    return direct;
  }

  // --- Icons (item sprites and block thumbnails) ---

  private iconCache = new Map<string, string>();

  /** Short, cached blob URL for PNG bytes (falls back to a data URL where object URLs are unavailable). */
  private bytesToDataUrl(bytes: Uint8Array): string {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
      try { return URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' })); } catch { /* fall through */ }
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:image/png;base64,${btoa(bin)}`;
  }

  private clearIconCache(): void {
    // Revoke a little later: images of the previous workspace may still be loading from these URLs.
    const stale = Array.from(this.iconCache.values()).filter((u) => u.startsWith('blob:'));
    if (stale.length) {
      setTimeout(() => { for (const url of stale) { try { URL.revokeObjectURL(url); } catch { /* ignore */ } } }, 4000);
    }
    this.iconCache.clear();
  }

  /** Invalidates cached thumbnail/sprite URLs for `id`, or clears all cached icon URLs when omitted. */
  public invalidateIcon(id?: string): void {
    if (!id) {
      this.clearIconCache();
      return;
    }
    const stale: string[] = [];
    for (const prefix of ['i:', 'b:', 't:']) {
      const k = `${prefix}${id}`;
      const u = this.iconCache.get(k);
      if (u && u.startsWith('blob:')) stale.push(u);
      this.iconCache.delete(k);
    }
    if (stale.length) {
      setTimeout(() => { for (const url of stale) { try { URL.revokeObjectURL(url); } catch { /* ignore */ } } }, 4000);
    }
  }

  /**
   * Sprite PNG bytes of an item (or item id), looked up case-insensitively by: its `Sprite` name, its ID, the PNG
   * that sits beside its JSON, then `picture_*` ids in the Pictures folder.
   */
  getItemSpriteBytes(itemOrId: ItemJSON | string): Uint8Array | undefined {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.ID;
    const item = typeof itemOrId === 'string' ? this.entities.items.get(itemOrId) : itemOrId;
    const sprites = this.entities.itemSprites;
    const names: string[] = [];
    if (typeof item?.Sprite === 'string' && item.Sprite) names.push(item.Sprite);
    names.push(id);
    const folder = this.entities.itemSpriteByItem[id];
    if (folder) names.push(folder);
    if (id.startsWith('picture_')) names.push(`Pictures/${id.slice('picture_'.length)}`);
    for (const n of names) {
      const hit = sprites.get(n) ?? findTextureBytes(sprites, n);
      if (hit && hit.byteLength > 0) return hit;
    }
    return undefined;
  }

  /** Emission (glow) mask bytes for an item, resolved with the same names as its sprite. */
  getItemEmissionBytes(itemOrId: ItemJSON | string): Uint8Array | undefined {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.ID;
    const item = typeof itemOrId === 'string' ? this.entities.items.get(itemOrId) : itemOrId;
    for (const n of [item?.Sprite, id, this.entities.itemSpriteByItem[id]]) {
      if (!n) continue;
      const hit = findTextureBytes(this.entities.emissionTextures, String(n));
      if (hit) return hit;
    }
    return undefined;
  }

  /** Cached blob URL of the item's sprite PNG (resolved by getItemSpriteBytes), or '' when none is loaded. */
  getItemSpriteUrl(itemId: string): string {
    const key = `i:${itemId}`;
    const hit = this.iconCache.get(key);
    if (hit !== undefined) return hit;
    const bytes = this.getItemSpriteBytes(itemId);
    const url = bytes ? this.bytesToDataUrl(bytes) : '';
    this.iconCache.set(key, url);
    return url;
  }

  /** Data URL of a block texture PNG by name (used for autocomplete thumbnails), or ''. */
  getBlockTextureUrl(name: string): string {
    const key = `t:${name}`;
    const hit = this.iconCache.get(key);
    if (hit !== undefined) return hit;
    const bytes = findTextureBytes(this.entities.blockTextures, name);
    const url = bytes ? this.bytesToDataUrl(bytes) : '';
    this.iconCache.set(key, url);
    return url;
  }

  /** Isometric thumbnail (data URL) of a block, or '' when it cannot be rendered (no WebGL, unknown id). */
  getBlockThumbUrl(blockId: string): string {
    const key = `b:${blockId}`;
    const hit = this.iconCache.get(key);
    if (hit) return hit;
    const proj = this.workspace.projects.find((p) => p.meta.blockId === blockId);
    if (!proj) return '';
    blockThumbCache.setTextureBank(this.entities.blockTextures, this.entities.emissionTextures);
    let url = '';
    try { url = blockThumbCache.renderProjectThumb(proj); } catch { url = ''; }
    if (url.startsWith('data:image/png;base64,')) {
      // Canvas data URLs are long inline strings; a blob URL keeps repeated list markup small and decodes once.
      try {
        const bin = atob(url.slice('data:image/png;base64,'.length));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        url = this.bytesToDataUrl(bytes);
      } catch { /* keep the data URL */ }
    }
    if (url) this.iconCache.set(key, url);
    return url;
  }

  /** Icon for any item or block id: its sprite when it has one, otherwise the block thumbnail. */
  getIconUrl(id: string): string {
    return this.getItemSpriteUrl(id) || this.getBlockThumbUrl(id);
  }

  // --- Available Entity Catalogs for Pickers ---

  getAvailableBlocks(): { id: string; name: string; category?: string; iconUrl?: string }[] {
    return this.workspace.projects.map((p) => ({
      id: p.meta.blockId,
      name: p.meta.name || p.meta.blockId,
      category: p.meta.category || 'Custom',
      iconUrl: this.getBlockThumbUrl(p.meta.blockId),
    }));
  }

  getAvailableItems(): { id: string; name: string; category?: string; sprite?: Uint8Array; iconUrl?: string }[] {
    const list: { id: string; name: string; category?: string; sprite?: Uint8Array; iconUrl?: string }[] = [];
    for (const [id, item] of this.entities.items) {
      list.push({
        id,
        name: item.Name || id,
        category: item.Category,
        sprite: this.getItemSpriteBytes(id),
        iconUrl: this.getItemSpriteUrl(id),
      });
    }
    return list;
  }

  getAvailableProjectiles(): { id: string; name: string; color?: string }[] {
    const list: { id: string; name: string; color?: string }[] = [];
    for (const [id, proj] of this.entities.projectiles) {
      const c = proj.Color ? `rgb(${proj.Color.r}, ${proj.Color.g}, ${proj.Color.b})` : undefined;
      list.push({ id, name: id, color: c });
    }
    return list;
  }

  getAvailableSounds(): string[] {
    return Array.from(this.entities.soundFiles.keys()).sort();
  }

  getAvailableLootTables(): string[] {
    return Array.from(this.entities.lootTables.keys()).sort();
  }

  getAvailableTutorials(): string[] {
    return Array.from(this.entities.tutorials.keys()).sort();
  }

  // --- File I/O Operations ---

  // --- Recovery snapshots (autosave) ---

  readonly autosaves = new AutosaveStorage();
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Epoch ms of the last written snapshot (0 = none this session). */
  lastAutosaveAt = 0;
  private autosaveListeners = new Set<(meta: AutosaveMeta) => void>();

  onAutosave(fn: (meta: AutosaveMeta) => void): () => void {
    this.autosaveListeners.add(fn);
    return () => this.autosaveListeners.delete(fn);
  }

  /** Debounced: a snapshot is written {@link AUTOSAVE_DELAY_MS} after the last edit (browser only). */
  scheduleAutosave(): void {
    if (!AutosaveStorage.available() || !isAutosaveEnabled()) return;
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.autosaveTimer = null;
      void this.trackAsync(this.autosaveNow(), 'autosave');
    }, AUTOSAVE_DELAY_MS);
  }

  /** The current session as a serialized recovery snapshot. */
  snapshotText(now = Date.now()): { meta: AutosaveMeta; text: string } {
    this.syncEntitiesToWorkspace();
    const meta = autosaveMeta(this.workspace, this.getDirtyFiles(), now);
    return { meta, text: serializeAutosaveSnapshot({ meta, workspace: this.workspace, entities: this.entities }) };
  }

  async autosaveNow(): Promise<AutosaveMeta | null> {
    try {
      const { meta, text } = this.snapshotText();
      await this.autosaves.put(meta, text);
      this.lastAutosaveAt = meta.at;
      for (const fn of this.autosaveListeners) fn(meta);
      return meta;
    } catch (e) {
      console.warn('Autosave failed', e);
      return null;
    }
  }

  /**
   * Loads a snapshot back: its workspace and JSON entities replace the session; binary assets (sounds, textures,
   * sprites, extra files) are kept from what is loaded now. The restored session counts as unsaved.
   */
  restoreSnapshotText(text: string): AutosaveMeta {
    const snap = deserializeAutosaveSnapshot(text);
    const cur = this.workspace as unknown as Record<string, unknown>;
    const ws = snap.workspace as unknown as Record<string, unknown>;
    for (const k of AUTOSAVE_SKIP_WORKSPACE_KEYS) if (ws[k] === undefined && cur[k] !== undefined) ws[k] = cur[k];
    const keepBinary: Record<string, unknown> = {};
    for (const k of AUTOSAVE_SKIP_ENTITY_KEYS) keepBinary[k] = (this.entities as unknown as Record<string, unknown>)[k];
    this.replaceWorkspace(snap.workspace, this.dirHandle);
    const ent = this.entities as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(snap.entities)) if (v !== undefined) ent[k] = v;
    for (const [k, v] of Object.entries(keepBinary)) if (v !== undefined && (!(ent[k] instanceof Map) || (ent[k] as Map<unknown, unknown>).size === 0)) ent[k] = v;
    this.captureEntityBaselines();
    for (const f of snap.meta.dirtyFiles ?? []) this.dirtyFiles.add(f);
    this.dirty = true;
    this.notify('workspace');
    this.dirty = true;
    return snap.meta;
  }

  async restoreAutosave(id: string): Promise<AutosaveMeta | null> {
    const text = await this.autosaves.get(id);
    return text ? this.restoreSnapshotText(text) : null;
  }

  /** A Spacebox Extension .zip of a snapshot (assets from the loaded GameSet). */
  async autosaveZip(id: string): Promise<{ name: string; bytes: Uint8Array } | null> {
    const text = await this.autosaves.get(id);
    if (!text) return null;
    const snap = deserializeAutosaveSnapshot(text);
    const cur = this.workspace as unknown as Record<string, unknown>;
    const ws = snap.workspace as unknown as Record<string, unknown>;
    for (const k of AUTOSAVE_SKIP_WORKSPACE_KEYS) if (ws[k] === undefined && cur[k] !== undefined) ws[k] = cur[k];
    const slug = (snap.meta.modName || 'mod').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
    return { name: `${slug}_recovered_${new Date(snap.meta.at).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.zip`, bytes: buildWorkspaceZip(snap.workspace) };
  }

  /** Builds the workspace file manifest entries after synchronizing all live GameSet entities. */
  getWorkspaceFileEntries(): WorkspaceFileEntry[] {
    this.syncEntitiesToWorkspace();
    return buildWorkspaceFileEntries(this.workspace);
  }

  /** Synchronizes live GameSet entities onto `base` (defaults to `this.workspace`) and returns a shallow snapshot. */
  syncWorkspaceSnapshot(base: StudioWorkspace = this.workspace): StudioWorkspace {
    const target = base === this.workspace ? this.workspace : { ...base };
    target.player = this.entities.player;
    target.gameModes = this.entities.gameModes;
    target.items = this.entities.items;
    target.itemOrder = this.entities.itemOrder;
    target.itemSprites = this.entities.itemSprites;
    target.itemSpriteByItem = { ...this.entities.itemSpriteByItem };
    target.projectiles = this.entities.projectiles;
    target.mobs = this.entities.mobs;
    target.mobAssets = this.entities.mobAssets;
    target.blueprints = this.entities.blueprints;
    target.machineRecipes = this.entities.machineRecipes;
    target.categories = this.entities.categories;
    target.craftingCategories = this.entities.categories;
    target.disassemblyConfig = this.entities.disassemblyConfig;
    target.disassemblyItems = this.entities.disassemblyItems;
    target.lootTables = this.entities.lootTables;
    target.tutorials = this.entities.tutorials;
    target.asteroids = this.entities.asteroids;
    target.biomes = this.entities.biomes;
    target.generatorSettings = this.entities.generatorSettings;
    target.soundFiles = this.entities.soundFiles;
    target.blockTextures = this.entities.blockTextures;
    target.emissionTextures = this.entities.emissionTextures;
    const mergedRaw = new Map(this.entities.rawFiles);
    if (
      this.entities.packConfig &&
      (this.entities.packOverrides.size > 0 || this.dirtyFiles.has('pack.json') || mergedRaw.has('pack.json'))
    ) {
      mergedRaw.set('pack.json', new TextEncoder().encode(JSON.stringify(this.entities.packConfig, null, 2)));
    }
    for (const [relPath, bytes] of this.entities.packOverrides) {
      mergedRaw.set(relPath, bytes);
    }
    target.rawFiles = mergedRaw;
    target.extraFiles = mergedRaw;
    return { ...target };
  }

  private syncEntitiesToWorkspace(): void {
    this.syncWorkspaceSnapshot(this.workspace);
  }

  async openFromFileList(list: FileList): Promise<string> {
    const entries: { rel: string; file: File }[] = [];
    for (const f of Array.from(list)) {
      const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name)
        .replace(/\\/g, '/')
        .replace(/^\/+/, '');
      entries.push({ rel, file: f });
    }
    // Strip common top-level directory prefix cleanly
    let commonPrefix = '';
    if (entries.length > 0) {
      const firstSlash = entries[0]!.rel.indexOf('/');
      if (firstSlash > 0) {
        const candidate = entries[0]!.rel.slice(0, firstSlash + 1);
        if (entries.every((e) => e.rel.startsWith(candidate))) {
          commonPrefix = candidate;
        }
      }
    }
    const raw: Record<string, Uint8Array> = {};
    for (const { rel, file } of entries) {
      const trimmed = commonPrefix ? rel.slice(commonPrefix.length) : rel;
      if (/\.(json|obj|png|jpe?g|ogg|wav|mp3|sbs|bin|txt|md)$/i.test(trimmed)) {
        raw[trimmed] = new Uint8Array(await file.arrayBuffer());
      }
    }
    const ws = importWorkspaceFromFiles(raw);
    this.replaceWorkspace(ws, null);
    await this.hydrateInstallResources();
    return `Opened "${ws.modName}" (${ws.projects.length} blocks)`;
  }

  async openFromFileSource(src: {
    list(): string[] | Promise<string[]>;
    read(path: string): Uint8Array | ArrayBuffer | Promise<Uint8Array | ArrayBuffer>;
  }): Promise<StudioWorkspace> {
    const paths = await src.list();
    const normPaths = paths.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, ''));
    let commonPrefix = '';
    if (normPaths.length > 0) {
      const firstSlash = normPaths[0]!.indexOf('/');
      if (firstSlash > 0) {
        const candidate = normPaths[0]!.slice(0, firstSlash + 1);
        if (normPaths.every((p) => p.startsWith(candidate))) {
          commonPrefix = candidate;
        }
      }
    }
    const raw: Record<string, Uint8Array> = {};
    await Promise.all(
      paths.map(async (origPath, idx) => {
        const norm = normPaths[idx]!;
        const trimmed = commonPrefix ? norm.slice(commonPrefix.length) : norm;
        if (/\.(json|obj|png|jpe?g|ogg|wav|mp3|sbs|bin|txt|md)$/i.test(trimmed)) {
          try {
            const buf = await src.read(origPath);
            raw[trimmed] = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
          } catch {}
        }
      }),
    );
    const ws = importWorkspaceFromFiles(raw);
    this.replaceWorkspace(ws, null);
    await this.hydrateInstallResources();
    return ws;
  }

  /**
   * Mob models/textures and the field-help file live in the game install's Resources folder, outside a GameSet
   * folder. Restores any previously linked Resources/ assets from browser IndexedDB (works on hosted sites like
   * Cloudflare Pages / GitHub Pages), and in local dev server mode also falls back to `/__dev/file`.
   */
  async hydrateInstallResources(): Promise<void> {
    // Persist any sibling Resources/ assets discovered when opening the Spacebox root folder.
    const toPersist = new Map<string, Uint8Array>();
    for (const [k, v] of this.entities.mobAssets.entries()) {
      if (/^Resources\//i.test(k) && v.byteLength > 0) toPersist.set(k, v);
    }
    if (toPersist.size > 0) {
      void saveCachedInstallResources(toPersist);
    }

    let changed = false;

    // 1. Hydrate from persistent browser IndexedDB cache (populated when user links Spacebox/Resources once).
    try {
      const cached = await loadCachedInstallResources();
      for (const [k, bytes] of cached.entries()) {
        if (k.toLowerCase().endsWith('field-help.json')) {
          if (this.fieldSchema.fields('BlockJSON').length < 40) {
            this.fieldSchema.load(parseFieldHelpFile(new TextDecoder().decode(bytes)));
            changed = true;
          }
        } else if (!this.entities.mobAssets.has(k)) {
          this.entities.mobAssets.set(k, bytes);
          changed = true;
        }
      }
    } catch {
      /* ignore IndexedDB errors */
    }

    // 2. Local Vite dev server fallback (`/__dev/file` only exists in dev mode).
    if (import.meta.env?.DEV && typeof fetch !== 'undefined' && typeof location !== 'undefined') {
      const need: string[] = [];
      for (const m of this.entities.mobs.values()) {
        for (const ref of [m.Model, m.Texture]) {
          if (typeof ref !== 'string') continue;
          const norm = ref.replace(/\\/g, '/');
          if (/^Resources\//i.test(norm) && !resolveMobAsset(this.entities.mobAssets, ref)) need.push(norm);
        }
      }
      const wantHelp = this.fieldSchema.fields('BlockJSON').length < 40;
      if (wantHelp) need.push('Resources/Editor/field-help.json');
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
        await Promise.all(existingNeed.map(async (p) => {
          try {
            const res = await fetch(`/__dev/file?p=${encodeURIComponent(p)}`);
            if (!res.ok) return;
            // SPA hosts (e.g. Cloudflare Pages) return 200 OK with text/html (index.html) for unknown paths; never treat HTML as an asset.
            const ctype = (res.headers.get('content-type') ?? '').toLowerCase();
            if (ctype.includes('text/html')) return;
            const bytes = new Uint8Array(await res.arrayBuffer());
            if (bytes.length === 0) return;
            if (p.toLowerCase().endsWith('.png') && !(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)) {
              return;
            }
            if (p.endsWith('field-help.json')) {
              this.fieldSchema.load(parseFieldHelpFile(new TextDecoder().decode(bytes)));
            } else {
              if (p.toLowerCase().endsWith('.obj') && /^\s*<(!doctype|html)/i.test(new TextDecoder().decode(bytes.slice(0, 64)))) {
                return;
              }
              this.entities.mobAssets.set(p, bytes);
            }
            changed = true;
          } catch { /* dev server not available or file missing: previews fall back */ }
        }));
      }
    }

    if (changed) this.notify('mob');
  }

  /**
   * Lets a hosted web user pick their Spacebox `Resources` (or install root) folder once, caches mob `.obj`
   * models, `.png` textures, and `field-help.json` in IndexedDB, and immediately updates live mob previews.
   */
  async linkInstallResourcesFolder(): Promise<string> {
    const collected = new Map<string, Uint8Array>();

    const ingest = (rawPath: string, bytes: Uint8Array): void => {
      if (!bytes || bytes.byteLength === 0) return;
      const key = normalizeInstallResourcePath(rawPath);
      if (!key) return;
      if (key.toLowerCase().endsWith('.png') && !(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)) return;
      collected.set(key, bytes);
    };

    const picker = (window as unknown as { showDirectoryPicker?: (opts?: { mode?: string }) => Promise<ReadableDirectoryHandle> }).showDirectoryPicker;
    if (picker) {
      const dir = await picker({ mode: 'read' });
      const walk = async (cur: ReadableDirectoryHandle, prefix: string, depth: number): Promise<void> => {
        if (depth > 6) return;
        for await (const [name, entry] of cur.entries()) {
          const rel = prefix ? `${prefix}/${name}` : name;
          if ('entries' in entry) {
            // Skip huge unrelated folders like Mods/ or Saves/ if user selected the Spacebox install root
            const lower = name.toLowerCase();
            if (depth === 0 && (lower === 'saves' || lower === 'mods' || lower === 'screenshots' || lower === 'logs')) continue;
            await walk(entry, rel, depth + 1);
          } else if (/\.(obj|png|json)$/i.test(name)) {
            if (!normalizeInstallResourcePath(rel)) continue;
            const file = await entry.getFile();
            ingest(rel, new Uint8Array(await file.arrayBuffer()));
          }
        }
      };
      await walk(dir, dir.name, 0);
    } else {
      // Fallback for browsers without File System Access API
      const files = await new Promise<File[]>((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.setAttribute('webkitdirectory', '');
        inp.multiple = true;
        inp.onchange = () => resolve(Array.from(inp.files ?? []));
        inp.click();
      });
      for (const f of files) {
        const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
        if (!normalizeInstallResourcePath(rel)) continue;
        ingest(rel, new Uint8Array(await f.arrayBuffer()));
      }
    }

    if (collected.size === 0) {
      return 'No Spacebox Resources mob models (.obj) or textures (.png) found in the selected folder.';
    }

    await saveCachedInstallResources(collected);
    for (const [k, bytes] of collected.entries()) {
      if (k.toLowerCase().endsWith('field-help.json')) {
        this.fieldSchema.load(parseFieldHelpFile(new TextDecoder().decode(bytes)));
      } else {
        this.entities.mobAssets.set(k, bytes);
      }
    }
    this.notify('mob');
    return `Linked ${collected.size} Spacebox resource file(s) and cached locally for future sessions.`;
  }

  /** Loads picked `.obj` and/or `.png` files for a mob and caches `Resources/...` entries locally in IndexedDB. */
  async loadMobAssetFiles(files: FileList | File[], mob?: MobJSON | null): Promise<string> {
    const arr = Array.from(files);
    if (arr.length === 0) return 'No files selected.';
    const toCache = new Map<string, Uint8Array>();
    let loaded = 0;

    for (const f of arr) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (bytes.byteLength === 0) continue;
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.obj')) {
        const targetKey = (mob?.Model && mob.Model.trim()) ? mob.Model.replace(/\\/g, '/') : `Resources/Models/Mobs/${f.name}`;
        this.entities.mobAssets.set(targetKey, bytes);
        if (/^Resources\//i.test(targetKey)) toCache.set(targetKey, bytes);
        loaded++;
      } else if (lower.endsWith('.png')) {
        const targetKey = (mob?.Texture && mob.Texture.trim()) ? mob.Texture.replace(/\\/g, '/') : `Resources/Textures/Mobs/${f.name}`;
        this.entities.mobAssets.set(targetKey, bytes);
        if (/^Resources\//i.test(targetKey)) toCache.set(targetKey, bytes);
        loaded++;
      }
    }

    if (toCache.size > 0) await saveCachedInstallResources(toCache);
    if (loaded > 0) this.notify('mob');
    return loaded > 0 ? `Loaded ${loaded} mob asset file(s).` : 'Select .obj model and/or .png texture files.';
  }

  async openWithDirectoryPicker(): Promise<string> {
    const picker = (window as unknown as { showDirectoryPicker?: (opts?: { mode?: string }) => Promise<ReadableDirectoryHandle> }).showDirectoryPicker;
    if (!picker) throw new Error('DIRECT_PICKER_UNAVAILABLE');
    const dir = await picker({ mode: 'readwrite' });
    const raw: Record<string, Uint8Array> = {};
    const walk = async (cur: ReadableDirectoryHandle, prefix: string): Promise<void> => {
      for await (const [name, entry] of cur.entries()) {
        const rel = prefix ? `${prefix}/${name}` : name;
        if ('entries' in entry) {
          await walk(entry, rel);
        } else if (/\.(json|obj|png|jpe?g|ogg|wav|mp3|sbs|bin|txt|md)$/i.test(name)) {
          const file = await entry.getFile();
          raw[rel] = new Uint8Array(await file.arrayBuffer());
        }
      }
    };
    await walk(dir, '');
    const ws = importWorkspaceFromFiles(raw);
    this.replaceWorkspace(ws, dir);
    await this.hydrateInstallResources();
    return `Opened folder "${dir.name}" (${ws.projects.length} blocks, direct save enabled)`;
  }

  async saveToDirectory(): Promise<string> {
    let target = this.dirHandle;
    if (!target) {
      const picker = (window as unknown as { showDirectoryPicker?: (opts?: { mode?: string }) => Promise<ReadableDirectoryHandle> }).showDirectoryPicker;
      if (!picker) throw new Error('Folder save requires Chrome/Edge; use Export .zip instead.');
      target = await picker({ mode: 'readwrite' });
      this.dirHandle = target;
    }
    this.syncEntitiesToWorkspace();
    const files = buildWorkspaceFiles(this.workspace);
    const count = await writeWorkspaceFilesToDirectory(target, files);
    this.dirty = false;
    this.notify('saved');
    return `Saved ${count} files directly to "${target.name}"`;
  }

  exportZip(): string {
    this.syncEntitiesToWorkspace();
    const zip = buildWorkspaceZip(this.workspace);
    const slug = this.workspace.modName.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() || this.workspace.modId;
    downloadBytesBlob(zip, 'application/zip', `${slug}_spacebox_mod.zip`);
    this.dirty = false;
    this.notify('saved');
    return `Exported "${this.workspace.modName}" (${this.workspace.projects.length} blocks)`;
  }
}
