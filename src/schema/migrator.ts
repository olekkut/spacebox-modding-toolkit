// Stubbed, strongly typed Spacebox workspace migration interface.
// Provides read-only migration previews now; one-click apply hooks in cleanly in Epoch 1.

import { DEFAULT_ID_RENAMES_016, compareVersions, type SpaceboxVersionId } from './versions';
import type { WorkspaceValidationInput } from './validator';

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function readCi(obj: Record<string, unknown>, key: string): unknown {
  const lk = key.toLowerCase();
  for (const [k, v] of Object.entries(obj)) {
    if (k.toLowerCase() === lk) return v;
  }
  return undefined;
}

export interface MigrationChange {
  kind: 'rename-id' | 'update-field' | 'add-field' | 'remove-field' | 'notice';
  entityType: 'config' | 'block' | 'item' | 'projectile' | 'mob';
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

/** Returns true if a structured migration path exists between `from` and `to`. */
export function canMigrate(from: SpaceboxVersionId, to: SpaceboxVersionId): boolean {
  return from === '0.1.5.1' && to === '0.1.6';
}

/**
 * Generates a read-only preview of the changes needed to upgrade a workspace from `from` to `to`.
 * Does not mutate the input workspace.
 */
export function previewMigration(
  input: WorkspaceValidationInput,
  from: SpaceboxVersionId,
  to: SpaceboxVersionId,
): MigrationPreview {
  if (!canMigrate(from, to)) {
    return {
      from,
      to,
      supported: false,
      changes: [],
      warnings: from === to
        ? [`Workspace is already targeting Spacebox ${to}.`]
        : [`Automatic migration from ${from} to ${to} is not supported yet.`],
    };
  }

  const changes: MigrationChange[] = [];
  const warnings: string[] = [];

  if (!isPlainRecord(input)) {
    return { from, to, supported: true, changes, warnings };
  }

  if (isPlainRecord(input.config)) {
    const extRaw = readCi(input.config, 'Extends');
    const isExt =
      (typeof extRaw === 'string' && extRaw.trim() !== '' && extRaw.trim().toLowerCase() !== 'empty') ||
      (Array.isArray(extRaw) && extRaw.some((x) => typeof x === 'string' && x.trim() !== '' && x.trim().toLowerCase() !== 'empty'));
    const curMin = readCi(input.config, 'MinBaseVersion');
    const alreadyUpToDate = typeof curMin === 'string' && curMin.trim() !== '' && compareVersions(curMin, '0.1.6') >= 0;
    if (isExt && !alreadyUpToDate) {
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
  }

  const renameMap = new Map(DEFAULT_ID_RENAMES_016.map((r) => [r.oldId, r]));

  for (const b of Array.isArray(input.blocks) ? input.blocks : []) {
    if (!b || typeof b !== 'object' || typeof b.id !== 'string') continue;
    const shortId = b.id.includes(':') ? b.id.split(':').pop()!.toLowerCase() : b.id.toLowerCase();
    const hit = renameMap.get(shortId);
    if (hit && (hit.kind === 'block' || hit.kind === 'block+item')) {
      changes.push({
        kind: hit.newId ? 'rename-id' : 'notice',
        entityType: 'block',
        entityId: b.id,
        field: 'ID',
        fromValue: hit.oldId,
        toValue: hit.newId,
        description: hit.newId
          ? `Rename block ID "${hit.oldId}" -> "${hit.newId}".`
          : `Block ID "${hit.oldId}" was removed in Spacebox 0.1.6 Default.`,
      });
    }
    if (isPlainRecord(b.raw)) {
      const door = readCi(b.raw, 'Door');
      if (isPlainRecord(door)) {
        const autoClose = readCi(door, 'AutoClose');
        const autoCloseMode = readCi(door, 'AutoCloseMode');
        if (autoClose === false && autoCloseMode === undefined) {
          changes.push({
            kind: 'update-field',
            entityType: 'block',
            entityId: b.id,
            field: 'Door.AutoCloseMode',
            fromValue: false,
            toValue: 'never',
            description: 'Convert Door.AutoClose: false to Door.AutoCloseMode: "never".',
          });
        }
      }
    }
  }

  for (const it of Array.isArray(input.items) ? input.items : []) {
    if (!it || typeof it !== 'object' || typeof it.id !== 'string') continue;
    const shortId = it.id.includes(':') ? it.id.split(':').pop()!.toLowerCase() : it.id.toLowerCase();
    const hit = renameMap.get(shortId);
    if (hit && (hit.kind === 'item' || hit.kind === 'block+item')) {
      if (hit.newId) {
        changes.push({
          kind: 'rename-id',
          entityType: 'item',
          entityId: it.id,
          field: 'ID',
          fromValue: hit.oldId,
          toValue: hit.newId,
          description: `Rename item ID "${hit.oldId}" -> "${hit.newId}".`,
        });
      } else {
        warnings.push(`Item "${it.id}" references removed Default ID "${hit.oldId}".`);
      }
    }
  }

  return { from, to, supported: true, changes, warnings };
}
