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
import { ItemPickerModal } from '../src/ui/components/item-picker-modal';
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

  it('6. BlocksPanel & blocks-extra-sections exercise all core, Frame, Sign, Door, Sounds, and Spacebox 0.1.6 section handlers in CI mode', () => {
    const store = new StudioStore();
    store.loadBlankMod('0.1.6');
    store.project.meta.cellPixels = 32;
    store.project.meta.frame = { Width: 1, Height: 1, Pictures: ['pic_a'] };
    store.project.meta.sign = { Width: 1, MaxLines: 2, MaxLineLength: 16, TextColor: '#ffffff' };
    store.project.meta.door = { MoveDirection: 'Up', Speed: 1, OpenTime: 3 };

    const host = makeContainer();
    const panel = new BlocksPanel(asHtml(host), store, noopCallbacks);
    panel.mount();

    const fireVal = (sel: string, val: string) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.value = val;
      el!.dispatchEvent({ type: 'input' });
      el!.dispatchEvent({ type: 'change' });
    };
    const fireChk = (sel: string, checked: boolean) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.checked = checked;
      el!.dispatchEvent({ type: 'change' });
    };

    // Core extras + Frame + Sign
    fireChk('#blk-transparent', true);
    fireChk('#blk-texfit', true);
    fireVal('#blk-cellpx', '64');
    fireVal('#blk-fd-x', '1');
    fireVal('#blk-fd-y', '0');
    fireVal('#blk-fd-z', '-1');
    fireVal('#blk-frame-w', '2');
    fireVal('#blk-frame-h', '3');
    fireVal('#blk-frame-pics', 'pic_one\npic_two');
    fireVal('#blk-sign-w', '2');
    fireVal('#blk-sign-lines', '4');
    fireVal('#blk-sign-linelen', '24');
    fireVal('#blk-sign-color', '#ffcc00');

    // Door 0.1.5.1 + 0.1.6 controls (both set and clear branches)
    fireVal('#blk-door-dir', 'Left');
    fireVal('#blk-door-speed', '2.5');
    fireVal('#blk-door-time', '4');
    fireChk('#blk-door-auto', true);
    fireVal('#blk-door-opensnd', 'door_open');
    fireVal('#blk-door-opensnd', '');
    fireVal('#blk-door-closesnd', 'door_close');
    fireVal('#blk-door-closesnd', '');
    fireVal('#blk-v016-door-autoclose', 'always');
    fireVal('#blk-v016-door-autoclose', '');
    fireVal('#blk-door-power', '16');
    fireChk('#blk-door-needspower', true);
    fireChk('#blk-door-inplace', true);
    fireChk('#blk-door-split', true);
    fireVal('#blk-door-key', 'gold_keycard');
    fireVal('#blk-door-key', '');
    fireChk('input.blk-door-slide-chk[data-dir="Right"]', true);
    fireChk('input.blk-door-slide-chk[data-dir="Right"]', false);

    // Enable SenseColor + all optional 0.1.6 sections + Gravity.BlackHole
    fireChk('#blk-sense-enable', true);
    const sensePicker = host.querySelector<MockElement>('#blk-sense-picker')!;
    sensePicker.value = '#224466';
    sensePicker.dispatchEvent({ type: 'input' });
    fireVal('#blk-sense-g', '150');

    for (const secKey of [
      'Airlock', 'Assembler', 'Charger', 'Consumer', 'Dispenser',
      'FuelPort', 'Gyroscope', 'Neon', 'RepairBench', 'Repellent',
      'Seat', 'Sorter', 'Spotlight', 'Tank', 'Gravity',
    ]) {
      host.querySelector<MockElement>(`button.blk-opt-sec-btn[data-sec="${secKey}"]`)?.click();
    }
    fireChk('#blk-bh-enable', true);

    // Exercise every remaining 0.1.6 field callback
    fireVal('#blk-airlock-range', '3');
    fireVal('#blk-airlock-pull', '2.2');
    fireVal('#blk-airlock-power', '250');

    fireVal('#blk-asm-time', '3');
    fireVal('#blk-asm-power', '30');
    fireVal('#blk-asm-in', '4');
    fireVal('#blk-asm-out', '2');

    fireVal('#blk-chg-resource', 'oxygen');
    fireVal('#blk-chg-cap', '500');
    fireVal('#blk-chg-rate', '50');
    fireVal('#blk-chg-startsnd', 'chg_start');
    fireVal('#blk-chg-startsnd', '');
    fireVal('#blk-chg-chargesnd', 'chg_loop');
    fireVal('#blk-chg-chargesnd', '');
    fireVal('#blk-chg-emptysnd', 'chg_empty');
    fireVal('#blk-chg-emptysnd', '');

    fireVal('#blk-cons-power', '14');
    fireVal('#blk-disp-cd', '0.4');
    fireVal('#blk-disp-speed', '6');
    fireVal('#blk-disp-snd', 'disp_fire');
    fireVal('#blk-disp-snd', '');
    fireVal('#blk-disp-emptysnd', 'disp_empty');
    fireVal('#blk-disp-emptysnd', '');

    fireVal('#blk-fp-item', 'uranium_rod');
    fireVal('#blk-fp-units', '400');
    fireVal('#blk-gyro-torque', '90');
    fireVal('#blk-gyro-power', '22');
    fireVal('#blk-neon-color', '#ff55aa');
    fireVal('#blk-rb-power', '40');
    fireVal('#blk-rep-radius', '36');
    fireVal('#blk-rep-mobs', 'mineral_parasite, swarm_needle');

    fireVal('#blk-seat-height', '0.6');
    fireVal('#blk-seat-offset', '0.25');
    fireVal('#blk-seat-offset', '{"x":0,"y":0.5,"z":0}');
    fireVal('#blk-seat-offset', '{');
    fireVal('#blk-seat-offset', '');

    fireVal('#blk-sort-interval', '0.15');
    fireVal('#blk-sort-power', '12');
    fireVal('#blk-sort-slots', '10');
    fireChk('input.blk-sort-side-chk[data-side="Up"]', true);
    fireChk('input.blk-sort-side-chk[data-side="Up"]', false);

    fireVal('#blk-spot-power', '12');
    fireVal('#blk-spot-range', '55');
    fireVal('#blk-spot-beam', '50');
    fireVal('#blk-spot-angle', '35');
    fireVal('#blk-spot-intensity', '2.0');
    const spotPicker = host.querySelector<MockElement>('#blk-spot-color-picker')!;
    spotPicker.value = '#336699';
    spotPicker.dispatchEvent({ type: 'input' });
    fireVal('#blk-spot-b', '220');

    fireVal('#blk-tank-cap', '3000');
    fireVal('#blk-tank-item', 'hydrogen_cell');
    fireVal('#blk-tank-units', '150');
    fireVal('#blk-tank-gtop', '0.9');
    fireVal('#blk-tank-gbot', '0.1');

    fireVal('#blk-grav-radius', '48');
    fireVal('#blk-grav-minr', '4');
    fireVal('#blk-grav-maxr', '128');
    fireVal('#blk-grav-str', '9.81');
    fireVal('#blk-grav-minstr', '1.0');
    fireVal('#blk-grav-maxstr', '20.0');
    fireVal('#blk-grav-power', '240');
    fireVal('#blk-grav-pfactor', '0.3');
    fireVal('#blk-grav-maxcells', '150000');
    fireVal('#blk-grav-pscale', '1.8');
    fireChk('#blk-grav-inside', true);
    fireChk('#blk-grav-enabled', false);
    fireVal('#blk-grav-fd-safe', '4');
    fireVal('#blk-grav-fd-dmg', '8');
    fireVal('#blk-grav-presets', '[{"Name":"Moon","Strength":1.62}]');
    fireVal('#blk-grav-presets', '{');
    fireVal('#blk-grav-presets', '');

    fireVal('#blk-bh-power', '8800');
    fireVal('#blk-bh-delay', '5');
    fireVal('#blk-bh-collapse-snd', 'bh_collapse');
    fireVal('#blk-bh-collapse-snd', '');
    fireVal('#blk-bh-implode-snd', 'bh_implode');
    fireVal('#blk-bh-implode-snd', '');
    fireVal('#blk-bh-exp-radius', '28');
    fireVal('#blk-bh-exp-damage', '600');
    fireVal('#blk-bh-exp-pen', '450');
    fireVal('#blk-bh-exp-push', '95');
    fireChk('#blk-bh-exp-drop', true);
    fireChk('#blk-bh-exp-destroy-items', true);
    fireChk('#blk-bh-enable', false);

    // Sounds & Footsteps
    for (const sId of ['#blk-snd-place', '#blk-snd-destroy', '#blk-snd-working', '#blk-snd-open', '#blk-snd-close']) {
      fireVal(sId, 'sfx_test');
      fireVal(sId, '');
    }
    host.querySelector<MockElement>('#blk-foot-add')?.click();
    const footIn = host.querySelector<MockElement>('.blk-foot-in')!;
    footIn.value = 'step_hull';
    footIn.dispatchEvent({ type: 'input' });
    expect(store.project.meta.sounds?.Footsteps).toEqual(['step_hull']);
    host.querySelector<MockElement>('.blk-foot-del')?.click();
    expect(store.project.meta.sounds?.Footsteps).toEqual([]);

    // Toggle off booleans, components, SenseColor, and remove an optional section
    fireChk('#blk-v016-rotatable', true);
    fireChk('#blk-v016-rotatable', false);
    fireChk('input.blk-comp-chk[data-comp="dispenser"]', true);
    fireChk('input.blk-comp-chk[data-comp="dispenser"]', false);
    fireChk('#blk-sense-enable', false);
    host.querySelector<MockElement>('button.blk-sec-remove[data-sec="Neon"]')?.click();
    expect(toBlockJSON(store.project).Neon).toBeUndefined();
    host.querySelector<MockElement>('button.blk-opt-sec-btn[data-sec="Tank"]')?.click();
    expect(toBlockJSON(store.project).Tank).toBeUndefined();

    // Marker-only 0.1.6 block type banner
    store.project.meta.rawType = 'vent';
    panel.render();
    expect(host.innerHTML).toContain('VENT Behaviour');

    panel.destroy();
  });

  it('7. MobsPanel exercises all identity, combat, sensory, diet, Parts, Variants, subsections, particles, sounds, and Spawn handlers in CI mode', async () => {
    vi.spyOn(ItemPickerModal, 'pick').mockResolvedValue('picked_asset_id');
    vi.stubGlobal('alert', vi.fn());

    const store = new StudioStore();
    store.loadBlankMod('0.1.6');

    const host = makeContainer();
    const panel = new MobsPanel(asHtml(host), store, noopCallbacks);
    panel.mount();

    const setChg = (sel: string, val: string) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.value = val;
      el!.dispatchEvent({ type: 'change' });
    };
    const setChk = (sel: string, checked: boolean) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.checked = checked;
      el!.dispatchEvent({ type: 'change' });
    };

    // Toolbar actions: New, Duplicate, Delete, Search, and Preview controls
    host.querySelector<MockElement>('#mo-new-btn')?.click();
    host.querySelector<MockElement>('#mo-dup-btn')?.click();
    host.querySelector<MockElement>('#mo-del-btn')?.click();
    const searchIn = host.querySelector<MockElement>('#mo-search-in')!;
    searchIn.value = 'mob';
    searchIn.dispatchEvent({ type: 'input' });
    searchIn.value = '';
    searchIn.dispatchEvent({ type: 'input' });

    setChg('#mo-anim-sel', 'chase');
    setChk('#mo-ranges-chk', false);
    setChk('#mo-cube-chk', false);
    host.querySelector<MockElement>('#mo-reset-cam-btn')?.click();

    // Identity, physicals, and boolean flags
    setChg('#mo-id-in', 'sentinel_drone');
    expect(store.entities.mobs.has('sentinel_drone')).toBe(true);
    setChg('#mo-name-in', 'Sentinel Drone');
    setChg('#mo-behaviour-sel', 'guard');
    setChg('#mo-animation-in', 'mechanical');
    setChg('#mo-animation-in', '');
    setChg('#mo-model-in', 'Resources/Models/Mobs/sentinel.obj');
    setChg('#mo-texture-in', 'Resources/Textures/Mobs/sentinel.png');

    for (const chkSel of ['#mo-electronic-chk', '#mo-ignores-grav-chk', '#mo-anchored-chk', '#mo-solid-chk']) {
      setChk(chkSel, true);
      setChk(chkSel, false);
    }

    // Combat, movement, sensory, and feeding numeric inputs
    for (const [sel, val] of [
      ['#mo-scale-in', '1.2'],
      ['#mo-radius-in', '0.35'],
      ['#mo-health-in', '95'],
      ['#mo-mindmg-in', '8'],
      ['#mo-maxdmg-in', '16'],
      ['#mo-atkrange-in', '2.2'],
      ['#mo-atkcd-in', '0.9'],
      ['#mo-speed-in', '3.0'],
      ['#mo-chasespd-in', '4.8'],
      ['#mo-fleespd-in', '5.5'],
      ['#mo-turnspd-in', '7.5'],
      ['#mo-returndist-in', '18'],
      ['#mo-sight-in', '20'],
      ['#mo-fov-in', '160'],
      ['#mo-hearing-in', '8'],
      ['#mo-darksight-in', '6'],
      ['#mo-sneak-in', '3.5'],
      ['#mo-sneak-in', '0'],
      ['#mo-forget-in', '6'],
      ['#mo-flee-in', '15'],
      ['#mo-eattime-in', '4'],
      ['#mo-foodradius-in', '12'],
      ['#mo-bait-radius-in', '10'],
      ['#mo-bait-radius-in', '0'],
    ] as const) {
      setChg(sel, val);
    }

    // HostileMobs, EdibleBlocks, and BaitBlocks chip lists
    const hostileIn = host.querySelector<MockElement>('#mo-hostile-add-in')!;
    hostileIn.value = 'mineral_parasite';
    host.querySelector<MockElement>('#mo-add-hostile-btn')?.click();
    expect(store.entities.mobs.get('sentinel_drone')?.HostileMobs).toContain('mineral_parasite');
    host.querySelector<MockElement>('.mo-del-hostile-btn')?.click();

    host.querySelector<MockElement>('#mo-add-edible-btn')?.click();
    await Promise.resolve();
    expect(store.entities.mobs.get('sentinel_drone')?.EdibleBlocks).toContain('picked_asset_id');
    host.querySelector<MockElement>('.mo-del-edible-btn')?.click();

    host.querySelector<MockElement>('#mo-add-bait-btn')?.click();
    await Promise.resolve();
    expect(store.entities.mobs.get('sentinel_drone')?.BaitBlocks).toContain('picked_asset_id');
    host.querySelector<MockElement>('.mo-del-bait-btn')?.click();

    // Articulated Parts[] and Model Variants[]
    host.querySelector<MockElement>('#mo-add-part-btn')?.click();
    setChg('.mo-part-model', 'Resources/Models/Mobs/arm.obj');
    setChg('.mo-part-trigger', 'aim');
    setChg('.mo-part-trigger', '');
    setChg('.mo-part-sway', '2.5');
    setChg('.mo-part-sway', '0');
    setChg('#mo-part-0-Pivot-Y', '0.25');
    host.querySelector<MockElement>('.mo-del-part-btn')?.click();

    host.querySelector<MockElement>('#mo-add-variant-btn')?.click();
    setChg('.mo-var-model', 'Resources/Models/Mobs/sentinel_v2.obj');
    setChg('.mo-var-model', '');
    setChg('.mo-var-tex', 'Resources/Textures/Mobs/sentinel_v2.png');
    setChg('.mo-var-tex', '');
    setChg('.mo-var-weight', '3');
    setChg('.mo-var-parts', '[{"Model":"Resources/Models/Mobs/arm.obj"}]');
    setChg('.mo-var-parts', '{');
    setChg('.mo-var-parts', '');
    host.querySelector<MockElement>('.mo-del-var-btn')?.click();

    // Enable all 6 0.1.6 subsections and exercise num/str/bool/rgb controls
    host.querySelectorAll<MockElement>('.mo-subsec-toggle').forEach((chk) => {
      if (!chk.checked) {
        chk.checked = true;
        chk.dispatchEvent({ type: 'change' });
      }
    });
    host.querySelectorAll<MockElement>('.mo-sub-num').forEach((el) => {
      el.value = '5';
      el.dispatchEvent({ type: 'change' });
    });
    host.querySelectorAll<MockElement>('.mo-sub-str').forEach((el) => {
      el.value = 'custom_ref';
      el.dispatchEvent({ type: 'change' });
      el.value = '';
      el.dispatchEvent({ type: 'change' });
    });
    host.querySelectorAll<MockElement>('.mo-sub-bool').forEach((el) => {
      el.checked = !el.checked;
      el.dispatchEvent({ type: 'change' });
    });
    host.querySelectorAll<MockElement>('.mo-sub-rgb-picker').forEach((picker) => {
      picker.value = '#ff8800';
      picker.dispatchEvent({ type: 'input' });
    });
    host.querySelectorAll<MockElement>('.mo-sub-rgb-ch').forEach((ch) => {
      ch.value = '128';
      ch.dispatchEvent({ type: 'change' });
    });
    setChk('input.mo-subsec-toggle[data-subsec="Glow"]', false);

    // Loot & Sounds
    setChg('#mo-loot-in', 'loot_drone');
    host.querySelector<MockElement>('#mo-loot-pick-btn')?.click();
    await Promise.resolve();
    setChg('#mo-snd-alert-in', 'drone_alert');
    host.querySelector<MockElement>('#mo-snd-alert-pick')?.click();
    await Promise.resolve();
    for (const sSel of [
      '#mo-snd-idle-in', '#mo-snd-bite-in', '#mo-snd-hurt-in', '#mo-snd-death-in',
      '#mo-snd-eat-in', '#mo-snd-shoot-in', '#mo-snd-stunned-in', '#mo-snd-wake-in', '#mo-snd-recover-in',
    ]) {
      setChg(sSel, 'sfx_mob');
      setChg(sSel, '');
    }

    // DeathParticles + Extra 0.1.6 Particles (Stun / Alert / Launch)
    setChg('#mo-dp-count-in', '24');
    setChg('#mo-dp-speed-in', '3.2');
    setChg('#mo-dp-size-in', '0.15');
    setChg('#mo-dp-life-in', '1.1');
    setChg('#mo-dp-radius-in', '0.5');
    const dpPicker = host.querySelector<MockElement>('#mo-dp-color-picker')!;
    dpPicker.value = '#44cc88';
    dpPicker.dispatchEvent({ type: 'input' });
    setChg('#mo-dp-color-r', '90');

    host.querySelectorAll<MockElement>('.mo-xpart-toggle').forEach((chk) => {
      chk.checked = true;
      chk.dispatchEvent({ type: 'change' });
    });
    host.querySelectorAll<MockElement>('.mo-xpart-num').forEach((el) => {
      el.value = '2';
      el.dispatchEvent({ type: 'change' });
    });
    host.querySelectorAll<MockElement>('.mo-xpart-picker').forEach((picker) => {
      picker.value = '#3399ff';
      picker.dispatchEvent({ type: 'input' });
    });
    host.querySelectorAll<MockElement>('.mo-xpart-rgb').forEach((ch) => {
      ch.value = '200';
      ch.dispatchEvent({ type: 'change' });
    });
    setChk('input.mo-xpart-toggle[data-pkey="LaunchParticles"]', false);

    // Spawn rules (0.1.5.1 + 0.1.6)
    setChk('#mo-sp-enabled-chk', true);
    setChg('#mo-sp-chance-in', '65');
    setChg('#mo-sp-light-in', '6');
    setChg('#mo-sp-maxtot-in', '12');
    setChk('#mo-sp-cave-chk', true);
    setChk('#mo-sp-cave-chk', false);
    for (const spSel of [
      '#mo-sp-caveradius-in', '#mo-sp-patrols-in', '#mo-sp-patrolspd-in',
      '#mo-sp-structrange-in', '#mo-sp-minstruct-in', '#mo-sp-maxstruct-in',
    ]) {
      setChg(spSel, '4');
      setChg(spSel, '0');
    }
    setChg('#mo-sp-structures-in', 'derelict_station, mining_outpost');
    setChg('#mo-sp-structures-in', '');

    panel.destroy();
  });

  it('8. ItemsPanel exercises all toolbar, common, RepairMaterials, and type-specific handlers across all 11 item types in CI mode', async () => {
    vi.spyOn(ItemPickerModal, 'pick').mockResolvedValue('picked_item_ref');
    vi.stubGlobal('alert', vi.fn());

    const store = new StudioStore();
    store.loadBlankMod('0.1.6');

    const host = makeContainer();
    const panel = new ItemsPanel(asHtml(host), store, noopCallbacks);
    panel.mount();

    const setChg = (sel: string, val: string) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.value = val;
      el!.dispatchEvent({ type: 'change' });
    };
    const setChk = (sel: string, checked: boolean) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.checked = checked;
      el!.dispatchEvent({ type: 'change' });
    };

    // Toolbar actions: New, Duplicate, Move Up/Down, Delete, Search/Filter, and Preview controls
    host.querySelector<MockElement>('#it-new-item-btn')?.click();
    host.querySelector<MockElement>('#it-dup-item-btn')?.click();
    host.querySelector<MockElement>('#it-move-up-btn')?.click();
    host.querySelector<MockElement>('#it-move-down-btn')?.click();
    host.querySelector<MockElement>('#it-del-item-btn')?.click();

    const searchIn = host.querySelector<MockElement>('#it-search-in')!;
    searchIn.value = 'new';
    searchIn.dispatchEvent({ type: 'input' });
    searchIn.value = '';
    searchIn.dispatchEvent({ type: 'input' });
    setChg('#it-type-filter-sel', 'item');
    setChg('#it-type-filter-sel', 'all');

    setChk('#it-prev-spin', false);
    host.querySelector<MockElement>('#it-prev-reset')?.click();

    // Common item properties + RepairMaterials
    setChg('#it-id-in', 'heavy_blaster');
    expect(store.entities.items.has('heavy_blaster')).toBe(true);
    setChg('#it-name-in', 'Heavy Blaster');
    setChg('#it-cat-in', 'Weapons');
    setChg('#it-maxstack-in', '1');
    setChg('#it-durability-in', '250');
    setChg('#it-durability-in', '0');
    setChk('#it-binds-chk', true);
    setChk('#it-binds-chk', false);
    setChg('#it-depth-in', '1.25');
    setChg('#it-sprite-in', 'heavy_blaster_icon');
    setChg('#it-desc-in', 'High-output plasma carbine.');
    const glowPicker = host.querySelector<MockElement>('#it-glow-picker')!;
    glowPicker.value = '#22aaff';
    glowPicker.dispatchEvent({ type: 'input' });
    glowPicker.dispatchEvent({ type: 'change' });
    setChg('#it-glow-r', '80');

    host.querySelector<MockElement>('#it-repmat-add-btn')?.click();
    setChg('.it-repmat-item', 'titanium_plate');
    setChg('.it-repmat-qty', '4');
    host.querySelector<MockElement>('.it-repmat-pick')?.click();
    await Promise.resolve();
    expect(store.entities.items.get('heavy_blaster')?.RepairMaterials?.[0]?.Item).toBe('picked_item_ref');
    host.querySelector<MockElement>('.it-repmat-del')?.click();
    expect(store.entities.items.get('heavy_blaster')?.RepairMaterials).toBeUndefined();

    // 1) weapon (including Charge & Homing)
    setChg('#it-type-sel', 'weapon');
    setChg('#it-w-proj-in', 'p_plasma');
    host.querySelector<MockElement>('#it-w-proj-pick')?.click();
    await Promise.resolve();
    setChg('#it-w-reload-in', '0.4');
    setChg('#it-w-power-in', '12');
    setChg('#it-w-ammo-in', 'plasma_cell');
    host.querySelector<MockElement>('#it-w-ammo-pick')?.click();
    await Promise.resolve();
    setChg('#it-w-spread-in', '3');
    setChg('#it-w-recoil-in', '8');
    setChg('#it-w-push-in', '0.2');
    setChg('#it-w-aspeed-in', '1.2');
    setChg('#it-w-sound-in', 'plasma_shot');
    host.querySelector<MockElement>('#it-w-sound-pick')?.click();
    await Promise.resolve();
    setChk('#it-w-clickfire-chk', true);
    setChk('#it-w-clickfire-chk', false);
    setChg('#it-w-clickbonus-in', '2');
    setChg('#it-w-clickbonus-in', '0');
    setChk('#it-w-silent-chk', true);
    setChk('#it-w-silent-chk', false);

    setChk('#it-w-charge-chk', true);
    setChg('#it-wc-maxtime-in', '2.0');
    setChg('#it-wc-mincharge-in', '0.25');
    setChg('#it-wc-drain-in', '30');
    setChg('#it-wc-csnd-in', 'charge_up');
    setChg('#it-wc-csnd-in', '');
    setChg('#it-wc-fsnd-in', 'charge_fizzle');
    setChg('#it-wc-fsnd-in', '');
    setChg('#it-wc-Power-Min', '0.2');

    setChk('#it-w-homing-chk', true);
    setChg('#it-wh-speed-in', '14');
    setChg('#it-wh-turn-in', '180');
    setChg('#it-wh-cone-in', '30');
    setChg('#it-wh-range-in', '50');
    setChg('#it-wh-life-in', '6');
    setChg('#it-wh-hp-in', '2');
    setChg('#it-wh-lookscale-in', '1.2');
    setChg('#it-wh-lookscale-in', '0');
    setChg('#it-wh-look-in', 'swarm_needle');
    setChg('#it-wh-look-in', '');
    setChk('#it-w-charge-chk', false);
    setChk('#it-w-homing-chk', false);

    // 2) melee
    setChg('#it-type-sel', 'melee');
    setChg('#it-mel-damage-in', '25');
    setChg('#it-mel-range-in', '2.8');
    setChg('#it-mel-cd-in', '0.35');
    setChg('#it-mel-power-in', '5');
    setChg('#it-mel-power-in', '0');
    setChg('#it-mel-swing-in', 'blade_swing');
    setChg('#it-mel-swing-in', '');
    setChg('#it-mel-hit-in', 'blade_hit');
    setChg('#it-mel-hit-in', '');

    // 3) drill
    setChg('#it-type-sel', 'drill');
    setChg('#it-d-tier-in', '3');
    setChg('#it-d-power-in', '18');
    setChg('#it-d-range-in', '7.5');
    setChg('#it-d-damage-in', '2.5');
    setChg('#it-d-sound-in', 'drill_hum');
    host.querySelector<MockElement>('#it-d-sound-pick')?.click();
    await Promise.resolve();
    const dcPicker = host.querySelector<MockElement>('#it-dc-picker')!;
    dcPicker.value = '#ffaa22';
    dcPicker.dispatchEvent({ type: 'input' });
    setChg('#it-dc-r', '220');

    // 4) consumable
    setChg('#it-type-sel', 'consumable');
    setChg('#it-c-heal-in', '40');
    setChg('#it-c-power-in', '25');
    setChg('#it-c-oxygen-in', '50');
    setChg('#it-c-cd-in', '1.5');
    setChg('#it-c-sound-in', 'medkit_use');
    host.querySelector<MockElement>('#it-c-sound-pick')?.click();
    await Promise.resolve();
    setChg('#it-c-vol-in', '0.85');
    setChk('#it-c-boost-chk', true);
    setChg('#it-cb-type-in', 'night_vision');
    setChg('#it-cb-sec-in', '45');
    setChg('#it-cb-amt-in', '2');
    setChg('#it-cb-blocks-in', 'iron_ore, gold_ore');
    setChg('#it-cb-blocks-in', '');
    setChk('#it-c-boost-chk', false);

    // 5) equipment
    setChg('#it-type-sel', 'equipment');
    setChg('#it-eq-slot-sel', 'Helmet');
    setChg('#it-eq-hp-in', '30');
    setChg('#it-eq-power-in', '50');
    setChg('#it-eq-prot-in', '20');
    setChg('#it-eq-shotprot-in', '15');
    setChg('#it-eq-shotprot-in', '0');
    setChg('#it-eq-model-in', 'models/suits/helmet.obj');
    setChg('#it-eq-tex-in', 'textures/suits/helmet.png');
    setChg('#it-eq-sound-in', 'suit_equip');
    setChg('#it-eq-sound-in', '');
    setChg('#it-eq-flash-in', '{"Range":30}');
    setChg('#it-eq-flash-in', '{');
    setChg('#it-eq-flash-in', '');
    setChg('#it-eq-radar-in', '{"Range":60}');
    setChg('#it-eq-radar-in', '');

    // 6) mob_spawner, 7) repair_tool, 8) picture, 9) locator, 10) death_beacon
    setChg('#it-type-sel', 'mob_spawner');
    setChg('#it-ms-mob-in', 'mineral_parasite');
    setChg('#it-ms-cd-in', '0.8');

    setChg('#it-type-sel', 'repair_tool');
    setChg('#it-rt-time-in', '1.2');
    setChg('#it-rt-power-in', '15');
    setChg('#it-rt-range-in', '8');

    setChg('#it-type-sel', 'picture');
    setChg('#it-pic-path-in', 'textures/pictures/nebula.png');
    setChg('#it-pic-w-in', '2');
    setChg('#it-pic-h-in', '2');

    setChg('#it-type-sel', 'locator');
    setChg('#it-loc-range-in', '9000');
    setChg('#it-loc-sound-in', 'ping_sfx');
    setChg('#it-loc-sound-in', '');
    host.querySelector<MockElement>('#it-loc-sound-pick')?.click();
    await Promise.resolve();

    setChg('#it-type-sel', 'death_beacon');
    expect(host.innerHTML).toContain('Death Beacon');

    panel.destroy();
  });

  it('9. ProjectilesPanel exercises all toolbar, preview, flight, penetration, BreaksOnly, impact, and EMP handlers in CI mode', async () => {
    vi.spyOn(ItemPickerModal, 'pick').mockResolvedValue('picked_proj_asset');
    vi.stubGlobal('alert', vi.fn());

    const store = new StudioStore();
    store.loadBlankMod('0.1.6');

    const host = makeContainer();
    const panel = new ProjectilesPanel(asHtml(host), store, noopCallbacks);
    panel.mount();

    const setChg = (sel: string, val: string) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.value = val;
      el!.dispatchEvent({ type: 'change' });
    };
    const setChk = (sel: string, checked: boolean) => {
      const el = host.querySelector<MockElement>(sel);
      expect(el, `missing ${sel}`).not.toBeNull();
      el!.checked = checked;
      el!.dispatchEvent({ type: 'change' });
    };

    // Toolbar & preview controls
    host.querySelector<MockElement>('#pr-new-btn')?.click();
    host.querySelector<MockElement>('#pr-dup-btn')?.click();
    host.querySelector<MockElement>('#pr-del-btn')?.click();
    const searchIn = host.querySelector<MockElement>('#pr-search-in')!;
    searchIn.value = 'proj';
    searchIn.dispatchEvent({ type: 'input' });
    searchIn.value = '';
    searchIn.dispatchEvent({ type: 'input' });

    setChg('#pr-mode-sel', 'static');
    host.querySelector<MockElement>('#pr-fire-btn')?.click();
    setChk('#pr-grid-chk', false);
    host.querySelector<MockElement>('#pr-reset-cam-btn')?.click();

    // Flight, Look, Color, Damage, BreaksOnly, Ricochet, Impact, and EMP
    setChg('#pr-id-in', 'p_arc_bolt');
    expect(store.entities.projectiles.has('p_arc_bolt')).toBe(true);
    setChg('#pr-speed-in', '34');
    setChg('#pr-maxdist-in', '90');
    setChg('#pr-length-in', '1.4');
    setChg('#pr-thickness-in', '0.18');
    setChg('#pr-look-in', 'swarm_needle');
    setChg('#pr-look-in', '');
    setChg('#pr-lookscale-in', '1.5');
    setChg('#pr-lookscale-in', '0');

    const colorPicker = host.querySelector<MockElement>('#pr-color-picker')!;
    colorPicker.value = '#33ddaa';
    colorPicker.dispatchEvent({ type: 'input' });
    setChg('#pr-color-r', '77');

    setChg('#pr-damage-in', '42');
    setChg('#pr-dmgb-in', '28');
    setChg('#pr-penetration-in', '180');
    setChg('#pr-maxblocks-in', '4');
    setChg('#pr-deviation-in', '2.5');
    setChg('#pr-deviation-in', '0');
    setChk('#pr-dropblock-chk', true);

    host.querySelector<MockElement>('#pr-pick-breaks-btn')?.click();
    await Promise.resolve();
    expect(store.entities.projectiles.get('p_arc_bolt')?.BreaksOnly).toContain('picked_proj_asset');
    host.querySelector<MockElement>('.pr-del-breaks-btn')?.click();
    expect(store.entities.projectiles.get('p_arc_bolt')?.BreaksOnly).toBeUndefined();

    setChg('#pr-ric-angle-in', '35');
    setChg('#pr-ric-count-in', '2');
    setChk('#pr-impact-sphere-chk', true);
    setChg('#pr-impact-radius-in', '3.5');
    setChg('#pr-impact-sound-in', 'arc_impact');
    setChg('#pr-impact-sound-in', '');
    host.querySelector<MockElement>('#pr-impact-sound-pick')?.click();
    await Promise.resolve();
    expect(store.entities.projectiles.get('p_arc_bolt')?.ImpactSound).toBe('picked_proj_asset');

    setChk('#pr-emp-chk', true);
    setChg('#pr-emp-stun-in', '5');
    setChg('#pr-emp-netmin-in', '3');
    setChg('#pr-emp-netmax-in', '8');
    setChg('#pr-emp-drain-in', '45');
    setChg('#pr-emp-jam-in', '5.5');
    expect(store.entities.projectiles.get('p_arc_bolt')?.Emp?.PlayerPowerDrain).toBe(45);
    setChk('#pr-emp-chk', false);
    expect(store.entities.projectiles.get('p_arc_bolt')?.Emp).toBeUndefined();

    panel.destroy();
  });
});
