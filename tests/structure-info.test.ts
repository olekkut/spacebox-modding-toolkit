import { describe, expect, it } from 'vitest';
import {
  asteroidFitsRule,
  describeStructureRule,
  readStructureRules,
  ruleReachesSector,
  structureInfo,
} from '../src/core/structure-info';
import { encodeStructureBlocksRle, type StructurePieceData, type StructurePoolData } from '../src/core/structures';

const generator = {
  Structures: [
    { Asteroids: ['heavy'], Chance: 100, MaxDepth: 0.95, MaxPerSector: 32, MinAsteroidRadius: 46, MinDepth: 0.8, MinDistanceFromCenter: 300, MinPerSector: 32, Placement: 'Asteroid', Structure: 'abandoned_outpost' },
    { Chance: 100, Clearance: 80, Fog: { Density: 100 }, MaxPerSector: 20, MinDistanceFromCenter: 600, MinPerSector: 20, Placement: 'Space', Structure: 'derelict_station' },
    { Placement: 'Space' },
  ],
};

describe('structure info for the Generation tab', () => {
  it('reads the generator rules with the game defaults', () => {
    const rules = readStructureRules(generator);
    expect(rules.map((r) => r.structure)).toEqual(['abandoned_outpost', 'derelict_station']);
    expect(rules[1]).toMatchObject({ placement: 'Space', clearance: 80, fog: true, maxDistance: 0 });
    expect(describeStructureRule(rules[0]!)).toBe(
      '32 per sector (100% of sectors), inside heavy asteroids of radius 46+, 80-95% deep, at least 300 blocks from the world centre',
    );
    expect(describeStructureRule(rules[1]!)).toContain('floating in space, 80 blocks clear');
    expect(readStructureRules(null)).toEqual([]);
  });

  it('counts cells, loot and links between pieces, pools and mobs', () => {
    const piece: StructurePieceData = {
      kind: 'piece', relPath: 'Structures/Outpost/outpost_room.json', group: 'Outpost', id: 'outpost_room',
      size: [2, 1, 2],
      palette: [{ Block: 'air' }, { Block: 'steel' }, { Block: 'crate', Loot: 'outpost_loot' }, { Block: 'keep' }],
      slots: [{ Position: [0, 0, 2], Pool: 'outpost_wings' }],
      blocksRle: encodeStructureBlocksRle([0, 1, 2, 3]),
      extraFields: {},
    };
    const pool: StructurePoolData = {
      kind: 'pool', relPath: 'Structures/Pools/outpost_deep.json', group: 'Pools', id: 'outpost_deep',
      pieces: [{ Structure: 'outpost_room', Weight: 2 }], extraFields: {},
    };
    const info = structureInfo(piece, [piece, pool], readStructureRules(generator), new Map([['mineral_parasite', ['outpost_room']]]));
    expect(info).toMatchObject({ solidCells: 2, airCells: 1, keepCells: 1, lootCrates: 1, pools: ['outpost_wings'], usedInPools: ['outpost_deep'], spawnedMobs: ['mineral_parasite'] });
    expect(info.lootTables).toEqual([{ table: 'outpost_loot', crates: 1 }]);
    expect(info.rules).toEqual([]);
    const wings: StructurePoolData = { ...pool, id: 'outpost_wings', relPath: 'Structures/Pools/outpost_wings.json' };
    expect(structureInfo(wings, [piece, pool, wings], []).attachedBy).toEqual(['outpost_room']);
  });

  it('matches planned asteroids and sectors against a rule', () => {
    const [outpost, station] = readStructureRules(generator);
    const a = { asteroid: { id: 'heavy' }, biome: { id: 'belt' }, radius: 60, distance: 900 };
    expect(asteroidFitsRule(outpost!, a)).toBe(true);
    expect(asteroidFitsRule(outpost!, { ...a, radius: 30 })).toBe(false);
    expect(asteroidFitsRule(outpost!, { ...a, asteroid: { id: 'ice' } })).toBe(false);
    expect(asteroidFitsRule(outpost!, { ...a, distance: 100 })).toBe(false);
    expect(asteroidFitsRule(station!, a)).toBe(false);
    expect(ruleReachesSector(station!, 0, 500)).toBe(false);
    expect(ruleReachesSector(station!, 0, 8000)).toBe(true);
  });
});
