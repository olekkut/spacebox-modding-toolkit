// Per-block 3D Studio undo/redo, workspace block-list undo/redo, and multi-entity JSON undo/redo
// with baseline diffing for StudioStore.

import {
  cloneTextureSlots,
  type StudioElement,
  type StudioProject,
  type TextureLayer,
} from '../../core/model-studio';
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
import {
  cloneProjectSnapshot,
  cloneStudioProject,
  type EntityHistoryEntry,
  type GameSetEntities,
  type ProjectSnapshot,
  type StudioChangeDetail,
  type StudioChangeKind,
  type WorkspaceSnapshot,
} from './store-types-and-autosave';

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
  h.undo.push({ ...cloneProjectSnapshot(host.project), at: Date.now() });
  if (h.undo.length > 30) h.undo.shift();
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
      else if (entityId.startsWith('biome:')) {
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
      if (cloned && typeof cloned === 'object') {
        const m = cloned as Record<string, unknown>;
        if (m.Version) host.workspace.version = String(m.Version);
        if (m.ModName) host.workspace.modName = String(m.ModName);
        if (m.Description) host.workspace.description = String(m.Description);
        if (m.Author) host.workspace.author = String(m.Author);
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
    h.redo.push(cloneProjectSnapshot(host.project));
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
    h.undo.push(cloneProjectSnapshot(host.project));
    applyBlockSnapshot(host, next);
    return true;
  }
  const wsNext = host.wsRedo.pop();
  if (!wsNext) return false;
  host.wsUndo.push(lightWorkspaceSnapshot(host));
  applyWorkspaceSnapshotOnHost(host, wsNext);
  return true;
}

export function undoEntityOnHost(host: HistoryStoreHost): boolean {
  const entry = host.entityUndo.pop();
  if (!entry) return false;
  host.entityRedo.push(entry);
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
