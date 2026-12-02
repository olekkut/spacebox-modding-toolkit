import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FieldSchemaRegistry,
  parseFieldHelpFile,
  resolveNestedSchemaType,
} from '../src/core/field-schema';
import {
  BLOCK_FIELD_HELP,
  BLOCK_TYPE_HELP,
  BUILTIN_FIELD_HELP,
  createFieldSchemaRegistry,
  type Spacebox016BlockType,
} from '../src/core/spacebox-help';
import {
  fieldHelpBadgeHtml,
  installFieldTooltips,
  resolveFieldHelp,
} from '../src/ui/components/field-help-tooltip';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { local } from './local-paths';

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

const NEW_016_BLOCK_TYPES: readonly Spacebox016BlockType[] = [
  'airlock',
  'assembler',
  'bait',
  'block',
  'charger',
  'fuelport',
  'gyroscope',
  'modular',
  'neonsign',
  'repairbench',
  'repellent',
  'sorter',
  'spotlight',
  'tank',
  'vent',
  'waypointbeacon',
];

const NEW_016_BLOCK_FIELDS: readonly string[] = [
  'Airlock',
  'Assembler',
  'Charger',
  'Dispenser',
  'FuelPort',
  'Gyroscope',
  'Neon',
  'RepairBench',
  'Repellent',
  'Seat',
  'Sorter',
  'Spotlight',
  'Tank',
  'Components',
  'Consumer',
  'Climbable',
  'FacesPlayer',
  'GlowsWhenDropped',
  'Rotatable',
  'SenseColor',
  'Steps',
  'Upright',
];

describe('Milestone 2 — Spacebox 0.1.6 Field-Help Schema, Clean-Room Catalogs & Nested Tooltips', () => {
  let cleanupDom: (() => void) | null = null;

  beforeEach(() => {
    cleanupDom = installMockDom();
  });

  afterEach(() => {
    cleanupDom?.();
    cleanupDom = null;
  });

  it('1. covers all 127 Spacebox 0.1.6 schema types, 16 new block types, 22 BlockJSON sections/fields, GravityBlackHole, Mobs/Items/Projectiles, Structures, Ships, and Presets offline', () => {
    const reg = createFieldSchemaRegistry();
    expect(reg.types().length).toBe(127);

    for (const bt of NEW_016_BLOCK_TYPES) {
      expect(BLOCK_TYPE_HELP[bt]?.length, `Missing BLOCK_TYPE_HELP.${bt}`).toBeGreaterThan(15);
      expect(reg.describe('BlockTypes', bt).length, `Missing BlockTypes.${bt}`).toBeGreaterThan(15);
    }

    for (const bf of NEW_016_BLOCK_FIELDS) {
      expect(reg.describe('BlockJSON', bf).length, `Missing BlockJSON.${bf}`).toBeGreaterThan(15);
    }

    expect(BLOCK_FIELD_HELP.Rotatable).toContain('Default: false');
    expect(reg.defaultValue('BlockJSON', 'Rotatable')).toBe(false);
    expect(reg.defaultValue('BlockJSON', 'Upright')).toBe(false);
    expect(reg.defaultValue('BlockJSON', 'FacesPlayer')).toBe(false);
    expect(reg.defaultValue('BlockJSON', 'Steps')).toBe(false);
    expect(reg.defaultValue('BlockJSON', 'Climbable')).toBe(false);
    expect(reg.defaultValue('BlockJSON', 'GlowsWhenDropped')).toBe(false);
    expect(reg.defaultValue('BlockJSON', 'Type')).toBe('block');

    // GravityBlackHoleJSON & DoorJSON 0.1.6 fields
    for (const f of ['Power', 'Delay', 'CollapseSound', 'ImplodeSound', 'Explosion']) {
      expect(reg.describe('GravityBlackHoleJSON', f).length).toBeGreaterThan(10);
    }
    for (const f of ['AutoClose', 'AutoCloseMode', 'PowerUsage', 'OpenInPlace', 'Key', 'NeedsPower', 'Split', 'SlideDirections']) {
      expect(reg.describe('DoorJSON', f).length).toBeGreaterThan(10);
    }

    // 0.1.6 ItemTypes, MobBehaviours, ProjectileEmpJSON, ModConfig.OptionalIncludes, GeneratorJSON, TutorialTasks
    for (const it of ['locator', 'death_beacon', 'melee']) {
      expect(reg.describe('ItemTypes', it).length).toBeGreaterThan(10);
    }
    for (const mb of ['parasite', 'guard', 'egg', 'homing']) {
      expect(reg.describe('MobBehaviours', mb).length).toBeGreaterThan(10);
    }
    expect(reg.describe('ProjectileJSON', 'Emp').length).toBeGreaterThan(10);
    expect(reg.describe('ProjectileEmpJSON', 'StunSeconds').length).toBeGreaterThan(10);
    expect(reg.describe('ModConfig', 'OptionalIncludes').length).toBeGreaterThan(10);
    expect(reg.describe('GeneratorJSON', 'Spacers').length).toBeGreaterThan(10);
    expect(reg.describe('GeneratorJSON', 'Structures').length).toBeGreaterThan(10);
    expect(reg.describe('TutorialTasks', 'pin_recipe').length).toBeGreaterThan(10);
    expect(reg.describe('TutorialTasks', 'set_ship_key').length).toBeGreaterThan(10);

    // Structures, Ships (ShipPhysicsSettings), and Presets (StartPresetJSON, WorldRulesData, ServerRules)
    expect(reg.describe('StructureJSON', 'Palette').length).toBeGreaterThan(10);
    expect(reg.describe('StructurePaletteJSON', 'MobPost').length).toBeGreaterThan(10);
    expect(reg.describe('StructureSlotJSON', 'Pool').length).toBeGreaterThan(10);
    expect(reg.describe('StructurePoolPieceJSON', 'MaxPerLayout').length).toBeGreaterThan(10);
    expect(reg.describe('ShipPhysicsSettings', 'FuelPerThrust').length).toBeGreaterThan(10);
    expect(reg.describe('ShipPhysicsSettings', 'FuelPerTorque').length).toBeGreaterThan(10);
    expect(reg.describe('StartPresetJSON', 'WorldSettings').length).toBeGreaterThan(10);
    expect(reg.describe('WorldRulesData', 'Gameplay').length).toBeGreaterThan(10);
    expect(reg.describe('ServerRules', 'BlackHoles').length).toBeGreaterThan(10);
  });

  it('2. resolves nested 0.1.6 section paths across FieldSchemaRegistry, resolveFieldHelp, and installFieldTooltips', () => {
    const reg = createFieldSchemaRegistry();
    const known = new Set(reg.types());

    expect(resolveNestedSchemaType('BlockJSON', ['Gravity', 'BlackHole'], known)).toBe('GravityBlackHoleJSON');
    expect(resolveNestedSchemaType('BlockJSON', ['Gravity', 'BlackHole', 'Explosion'], known)).toBe('ExplosiveJSON');
    expect(resolveNestedSchemaType('StartPresetJSON', ['WorldSettings', 'Gameplay'], known)).toBe('ServerRules');

    const bhPower = resolveFieldHelp(reg, 'BlockJSON', 'Gravity.BlackHole.Power');
    expect(bhPower?.type).toBe('GravityBlackHoleJSON');
    expect(bhPower?.field).toBe('Power');
    expect(bhPower?.description.length).toBeGreaterThan(10);

    const bhBlast = resolveFieldHelp(reg, 'BlockJSON', 'Gravity.BlackHole.Explosion.BlastRadius');
    expect(bhBlast?.type).toBe('ExplosiveJSON');
    expect(bhBlast?.field).toBe('Radius');

    const airlockPull = resolveFieldHelp(reg, 'BlockJSON.Airlock', 'PullSeconds');
    expect(airlockPull?.type).toBe('AirlockJSON');
    expect(airlockPull?.field).toBe('PullSeconds');

    const doorSlide = resolveFieldHelp(reg, 'BlockJSON', 'Door.SlideDirections');
    expect(doorSlide?.type).toBe('DoorJSON');
    expect(doorSlide?.field).toBe('SlideDirections');

    const empJam = resolveFieldHelp(reg, 'ProjectileJSON', 'Emp.PlayerJamSeconds');
    expect(empJam?.type).toBe('ProjectileEmpJSON');
    expect(empJam?.field).toBe('PlayerJamSeconds');

    const homingTurn = resolveFieldHelp(reg, 'ItemJSON', 'Weapon.Homing.TurnRate');
    expect(homingTurn?.type).toBe('WeaponHomingJSON');
    expect(homingTurn?.field).toBe('TurnRate');

    const structPlacement = resolveFieldHelp(reg, 'GeneratorJSON', 'Structures[0].Placement');
    expect(structPlacement?.type).toBe('StructureRuleJSON');
    expect(structPlacement?.field).toBe('Placement');

    const poolWeight = resolveFieldHelp(reg, 'StructureJSON', 'Slots[0].Pool.Pieces[0].Weight');
    expect(poolWeight?.type).toBe('StructurePoolPieceJSON');
    expect(poolWeight?.field).toBe('Weight');

    const badge = fieldHelpBadgeHtml(reg, 'BlockJSON', 'Gravity.BlackHole.Delay');
    expect(badge).toContain('data-help-type="GravityBlackHoleJSON"');
    expect(badge).toContain('data-help-field="Delay"');

    // DOM ancestor data-help-section chaining in installFieldTooltips
    const doc = (globalThis as unknown as { document: { createElement: (tag: string) => MockElement } }).document;
    const root = doc.createElement('div');
    root.innerHTML = `
      <div class="mh-stage" id="mh-sec-blocks">
        <div class="dcc-sec" data-help-section="Gravity">
          <div class="dcc-sec-body" data-help-section="BlackHole">
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Delay</label>
              <div class="dcc-prop-val"><input type="number" value="5" /></div>
            </div>
          </div>
        </div>
        <div class="dcc-sec" data-help-section="Airlock">
          <div class="dcc-prop-row" data-help-field="PullSeconds">
            <label class="dcc-prop-label">Pull Duration</label>
            <div class="dcc-prop-val"><input type="number" value="1.5" /></div>
          </div>
        </div>
      </div>
    `;

    installFieldTooltips(asHtml(root), () => reg, '');
    const tips = root.querySelectorAll<MockElement>('.dcc-help-tip');
    expect(tips).toHaveLength(2);
    expect(tips[0]?.dataset.helpType).toBe('GravityBlackHoleJSON');
    expect(tips[0]?.dataset.helpField).toBe('Delay');
    expect(tips[1]?.dataset.helpType).toBe('AirlockJSON');
    expect(tips[1]?.dataset.helpField).toBe('PullSeconds');

    // Loading official-shaped override updates nested badges in place on re-run
    reg.load({
      GravityBlackHoleJSON: {
        Delay: 'Custom override singularity delay. Default: 9.',
      },
    });
    installFieldTooltips(asHtml(root), () => reg, '');
    expect(tips[0]?.dataset.helpDesc).toBe('Custom override singularity delay. Default: 9.');
    expect(reg.defaultValue('BlockJSON', 'Gravity.BlackHole.Delay')).toBe(9);
  });

  it.skipIf(!local.gameSet016)(
    '3. parses all 127 schema types from real Spacebox 0.1.6 field-help.json with full built-in parity and strict clean-room originality',
    () => {
      const helpPath = resolve(local.gameSet016!, '../../../Resources/Editor/field-help.json');
      expect(existsSync(helpPath)).toBe(true);

      const rawText = readFileSync(helpPath, 'utf8');
      const parsedDefs = parseFieldHelpFile(rawText);
      const officialTypes = Object.keys(parsedDefs);
      expect(officialTypes.length).toBe(127);

      const officialReg = new FieldSchemaRegistry(parsedDefs);
      expect(officialReg.types().length).toBe(127);

      // Verify structured extraction accuracy on tricky 0.1.6 entries
      expect(officialReg.get('BlockJSON', 'Size')?.default).toBeUndefined();
      expect(officialReg.get('BlockJSON', 'Size')).toMatchObject({ min: 1, max: 16 });
      expect(officialReg.get('BlockJSON', 'StorageSize')?.default).toBeUndefined();
      expect(officialReg.get('SeatJSON', 'Offset')).toMatchObject({ default: 0, min: -0.5, max: 0.5 });
      expect(officialReg.get('CannonJSON', 'Power')).toMatchObject({ default: 15, min: 0, max: 8000 });
      expect(officialReg.defaultValue('BlockJSON', 'Rotatable')).toBe(false);
      expect(officialReg.defaultValue('BlockJSON', 'Climbable')).toBe(false);
      expect(officialReg.defaultValue('BlockJSON', 'Steps')).toBe(false);

      // Verify nested resolution works seamlessly against the real 0.1.6 registry
      expect(resolveFieldHelp(officialReg, 'BlockJSON', 'Gravity.BlackHole.Power')?.type).toBe(
        'GravityBlackHoleJSON',
      );
      expect(resolveFieldHelp(officialReg, 'ProjectileJSON', 'Emp.StunSeconds')?.type).toBe(
        'ProjectileEmpJSON',
      );
      expect(resolveFieldHelp(officialReg, 'StartPresetJSON', 'WorldSettings.Gameplay.BlackHoles')?.type).toBe(
        'ServerRules',
      );

      // Every single 0.1.6 type and field key has an offline BUILTIN_FIELD_HELP counterpart,
      // and zero verbatim sentences (>= 20 chars) are copied from the proprietary file.
      const missingBuiltinFields: string[] = [];
      const verbatimMatches: string[] = [];
      for (const [typeName, fields] of Object.entries(parsedDefs)) {
        const builtinSection = BUILTIN_FIELD_HELP[typeName];
        if (!builtinSection) {
          missingBuiltinFields.push(`${typeName}.*`);
          continue;
        }
        for (const [fieldName, officialProse] of Object.entries(fields)) {
          const builtinProse = builtinSection[fieldName];
          if (!builtinProse) {
            missingBuiltinFields.push(`${typeName}.${fieldName}`);
            continue;
          }
          const normOfficial = officialProse.trim().toLowerCase();
          const normBuiltin = builtinProse.trim().toLowerCase();
          if (normOfficial.length >= 20 && normBuiltin === normOfficial) {
            verbatimMatches.push(`${typeName}.${fieldName}`);
          }
        }
      }
      expect(missingBuiltinFields).toEqual([]);
      expect(verbatimMatches).toEqual([]);
    },
  );
});
