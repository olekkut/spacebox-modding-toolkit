// Built-in mapping profiles. Users save and load their own as JSON (same shape as MappingProfile).
import type { MappingProfile } from './mapper';

/** Ships and stations: hull plating from MetalBlocks, glass from Windows, emitters from Lights. Never rocks, ores or bombs. */
export const SHIP_PROFILE: MappingProfile = {
  name: 'Spaceship / station',
  description: 'Structural blocks only: no rocks, ores, machines or explosives are picked automatically.',
  pools: {
    solid: { categories: ['MetalBlocks'], exclude: [] },
    glass: { categories: ['Windows'], exclude: [] },
    light: { categories: ['Lights'], exclude: [] },
  },
  shapes: { slab: 'full', stair: 'full', wall: 'full', fence: 'drop', pane: 'window', door: 'drop', decor: 'drop' },
  rules: [],
  hollow: { enabled: false, thickness: 1 },
  flipZ: false,
};

/** Asteroids and terrain: stone and dirt become the rocks and ice of Resources (ores stay out unless mapped by hand). */
export const ASTEROID_PROFILE: MappingProfile = {
  name: 'Asteroid / terrain',
  description: 'Stone, dirt and sand become rocks and ice from Resources.',
  pools: {
    solid: { categories: ['Resources'], exclude: ['*_ore'] },
    glass: { categories: ['Windows'], exclude: [] },
    light: { categories: ['Lights'], exclude: [] },
  },
  shapes: { slab: 'full', stair: 'full', wall: 'full', fence: 'drop', pane: 'window', door: 'drop', decor: 'drop' },
  rules: [],
  hollow: { enabled: true, thickness: 2 },
  flipZ: false,
};

export const BUILTIN_PROFILES: Record<string, MappingProfile> = { ship: SHIP_PROFILE, asteroid: ASTEROID_PROFILE };

export function cloneProfile(p: MappingProfile): MappingProfile { return JSON.parse(JSON.stringify(p)) as MappingProfile; }

export function serializeProfile(p: MappingProfile): string { return JSON.stringify(p, null, 2); }

/** Parses and validates a profile saved as JSON; missing fields fall back to the ship profile. */
export function parseProfile(text: string): MappingProfile {
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid mapping profile: root must be a JSON object');
  }
  const raw = parsed as Partial<MappingProfile> & Record<string, unknown>;
  const base = cloneProfile(SHIP_PROFILE);
  const mergePool = (
    fallback: MappingProfile['pools']['solid'],
    candidate: unknown,
  ): MappingProfile['pools']['solid'] => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return fallback;
    const c = candidate as Record<string, unknown>;
    return {
      categories: Array.isArray(c.categories)
        ? c.categories.filter((x): x is string => typeof x === 'string')
        : fallback.categories,
      exclude: Array.isArray(c.exclude)
        ? c.exclude.filter((x): x is string => typeof x === 'string')
        : fallback.exclude,
    };
  };
  const rawPools = raw.pools && typeof raw.pools === 'object' && !Array.isArray(raw.pools)
    ? (raw.pools as Record<string, unknown>)
    : {};
  const rawShapes = raw.shapes && typeof raw.shapes === 'object' && !Array.isArray(raw.shapes)
    ? raw.shapes
    : {};
  const rawHollow = raw.hollow && typeof raw.hollow === 'object' && !Array.isArray(raw.hollow)
    ? (raw.hollow as Record<string, unknown>)
    : {};
  return {
    ...base,
    ...raw,
    name: typeof raw.name === 'string' ? raw.name : base.name,
    description: typeof raw.description === 'string' ? raw.description : base.description,
    pools: {
      solid: mergePool(base.pools.solid, rawPools.solid),
      glass: mergePool(base.pools.glass, rawPools.glass),
      light: mergePool(base.pools.light, rawPools.light),
    },
    shapes: { ...base.shapes, ...rawShapes },
    rules: Array.isArray(raw.rules) ? raw.rules.filter((r) => typeof r?.match === 'string' && typeof r?.target === 'string') : [],
    hollow: {
      enabled: typeof rawHollow.enabled === 'boolean' ? rawHollow.enabled : base.hollow.enabled,
      thickness: typeof rawHollow.thickness === 'number' && Number.isFinite(rawHollow.thickness)
        ? rawHollow.thickness
        : base.hollow.thickness,
    },
    flipZ: typeof raw.flipZ === 'boolean' ? raw.flipZ : base.flipZ,
  };
}
