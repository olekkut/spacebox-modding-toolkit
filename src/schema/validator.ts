// Version-aware JSON validator for Spacebox GameSets, Extensions, and Texture Packs.
// Pure TypeScript (no DOM or Three.js imports).

import {
  ALL_SCHEMA_FIELDS,
  compareVersions,
  getVersionProfile,
  type FieldMeta,
  type SchemaEntityKind,
  type SpaceboxVersionId,
} from './versions';

export type DiagnosticSeverity = 'error' | 'warning' | 'deprecated';

export interface SchemaDiagnostic {
  severity: DiagnosticSeverity;
  code: string;
  entityType: 'config' | 'block' | 'item' | 'projectile' | 'mob';
  entityId: string;
  field?: string;
  message: string;
  suggestion?: string;
}

export interface WorkspaceValidationInput {
  config?: Record<string, unknown> | null;
  blocks?: Array<{ id: string; raw: Record<string, unknown> }>;
  items?: Array<{ id: string; raw: Record<string, unknown> }>;
  projectiles?: Array<{ id: string; raw: Record<string, unknown> }>;
  mobs?: Array<{ id: string; raw: Record<string, unknown> }>;
}

export interface WorkspaceValidationResult {
  versionId: SpaceboxVersionId;
  diagnostics: SchemaDiagnostic[];
  counts: { error: number; warning: number; deprecated: number };
  /** Keyed by `${entityType}:${entityId}` for fast inline lookup in inspector panels. */
  byEntity: Map<string, SchemaDiagnostic[]>;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function invalidRootDiagnostic(
  entityType: SchemaDiagnostic['entityType'],
  entityId: string,
): SchemaDiagnostic {
  return {
    severity: 'error',
    code: 'INVALID_ENTITY_ROOT',
    entityType,
    entityId,
    message: `${entityType} root must be a JSON object.`,
  };
}

function isValueCompatibleWithFieldMeta(meta: FieldMeta, value: unknown): boolean {
  switch (meta.type) {
    case 'string':
      if (meta.entity === 'config' && meta.name === 'Extends') {
        return typeof value === 'string' || (Array.isArray(value) && value.every((x) => typeof x === 'string'));
      }
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      if (meta.name.startsWith('Textures.') || meta.name === 'SenseColor') {
        return isPlainObject(value) || typeof value === 'string';
      }
      return isPlainObject(value);
    case 'enum':
      return typeof value === 'string';
    default:
      return true;
  }
}

function getNestedCi(obj: Record<string, unknown>, dottedPath: string): { present: boolean; value: unknown } {
  const parts = dottedPath.split('.');
  let cur: unknown = obj;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return { present: false, value: undefined };
    const lp = part.toLowerCase();
    const rec = cur as Record<string, unknown>;
    const key = Object.keys(rec).find((k) => k.toLowerCase() === lp);
    if (!key) return { present: false, value: undefined };
    cur = rec[key];
  }
  return { present: cur !== undefined, value: cur };
}

function checkDeclaredFields(
  raw: Record<string, unknown>,
  entityType: SchemaDiagnostic['entityType'],
  entityId: string,
  versionId: SpaceboxVersionId,
  out: SchemaDiagnostic[],
): void {
  const fieldsForEntity: FieldMeta[] = ALL_SCHEMA_FIELDS.filter((f) => f.entity === (entityType as SchemaEntityKind));
  for (const meta of fieldsForEntity) {
    const hit = getNestedCi(raw, meta.name);
    if (!hit.present) continue;

    // 1. Field introduced in a newer Spacebox version than the active target
    if (compareVersions(meta.introducedIn, versionId) > 0) {
      out.push({
        severity: 'error',
        code: 'FIELD_NOT_IN_TARGET_VERSION',
        entityType,
        entityId,
        field: meta.name,
        message: `Field "${meta.name}" requires Spacebox ${meta.introducedIn}+ (current target is ${versionId}).`,
        suggestion: `Switch target version to ${meta.introducedIn} or remove "${meta.name}".`,
      });
      continue;
    }

    // 2. Field removed in current target version
    if (meta.removedIn && compareVersions(meta.removedIn, versionId) <= 0) {
      out.push({
        severity: 'error',
        code: 'FIELD_REMOVED',
        entityType,
        entityId,
        field: meta.name,
        message: `Field "${meta.name}" was removed in Spacebox ${meta.removedIn}.`,
        suggestion: meta.replacedBy ? `Replace with "${meta.replacedBy}".` : `Remove "${meta.name}".`,
      });
      continue;
    }

    // 3. Field deprecated in current target version
    if (meta.deprecatedIn && compareVersions(meta.deprecatedIn, versionId) <= 0) {
      // Special precision for Door.AutoClose: only misleading/deprecated when explicitly false without AutoCloseMode
      if (meta.name === 'Door.AutoClose') {
        const hasNewMode = getNestedCi(raw, 'Door.AutoCloseMode').present;
        if (hit.value === false && !hasNewMode) {
          out.push({
            severity: 'deprecated',
            code: 'FIELD_DEPRECATED',
            entityType,
            entityId,
            field: meta.name,
            message: `In Spacebox ${versionId}, "Door.AutoClose: false" means powered-only auto-close.`,
            suggestion: `Set "Door.AutoCloseMode": "never" (or "powered") explicitly.`,
          });
        }
      } else {
        out.push({
          severity: 'deprecated',
          code: 'FIELD_DEPRECATED',
          entityType,
          entityId,
          field: meta.name,
          message: `Field "${meta.name}" is deprecated in Spacebox ${versionId}.`,
          suggestion: meta.replacedBy ? `Use "${meta.replacedBy}" instead.` : meta.note,
        });
      }
    }

    // 4. Declared field value type check
    if (!isValueCompatibleWithFieldMeta(meta, hit.value)) {
      out.push({
        severity: 'error',
        code: 'INVALID_FIELD_TYPE',
        entityType,
        entityId,
        field: meta.name,
        message: `Field "${meta.name}" must be of type ${meta.type}.`,
      });
      continue;
    }

    // 5. Enum validation if enumValues declared
    if (meta.enumValues && typeof hit.value === 'string') {
      const val = hit.value.trim().toLowerCase();
      if (!val || !meta.enumValues.includes(val)) {
        out.push({
          severity: 'error',
          code: 'INVALID_ENUM_VALUE',
          entityType,
          entityId,
          field: meta.name,
          message: `Invalid value "${hit.value}" for "${meta.name}" in Spacebox ${versionId}.`,
          suggestion: `Allowed values: ${meta.enumValues.join(', ')}.`,
        });
      }
    }
  }
}

export function validateConfigForVersion(
  config: Record<string, unknown>,
  versionId: SpaceboxVersionId,
): SchemaDiagnostic[] {
  if (!isPlainObject(config)) return [invalidRootDiagnostic('config', 'config.json')];
  const out: SchemaDiagnostic[] = [];
  checkDeclaredFields(config, 'config', 'config.json', versionId, out);

  // Warn if targeting 0.1.6 extension but MinBaseVersion is still pinned to 0.1.5
  const minBase = getNestedCi(config, 'MinBaseVersion');
  const ext = getNestedCi(config, 'Extends');
  const isExt =
    (typeof ext.value === 'string' && ext.value.trim() !== '' && ext.value.trim().toLowerCase() !== 'empty') ||
    (Array.isArray(ext.value) && ext.value.some((x) => typeof x === 'string' && x.trim() !== '' && x.trim().toLowerCase() !== 'empty'));
  if (
    versionId === '0.1.6' &&
    isExt &&
    typeof minBase.value === 'string' &&
    minBase.value.trim() !== '' &&
    compareVersions(minBase.value, '0.1.6') < 0
  ) {
    out.push({
      severity: 'warning',
      code: 'MIN_BASE_VERSION_OLDER',
      entityType: 'config',
      entityId: 'config.json',
      field: 'MinBaseVersion',
      message: `Target version is Spacebox 0.1.6, but config.json MinBaseVersion is "${minBase.value}".`,
      suggestion: 'Set "MinBaseVersion": "0.1.6" if this extension uses 0.1.6 IDs or fields.',
    });
  }
  return out;
}

export function validateBlockForVersion(
  block: Record<string, unknown>,
  versionId: SpaceboxVersionId,
  fallbackId = 'block',
): SchemaDiagnostic[] {
  if (!isPlainObject(block)) return [invalidRootDiagnostic('block', fallbackId)];
  const out: SchemaDiagnostic[] = [];
  const profile = getVersionProfile(versionId);
  const idHit = getNestedCi(block, 'ID');
  const entityId = typeof idHit.value === 'string' && idHit.value.trim() ? idHit.value.trim() : fallbackId;

  checkDeclaredFields(block, 'block', entityId, versionId, out);

  // Block Type check
  const typeHit = getNestedCi(block, 'Type');
  if (typeof typeHit.value === 'string' && typeHit.value.trim()) {
    const bt = typeHit.value.trim().toLowerCase();
    if (!profile.blockTypes.includes(bt)) {
      const in016 = getVersionProfile('0.1.6').blockTypes.includes(bt);
      out.push({
        severity: 'error',
        code: in016 ? 'BLOCK_TYPE_REQUIRES_NEWER_VERSION' : 'UNKNOWN_BLOCK_TYPE',
        entityType: 'block',
        entityId,
        field: 'Type',
        message: in016
          ? `Block type "${typeHit.value}" requires Spacebox 0.1.6+ (current target is ${versionId}).`
          : `Unknown block type "${typeHit.value}" for Spacebox ${versionId}.`,
        suggestion: in016 ? 'Switch workspace target version to Spacebox 0.1.6.' : undefined,
      });
    }
  }

  // Block Components check
  const compHit = getNestedCi(block, 'Components');
  if (Array.isArray(compHit.value)) {
    const allowed = new Set(profile.components.map((c) => c.id));
    const allowed016 = new Set(getVersionProfile('0.1.6').components.map((c) => c.id));
    const presentValid = new Set<string>();
    for (const entry of compHit.value) {
      if (typeof entry !== 'string' || !entry.trim()) {
        out.push({
          severity: 'error',
          code: 'INVALID_FIELD_TYPE',
          entityType: 'block',
          entityId,
          field: 'Components',
          message: 'Every entry in "Components" must be a non-empty string.',
        });
        continue;
      }
      const cid = entry.trim().toLowerCase();
      if (allowed.has(cid)) {
        presentValid.add(cid);
        continue;
      }
      const in016 = allowed016.has(cid);
      out.push({
        severity: 'error',
        code: in016 ? 'COMPONENT_REQUIRES_NEWER_VERSION' : 'UNKNOWN_COMPONENT',
        entityType: 'block',
        entityId,
        field: 'Components',
        message: in016
          ? `Component "${entry}" requires Spacebox 0.1.6+ (current target is ${versionId}).`
          : `Unknown block component "${entry}" for Spacebox ${versionId}.`,
        suggestion: in016 ? 'Switch workspace target version to Spacebox 0.1.6.' : undefined,
      });
    }
    for (const cid of presentValid) {
      const compMeta = profile.components.find((c) => c.id === cid);
      if (!compMeta?.requires) continue;
      for (const req of compMeta.requires) {
        if (!presentValid.has(req)) {
          out.push({
            severity: 'warning',
            code: 'MISSING_REQUIRED_COMPONENT',
            entityType: 'block',
            entityId,
            field: 'Components',
            message: `Component "${cid}" expects "${req}" in Components.`,
            suggestion: `Add "${req}" to "Components".`,
          });
        }
      }
    }
  }

  // Check renamed/removed Default IDs when targeting 0.1.6
  if (profile.defaultIdRenames.length > 0) {
    const shortId = entityId.includes(':') ? entityId.split(':').pop()! : entityId;
    const rename = profile.defaultIdRenames.find(
      (r) => (r.kind === 'block' || r.kind === 'block+item') && r.oldId === shortId.toLowerCase(),
    );
    if (rename) {
      out.push({
        severity: 'deprecated',
        code: 'RENAMED_DEFAULT_ID',
        entityType: 'block',
        entityId,
        field: 'ID',
        message: rename.newId
          ? `Default block ID "${rename.oldId}" was renamed to "${rename.newId}" in Spacebox ${rename.introducedIn}.`
          : `Default ID "${rename.oldId}" was removed in Spacebox ${rename.introducedIn}.`,
        suggestion: rename.newId ? `Update ID to "${rename.newId}".` : undefined,
      });
    }
  }

  return out;
}

export function validateItemForVersion(
  item: Record<string, unknown>,
  versionId: SpaceboxVersionId,
  fallbackId = 'item',
): SchemaDiagnostic[] {
  if (!isPlainObject(item)) return [invalidRootDiagnostic('item', fallbackId)];
  const out: SchemaDiagnostic[] = [];
  const profile = getVersionProfile(versionId);
  const idHit = getNestedCi(item, 'ID');
  const entityId = typeof idHit.value === 'string' && idHit.value.trim() ? idHit.value.trim() : fallbackId;

  checkDeclaredFields(item, 'item', entityId, versionId, out);

  const typeHit = getNestedCi(item, 'Type');
  if (typeHit.present && typeof typeHit.value !== 'string') {
    out.push({
      severity: 'error',
      code: 'INVALID_FIELD_TYPE',
      entityType: 'item',
      entityId,
      field: 'Type',
      message: 'Field "Type" must be of type string.',
    });
  } else if (typeof typeHit.value === 'string' && typeHit.value.trim()) {
    const it = typeHit.value.trim().toLowerCase();
    if (!profile.itemTypes.includes(it)) {
      const in016 = getVersionProfile('0.1.6').itemTypes.includes(it);
      out.push({
        severity: 'error',
        code: in016 ? 'ITEM_TYPE_REQUIRES_NEWER_VERSION' : 'UNKNOWN_ITEM_TYPE',
        entityType: 'item',
        entityId,
        field: 'Type',
        message: in016
          ? `Item type "${typeHit.value}" requires Spacebox 0.1.6+ (current target is ${versionId}).`
          : `Unknown item type "${typeHit.value}" for Spacebox ${versionId}.`,
        suggestion: in016 ? 'Switch workspace target version to Spacebox 0.1.6.' : undefined,
      });
    }
  }

  if (profile.defaultIdRenames.length > 0) {
    const shortId = entityId.includes(':') ? entityId.split(':').pop()! : entityId;
    const rename = profile.defaultIdRenames.find(
      (r) => (r.kind === 'item' || r.kind === 'block+item') && r.oldId === shortId.toLowerCase(),
    );
    if (rename) {
      out.push({
        severity: 'deprecated',
        code: 'RENAMED_DEFAULT_ID',
        entityType: 'item',
        entityId,
        field: 'ID',
        message: rename.newId
          ? `Default item ID "${rename.oldId}" was renamed to "${rename.newId}" in Spacebox ${rename.introducedIn}.`
          : `Default item ID "${rename.oldId}" was removed in Spacebox ${rename.introducedIn}.`,
        suggestion: rename.newId ? `Update ID to "${rename.newId}".` : undefined,
      });
    }
  }

  return out;
}

export function validateProjectileForVersion(
  proj: Record<string, unknown>,
  versionId: SpaceboxVersionId,
  fallbackId = 'projectile',
): SchemaDiagnostic[] {
  if (!isPlainObject(proj)) return [invalidRootDiagnostic('projectile', fallbackId)];
  const out: SchemaDiagnostic[] = [];
  const idHit = getNestedCi(proj, 'ID');
  const entityId = typeof idHit.value === 'string' && idHit.value.trim() ? idHit.value.trim() : fallbackId;
  checkDeclaredFields(proj, 'projectile', entityId, versionId, out);
  return out;
}

export function validateMobForVersion(
  mob: Record<string, unknown>,
  versionId: SpaceboxVersionId,
  fallbackId = 'mob',
): SchemaDiagnostic[] {
  if (!isPlainObject(mob)) return [invalidRootDiagnostic('mob', fallbackId)];
  const out: SchemaDiagnostic[] = [];
  const profile = getVersionProfile(versionId);
  const idHit = getNestedCi(mob, 'ID');
  const entityId = typeof idHit.value === 'string' && idHit.value.trim() ? idHit.value.trim() : fallbackId;

  checkDeclaredFields(mob, 'mob', entityId, versionId, out);

  const behHit = getNestedCi(mob, 'Behaviour');
  if (behHit.present && typeof behHit.value !== 'string') {
    out.push({
      severity: 'error',
      code: 'INVALID_FIELD_TYPE',
      entityType: 'mob',
      entityId,
      field: 'Behaviour',
      message: 'Field "Behaviour" must be of type string.',
    });
  } else if (typeof behHit.value === 'string' && behHit.value.trim()) {
    const beh = behHit.value.trim().toLowerCase();
    if (!profile.mobBehaviours.includes(beh)) {
      const in016 = getVersionProfile('0.1.6').mobBehaviours.includes(beh);
      out.push({
        severity: 'error',
        code: in016 ? 'MOB_BEHAVIOUR_REQUIRES_NEWER_VERSION' : 'UNKNOWN_MOB_BEHAVIOUR',
        entityType: 'mob',
        entityId,
        field: 'Behaviour',
        message: in016
          ? `Mob behaviour "${behHit.value}" requires Spacebox 0.1.6+ (current target is ${versionId}).`
          : `Unknown mob behaviour "${behHit.value}" for Spacebox ${versionId}.`,
        suggestion: in016 ? 'Switch workspace target version to Spacebox 0.1.6.' : undefined,
      });
    }
  }

  return out;
}

export function validateWorkspaceForVersion(
  input: WorkspaceValidationInput,
  versionId: SpaceboxVersionId,
): WorkspaceValidationResult {
  const diagnostics: SchemaDiagnostic[] = [];
  const rawInput: unknown = input;
  if (!isPlainObject(rawInput)) {
    return {
      versionId,
      diagnostics,
      counts: { error: 0, warning: 0, deprecated: 0 },
      byEntity: new Map(),
    };
  }

  if (input.config !== undefined && input.config !== null) {
    diagnostics.push(...validateConfigForVersion(input.config, versionId));
  }
  for (const b of Array.isArray(input.blocks) ? input.blocks : []) {
    if (!b || typeof b !== 'object') continue;
    diagnostics.push(...validateBlockForVersion(b.raw, versionId, typeof b.id === 'string' && b.id ? b.id : 'block'));
  }
  for (const it of Array.isArray(input.items) ? input.items : []) {
    if (!it || typeof it !== 'object') continue;
    diagnostics.push(...validateItemForVersion(it.raw, versionId, typeof it.id === 'string' && it.id ? it.id : 'item'));
  }
  for (const p of Array.isArray(input.projectiles) ? input.projectiles : []) {
    if (!p || typeof p !== 'object') continue;
    diagnostics.push(...validateProjectileForVersion(p.raw, versionId, typeof p.id === 'string' && p.id ? p.id : 'projectile'));
  }
  for (const m of Array.isArray(input.mobs) ? input.mobs : []) {
    if (!m || typeof m !== 'object') continue;
    diagnostics.push(...validateMobForVersion(m.raw, versionId, typeof m.id === 'string' && m.id ? m.id : 'mob'));
  }

  const counts = { error: 0, warning: 0, deprecated: 0 };
  const byEntity = new Map<string, SchemaDiagnostic[]>();
  for (const d of diagnostics) {
    counts[d.severity]++;
    const key = `${d.entityType}:${d.entityId}`;
    const list = byEntity.get(key) ?? [];
    list.push(d);
    byEntity.set(key, list);
  }

  return { versionId, diagnostics, counts, byEntity };
}
