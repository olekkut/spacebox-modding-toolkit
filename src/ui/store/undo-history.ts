// Per-block 3D Studio undo/redo, workspace block-list undo/redo, and multi-entity JSON undo/redo
// with baseline diffing for StudioStore.

import { parseFieldHelpFile, type FieldSchemaRegistry } from '../../core/field-schema';
import {
  cloneTextureSlots,
  type StudioElement,
  type StudioProject,
  type TextureLayer,
} from '../../core/model-studio';
import { createFieldSchemaRegistry } from '../../core/spacebox-help';
import { shareUnchangedLayers, trimUndoToBudget } from './undo-layer-sharing';
import type { StudioWorkspace } from '../../core/studio-workspace';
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
import { DEFAULT_VERSION_ID, type SpaceboxVersionId } from '../../schema/versions';
import { loadCachedFieldHelpForVersion } from '../install-resources-cache';
import {
  cloneProjectSnapshot,
  cloneStudioProject,
  type EntityHistoryEntry,
  type GameSetEntities,
  type MigrationStoreSnapshot,
  type ProjectSnapshot,
  type StudioChangeDetail,
  type StudioChangeKind,
  type WorkspaceSnapshot,
} from './store-types-and-autosave';

export const MIGRATION_HISTORY_ENTITY_ID = '__migration__';

export interface HistoryStoreHost {
  workspace: StudioWorkspace;
  project: StudioProject;
  activeBlockIndex: number;
  selectedPartId: string | null;
  activeLayer: TextureLayer;
  entities: GameSetEntities;
  undoMap: Map<string, { undo: ProjectSnapshot[]; redo: ProjectSnapshot[] }>;
  wsUndo: WorkspaceSnapshot[];
  wsRedo: WorkspaceSnapshot[];
  entityUndo: EntityHistoryEntry[];
  entityRedo: EntityHistoryEntry[];
  entityBaseline: Map<string, string>;
  dirtyFiles: Set<string>;
  targetVersion?: SpaceboxVersionId;
  versionNotice?: string | null;
  fieldSchema?: FieldSchemaRegistry;
  fieldHelpLoadedFromInstall?: boolean;
  _globalDirty?: boolean;
  sessionListeners?: Set<() => void>;
  pulseActivity(label?: string): void;
  scheduleAutosave(): void;
  markDirty(filePath: string, notifyKind?: StudioChangeKind): void;
  notify(kind: StudioChangeKind, detail?: StudioChangeDetail): void;
  invalidateIcon(id?: string): void;
}

export function historyForCurrentBlock(host: HistoryStoreHost): { undo: ProjectSnapshot[]; redo: ProjectSnapshot[] } {
  const key = host.project.meta.blockId;
  let h = host.undoMap.get(key);
  if (!h) {
    h = { undo: [], redo: [] };
    host.undoMap.set(key, h);
  }
  return h;
}

/** Updates a block's ID while migrating its per-block 3D Studio undo/redo stack to the new key. */
export function renameProjectBlockIdOnHost(
  host: Pick<HistoryStoreHost, 'undoMap'>,
  project: StudioProject,
  nextId: string,
): void {
  const prevId = project.meta.blockId;
  project.meta.blockId = nextId;
  if (prevId !== nextId && host.undoMap.has(prevId)) {
    const hist = host.undoMap.get(prevId)!;
    host.undoMap.delete(prevId);
    if (!host.undoMap.has(nextId)) {
      host.undoMap.set(nextId, hist);
    }
  }
}

export function buildHistoryTimeline(
  host: HistoryStoreHost,
): { past: Array<{ label: string; at?: number; parts?: number }>; future: number } {
  const h = historyForCurrentBlock(host);
  const past = [
    ...host.wsUndo.map(() => ({ label: 'Block list change' })),
    ...h.undo.map((sn) => ({ label: 'Edit', at: sn.at, parts: sn.elements.length })),
  ];
  return { past, future: h.redo.length + host.wsRedo.length };
}

export function pushBlockUndo(host: HistoryStoreHost): void {
  host.pulseActivity('edit');
  host.scheduleAutosave();
  const h = historyForCurrentBlock(host);
  const snap: ProjectSnapshot = { ...cloneProjectSnapshot(host.project), at: Date.now() };
  shareUnchangedLayers(snap, h.undo.at(-1));
  h.undo.push(snap);
  if (h.undo.length > 30) h.undo.shift();
  trimUndoToBudget(h.undo);
  h.redo = [];
  host.wsRedo = [];
}

/**
 * Cheap workspace snapshot: only the active block is deep-cloned (elements and texture buffers); the others are
 * kept by reference with a copied `meta`. Paint/geometry edits of other blocks have their own per-block history.
 */
export function lightWorkspaceSnapshot(host: HistoryStoreHost): WorkspaceSnapshot {
  const active = host.activeBlockIndex;
  return {
    projects: host.workspace.projects.map((p, i) => (i === active ? cloneStudioProject(p) : { ...p, meta: { ...p.meta } })),
    activeBlockIndex: active,
    selectedPartId: host.selectedPartId,
  };
}

export function pushWorkspaceUndoOnHost(host: HistoryStoreHost): void {
  host.wsUndo.push(lightWorkspaceSnapshot(host));
  if (host.wsUndo.length > 15) host.wsUndo.shift();
  host.wsRedo = [];
}

export function populateEntityBaselines(
  host: Pick<HistoryStoreHost, 'entityBaseline' | 'entities'>,
  overwrite: boolean,
): void {
  const b = host.entityBaseline;
  if (overwrite) b.clear();
  const put = (kind: string, id: string, v: unknown) => {
    const key = `${kind}:${id}`;
    if (overwrite || !b.has(key)) b.set(key, JSON.stringify(v ?? null));
  };
  const e = host.entities;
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
  for (const [rel, v] of e.structures) put('generation', `structure:${rel}`, v);
  if (e.shipPhysics) put('meta', 'ships.json', e.shipPhysics);
  for (const [id, v] of e.presets) put('meta', `preset:${id}`, v);
  for (const [rel, v] of e.languages) put('file', `lang:${rel}`, v);
  for (const [id, v] of e.tutorials) put('tutorial', id, v);
  if (e.packConfig) put('pack', 'config', e.packConfig);
}

export function pushEntityChangeOnHost<T>(
  host: HistoryStoreHost,
  entry: Omit<EntityHistoryEntry<T>, 'timestamp'>,
): void {
  const key = `${entry.kind}:${entry.entityId}`;
  const beforeJson = JSON.stringify(entry.before ?? null);
  const afterJson = JSON.stringify(entry.after ?? null);
  const known = host.entityBaseline.get(key);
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
    host.entityBaseline.set(`${entry.kind}:${entry.previousEntityId}`, 'null');
    if (entry.previousFilePath) {
      host.dirtyFiles.add(entry.previousFilePath.replace(/\\/g, '/'));
    }
  }
  host.entityBaseline.set(key, afterJson);
  const fullEntry: EntityHistoryEntry = {
    ...entry,
    timestamp: Date.now(),
  };
  host.entityUndo.push(fullEntry);
  if (host.entityUndo.length > 50) host.entityUndo.shift();
  host.entityRedo = [];
  host.markDirty(entry.filePath, entry.kind);
}

export function canUndoOnHost(host: HistoryStoreHost, scope?: 'studio' | 'mod'): boolean {
  return (scope !== 'studio' && host.entityUndo.length > 0) || historyForCurrentBlock(host).undo.length > 0 || host.wsUndo.length > 0;
}

export function canRedoOnHost(host: HistoryStoreHost, scope?: 'studio' | 'mod'): boolean {
  return (scope !== 'studio' && host.entityRedo.length > 0) || historyForCurrentBlock(host).redo.length > 0 || host.wsRedo.length > 0;
}

export function applyBlockSnapshot(host: HistoryStoreHost, snap: ProjectSnapshot): void {
  host.project.elements = JSON.parse(JSON.stringify(snap.elements)) as StudioElement[];
  if (snap.textures?.length) {
    const restored = cloneTextureSlots({
      ...host.project,
      textures: snap.textures,
      texture: snap.textures[snap.activeTexture ?? 0] ?? snap.textures[0]!,
    });
    host.project.textures = restored.textures;
    host.project.texture = restored.texture;
  } else {
    host.project.textures = undefined;
    host.project.texture = {
      width: snap.width,
      height: snap.height,
      on: snap.on.slice(),
      off: snap.off.slice(),
      em: snap.em.slice(),
    };
  }
  if ('cubeMapping' in snap) {
    if (snap.cubeMapping) host.project.meta.cubeMapping = snap.cubeMapping;
    else delete host.project.meta.cubeMapping;
  }
  if (!host.project.elements.some((e) => e.id === host.selectedPartId)) {
    host.selectedPartId = host.project.elements[0]?.id ?? null;
  }
  host.notify('paint');
}

export function applyWorkspaceSnapshotOnHost(host: HistoryStoreHost, snap: WorkspaceSnapshot): void {
  host.workspace.projects = snap.projects.slice();
  host.activeBlockIndex = Math.max(0, Math.min(snap.activeBlockIndex, host.workspace.projects.length - 1));
  host.selectedPartId = snap.selectedPartId;
  if (!host.project.elements.some((e) => e.id === host.selectedPartId)) {
    host.selectedPartId = host.project.elements[0]?.id ?? null;
  }
  host.activeLayer = 'on';
  host.notify('workspace');
}

export function applyEntitySnapshotOnHost(
  host: Pick<HistoryStoreHost, 'entities' | 'workspace'>,
  kind: StudioChangeKind,
  entityId: string,
  value: unknown,
): void {
  const cloned = value === undefined || value === null ? null : (JSON.parse(JSON.stringify(value)) as unknown);
  switch (kind) {
    case 'item':
      if (entityId === 'order') {
        host.entities.itemOrder = Array.isArray(cloned) ? (cloned as string[]) : [];
      } else if (cloned === null) {
        host.entities.items.delete(entityId);
        const idx = host.entities.itemOrder.indexOf(entityId);
        if (idx >= 0) host.entities.itemOrder.splice(idx, 1);
      } else {
        host.entities.items.set(entityId, cloned as ItemJSON);
        if (!host.entities.itemOrder.includes(entityId)) {
          host.entities.itemOrder.push(entityId);
        }
      }
      break;
    case 'projectile':
      if (cloned === null) host.entities.projectiles.delete(entityId);
      else host.entities.projectiles.set(entityId, cloned as ProjectileJSON);
      break;
    case 'recipe':
      if (entityId === 'categories') {
        host.entities.categories = (cloned as CraftingCategories) ?? null;
      } else if (entityId.startsWith('machine:')) {
        const type = entityId.slice('machine:'.length);
        if (cloned === null) host.entities.machineRecipes.delete(type);
        else host.entities.machineRecipes.set(type, cloned as MachineRecipeCatalog);
      } else {
        if (cloned === null) host.entities.blueprints.delete(entityId);
        else host.entities.blueprints.set(entityId, cloned as BlueprintJSON);
      }
      break;
    case 'disassembly':
      if (entityId === 'config') {
        host.entities.disassemblyConfig = cloned as DisassemblyConfig | null;
        host.entities.disassemblyItems.clear();
        for (const item of host.entities.disassemblyConfig?.Items ?? []) {
          if (item && item.Item) host.entities.disassemblyItems.set(item.Item, item);
        }
      } else if (cloned === null) {
        host.entities.disassemblyItems.delete(entityId);
      } else {
        host.entities.disassemblyItems.set(entityId, cloned as DisassemblyItemJSON);
      }
      break;
    case 'loot':
      if (cloned === null) host.entities.lootTables.delete(entityId);
      else host.entities.lootTables.set(entityId, cloned as LootTable);
      break;
    case 'mob':
      if (cloned === null) host.entities.mobs.delete(entityId);
      else host.entities.mobs.set(entityId, cloned as MobJSON);
      break;
    case 'generation':
      if (entityId === 'generator') host.entities.generatorSettings = cloned as GeneratorSettings | null;
      else if (entityId.startsWith('structure:')) {
        const rel = entityId.slice('structure:'.length);
        if (cloned === null) host.entities.structures.delete(rel);
        else host.entities.structures.set(rel, cloned as Record<string, unknown>);
        host.workspace.structures = host.entities.structures;
      } else if (entityId.startsWith('biome:')) {
        const id = entityId.slice(6);
        if (cloned === null) host.entities.biomes.delete(id);
        else host.entities.biomes.set(id, cloned as BiomeConfig);
      } else {
        if (cloned === null) host.entities.asteroids.delete(entityId);
        else host.entities.asteroids.set(entityId, cloned as AsteroidConfig);
      }
      break;
    case 'tutorial':
      if (cloned === null) host.entities.tutorials.delete(entityId);
      else host.entities.tutorials.set(entityId, cloned as TutorialJSON);
      break;
    case 'player':
      if (entityId === 'game_modes') {
        host.entities.gameModes = Array.isArray(cloned) ? (cloned as GameMode[]) : [];
      } else if (entityId.startsWith('mode_')) {
        const modeKey = entityId.slice('mode_'.length);
        const idx = host.entities.gameModes.findIndex((m) => m.Key === modeKey);
        if (cloned === null) {
          if (idx >= 0) host.entities.gameModes.splice(idx, 1);
        } else {
          const modeVal = cloned as GameMode;
          if (idx >= 0) host.entities.gameModes[idx] = modeVal;
          else host.entities.gameModes.push(modeVal);
        }
      } else {
        host.entities.player = cloned as PlayerSpawnParameters | null;
      }
      break;
    case 'pack':
      host.entities.packConfig = cloned as PackConfig | null;
      break;
    case 'meta':
      if (entityId === 'ships.json') {
        host.entities.shipPhysics = (cloned as Record<string, unknown> | null) ?? null;
        host.workspace.shipPhysics = host.entities.shipPhysics;
      } else if (entityId.startsWith('preset:')) {
        const presetId = entityId.slice('preset:'.length);
        if (cloned === null) host.entities.presets.delete(presetId);
        else host.entities.presets.set(presetId, cloned as Record<string, unknown>);
        host.workspace.presets = host.entities.presets;
      } else if (cloned && typeof cloned === 'object') {
        const m = cloned as Record<string, unknown>;
        if (m.Version) host.workspace.version = String(m.Version);
        if (m.ModName) host.workspace.modName = String(m.ModName);
        if (m.Description) host.workspace.description = String(m.Description);
        if (m.Author) host.workspace.author = String(m.Author);
      }
      break;
    case 'file':
      if (entityId.startsWith('lang:')) {
        const rel = entityId.slice('lang:'.length);
        if (cloned === null) host.entities.languages.delete(rel);
        else host.entities.languages.set(rel, cloned as Record<string, unknown>);
        host.workspace.languages = host.entities.languages;
      }
      break;
  }
}

export function undoOnHost(host: HistoryStoreHost, scope?: 'studio' | 'mod'): boolean {
  host.pulseActivity('undo');
  if (scope !== 'studio' && host.entityUndo.length > 0) {
    return undoEntityOnHost(host);
  }
  const h = historyForCurrentBlock(host);
  const prev = h.undo.pop();
  if (prev) {
    const now = cloneProjectSnapshot(host.project);
    shareUnchangedLayers(now, prev);
    h.redo.push(now);
    trimUndoToBudget(h.redo);
    applyBlockSnapshot(host, prev);
    return true;
  }
  const wsPrev = host.wsUndo.pop();
  if (!wsPrev) return false;
  host.wsRedo.push(lightWorkspaceSnapshot(host));
  applyWorkspaceSnapshotOnHost(host, wsPrev);
  return true;
}

export function redoOnHost(host: HistoryStoreHost, scope?: 'studio' | 'mod'): boolean {
  host.pulseActivity('redo');
  if (scope !== 'studio' && host.entityRedo.length > 0) {
    return redoEntityOnHost(host);
  }
  const h = historyForCurrentBlock(host);
  const next = h.redo.pop();
  if (next) {
    const now = cloneProjectSnapshot(host.project);
    shareUnchangedLayers(now, next);
    h.undo.push(now);
    trimUndoToBudget(h.undo);
    applyBlockSnapshot(host, next);
    return true;
  }
  const wsNext = host.wsRedo.pop();
  if (!wsNext) return false;
  host.wsUndo.push(lightWorkspaceSnapshot(host));
  applyWorkspaceSnapshotOnHost(host, wsNext);
  return true;
}

export function captureMigrationStoreSnapshotOnHost(host: HistoryStoreHost): MigrationStoreSnapshot {
  const ws = host.workspace;
  return {
    targetVersion: host.targetVersion ?? ws.targetVersion ?? DEFAULT_VERSION_ID,
    versionNotice: host.versionNotice ?? ws.versionNotice ?? null,
    workspaceVersion: ws.version,
    config: ws.config && typeof ws.config === 'object' ? (JSON.parse(JSON.stringify(ws.config)) as Record<string, unknown>) : {},
    projects: ws.projects.map((p) => ({
      blockId: p.meta.blockId,
      rawBlockJson:
        p.meta.rawBlockJson && typeof p.meta.rawBlockJson === 'object'
          ? (JSON.parse(JSON.stringify(p.meta.rawBlockJson)) as Record<string, unknown>)
          : undefined,
      door:
        p.meta.door && typeof p.meta.door === 'object'
          ? (JSON.parse(JSON.stringify(p.meta.door)) as Record<string, unknown>)
          : undefined,
      drop: p.meta.drop,
      ingredients: p.meta.ingredients.map((g) => ({ ...g })),
    })),
    items: Array.from(host.entities.items.entries()).map(([id, raw]) => [
      id,
      JSON.parse(JSON.stringify(raw)) as ItemJSON,
    ]),
    itemOrder: host.entities.itemOrder.slice(),
    itemSpriteByItem: { ...host.entities.itemSpriteByItem },
    blueprints: Array.from(host.entities.blueprints.entries()).map(([id, bp]) => [
      id,
      JSON.parse(JSON.stringify(bp)) as BlueprintJSON,
    ]),
    lootTables: Array.from(host.entities.lootTables.entries()).map(([id, lt]) => [
      id,
      JSON.parse(JSON.stringify(lt)) as LootTable,
    ]),
    disassemblyConfig: host.entities.disassemblyConfig
      ? (JSON.parse(JSON.stringify(host.entities.disassemblyConfig)) as DisassemblyConfig)
      : null,
    disassemblyItems: Array.from(host.entities.disassemblyItems.entries()).map(([id, it]) => [
      id,
      JSON.parse(JSON.stringify(it)) as DisassemblyItemJSON,
    ]),
    dirtyFiles: Array.from(host.dirtyFiles),
    globalDirty: Boolean(host._globalDirty),
  };
}

export function restoreMigrationStoreSnapshotOnHost(host: HistoryStoreHost, snap: MigrationStoreSnapshot): void {
  const ws = host.workspace;
  host.targetVersion = snap.targetVersion;
  host.versionNotice = snap.versionNotice;
  ws.targetVersion = snap.targetVersion;
  ws.versionNotice = snap.versionNotice ?? undefined;
  ws.version = snap.workspaceVersion;
  ws.config = JSON.parse(JSON.stringify(snap.config)) as Record<string, unknown>;

  const count = Math.min(ws.projects.length, snap.projects.length);
  for (let i = 0; i < count; i++) {
    const proj = ws.projects[i]!;
    const pSnap = snap.projects[i]!;
    if (proj.meta.blockId !== pSnap.blockId) {
      const prevId = proj.meta.blockId;
      renameProjectBlockIdOnHost(host, proj, pSnap.blockId);
      host.invalidateIcon(prevId);
      host.invalidateIcon(pSnap.blockId);
    }
    proj.meta.rawBlockJson = pSnap.rawBlockJson
      ? (JSON.parse(JSON.stringify(pSnap.rawBlockJson)) as Record<string, unknown>)
      : undefined;
    proj.meta.door = pSnap.door ? (JSON.parse(JSON.stringify(pSnap.door)) as Record<string, unknown>) : undefined;
    proj.meta.drop = pSnap.drop;
    proj.meta.ingredients = pSnap.ingredients.map((g) => ({ ...g }));
    proj.meta.version = snap.workspaceVersion;
  }

  for (const oldId of host.entities.items.keys()) host.invalidateIcon(oldId);
  host.entities.items = new Map(
    snap.items.map(([id, raw]) => [id, JSON.parse(JSON.stringify(raw)) as ItemJSON]),
  );
  for (const newId of host.entities.items.keys()) host.invalidateIcon(newId);
  host.entities.itemOrder = snap.itemOrder.slice();
  host.entities.itemSpriteByItem = { ...snap.itemSpriteByItem };

  host.entities.blueprints = new Map(
    snap.blueprints.map(([id, bp]) => [id, JSON.parse(JSON.stringify(bp)) as BlueprintJSON]),
  );
  host.entities.lootTables = new Map(
    snap.lootTables.map(([id, lt]) => [id, JSON.parse(JSON.stringify(lt)) as LootTable]),
  );
  host.entities.disassemblyConfig = snap.disassemblyConfig
    ? (JSON.parse(JSON.stringify(snap.disassemblyConfig)) as DisassemblyConfig)
    : null;
  host.entities.disassemblyItems = new Map(
    snap.disassemblyItems.map(([id, it]) => [id, JSON.parse(JSON.stringify(it)) as DisassemblyItemJSON]),
  );

  if ('fieldSchema' in host) {
    host.fieldSchema = createFieldSchemaRegistry();
    host.fieldHelpLoadedFromInstall = false;
    const ver = snap.targetVersion;
    void loadCachedFieldHelpForVersion(ver)
      .then((bytes) => {
        if (!bytes || host.targetVersion !== ver) return;
        host.entities.installResources.set('Resources/Editor/field-help.json', bytes);
        host.workspace.installResources = host.entities.installResources;
        host.fieldSchema = createFieldSchemaRegistry(parseFieldHelpFile(new TextDecoder().decode(bytes)));
        host.fieldHelpLoadedFromInstall = true;
        host.notify('resources');
      })
      .catch(() => {});
  }

  populateEntityBaselines(host, true);
  host.notify('workspace', { entityId: MIGRATION_HISTORY_ENTITY_ID, action: 'update' });
  host.notify('meta', { filePath: 'config.json', action: 'update' });
  host.dirtyFiles = new Set(snap.dirtyFiles);
  if ('_globalDirty' in host) {
    host._globalDirty = snap.globalDirty;
  }
  if (host.sessionListeners) {
    for (const fn of host.sessionListeners) fn();
  }
}

export function undoEntityOnHost(host: HistoryStoreHost): boolean {
  const entry = host.entityUndo.pop();
  if (!entry) return false;
  host.entityRedo.push(entry);
  if (entry.kind === 'workspace' && entry.entityId === MIGRATION_HISTORY_ENTITY_ID) {
    restoreMigrationStoreSnapshotOnHost(host, entry.before as MigrationStoreSnapshot);
    return true;
  }
  if (entry.previousEntityId && entry.previousEntityId !== entry.entityId) {
    const prevOrderIdx = entry.kind === 'item' ? host.entities.itemOrder.indexOf(entry.entityId) : -1;
    if (entry.kind === 'item' && Object.prototype.hasOwnProperty.call(host.entities.itemSpriteByItem, entry.entityId)) {
      host.entities.itemSpriteByItem[entry.previousEntityId] = host.entities.itemSpriteByItem[entry.entityId]!;
      delete host.entities.itemSpriteByItem[entry.entityId];
    }
    host.entityBaseline.set(`${entry.kind}:${entry.entityId}`, 'null');
    applyEntitySnapshotOnHost(host, entry.kind, entry.entityId, null);
    host.entityBaseline.set(`${entry.kind}:${entry.previousEntityId}`, JSON.stringify(entry.before ?? null));
    applyEntitySnapshotOnHost(host, entry.kind, entry.previousEntityId, entry.before);
    if (prevOrderIdx >= 0) {
      const curIdx = host.entities.itemOrder.indexOf(entry.previousEntityId);
      if (curIdx >= 0) host.entities.itemOrder.splice(curIdx, 1);
      host.entities.itemOrder.splice(prevOrderIdx, 0, entry.previousEntityId);
    }
    host.notify(entry.kind, {
      entityId: entry.previousEntityId,
      filePath: entry.previousFilePath ?? entry.filePath,
      action: 'update',
      payload: entry.before,
    });
    return true;
  }
  host.entityBaseline.set(`${entry.kind}:${entry.entityId}`, JSON.stringify(entry.before ?? null));
  applyEntitySnapshotOnHost(host, entry.kind, entry.entityId, entry.before);
  host.notify(entry.kind, {
    entityId: entry.before == null ? undefined : entry.entityId,
    filePath: entry.filePath,
    action: entry.before == null ? 'delete' : 'update',
    payload: entry.before,
  });
  return true;
}

export function redoEntityOnHost(host: HistoryStoreHost): boolean {
  const entry = host.entityRedo.pop();
  if (!entry) return false;
  host.entityUndo.push(entry);
  if (entry.kind === 'workspace' && entry.entityId === MIGRATION_HISTORY_ENTITY_ID) {
    restoreMigrationStoreSnapshotOnHost(host, entry.after as MigrationStoreSnapshot);
    return true;
  }
  if (entry.previousEntityId && entry.previousEntityId !== entry.entityId) {
    const prevOrderIdx = entry.kind === 'item' ? host.entities.itemOrder.indexOf(entry.previousEntityId) : -1;
    if (entry.kind === 'item' && Object.prototype.hasOwnProperty.call(host.entities.itemSpriteByItem, entry.previousEntityId)) {
      host.entities.itemSpriteByItem[entry.entityId] = host.entities.itemSpriteByItem[entry.previousEntityId]!;
      delete host.entities.itemSpriteByItem[entry.previousEntityId];
    }
    host.entityBaseline.set(`${entry.kind}:${entry.previousEntityId}`, 'null');
    applyEntitySnapshotOnHost(host, entry.kind, entry.previousEntityId, null);
    host.entityBaseline.set(`${entry.kind}:${entry.entityId}`, JSON.stringify(entry.after ?? null));
    applyEntitySnapshotOnHost(host, entry.kind, entry.entityId, entry.after);
    if (prevOrderIdx >= 0) {
      const curIdx = host.entities.itemOrder.indexOf(entry.entityId);
      if (curIdx >= 0) host.entities.itemOrder.splice(curIdx, 1);
      host.entities.itemOrder.splice(prevOrderIdx, 0, entry.entityId);
    }
    host.notify(entry.kind, {
      entityId: entry.entityId,
      filePath: entry.filePath,
      action: 'update',
      payload: entry.after,
    });
    return true;
  }
  host.entityBaseline.set(`${entry.kind}:${entry.entityId}`, JSON.stringify(entry.after ?? null));
  applyEntitySnapshotOnHost(host, entry.kind, entry.entityId, entry.after);
  host.notify(entry.kind, {
    entityId: entry.after == null ? undefined : entry.entityId,
    filePath: entry.filePath,
    action: entry.after == null ? 'delete' : 'update',
    payload: entry.after,
  });
  return true;
}

export function renameItemOnHost(
  host: HistoryStoreHost,
  oldId: string,
  newId: string,
  description?: string,
): boolean {
  const cur = host.entities.items.get(oldId);
  if (!cur || !newId || oldId === newId || host.entities.items.has(newId)) return false;
  const before = JSON.parse(JSON.stringify(cur)) as ItemJSON;
  const after: ItemJSON = { ...(JSON.parse(JSON.stringify(cur)) as ItemJSON), ID: newId };
  host.entities.items.delete(oldId);
  host.entities.items.set(newId, after);
  const orderIdx = host.entities.itemOrder.indexOf(oldId);
  if (orderIdx >= 0) host.entities.itemOrder[orderIdx] = newId;
  else host.entities.itemOrder.push(newId);
  if (Object.prototype.hasOwnProperty.call(host.entities.itemSpriteByItem, oldId)) {
    host.entities.itemSpriteByItem[newId] = host.entities.itemSpriteByItem[oldId]!;
    delete host.entities.itemSpriteByItem[oldId];
  }
  host.invalidateIcon(oldId);
  host.invalidateIcon(newId);
  const cat = after.Category ?? 'Materials';
  const prevCat = before.Category ?? 'Materials';
  pushEntityChangeOnHost(host, {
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

export function updatePackConfigOnHost(
  host: HistoryStoreHost,
  nextConfig: PackConfig,
  description = 'Update pack.json',
): void {
  const prev = host.entities.packConfig
    ? (JSON.parse(JSON.stringify(host.entities.packConfig)) as PackConfig)
    : null;
  if (prev && !host.entityBaseline.has('pack:config')) {
    host.entityBaseline.set('pack:config', JSON.stringify(prev));
  }
  const after = JSON.parse(JSON.stringify(nextConfig)) as PackConfig;
  host.entities.packConfig = after;
  pushEntityChangeOnHost(host, {
    kind: 'pack',
    entityId: 'config',
    filePath: 'pack.json',
    description,
    before: prev,
    after,
  });
}

export function normalizeStructureRelPath(relPath: string): string {
  const clean = relPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/^Structures\//i, '');
  if (!clean) return '';
  return clean.endsWith('.json') ? clean : `${clean}.json`;
}

export function normalizePresetId(idOrPath: string): string {
  const clean = idOrPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/^Presets\//i, '').replace(/\.json$/i, '');
  if (!clean) return '';
  const parts = clean.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

export function normalizeLanguageRelPath(relPath: string): string {
  const clean = relPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/^Languages\//i, '');
  if (!clean) return '';
  return clean.endsWith('.json') ? clean : `${clean}.json`;
}

export function setStructureOnHost(
  host: HistoryStoreHost,
  relPath: string,
  data: Record<string, unknown>,
  description?: string,
): void {
  const key = normalizeStructureRelPath(relPath);
  if (!key) return;
  const cur = host.entities.structures.get(key);
  const before = cur ? (JSON.parse(JSON.stringify(cur)) as Record<string, unknown>) : null;
  const after = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  host.entities.structures.set(key, after);
  host.workspace.structures = host.entities.structures;
  host.entities.rawFiles.delete(`Structures/${key}`);
  pushEntityChangeOnHost(host, {
    kind: 'generation',
    entityId: `structure:${key}`,
    filePath: `Structures/${key}`,
    description: description ?? `Update structure ${key}`,
    before,
    after,
  });
}

export function deleteStructureOnHost(
  host: HistoryStoreHost,
  relPath: string,
  description?: string,
): void {
  const key = normalizeStructureRelPath(relPath);
  if (!key) return;
  const cur = host.entities.structures.get(key);
  if (!cur) return;
  const before = JSON.parse(JSON.stringify(cur)) as Record<string, unknown>;
  host.entities.structures.delete(key);
  host.workspace.structures = host.entities.structures;
  host.entities.rawFiles.delete(`Structures/${key}`);
  if (host.workspace.extraFiles instanceof Map) {
    host.workspace.extraFiles.delete(`Structures/${key}`);
  }
  pushEntityChangeOnHost(host, {
    kind: 'generation',
    entityId: `structure:${key}`,
    filePath: `Structures/${key}`,
    description: description ?? `Delete structure ${key}`,
    before,
    after: null,
  });
}

export function setShipPhysicsOnHost(
  host: HistoryStoreHost,
  data: Record<string, unknown> | null,
  description = 'Update ships.json',
): void {
  const cur = host.entities.shipPhysics;
  const before = cur ? (JSON.parse(JSON.stringify(cur)) as Record<string, unknown>) : null;
  const after = data ? (JSON.parse(JSON.stringify(data)) as Record<string, unknown>) : null;
  host.entities.shipPhysics = after;
  host.workspace.shipPhysics = after;
  host.entities.rawFiles.delete('ships.json');
  if (after === null && host.workspace.extraFiles instanceof Map) {
    host.workspace.extraFiles.delete('ships.json');
  }
  pushEntityChangeOnHost(host, {
    kind: 'meta',
    entityId: 'ships.json',
    filePath: 'ships.json',
    description,
    before,
    after,
  });
}

export function setPresetOnHost(
  host: HistoryStoreHost,
  id: string,
  data: Record<string, unknown>,
  description?: string,
): void {
  const cleanId = normalizePresetId(id);
  if (!cleanId) return;
  const cur = host.entities.presets.get(cleanId);
  const before = cur ? (JSON.parse(JSON.stringify(cur)) as Record<string, unknown>) : null;
  const after = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  host.entities.presets.set(cleanId, after);
  host.workspace.presets = host.entities.presets;
  host.entities.rawFiles.delete(`Presets/${cleanId}/${cleanId}.json`);
  pushEntityChangeOnHost(host, {
    kind: 'meta',
    entityId: `preset:${cleanId}`,
    filePath: `Presets/${cleanId}/${cleanId}.json`,
    description: description ?? `Update preset ${cleanId}`,
    before,
    after,
  });
}

export function deletePresetOnHost(
  host: HistoryStoreHost,
  id: string,
  description?: string,
): void {
  const cleanId = normalizePresetId(id);
  if (!cleanId) return;
  const cur = host.entities.presets.get(cleanId);
  if (!cur) return;
  const before = JSON.parse(JSON.stringify(cur)) as Record<string, unknown>;
  host.entities.presets.delete(cleanId);
  host.workspace.presets = host.entities.presets;
  host.entities.rawFiles.delete(`Presets/${cleanId}/${cleanId}.json`);
  if (host.workspace.extraFiles instanceof Map) {
    host.workspace.extraFiles.delete(`Presets/${cleanId}/${cleanId}.json`);
  }
  pushEntityChangeOnHost(host, {
    kind: 'meta',
    entityId: `preset:${cleanId}`,
    filePath: `Presets/${cleanId}/${cleanId}.json`,
    description: description ?? `Delete preset ${cleanId}`,
    before,
    after: null,
  });
}

export function setLanguageFileOnHost(
  host: HistoryStoreHost,
  relPath: string,
  data: Record<string, unknown>,
  description?: string,
): void {
  const key = normalizeLanguageRelPath(relPath);
  if (!key) return;
  const cur = host.entities.languages.get(key);
  const before = cur ? (JSON.parse(JSON.stringify(cur)) as Record<string, unknown>) : null;
  const after = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  host.entities.languages.set(key, after);
  host.workspace.languages = host.entities.languages;
  host.entities.rawFiles.delete(`Languages/${key}`);
  pushEntityChangeOnHost(host, {
    kind: 'file',
    entityId: `lang:${key}`,
    filePath: `Languages/${key}`,
    description: description ?? `Update language catalog ${key}`,
    before,
    after,
  });
}

export function deleteLanguageFileOnHost(
  host: HistoryStoreHost,
  relPath: string,
  description?: string,
): void {
  const key = normalizeLanguageRelPath(relPath);
  if (!key) return;
  const cur = host.entities.languages.get(key);
  if (!cur) return;
  const before = JSON.parse(JSON.stringify(cur)) as Record<string, unknown>;
  host.entities.languages.delete(key);
  host.workspace.languages = host.entities.languages;
  host.entities.rawFiles.delete(`Languages/${key}`);
  if (host.workspace.extraFiles instanceof Map) {
    host.workspace.extraFiles.delete(`Languages/${key}`);
  }
  pushEntityChangeOnHost(host, {
    kind: 'file',
    entityId: `lang:${key}`,
    filePath: `Languages/${key}`,
    description: description ?? `Delete language catalog ${key}`,
    before,
    after: null,
  });
}
