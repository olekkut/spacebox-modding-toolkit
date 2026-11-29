import { describe, it, expect } from 'vitest';
import { parseLooseJson } from '../../../src/core/gameset';
import {
  MockFileSource,
  ALL_TUTORIAL_TASK_TYPES,
  validateTutorialJson,
  substituteTutorialTokens,
  reorderTutorialSteps,
  type TutorialJSON,
  type TutorialChapter,
  type TutorialStep,
  type TutorialTask,
  type TutorialTaskType,
} from '../helpers/fixtures';

describe('Tier 1: Feature 11 - Tutorials System & Task Hierarchy', () => {
  it('Test 1: Tutorial definition schema (Id, Name, Description, GameModes, Chapters) with loose-JSON parsing', () => {
    const rawTutorialJson = `
      // Spacebox Official Basics Tutorial
      {
        "Id": "basics_tutorial",
        "Name": "Spacebox Survival Basics",
        "Description": "Learn fundamental movement, block mining, and survival mechanics in zero gravity.",
        "GameModes": ["survival", "explorer"],
        "Order": 1,
        "Chapters": [
          {
            "Id": "ch_movement",
            "Title": "Getting Around",
            "Steps": [
              {
                "Id": "step_look",
                "Title": "Look Around",
                "Text": "Use your mouse to look around your immediate surroundings.",
                "Tasks": [
                  { "Type": "look" }
                ]
              }
            ]
          }
        ],
        /* Trailing comma */
      }
    `;

    const parsed = parseLooseJson(rawTutorialJson) as TutorialJSON;
    const validation = validateTutorialJson(parsed);

    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(parsed.Id).toBe('basics_tutorial');
    expect(parsed.Name).toBe('Spacebox Survival Basics');
    expect(parsed.GameModes).toEqual(['survival', 'explorer']);
    expect(parsed.Order).toBe(1);
    expect(parsed.Chapters).toHaveLength(1);

    // Rejection on missing required Id / Name
    const missingId = { Name: 'Missing ID', Chapters: [] };
    const vId = validateTutorialJson(missingId);
    expect(vId.valid).toBe(false);
    expect(vId.errors.some((e) => e.includes('Id is required'))).toBe(true);

    const missingName = { Id: 'tutorial_no_name', Chapters: [] };
    const vName = validateTutorialJson(missingName);
    expect(vName.valid).toBe(false);
    expect(vName.errors.some((e) => e.includes('Name is required'))).toBe(true);

    // Rejection when Chapters is not an array
    const badChapters = { Id: 'bad_chap', Name: 'Bad Chapters', Chapters: 'not_an_array' };
    const vChap = validateTutorialJson(badChapters);
    expect(vChap.valid).toBe(false);
    expect(vChap.errors.some((e) => e.includes('Chapters must be an array'))).toBe(true);
  });

  it('Test 2: Chapter and step hierarchy (Chapter: Id, Title, Steps; Step: Id, Title, Text, Tasks)', () => {
    const tutorial: TutorialJSON = {
      Id: 'flight_school',
      Name: 'Flight School',
      Description: 'Master ship piloting and navigation',
      Chapters: [
        {
          Id: 'ch_launch',
          Title: 'Pre-flight & Takeoff',
          Optional: false,
          Steps: [
            {
              Id: 'step_enter_console',
              Title: 'Board the Ship',
              Text: 'Approach the flight console and press {key:use} to pilot.',
              Hint: 'The console is located on the command bridge.',
              Icon: 'pilot_icon',
              Skippable: false,
              RequiresGameMode: 'survival',
              Delay: 1.5,
              ReadSeconds: 4.0,
              CompleteSound: 'Sounds/UI/quest_complete.ogg',
              Tasks: [{ Type: 'pilot' }],
            },
            {
              Id: 'step_throttle',
              Title: 'Engage Thrusters',
              Text: 'Hold {key:forward} to accelerate into the void.',
              Tasks: [{ Type: 'hold', Key: 'forward' }],
            },
          ],
        },
        {
          Id: 'ch_landing',
          Title: 'Docking & Landing',
          Optional: true,
          Steps: [
            {
              Id: 'step_cut_engines',
              Title: 'Power Down Thrusters',
              Text: 'Cut thrust and align with docking clamp.',
              Tasks: [{ Type: 'press', Key: 'dock' }],
            },
          ],
        },
      ],
    };

    const validation = validateTutorialJson(tutorial);
    expect(validation.valid).toBe(true);
    expect(tutorial.Chapters).toHaveLength(2);

    const ch0 = tutorial.Chapters[0]!;
    expect(ch0.Id).toBe('ch_launch');
    expect(ch0.Steps).toHaveLength(2);

    const step0 = ch0.Steps[0]!;
    expect(step0.Id).toBe('step_enter_console');
    expect(step0.Title).toBe('Board the Ship');
    expect(step0.Hint).toBe('The console is located on the command bridge.');
    expect(step0.Delay).toBe(1.5);
    expect(step0.ReadSeconds).toBe(4.0);
    expect(step0.CompleteSound).toBe('Sounds/UI/quest_complete.ogg');
    expect(step0.Tasks).toHaveLength(1);

    // Validation rejection on missing step Id or Title
    const invalidStep = {
      Id: 'invalid_step_test',
      Name: 'Invalid Step Test',
      Chapters: [
        {
          Id: 'ch_err',
          Title: 'Chapter Error',
          Steps: [{ Id: '', Title: '', Tasks: [] }],
        },
      ],
    };
    const vStep = validateTutorialJson(invalidStep);
    expect(vStep.valid).toBe(false);
    expect(vStep.errors.some((e) => e.includes('Id is required'))).toBe(true);
    expect(vStep.errors.some((e) => e.includes('Title is required'))).toBe(true);
  });

  it('Test 3: Task types validation across all 26 supported Spacebox types', () => {
    // Exact list of all 26 supported types per authoritative spec
    const expectedTaskTypes: TutorialTaskType[] = [
      'press',
      'hold',
      'wait',
      'look',
      'move',
      'ship_travel',
      'stat',
      'place_block',
      'destroy_block',
      'pickup',
      'craft',
      'process',
      'use_item',
      'use_block',
      'bind_ship_part',
      'create_waypoint',
      'have_item',
      'equip',
      'open_ui',
      'select_hotbar',
      'toggle',
      'pilot',
      'ship_camera',
      'enter_gravity',
      'all_of',
      'any_of',
    ];

    expect(ALL_TUTORIAL_TASK_TYPES).toHaveLength(26);
    expect(ALL_TUTORIAL_TASK_TYPES).toEqual(expectedTaskTypes);

    // Build a tutorial chapter containing a step for each task type
    const steps: TutorialStep[] = expectedTaskTypes.map((taskType, index) => {
      const task: TutorialTask = { Type: taskType };
      if (taskType === 'all_of' || taskType === 'any_of') {
        task.Tasks = [{ Type: 'press' }, { Type: 'look' }];
      }
      return {
        Id: `step_${index}_${taskType}`,
        Title: `Perform ${taskType}`,
        Tasks: [task],
      };
    });

    const fullTutorial: TutorialJSON = {
      Id: 'all_task_types_tutorial',
      Name: 'All Task Types Verification',
      Chapters: [
        {
          Id: 'ch_all_types',
          Title: 'Complete Engine Task Catalog',
          Steps: steps,
        },
      ],
    };

    const validation = validateTutorialJson(fullTutorial);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);

    // Rejection on unrecognized / bogus task type
    const invalidTaskTutorial: TutorialJSON = {
      Id: 'bogus_task_tutorial',
      Name: 'Bogus Task',
      Chapters: [
        {
          Id: 'ch_bogus',
          Title: 'Bogus Chapter',
          Steps: [
            {
              Id: 'step_invalid',
              Title: 'Invalid Task',
              Tasks: [{ Type: 'teleport_hyperdrive' }],
            },
          ],
        },
      ],
    };
    const vBogus = validateTutorialJson(invalidTaskTutorial);
    expect(vBogus.valid).toBe(false);
    expect(
      vBogus.errors.some((e) =>
        e.includes("Type 'teleport_hyperdrive' is not a valid task type")
      )
    ).toBe(true);
  });

  it('Test 4: Token formatting and placeholder substitution ({key:action}, {item:id}, {block:id}, {target})', () => {
    const rawTemplate =
      'Press {key:jump} to leap, use {item:hand_drill} to extract {block:iron_ore}, then fly to {target}.';

    const customKeys = { jump: 'Space', forward: 'W', use: 'F' };
    const itemNames = { hand_drill: 'Rotary Hand Drill', oxygen_tank: 'Oxygen Tank' };
    const blockNames = { iron_ore: 'Iron Ore Vein', hull_iron: 'Iron Hull' };
    const targets = { station_alpha: 'Space Station Alpha' };

    const rendered = substituteTutorialTokens(rawTemplate, customKeys, itemNames, blockNames, targets);
    expect(rendered).toBe(
      'Press [Space] to leap, use Rotary Hand Drill to extract Iron Ore Vein, then fly to Objective.'
    );

    // Targeted specific substitution with target parameter
    const targetedTemplate = 'Align course towards {target:station_alpha} and press {key:use}.';
    const renderedTargeted = substituteTutorialTokens(
      targetedTemplate,
      customKeys,
      itemNames,
      blockNames,
      targets
    );
    expect(renderedTargeted).toBe('Align course towards Space Station Alpha and press [F].');

    // Default fallback when token argument is not in dictionary
    const fallbackTemplate = 'Equip {item:unknown_relic} on {block:mystery_altar} using {key:interact}.';
    const renderedFallback = substituteTutorialTokens(fallbackTemplate, {}, {}, {}, {});
    expect(renderedFallback).toBe(
      'Equip unknown_relic on mystery_altar using [interact].'
    );
  });

  it('Test 5: Tutorial step reordering and reward item stack validation', () => {
    const chapter: TutorialChapter = {
      Id: 'ch_mining',
      Title: 'Mining 101',
      Steps: [
        {
          Id: 'step_1_equip',
          Title: 'Equip Drill',
          Tasks: [{ Type: 'equip' }],
          Reward: [{ ID: 'hand_drill', Count: 1 }],
        },
        {
          Id: 'step_2_mine',
          Title: 'Mine Asteroid',
          Tasks: [{ Type: 'destroy_block' }],
          Reward: [{ Item: 'iron_ore', Quantity: 10 }],
        },
        {
          Id: 'step_3_craft',
          Title: 'Craft Iron Plate',
          Tasks: [{ Type: 'craft' }],
          Reward: [{ ID: 'iron_plate', Count: 5 }],
        },
      ],
    };

    // Reorder step from index 0 to index 2 (move 'Equip Drill' to end)
    const reordered = reorderTutorialSteps(chapter, 0, 2);
    expect(reordered.Steps.map((s) => s.Id)).toEqual([
      'step_2_mine',
      'step_3_craft',
      'step_1_equip',
    ]);

    // Reorder step from index 2 back to index 0
    const restored = reorderTutorialSteps(reordered, 2, 0);
    expect(restored.Steps.map((s) => s.Id)).toEqual([
      'step_1_equip',
      'step_2_mine',
      'step_3_craft',
    ]);

    // Boundary error on out-of-range index
    expect(() => reorderTutorialSteps(chapter, -1, 1)).toThrow(/Invalid step reorder indices/);
    expect(() => reorderTutorialSteps(chapter, 0, 5)).toThrow(/Invalid step reorder indices/);

    // Validate reward item stack values (count between 1 and 255)
    const validTutorial: TutorialJSON = {
      Id: 'rewards_test',
      Name: 'Rewards Test',
      Chapters: [chapter],
    };
    const vValid = validateTutorialJson(validTutorial);
    expect(vValid.valid).toBe(true);

    // Invalidate zero or negative reward count
    const zeroRewardTutorial: TutorialJSON = {
      Id: 'zero_reward',
      Name: 'Zero Reward',
      Chapters: [
        {
          Id: 'ch_bad',
          Title: 'Bad Reward',
          Steps: [
            {
              Id: 'step_bad_rew',
              Title: 'Bad Reward Step',
              Tasks: [{ Type: 'wait' }],
              Reward: [{ ID: 'credits', Count: 0 }],
            },
          ],
        },
      ],
    };
    const vZero = validateTutorialJson(zeroRewardTutorial);
    expect(vZero.valid).toBe(false);
    expect(vZero.errors.some((e) => e.includes('Count must be between 1 and 255'))).toBe(true);

    // Invalidate reward count > 255
    const overflowRewardTutorial: TutorialJSON = {
      Id: 'overflow_reward',
      Name: 'Overflow Reward',
      Chapters: [
        {
          Id: 'ch_overflow',
          Title: 'Overflow Reward',
          Steps: [
            {
              Id: 'step_overflow',
              Title: 'Overflow Reward Step',
              Tasks: [{ Type: 'wait' }],
              Reward: [{ ID: 'credits', Count: 300 }],
            },
          ],
        },
      ],
    };
    const vOverflow = validateTutorialJson(overflowRewardTutorial);
    expect(vOverflow.valid).toBe(false);
    expect(vOverflow.errors.some((e) => e.includes('Count must be between 1 and 255'))).toBe(true);
  });
});
