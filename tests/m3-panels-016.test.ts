import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPACEBOX_016_BLOCK_TYPES, type BlockJSON } from '../src/core/blocks';
import type {
  ConsumableItemJSON,
  EquipmentItemJSON,
  ItemJSON,
  LocatorItemJSON,
  MeleeItemJSON,
  WeaponItemJSON,
} from '../src/core/items';
import type { MobJSON } from '../src/core/mobs';
import { createPresetProject } from '../src/core/model-studio';
import type { ProjectileJSON } from '../src/core/projectiles';
import type { ModHubCallbacks } from '../src/ui/mod-hub-types';
import { BlocksPanel, toBlockJSON } from '../src/ui/panels/blocks-panel';
import { ItemsPanel } from '../src/ui/panels/items-panel';
import { MobsPanel } from '../src/ui/panels/mobs-panel';
import { ProjectilesPanel } from '../src/ui/panels/projectiles-panel';
import { ProjectilePreview } from '../src/ui/preview/projectile-preview';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import { local } from './local-paths';

const noopCallbacks: ModHubCallbacks = {
  onStatus: () => {},
  onError: () => {},
  onOpenInStudio: () => {},
  onOpenInShips: () => {},
};

function makeContainer(): MockElement {
  return (globalThis as unknown as { document: { createElement(tag: string): MockElement } }).document.createElement('div');
}

function asHtml(el: MockElement): HTMLElement {
  return el as unknown as HTMLElement;
}

describe('Milestone 3 — Spacebox 0.1.6 Panels & Preview Parity (Blocks, Mobs, Items, Projectiles)', () => {
  let cleanupDom: () => void;

  beforeEach(() => {
    cleanupDom = installMockDom();
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('1. BlocksPanel supports all 16 Spacebox 0.1.6 block types (version-gated on 0.1.5.1), edits all 22 0.1.6 sections/fields with "?" tooltips, and supports Undo/Redo', () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.5.1');
    const host = makeContainer();
    const panel = new BlocksPanel(asHtml(host), store, noopCallbacks);
    panel.mount();

    // Version gating on 0.1.5.1: 0.1.6-only block types are hidden unless already on the block
    const sel015 = host.querySelector<MockElement>('#blk-type-select')!;
    const opts015 = sel015.querySelectorAll('option').map((o) => o.attributes['value'] || o.text);
    expect(opts015).not.toContain('airlock');
    expect(opts015).not.toContain('gyroscope');

    // If a block already has rawType = 'airlock' under 0.1.5.1, it stays preserved in #blk-type-select and renders Airlock section
    store.project.meta.rawType = 'airlock';
    store.project.meta.rawBlockJson = { Type: 'airlock', Airlock: { Range: 3, PullSeconds: 2, PowerShare: 400 } };
    panel.render();
    const optsPreserved = host.querySelector<MockElement>('#blk-type-select')!.querySelectorAll('option').map((o) => o.attributes['value'] || o.text);
    expect(optsPreserved).toContain('airlock');
    expect(host.querySelector('#blk-airlock-pull')?.value).toBe('2');

    // Switch targetVersion to 0.1.6 -> all 16 0.1.6 block types unlock automatically
    store.setTargetVersion('0.1.6');
    const opts016 = host.querySelector<MockElement>('#blk-type-select')!.querySelectorAll('option').map((o) => o.attributes['value'] || o.text);
    for (const bt of SPACEBOX_016_BLOCK_TYPES) {
      expect(opts016).toContain(bt);
    }

    // Exercise placement booleans, SenseColor, Components, and Optional 0.1.6 sections
    for (const id of [
      '#blk-v016-rotatable',
      '#blk-v016-upright',
      '#blk-v016-faces-player',
      '#blk-v016-steps',
      '#blk-v016-climbable',
      '#blk-v016-glow-drop',
    ]) {
      const chk = host.querySelector<MockElement>(id)!;
      expect(chk).not.toBeNull();
      chk.checked = true;
      chk.dispatchEvent({ type: 'change' });
    }

    // Enable SenseColor and edit RGB
    const senseChk = host.querySelector<MockElement>('#blk-sense-enable')!;
    senseChk.checked = true;
    senseChk.dispatchEvent({ type: 'change' });
    const senseR = host.querySelector<MockElement>('#blk-sense-r')!;
    senseR.value = '210';
    senseR.dispatchEvent({ type: 'change' });

    // Toggle Components (dispenser + assembler + consumer)
    for (const comp of ['dispenser', 'assembler', 'consumer']) {
      const cChk = host.querySelector<MockElement>(`input.blk-comp-chk[data-comp="${comp}"]`)!;
      expect(cChk).not.toBeNull();
      cChk.checked = true;
      cChk.dispatchEvent({ type: 'change' });
    }

    // Enable all optional 0.1.6 sections via the optional section buttons
    for (const secKey of [
      'Airlock', 'Assembler', 'Charger', 'Consumer', 'Dispenser',
      'FuelPort', 'Gyroscope', 'Neon', 'RepairBench', 'Repellent',
      'Seat', 'Sorter', 'Spotlight', 'Tank', 'Gravity',
    ]) {
      const raw = store.project.meta.rawBlockJson ?? {};
      if (!raw[secKey]) {
        host.querySelector<MockElement>(`button.blk-opt-sec-btn[data-sec="${secKey}"]`)?.click();
      }
    }

    // Enable Gravity.BlackHole and edit fields across sections
    const bhChk = host.querySelector<MockElement>('#blk-bh-enable')!;
    bhChk.checked = true;
    bhChk.dispatchEvent({ type: 'change' });

    const setInput = (sel: string, val: string) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.value = val;
      el!.dispatchEvent({ type: 'input' });
      el!.dispatchEvent({ type: 'change' });
    };

    setInput('#blk-airlock-range', '4');
    setInput('#blk-asm-time', '2.5');
    setInput('#blk-chg-rate', '45');
    setInput('#blk-cons-power', '18');
    setInput('#blk-disp-cd', '0.75');
    setInput('#blk-fp-units', '250');
    setInput('#blk-gyro-torque', '85');
    setInput('#blk-neon-color', 'magenta');
    setInput('#blk-rb-power', '35');
    setInput('#blk-rep-radius', '30');
    setInput('#blk-seat-height', '0.52');
    setInput('#blk-sort-slots', '8');
    setInput('#blk-spot-range', '60');
    setInput('#blk-tank-cap', '2400');
    setInput('#blk-grav-pscale', '2.5');
    setInput('#blk-bh-power', '12000');
    setInput('#blk-bh-exp-radius', '40');

    // Also switch type to 'door' and configure 0.1.6 Door fields
    const typeSel = host.querySelector<MockElement>('#blk-type-select')!;
    typeSel.value = 'door';
    typeSel.dispatchEvent({ type: 'change' });
    setInput('#blk-v016-door-autoclose', 'powered');
    setInput('#blk-door-power', '12');
    setInput('#blk-door-key', 'red_keycard');
    const slideLeft = host.querySelector<MockElement>('input.blk-door-slide-chk[data-dir="Left"]')!;
    slideLeft.checked = true;
    slideLeft.dispatchEvent({ type: 'change' });

    const exported = toBlockJSON(store.project);
    expect(exported.Rotatable).toBe(true);
    expect(exported.Upright).toBe(true);
    expect(exported.FacesPlayer).toBe(true);
    expect(exported.Steps).toBe(true);
    expect(exported.Climbable).toBe(true);
    expect(exported.GlowsWhenDropped).toBe(true);
    expect(exported.SenseColor?.r).toBe(210);
    expect(exported.Components).toEqual(expect.arrayContaining(['dispenser', 'assembler', 'consumer']));
    expect(exported.Airlock?.Range).toBe(4);
    expect(exported.Assembler?.CraftTime).toBe(2.5);
    expect(exported.Charger?.Rate).toBe(45);
    expect(exported.Consumer?.Power).toBe(18);
    expect(exported.Dispenser?.Cooldown).toBe(0.75);
    expect(exported.FuelPort?.UnitsPerItem).toBe(250);
    expect(exported.Gyroscope?.Torque).toBe(85);
    expect(exported.Neon?.DefaultColor).toBe('magenta');
    expect(exported.RepairBench?.Power).toBe(35);
    expect(exported.Repellent?.Radius).toBe(30);
    expect(exported.Seat?.Height).toBe(0.52);
    expect(exported.Sorter?.FilterSlots).toBe(8);
    expect(exported.Spotlight?.Range).toBe(60);
    expect(exported.Tank?.Capacity).toBe(2400);
    expect(exported.Gravity?.PlayerGravityScale).toBe(2.5);
    expect(exported.Gravity?.BlackHole?.Power).toBe(12000);
    expect(exported.Gravity?.BlackHole?.Explosion?.Radius).toBe(40);
    expect(exported.Door?.AutoCloseMode).toBe('powered');
    expect(exported.Door?.PowerUsage).toBe(12);
    expect(exported.Door?.Key).toBe('red_keycard');
    expect(exported.Door?.SlideDirections).toContain('Left');

    // Verify "?" field-help badges attached on nested 0.1.6 sections
    const tips = host.querySelectorAll<MockElement>('.dcc-help-tip');
    expect(tips.length).toBeGreaterThan(25);
    const tipTypes = new Set(tips.map((t) => `${t.dataset.helpType}.${t.dataset.helpField}`));
    expect(tipTypes.has('GravityBlackHoleJSON.Power')).toBe(true);
    expect(tipTypes.has('TankJSON.Capacity')).toBe(true);
    expect(tipTypes.has('DoorJSON.SlideDirections')).toBe(true);

    // Undo / Redo reverts and re-applies the last discrete inspector edit (SlideDirections)
    expect(store.undo()).toBe(true);
    expect(toBlockJSON(store.project).Door?.SlideDirections ?? []).not.toContain('Left');
    expect(store.redo()).toBe(true);
    expect(toBlockJSON(store.project).Door?.SlideDirections).toContain('Left');

    panel.destroy();
  });

  it('2. MobsPanel preserves guard/egg/homing behaviours without fallback to parasite and edits Parts[], Variants[], Combat, Gun, Beam, Launcher, Homing, Glow, particles & Spawn with Undo', () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.5.1');

    const guardMob: MobJSON = {
      Id: 'security_guard',
      Name: 'Security Guard',
      Behaviour: 'guard',
      Model: 'Resources/Models/Mobs/security_guard.obj',
      Texture: 'Resources/Textures/Mobs/security_guard.png',
      Health: 80,
      Electronic: true,
      IgnoresGravity: true,
      HostileMobs: ['mineral_parasite'],
      Animation: 'mechanical',
      Parts: [
        {
          Model: 'Resources/Models/Mobs/security_guard_arm_l.obj',
          Pivot: { X: 0.34, Y: -0.02, Z: 0.02 },
          FoldedOffset: { X: -0.02, Y: -0.02, Z: -0.14 },
          FoldedRotation: { X: 22, Y: 0, Z: 0 },
        },
      ],
      Variants: [{ Model: 'Resources/Models/Mobs/security_guard.obj', Weight: 1 }],
      Gun: { Projectile: 'p_guard_bolt', BurstCount: 4, Range: 26 },
      Combat: { MinRange: 4, PreferredRange: 8, MaxRange: 14, OpensDoors: true },
      Beam: { Range: 14, Angle: 24, Intensity: 1.6 },
      Glow: { EyeModel: 'Resources/Models/Mobs/security_guard_eye.obj' },
      StunParticles: { Count: 16, Speed: 2.6, Size: 0.08, Life: 0.45, Radius: 0.35 },
      Spawn: { Enabled: true, Structures: ['derelict_station'], MinPerStructure: 7, MaxPerStructure: 12, Patrols: 1, PatrolSpeed: 0.7 },
    };
    const eggMob: MobJSON = {
      Id: 'swarm_egg',
      Name: 'Swarm Egg',
      Behaviour: 'egg',
      Model: 'Resources/Models/Mobs/swarm_egg.obj',
      Texture: 'Resources/Textures/Mobs/swarm_egg.png',
      Health: 40,
      Anchored: true,
      SneakNoticeRange: 2,
      Launcher: { Mob: 'swarm_needle', Count: 5, BurstDamage: 24 },
      AlertParticles: { Count: 26, Speed: 1.6 },
      LaunchParticles: { Count: 18, Speed: 2.2 },
    };
    const needleMob: MobJSON = {
      Id: 'swarm_needle',
      Name: 'Swarm Needle',
      Behaviour: 'homing',
      Model: 'Resources/Models/Mobs/swarm_needle.obj',
      Texture: 'Resources/Textures/Mobs/swarm_needle.png',
      Health: 5,
      Solid: false,
      Homing: { LaunchSpeed: 3, TurnRate: 100, LifeTime: 8 },
    };

    store.entities.mobs.clear();
    store.entities.mobs.set('security_guard', guardMob);
    store.entities.mobs.set('swarm_egg', eggMob);
    store.entities.mobs.set('swarm_needle', needleMob);

    const host = makeContainer();
    const panel = new MobsPanel(asHtml(host), store, noopCallbacks);
    panel.mount();

    // Even before switching targetVersion to 0.1.6, guard behaviour is preserved (never falls back to parasite!)
    expect(host.querySelector<MockElement>('#mo-behaviour-sel')?.value).toBe('guard');

    // Switch to 0.1.6 and verify all 4 behaviours are selectable
    store.setTargetVersion('0.1.6');
    const behOpts = host.querySelector<MockElement>('#mo-behaviour-sel')!.querySelectorAll('option').map((o) => o.attributes['value'] || o.text);
    expect(behOpts).toEqual(expect.arrayContaining(['parasite', 'guard', 'egg', 'homing']));

    // Edit Part #1 Pivot.X and add a second part
    const pivotX = host.querySelector<MockElement>('#mo-part-0-Pivot-X')!;
    expect(pivotX.value).toBe('0.34');
    pivotX.value = '0.45';
    pivotX.dispatchEvent({ type: 'change' });
    expect(store.entities.mobs.get('security_guard')?.Parts?.[0]?.Pivot?.X).toBe(0.45);

    host.querySelector<MockElement>('#mo-add-part-btn')?.click();
    expect(store.entities.mobs.get('security_guard')?.Parts?.length).toBe(2);

    // Undo removes the added part; Undo again restores Pivot.X = 0.34!
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.mobs.get('security_guard')?.Parts?.length).toBe(1);
    expect(store.undo('mod')).toBe(true);
    expect(store.entities.mobs.get('security_guard')?.Parts?.[0]?.Pivot?.X).toBe(0.34);

    // Edit Gun.BurstCount and Spawn.PatrolSpeed
    const burstIn = host.querySelector<MockElement>('#mo-sub-Gun-BurstCount')!;
    burstIn.value = '6';
    burstIn.dispatchEvent({ type: 'change' });
    expect(store.entities.mobs.get('security_guard')?.Gun?.BurstCount).toBe(6);

    const patrolSpd = host.querySelector<MockElement>('#mo-sp-patrolspd-in')!;
    patrolSpd.value = '1.25';
    patrolSpd.dispatchEvent({ type: 'change' });
    expect(store.entities.mobs.get('security_guard')?.Spawn?.PatrolSpeed).toBe(1.25);

    // Select swarm_egg and verify Behaviour === 'egg' & Launcher
    host.querySelector<MockElement>('.mo-list-card[data-id="swarm_egg"]')?.click();
    expect(host.querySelector<MockElement>('#mo-behaviour-sel')?.value).toBe('egg');
    expect(host.querySelector<MockElement>('#mo-sub-Launcher-Count')?.value).toBe('5');

    // Select swarm_needle and verify Behaviour === 'homing' & Solid === false
    host.querySelector<MockElement>('.mo-list-card[data-id="swarm_needle"]')?.click();
    expect(host.querySelector<MockElement>('#mo-behaviour-sel')?.value).toBe('homing');
    expect(host.querySelector<MockElement>('#mo-solid-chk')?.checked).toBe(false);
    expect(host.querySelector<MockElement>('#mo-sub-Homing-TurnRate')?.value).toBe('100');

    expect(host.querySelectorAll('.dcc-help-tip').length).toBeGreaterThan(15);

    panel.destroy();
  });

  it('3. ItemsPanel supports melee/locator/death_beacon, Durability, RepairMaterials, BindsToOwner, Weapon.Charge/Homing, Consumable.Boost & Equipment.ShotProtection with Undo', () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.6');

    const railgun: WeaponItemJSON = {
      ID: 'railgun',
      Name: 'Railgun',
      Type: 'weapon',
      Category: 'weapons',
      Durability: 150,
      RepairMaterials: [{ Item: 'thulium_ingot', Quantity: 3 }],
      ReloadTime: 1.5,
      Projectile: 'p_railgun',
      Charge: {
        MaxTime: 1.5,
        MinCharge: 0.3,
        DrainPerSecond: 25,
        Damage: { Min: 0, Max: 1.5 },
      },
    };
    const knife: MeleeItemJSON = {
      ID: 'claw_knife',
      Name: 'Claw Knife',
      Type: 'melee',
      Category: 'weapons',
      Durability: 200,
      Damage: 14,
      Range: 2.4,
      Cooldown: 0.45,
      SwingSound: 'knifeSwing',
      HitSound: 'knifeHit',
    };
    const locator: LocatorItemJSON = {
      ID: 'station_locator',
      Name: 'Station Locator',
      Type: 'locator',
      Category: 'tools',
      Range: 12000,
      Sound: 'locatorPing',
    };
    const injector: ConsumableItemJSON = {
      ID: 'ore_sense_injector',
      Name: 'Ore Sense Injector',
      Type: 'consumable',
      Category: 'consumables',
      Boost: { Type: 'ore_sense', Seconds: 20, Amount: 20, Blocks: ['iron_ore'] },
    };
    const chest: EquipmentItemJSON = {
      ID: 'titanium_chest',
      Name: 'Titanium Chest',
      Type: 'equipment',
      Slot: 'Chest',
      ShotProtection: 18,
    };

    store.entities.items.clear();
    for (const it of [railgun, knife, locator, injector, chest] as ItemJSON[]) {
      store.entities.items.set(it.ID, it);
    }
    store.entities.itemOrder = ['railgun', 'claw_knife', 'station_locator', 'ore_sense_injector', 'titanium_chest'];

    const host = makeContainer();
    const panel = new ItemsPanel(asHtml(host), store, noopCallbacks);
    panel.mount();

    // Verify 0.1.6 item types are in #it-type-sel
    const typeOpts = host.querySelector<MockElement>('#it-type-sel')!.querySelectorAll('option').map((o) => o.attributes['value'] || o.text);
    expect(typeOpts).toEqual(expect.arrayContaining(['melee', 'locator', 'death_beacon']));

    // Edit Railgun Durability, BindsToOwner, RepairMaterials, Charge.Damage.Max, and enable Homing
    const duraIn = host.querySelector<MockElement>('#it-durability-in')!;
    duraIn.value = '180';
    duraIn.dispatchEvent({ type: 'change' });
    expect(store.entities.items.get('railgun')?.Durability).toBe(180);

    const bindsChk = host.querySelector<MockElement>('#it-binds-chk')!;
    bindsChk.checked = true;
    bindsChk.dispatchEvent({ type: 'change' });
    expect(store.entities.items.get('railgun')?.BindsToOwner).toBe(true);

    host.querySelector<MockElement>('#it-repmat-add-btn')?.click();
    expect(store.entities.items.get('railgun')?.RepairMaterials?.length).toBe(2);

    const dmgMaxIn = host.querySelector<MockElement>('#it-wc-Damage-Max')!;
    dmgMaxIn.value = '2.25';
    dmgMaxIn.dispatchEvent({ type: 'change' });
    expect((store.entities.items.get('railgun') as WeaponItemJSON).Charge?.Damage?.Max).toBe(2.25);

    const homingChk = host.querySelector<MockElement>('#it-w-homing-chk')!;
    homingChk.checked = true;
    homingChk.dispatchEvent({ type: 'change' });
    expect((store.entities.items.get('railgun') as WeaponItemJSON).Homing?.TurnRate).toBe(160);

    // Undo disables Homing cleanly
    expect(store.undo('mod')).toBe(true);
    expect((store.entities.items.get('railgun') as WeaponItemJSON).Homing).toBeUndefined();

    // Inspect Melee item
    host.querySelector<MockElement>('.it-list-card[data-id="claw_knife"]')?.click();
    const melDmg = host.querySelector<MockElement>('#it-mel-damage-in')!;
    expect(melDmg.value).toBe('14');
    melDmg.value = '22';
    melDmg.dispatchEvent({ type: 'change' });
    expect((store.entities.items.get('claw_knife') as MeleeItemJSON).Damage).toBe(22);

    // Inspect Locator item
    host.querySelector<MockElement>('.it-list-card[data-id="station_locator"]')?.click();
    const locRange = host.querySelector<MockElement>('#it-loc-range-in')!;
    expect(locRange.value).toBe('12000');
    locRange.value = '15000';
    locRange.dispatchEvent({ type: 'change' });
    expect((store.entities.items.get('station_locator') as LocatorItemJSON).Range).toBe(15000);

    // Inspect Consumable Boost & Equipment ShotProtection
    host.querySelector<MockElement>('.it-list-card[data-id="ore_sense_injector"]')?.click();
    const boostSec = host.querySelector<MockElement>('#it-cb-sec-in')!;
    boostSec.value = '35';
    boostSec.dispatchEvent({ type: 'change' });
    expect((store.entities.items.get('ore_sense_injector') as ConsumableItemJSON).Boost?.Seconds).toBe(35);

    host.querySelector<MockElement>('.it-list-card[data-id="titanium_chest"]')?.click();
    const shotProt = host.querySelector<MockElement>('#it-eq-shotprot-in')!;
    expect(shotProt.value).toBe('18');
    shotProt.value = '24';
    shotProt.dispatchEvent({ type: 'change' });
    expect((store.entities.items.get('titanium_chest') as EquipmentItemJSON).ShotProtection).toBe(24);

    panel.destroy();
  });

  it('4. ProjectilesPanel & ProjectilePreview support Emp, Look, LookScale, ImpactSound, AfterDestroyBlockDeviation & BreaksOnly with Undo', () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.6');

    const empProj: ProjectileJSON = {
      Speed: 28,
      MaxTravelDistance: 40,
      Length: 0.9,
      Thickness: 0.16,
      Damage: 4,
      ImpactSound: 'empImpact',
      Emp: {
        StunSeconds: 4,
        NetworkMinSeconds: 4,
        NetworkMaxSeconds: 7,
        PlayerPowerDrain: 35,
        PlayerJamSeconds: 4,
      },
    };
    const needleProj: ProjectileJSON = {
      Speed: 24,
      MaxTravelDistance: 45,
      Length: 1.2,
      Thickness: 0.05,
      Look: 'swarm_needle',
      LookScale: 0.8,
      Damage: 11,
      BreaksOnly: ['window'],
    };

    store.entities.projectiles.clear();
    store.entities.projectiles.set('p_emp', empProj);
    store.entities.projectiles.set('p_needle', needleProj);

    const host = makeContainer();
    const panel = new ProjectilesPanel(asHtml(host), store, noopCallbacks);
    panel.mount();

    // Edit EMP StunSeconds and Undo
    const stunIn = host.querySelector<MockElement>('#pr-emp-stun-in')!;
    expect(stunIn.value).toBe('4');
    stunIn.value = '6.5';
    stunIn.dispatchEvent({ type: 'change' });
    expect(store.entities.projectiles.get('p_emp')?.Emp?.StunSeconds).toBe(6.5);

    expect(store.undo('mod')).toBe(true);
    expect(store.entities.projectiles.get('p_emp')?.Emp?.StunSeconds).toBe(4);

    // Switch to p_needle and edit LookScale + BreaksOnly
    host.querySelector<MockElement>('.pr-list-card[data-id="p_needle"]')?.click();
    expect(host.querySelector<MockElement>('#pr-look-in')?.value).toBe('swarm_needle');
    const lsIn = host.querySelector<MockElement>('#pr-lookscale-in')!;
    expect(lsIn.value).toBe('0.8');
    lsIn.value = '1.25';
    lsIn.dispatchEvent({ type: 'change' });
    expect(store.entities.projectiles.get('p_needle')?.LookScale).toBe(1.25);

    const brkIn = host.querySelector<MockElement>('#pr-breaks-add-in')!;
    brkIn.value = 'big_window';
    host.querySelector<MockElement>('#pr-add-breaks-btn')?.click();
    expect(store.entities.projectiles.get('p_needle')?.BreaksOnly).toEqual(['window', 'big_window']);

    // Verify ProjectilePreview builds custom Look cone geometry and Emp explosion without throwing
    const prevEl = makeContainer();
    const pv = new ProjectilePreview(asHtml(prevEl));
    expect(() => pv.setProjectile(needleProj)).not.toThrow();
    expect(() => pv.update(empProj)).not.toThrow();
    pv.dispose();

    panel.destroy();
  });

  it.skipIf(!local.gameSet016)('5. Real Spacebox 0.1.6 GameSet entities mount cleanly across BlocksPanel, MobsPanel, ItemsPanel, and ProjectilesPanel', () => {
    const gsRoot = local.gameSet016!;
    const store = new StudioStore();
    store.loadBlankMod('0.1.6');

    // Load real 0.1.6 Mobs
    store.entities.mobs.clear();
    for (const id of ['mineral_parasite', 'security_guard', 'swarm_egg', 'swarm_needle']) {
      const parsed = JSON.parse(readFileSync(resolve(gsRoot, `Mobs/${id}.json`), 'utf8')) as MobJSON;
      store.entities.mobs.set(id, parsed);
    }

    // Load real 0.1.6 Items
    store.entities.items.clear();
    const itemPaths: Array<[string, string]> = [
      ['railgun', 'Items/Weapons/railgun/railgun.json'],
      ['needle_gun', 'Items/Weapons/needle_gun/needle_gun.json'],
      ['claw_knife', 'Items/Weapons/claw_knife/claw_knife.json'],
      ['station_locator', 'Items/Tools/station_locator/station_locator.json'],
      ['death_beacon', 'Items/Tools/death_beacon/death_beacon.json'],
      ['ore_sense_injector', 'Items/Consumables/ore_sense_injector/ore_sense_injector.json'],
      ['titanium_chest', 'Items/Equipment/Armor/titanium_chest/titanium_chest.json'],
    ];
    for (const [id, rel] of itemPaths) {
      store.entities.items.set(id, JSON.parse(readFileSync(resolve(gsRoot, rel), 'utf8')) as ItemJSON);
    }
    store.entities.itemOrder = itemPaths.map(([id]) => id);

    // Load real 0.1.6 Projectiles
    store.entities.projectiles.clear();
    for (const id of ['p_emp', 'p_needle', 'p_guard_bolt']) {
      store.entities.projectiles.set(
        id,
        JSON.parse(readFileSync(resolve(gsRoot, `Projectiles/${id}.json`), 'utf8')) as ProjectileJSON,
      );
    }

    // Load real 0.1.6 Blocks (gravity_generator + docking_airlock)
    const gravRaw = JSON.parse(
      readFileSync(resolve(gsRoot, 'Blocks/Devices/gravity_generator/gravity_generator.json'), 'utf8'),
    ) as BlockJSON;
    const airlockRaw = JSON.parse(
      readFileSync(resolve(gsRoot, 'Blocks/Doors/docking_airlock/docking_airlock.json'), 'utf8'),
    ) as BlockJSON;
    const pGrav = createPresetProject();
    pGrav.meta.blockId = gravRaw.ID;
    pGrav.meta.name = gravRaw.Name ?? gravRaw.ID;
    pGrav.meta.rawType = gravRaw.Type;
    pGrav.meta.rawBlockJson = gravRaw as Record<string, unknown>;
    const pAirlock = createPresetProject();
    pAirlock.meta.blockId = airlockRaw.ID;
    pAirlock.meta.name = airlockRaw.Name ?? airlockRaw.ID;
    pAirlock.meta.rawType = airlockRaw.Type;
    pAirlock.meta.door = airlockRaw.Door as Record<string, unknown>;
    pAirlock.meta.rawBlockJson = airlockRaw as Record<string, unknown>;
    store.workspace.projects = [pGrav, pAirlock];

    // Mount all 4 panels and verify real 0.1.6 fields render accurately
    const blkHost = makeContainer();
    const blkPanel = new BlocksPanel(asHtml(blkHost), store, noopCallbacks);
    blkPanel.mount();
    expect(blkHost.querySelector('#blk-bh-power')?.value).toBe('9999');
    expect(toBlockJSON(pGrav).Gravity?.BlackHole?.Explosion?.Radius).toBe(32);
    blkPanel.destroy();

    const mobHost = makeContainer();
    const mobPanel = new MobsPanel(asHtml(mobHost), store, noopCallbacks);
    mobPanel.mount();
    mobHost.querySelector<MockElement>('.mo-list-card[data-id="security_guard"]')?.click();
    expect(mobHost.querySelector<MockElement>('#mo-behaviour-sel')?.value).toBe('guard');
    expect(mobHost.querySelectorAll('.mo-part-card').length).toBe(2);
    expect(mobHost.querySelectorAll('.mo-variant-card').length).toBe(2);
    mobPanel.destroy();

    const itHost = makeContainer();
    const itPanel = new ItemsPanel(asHtml(itHost), store, noopCallbacks);
    itPanel.mount();
    expect(itHost.querySelector<MockElement>('#it-durability-in')?.value).toBe('150');
    expect(itHost.querySelectorAll('.it-repmat-row').length).toBe(6);
    itPanel.destroy();

    const prHost = makeContainer();
    const prPanel = new ProjectilesPanel(asHtml(prHost), store, noopCallbacks);
    prPanel.mount();
    expect(prHost.querySelector<MockElement>('#pr-emp-drain-in')?.value).toBe('35');
    prPanel.destroy();
  });
});
