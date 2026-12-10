// Multi-document session tab lifecycle, block/workspace selection & editing, target schema version
// switching, entity hydration on workspace load, and cached entity icon/picker catalogs for StudioStore.

import { layerHasPixels, type StudioProject, type TextureLayer } from '../../core/model-studio';
import {
  createBlankWorkspace,
  type DirectoryWritable,
  type StudioWorkspace,
  type WorkspaceAtlas,
} from '../../core/studio-workspace';
import { createFieldSchemaRegistry } from '../../core/spacebox-help';
import { parseFieldHelpFile, type FieldSchemaRegistry } from '../../core/field-schema';
import { parseLooseJson } from '../../core/gameset';
import type { DisassemblyConfig } from '../../core/disassembly';
import type { ItemJSON } from '../../core/items';
import type { LootTable } from '../../core/loot';
import type { BlueprintJSON } from '../../core/recipes';
import {
  DEFAULT_VERSION_ID,
  detectTargetVersionFromWorkspace,
  type SpaceboxVersionId,
} from '../../schema/versions';
import {
  applyMigration,
  previewMigration,
  type MigrationChange,
  type MigrationPreview,
  type MigrationWorkspaceInput,
} from '../../schema/migrator';
import type { WorkspaceValidationInput } from '../../schema/validator';
import { blockThumbCache } from '../block-thumb-renderer';
import { loadCachedFieldHelpForVersion } from '../install-resources-cache';
import { findTextureBytes } from '../preview/preview-utils';
import {
  bytesToPngUrl,
  createEmptyGameSetEntities,
  revokeBlobUrlsLater,
  type StudioSessionTab,
  type WorkspaceTabId,
} from './store-types-and-autosave';
import {
  MIGRATION_HISTORY_ENTITY_ID,
  captureMigrationStoreSnapshotOnHost,
  populateEntityBaselines,
  pushWorkspaceUndoOnHost,
  renameProjectBlockIdOnHost,
  type HistoryStoreHost,
} from './undo-history';

export interface SessionStoreHost extends HistoryStoreHost {
  targetVersion: SpaceboxVersionId;
  versionNotice: string | null;
  dirHandle: DirectoryWritable | null;
  cachedAtlas: WorkspaceAtlas | null;
  activeWorkspaceTab: WorkspaceTabId;
  activeSection: string;
  fieldSchema: FieldSchemaRegistry;
  fieldHelpLoadedFromInstall: boolean;
  _globalDirty: boolean;
  dirty: boolean;
  generatedFilesCache: Record<string, Uint8Array> | null;
  iconCache: Map<string, string>;
  hasActiveSession: boolean;
  openNextInNewTab: boolean;
  sessionSeq: number;
  sessionList: StudioSessionTab[];
  activeSessionId: string;
  sessionListeners: Set<() => void>;
  captureEntityBaselines(): void;
  getItemSpriteBytes(itemOrId: ItemJSON | string): Uint8Array | undefined;
}

export function emitSessionListeners(host: SessionStoreHost): void {
  for (const fn of host.sessionListeners) fn();
}

export function clearIconCacheOnHost(host: Pick<SessionStoreHost, 'iconCache'>): void {
  revokeBlobUrlsLater(Array.from(host.iconCache.values()), 4000);
  host.iconCache.clear();
}

export function invalidateIconOnHost(host: Pick<SessionStoreHost, 'iconCache'>, id?: string): void {
  if (!id) {
    clearIconCacheOnHost(host);
    return;
  }
  const stale: string[] = [];
  for (const prefix of ['i:', 'b:', 't:']) {
    const k = `${prefix}${id}`;
    const u = host.iconCache.get(k);
    if (u) stale.push(u);
    host.iconCache.delete(k);
  }
  revokeBlobUrlsLater(stale, 4000);
}

export function getItemSpriteUrlOnHost(
  host: Pick<SessionStoreHost, 'iconCache' | 'getItemSpriteBytes'>,
  itemId: string,
): string {
  const key = `i:${itemId}`;
  const hit = host.iconCache.get(key);
  if (hit !== undefined) return hit;
  const bytes = host.getItemSpriteBytes(itemId);
  const url = bytes ? bytesToPngUrl(bytes) : '';
  host.iconCache.set(key, url);
  return url;
}

export function getBlockTextureUrlOnHost(
  host: Pick<SessionStoreHost, 'iconCache' | 'entities'>,
  name: string,
): string {
  const key = `t:${name}`;
  const hit = host.iconCache.get(key);
  if (hit !== undefined) return hit;
  const bytes = findTextureBytes(host.entities.blockTextures, name);
  const url = bytes ? bytesToPngUrl(bytes) : '';
  host.iconCache.set(key, url);
  return url;
}

export function getBlockThumbUrlOnHost(
  host: Pick<SessionStoreHost, 'iconCache' | 'workspace' | 'entities'>,
  blockId: string,
): string {
  const key = `b:${blockId}`;
  const hit = host.iconCache.get(key);
  if (hit) return hit;
  const proj = host.workspace.projects.find((p) => p.meta.blockId === blockId);
  if (!proj) return '';
  blockThumbCache.setTextureBank(host.entities.blockTextures, host.entities.emissionTextures);
  let url = '';
  try {
    url = blockThumbCache.renderProjectThumb(proj);
  } catch {
    url = '';
  }
  if (url.startsWith('data:image/png;base64,')) {
    try {
      const bin = atob(url.slice('data:image/png;base64,'.length));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      url = bytesToPngUrl(bytes);
    } catch {
      /* keep the data URL */
    }
  }
  if (url) host.iconCache.set(key, url);
  return url;
}

export function getAvailableBlocksOnHost(
  host: Pick<SessionStoreHost, 'iconCache' | 'workspace' | 'entities'>,
): { id: string; name: string; category?: string; iconUrl?: string }[] {
  return host.workspace.projects.map((p) => ({
    id: p.meta.blockId,
    name: p.meta.name || p.meta.blockId,
    category: p.meta.category || 'Custom',
    iconUrl: getBlockThumbUrlOnHost(host, p.meta.blockId),
  }));
}

export function getAvailableItemsOnHost(
  host: Pick<SessionStoreHost, 'iconCache' | 'entities' | 'getItemSpriteBytes'>,
): { id: string; name: string; category?: string; sprite?: Uint8Array; iconUrl?: string }[] {
  const list: { id: string; name: string; category?: string; sprite?: Uint8Array; iconUrl?: string }[] = [];
  for (const [id, item] of host.entities.items) {
    list.push({
      id,
      name: item.Name || id,
      category: item.Category,
      sprite: host.getItemSpriteBytes(id),
      iconUrl: getItemSpriteUrlOnHost(host, id),
    });
  }
  return list;
}

export function getAvailableProjectilesOnHost(
  host: Pick<SessionStoreHost, 'entities'>,
): { id: string; name: string; color?: string }[] {
  const list: { id: string; name: string; color?: string }[] = [];
  for (const [id, proj] of host.entities.projectiles) {
    const c = proj.Color ? `rgb(${proj.Color.r}, ${proj.Color.g}, ${proj.Color.b})` : undefined;
    list.push({ id, name: id, color: c });
  }
  return list;
}

export function createBlankSessionTab(host: SessionStoreHost, id: string): StudioSessionTab {
  return {
    id,
    workspaceTab: 'mod',
    activeSection: 'overview',
    activeBlockIndex: 0,
    selectedPartId: null,
    activeLayer: 'on',
    workspace: host.workspace,
    entities: host.entities,
    fieldSchema: host.fieldSchema,
    fieldHelpLoadedFromInstall: host.fieldHelpLoadedFromInstall,
    dirHandle: null,
    globalDirty: false,
    dirtyFiles: new Set(),
    undoMap: new Map(),
    undoStack: [],
    redoStack: [],
    entityUndoStack: [],
    entityRedoStack: [],
    entityBaseline: new Map(),
    targetVersion: host.targetVersion,
    versionNotice: host.versionNotice,
  };
}

/** Copies the live store state into a tab record. */
export function captureSessionTab(host: SessionStoreHost, t: StudioSessionTab): void {
  t.workspaceTab = host.activeWorkspaceTab;
  t.activeSection = host.activeSection;
  t.activeBlockIndex = host.activeBlockIndex;
  t.selectedPartId = host.selectedPartId;
  t.activeLayer = host.activeLayer;
  t.workspace = host.workspace;
  t.entities = host.entities;
  t.fieldSchema = host.fieldSchema;
  t.fieldHelpLoadedFromInstall = host.fieldHelpLoadedFromInstall;
  t.dirHandle = host.dirHandle;
  t.globalDirty = host._globalDirty;
  t.dirtyFiles = host.dirtyFiles;
  t.undoMap = host.undoMap;
  t.undoStack = host.wsUndo;
  t.redoStack = host.wsRedo;
  t.entityUndoStack = host.entityUndo;
  t.entityRedoStack = host.entityRedo;
  t.entityBaseline = host.entityBaseline;
  t.targetVersion = host.targetVersion;
  t.versionNotice = host.versionNotice;
}

/** Makes a tab record the live store state. */
export function loadSessionTab(host: SessionStoreHost, t: StudioSessionTab): void {
  host.activeSessionId = t.id;
  host.activeWorkspaceTab = t.workspaceTab;
  host.activeSection = t.activeSection;
  host.workspace = t.workspace;
  host.activeBlockIndex = Math.min(t.activeBlockIndex, Math.max(0, t.workspace.projects.length - 1));
  host.selectedPartId = t.selectedPartId;
  host.activeLayer = t.activeLayer;
  host.entities = t.entities;
  host.fieldSchema = t.fieldSchema;
  host.fieldHelpLoadedFromInstall = Boolean(t.fieldHelpLoadedFromInstall);
  host.dirHandle = t.dirHandle;
  host._globalDirty = t.globalDirty;
  host.dirtyFiles = t.dirtyFiles;
  host.undoMap = t.undoMap;
  host.wsUndo = t.undoStack;
  host.wsRedo = t.redoStack;
  host.entityUndo = t.entityUndoStack;
  host.entityRedo = t.entityRedoStack;
  host.entityBaseline = t.entityBaseline;
  host.targetVersion = t.targetVersion ?? DEFAULT_VERSION_ID;
  host.versionNotice = t.versionNotice ?? null;
  host.cachedAtlas = null;
  host.generatedFilesCache = null;
  clearIconCacheOnHost(host);
}

export function ensureSessionTabs(host: SessionStoreHost): void {
  if (!host.sessionList.length) {
    host.sessionList.push(createBlankSessionTab(host, host.activeSessionId));
  }
}

export function getSessionTabs(host: SessionStoreHost): StudioSessionTab[] {
  ensureSessionTabs(host);
  const cur = host.sessionList.find((t) => t.id === host.activeSessionId);
  if (cur) captureSessionTab(host, cur);
  return host.sessionList;
}

export function getSessionTitle(t: StudioSessionTab): string {
  if (t.titleOverride) return t.titleOverride;
  const base = t.workspace.modName || t.workspace.modId || 'Untitled';
  if (t.workspace.extendsMod?.toLowerCase() === 'empty' && t.workspace.version) {
    return `${base} (${t.workspace.version})`;
  }
  return base;
}

export function isSessionDirty(host: SessionStoreHost, t: StudioSessionTab): boolean {
  return t.id === host.activeSessionId ? host.dirty : t.globalDirty || t.dirtyFiles.size > 0;
}

export function createNewSessionTabOnHost(
  host: SessionStoreHost,
  options: { title?: string; workspace?: StudioWorkspace; workspaceTab?: WorkspaceTabId; targetVersion?: SpaceboxVersionId } = {},
): string {
  const list = getSessionTabs(host);
  const id = `s${++host.sessionSeq}`;
  const tab = createBlankSessionTab(host, id);
  if (options.title) tab.titleOverride = options.title;
  tab.workspaceTab = options.workspaceTab ?? 'mod';
  list.push(tab);
  host.activeSessionId = id;
  host.activeWorkspaceTab = tab.workspaceTab;
  host.activeSection = 'overview';
  host.entityUndo = [];
  host.entityRedo = [];
  host.dirtyFiles = new Set();
  host.entityBaseline = new Map();
  host.undoMap = new Map();
  host.hasActiveSession = true;
  replaceWorkspaceNowOnHost(host, options.workspace ?? createBlankWorkspace(undefined, options.targetVersion), null);
  captureSessionTab(host, tab);
  emitSessionListeners(host);
  return id;
}

export function switchSessionTabOnHost(host: SessionStoreHost, tabId: string): void {
  const list = getSessionTabs(host);
  const t = list.find((x) => x.id === tabId);
  if (!t || tabId === host.activeSessionId) return;
  loadSessionTab(host, t);
  const wasGlobalDirty = t.globalDirty;
  host.notify('workspace');
  host._globalDirty = wasGlobalDirty;
  emitSessionListeners(host);
}

/** Closes a tab. Closing the last one leaves a blank tab and `hasActiveSession = false` (show the Start screen). */
export function closeSessionTabOnHost(host: SessionStoreHost, tabId: string): void {
  const list = getSessionTabs(host);
  const idx = list.findIndex((x) => x.id === tabId);
  if (idx < 0) return;
  if (list.length === 1) {
    host.hasActiveSession = false;
    host.activeSessionId = `s${++host.sessionSeq}`;
    host.sessionList = [];
    host.entityUndo = [];
    host.entityRedo = [];
    host.dirtyFiles = new Set();
    host.entityBaseline = new Map();
    host.undoMap = new Map();
    host.activeWorkspaceTab = 'mod';
    host.activeSection = 'overview';
    replaceWorkspaceNowOnHost(host, createBlankWorkspace(), null);
    ensureSessionTabs(host);
    captureSessionTab(host, host.sessionList[0]!);
    emitSessionListeners(host);
    return;
  }
  list.splice(idx, 1);
  if (tabId === host.activeSessionId) {
    loadSessionTab(host, list[Math.min(idx, list.length - 1)]!);
    host.notify('workspace');
  }
  emitSessionListeners(host);
}

export function selectBlockOnHost(host: SessionStoreHost, idx: number, layer?: TextureLayer): void {
  if (idx < 0 || idx >= host.workspace.projects.length) return;
  const changed = idx !== host.activeBlockIndex;
  host.activeBlockIndex = idx;
  const proj = host.project;
  if (changed || !proj.elements.some((e) => e.id === host.selectedPartId)) {
    host.selectedPartId = proj.elements[0]?.id ?? null;
  }
  if (layer) {
    host.activeLayer = layerHasPixels(proj.texture, layer) || layer === 'on' ? layer : 'on';
  } else if (host.activeLayer !== 'on' && !layerHasPixels(proj.texture, host.activeLayer)) {
    host.activeLayer = 'on';
  }
  host.notify('block');
}

export function addProjectOnHost(host: SessionStoreHost, proj: StudioProject, appendToCurrent = true): void {
  if (!appendToCurrent) {
    host.workspace = {
      modId: proj.meta.modId,
      modName: proj.meta.modName,
      description: proj.meta.description || 'Custom volumetric block mod created with Spacebox Studio.',
      author: proj.meta.author,
      version: proj.meta.version,
      extendsMod: 'default',
      iconPng: host.workspace.iconPng,
      projects: [proj],
    };
    host.dirHandle = null;
    host.undoMap.clear();
    host.wsUndo = [];
    host.wsRedo = [];
    host.activeBlockIndex = 0;
  } else {
    pushWorkspaceUndoOnHost(host);
    proj.meta.modId = host.workspace.modId;
    proj.meta.modName = host.workspace.modName;
    proj.meta.author = host.workspace.author;
    proj.meta.version = host.workspace.version;
    const baseId = proj.meta.blockId;
    let n = 2;
    while (host.workspace.projects.some((p) => p.meta.blockId === proj.meta.blockId)) {
      proj.meta.blockId = `${baseId}_${n++}`;
      proj.meta.modelName = proj.meta.blockId;
      proj.meta.texName = `${proj.meta.blockId}Tex`;
    }
    // History is kept per block id; a deleted block's steps must not become the new block's.
    host.undoMap.delete(proj.meta.blockId);
    host.workspace.projects.push(proj);
    host.activeBlockIndex = host.workspace.projects.length - 1;
  }
  host.selectedPartId = proj.elements[0]?.id ?? null;
  host.activeLayer = 'on';
  host.notify('workspace');
}

export function deleteBlockOnHost(host: SessionStoreHost, idx: number): boolean {
  if (host.workspace.projects.length <= 1 || idx < 0 || idx >= host.workspace.projects.length) return false;
  pushWorkspaceUndoOnHost(host);
  host.workspace.projects.splice(idx, 1);
  host.activeBlockIndex = Math.max(0, Math.min(idx, host.workspace.projects.length - 1));
  host.selectedPartId = host.project.elements[0]?.id ?? null;
  host.notify('workspace');
  return true;
}

export function setTargetVersionOnHost(host: SessionStoreHost, versionId: SpaceboxVersionId): void {
  host.targetVersion = versionId;
  host.workspace.targetVersion = versionId;
  host.versionNotice = null;
  if (!host.workspace.config || typeof host.workspace.config !== 'object') {
    host.workspace.config = {};
  }
  const cfg = host.workspace.config as Record<string, unknown>;
  const ext = String(cfg.Extends ?? host.workspace.extendsMod ?? '').trim().toLowerCase();
  if (ext && ext !== 'empty') {
    cfg.MinBaseVersion = versionId === '0.1.6' ? '0.1.6' : '0.1.5';
  }
  // Reset field-help to clean built-in schema, then hydrate version-matched field-help.json from cache if available.
  host.fieldSchema = createFieldSchemaRegistry();
  host.fieldHelpLoadedFromInstall = false;
  void loadCachedFieldHelpForVersion(versionId)
    .then((bytes) => {
      if (!bytes || host.targetVersion !== versionId) return;
      host.entities.installResources.set('Resources/Editor/field-help.json', bytes);
      host.workspace.installResources = host.entities.installResources;
      host.fieldSchema = createFieldSchemaRegistry(parseFieldHelpFile(new TextDecoder().decode(bytes)));
      host.fieldHelpLoadedFromInstall = true;
      host.notify('resources');
    })
    .catch(() => {});
  host.markDirty('config.json', 'meta');
  emitSessionListeners(host);
}

export function buildValidationInputOnHost(
  host: Pick<SessionStoreHost, 'workspace' | 'entities'>,
): WorkspaceValidationInput {
  const ws = host.workspace;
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
      ...(m.drop !== undefined ? { Drop: m.drop } : {}),
    };
    return { id: m.blockId, raw };
  });
  const items = Array.from(host.entities.items.entries()).map(([id, raw]) => ({
    id,
    raw: raw as unknown as Record<string, unknown>,
  }));
  const projectiles = Array.from(host.entities.projectiles.entries()).map(([id, raw]) => ({
    id,
    raw: raw as unknown as Record<string, unknown>,
  }));
  const mobs = Array.from(host.entities.mobs.entries()).map(([id, raw]) => ({
    id,
    raw: raw as unknown as Record<string, unknown>,
  }));
  const generator = host.entities.generatorSettings
    ? (host.entities.generatorSettings as unknown as Record<string, unknown>)
    : null;
  const disassembly = host.entities.disassemblyConfig
    ? (host.entities.disassemblyConfig as unknown as Record<string, unknown>)
    : null;
  let ships: Record<string, unknown> | null =
    host.entities.shipPhysics && typeof host.entities.shipPhysics === 'object' && !Array.isArray(host.entities.shipPhysics)
      ? host.entities.shipPhysics
      : null;
  if (!ships) {
    const shipsBytes = host.entities.rawFiles.get('ships.json');
    if (shipsBytes && shipsBytes.byteLength > 0) {
      try {
        const parsed = parseLooseJson(new TextDecoder().decode(shipsBytes));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          ships = parsed as Record<string, unknown>;
        }
      } catch {}
    }
  }
  const lootTables = Array.from(host.entities.lootTables.entries()).map(([id, entries]) => ({
    id,
    entries,
  }));
  const tutorials = Array.from(host.entities.tutorials.entries()).map(([id, raw]) => ({
    id,
    raw: raw as unknown as Record<string, unknown>,
  }));
  const gameModes = host.entities.gameModes.map((gm, idx) => ({
    id: gm.Key || String(idx),
    raw: gm as unknown as Record<string, unknown>,
  }));
  return {
    config: cfg,
    blocks,
    items,
    projectiles,
    mobs,
    generator,
    ships,
    disassembly,
    lootTables,
    tutorials,
    gameModes,
  };
}

function buildMigrationInputOnHost(host: Pick<SessionStoreHost, 'workspace' | 'entities' | 'targetVersion'>): {
  input: MigrationWorkspaceInput;
  realBpKeys: string[];
  projectBpIndices: number[];
} {
  const ws = host.workspace;
  const cfg: Record<string, unknown> = {
    ...(ws.config && typeof ws.config === 'object'
      ? (JSON.parse(JSON.stringify(ws.config)) as Record<string, unknown>)
      : {}),
    ...(ws.modId ? { ModId: ws.modId } : {}),
    ...(ws.modName ? { ModName: ws.modName } : {}),
    ...(ws.version ? { Version: ws.version } : {}),
    ...(ws.extendsMod ? { Extends: ws.extendsMod } : {}),
  };
  const blocks = ws.projects.map((p) => {
    const m = p.meta;
    const raw: Record<string, unknown> =
      m.rawBlockJson && typeof m.rawBlockJson === 'object'
        ? {
            ...(JSON.parse(JSON.stringify(m.rawBlockJson)) as Record<string, unknown>),
            ID: m.blockId,
            ...(m.door ? { Door: JSON.parse(JSON.stringify(m.door)) as Record<string, unknown> } : {}),
            ...(m.drop !== undefined ? { Drop: m.drop } : {}),
          }
        : {
            ID: m.blockId,
            Name: m.name,
            Type: m.rawType ?? m.type,
            ...(m.door ? { Door: JSON.parse(JSON.stringify(m.door)) as Record<string, unknown> } : {}),
            ...(m.drop !== undefined ? { Drop: m.drop } : {}),
          };
    return { id: m.blockId, raw };
  });
  const items = Array.from(host.entities.items.entries()).map(([id, raw]) => ({
    id,
    raw: JSON.parse(JSON.stringify(raw)) as Record<string, unknown>,
  }));
  const realBpKeys = Array.from(host.entities.blueprints.keys());
  const blueprints: Array<{ id: string; raw: Record<string, unknown> }> = realBpKeys.map((id) => ({
    id,
    raw: JSON.parse(JSON.stringify(host.entities.blueprints.get(id)!)) as Record<string, unknown>,
  }));
  const projectBpIndices: number[] = [];
  for (let i = 0; i < ws.projects.length; i++) {
    const p = ws.projects[i]!;
    if (!p.meta.isPatch && !host.entities.blueprints.has(p.meta.blockId) && p.meta.ingredients.length > 0) {
      projectBpIndices.push(i);
      blueprints.push({
        id: p.meta.blockId,
        raw: {
          Product: { Item: p.meta.blockId, Quantity: p.meta.makes },
          Ingredients: p.meta.ingredients.map((g) => ({ Item: g.item, Quantity: g.qty })),
        },
      });
    }
  }
  const lootTables = Array.from(host.entities.lootTables.entries()).map(([id, entries]) => ({
    id,
    entries: JSON.parse(JSON.stringify(entries)) as unknown,
  }));
  const disassembly = host.entities.disassemblyConfig
    ? (JSON.parse(JSON.stringify(host.entities.disassemblyConfig)) as Record<string, unknown>)
    : null;

  return {
    input: {
      targetVersion: host.targetVersion,
      config: cfg,
      blocks,
      items,
      blueprints,
      lootTables,
      disassembly,
    },
    realBpKeys,
    projectBpIndices,
  };
}

export function previewActiveMigrationOnHost(
  host: Pick<SessionStoreHost, 'workspace' | 'entities' | 'targetVersion'>,
  toVersion: SpaceboxVersionId = '0.1.6',
): MigrationPreview {
  const { input } = buildMigrationInputOnHost(host);
  return previewMigration(input, host.targetVersion, toVersion);
}

export function applyActiveMigrationOnHost(
  host: SessionStoreHost,
  toVersion: SpaceboxVersionId = '0.1.6',
): { applied: boolean; changes: MigrationChange[]; warnings: string[] } {
  const fromVersion = host.targetVersion;
  const { input, realBpKeys, projectBpIndices } = buildMigrationInputOnHost(host);
  const res = applyMigration(input, fromVersion, toVersion);
  if (!res.supported || !res.applied) {
    return { applied: false, changes: res.changes, warnings: res.warnings };
  }

  const beforeSnap = captureMigrationStoreSnapshotOnHost(host);
  const ws = host.workspace;

  ws.config =
    res.workspace.config && typeof res.workspace.config === 'object'
      ? (JSON.parse(JSON.stringify(res.workspace.config)) as Record<string, unknown>)
      : {};
  if (typeof ws.config.Version === 'string' && ws.config.Version.trim()) {
    ws.version = ws.config.Version;
  }

  host.targetVersion = toVersion;
  ws.targetVersion = toVersion;
  host.versionNotice = null;
  ws.versionNotice = undefined;

  for (let i = 0; i < ws.projects.length; i++) {
    const proj = ws.projects[i]!;
    const migBlock = res.workspace.blocks?.[i];
    if (!migBlock) continue;
    const prevId = proj.meta.blockId;
    if (migBlock.id !== prevId) {
      renameProjectBlockIdOnHost(host, proj, migBlock.id);
      host.invalidateIcon(prevId);
      host.invalidateIcon(migBlock.id);
      const blockDir = proj.meta.isPatch ? `Blocks/Patches/${migBlock.id}` : `Blocks/Custom/${migBlock.id}`;
      host.dirtyFiles.add(`${blockDir}/${migBlock.id}.json`);
    }
    const nextRaw = JSON.parse(JSON.stringify(migBlock.raw)) as Record<string, unknown>;
    proj.meta.rawBlockJson = nextRaw;
    const doorVal = nextRaw.Door ?? nextRaw.door;
    if (doorVal && typeof doorVal === 'object' && !Array.isArray(doorVal)) {
      proj.meta.door = JSON.parse(JSON.stringify(doorVal)) as Record<string, unknown>;
    } else {
      proj.meta.door = undefined;
    }
    const dropVal = nextRaw.Drop ?? nextRaw.drop;
    if (typeof dropVal === 'string') {
      proj.meta.drop = dropVal;
    }
    proj.meta.version = ws.version;
  }

  for (let k = 0; k < projectBpIndices.length; k++) {
    const projIdx = projectBpIndices[k]!;
    const migBp = res.workspace.blueprints?.[realBpKeys.length + k];
    const ings = migBp?.raw?.Ingredients;
    if (Array.isArray(ings)) {
      const curMeta = ws.projects[projIdx]!.meta;
      curMeta.ingredients = ings.map((ing: unknown, idx: number) => {
        const rec = ing && typeof ing === 'object' ? (ing as Record<string, unknown>) : {};
        return {
          item: typeof rec.Item === 'string' ? rec.Item : curMeta.ingredients[idx]?.item ?? 'iron_panels',
          qty: typeof rec.Quantity === 'number' ? rec.Quantity : curMeta.ingredients[idx]?.qty ?? 1,
        };
      });
    }
  }

  const origItemKeys = Array.from(host.entities.items.keys());
  const nextItems = new Map<string, ItemJSON>();
  const nextOrder = host.entities.itemOrder.slice();
  const nextSprites: Record<string, string> = { ...host.entities.itemSpriteByItem };
  for (let i = 0; i < origItemKeys.length; i++) {
    const oldId = origItemKeys[i]!;
    const migItem = res.workspace.items?.[i];
    if (!migItem) continue;
    const nextRaw = JSON.parse(JSON.stringify(migItem.raw)) as unknown as ItemJSON;
    nextItems.set(migItem.id, nextRaw);
    if (migItem.id !== oldId) {
      const ordIdx = nextOrder.indexOf(oldId);
      if (ordIdx >= 0) nextOrder[ordIdx] = migItem.id;
      if (Object.prototype.hasOwnProperty.call(nextSprites, oldId)) {
        nextSprites[migItem.id] = nextSprites[oldId]!;
        delete nextSprites[oldId];
      }
      host.invalidateIcon(oldId);
      host.invalidateIcon(migItem.id);
      const cat = nextRaw.Category || 'Materials';
      host.dirtyFiles.add(`Items/${cat}/${migItem.id}/${migItem.id}.json`);
    }
  }
  host.entities.items = nextItems;
  host.entities.itemOrder = nextOrder;
  host.entities.itemSpriteByItem = nextSprites;

  const nextBlueprints = new Map<string, BlueprintJSON>();
  for (let i = 0; i < realBpKeys.length; i++) {
    const migBp = res.workspace.blueprints?.[i];
    if (!migBp) continue;
    nextBlueprints.set(migBp.id, JSON.parse(JSON.stringify(migBp.raw)) as unknown as BlueprintJSON);
  }
  host.entities.blueprints = nextBlueprints;

  const nextLoot = new Map<string, LootTable>();
  for (const lt of res.workspace.lootTables ?? []) {
    if (Array.isArray(lt.entries)) {
      nextLoot.set(lt.id, JSON.parse(JSON.stringify(lt.entries)) as LootTable);
    }
  }
  host.entities.lootTables = nextLoot;

  if (res.workspace.disassembly && typeof res.workspace.disassembly === 'object') {
    const dCfg = JSON.parse(JSON.stringify(res.workspace.disassembly)) as unknown as DisassemblyConfig;
    host.entities.disassemblyConfig = dCfg;
    host.entities.disassemblyItems.clear();
    for (const it of dCfg.Items ?? []) {
      if (it && typeof it.Item === 'string' && it.Item) {
        host.entities.disassemblyItems.set(it.Item, it);
      }
    }
  }

  host.fieldSchema = createFieldSchemaRegistry();
  host.fieldHelpLoadedFromInstall = false;
  void loadCachedFieldHelpForVersion(toVersion)
    .then((bytes) => {
      if (!bytes || host.targetVersion !== toVersion) return;
      host.entities.installResources.set('Resources/Editor/field-help.json', bytes);
      host.workspace.installResources = host.entities.installResources;
      host.fieldSchema = createFieldSchemaRegistry(parseFieldHelpFile(new TextDecoder().decode(bytes)));
      host.fieldHelpLoadedFromInstall = true;
      host.notify('resources');
    })
    .catch(() => {});

  host.dirtyFiles.add('config.json');
  for (const c of res.changes) {
    if (c.entityType === 'block') {
      const targetId = c.kind === 'rename-id' && typeof c.toValue === 'string' ? c.toValue : c.entityId;
      host.dirtyFiles.add(`block/${targetId}`);
    } else if (c.entityType === 'loot') {
      host.dirtyFiles.add(`Generation/Loot/${c.entityId}.json`);
    } else if (c.entityType === 'disassembly') {
      host.dirtyFiles.add('disassembly.json');
    }
  }
  host._globalDirty = true;

  populateEntityBaselines(host, true);
  const afterSnap = captureMigrationStoreSnapshotOnHost(host);

  host.entityUndo.push({
    kind: 'workspace',
    entityId: MIGRATION_HISTORY_ENTITY_ID,
    filePath: 'config.json',
    description: `Migrate workspace from Spacebox ${fromVersion} to ${toVersion}`,
    before: beforeSnap,
    after: afterSnap,
    timestamp: Date.now(),
  });
  if (host.entityUndo.length > 50) host.entityUndo.shift();
  host.entityRedo = [];

  host.pulseActivity('migrate');
  host.scheduleAutosave();
  host.notify('workspace', { entityId: MIGRATION_HISTORY_ENTITY_ID, action: 'update' });
  host.notify('meta', { filePath: 'config.json', action: 'update' });
  emitSessionListeners(host);

  return { applied: true, changes: res.changes, warnings: res.warnings };
}

export function replaceWorkspaceOnHost(
  host: SessionStoreHost,
  ws: StudioWorkspace,
  handle: DirectoryWritable | null = null,
): void {
  if (host.openNextInNewTab) {
    host.openNextInNewTab = false;
    if (host.hasActiveSession) {
      const same = getSessionTabs(host).find(
        (t) =>
          !t.titleOverride &&
          t.workspace.modId === ws.modId &&
          (t.workspace.modName || '') === (ws.modName || '') &&
          (t.workspace.version || '') === (ws.version || '') &&
          (!ws.targetVersion || (t.targetVersion || t.workspace.targetVersion || '') === ws.targetVersion),
      );
      if (same) {
        if (same.id !== host.activeSessionId) switchSessionTabOnHost(host, same.id);
        return;
      }
      createNewSessionTabOnHost(host, { workspace: ws });
      host.dirHandle = handle;
      return;
    }
  }
  host.hasActiveSession = true;
  replaceWorkspaceNowOnHost(host, ws, handle);
  emitSessionListeners(host);
}

function collectWorkspaceVersionSignals(ws: StudioWorkspace): ReturnType<typeof detectTargetVersionFromWorkspace> {
  const extra = ws.extraFiles ?? ws.rawFiles;
  const filePaths: string[] = extra instanceof Map ? Array.from(extra.keys()) : extra ? Object.keys(extra) : [];
  const structKeys =
    ws.structures instanceof Map ? Array.from(ws.structures.keys()) : ws.structures ? Object.keys(ws.structures) : [];
  for (const sk of structKeys) filePaths.push(`Structures/${sk}`);
  const presetKeys =
    ws.presets instanceof Map ? Array.from(ws.presets.keys()) : ws.presets ? Object.keys(ws.presets) : [];
  for (const pk of presetKeys) filePaths.push(`Presets/${pk}/${pk}.json`);
  const langKeys =
    ws.languages instanceof Map ? Array.from(ws.languages.keys()) : ws.languages ? Object.keys(ws.languages) : [];
  for (const lk of langKeys) filePaths.push(`Languages/${lk}`);
  let shipsJson: Record<string, unknown> | null =
    ws.shipPhysics && typeof ws.shipPhysics === 'object' && !Array.isArray(ws.shipPhysics) ? ws.shipPhysics : null;
  if (!shipsJson) {
    const shipsBytes =
      extra instanceof Map ? extra.get('ships.json') : extra ? (extra as Record<string, Uint8Array>)['ships.json'] : undefined;
    if (shipsBytes && shipsBytes.byteLength > 0) {
      try {
        const parsed = parseLooseJson(new TextDecoder().decode(shipsBytes));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          shipsJson = parsed as Record<string, unknown>;
        }
      } catch {}
    }
  }
  const itemsIter =
    ws.items instanceof Map
      ? (Array.from(ws.items.values()) as unknown as Record<string, unknown>[])
      : Array.isArray(ws.items)
      ? (ws.items as unknown as Record<string, unknown>[])
      : [];
  const mobsIter =
    ws.mobs instanceof Map
      ? (Array.from(ws.mobs.values()) as unknown as Record<string, unknown>[])
      : ws.mobs
      ? (Object.values(ws.mobs) as unknown as Record<string, unknown>[])
      : [];
  const projIter =
    ws.projectiles instanceof Map
      ? (Array.from(ws.projectiles.values()) as unknown as Record<string, unknown>[])
      : ws.projectiles
      ? (Object.values(ws.projectiles) as unknown as Record<string, unknown>[])
      : [];
  return detectTargetVersionFromWorkspace({
    config: ws.config ?? { ModId: ws.modId, Version: ws.version, Extends: ws.extendsMod },
    filePaths,
    blocks: ws.projects.map((p) =>
      p.meta.rawBlockJson && typeof p.meta.rawBlockJson === 'object'
        ? p.meta.rawBlockJson
        : { ID: p.meta.blockId, Type: p.meta.rawType ?? p.meta.type, ...(p.meta.door ? { Door: p.meta.door } : {}) },
    ),
    items: itemsIter,
    mobs: mobsIter,
    projectiles: projIter,
    shipsJson,
    disassemblyJson:
      ws.disassemblyConfig && typeof ws.disassemblyConfig === 'object'
        ? (ws.disassemblyConfig as unknown as Record<string, unknown>)
        : null,
    generatorJson:
      ws.generatorSettings && typeof ws.generatorSettings === 'object'
        ? (ws.generatorSettings as unknown as Record<string, unknown>)
        : null,
    fieldHelpKeys: ws.fieldHelp ? Object.keys(ws.fieldHelp) : undefined,
  });
}

export function replaceWorkspaceNowOnHost(
  host: SessionStoreHost,
  ws: StudioWorkspace,
  handle: DirectoryWritable | null,
): void {
  host.workspace = ws;
  host.dirHandle = handle;
  host.undoMap.clear();
  host.wsUndo = [];
  host.wsRedo = [];
  host.entityUndo = [];
  host.entityRedo = [];
  host.activeBlockIndex = 0;
  host.selectedPartId = host.workspace.projects[0]?.elements[0]?.id ?? null;
  host.activeLayer = 'on';
  host.dirty = false;
  host.cachedAtlas = null;

  clearIconCacheOnHost(host);
  if (ws.targetVersion) {
    host.targetVersion = ws.targetVersion;
    host.versionNotice = ws.versionNotice ?? null;
  } else {
    const detected = collectWorkspaceVersionSignals(ws);
    host.targetVersion = detected.versionId;
    ws.targetVersion = detected.versionId;
    host.versionNotice = detected.detected ? null : detected.reason;
  }
  host.fieldSchema = createFieldSchemaRegistry(ws.fieldHelp);
  host.fieldHelpLoadedFromInstall = Boolean(ws.fieldHelp && Object.keys(ws.fieldHelp).length > 0);
  const entities = createEmptyGameSetEntities();
  if (ws.player !== undefined) entities.player = ws.player;
  if (ws.gameModes) entities.gameModes = ws.gameModes;
  if (ws.items) {
    entities.items = ws.items instanceof Map ? new Map(ws.items) : new Map(ws.items.map((it) => [it.ID, it]));
    entities.itemOrder = ws.itemOrder?.slice() ?? Array.from(entities.items.keys());
  }
  if (ws.itemSpriteByItem) entities.itemSpriteByItem = { ...ws.itemSpriteByItem };
  if (ws.itemSprites) {
    entities.itemSprites = ws.itemSprites instanceof Map ? new Map(ws.itemSprites) : new Map(Object.entries(ws.itemSprites));
  }
  if (ws.projectiles) {
    entities.projectiles = ws.projectiles instanceof Map ? new Map(ws.projectiles) : new Map(Object.entries(ws.projectiles));
  }
  if (ws.mobs) {
    entities.mobs = ws.mobs instanceof Map ? new Map(ws.mobs) : new Map(Object.entries(ws.mobs));
  }
  if (ws.mobAssets) {
    entities.mobAssets = ws.mobAssets instanceof Map ? new Map(ws.mobAssets) : new Map(Object.entries(ws.mobAssets));
  }
  if (ws.blueprints) entities.blueprints = new Map(ws.blueprints);
  if (ws.machineRecipes) entities.machineRecipes = new Map(ws.machineRecipes);
  if (ws.craftingCategories !== undefined) entities.categories = ws.craftingCategories;
  else if (ws.categories !== undefined) entities.categories = ws.categories;
  if (ws.disassemblyConfig !== undefined) entities.disassemblyConfig = ws.disassemblyConfig;
  if (ws.disassemblyItems) entities.disassemblyItems = new Map(ws.disassemblyItems);
  if (ws.lootTables) entities.lootTables = new Map(ws.lootTables);
  if (ws.tutorials) entities.tutorials = new Map(ws.tutorials);
  if (ws.asteroids) {
    entities.asteroids = ws.asteroids instanceof Map ? new Map(ws.asteroids) : new Map(Object.entries(ws.asteroids));
  }
  if (ws.biomes) {
    entities.biomes = ws.biomes instanceof Map ? new Map(ws.biomes) : new Map(Object.entries(ws.biomes));
  }
  if (ws.generatorSettings !== undefined) entities.generatorSettings = ws.generatorSettings;
  if (ws.structures) {
    entities.structures =
      ws.structures instanceof Map
        ? new Map(ws.structures)
        : new Map(Object.entries(ws.structures));
  }
  if (ws.shipPhysics !== undefined) {
    entities.shipPhysics = ws.shipPhysics ? (JSON.parse(JSON.stringify(ws.shipPhysics)) as Record<string, unknown>) : null;
  }
  if (ws.presets) {
    entities.presets =
      ws.presets instanceof Map
        ? new Map(ws.presets)
        : new Map(Object.entries(ws.presets));
  }
  if (ws.languages) {
    entities.languages =
      ws.languages instanceof Map
        ? new Map(ws.languages)
        : new Map(Object.entries(ws.languages));
  }
  if (ws.soundFiles) {
    entities.soundFiles = ws.soundFiles instanceof Map ? new Map(ws.soundFiles) : new Map(Object.entries(ws.soundFiles));
  }
  if (ws.blockTextures) entities.blockTextures = new Map(ws.blockTextures);
  if (ws.emissionTextures) entities.emissionTextures = new Map(ws.emissionTextures);
  if (ws.installResources) {
    entities.installResources =
      ws.installResources instanceof Map
        ? new Map(ws.installResources)
        : new Map(Object.entries(ws.installResources));
  }
  for (const [k, v] of entities.mobAssets) {
    if (/^Resources\//i.test(k) && v.byteLength > 0 && !entities.installResources.has(k)) {
      entities.installResources.set(k, v);
    }
  }
  ws.installResources = entities.installResources;
  if (ws.rawFiles || ws.extraFiles) {
    const rf = ws.rawFiles ?? ws.extraFiles;
    entities.rawFiles = rf instanceof Map ? new Map(rf) : new Map(Object.entries(rf!));
  }
  host.entities = entities;

  host.captureEntityBaselines();
  host.notify('workspace');
  host.dirty = false;
}
