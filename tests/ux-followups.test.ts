import { describe, it, expect, afterEach } from 'vitest';
import { buildDescription, buildTag, formatBuildDate, versionLabel, type BuildInfo } from '../src/core/brand';
import { DEFAULT_WORKSPACE_DEFAULTS } from '../src/core/preferences';
import { DEFAULT_SHIP_PHYSICS } from '../src/core/ships-config';
import { DEFAULT_VERSION_ID, LATEST_VERSION_ID, SUPPORTED_VERSIONS, detectTargetVersionFromConfig } from '../src/schema/versions';
import { DynamicParamsEditor } from '../src/ui/components/dynamic-params';
import { ShipsConfigPanel } from '../src/ui/panels/ships-config-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom } from './helpers/mock-dom';

const build: BuildInfo = { number: 412, sha: 'a0181e7', date: '2026-12-08T13:21:08+01:00' };

describe('build stamp labels', () => {
  it('shows the build number in the version label for both channels', () => {
    expect(versionLabel('dev', build)).toBe('Epoch 0 (Alpha) dev-nightly-build #412');
    expect(versionLabel('main', build)).toBe('Epoch 0 (Alpha) #412');
    expect(versionLabel('dev', build, 'Epoch 0 Alpha')).toBe('Epoch 0 Alpha dev-nightly-build #412');
  });

  it('falls back to the commit, then to nothing, when the build number is unknown', () => {
    expect(buildTag({ number: null, sha: 'a0181e7', date: '' })).toBe('@a0181e7');
    expect(buildTag({ number: null, sha: '', date: '' })).toBe('');
    expect(versionLabel('dev', { number: null, sha: '', date: '' })).toBe('Epoch 0 (Alpha) dev-nightly-build');
  });

  it('describes the build with its number, commit and UTC update date', () => {
    expect(formatBuildDate(build.date)).toBe('2026-12-08');
    expect(formatBuildDate('not a date')).toBe('');
    expect(buildDescription(build)).toBe('Build 412 · commit a0181e7 · updated 2026-12-08');
    expect(buildDescription({ number: null, sha: '', date: '' })).toBe('');
  });
});

describe('target version defaults', () => {
  it('defaults new mods to the newest supported game version', () => {
    expect(LATEST_VERSION_ID).toBe(SUPPORTED_VERSIONS[SUPPORTED_VERSIONS.length - 1]!.id);
    expect(LATEST_VERSION_ID).toBe('0.1.6');
    expect(DEFAULT_WORKSPACE_DEFAULTS.defaultTargetVersion).toBe(LATEST_VERSION_ID);
  });

  it('still reads unversioned mods as the older format', () => {
    expect(DEFAULT_VERSION_ID).toBe('0.1.5.1');
    expect(detectTargetVersionFromConfig({ Name: 'Old mod' }).versionId).toBe('0.1.5.1');
  });
});

describe('dynamic parameters add row', () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => { cleanup?.(); cleanup = null; });

  const mountEditor = (target: Record<string, unknown>) => {
    cleanup = installMockDom();
    const container = (globalThis as any).document.createElement('div');
    const changes: string[] = [];
    const ed = new DynamicParamsEditor({
      container,
      target,
      knownKeys: [{ key: 'Speed', type: 'number' }, { key: 'Enabled', type: 'boolean' }],
      onChange: (_t, k) => changes.push(String(k)),
    });
    ed.mount();
    const add = (key: string, value: string) => {
      container.querySelector('.dp-add-key-input').value = key;
      container.querySelector('.dp-add-val-input').value = value;
      container.querySelector('.dp-add-btn').click();
    };
    return { container, add, changes };
  };

  it('has a single add path (no separate "+ Add parameter" panel)', () => {
    const { container } = mountEditor({});
    expect(container.querySelector('.st-dyn-add-btn')).toBeNull();
    expect(container.querySelector('.dp-add-key-input')).toBeTruthy();
  });

  it('starts a known key at a value of its type when no value is given', () => {
    const target: Record<string, unknown> = {};
    const { add } = mountEditor(target);
    add('Speed', '');
    add('Enabled', '');
    expect(target).toEqual({ Speed: 0, Enabled: false });
  });

  it('parses numbers, booleans and JSON values typed into the value box', () => {
    const target: Record<string, unknown> = {};
    const { add, changes } = mountEditor(target);
    add('A', '2.5');
    add('B', 'true');
    add('C', '{"x":1}');
    add('D', 'hello');
    expect(target).toEqual({ A: 2.5, B: true, C: { x: 1 }, D: 'hello' });
    expect(changes).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('Ships panel labels', () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => { cleanup?.(); cleanup = null; });

  const mountShips = (targetVersion: '0.1.5.1' | '0.1.6') => {
    cleanup = installMockDom();
    const store = new StudioStore();
    store.targetVersion = targetVersion;
    (store.entities as unknown as { shipPhysics: unknown }).shipPhysics = { ...DEFAULT_SHIP_PHYSICS };
    const el = (globalThis as any).document.createElement('div');
    const panel = new ShipsConfigPanel(el, store, { onStatus: () => {} } as never);
    panel.mount();
    return el;
  };

  it('notes that a 0.1.5.1 target ignores ships.json', () => {
    const el = mountShips('0.1.5.1');
    expect(el.querySelector('#ships-cfg-version-note')).toBeTruthy();
    expect(el.textContent).toContain('ignores it');
  });

  it('shows no note for 0.1.6, no extra Undo button, and clear fuel labels', () => {
    const el = mountShips('0.1.6');
    expect(el.querySelector('#ships-cfg-version-note')).toBeNull();
    expect(el.querySelector('#ships-cfg-undo-btn')).toBeNull();
    expect(el.textContent).toContain('Reset to Defaults');
    expect(el.textContent).toContain('Thrust fuel per minute');
    expect(el.textContent).not.toContain('Thrust Burn (60s)');
  });
});
