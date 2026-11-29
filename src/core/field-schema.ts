// Schema registry built from a field-help definition file (type -> field -> help text).
// It turns the prose into structured hints: description, default value, numeric range and optionality, so
// tooltips, validation bounds and "Reset to default" stay in step with whatever the loaded help file contains.
// Pure logic: no DOM, no Three.js.

export type FieldHelpDefinitions = Record<string, Record<string, string>>;

export interface FieldSchema {
  type: string;
  field: string;
  description: string;
  default?: string | number | boolean;
  min?: number;
  max?: number;
  /** True when the field may be left out of the JSON (it has a default, or the help says it is optional). */
  optional: boolean;
}

const NUM = '-?\\d+(?:\\.\\d+)?';
const DEFAULT_RE = new RegExp(`\\bDefault:?\\s*(true|false|${NUM})(?![\\d.]*\\s*[-]\\s*\\d)`, 'i');
const RANGE_RE = new RegExp(`(?:range\\s*)?(${NUM})\\s*(?:-|\\.\\.|to)\\s*(${NUM})`, 'i');

/** Extracts structured hints from one help sentence. */
export function parseFieldHelp(type: string, field: string, text: string): FieldSchema {
  const schema: FieldSchema = { type, field, description: text, optional: /\boptional\b/i.test(text) };
  const d = DEFAULT_RE.exec(text);
  if (d) {
    const raw = d[1]!.toLowerCase();
    schema.default = raw === 'true' ? true : raw === 'false' ? false : Number(raw);
    schema.optional = true;
  }
  // Ignore "Default 33-45." style ranges when they describe a default, not a bound.
  const withoutDefault = text.replace(new RegExp(`\\bDefault:?\\s*(?:true|false|${NUM}(?:\\s*(?:-|\\.\\.)\\s*${NUM})?)`, 'gi'), ' ');
  const r = RANGE_RE.exec(withoutDefault);
  if (r) {
    const a = Number(r[1]);
    const b = Number(r[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a < b) {
      schema.min = a;
      schema.max = b;
    }
  }
  return schema;
}

export class FieldSchemaRegistry {
  private readonly byType = new Map<string, Map<string, FieldSchema>>();

  constructor(defs: FieldHelpDefinitions = {}) {
    this.load(defs);
  }

  /** Adds or replaces definitions; later loads win, so a newer game version's help file overrides built-ins. */
  load(defs: FieldHelpDefinitions): void {
    for (const [type, fields] of Object.entries(defs)) {
      if (!fields || typeof fields !== 'object') continue;
      let m = this.byType.get(type);
      if (!m) { m = new Map(); this.byType.set(type, m); }
      for (const [field, text] of Object.entries(fields)) {
        if (typeof text === 'string') m.set(field, parseFieldHelp(type, field, text));
      }
    }
  }

  get(type: string, field: string): FieldSchema | undefined {
    return this.byType.get(type)?.get(field);
  }

  describe(type: string, field: string): string {
    return this.get(type, field)?.description ?? '';
  }

  defaultValue(type: string, field: string): string | number | boolean | undefined {
    return this.get(type, field)?.default;
  }

  isOptional(type: string, field: string): boolean {
    return this.get(type, field)?.optional ?? false;
  }

  /** Clamps a number to the documented range, if one is known. */
  clamp(type: string, field: string, value: number): number {
    const s = this.get(type, field);
    if (!s) return value;
    let v = value;
    if (s.min !== undefined) v = Math.max(s.min, v);
    if (s.max !== undefined) v = Math.min(s.max, v);
    return v;
  }

  types(): string[] {
    return Array.from(this.byType.keys());
  }

  fields(type: string): string[] {
    return Array.from(this.byType.get(type)?.keys() ?? []);
  }
}

/** Parses the text of a field-help file; returns {} when it is not the expected shape. */
export function parseFieldHelpFile(text: string): FieldHelpDefinitions {
  try {
    const raw = JSON.parse(text.replace(/^﻿/, '')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: FieldHelpDefinitions = {};
    for (const [type, fields] of Object.entries(raw as Record<string, unknown>)) {
      if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
        const m: Record<string, string> = {};
        for (const [k, v] of Object.entries(fields as Record<string, unknown>)) if (typeof v === 'string') m[k] = v;
        out[type] = m;
      }
    }
    return out;
  } catch {
    return {};
  }
}
