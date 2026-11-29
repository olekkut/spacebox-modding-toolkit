// Pure TypeScript models and sound key utilities for Spacebox.
// Strictly compliant with R3: 0 DOM and 0 Three.js dependencies.

import type { FileSource } from './gameset';
import { parseLooseJson } from './gameset';

export type SoundCategory =
  | 'Blocks'
  | 'Consumables'
  | 'Doors'
  | 'Drills'
  | 'Mobs'
  | 'Weapons'
  | 'UI'
  | 'Mood'
  | '(root)'
  | 'General';

export interface SoundAsset {
  key: string;       // normalized lowercase filename without extension
  name: string;      // original casing filename
  category: SoundCategory | string;
  extension: '.ogg' | '.wav' | string;
  path: string;      // relative path within GameSet
}

export type SoundEntry = SoundAsset;

export interface SoundMetadata {
  path: string;
  name: string;
  category: string;
  format: 'ogg' | 'wav' | 'mp3' | string;
  is3DPositional: boolean;
  volume: number;
}

export interface SoundUsageReference {
  entityType: 'block' | 'item' | 'mob' | 'tutorial' | string;
  entityId: string;
  property: string;
  filePath: string;
}

/**
 * Normalizes a sound key by stripping leading "Sounds/" directory prefix, removing audio extensions (.ogg, .wav, .mp3).
 */
export function normalizeSoundKey(pathOrKey: string): string {
  let s = pathOrKey.replace(/\\/g, '/').trim();
  s = s.replace(/\.(ogg|wav|mp3)$/i, '');
  if (s.toLowerCase().startsWith('sounds/')) {
    s = s.substring(7);
  }
  if (s === s.toUpperCase()) {
    return s.toLowerCase();
  }
  return s;
}

/**
 * Determines sound category from its relative file path.
 */
export function categorizeSoundPath(path: string): SoundCategory | string {
  const normalized = path.replace(/\\/g, '/');
  const parts = normalized.split('/');
  const soundsIdx = parts.findIndex((p) => p.toLowerCase() === 'sounds');
  if (soundsIdx !== -1 && soundsIdx + 2 < parts.length) {
    const raw = parts[soundsIdx + 1]!;
    const known: SoundCategory[] = ['Blocks', 'Consumables', 'Doors', 'Drills', 'Mobs', 'Weapons', 'UI', 'Mood', 'General'];
    const matched = known.find((k) => k.toLowerCase() === raw.toLowerCase());
    return matched ?? raw;
  }
  if (soundsIdx !== -1 && soundsIdx + 1 < parts.length) {
    return '(root)';
  }

  // Check known category folders if path did not start with Sounds/
  for (const part of parts) {
    const p = part.toLowerCase();
    if (p === 'blocks') return 'Blocks';
    if (p === 'consumables') return 'Consumables';
    if (p === 'doors') return 'Doors';
    if (p === 'drills') return 'Drills';
    if (p === 'mobs') return 'Mobs';
    if (p === 'weapons') return 'Weapons';
    if (p === 'ui') return 'UI';
    if (p === 'mood') return 'Mood';
  }

  return 'General';
}

export function detectAudioExtension(filePath: string): 'ogg' | 'wav' | 'mp3' | null {
  const m = filePath.match(/\.(ogg|wav|mp3)$/i);
  return m ? (m[1]!.toLowerCase() as 'ogg' | 'wav' | 'mp3') : null;
}

export async function scanSoundCrossReferences(source: FileSource): Promise<Map<string, string[]>> {
  const rawList = await source.list();
  const jsonFiles = rawList
    .map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''))
    .filter((f) => f.endsWith('.json') && !f.endsWith('order.json'));

  const references = new Map<string, Set<string>>();

  function addRef(key: string, file: string) {
    const norm = normalizeSoundKey(key).toLowerCase();
    if (!references.has(norm)) {
      references.set(norm, new Set());
    }
    references.get(norm)!.add(file);
  }

  function walk(node: unknown, currentFile: string, inSoundsSection = false) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (inSoundsSection && typeof item === 'string' && item.trim() !== '') {
          addRef(item, currentFile);
        } else {
          walk(item, currentFile, inSoundsSection);
        }
      }
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const lk = k.toLowerCase();
      const isSoundContainer = inSoundsSection || lk === 'sounds';
      if (typeof v === 'string' && v.trim() !== '') {
        if (
          isSoundContainer ||
          lk.includes('sound') ||
          lk === 'idle' ||
          lk === 'alert' ||
          lk === 'bite' ||
          lk === 'hurt' ||
          lk === 'death' ||
          lk === 'eat'
        ) {
          addRef(v, currentFile);
        }
      } else if (Array.isArray(v)) {
        if (isSoundContainer || lk.includes('sound') || lk === 'footsteps') {
          for (const item of v) {
            if (typeof item === 'string' && item.trim() !== '') {
              addRef(item, currentFile);
            }
          }
        } else {
          walk(v, currentFile, false);
        }
      } else {
        walk(v, currentFile, isSoundContainer);
      }
    }
  }

  const dec = new TextDecoder();
  for (const f of jsonFiles) {
    try {
      const data = await source.read(f);
      const text = dec.decode(data);
      const parsed = parseLooseJson(text);
      walk(parsed, f);
    } catch {
      // Ignore unparseable files in scanner
    }
  }

  const result = new Map<string, string[]>();
  for (const [k, s] of references) {
    result.set(k, Array.from(s).sort());
  }
  return result;
}

export async function findMissingAudioReferences(
  source: FileSource
): Promise<{ soundKey: string; referencedBy: string }[]> {
  const refs = await scanSoundCrossReferences(source);
  const rawList = await source.list();
  const availableSounds = new Set<string>();

  for (const f of rawList) {
    const norm = f.replace(/\\/g, '/').replace(/^\/+/, '');
    if (/\.(ogg|wav|mp3)$/i.test(norm)) {
      const key = normalizeSoundKey(norm).toLowerCase();
      availableSounds.add(key);
      const baseName = key.split('/').pop()!;
      availableSounds.add(baseName);
    }
  }

  const missing: { soundKey: string; referencedBy: string }[] = [];
  for (const [key, files] of refs) {
    const baseName = key.split('/').pop()!;
    if (!availableSounds.has(key) && !availableSounds.has(baseName)) {
      for (const file of files) {
        missing.push({ soundKey: key, referencedBy: file });
      }
    }
  }
  return missing;
}

/**
 * Scans objects (blocks, items, mobs, tutorials) to find usages of a sound key.
 * Recursively traverses object and array properties with cycle protection.
 */
export function findSoundUsageReferences(
  soundKey: string,
  records: Array<{ type: string; id: string; file: string; data: unknown }>
): SoundUsageReference[] {
  const target = normalizeSoundKey(soundKey).toLowerCase();
  const references: SoundUsageReference[] = [];

  for (const record of records) {
    if (!record.data || typeof record.data !== 'object') continue;

    const visited = new WeakSet<object>();
    const walk = (val: unknown, currentProp: string, depth = 0) => {
      if (depth > 64) return;
      if (val && typeof val === 'object') {
        if (visited.has(val)) return;
        visited.add(val);
      }

      if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) {
          const item = val[i];
          const propName = currentProp ? `${currentProp}[${i}]` : `[${i}]`;
          if (typeof item === 'string') {
            if (normalizeSoundKey(item).toLowerCase() === target) {
              references.push({
                entityType: record.type,
                entityId: record.id,
                property: propName,
                filePath: record.file,
              });
            }
          } else if (item && typeof item === 'object') {
            walk(item, propName, depth + 1);
          }
        }
      } else if (val && typeof val === 'object') {
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          const propName = currentProp ? `${currentProp}.${k}` : k;
          if (typeof v === 'string') {
            if (normalizeSoundKey(v).toLowerCase() === target) {
              references.push({
                entityType: record.type,
                entityId: record.id,
                property: propName,
                filePath: record.file,
              });
            }
          } else if (v && typeof v === 'object') {
            walk(v, propName, depth + 1);
          }
        }
      }
    };

    walk(record.data, '');
  }

  return references;
}
