// Recovery snapshots of an editing session: the workspace (blocks, models, texture pixels, mod config) and the GameSet
// entities edited as JSON. Large asset maps (sounds, raw textures, sprites, extra files) are left out; on restore they
// come from the GameSet that is loaded at that time. Pure logic: no DOM, no Three.js, no storage.

import { base64ToBytes, bytesToBase64, repairDuplicateSlotIds } from './model-studio';
import type { StudioWorkspace } from './studio-workspace';

export const AUTOSAVE_FORMAT = 1;
/** How many recovery snapshots are kept. */
export const AUTOSAVE_KEEP = 10;
/** Debounce after the last edit before a snapshot is written. */
export const AUTOSAVE_DELAY_MS = 1200;
/** Minimum interval between consecutive autosave writes during continuous editing. */
export const AUTOSAVE_MIN_INTERVAL_MS = 4000;

/** Workspace fields holding big binary asset maps (not stored in snapshots). */
export const AUTOSAVE_SKIP_WORKSPACE_KEYS = ['itemSprites', 'mobAssets', 'soundFiles', 'blockTextures', 'emissionTextures', 'rawFiles', 'extraFiles', 'installResources', 'sourceFiles'] as const;
/** Entity maps holding binary assets (not stored in snapshots). */
export const AUTOSAVE_SKIP_ENTITY_KEYS = ['itemSprites', 'mobAssets', 'soundFiles', 'blockTextures', 'emissionTextures', 'rawFiles', 'installResources'] as const;

export interface AutosaveMeta {
  id: string;
  /** Epoch milliseconds. */
  at: number;
  modName: string;
  modId: string;
  blockCount: number;
  /** Files changed since the last save/load (as the store tracked them). */
  dirtyFiles: string[];
  /** Approximate size of the serialized data in bytes. */
  bytes?: number;
}

export interface AutosaveSnapshot {
  meta: AutosaveMeta;
  workspace: StudioWorkspace;
  /** GameSet entities edited as JSON (Maps restored as Maps). */
  entities: Record<string, unknown>;
}

const omit = (obj: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (!keys.includes(k)) out[k] = v;
  return out;
};

/** JSON with tagged Uint8Array (`{"__u8": base64}`) and Map (`{"__map": entries}`) values. */
export function encodeTagged(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (v instanceof Uint8Array) return { __u8: bytesToBase64(v) };
    if (v instanceof Map) return { __map: Array.from(v.entries()) };
    if (v instanceof Set) return { __set: Array.from(v.values()) };
    return v;
  });
}

export function decodeTagged<T = unknown>(text: string): T {
  return JSON.parse(text, (_k, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      if (typeof o.__u8 === 'string' && Object.keys(o).length === 1) return base64ToBytes(o.__u8);
      if (Array.isArray(o.__map) && Object.keys(o).length === 1) return new Map(o.__map as Array<[unknown, unknown]>);
      if (Array.isArray(o.__set) && Object.keys(o).length === 1) return new Set(o.__set as unknown[]);
    }
    return v;
  }) as T;
}

/** Builds the metadata of a snapshot taken now. */
export function autosaveMeta(workspace: StudioWorkspace, dirtyFiles: readonly string[], now = Date.now()): AutosaveMeta {
  return {
    id: `as_${now.toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
    at: now,
    modName: workspace.modName || workspace.modId || 'Untitled',
    modId: workspace.modId,
    blockCount: workspace.projects.length,
    dirtyFiles: [...dirtyFiles],
  };
}

/** Serializes a recovery snapshot (binary asset maps left out). */
export function serializeAutosaveSnapshot(snap: { meta: AutosaveMeta; workspace: StudioWorkspace; entities: object }): string {
  const ws = omit(snap.workspace as unknown as Record<string, unknown>, AUTOSAVE_SKIP_WORKSPACE_KEYS);
  const ent = omit(snap.entities as Record<string, unknown>, AUTOSAVE_SKIP_ENTITY_KEYS);
  // Texture slots point `texture` at one of `textures`; store the index so the link survives the round trip.
  const projects = (ws.projects as StudioWorkspace['projects']).map((p) => {
    const idx = p.textures?.length ? p.textures.indexOf(p.texture as never) : -1;
    return idx >= 0 ? { ...p, texture: undefined, activeTextureIndex: idx } : p;
  });
  const text = encodeTagged({ format: AUTOSAVE_FORMAT, meta: snap.meta, workspace: { ...ws, projects }, entities: ent });
  return text;
}

/** Reverses {@link serializeAutosaveSnapshot}. Throws on unreadable data. */
export function deserializeAutosaveSnapshot(text: string): AutosaveSnapshot {
  const raw = decodeTagged<{ format?: number; meta: AutosaveMeta; workspace: StudioWorkspace; entities: Record<string, unknown> }>(text);
  if (!raw || typeof raw !== 'object' || !raw.workspace || !Array.isArray(raw.workspace.projects)) {
    throw new Error('Not a Spacebox Studio recovery snapshot');
  }
  for (const p of raw.workspace.projects as Array<StudioWorkspace['projects'][number] & { activeTextureIndex?: number }>) {
    if (p.textures?.length && typeof p.activeTextureIndex === 'number') {
      p.texture = p.textures[p.activeTextureIndex] ?? p.textures[0]!;
      delete p.activeTextureIndex;
    }
    repairDuplicateSlotIds(p);
  }
  return { meta: raw.meta, workspace: raw.workspace, entities: raw.entities ?? {} };
}

/** Keeps the newest `keep` snapshots (by time). Returns [kept, removed]. */
export function pruneAutosaves<T extends { at: number }>(list: readonly T[], keep = AUTOSAVE_KEEP): [T[], T[]] {
  const sorted = [...list].sort((a, b) => b.at - a.at);
  return [sorted.slice(0, keep), sorted.slice(keep)];
}
