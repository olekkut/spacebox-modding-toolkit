import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseFieldHelp, FieldSchemaRegistry, parseFieldHelpFile } from '../src/core/field-schema';
import { createFieldSchemaRegistry } from '../src/core/spacebox-help';
import { fieldMenuItems, runFieldAction } from '../src/ui/components/field-menu';
import { local } from './local-paths';

describe('field schema registry', () => {
  it('extracts default, range and optionality from help text', () => {
    expect(parseFieldHelp('B', 'PowerToDrill', 'Needs a tier. Default 1, range 0-255.')).toMatchObject({ default: 1, min: 0, max: 255, optional: true });
    expect(parseFieldHelp('P', 'Speed', 'Flight speed. Default: 5.')).toMatchObject({ default: 5 });
    expect(parseFieldHelp('B', 'Unbreakable', 'Cannot be broken. Default false.')).toMatchObject({ default: false });
    const d = parseFieldHelp('A', 'DensityThreshold', 'Higher is emptier. Default 33-45.');
    expect(d.default).toBeUndefined();
    expect(d.min).toBeUndefined();
    expect(parseFieldHelp('C', 'Damage', 'Damage 0-255.')).toMatchObject({ min: 0, max: 255, optional: false });
    expect(parseFieldHelp('B', 'Type', 'Behavior class. Default: "block".')).toMatchObject({ default: 'block', optional: true });
    expect(parseFieldHelp('B', 'Size', 'Grid footprint 1-16 (default 1x1x1).')).toMatchObject({ min: 1, max: 16 });
    expect(parseFieldHelp('B', 'Size', 'Grid footprint 1-16 (default 1x1x1).').default).toBeUndefined();
    expect(parseFieldHelp('SeatJSON', 'Offset', 'Forward shift -0.5 to 0.5. Default 0.')).toMatchObject({
      default: 0,
      min: -0.5,
      max: 0.5,
      optional: true,
    });
  });

  it('lets a loaded help file override built-ins and clamps to ranges', () => {
    const reg = createFieldSchemaRegistry({ ModConfig: { OxygenConsumeInterval: 'Seconds. Default: 12.' } });
    expect(reg.defaultValue('ModConfig', 'OxygenConsumeInterval')).toBe(12);
    const r2 = new FieldSchemaRegistry({ T: { F: 'Value 0-10.' } });
    expect(r2.clamp('T', 'F', 99)).toBe(10);
    expect(r2.clamp('T', 'Unknown', 99)).toBe(99);
  });

  it('parses a help file and ignores bad input', () => {
    expect(parseFieldHelpFile('not json')).toEqual({});
    expect(parseFieldHelpFile('\uFEFF{"A":{"x":"Default: 3."},"B":5}')).toEqual({ A: { x: 'Default: 3.' } });
  });

  it('offers reset only when a default exists, and remove only for removable fields', () => {
    const schema = new FieldSchemaRegistry({ T: { A: 'Default: 2.', B: 'No default here.' } });
    const labels = (field: string, remove?: () => void) => fieldMenuItems({ schemaType: 'T', field, schema, remove }).map((i) => `${i.label}:${i.enabled}`);
    expect(labels('A')).toEqual(['Reset to default:true', 'Copy JSON:true', 'Paste JSON:true']);
    expect(labels('B', () => {})).toEqual(['Reset to default:false', 'Copy JSON:true', 'Paste JSON:true', 'Remove B:true']);
  });

  it('runs reset, copy, paste and remove against a control and the model', async () => {
    const schema = new FieldSchemaRegistry({ T: { A: 'Default: 2.' } });
    const model: Record<string, unknown> = { A: 9 };
    const input: any = { type: 'text', value: '9', dispatchEvent() { return true; } };
    let changes = 0;
    let clip = '';
    const clipboard = { read: async () => clip, write: async (s: string) => { clip = s; } };
    const t = { schemaType: 'T', field: 'A', schema, input, get: () => model.A, remove: () => { delete model.A; }, onChange: () => { changes++; } };

    expect(await runFieldAction(t, 'reset', clipboard)).toBe(true);
    expect(input.value).toBe('2');
    await runFieldAction(t, 'copy', clipboard);
    expect(clip).toBe('9');
    clip = '42';
    await runFieldAction(t, 'paste', clipboard);
    expect(input.value).toBe('42');
    await runFieldAction(t, 'remove', clipboard);
    expect('A' in model).toBe(false);
    expect(input.value).toBe('');
    expect(changes).toBe(3);
  });

  it.skipIf(!local.gameSet)('reads defaults from the real field-help file', () => {
    const p = join(local.gameSet!, '..', '..', '..', 'Resources', 'Editor', 'field-help.json');
    if (!existsSync(p)) return;
    const reg = new FieldSchemaRegistry(parseFieldHelpFile(readFileSync(p, 'utf8')));
    expect(reg.defaultValue('ModConfig', 'OxygenConsumeInterval')).toBe(10);
    expect(reg.get('BlockJSON', 'PowerToDrill')).toMatchObject({ default: 1, min: 0, max: 255 });
    expect(reg.defaultValue('ProjectileJSON', 'Speed')).toBe(5);
  });
});
