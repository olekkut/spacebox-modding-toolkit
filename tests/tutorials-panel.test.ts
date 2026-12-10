import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TutorialsPanel, ALL_26_TASK_TYPES } from '../src/ui/panels/tutorials-panel';
import { StudioStore } from '../src/ui/studio-store';
import { installMockDom, MockElement } from './helpers/mock-dom';
import type { TutorialJSON } from '../src/core/tutorials';
import type { ModHubCallbacks } from '../src/ui/mod-hub-panel';

describe('TutorialsPanel Component Unit Tests', () => {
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

    // Seed tutorial
    const basicsTut: TutorialJSON = {
      Id: 'flight_school',
      Name: 'Flight School Basics',
      Description: 'Learn basic piloting and ship maneuvers.',
      GameModes: ['survival', 'explorer'],
      Order: 1,
      Chapters: [
        {
          Id: 'ch_launch',
          Title: 'Pre-Flight Checks',
          Optional: false,
          Steps: [
            {
              Id: 'step_board',
              Title: 'Board the Flight Console',
              Text: 'Press {key:use} to pilot the ship.',
              Hint: 'Approach the bridge console.',
              Skippable: false,
              Delay: 1.0,
              ReadSeconds: 3.0,
              CompleteSound: 'Sounds/UI/quest_complete.ogg',
              Reward: [{ Item: 'scrap_metal', Count: 5 }],
              Tasks: [{ Type: 'pilot' }],
            },
            {
              Id: 'step_throttle',
              Title: 'Apply Thrusters',
              Text: 'Hold {key:forward} to accelerate through space.',
              Tasks: [{ Type: 'hold', Action: 'forward', Seconds: 3 }],
            },
          ],
        },
        {
          Id: 'ch_docking',
          Title: 'Station Docking',
          Optional: true,
          Steps: [
            {
              Id: 'step_dock',
              Title: 'Approach Docking Port',
              Text: 'Align ship with docking waypoint.',
              Tasks: [{ Type: 'create_waypoint' }],
            },
          ],
        },
      ],
    };

    store.entities.tutorials.set('flight_school', basicsTut);
  });

  afterEach(() => {
    cleanupDom();
    vi.restoreAllMocks();
  });

  it('mounts TutorialsPanel and renders 3-tier hierarchy tree', () => {
    const panel = new TutorialsPanel(container as any, store, cb);
    panel.mount();

    expect(store.entities.tutorials.size).toBe(1);

    const chapterNodes = container.querySelectorAll('.tut-chapter-node');
    expect(chapterNodes.length).toBe(2);

    const stepNodes = container.querySelectorAll('.tut-step-node');
    expect(stepNodes.length).toBe(3);

    panel.destroy();
  });

  it('reorders chapters and steps via tree move buttons', () => {
    const panel = new TutorialsPanel(container as any, store, cb);
    panel.mount();

    const tut = store.entities.tutorials.get('flight_school')!;
    expect(tut.Chapters[0]!.Id).toBe('ch_launch');
    expect(tut.Chapters[1]!.Id).toBe('ch_docking');

    // Move first chapter down
    const chDownBtns = container.querySelectorAll<MockElement>('.tut-ch-move-down');
    chDownBtns[0]?.click();

    expect(tut.Chapters[0]!.Id).toBe('ch_docking');
    expect(tut.Chapters[1]!.Id).toBe('ch_launch');
    expect(store.dirty).toBe(true);

    // Reorder steps inside ch_launch (which is now at index 1)
    expect(tut.Chapters[1]!.Steps[0]!.Id).toBe('step_board');
    expect(tut.Chapters[1]!.Steps[1]!.Id).toBe('step_throttle');

    const stepDownBtns = container.querySelectorAll<MockElement>('.tut-step-move-down');
    stepDownBtns[1]?.click(); // ch_launch first step

    expect(tut.Chapters[1]!.Steps[0]!.Id).toBe('step_throttle');
    expect(tut.Chapters[1]!.Steps[1]!.Id).toBe('step_board');

    panel.destroy();
  });

  it('renames a tutorial from its Id field, refuses a taken id, and Undo renames it back', () => {
    const errors: string[] = [];
    const panel = new TutorialsPanel(container as any, store, { ...cb, onError: (m: string) => errors.push(m) });
    panel.mount();
    const idIn = () => container.querySelector<MockElement>('#tut-id-in')!;
    idIn().value = 'flight_academy';
    idIn().dispatchEvent({ type: 'change' } as any);
    expect(store.entities.tutorials.has('flight_school')).toBe(false);
    expect(store.entities.tutorials.get('flight_academy')!.Id).toBe('flight_academy');
    store.entities.tutorials.set('other', { ...store.entities.tutorials.get('flight_academy')!, Id: 'other' });
    idIn().value = 'other';
    idIn().dispatchEvent({ type: 'change' } as any);
    expect(errors.at(-1)).toContain('already uses');
    expect(idIn().value).toBe('flight_academy');
    expect(store.entities.tutorials.get('other')!.Id).toBe('other');
    expect(store.undo()).toBe(true);
    expect(store.entities.tutorials.has('flight_school')).toBe(true);
    expect(store.entities.tutorials.has('flight_academy')).toBe(false);
    panel.render();

    // Name and description, with a chapter selected
    const nameIn = container.querySelector<MockElement>('#tut-name-in')!;
    nameIn.value = 'Flight School 2';
    nameIn.dispatchEvent({ type: 'change' } as any);
    expect(store.entities.tutorials.get('flight_school')!.Name).toBe('Flight School 2');
    const descIn = container.querySelector<MockElement>('#tut-desc-in')!;
    descIn.value = 'New text';
    descIn.dispatchEvent({ type: 'change' } as any);
    expect(store.entities.tutorials.get('flight_school')!.Description).toBe('New text');
    panel.destroy();
  });

  it('saves a chapter completion reward', () => {
    const panel = new TutorialsPanel(container as any, store, cb);
    panel.mount();
    const ch = store.entities.tutorials.get('flight_school')!.Chapters[0]!;
    const item = container.querySelector<MockElement>('#tut-ch-reward-item-in');
    if (!item) { (panel as any).sel.stepIndex = null; panel.render(); }
    const itemIn = container.querySelector<MockElement>('#tut-ch-reward-item-in')!;
    itemIn.value = 'iron_plate';
    itemIn.dispatchEvent({ type: 'change' } as any);
    const countIn = container.querySelector<MockElement>('#tut-ch-reward-count-in')!;
    countIn.value = '5';
    countIn.dispatchEvent({ type: 'change' } as any);
    expect(ch.Reward?.[0]).toMatchObject({ Item: 'iron_plate', Count: 5 });
    itemIn.value = '';
    itemIn.dispatchEvent({ type: 'change' } as any);
    expect(ch.Reward).toBeUndefined();
    panel.destroy();
  });

  it('copies of tracks, chapters and steps never share an id', () => {
    const panel = new TutorialsPanel(container as any, store, cb);
    panel.mount();
    const tut = store.entities.tutorials.get('flight_school')!;
    // The same chapter twice: chapter ids and every step id stay unique across the tutorial
    container.querySelectorAll<MockElement>('.tut-ch-dup')[0]!.click();
    const first = tut.Chapters.findIndex((c) => c.Id === 'ch_launch');
    container.querySelectorAll<MockElement>('.tut-ch-dup')[first]!.click();
    const chIds = tut.Chapters.map((c) => c.Id);
    expect(new Set(chIds).size).toBe(chIds.length);
    const stepIds = tut.Chapters.flatMap((c) => c.Steps.map((s) => s.Id));
    expect(new Set(stepIds).size).toBe(stepIds.length);
    // The same track twice keeps the first copy
    container.querySelector<MockElement>('#tut-dup-btn')!.click();
    expect(store.entities.tutorials.has('flight_school_copy')).toBe(true);
    store.entities.tutorials.get('flight_school_copy')!.Name = 'Edited copy';
    (panel as any).sel.tutorialId = 'flight_school';
    panel.render();
    container.querySelector<MockElement>('#tut-dup-btn')!.click();
    expect(store.entities.tutorials.has('flight_school_copy_2')).toBe(true);
    expect(store.entities.tutorials.get('flight_school_copy')!.Name).toBe('Edited copy');
    panel.destroy();
  });

  it('creates, duplicates, and deletes chapters and steps', () => {
    const panel = new TutorialsPanel(container as any, store, cb);
    panel.mount();

    const tut = store.entities.tutorials.get('flight_school')!;
    const initialChCount = tut.Chapters.length;

    // Add chapter
    const addChBtn = container.querySelector<MockElement>('#tut-add-chapter-btn');
    expect(addChBtn).not.toBeNull();
    addChBtn?.click();

    expect(tut.Chapters.length).toBe(initialChCount + 1);
    expect(store.dirty).toBe(true);

    // Duplicate chapter
    const chDupBtns = container.querySelectorAll<MockElement>('.tut-ch-dup');
    chDupBtns[0]?.click();

    expect(tut.Chapters.length).toBe(initialChCount + 2);

    // Delete chapter
    const chDelBtns = container.querySelectorAll<MockElement>('.tut-ch-del');
    chDelBtns[0]?.click();

    expect(tut.Chapters.length).toBe(initialChCount + 1);

    // Add step to first chapter
    const firstChStepsCount = tut.Chapters[0]!.Steps.length;
    const addStepBtns = container.querySelectorAll<MockElement>('.tut-add-step-btn');
    addStepBtns[0]?.click();

    expect(tut.Chapters[0]!.Steps.length).toBe(firstChStepsCount + 1);

    // Delete step
    const stepDelBtns = container.querySelectorAll<MockElement>('.tut-step-del');
    stepDelBtns[0]?.click();
    expect(tut.Chapters[0]!.Steps.length).toBe(firstChStepsCount);

    panel.destroy();
  });

  it('renders live token substitution preview box in real-time', () => {
    const panel = new TutorialsPanel(container as any, store, cb);
    panel.mount();

    // Select first step
    const stepNodes = container.querySelectorAll<MockElement>('.tut-step-node');
    stepNodes[0]?.click();

    const textIn = container.querySelector<MockElement>('#tut-step-text-in');
    expect(textIn).not.toBeNull();

    // Update text with tokens
    textIn!.value = 'Press {key:use} to craft {item:iron_plate} at {target}.';
    textIn?.dispatchEvent({ type: 'input' });

    const previewBox = container.querySelector<MockElement>('#tut-token-preview-box');
    expect(previewBox).not.toBeNull();
    expect(previewBox?.textContent).toContain('[E]');
    expect(previewBox?.textContent).toContain('iron_plate');
    expect(previewBox?.textContent).toContain('Objective');

    panel.destroy();
  });

  it('inspects and edits tasks across all 26 task types with undo/redo', () => {
    const panel = new TutorialsPanel(container as any, store, cb);
    panel.mount();

    expect(ALL_26_TASK_TYPES).toHaveLength(26);

    // Select first step
    const stepNodes = container.querySelectorAll<MockElement>('.tut-step-node');
    stepNodes[0]?.click();

    const tut = store.entities.tutorials.get('flight_school')!;
    const step = tut.Chapters[0]!.Steps[0]!;
    const initialTaskCount = step.Tasks.length;

    // Select task dropdown
    const dd = container.querySelector<MockElement>('#tut-add-task-dropdown');
    expect(dd).not.toBeNull();
    dd!.value = 'place_block';

    // Add Task
    const addTaskBtn = container.querySelector<MockElement>('#tut-add-task-btn');
    expect(addTaskBtn).not.toBeNull();
    addTaskBtn?.click();

    expect(step.Tasks.length).toBe(initialTaskCount + 1);
    expect(step.Tasks[step.Tasks.length - 1]!.Type).toBe('place_block');

    // Add another task: wait
    const dd2 = container.querySelector<MockElement>('#tut-add-task-dropdown');
    expect(dd2).not.toBeNull();
    dd2!.value = 'wait';
    const addTaskBtn2 = container.querySelector<MockElement>('#tut-add-task-btn');
    addTaskBtn2?.click();
    expect(step.Tasks[step.Tasks.length - 1]!.Type).toBe('wait');

    // Remove task
    const remTaskBtns = container.querySelectorAll<MockElement>('.tut-task-remove-btn');
    remTaskBtns[remTaskBtns.length - 1]?.click();
    expect(step.Tasks.length).toBe(initialTaskCount + 1);

    // Undo
    expect(container.querySelector<MockElement>('#tut-undo-btn')).toBeNull();
    store.undo();
    expect(store.entities.tutorials.get('flight_school')!.Chapters[0]!.Steps[0]!.Tasks.length).toBe(initialTaskCount + 2);

    panel.destroy();
  });

  it('the tree and the inspector draw into their own frames and share the selection', () => {
    const panel = new TutorialsPanel(container as any, store, cb);
    panel.mount();
    const tree = container.querySelector<MockElement>('.tut-tree-container')!;
    const inspector = container.querySelector<MockElement>('.tut-inspector-container')!;
    expect(tree.querySelector('.tut-ch-header')).not.toBeNull();
    expect(tree.querySelector('#tut-id-in')).toBeNull();
    expect(inspector.querySelector('#tut-id-in')).not.toBeNull();
    expect(inspector.querySelector('.tut-ch-header')).toBeNull();
    const tut = store.entities.tutorials.get('flight_school')!;
    const ch = tut.Chapters.findIndex((c) => c.Steps.length > 1);
    const node = container
      .querySelectorAll<MockElement>('.tut-step-node')
      .find((n) => n.dataset.chindex === String(ch) && n.dataset.stepindex === '1')!;
    node.click();
    // Picking a step in the tree opens it in the inspector
    expect(container.querySelector<MockElement>('#tut-step-id-in')!.value).toBe(tut.Chapters[ch]!.Steps[1]!.Id);
    panel.destroy();
  });
});
