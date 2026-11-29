import { describe, expect, it } from 'vitest';
import { parseLooseJson, serializeJson } from '../src/core/gameset';

describe('Tolerant JSON Parser & Serializer', () => {
  describe('Comment Stripping', () => {
    it('strips single-line // comments at start of line and inline', () => {
      const raw = `
      // Header comment
      {
        // Property comment
        "ID": "test_item", // inline comment
        "Count": 5
      }
      `;
      const parsed = parseLooseJson<{ ID: string; Count: number }>(raw);
      expect(parsed).toEqual({ ID: 'test_item', Count: 5 });
    });

    it('strips multi-line /* ... */ block comments', () => {
      const raw = `
      /* Block comment
         spanning multiple lines */
      {
        "Name": /* inline block */ "Space Helmet",
        "Durability": 100
      }
      `;
      const parsed = parseLooseJson<{ Name: string; Durability: number }>(raw);
      expect(parsed).toEqual({ Name: 'Space Helmet', Durability: 100 });
    });

    it('preserves // and /* */ when they occur inside string literals', () => {
      const raw = `{
        "Url": "https://spacebox.example/api//v1",
        "Pattern": "/* do not strip this */",
        "CommentInString": "Line // comment inside string"
      }`;
      const parsed = parseLooseJson<Record<string, string>>(raw);
      expect(parsed.Url).toBe('https://spacebox.example/api//v1');
      expect(parsed.Pattern).toBe('/* do not strip this */');
      expect(parsed.CommentInString).toBe('Line // comment inside string');
    });

    it('handles escaped quotes inside strings adjacent to comments', () => {
      const raw = `{
        "Description": "He said, \\"Hello World\\" // not a comment",
        "Valid": true // actual comment
      }`;
      const parsed = parseLooseJson<{ Description: string; Valid: boolean }>(raw);
      expect(parsed.Description).toBe('He said, "Hello World" // not a comment');
      expect(parsed.Valid).toBe(true);
    });
  });

  describe('Trailing Commas', () => {
    it('strips trailing commas in objects and arrays', () => {
      const raw = `{
        "Items": [ "rock", "dust", "ore", ],
        "Config": {
          "Max": 100,
          "Min": 10,
        },
      }`;
      const parsed = parseLooseJson<{ Items: string[]; Config: { Max: number; Min: number } }>(raw);
      expect(parsed.Items).toEqual(['rock', 'dust', 'ore']);
      expect(parsed.Config).toEqual({ Max: 100, Min: 10 });
    });

    it('preserves commas inside string values', () => {
      const raw = `{
        "Text": "a, b, c, ",
        "List": ["item, with, commas, "]
      }`;
      const parsed = parseLooseJson<{ Text: string; List: string[] }>(raw);
      expect(parsed.Text).toBe('a, b, c, ');
      expect(parsed.List[0]).toBe('item, with, commas, ');
    });
  });

  describe('UTF-8 BOM (Byte Order Mark)', () => {
    it('strips UTF-8 BOM character \\uFEFF at offset 0', () => {
      const rawWithBom = '\uFEFF{ "ModId": "custom_mod", "Version": "1.0" }';
      const parsed = parseLooseJson<{ ModId: string; Version: string }>(rawWithBom);
      expect(parsed.ModId).toBe('custom_mod');
      expect(parsed.Version).toBe('1.0');
    });
  });

  describe('Fallback & Error Handling', () => {
    it('returns provided fallback object on invalid JSON syntax without throwing', () => {
      const invalid = '{ "Unclosed": ';
      const fallback = { status: 'fallback_applied' };
      const parsed = parseLooseJson(invalid, fallback);
      expect(parsed).toEqual(fallback);
    });

    it('returns fallback on empty or whitespace-only string', () => {
      const fallback = { empty: true };
      expect(parseLooseJson('', fallback)).toEqual(fallback);
      expect(parseLooseJson('   \n\t  ', fallback)).toEqual(fallback);
    });
  });

  describe('Custom Dynamic Parameters & Serialization', () => {
    it('parses and preserves unknown dynamic parameters', () => {
      const raw = `{
        "ID": "custom_cannon",
        "Damage": 50,
        "CustomThermalEfficiency": 0.85,
        "EngineHooks": { "OnFire": "custom_sound" }
      }`;
      const parsed = parseLooseJson<Record<string, unknown>>(raw);
      expect(parsed['CustomThermalEfficiency']).toBe(0.85);
      expect(parsed['EngineHooks']).toEqual({ OnFire: 'custom_sound' });
    });

    it('serializes data with clean 2-space indentation and includes customParams', () => {
      const baseData = { ID: 'drill_mk1', Tier: 2 };
      const customParams = { OverheatRate: 1.5, ModAuthor: 'SpaceDev' };
      const output = serializeJson(baseData, customParams);

      expect(output).toContain('"ID": "drill_mk1"');
      expect(output).toContain('"Tier": 2');
      expect(output).toContain('"OverheatRate": 1.5');
      expect(output).toContain('"ModAuthor": "SpaceDev"');
      // Verifies valid JSON round-trip
      expect(JSON.parse(output)).toEqual({
        ID: 'drill_mk1',
        Tier: 2,
        OverheatRate: 1.5,
        ModAuthor: 'SpaceDev',
      });
    });
  });
});
