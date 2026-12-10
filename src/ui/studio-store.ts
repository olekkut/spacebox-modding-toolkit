// Unified shared project state across the Spacebox Studio workspaces
// (1. Mod Hub & GameSet, 2. 3D Model & Paint, 3. Ship & Blueprints).
// Barrel & reactive coordinator facade over cohesive modules in src/ui/store/*.

import { createPresetProject, type StudioProject, type TextureLayer } from '../core/model-studio';
import {
  buildWorkspaceAtlas, createBlankWorkspace, createMechWorksDemoWorkspace,
  type DirectoryWritable, type StudioWorkspace, type WorkspaceAtlas, type WorkspaceFileEntry,
} from '../core/studio-workspace';
import type { AutosaveMeta } from '../core/autosave';
import { createFieldSchemaRegistry } from '../core/spacebox-help';
import type { FieldSchemaRegistry } from '../core/field-schema';
import type { ItemJSON } from '../core/items';
import type { MobJSON } from '../core/mobs';
import type { PackConfig } from '../core/texture-pack';
import { DEFAULT_VERSION_ID, LATEST_VERSION_ID, type SpaceboxVersionId } from '../schema/versions';
import type { MigrationChange, MigrationPreview, MigrationResult } from '../schema/migrator';
import {
  validateWorkspaceForVersion, type WorkspaceValidationInput, type WorkspaceValidationResult,
} from '../schema/validator';
import {
  AutosaveStorage, autosaveNowOnHost, autosaveZipOnHost, cloneProjectSnapshot, cloneStudioProject,
  createEmptyGameSetEntities, downloadBytesBlob, isAutosaveEnabled, restoreAutosaveOnHost,
  restoreSnapshotTextOnHost, scheduleAutosaveOnHost, setAutosaveEnabled, snapshotTextOnHost,
  syncWorkspaceSnapshotOnHost, type DirectoryPickerEntry, type EntityHistoryEntry,
  type GameSetEntities, type ProjectSnapshot, type ReadableDirectoryHandle, type StoreListener,
  type StudioChangeDetail, type StudioChangeKind, type StudioSessionTab, type WorkspaceSnapshot,
  type WorkspaceTabId,
} from './store/store-types-and-autosave';
import {
  addProjectOnHost, applyActiveMigrationOnHost, buildValidationInputOnHost, clearIconCacheOnHost,
  closeSessionTabOnHost, createNewSessionTabOnHost, deleteBlockOnHost, getAvailableBlocksOnHost,
  getAvailableItemsOnHost, getAvailableProjectilesOnHost, getBlockTextureUrlOnHost,
  getBlockThumbUrlOnHost, getItemSpriteUrlOnHost, getSessionTabs, getSessionTitle,
  invalidateIconOnHost, isSessionDirty, previewActiveMigrationOnHost, replaceWorkspaceOnHost,
  selectBlockOnHost, setTargetVersionOnHost, switchSessionTabOnHost,
} from './store/session-tabs';
import {
  buildHistoryTimeline, canRedoOnHost, canUndoOnHost, deleteLanguageFileOnHost,
  deletePresetOnHost, deleteStructureOnHost, historyForCurrentBlock, populateEntityBaselines,
  pushBlockUndo, pushEntityChangeOnHost, pushWorkspaceUndoOnHost, redoEntityOnHost, redoOnHost, renameItemOnHost,
  renameProjectBlockIdOnHost, setLanguageFileOnHost, setPresetOnHost, setShipPhysicsOnHost,
  setStructureOnHost, undoEntityOnHost, undoOnHost, updatePackConfigOnHost,
} from './store/undo-history';
import {
  deleteRawFileOnHost, exportZipAsyncOnHost, exportZipOnHost, findSoundBytesOnHost,
  getAvailableResourceSoundsOnHost, getFileBytesOnHost, getGeneratedFilesOnHost,
  getInstallResourceBytesOnHost, getItemEmissionBytesOnHost, getItemSpriteBytesOnHost,
  getWorkspaceFileEntriesOnHost, hydrateInstallResourcesOnHost, linkInstallResourcesFolderOnHost,
  listInstallResourcesOnHost, loadMobAssetFilesOnHost, loadOnlineResourcesPackOnHost,
  openFromFileListOnHost, openFromFileSourceOnHost, openWithDirectoryPickerOnHost,
  playSoundKeyOnHost, removePackOverrideOnHost, saveToDirectoryOnHost, setPackOverrideOnHost,
  setRawFileOnHost, setSoundFileOnHost,
} from './store/workspace-io';

export {
  AutosaveStorage, cloneProjectSnapshot, cloneStudioProject, createEmptyGameSetEntities,
  downloadBytesBlob, isAutosaveEnabled, setAutosaveEnabled,
  type DirectoryPickerEntry, type EntityHistoryEntry, type GameSetEntities, type MigrationChange,
  type MigrationPreview, type MigrationResult, type ProjectSnapshot, type ReadableDirectoryHandle,
  type StoreListener, type StudioChangeDetail, type StudioChangeKind, type StudioSessionTab,
  type WorkspaceSnapshot, type WorkspaceTabId,
};

export class StudioStore {
  workspace: StudioWorkspace = createMechWorksDemoWorkspace();
  targetVersion: SpaceboxVersionId = DEFAULT_VERSION_ID;
  versionNotice: string | null = null;
  /** Optional hook wired by the app shell to reload the online Spacebox Default GameSet when targetVersion switches on an untouched remote Default session. */
  onSwitchRemoteDefaultVersion?: (versionId: SpaceboxVersionId) => void;
  activeBlockIndex = 0;
  selectedPartId: string | null = this.workspace.projects[0]?.elements[0]?.id ?? null;
  activeLayer: TextureLayer = 'on';
  dirHandle: DirectoryWritable | null = null;
  cachedAtlas: WorkspaceAtlas | null = null;
  undoMap = new Map<string, { undo: ProjectSnapshot[]; redo: ProjectSnapshot[] }>();
  /** @internal */
  wsUndo: WorkspaceSnapshot[] = [];
  /** @internal */
  wsRedo: WorkspaceSnapshot[] = [];

  activeWorkspaceTab: WorkspaceTabId = 'mod';
  activeSection = 'overview';
  entities: GameSetEntities = createEmptyGameSetEntities();
  /** Field descriptions, defaults and ranges; extended by the field-help file of the loaded GameSet. */
  fieldSchema: FieldSchemaRegistry = createFieldSchemaRegistry();
  /** True once official `Resources/Editor/field-help.json` has been loaded into `fieldSchema` for the active session. */
  fieldHelpLoadedFromInstall = false;

  /** @internal */
  _globalDirty = false;
  /** @internal */
  dirtyFiles = new Set<string>();
  /** @internal */
  entityUndo: EntityHistoryEntry[] = [];
  /** @internal */
  entityRedo: EntityHistoryEntry[] = [];
  /** @internal */
  entityBaseline = new Map<string, string>();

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
    if (!val) this.dirtyFiles.clear();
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
  /** @internal */
  sessionSeq = 1;
  /** @internal */
  sessionList: StudioSessionTab[] = [];
  activeSessionId = 's1';
  /** @internal */
  sessionListeners = new Set<() => void>();

  onSessionChange(fn: () => void): () => void {
    this.sessionListeners.add(fn);
    return () => this.sessionListeners.delete(fn);
  }

  /** All open tabs; the active one reflects the live state. */
  get sessions(): StudioSessionTab[] { return getSessionTabs(this); }
  sessionTitle(t: StudioSessionTab): string { return getSessionTitle(t); }
  sessionDirty(t: StudioSessionTab): boolean { return isSessionDirty(this, t); }

  /** Opens a new document tab (blank mod unless a workspace is given) and makes it active. */
  createNewSessionTab(
    options: { title?: string; workspace?: StudioWorkspace; workspaceTab?: WorkspaceTabId; targetVersion?: SpaceboxVersionId } = {},
  ): string {
    return createNewSessionTabOnHost(this, options);
  }

  switchSessionTab(tabId: string): void { switchSessionTabOnHost(this, tabId); }

  /** Closes a tab. Closing the last one leaves a blank tab and `hasActiveSession = false` (show the Start screen). */
  closeSessionTab(tabId: string): void { closeSessionTabOnHost(this, tabId); }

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
    } else if (kind !== 'block' && kind !== 'resources') {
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
        for (const k of kinds) this.notify(k);
      }
    }
  }

  // --- Fine-Grained Dirty Tracking & Background Work Indicator ---

  isDirty(filePath?: string): boolean {
    return filePath ? this.dirtyFiles.has(filePath.replace(/\\/g, '/')) : this.dirty;
  }

  private bgTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private workListeners = new Set<(working: boolean, label: string) => void>();
  private lastWorking = false;
  private pendingAsync = 0;
  private activityLabel = '';
  private lastLabel = '';
  /** Minimum time the footer stays on "Applying changes..." after each action, so the state is visible. */
  static readonly ACTIVITY_HOLD_MS = 450;

  /** True while any edit is settling, a debounced background job is pending or an async task is running. */
  isWorking(): boolean { return this.bgTimers.size > 0 || this.pendingAsync > 0; }

  /** Label of the latest action while working ("" when idle or unnamed). */
  workLabel(): string { return this.isWorking() ? this.activityLabel : ''; }

  onWorkChange(fn: (working: boolean, label: string) => void): () => void {
    this.workListeners.add(fn);
    return () => this.workListeners.delete(fn);
  }

  private emitWork(): void {
    const w = this.isWorking();
    const label = w ? this.activityLabel : '';
    if (w === this.lastWorking && label === this.lastLabel) return;
    this.lastWorking = w;
    this.lastLabel = label;
    if (!w) this.activityLabel = '';
    for (const fn of this.workListeners) fn(w, label);
  }

  pulseActivity(label?: string): void {
    if (label) this.activityLabel = label;
    this.scheduleBackground('activity-hold', StudioStore.ACTIVITY_HOLD_MS, () => {});
  }

  /** Keeps the footer busy until `task` settles (thumbnail renders, folder loads, sync). */
  trackAsync<T>(task: Promise<T>, label?: string): Promise<T> {
    this.pendingAsync++;
    this.pulseActivity(label);
    const done = () => {
      this.pendingAsync = Math.max(0, this.pendingAsync - 1);
      this.emitWork();
    };
    task.then(done, done);
    return task;
  }

  /** Runs `fn` after `delayMs` of quiet for this key (debounced); the app shows "Applying changes..." until it ran. */
  scheduleBackground(key: string, delayMs: number, fn: () => void): void {
    const old = this.bgTimers.get(key);
    if (old) clearTimeout(old);
    this.bgTimers.set(
      key,
      setTimeout(() => {
        this.bgTimers.delete(key);
        try {
          fn();
        } finally {
          this.emitWork();
        }
      }, delayMs),
    );
    this.emitWork();
  }

  /** Cancels a scheduled background task by exact key or prefix (or all when omitted). */
  cancelBackground(keyOrPrefix?: string): void {
    let changed = false;
    if (keyOrPrefix === undefined) {
      for (const timer of this.bgTimers.values()) clearTimeout(timer);
      if (this.bgTimers.size > 0) {
        this.bgTimers.clear();
        changed = true;
      }
    } else {
      for (const [k, timer] of Array.from(this.bgTimers.entries())) {
        if (k === keyOrPrefix || k.startsWith(keyOrPrefix)) {
          clearTimeout(timer);
          this.bgTimers.delete(k);
          changed = true;
        }
      }
    }
    if (changed) this.emitWork();
  }

  markDirty(filePath: string, notifyKind?: StudioChangeKind): void {
    const norm = filePath.replace(/\\/g, '/');
    this.dirtyFiles.add(norm);
    this.pulseActivity('edit');
    this.scheduleAutosave();
    this.scheduleBackground('edit-settle', 400, () => {});
    this.notify(notifyKind ?? 'file', { filePath: norm, action: 'update' });
  }

  clearDirty(filePath?: string): void {
    if (filePath) {
      this.dirtyFiles.delete(filePath.replace(/\\/g, '/'));
    } else {
      this.dirtyFiles.clear();
      this._globalDirty = false;
    }
  }

  getDirtyFiles(): string[] { return Array.from(this.dirtyFiles).sort(); }
  markEntityDirty(kind: StudioChangeKind, entityId: string): void { this.markDirty(`${kind}/${entityId}`, kind); }

  // --- Undo / Redo Stacks ---

  historyForCurrent(): { undo: ProjectSnapshot[]; redo: ProjectSnapshot[] } { return historyForCurrentBlock(this); }
  /** Renames a block. Refuses (returns false) an empty id or one another block in the mod already uses. */
  renameProjectBlockId(project: StudioProject, nextId: string): boolean {
    const id = nextId.trim();
    if (!id || this.blockIdTaken(id, project)) return false;
    renameProjectBlockIdOnHost(this, project, id);
    return true;
  }
  /** Whether a block other than `except` has this id. */
  blockIdTaken(id: string, except?: StudioProject): boolean {
    return this.workspace.projects.some((p) => p !== except && p.meta.blockId === id);
  }

  historyTimeline(): { past: Array<{ label: string; at?: number; parts?: number }>; future: number } {
    return buildHistoryTimeline(this);
  }

  pushUndo(): void { pushBlockUndo(this); }
  /** Undo step for a change to the block list itself (order, add, remove), not to one block's model. */
  pushWorkspaceUndo(): void { pushWorkspaceUndoOnHost(this); }
  /** @internal */
  captureEntityBaselines(): void { populateEntityBaselines(this, true); }
  /** Seeds missing entity baselines after lazy panel default initialization without overwriting active baselines. */
  seedMissingEntityBaselines(): void { populateEntityBaselines(this, false); }

  pushEntityChange<T>(entry: Omit<EntityHistoryEntry<T>, 'timestamp'>): void { pushEntityChangeOnHost(this, entry); }
  canUndo(scope?: 'studio' | 'mod'): boolean { return canUndoOnHost(this, scope); }
  canRedo(scope?: 'studio' | 'mod'): boolean { return canRedoOnHost(this, scope); }
  undo(scope?: 'studio' | 'mod'): boolean { return undoOnHost(this, scope); }
  redo(scope?: 'studio' | 'mod'): boolean { return redoOnHost(this, scope); }
  undoEntity(): boolean { return undoEntityOnHost(this); }
  redoEntity(): boolean { return redoEntityOnHost(this); }
  renameItem(oldId: string, newId: string, description?: string): boolean { return renameItemOnHost(this, oldId, newId, description); }

  updatePackConfig(nextConfig: PackConfig, description = 'Update pack.json'): void {
    updatePackConfigOnHost(this, nextConfig, description);
  }

  /** Updates or creates a Spacebox `0.1.6` procedural structure or pool (`Structures/<relPath>`) with Undo/Redo support. */
  setStructure(relPath: string, data: Record<string, unknown>, description?: string): void {
    setStructureOnHost(this, relPath, data, description);
  }
  /** Deletes a Spacebox `0.1.6` structure or pool (`Structures/<relPath>`) with Undo/Redo support. */
  deleteStructure(relPath: string, description?: string): void {
    deleteStructureOnHost(this, relPath, description);
  }
  /** Updates Spacebox `0.1.6` root `ships.json` physics settings (`ShipPhysicsSettings`) with Undo/Redo support. */
  setShipPhysics(data: Record<string, unknown> | null, description?: string): void {
    setShipPhysicsOnHost(this, data, description);
  }
  /** Updates or creates a Spacebox `0.1.6` start preset (`Presets/<id>/<id>.json`) with Undo/Redo support. */
  setPreset(id: string, data: Record<string, unknown>, description?: string): void {
    setPresetOnHost(this, id, data, description);
  }
  /** Deletes a Spacebox `0.1.6` start preset (`Presets/<id>/<id>.json`) with Undo/Redo support. */
  deletePreset(id: string, description?: string): void {
    deletePresetOnHost(this, id, description);
  }
  /** Updates or creates a Spacebox `0.1.6` localization catalog (`Languages/<relPath>`) with Undo/Redo support. */
  setLanguageFile(relPath: string, data: Record<string, unknown>, description?: string): void {
    setLanguageFileOnHost(this, relPath, data, description);
  }
  /** Deletes a Spacebox `0.1.6` localization catalog (`Languages/<relPath>`) with Undo/Redo support. */
  deleteLanguageFile(relPath: string, description?: string): void {
    deleteLanguageFileOnHost(this, relPath, description);
  }

  // --- Block Selection, Workspace & Schema Validation ---

  selectBlock(idx: number, layer?: TextureLayer): void { selectBlockOnHost(this, idx, layer); }
  addProject(proj: StudioProject, appendToCurrent = true): void { addProjectOnHost(this, proj, appendToCurrent); }
  deleteBlock(idx: number): boolean { return deleteBlockOnHost(this, idx); }
  replaceWorkspace(ws: StudioWorkspace, handle: DirectoryWritable | null = null): void { replaceWorkspaceOnHost(this, ws, handle); }

  getAtlas(): WorkspaceAtlas {
    if (!this.cachedAtlas) this.cachedAtlas = buildWorkspaceAtlas(this.workspace);
    return this.cachedAtlas!;
  }

  loadDemoMechWorks(): void { this.replaceWorkspace(createMechWorksDemoWorkspace(), null); }
  loadBlankMod(targetVersion: SpaceboxVersionId = LATEST_VERSION_ID): void { this.replaceWorkspace(createBlankWorkspace(undefined, targetVersion), null); }

  /** Switches the active workspace's target Spacebox schema version profile and updates config.json MinBaseVersion when applicable. */
  setTargetVersion(versionId: SpaceboxVersionId): void { setTargetVersionOnHost(this, versionId); }
  /** Builds a plain validation snapshot of the active workspace and validates it against `this.targetVersion`. */
  getValidationInput(): WorkspaceValidationInput { return buildValidationInputOnHost(this); }
  validateActiveWorkspace(): WorkspaceValidationResult { return validateWorkspaceForVersion(this.getValidationInput(), this.targetVersion); }
  /** Generates a pure read-only diff preview of migrating the active workspace to `toVersion` (defaults to `0.1.6`). */
  previewActiveMigration(toVersion: SpaceboxVersionId = '0.1.6'): MigrationPreview {
    return previewActiveMigrationOnHost(this, toVersion);
  }
  /** Applies an atomic `0.1.5.1 -> 0.1.6` migration onto the active workspace with single-step Undo/Redo support. */
  applyActiveMigration(
    toVersion: SpaceboxVersionId = '0.1.6',
  ): { applied: boolean; changes: MigrationChange[]; warnings: string[] } {
    return applyActiveMigrationOnHost(this, toVersion);
  }

  loadGameSetContext(entities: GameSetEntities): void {
    this.entities = entities;
    this.captureEntityBaselines();
    this.notify('workspace');
    this.dirty = false;
  }

  // --- Sound Playback, Unified File Access, Icons & Catalogs ---

  /** @internal */
  sfx: HTMLAudioElement | null = null;
  /** @internal */
  sfxUrls = new Map<string, string>();
  /** @internal */
  generatedFilesCache: Record<string, Uint8Array> | null = null;
  /** @internal */
  iconCache = new Map<string, string>();

  findSoundBytes(key: string): { bytes: Uint8Array; mime: string } | undefined { return findSoundBytesOnHost(this, key); }
  async playSoundKey(key: string, volume = 0.8): Promise<boolean> { return playSoundKeyOnHost(this, key, volume); }
  getGeneratedFiles(): Record<string, Uint8Array> { return getGeneratedFilesOnHost(this); }
  getFileBytes(path: string): Uint8Array | undefined { return getFileBytesOnHost(this, path); }
  getWorkspaceFileEntries(): WorkspaceFileEntry[] { return getWorkspaceFileEntriesOnHost(this); }
  syncWorkspaceSnapshot(base: StudioWorkspace = this.workspace): StudioWorkspace { return syncWorkspaceSnapshotOnHost(this, base); }
  setSoundFile(path: string, bytes: Uint8Array): string { return setSoundFileOnHost(this, path, bytes); }

  setRawFile(path: string, bytes: Uint8Array, opts?: { notifyKind?: StudioChangeKind; markDirty?: boolean }): string {
    return setRawFileOnHost(this, path, bytes, opts);
  }

  deleteRawFile(path: string, notifyKind: StudioChangeKind = 'workspace'): boolean { return deleteRawFileOnHost(this, path, notifyKind); }
  setPackOverride(relPath: string, bytes: Uint8Array, invalidateId?: string): string { return setPackOverrideOnHost(this, relPath, bytes, invalidateId); }
  removePackOverride(relPath: string, invalidateId?: string): boolean { return removePackOverrideOnHost(this, relPath, invalidateId); }

  /** @internal */
  clearIconCache(): void { clearIconCacheOnHost(this); }
  public invalidateIcon(id?: string): void { invalidateIconOnHost(this, id); }
  getItemSpriteBytes(itemOrId: ItemJSON | string): Uint8Array | undefined { return getItemSpriteBytesOnHost(this, itemOrId); }
  getItemEmissionBytes(itemOrId: ItemJSON | string): Uint8Array | undefined { return getItemEmissionBytesOnHost(this, itemOrId); }
  getItemSpriteUrl(itemId: string): string { return getItemSpriteUrlOnHost(this, itemId); }
  getBlockTextureUrl(name: string): string { return getBlockTextureUrlOnHost(this, name); }
  getBlockThumbUrl(blockId: string): string { return getBlockThumbUrlOnHost(this, blockId); }
  getIconUrl(id: string): string { return this.getItemSpriteUrl(id) || this.getBlockThumbUrl(id); }

  getAvailableBlocks(): { id: string; name: string; category?: string; iconUrl?: string }[] { return getAvailableBlocksOnHost(this); }
  getAvailableItems(): { id: string; name: string; category?: string; sprite?: Uint8Array; iconUrl?: string }[] { return getAvailableItemsOnHost(this); }
  getAvailableProjectiles(): { id: string; name: string; color?: string }[] { return getAvailableProjectilesOnHost(this); }
  getAvailableSounds(): string[] { return Array.from(this.entities.soundFiles.keys()).sort(); }
  getAvailableResourceSounds(): string[] { return getAvailableResourceSoundsOnHost(this); }
  getInstallResourceBytes(path: string): Uint8Array | null { return getInstallResourceBytesOnHost(this, path); }
  listInstallResources(prefix = ''): string[] { return listInstallResourcesOnHost(this, prefix); }
  async loadOnlineResourcesPack(pack: 'default' | 'full' = 'full'): Promise<number> {
    return loadOnlineResourcesPackOnHost(this, pack);
  }
  getAvailableLootTables(): string[] { return Array.from(this.entities.lootTables.keys()).sort(); }
  getAvailableTutorials(): string[] { return Array.from(this.entities.tutorials.keys()).sort(); }

  // --- Recovery Snapshots (Autosave) & File I/O Operations ---

  readonly autosaves = new AutosaveStorage();
  /** @internal */
  autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** @internal */
  autosaveInFlight: Promise<AutosaveMeta | null> | null = null;
  /** @internal */
  autosavePending = false;
  /** Epoch ms of the last written snapshot (0 = none this session). */
  lastAutosaveAt = 0;
  /** @internal */
  autosaveListeners = new Set<(meta: AutosaveMeta) => void>();

  onAutosave(fn: (meta: AutosaveMeta) => void): () => void {
    this.autosaveListeners.add(fn);
    return () => this.autosaveListeners.delete(fn);
  }

  scheduleAutosave(): void { scheduleAutosaveOnHost(this); }
  snapshotText(now = Date.now()): { meta: AutosaveMeta; text: string } { return snapshotTextOnHost(this, now); }
  async autosaveNow(): Promise<AutosaveMeta | null> { return autosaveNowOnHost(this); }
  restoreSnapshotText(text: string): AutosaveMeta { return restoreSnapshotTextOnHost(this, text); }
  async restoreAutosave(id: string): Promise<AutosaveMeta | null> { return restoreAutosaveOnHost(this, id); }
  async autosaveZip(id: string): Promise<{ name: string; bytes: Uint8Array } | null> { return autosaveZipOnHost(this, id); }
  async openFromFileList(list: FileList): Promise<string> { return openFromFileListOnHost(this, list); }

  async openFromFileSource(src: {
    list(): string[] | Promise<string[]>;
    read(path: string): Uint8Array | ArrayBuffer | Promise<Uint8Array | ArrayBuffer>;
  }): Promise<StudioWorkspace> {
    return openFromFileSourceOnHost(this, src);
  }

  async hydrateInstallResources(): Promise<void> { return hydrateInstallResourcesOnHost(this); }
  async linkInstallResourcesFolder(): Promise<string> { return linkInstallResourcesFolderOnHost(this); }
  async loadMobAssetFiles(files: FileList | File[], mob?: MobJSON | null): Promise<string> { return loadMobAssetFilesOnHost(this, files, mob); }
  async openWithDirectoryPicker(): Promise<string> { return openWithDirectoryPickerOnHost(this); }
  async saveToDirectory(): Promise<string> { return saveToDirectoryOnHost(this); }
  exportZip(): string { return exportZipOnHost(this); }
  async exportZipAsync(opts?: { download?: boolean }): Promise<Uint8Array> { return exportZipAsyncOnHost(this, opts); }
}
