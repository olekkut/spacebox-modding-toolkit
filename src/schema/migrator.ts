// Pure, non-mutating, idempotent Spacebox workspace migrator (0.1.5.1 -> 0.1.6).
// Zero DOM or Three.js imports.

import { DEFAULT_ID_RENAMES_016, compareVersions, type IdRenameEntry, type SpaceboxVersionId } from './versions';
import { hasNative016DoorSemantics, type SchemaEntityType, type WorkspaceValidationInput } from './validator';

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function findCiKey(obj: Record<string, unknown>, key: string): string | undefined {
  const lk = key.toLowerCase();
  for (const k of Object.keys(obj)) {
    if (k.toLowerCase() === lk) return k;
  }
  return undefined;
}

function readCi(obj: Record<string, unknown>, key: string): unknown {
  const hit = findCiKey(obj, key);
  return hit !== undefined ? obj[hit] : undefined;
}

function setCi(obj: Record<string, unknown>, key: string, val: unknown): void {
  const existing = findCiKey(obj, key);
  const targetKey = existing ?? key;
  if (targetKey === '__proto__' || targetKey === 'constructor' || targetKey === 'prototype') return;
  obj[targetKey] = val;
}

function deleteCi(obj: Record<string, unknown>, key: string): void {
  const lk = key.toLowerCase();
  for (const k of Object.keys(obj)) {
    if (k.toLowerCase() === lk && k !== '__proto__') delete obj[k];
  }
}

function cloneDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Uint8Array) return value.slice() as unknown as T;
  if (value instanceof Map) {
    const out = new Map();
    for (const [k, v] of value.entries()) out.set(cloneDeep(k), cloneDeep(v));
    return out as unknown as T;
  }
  if (value instanceof Set) {
    const out = new Set();
    for (const v of value.values()) out.add(cloneDeep(v));
    return out as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneDeep(item)) as unknown as T;
  }
  const rec = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    const clonedVal = cloneDeep(v);
    if (k === '__proto__') {
      Object.defineProperty(out, k, {
        value: clonedVal,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else {
      out[k] = clonedVal;
    }
  }
  return out as T;
}

export interface MigrationChange {
  kind: 'rename-id' | 'update-field' | 'add-field' | 'remove-field' | 'notice';
  entityType: SchemaEntityType | 'recipe';
  entityId: string;
  field?: string;
  fromValue?: unknown;
  toValue?: unknown;
  description: string;
}

export interface MigrationPreview {
  from: SpaceboxVersionId;
  to: SpaceboxVersionId;
  supported: boolean;
  changes: MigrationChange[];
  warnings: string[];
}

export interface MigrationWorkspaceInput extends WorkspaceValidationInput {
  targetVersion?: SpaceboxVersionId;
  blueprints?: Array<{ id: string; raw: Record<string, unknown> }>;
}

export interface MigrationResult<T = MigrationWorkspaceInput> {
  from: SpaceboxVersionId;
  to: SpaceboxVersionId;
  supported: boolean;
  applied: boolean;
  workspace: T;
  changes: MigrationChange[];
  warnings: string[];
}

/** Returns true if a structured migration path exists between `from` and `to`. */
export function canMigrate(from: SpaceboxVersionId, to: SpaceboxVersionId): boolean {
  return from === '0.1.5.1' && to === '0.1.6';
}

function rewriteQualId(rawId: string, renameMap: ReadonlyMap<string, IdRenameEntry>): { renamed: string | null; removed: boolean; entry?: IdRenameEntry } {
  const trimmed = rawId.trim();
  if (!trimmed) return { renamed: null, removed: false };
  const colonIdx = trimmed.indexOf(':');
  const prefix = colonIdx >= 0 ? trimmed.slice(0, colonIdx) : '';
  if (prefix && prefix.toLowerCase() !== 'default') {
    return { renamed: null, removed: false };
  }
  const shortLower = (colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : trimmed).toLowerCase();
  const hit = renameMap.get(shortLower);
  if (!hit) return { renamed: null, removed: false };
  if (hit.newId === null) return { renamed: null, removed: true, entry: hit };
  const nextId = colonIdx >= 0 ? `${prefix}:${hit.newId}` : hit.newId;
  return { renamed: nextId, removed: false, entry: hit };
}

/**
 * Pure, non-mutating, idempotent workspace migration from `from` to `to` (`0.1.5.1 -> 0.1.6`).
 * Preserves all custom user fields while upgrading `config.json` version bounds, deprecated
 * `Door.AutoClose` / `Gravity.BlackHole` structures, and renamed `0.1.6` Default IDs.
 */
export function applyMigration<T extends MigrationWorkspaceInput = MigrationWorkspaceInput>(
  workspace: T,
  from: SpaceboxVersionId,
  to: SpaceboxVersionId,
): MigrationResult<T> {
  const cloned = cloneDeep(workspace);
  if (!canMigrate(from, to)) {
    return {
      from,
      to,
      supported: false,
      applied: false,
      workspace: cloned,
      changes: [],
      warnings:
        from === to
          ? [`Workspace is already targeting Spacebox ${to}.`]
          : [`Automatic migration from ${from} to ${to} is not supported yet.`],
    };
  }

  const changes: MigrationChange[] = [];
  const warnings: string[] = [];

  if (!isPlainRecord(cloned)) {
    return { from, to, supported: true, applied: false, workspace: cloned, changes, warnings };
  }

  const renameMap = new Map(DEFAULT_ID_RENAMES_016.map((r) => [r.oldId, r]));

  if ('targetVersion' in cloned && cloned.targetVersion !== undefined && cloned.targetVersion !== to) {
    const prevTarget = cloned.targetVersion;
    cloned.targetVersion = to;
    changes.push({
      kind: 'update-field',
      entityType: 'config',
      entityId: 'config.json',
      field: 'targetVersion',
      fromValue: prevTarget,
      toValue: to,
      description: `Switch workspace target profile from ${String(prevTarget)} to ${to}.`,
    });
  }

  // 1. config.json version bounds & starting item references
  if (isPlainRecord(cloned.config)) {
    const cfg = cloned.config;
    const extRaw = readCi(cfg, 'Extends');
    const isExt =
      (typeof extRaw === 'string' && extRaw.trim() !== '' && extRaw.trim().toLowerCase() !== 'empty') ||
      (Array.isArray(extRaw) && extRaw.some((x) => typeof x === 'string' && x.trim() !== '' && x.trim().toLowerCase() !== 'empty'));
    const isBase =
      (typeof extRaw === 'string' && extRaw.trim().toLowerCase() === 'empty') ||
      extRaw === '';

    const curMin = readCi(cfg, 'MinBaseVersion');
    const alreadyUpToDate = typeof curMin === 'string' && curMin.trim() !== '' && compareVersions(curMin, '0.1.6') >= 0;
    if (isExt && !alreadyUpToDate) {
      setCi(cfg, 'MinBaseVersion', '0.1.6');
      changes.push({
        kind: 'update-field',
        entityType: 'config',
        entityId: 'config.json',
        field: 'MinBaseVersion',
        fromValue: curMin ?? null,
        toValue: '0.1.6',
        description: 'Set config.json MinBaseVersion to "0.1.6".',
      });
    }

    const curMax = readCi(cfg, 'MaxBaseVersion');
    if (typeof curMax === 'string' && curMax.trim() !== '' && compareVersions(curMax, '0.1.6') < 0) {
      setCi(cfg, 'MaxBaseVersion', '0.1.6');
      changes.push({
        kind: 'update-field',
        entityType: 'config',
        entityId: 'config.json',
        field: 'MaxBaseVersion',
        fromValue: curMax,
        toValue: '0.1.6',
        description: 'Raise config.json MaxBaseVersion to "0.1.6".',
      });
    }

    const curVer = readCi(cfg, 'Version');
    if (isBase && typeof curVer === 'string' && /^v?0\.1\.5(?:\.\d+)?$/i.test(curVer.trim())) {
      setCi(cfg, 'Version', '0.1.6');
      changes.push({
        kind: 'update-field',
        entityType: 'config',
        entityId: 'config.json',
        field: 'Version',
        fromValue: curVer,
        toValue: '0.1.6',
        description: 'Update base GameSet config.json Version to "0.1.6".',
      });
    }

    const startItems = readCi(cfg, 'ItemsOnStart');
    if (Array.isArray(startItems)) {
      for (let i = 0; i < startItems.length; i++) {
        const entry = startItems[i];
        if (typeof entry === 'string') {
          const rw = rewriteQualId(entry, renameMap);
          if (rw.renamed) {
            startItems[i] = rw.renamed;
            changes.push({
              kind: 'rename-id',
              entityType: 'config',
              entityId: 'config.json',
              field: `ItemsOnStart[${i}]`,
              fromValue: entry,
              toValue: rw.renamed,
              description: `Update starting item "${entry}" -> "${rw.renamed}".`,
            });
          } else if (rw.removed && rw.entry) {
            warnings.push(`config.json ItemsOnStart[${i}] references removed Default ID "${rw.entry.oldId}".`);
          }
        } else if (isPlainRecord(entry)) {
          const itemVal = readCi(entry, 'Item') ?? readCi(entry, 'ID');
          if (typeof itemVal === 'string') {
            const rw = rewriteQualId(itemVal, renameMap);
            if (rw.renamed) {
              const keyName = findCiKey(entry, 'Item') ?? findCiKey(entry, 'ID') ?? 'Item';
              entry[keyName] = rw.renamed;
              changes.push({
                kind: 'rename-id',
                entityType: 'config',
                entityId: 'config.json',
                field: `ItemsOnStart[${i}].${keyName}`,
                fromValue: itemVal,
                toValue: rw.renamed,
                description: `Update starting item "${itemVal}" -> "${rw.renamed}".`,
              });
            } else if (rw.removed && rw.entry) {
              warnings.push(`config.json ItemsOnStart[${i}] references removed Default ID "${rw.entry.oldId}".`);
            }
          }
        }
      }
    }
  }

  // 2. Blocks: Default ID renames, Door.AutoClose -> Door.AutoCloseMode, Gravity.BlackHole boolean upgrade, Drop renames
  if (Array.isArray(cloned.blocks)) {
    for (const b of cloned.blocks) {
      if (!b || typeof b !== 'object' || typeof b.id !== 'string') continue;
      const origId = b.id;
      const colonIdx = origId.indexOf(':');
      const prefix = colonIdx >= 0 ? origId.slice(0, colonIdx) : '';
      const shortId = (colonIdx >= 0 ? origId.slice(colonIdx + 1) : origId).toLowerCase();
      const hit = (!prefix || prefix.toLowerCase() === 'default') ? renameMap.get(shortId) : undefined;
      if (hit && (hit.kind === 'block' || hit.kind === 'block+item')) {
        if (hit.newId) {
          const nextId = colonIdx >= 0 ? `${prefix}:${hit.newId}` : hit.newId;
          b.id = nextId;
          if (isPlainRecord(b.raw)) {
            setCi(b.raw, 'ID', hit.newId);
          }
          changes.push({
            kind: 'rename-id',
            entityType: 'block',
            entityId: origId,
            field: 'ID',
            fromValue: hit.oldId,
            toValue: hit.newId,
            description: `Rename block ID "${hit.oldId}" -> "${hit.newId}".`,
          });
        } else {
          warnings.push(`Block "${origId}" references removed Default ID "${hit.oldId}".`);
        }
      }

      if (isPlainRecord(b.raw)) {
        const door = readCi(b.raw, 'Door');
        if (isPlainRecord(door)) {
          const autoClose = readCi(door, 'AutoClose');
          if (autoClose === false && !hasNative016DoorSemantics(b.raw)) {
            deleteCi(door, 'AutoClose');
            setCi(door, 'AutoCloseMode', 'never');
            changes.push({
              kind: 'update-field',
              entityType: 'block',
              entityId: origId,
              field: 'Door.AutoCloseMode',
              fromValue: false,
              toValue: 'never',
              description: 'Convert Door.AutoClose: false to Door.AutoCloseMode: "never".',
            });
          }
        }

        const grav = readCi(b.raw, 'Gravity');
        if (isPlainRecord(grav)) {
          const bh = readCi(grav, 'BlackHole');
          if (typeof bh === 'boolean') {
            if (bh) {
              const upgradedBh = { Power: 9999, Delay: 6 };
              setCi(grav, 'BlackHole', upgradedBh);
              changes.push({
                kind: 'update-field',
                entityType: 'block',
                entityId: origId,
                field: 'Gravity.BlackHole',
                fromValue: true,
                toValue: upgradedBh,
                description: 'Upgrade boolean Gravity.BlackHole: true to 0.1.6 GravityBlackHoleJSON object.',
              });
            } else {
              deleteCi(grav, 'BlackHole');
              changes.push({
                kind: 'remove-field',
                entityType: 'block',
                entityId: origId,
                field: 'Gravity.BlackHole',
                fromValue: false,
                toValue: undefined,
                description: 'Remove legacy boolean Gravity.BlackHole: false.',
              });
            }
          }
        }

        const dropVal = readCi(b.raw, 'Drop');
        if (typeof dropVal === 'string') {
          const rw = rewriteQualId(dropVal, renameMap);
          if (rw.renamed) {
            setCi(b.raw, 'Drop', rw.renamed);
            changes.push({
              kind: 'rename-id',
              entityType: 'block',
              entityId: origId,
              field: 'Drop',
              fromValue: dropVal,
              toValue: rw.renamed,
              description: `Update block Drop "${dropVal}" -> "${rw.renamed}".`,
            });
          } else if (rw.removed && rw.entry) {
            warnings.push(`Block "${origId}" Drop references removed Default ID "${rw.entry.oldId}".`);
          }
        }
      }
    }
  }

  // 3. Items: Default ID renames & removed ID warnings
  if (Array.isArray(cloned.items)) {
    for (const it of cloned.items) {
      if (!it || typeof it !== 'object' || typeof it.id !== 'string') continue;
      const origId = it.id;
      const colonIdx = origId.indexOf(':');
      const prefix = colonIdx >= 0 ? origId.slice(0, colonIdx) : '';
      const shortId = (colonIdx >= 0 ? origId.slice(colonIdx + 1) : origId).toLowerCase();
      const hit = (!prefix || prefix.toLowerCase() === 'default') ? renameMap.get(shortId) : undefined;
      if (hit && (hit.kind === 'item' || hit.kind === 'block+item')) {
        if (hit.newId) {
          const nextId = colonIdx >= 0 ? `${prefix}:${hit.newId}` : hit.newId;
          it.id = nextId;
          if (isPlainRecord(it.raw)) {
            setCi(it.raw, 'ID', hit.newId);
          }
          changes.push({
            kind: 'rename-id',
            entityType: 'item',
            entityId: origId,
            field: 'ID',
            fromValue: hit.oldId,
            toValue: hit.newId,
            description: `Rename item ID "${hit.oldId}" -> "${hit.newId}".`,
          });
        } else {
          warnings.push(`Item "${origId}" references removed Default ID "${hit.oldId}".`);
        }
      }
    }
  }

  // 4. Optional Blueprints: Product.Item & Ingredients[].Item renames
  if (Array.isArray(cloned.blueprints)) {
    for (const bpEntry of cloned.blueprints) {
      if (!bpEntry || typeof bpEntry !== 'object' || typeof bpEntry.id !== 'string' || !isPlainRecord(bpEntry.raw)) {
        continue;
      }
      const origBpId = bpEntry.id;
      const prod = readCi(bpEntry.raw, 'Product');
      if (isPlainRecord(prod)) {
        const pItem = readCi(prod, 'Item');
        if (typeof pItem === 'string') {
          const rw = rewriteQualId(pItem, renameMap);
          if (rw.renamed) {
            setCi(prod, 'Item', rw.renamed);
            if (bpEntry.id.toLowerCase() === pItem.toLowerCase()) {
              bpEntry.id = rw.renamed;
            }
            changes.push({
              kind: 'rename-id',
              entityType: 'recipe',
              entityId: origBpId,
              field: 'Product.Item',
              fromValue: pItem,
              toValue: rw.renamed,
              description: `Update blueprint product "${pItem}" -> "${rw.renamed}".`,
            });
          } else if (rw.removed && rw.entry) {
            warnings.push(`Blueprint "${origBpId}" Product references removed Default ID "${rw.entry.oldId}".`);
          }
        }
      }
      const ings = readCi(bpEntry.raw, 'Ingredients');
      if (Array.isArray(ings)) {
        for (let i = 0; i < ings.length; i++) {
          const ing = ings[i];
          if (!isPlainRecord(ing)) continue;
          const ingItem = readCi(ing, 'Item');
          if (typeof ingItem === 'string') {
            const rw = rewriteQualId(ingItem, renameMap);
            if (rw.renamed) {
              setCi(ing, 'Item', rw.renamed);
              changes.push({
                kind: 'rename-id',
                entityType: 'recipe',
                entityId: origBpId,
                field: `Ingredients[${i}].Item`,
                fromValue: ingItem,
                toValue: rw.renamed,
                description: `Update blueprint ingredient "${ingItem}" -> "${rw.renamed}".`,
              });
            } else if (rw.removed && rw.entry) {
              warnings.push(`Blueprint "${origBpId}" Ingredient[${i}] references removed Default ID "${rw.entry.oldId}".`);
            }
          }
        }
      }
    }
  }

  // 5. Optional Loot Tables: LootEntry.ID & Pick[].ID renames
  if (Array.isArray(cloned.lootTables)) {
    for (const lt of cloned.lootTables) {
      if (!lt || typeof lt !== 'object' || !Array.isArray(lt.entries)) continue;
      const ltId = typeof lt.id === 'string' && lt.id ? lt.id : 'loot';
      for (let i = 0; i < lt.entries.length; i++) {
        const entry = lt.entries[i];
        if (!isPlainRecord(entry)) continue;
        const entryItem = readCi(entry, 'ID');
        if (typeof entryItem === 'string') {
          const rw = rewriteQualId(entryItem, renameMap);
          if (rw.renamed) {
            setCi(entry, 'ID', rw.renamed);
            changes.push({
              kind: 'rename-id',
              entityType: 'loot',
              entityId: ltId,
              field: `[${i}].ID`,
              fromValue: entryItem,
              toValue: rw.renamed,
              description: `Update loot entry "${entryItem}" -> "${rw.renamed}".`,
            });
          } else if (rw.removed && rw.entry) {
            warnings.push(`Loot table "${ltId}" [${i}] references removed Default ID "${rw.entry.oldId}".`);
          }
        }
        const picks = readCi(entry, 'Pick');
        if (Array.isArray(picks)) {
          for (let j = 0; j < picks.length; j++) {
            const pick = picks[j];
            if (!isPlainRecord(pick)) continue;
            const pickItem = readCi(pick, 'ID');
            if (typeof pickItem === 'string') {
              const rw = rewriteQualId(pickItem, renameMap);
              if (rw.renamed) {
                setCi(pick, 'ID', rw.renamed);
                changes.push({
                  kind: 'rename-id',
                  entityType: 'loot',
                  entityId: ltId,
                  field: `[${i}].Pick[${j}].ID`,
                  fromValue: pickItem,
                  toValue: rw.renamed,
                  description: `Update loot pick "${pickItem}" -> "${rw.renamed}".`,
                });
              } else if (rw.removed && rw.entry) {
                warnings.push(`Loot table "${ltId}" [${i}].Pick[${j}] references removed Default ID "${rw.entry.oldId}".`);
              }
            }
          }
        }
      }
    }
  }

  // 6. Optional Disassembly: Items[].Item & Items[].Products[].Item renames
  if (isPlainRecord(cloned.disassembly)) {
    const dItems = readCi(cloned.disassembly, 'Items');
    if (Array.isArray(dItems)) {
      for (let i = 0; i < dItems.length; i++) {
        const entry = dItems[i];
        if (!isPlainRecord(entry)) continue;
        const entryItem = readCi(entry, 'Item');
        if (typeof entryItem === 'string') {
          const rw = rewriteQualId(entryItem, renameMap);
          if (rw.renamed) {
            setCi(entry, 'Item', rw.renamed);
            changes.push({
              kind: 'rename-id',
              entityType: 'disassembly',
              entityId: 'disassembly.json',
              field: `Items[${i}].Item`,
              fromValue: entryItem,
              toValue: rw.renamed,
              description: `Update disassembly item "${entryItem}" -> "${rw.renamed}".`,
            });
          } else if (rw.removed && rw.entry) {
            warnings.push(`disassembly.json Items[${i}] references removed Default ID "${rw.entry.oldId}".`);
          }
        }
        const prods = readCi(entry, 'Products');
        if (Array.isArray(prods)) {
          for (let j = 0; j < prods.length; j++) {
            const p = prods[j];
            if (!isPlainRecord(p)) continue;
            const pItem = readCi(p, 'Item');
            if (typeof pItem === 'string') {
              const rw = rewriteQualId(pItem, renameMap);
              if (rw.renamed) {
                setCi(p, 'Item', rw.renamed);
                changes.push({
                  kind: 'rename-id',
                  entityType: 'disassembly',
                  entityId: 'disassembly.json',
                  field: `Items[${i}].Products[${j}].Item`,
                  fromValue: pItem,
                  toValue: rw.renamed,
                  description: `Update disassembly product "${pItem}" -> "${rw.renamed}".`,
                });
              } else if (rw.removed && rw.entry) {
                warnings.push(`disassembly.json Items[${i}].Products[${j}] references removed Default ID "${rw.entry.oldId}".`);
              }
            }
          }
        }
      }
    }
  }

  const applied = changes.some((c) => c.kind !== 'notice');
  return {
    from,
    to,
    supported: true,
    applied,
    workspace: cloned,
    changes,
    warnings,
  };
}

/**
 * Generates a read-only preview of the changes needed to upgrade a workspace from `from` to `to`.
 * Does not mutate the input workspace.
 */
export function previewMigration(
  input: MigrationWorkspaceInput,
  from: SpaceboxVersionId,
  to: SpaceboxVersionId,
): MigrationPreview {
  const res = applyMigration(input, from, to);
  return {
    from: res.from,
    to: res.to,
    supported: res.supported,
    changes: res.changes,
    warnings: res.warnings,
  };
}
