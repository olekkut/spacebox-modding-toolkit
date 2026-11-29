import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  createSyntheticGameSet,
  validateProjectileJson,
  type ProjectileJSON,
} from '../helpers/fixtures';

describe('Tier 1: Feature 5 - Projectiles Configuration & Ballistics', () => {
  it('Test 1: Projectile JSON parsing (Speed, MaxTravelDistance, Length, Thickness) and file naming convention', () => {
    // Spacebox rule: Projectiles/<ProjectileID>.json filename defines ID (no internal ID field)
    const rawProjectileJson = `
      // Heavy Anti-Ship Kinetic Slug
      {
        "Speed": 45.0,
        "MaxTravelDistance": 350,
        "Length": 2.5,
        "Thickness": 0.45,
        "Color": { "r": 255, "g": 180, "b": 30 },
        "Damage": 90,
        "DamageBlocks": 150
      }
    `;

    const parsed = parseLooseJson(rawProjectileJson) as ProjectileJSON;
    const validation = validateProjectileJson(parsed);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    expect(parsed.Speed).toBe(45.0);
    expect(parsed.MaxTravelDistance).toBe(350);
    expect(parsed.Length).toBe(2.5);
    expect(parsed.Thickness).toBe(0.45);

    // Boundary check: Speed must be positive; MaxTravelDistance >= 1
    const invalidBallistics = {
      Speed: -10,
      MaxTravelDistance: 0,
    };
    const vBad = validateProjectileJson(invalidBallistics);
    expect(vBad.valid).toBe(false);
    expect(vBad.errors.some((e) => e.includes('Speed must be a positive number'))).toBe(true);
    expect(vBad.errors.some((e) => e.includes('MaxTravelDistance must be >= 1'))).toBe(true);
  });

  it('Test 2: Color parsing, fallback defaults, and RGB normalization', () => {
    // Custom color specification
    const customColorJson = `{
      "Speed": 20.0,
      "Color": { "r": 60, "g": 255, "b": 80 }
    }`;
    const parsedCustom = parseLooseJson(customColorJson) as ProjectileJSON;
    expect(parsedCustom.Color).toEqual({ r: 60, g: 255, b: 80 });

    // Fallback normalization function
    const normalizeProjectileColor = (p: ProjectileJSON): { r: number; g: number; b: number } => {
      if (p.Color && typeof p.Color.r === 'number' && typeof p.Color.g === 'number' && typeof p.Color.b === 'number') {
        return {
          r: Math.max(0, Math.min(255, Math.round(p.Color.r))),
          g: Math.max(0, Math.min(255, Math.round(p.Color.g))),
          b: Math.max(0, Math.min(255, Math.round(p.Color.b))),
        };
      }
      // Official Spacebox default color is Blue { r: 0, g: 0, b: 255 }
      return { r: 0, g: 0, b: 255 };
    };

    expect(normalizeProjectileColor(parsedCustom)).toEqual({ r: 60, g: 255, b: 80 });

    // Omitted Color defaults to blue
    const defaultColorProj: ProjectileJSON = { Speed: 15.0 };
    expect(normalizeProjectileColor(defaultColorProj)).toEqual({ r: 0, g: 0, b: 255 });

    // Invalid color object rejected
    const badColor = {
      Speed: 10,
      Color: 'neon-green',
    };
    const vBadColor = validateProjectileJson(badColor);
    expect(vBadColor.valid).toBe(false);
    expect(vBadColor.errors.some((e) => e.includes('Color must be an object'))).toBe(true);
  });

  it('Test 3: Damage and penetration calculations (Damage, DamageBlocks, Penetration, MaximumBlocksCanDestroy)', () => {
    const armorPiercingBolt: ProjectileJSON = {
      Speed: 30.0,
      Damage: 60,
      DamageBlocks: 200,
      Penetration: 100,
      MaximumBlocksCanDestroy: 3,
    };

    const vBolt = validateProjectileJson(armorPiercingBolt);
    expect(vBolt.valid).toBe(true);
    expect(armorPiercingBolt.Damage).toBe(60);
    expect(armorPiercingBolt.DamageBlocks).toBe(200);
    expect(armorPiercingBolt.Penetration).toBe(100);
    expect(armorPiercingBolt.MaximumBlocksCanDestroy).toBe(3);

    // Ballistic block penetration simulation
    interface BlockTarget {
      id: string;
      durability: number;
    }

    const simulatePenetration = (proj: ProjectileJSON, targets: BlockTarget[]) => {
      let remainingDamageBlocks = proj.DamageBlocks ?? 0;
      let blocksDestroyed = 0;
      const penetrationLimit = proj.Penetration ?? 0;
      const maxDestroyable = proj.MaximumBlocksCanDestroy ?? 1;

      for (const target of targets) {
        if (blocksDestroyed >= maxDestroyable) break;
        // If target durability exceeds projectile penetration threshold, slug shatters
        if (target.durability > penetrationLimit) break;
        if (remainingDamageBlocks >= target.durability) {
          remainingDamageBlocks -= target.durability;
          blocksDestroyed++;
        } else {
          // Depleted damage budget
          break;
        }
      }
      return { blocksDestroyed, remainingDamageBlocks };
    };

    // Scenario A: 3 light armor blocks (durability 50 each, <= Penetration 100)
    const lightTargets: BlockTarget[] = [
      { id: 'hull_1', durability: 50 },
      { id: 'hull_2', durability: 50 },
      { id: 'hull_3', durability: 50 },
      { id: 'hull_4', durability: 50 },
    ];
    const resLight = simulatePenetration(armorPiercingBolt, lightTargets);
    // Destroys 3 blocks (stopped by MaximumBlocksCanDestroy: 3), remaining budget: 200 - 150 = 50
    expect(resLight.blocksDestroyed).toBe(3);
    expect(resLight.remainingDamageBlocks).toBe(50);

    // Scenario B: Encountering heavy blast shield (durability 180 > Penetration 100)
    const heavyTarget: BlockTarget[] = [
      { id: 'blast_door', durability: 180 },
    ];
    const resHeavy = simulatePenetration(armorPiercingBolt, heavyTarget);
    // Shatters without destroying the impenetrable shield
    expect(resHeavy.blocksDestroyed).toBe(0);
  });

  it('Test 4: Ricochet physics parameters (RicochetAngle, PossibleRicochets)', () => {
    const ricochetLaser: ProjectileJSON = {
      Speed: 28.0,
      RicochetAngle: 30,
      PossibleRicochets: 3,
    };
    expect(validateProjectileJson(ricochetLaser).valid).toBe(true);
    expect(ricochetLaser.RicochetAngle).toBe(30);
    expect(ricochetLaser.PossibleRicochets).toBe(3);

    // Boundary check: RicochetAngle must be between 0 and 90 degrees
    const invalidAngle = {
      Speed: 20.0,
      RicochetAngle: 120,
    };
    const vAngle = validateProjectileJson(invalidAngle);
    expect(vAngle.valid).toBe(false);
    expect(vAngle.errors.some((e) => e.includes('RicochetAngle must be between 0 and 90 degrees'))).toBe(true);

    const negativeAngle = {
      Speed: 20.0,
      RicochetAngle: -5,
    };
    expect(validateProjectileJson(negativeAngle).valid).toBe(false);
  });

  it('Test 5: Impact explosion mechanics (ImpactSphere, ImpactExplosionRadius, DropBlock) and serialization', () => {
    const explosiveTorpedo: ProjectileJSON = {
      Speed: 18.0,
      MaxTravelDistance: 120,
      Length: 3.0,
      Thickness: 0.6,
      Color: { r: 255, g: 60, b: 0 },
      Damage: 120,
      DamageBlocks: 300,
      ImpactSphere: true,
      ImpactExplosionRadius: 3.5,
      DropBlock: true,
      CustomDetonationTrigger: 'proximity_fuze',
    };

    expect(validateProjectileJson(explosiveTorpedo).valid).toBe(true);
    expect(explosiveTorpedo.ImpactSphere).toBe(true);
    expect(explosiveTorpedo.ImpactExplosionRadius).toBe(3.5);
    expect(explosiveTorpedo.DropBlock).toBe(true);

    // Persistence into synthetic GameSet and re-read
    const source = createSyntheticGameSet();
    source.writeJson('Projectiles/explosive_torpedo.json', explosiveTorpedo);

    const reloaded = source.readJson<ProjectileJSON>('Projectiles/explosive_torpedo.json');
    expect(reloaded.ImpactSphere).toBe(true);
    expect(reloaded.ImpactExplosionRadius).toBe(3.5);
    expect(reloaded.DropBlock).toBe(true);
    expect(reloaded['CustomDetonationTrigger']).toBe('proximity_fuze');
  });
});
