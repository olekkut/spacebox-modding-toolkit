import { describe, it, expect } from 'vitest';
import { parseLooseJson, serializeJson, loadGameSet } from '../../../src/core/gameset';
import { MockFileSource, createSyntheticGameSet } from '../helpers/fixtures';

/**
 * Case-insensitive property resolver mirroring Spacebox engine loose property resolution.
 */
export function lookupPropertyIgnoreCase<T = unknown>(obj: unknown, key: string): T | undefined {
  if (!obj || typeof obj !== 'object') return undefined;
  const targetLower = key.toLowerCase();
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k.toLowerCase() === targetLower) {
      return v as T;
    }
  }
  return undefined;
}

describe('Tier 2: Malformed & Loose JSON Tolerance', () => {
  // ==========================================================================
  // Test 1: Spacebox loose JSON tolerance (comments & trailing commas)
  // ==========================================================================
  describe('Test 1: Loose JSON tolerance (comments and trailing commas)', () => {
    it('tolerates single-line (//) and multi-line (/* */) comments nested between keys, values, and array elements', () => {
      const complexCommentedJson = `
        // File header comment: Spacebox Mod Configuration
        {
          /* Block comment before property */
          "ModId": "deep_space_rig", // inline line comment
          "ModName": /* inline block */ "Deep Space Mining Rig",
          "Includes": [
            // Comment inside array
            "core_lib",
            /* Multi-line comment inside array
               listing another dependency */
            "heavy_machinery", // trailing item comment
          ],
          /* Multi-line block comment
             spanning multiple lines before object end */
          "Version": "2.4.0",
        }
        // Trailing EOF comment without newline
      `;

      const parsed = parseLooseJson<{
        ModId: string;
        ModName: string;
        Includes: string[];
        Version: string;
      }>(complexCommentedJson);

      expect(parsed.ModId).toBe('deep_space_rig');
      expect(parsed.ModName).toBe('Deep Space Mining Rig');
      expect(parsed.Includes).toEqual(['core_lib', 'heavy_machinery']);
      expect(parsed.Version).toBe('2.4.0');
    });

    it('tolerates single and multiple trailing commas in objects and arrays', () => {
      const trailingCommaJson = `
        {
          "Entity": "mining_laser",
          "Tiers": [ 1, 2, 3, ], // single trailing comma in array
          "Stats": {
            "Power": 50,
            "Range": 12, // single trailing comma in object
          },
          "Flags": [ "Heavy", "Consumable", , ], // consecutive/trailing commas
        }
      `;

      const parsed = parseLooseJson<{
        Entity: string;
        Tiers: number[];
        Stats: { Power: number; Range: number };
        Flags: string[];
      }>(trailingCommaJson);

      expect(parsed.Entity).toBe('mining_laser');
      expect(parsed.Tiers).toEqual([1, 2, 3]);
      expect(parsed.Stats).toEqual({ Power: 50, Range: 12 });
      expect(parsed.Flags).toEqual(['Heavy', 'Consumable']);
    });

    it('preserves comment markers (// and /* */) when they occur legitimately inside string literals', () => {
      const stringsWithComments = `{
        "Url": "https://spacebox.net/mods//catalog/*query*",
        "Description": "Line 1 // not a comment\\nLine 2 /* still not a comment */",
        "RegEx": "([a-z]+//[0-9]+)"
      }`;

      const parsed = parseLooseJson<{
        Url: string;
        Description: string;
        RegEx: string;
      }>(stringsWithComments);

      expect(parsed.Url).toBe('https://spacebox.net/mods//catalog/*query*');
      expect(parsed.Description).toBe('Line 1 // not a comment\nLine 2 /* still not a comment */');
      expect(parsed.RegEx).toBe('([a-z]+//[0-9]+)');
    });
  });

  // ==========================================================================
  // Test 2: Unicode UTF-8 BOM (\uFEFF) stripping
  // ==========================================================================
  describe('Test 2: Unicode UTF-8 BOM (\\uFEFF) stripping at file start', () => {
    it('strips UTF-8 BOM at index 0 without corrupting standard JSON structures', () => {
      const bomText = '\uFEFF{ "ModId": "bom_test_mod", "Version": "1.0.0" }';
      const parsed = parseLooseJson<{ ModId: string; Version: string }>(bomText);

      expect(parsed.ModId).toBe('bom_test_mod');
      expect(parsed.Version).toBe('1.0.0');
    });

    it('strips BOM when immediately followed by comments, whitespace, and multi-byte Unicode strings', () => {
      const unicodeWithBom =
        '\uFEFF// Ukrainian and International Localization\n' +
        '{\n' +
        '  "ModId": "ua_localization",\n' +
        '  "ModName": "Космічна Одіссея 🚀",\n' +
        '  "Author": "Олександр",\n' +
        '  "Description": "Підтримка української локалізації та розширення: ґ, є, і, ї",\n' +
        '  "Translations": {\n' +
        '    "welcome": "Ласкаво просимо в Spacebox!",\n' +
        '    "german": "Größenwahn & Überträger",\n' +
        '    "japanese": "宇宙ステーション"\n' +
        '  }\n' +
        '}\n';

      const parsed = parseLooseJson<{
        ModId: string;
        ModName: string;
        Author: string;
        Description: string;
        Translations: Record<string, string>;
      }>(unicodeWithBom);

      expect(parsed.ModId).toBe('ua_localization');
      expect(parsed.ModName).toBe('Космічна Одіссея 🚀');
      expect(parsed.Author).toBe('Олександр');
      expect(parsed.Translations['welcome']).toBe('Ласкаво просимо в Spacebox!');
      expect(parsed.Translations['german']).toBe('Größenwahn & Überträger');
      expect(parsed.Translations['japanese']).toBe('宇宙ステーション');
    });

    it('successfully loads a GameSet from FileSource when config.json has UTF-8 BOM', async () => {
      const source = createSyntheticGameSet();
      // Overwrite config.json with leading BOM bytes
      const bomConfig = '\uFEFF{ "ModId": "bom_gameset", "ModName": "BOM GameSet", "Version": "3.0" }';
      source.write('config.json', bomConfig);

      const loaded = await loadGameSet(source);
      expect(loaded.modId).toBe('bom_gameset');
      expect(loaded.modName).toBe('BOM GameSet');
      expect(loaded.version).toBe('3.0');
    });
  });

  // ==========================================================================
  // Test 3: Case-insensitive property lookup (ModId vs modid vs MODID, ID vs id)
  // ==========================================================================
  describe('Test 3: Case-insensitive property lookup', () => {
    it('retrieves properties irrespective of casing (ModId, modid, MODID, mOdId)', () => {
      const lowerObj = { modid: 'lowercase_mod', version: '1.0' };
      const upperObj = { MODID: 'UPPERCASE_MOD', VERSION: '2.0' };
      const mixedObj = { mOdId: 'mixed_case_mod', VeRsIoN: '3.0' };

      expect(lookupPropertyIgnoreCase(lowerObj, 'ModId')).toBe('lowercase_mod');
      expect(lookupPropertyIgnoreCase(upperObj, 'ModId')).toBe('UPPERCASE_MOD');
      expect(lookupPropertyIgnoreCase(mixedObj, 'ModId')).toBe('mixed_case_mod');

      expect(lookupPropertyIgnoreCase(lowerObj, 'version')).toBe('1.0');
      expect(lookupPropertyIgnoreCase(upperObj, 'VERSION')).toBe('2.0');
      expect(lookupPropertyIgnoreCase(mixedObj, 'VeRsIoN')).toBe('3.0');

      // Non-existent key returns undefined
      expect(lookupPropertyIgnoreCase(lowerObj, 'NonExistent')).toBeUndefined();
    });

    it('resolves block IDs and metadata when JSON keys have varying casing in loadGameSet', async () => {
      const source = new MockFileSource();
      source.writeJson('config.json', {
        modid: 'case_insensitive_mod',
        modname: 'Case Mod',
        version: '1.1',
      });

      // Block with lowercase keys: "id", "name", "category", "size", "mass"
      const lowerBlockJson = `
        {
          "id": "lowercase_cube",
          "name": "Lowercase Cube",
          "type": "block",
          "mass": 12,
          "durability": 80,
          "size": { "x": 2, "y": 1, "z": 1 },
          "textures": {
            "active": { "all": "cube_tex" }
          }
        }
      `;
      source.write('Blocks/Building/lowercase_cube/lowercase_cube.json', lowerBlockJson);
      source.write('Blocks/Building/lowercase_cube/cube_tex.png', new Uint8Array([1, 2, 3]));

      const loaded = await loadGameSet(source);
      expect(loaded.modId).toBe('case_insensitive_mod');
      expect(loaded.modName).toBe('Case Mod');

      const block = loaded.byId.get('case_insensitive_mod:lowercase_cube');
      expect(block).toBeDefined();
      expect(block?.name).toBe('Lowercase Cube');
      expect(block?.size).toEqual([2, 1, 1]);
    });
  });

  // ==========================================================================
  // Test 4: Syntax error detection & graceful error reporting
  // ==========================================================================
  describe('Test 4: Syntax error detection and error reporting', () => {
    it('throws SyntaxError on unclosed string literals when no fallback is provided', () => {
      const unclosedString = '{ "ID": "unterminated string literal without end quote }';
      expect(() => parseLooseJson(unclosedString)).toThrow(SyntaxError);
    });

    it('throws SyntaxError on unbalanced or missing braces', () => {
      // Missing closing brace
      const missingCloseBrace = '{ "ID": "test_block", "Config": { "Val": 10 }';
      expect(() => parseLooseJson(missingCloseBrace)).toThrow(SyntaxError);

      // Extra closing brace
      const extraCloseBrace = '{ "ID": "test_block" }}';
      expect(() => parseLooseJson(extraCloseBrace)).toThrow(SyntaxError);
    });

    it('throws SyntaxError on invalid unquoted tokens and illegal symbols', () => {
      const invalidToken = '{ "ID": unquoted_token_symbol }';
      expect(() => parseLooseJson(invalidToken)).toThrow(SyntaxError);

      const strayCharacters = '{ "ID": "ok" } @@@';
      expect(() => parseLooseJson(strayCharacters)).toThrow(SyntaxError);
    });

    it('gracefully returns fallback value without throwing when fallback is supplied', () => {
      const brokenInputs = [
        '{ "unclosed": ',
        '{ "id": unquoted }',
        '{{{{ broken',
        '',
        '   \n\t  ',
      ];

      const defaultFallback = { recovery: true, state: 'safe_fallback' };

      for (const input of brokenInputs) {
        const result = parseLooseJson(input, defaultFallback);
        expect(result).toEqual(defaultFallback);
      }
    });
  });

  // ==========================================================================
  // Test 5: Whitespace resilience (BOM, CRLF, tabs, blank object/array)
  // ==========================================================================
  describe('Test 5: Whitespace resilience', () => {
    it('parses Windows CRLF (\\r\\n) line endings mixed with tabs and spaces seamlessly', () => {
      const crlfJson =
        '{\r\n' +
        '\t"ModId": "crlf_mod",\r\n' +
        '\t"ModName": "Windows CRLF Mod",\r\n' +
        '\t"Items": [\r\n' +
        '\t\t"item1",\r\n' +
        '\t\t"item2",\r\n' +
        '\t],\r\n' +
        '}\r\n';

      const parsed = parseLooseJson<{ ModId: string; ModName: string; Items: string[] }>(crlfJson);
      expect(parsed.ModId).toBe('crlf_mod');
      expect(parsed.ModName).toBe('Windows CRLF Mod');
      expect(parsed.Items).toEqual(['item1', 'item2']);
    });

    it('distinguishes between completely empty file, whitespace-only, and blank JSON structures ({}, [])', () => {
      // Empty string throws or returns fallback
      expect(() => parseLooseJson('')).toThrow(SyntaxError);
      expect(parseLooseJson('', { empty: true })).toEqual({ empty: true });

      // Whitespace-only throws or returns fallback
      expect(() => parseLooseJson('   \r\n\t\t   ')).toThrow(SyntaxError);
      expect(parseLooseJson('   \r\n\t\t   ', null)).toBeNull();

      // Blank object "{}" is valid JSON
      const parsedObj = parseLooseJson('{}');
      expect(parsedObj).toEqual({});
      expect(typeof parsedObj).toBe('object');

      // Blank object with comments and whitespace "{ /* empty */ }"
      const parsedCommentedEmptyObj = parseLooseJson('{\n  // empty container\n}');
      expect(parsedCommentedEmptyObj).toEqual({});

      // Blank array "[]" is valid JSON
      const parsedArr = parseLooseJson('[]');
      expect(parsedArr).toEqual([]);
      expect(Array.isArray(parsedArr)).toBe(true);

      // Blank array with comments "[ /* no entries */ ]"
      const parsedCommentedEmptyArr = parseLooseJson('[\n  /* empty list */\n]');
      expect(parsedCommentedEmptyArr).toEqual([]);
    });
  });

  // ==========================================================================
  // Test 6: Round-trip serialization & dynamic parameters preservation
  // ==========================================================================
  describe('Test 6: Round-trip serialization and custom property preservation', () => {
    it('serializes data with clean 2-space formatting and preserves custom dynamic parameters', () => {
      const baseBlock: Record<string, unknown> = {
        ID: 'advanced_thruster',
        Mass: 15,
        Durability: 180,
      };

      const customParams: Record<string, unknown> = {
        ThermalDissipation: 0.95,
        SpecialVFX: 'blue_ion_plume',
        NestedFlags: { Overclockable: true, MaxHeat: 1500 },
      };

      const serialized = serializeJson(baseBlock, customParams);
      expect(serialized).toContain('"ID": "advanced_thruster"');
      expect(serialized).toContain('"ThermalDissipation": 0.95');
      expect(serialized).toContain('"SpecialVFX": "blue_ion_plume"');
      expect(serialized).toContain('"Overclockable": true');

      // Parse back using loose JSON parser to ensure 100% round-trip fidelity
      const roundTripped = parseLooseJson<Record<string, unknown>>(serialized);
      expect(roundTripped['ID']).toBe('advanced_thruster');
      expect(roundTripped['ThermalDissipation']).toBe(0.95);
      expect(roundTripped['SpecialVFX']).toBe('blue_ion_plume');
      expect(roundTripped['NestedFlags']).toEqual({ Overclockable: true, MaxHeat: 1500 });
    });
  });
});
