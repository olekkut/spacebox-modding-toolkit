import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  DEFAULT_VERSION_ID,
  SUPPORTED_VERSIONS,
  VERSION_PROFILES,
  compareVersions,
  detectTargetVersionFromConfig,
  getVersionProfile,
  isFieldAvailableInVersion,
} from '../src/schema/versions';
import {
  validateBlockForVersion,
  validateConfigForVersion,
  validateItemForVersion,
  validateMobForVersion,
  validateWorkspaceForVersion,
} from '../src/schema/validator';
import { canMigrate, previewMigration } from '../src/schema/migrator';
import { StudioStore } from '../src/ui/studio-store';
import { BlocksPanel } from '../src/ui/panels/blocks-panel';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('Spacebox Multi-Version Schema Profiles & Validator (Phase 1)', () => {
  it('registers 0.1.5.1 and 0.1.6 profiles with expected version ordering and feature sets', () => {
    expect(SUPPORTED_VERSIONS.map((p) => p.id)).toEqual(['0.1.5.1', '0.1.6']);
    expect(compareVersions('0.1.5.1', '0.1.6')).toBeLessThan(0);
    expect(compareVersions('0.1.6', '0.1.5.1')).toBeGreaterThan(0);
    expect(compareVersions('0.1.6', '0.1.6')).toBe(0);

    const v015 = getVersionProfile('0.1.5.1');
    const v016 = getVersionProfile('0.1.6');
    expect(v015.blockTypes).not.toContain('gyroscope');
    expect(v016.blockTypes).toContain('gyroscope');
    expect(v016.blockTypes).toContain('airlock');
    expect(v016.blockTypes).toContain('assembler');
    expect(v016.components.map((c) => c.id)).toContain('dispenser');
    expect(v016.itemTypes).toContain('melee');
    expect(v016.mobBehaviours).toContain('guard');

    expect(isFieldAvailableInVersion('Rotatable', 'block', '0.1.5.1')).toBe(false);
    expect(isFieldAvailableInVersion('Rotatable', 'block', '0.1.6')).toBe(true);
    expect(isFieldAvailableInVersion('OptionalIncludes', 'config', '0.1.5.1')).toBe(false);
    expect(isFieldAvailableInVersion('OptionalIncludes', 'config', '0.1.6')).toBe(true);
    expect(VERSION_PROFILES['0.1.6'].defaultConfigTemplate({ modId: 'demo', modName: 'Demo' }).MinBaseVersion).toBe('0.1.6');
  });

  it('auto-detects target version from config.json (extensions, base gamesets, and fallback)', () => {
    const ext015 = detectTargetVersionFromConfig({
      ModId: 'my_ext',
      Extends: 'default',
      MinBaseVersion: '0.1.5',
      Version: '1.0.0',
    });
    expect(ext015.versionId).toBe('0.1.5.1');
    expect(ext015.detected).toBe(true);

    const ext016 = detectTargetVersionFromConfig({
      ModId: 'my_ext_new',
      Extends: 'default',
      MinBaseVersion: '0.1.6',
      Version: '1.0.0',
    });
    expect(ext016.versionId).toBe('0.1.6');
    expect(ext016.detected).toBe(true);

    const extByOptional = detectTargetVersionFromConfig({
      ModId: 'opt_mod',
      Extends: 'default',
      OptionalIncludes: ['other_mod'],
    });
    expect(extByOptional.versionId).toBe('0.1.6');
    expect(extByOptional.detected).toBe(true);

    const base016 = detectTargetVersionFromConfig({
      ModId: 'default',
      Extends: 'empty',
      Version: '0.1.6',
    });
    expect(base016.versionId).toBe('0.1.6');
    expect(base016.detected).toBe(true);

    const missing = detectTargetVersionFromConfig({});
    expect(missing.versionId).toBe(DEFAULT_VERSION_ID);
    expect(missing.detected).toBe(false);
    expect(missing.reason).toBeTruthy();

    const unrecognized = detectTargetVersionFromConfig({ MinBaseVersion: '9.9.9' });
    expect(unrecognized.versionId).toBe(DEFAULT_VERSION_ID);
    expect(unrecognized.detected).toBe(false);
    expect(unrecognized.reason).toContain('9.9.9');
  });

  it('flags 0.1.6-only block fields, block types, and components as errors when targeting 0.1.5.1, and passes on 0.1.6', () => {
    const block016 = {
      ID: 'smart_gyro',
      Name: 'Smart Gyro',
      Type: 'gyroscope',
      Rotatable: true,
      GlowsWhenDropped: true,
      Textures: { Active: { All: 'gyro' }, Empty: { All: 'gyro_empty' } },
      Components: ['dispenser'],
      Door: { AutoCloseMode: 'powered' },
    };

    const diags015 = validateBlockForVersion(block016, '0.1.5.1', 'smart_gyro');
    const errors015 = diags015.filter((d) => d.severity === 'error');
    expect(errors015.some((d) => d.field === 'Type')).toBe(true);
    expect(errors015.some((d) => d.field === 'Rotatable')).toBe(true);
    expect(errors015.some((d) => d.field === 'GlowsWhenDropped')).toBe(true);
    expect(errors015.some((d) => d.field === 'Textures.Empty')).toBe(true);
    expect(errors015.some((d) => d.field === 'Components')).toBe(true);
    expect(errors015.some((d) => d.field === 'Door.AutoCloseMode')).toBe(true);

    const diags016 = validateBlockForVersion(block016, '0.1.6', 'smart_gyro');
    expect(diags016.filter((d) => d.severity === 'error')).toHaveLength(0);
  });

  it('flags deprecated 0.1.5 fields, renamed Default IDs, and 0.1.6-only item/mob/config types', () => {
    const legacyDoor = {
      ID: 'legacy_door',
      Type: 'door',
      Door: { AutoClose: false },
    };
    const doorDiags = validateBlockForVersion(legacyDoor, '0.1.6', 'legacy_door');
    expect(doorDiags.some((d) => d.severity === 'deprecated' && d.field === 'Door.AutoClose')).toBe(true);

    const renamedSafe = { ID: 'safe', Type: 'storage' };
    const safeDiags = validateBlockForVersion(renamedSafe, '0.1.6', 'safe');
    expect(safeDiags.some((d) => d.severity === 'deprecated' && d.message.includes('armored_titanium_crate'))).toBe(true);

    const cfgDiags015 = validateConfigForVersion({ OptionalIncludes: ['helper'] }, '0.1.5.1');
    expect(cfgDiags015.some((d) => d.severity === 'error' && d.field === 'OptionalIncludes')).toBe(true);

    const itemDiags015 = validateItemForVersion({ ID: 'sword', Type: 'melee', Durability: 50 }, '0.1.5.1', 'sword');
    expect(itemDiags015.some((d) => d.severity === 'error' && d.field === 'Type')).toBe(true);
    expect(itemDiags015.some((d) => d.severity === 'error' && d.field === 'Durability')).toBe(true);
    expect(validateItemForVersion({ ID: 'sword', Type: 'melee', Durability: 50 }, '0.1.6', 'sword').filter((d) => d.severity === 'error')).toHaveLength(0);

    const mobDiags015 = validateMobForVersion({ ID: 'sentry', Behaviour: 'guard' }, '0.1.5.1', 'sentry');
    expect(mobDiags015.some((d) => d.severity === 'error' && d.field === 'Behaviour')).toBe(true);
    expect(validateMobForVersion({ ID: 'sentry', Behaviour: 'guard' }, '0.1.6', 'sentry').filter((d) => d.severity === 'error')).toHaveLength(0);
  });

  it('supports stubbed migrator preview from 0.1.5.1 to 0.1.6 and workspace validation aggregation', () => {
    expect(canMigrate('0.1.5.1', '0.1.6')).toBe(true);
    expect(canMigrate('0.1.6', '0.1.5.1')).toBe(false);
    expect(canMigrate('0.1.6', '0.1.6')).toBe(false);

    const preview = previewMigration(
      {
        config: { ModId: 'test_mod', Extends: 'default', MinBaseVersion: '0.1.5' },
        blocks: [
          { id: 'my_door', raw: { ID: 'my_door', Type: 'door', Door: { AutoClose: false } } },
          { id: 'safe', raw: { ID: 'safe', Type: 'storage' } },
        ],
      },
      '0.1.5.1',
      '0.1.6',
    );
    expect(preview.supported).toBe(true);
    expect(preview.changes.some((c) => c.field === 'MinBaseVersion')).toBe(true);
    expect(preview.changes.some((c) => c.field === 'Door.AutoCloseMode')).toBe(true);
    expect(preview.changes.some((c) => c.kind === 'rename-id' && c.toValue === 'armored_titanium_crate')).toBe(true);

    const wsResult = validateWorkspaceForVersion(
      {
        config: { ModId: 'test_mod', Extends: 'default', MinBaseVersion: '0.1.5' },
        blocks: [{ id: 'bad_block', raw: { ID: 'bad_block', Type: 'cube', Rotatable: true } }],
      },
      '0.1.5.1',
    );
    expect(wsResult.counts.error).toBe(1);
    expect(wsResult.byEntity.get('block:bad_block')?.length).toBe(1);
  });

  describe('BlocksPanel & StudioStore version-gating integration', () => {
    let cleanupDom: () => void;
    let container: MockElement;
    let store: StudioStore;

    const cb: ModHubCallbacks = {
      onStatus: () => {},
      onError: () => {},
      onOpenInStudio: () => {},
      onOpenInShips: () => {},
    };

    beforeEach(() => {
      cleanupDom = installMockDom();
      container = (globalThis as any).document.createElement('div');
      store = new StudioStore();
    });

    afterEach(() => {
      cleanupDom();
    });

    it('hides 0.1.6-only inspector fields when targeting 0.1.5.1 and shows them on 0.1.6', () => {
      store.setTargetVersion('0.1.5.1');
      const panel = new BlocksPanel(container as any, store, cb);
      panel.mount();

      const sec015 = container.querySelector<MockElement>('#blk-v016-section');
      expect(sec015).toBeNull();

      store.setTargetVersion('0.1.6');
      const sec016 = container.querySelector<MockElement>('#blk-v016-section');
      expect(sec016).not.toBeNull();

      panel.destroy();
    });
  });
});
