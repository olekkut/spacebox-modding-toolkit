// Content fingerprints of block projects, so Save can tell an untouched imported block from an edited one.
// Zero DOM / Three.js imports.
import type { StudioProject, StudioTexture } from "../studio/types";

/** Meta fields that do not change the block's own files (mod-level fields copied into every block, and the fingerprint record itself). */
const IGNORED_META_KEYS = new Set(['modId', 'modName', 'author', 'version', 'source']);

/** Two independent 32-bit multiplicative hashes (64 bits in all), fed one byte or UTF-16 unit at a time. */
class Hasher {
  private a = 0x811c9dc5;
  private b = 0x9e3779b9;

  unit(x: number): void {
    this.a = Math.imul(this.a ^ x, 0x01000193);
    this.b = Math.imul(this.b ^ x, 0x5bd1e995);
    this.b ^= this.b >>> 15;
  }

  text(s: string): void {
    this.unit(s.length);
    for (let i = 0; i < s.length; i++) this.unit(s.charCodeAt(i));
  }

  bytes(data: ArrayLike<number> | undefined): void {
    if (!data) { this.unit(0xffff); return; }
    this.unit(data.length);
    for (let i = 0; i < data.length; i++) this.unit(data[i]!);
  }

  digest(): string {
    return (this.a >>> 0).toString(16).padStart(8, '0') + (this.b >>> 0).toString(16).padStart(8, '0');
  }
}

/** JSON with sorted object keys and typed arrays as plain arrays, so equal content always gives equal text. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>);
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(o).sort()) sorted[k] = o[k];
      return sorted;
    }
    return v;
  }) ?? '';
}

function hashTexture(h: Hasher, tex: StudioTexture | undefined): void {
  if (!tex) { h.unit(0xfffe); return; }
  h.unit(tex.width);
  h.unit(tex.height);
  h.bytes(tex.on);
  h.bytes(tex.off);
  h.bytes(tex.em);
}

/** Fingerprint of everything Save writes for a block: its meta, geometry, UV layout and texture pixels. */
export function fingerprintProject(p: StudioProject): string {
  const h = new Hasher();
  const meta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p.meta)) if (!IGNORED_META_KEYS.has(k)) meta[k] = v;
  h.text(stableJson(meta));
  h.text(stableJson(p.elements));
  h.text(stableJson(p.uvRegions ?? null));
  h.text(stableJson(p.groups ?? null));
  hashTexture(h, p.texture);
  const slots = p.textures ?? [];
  h.unit(slots.length);
  for (const slot of slots) {
    h.text(slot.id);
    h.text(slot.name);
    hashTexture(h, slot);
  }
  return h.digest();
}

/** The recipe fields of a block, as text, for comparing against `StudioBlockSource.recipe`. */
export function recipeKey(p: StudioProject): string {
  return stableJson({ makes: p.meta.makes, ingredients: p.meta.ingredients });
}
