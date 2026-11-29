import { describe, it, expect } from 'vitest';
import {
  MockFileSource,
  createSyntheticGameSet,
  categorizeSoundPath,
  normalizeSoundKey,
  detectAudioExtension,
  scanSoundCrossReferences,
  findMissingAudioReferences,
  type SoundMetadata,
} from '../helpers/fixtures';

describe('Tier 1: Feature 12 - Sounds Browser & Audio Management', () => {
  it('Test 1: Sound file categorization and folder grouping (Sounds/Blocks, Sounds/Mobs, Sounds/Weapons, etc.)', () => {
    const soundPaths = [
      'Sounds/Blocks/metal_hit.ogg',
      'Sounds/Blocks/glass_break.wav',
      'Sounds/Mobs/crawler_screech.ogg',
      'Sounds/Mobs/crawler_bite.wav',
      'Sounds/Weapons/plasma_blast.ogg',
      'Sounds/Weapons/railgun_hum.ogg',
      'Sounds/Consumables/drink.ogg',
      'Sounds/Doors/door_slide.ogg',
      'Sounds/Drills/drill_loop.wav',
      'Sounds/UI/click.ogg',
      'Sounds/ambient_void.ogg', // root sound
    ];

    const grouped: Record<string, string[]> = {};
    for (const p of soundPaths) {
      const category = categorizeSoundPath(p);
      if (!grouped[category]) grouped[category] = [];
      grouped[category].push(p);
    }

    expect(grouped['Blocks']).toEqual([
      'Sounds/Blocks/metal_hit.ogg',
      'Sounds/Blocks/glass_break.wav',
    ]);
    expect(grouped['Mobs']).toEqual([
      'Sounds/Mobs/crawler_screech.ogg',
      'Sounds/Mobs/crawler_bite.wav',
    ]);
    expect(grouped['Weapons']).toEqual([
      'Sounds/Weapons/plasma_blast.ogg',
      'Sounds/Weapons/railgun_hum.ogg',
    ]);
    expect(grouped['Consumables']).toEqual(['Sounds/Consumables/drink.ogg']);
    expect(grouped['Doors']).toEqual(['Sounds/Doors/door_slide.ogg']);
    expect(grouped['Drills']).toEqual(['Sounds/Drills/drill_loop.wav']);
    expect(grouped['UI']).toEqual(['Sounds/UI/click.ogg']);
    expect(grouped['(root)']).toEqual(['Sounds/ambient_void.ogg']);

    // Lowercase path normalization to canonical category
    expect(categorizeSoundPath('sounds/weapons/shot.ogg')).toBe('Weapons');
    expect(categorizeSoundPath('sounds/blocks/hit.ogg')).toBe('Blocks');
    expect(categorizeSoundPath('sounds/mobs/roar.ogg')).toBe('Mobs');

    // Non-sounds path fallback
    expect(categorizeSoundPath('Music/credits.ogg')).toBe('General');
  });

  it('Test 2: Sound property metadata (mono for 3D positional vs stereo, volume scaling)', () => {
    // Official Spacebox rule: 3D in-world positional sounds (placed blocks, mob sounds, weapon shots) must be mono.
    // UI feedback, background ambient loops, and music are stereo.
    const sounds: SoundMetadata[] = [
      {
        path: 'Sounds/Blocks/stone_crush.ogg',
        name: 'stone_crush',
        category: 'Blocks',
        format: 'ogg',
        is3DPositional: true,
        volume: 0.85,
      },
      {
        path: 'Sounds/Weapons/laser_shot.ogg',
        name: 'laser_shot',
        category: 'Weapons',
        format: 'ogg',
        is3DPositional: true,
        volume: 1.0,
      },
      {
        path: 'Sounds/UI/menu_select.wav',
        name: 'menu_select',
        category: 'UI',
        format: 'wav',
        is3DPositional: false,
        volume: 0.5,
      },
    ];

    for (const s of sounds) {
      expect(s.volume).toBeGreaterThanOrEqual(0.0);
      expect(s.volume).toBeLessThanOrEqual(1.0);
      if (s.category === 'Blocks' || s.category === 'Weapons' || s.category === 'Mobs') {
        expect(s.is3DPositional).toBe(true);
      } else if (s.category === 'UI') {
        expect(s.is3DPositional).toBe(false);
      }
    }

    // Volume clamping function helper verification
    const clampVolume = (vol: number) => Math.max(0.0, Math.min(1.0, vol));
    expect(clampVolume(-0.5)).toBe(0.0);
    expect(clampVolume(1.5)).toBe(1.0);
    expect(clampVolume(0.75)).toBe(0.75);
  });

  it('Test 3: AST scanner / cross-reference search across GameSet JSON files finding usages of sound keys', async () => {
    const source = new MockFileSource();

    // 1. Block referencing sounds
    source.writeJson('Blocks/Structures/heavy_door/heavy_door.json', {
      ID: 'heavy_door',
      Name: 'Heavy Airlock Door',
      Sounds: {
        Place: 'Sounds/Blocks/door_place.ogg',
        Destroy: 'Sounds/Blocks/door_break.ogg',
        Footsteps: ['Sounds/Blocks/step1', 'Sounds/Blocks/step2'],
      },
    });

    // 2. Weapon referencing shot sound
    source.writeJson('Items/Weapons/plasma_rifle/plasma_rifle.json', {
      ID: 'plasma_rifle',
      Name: 'Plasma Rifle',
      Type: 'weapon',
      ShotSound: 'Sounds/Weapons/plasma_blast.ogg',
    });

    // 3. Mob referencing idle, alert, and bite sounds
    source.writeJson('Mobs/space_crawler.json', {
      Id: 'space_crawler',
      Name: 'Space Crawler',
      Sounds: {
        Idle: 'Mobs/crawler_idle',
        Alert: 'Mobs/crawler_screech',
        Bite: 'Mobs/crawler_bite',
      },
    });

    // 4. Tutorial referencing complete sound
    source.writeJson('Tutorials/intro.json', {
      Id: 'intro_tutorial',
      Name: 'Intro Tutorial',
      Chapters: [
        {
          Id: 'ch1',
          Title: 'Chapter 1',
          Steps: [
            {
              Id: 'step1',
              Title: 'First Step',
              CompleteSound: 'Sounds/UI/quest_complete.ogg',
              Tasks: [{ Type: 'press' }],
            },
          ],
        },
      ],
    });

    const crossRefs = await scanSoundCrossReferences(source);

    // Verify block sound references
    expect(crossRefs.get('blocks/door_place')).toContain('Blocks/Structures/heavy_door/heavy_door.json');
    expect(crossRefs.get('blocks/door_break')).toContain('Blocks/Structures/heavy_door/heavy_door.json');
    expect(crossRefs.get('blocks/step1')).toContain('Blocks/Structures/heavy_door/heavy_door.json');
    expect(crossRefs.get('blocks/step2')).toContain('Blocks/Structures/heavy_door/heavy_door.json');

    // Verify weapon shot sound reference
    expect(crossRefs.get('weapons/plasma_blast')).toContain('Items/Weapons/plasma_rifle/plasma_rifle.json');

    // Verify mob sound references
    expect(crossRefs.get('mobs/crawler_idle')).toContain('Mobs/space_crawler.json');
    expect(crossRefs.get('mobs/crawler_screech')).toContain('Mobs/space_crawler.json');
    expect(crossRefs.get('mobs/crawler_bite')).toContain('Mobs/space_crawler.json');

    // Verify tutorial complete sound reference
    expect(crossRefs.get('ui/quest_complete')).toContain('Tutorials/intro.json');
  });

  it('Test 4: Audio file extension detection (.ogg, .wav) and missing audio reference reporting', async () => {
    // 4.1 Extension detection
    expect(detectAudioExtension('Sounds/Blocks/hit.ogg')).toBe('ogg');
    expect(detectAudioExtension('Sounds/Weapons/blast.wav')).toBe('wav');
    expect(detectAudioExtension('Sounds/UI/beep.mp3')).toBe('mp3');
    expect(detectAudioExtension('Blocks/stone/stone_tex.png')).toBeNull();
    expect(detectAudioExtension('Blocks/stone/stone.json')).toBeNull();
    expect(detectAudioExtension('Models/ship.obj')).toBeNull();

    // 4.2 Missing audio references detection
    const source = new MockFileSource();

    // Sound file that actually exists on disk
    source.write('Sounds/Weapons/laser_shot.ogg', new Uint8Array([79, 103, 103, 83]));

    // Weapon references the existing sound
    source.writeJson('Items/Weapons/blaster.json', {
      ID: 'blaster',
      Type: 'weapon',
      ShotSound: 'Sounds/Weapons/laser_shot.ogg',
    });

    // Mob references a NON-EXISTENT sound
    source.writeJson('Mobs/phantom.json', {
      Id: 'phantom',
      Name: 'Phantom Void Mob',
      Sounds: {
        Idle: 'Sounds/Mobs/phantom_whisper.ogg', // missing!
      },
    });

    const missing = await findMissingAudioReferences(source);
    expect(missing).toHaveLength(1);
    expect(missing[0]!.soundKey).toBe('mobs/phantom_whisper');
    expect(missing[0]!.referencedBy).toBe('Mobs/phantom.json');

    // After creating the missing sound file, missing audio count becomes 0
    source.write('Sounds/Mobs/phantom_whisper.ogg', new Uint8Array([79, 103, 103, 83]));
    const missingAfterFix = await findMissingAudioReferences(source);
    expect(missingAfterFix).toHaveLength(0);
  });

  it('Test 5: Sound key name normalization (Sounds/Blocks/hit.ogg -> Blocks/hit or hit)', () => {
    // Strips extensions (.ogg, .wav, .mp3) and leading "Sounds/"
    expect(normalizeSoundKey('Sounds/Blocks/hit.ogg')).toBe('Blocks/hit');
    expect(normalizeSoundKey('Sounds\\Blocks\\hit.ogg')).toBe('Blocks/hit');
    expect(normalizeSoundKey('Sounds/Weapons/plasma.wav')).toBe('Weapons/plasma');
    expect(normalizeSoundKey('Sounds/UI/click.mp3')).toBe('UI/click');
    expect(normalizeSoundKey('Sounds/ambient.ogg')).toBe('ambient');
    expect(normalizeSoundKey('Blocks/hit.ogg')).toBe('Blocks/hit');
    expect(normalizeSoundKey('hit.ogg')).toBe('hit');
    expect(normalizeSoundKey('hit')).toBe('hit');
    expect(normalizeSoundKey('Weapons/rifle_shot')).toBe('Weapons/rifle_shot');

    // Case-insensitive equivalence
    const keyA = normalizeSoundKey('Sounds/Blocks/Metal_Hit.ogg').toLowerCase();
    const keyB = normalizeSoundKey('blocks/metal_hit').toLowerCase();
    expect(keyA).toBe(keyB);
  });
});
