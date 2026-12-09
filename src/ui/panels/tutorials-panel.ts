// TutorialsPanel: Tutorials Editor, Chapter/Step Tree, Live Token Preview & 26-Task-Type Inspector.
// Milestone 3 — Feature 13.

import type {
  TutorialJSON,
  TutorialChapterJSON,
  TutorialStepJSON,
  TutorialTaskJSON,
  TutorialRewardJSON,
} from '../../core/tutorials';
import { substituteTutorialTokens } from '../../core/tutorials';
import { escapeHtml } from '../../core/syntax-highlight';
import { freeId } from '../../core/free-id';

/** Ids of every step in a tutorial: steps are told apart by id across chapters. */
function stepIdTaken(tut: TutorialJSON): (id: string) => boolean {
  const ids = new Set((tut.Chapters ?? []).flatMap((c) => (c.Steps ?? []).map((s) => s.Id)));
  return (id) => ids.has(id);
}
import { bindStopClick } from '../components/stop-click';
import { linkPropLabels } from '../components/prop-labels';
import { StudioStore } from '../studio-store';
import type { EntryActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import { installFieldTooltips } from '../components/field-help-tooltip';

export const ALL_26_TASK_TYPES: string[] = [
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

export function createDefaultTask(type: string): TutorialTaskJSON {
  switch (type) {
    case 'press':
      return { Type: 'press', Action: 'use' };
    case 'hold':
      return { Type: 'hold', Action: 'jump', Seconds: 2 };
    case 'wait':
      return { Type: 'wait', Seconds: 3 };
    case 'look':
      return { Type: 'look', Degrees: 90 };
    case 'move':
      return { Type: 'move', Distance: 10 };
    case 'ship_travel':
      return { Type: 'ship_travel', Distance: 50 };
    case 'stat':
      return { Type: 'stat', Stat: 'health', Delta: 10 };
    case 'place_block':
      return { Type: 'place_block', Block: 'hull_iron', Count: 1 };
    case 'destroy_block':
      return { Type: 'destroy_block', Block: 'hull_iron', Count: 1 };
    case 'pickup':
      return { Type: 'pickup', Item: 'iron_ore', Count: 1 };
    case 'craft':
      return { Type: 'craft', Item: 'iron_plate', Count: 1 };
    case 'process':
      return { Type: 'process', Machine: 'furnace', Item: 'iron_ingot', Count: 1 };
    case 'use_item':
      return { Type: 'use_item', Item: 'repair_kit', Count: 1 };
    case 'use_block':
      return { Type: 'use_block', Block: 'crafting_table', Count: 1 };
    case 'bind_ship_part':
      return { Type: 'bind_ship_part', Count: 1 };
    case 'create_waypoint':
      return { Type: 'create_waypoint', Label: 'New Waypoint' };
    case 'have_item':
      return { Type: 'have_item', Item: 'iron_plate', Count: 1 };
    case 'equip':
      return { Type: 'equip', Item: 'spacesuit_helmet', Slot: 'helmet' };
    case 'open_ui':
      return { Type: 'open_ui', Window: 'inventory' };
    case 'select_hotbar':
      return { Type: 'select_hotbar', Item: 'mining_drill' };
    case 'toggle':
      return { Type: 'toggle', What: 'flashlight', State: true };
    case 'pilot':
      return { Type: 'pilot', Flight: true };
    case 'ship_camera':
      return { Type: 'ship_camera' };
    case 'enter_gravity':
      return { Type: 'enter_gravity' };
    case 'all_of':
      return { Type: 'all_of', Tasks: [{ Type: 'press', Action: 'use' }] };
    case 'any_of':
      return { Type: 'any_of', Tasks: [{ Type: 'press', Action: 'use' }] };
    default:
      return { Type: 'press', Action: 'use' };
  }
}

export class TutorialsPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private cb: ModHubCallbacks;

  private selectedTutorialId: string | null = null;
  private selectedChapterIndex = 0;
  private selectedStepIndex: number | null = 0; // null = chapter selected, number = step selected

  private unsub: (() => void) | null = null;
  private mounted = false;
  private lastSavedTutorials: Map<string, TutorialJSON> = new Map();

  constructor(container: HTMLElement, store: StudioStore, cb: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.cb = cb;
  }

  mount(container?: HTMLElement): void {
    if (container) {
      this.container = container;
    }
    this.ensureInitialData();

    if (!this.mounted) {
      this.unsub = this.store.subscribe((kind, detail) => {
        if (kind === 'workspace') {
          this.lastSavedTutorials.clear();
          this.ensureInitialData();
        }
        if (kind === 'tutorial' || kind === 'workspace') {
          this.resyncSavedTutorials();
          if (detail?.entityId && this.store.entities.tutorials.has(detail.entityId)) {
            this.selectedTutorialId = detail.entityId;
          }
          this.render();
        }
      });
      this.mounted = true;
    }
    this.render();
  }

  unmount(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    this.container.innerHTML = '';
    this.mounted = false;
  }

  destroy(): void {
    this.unmount();
  }

  ensureInitialData(): void {
    if (this.store.entities.tutorials.size === 0) {
      const defaultTut: TutorialJSON = {
        Id: 'basics',
        Name: 'Basic Flight & Survival',
        Description: 'Learn basic controls, crafting, and piloting in zero-g.',
        GameModes: ['survival', 'explorer'],
        Order: 1,
        Chapters: [
          {
            Id: 'ch_intro',
            Title: 'Introduction',
            Steps: [
              {
                Id: 'step_welcome',
                Title: 'Welcome to Spacebox',
                Text: 'Press {key:use} to interact with objects and {key:jump} to jump in zero-g.',
                Hint: 'Controls can be remapped in settings.',
                Skippable: true,
                Delay: 1.0,
                ReadSeconds: 3.0,
                CompleteSound: 'Sounds/UI/quest_complete.ogg',
                Reward: [{ Item: 'scrap_metal', Count: 5 }],
                Tasks: [{ Type: 'press', Action: 'use' }],
              },
            ],
          },
        ],
      };
      this.store.entities.tutorials.set('basics', defaultTut);
    }

    if (!this.selectedTutorialId || !this.store.entities.tutorials.has(this.selectedTutorialId)) {
      this.selectedTutorialId = Array.from(this.store.entities.tutorials.keys())[0] ?? null;
    }

    const tut = this.selectedTutorialId ? this.store.entities.tutorials.get(this.selectedTutorialId) : null;
    if (tut) {
      if (!Array.isArray(tut.Chapters)) {
        tut.Chapters = [];
      }
      if (this.selectedChapterIndex >= tut.Chapters.length) {
        this.selectedChapterIndex = Math.max(0, tut.Chapters.length - 1);
      }
      const ch = tut.Chapters[this.selectedChapterIndex];
      if (ch) {
        if (!Array.isArray(ch.Steps)) ch.Steps = [];
        if (this.selectedStepIndex !== null && this.selectedStepIndex >= ch.Steps.length) {
          this.selectedStepIndex = ch.Steps.length > 0 ? ch.Steps.length - 1 : null;
        }
      }
    }

    for (const [id, t] of this.store.entities.tutorials) {
      if (!this.lastSavedTutorials.has(id)) {
        this.lastSavedTutorials.set(id, JSON.parse(JSON.stringify(t)));
      }
    }
    this.store.seedMissingEntityBaselines();
  }

  private resyncSavedTutorials(): void {
    const liveKeys = new Set(this.store.entities.tutorials.keys());
    for (const k of Array.from(this.lastSavedTutorials.keys())) {
      if (!liveKeys.has(k)) this.lastSavedTutorials.delete(k);
    }
    for (const [id, t] of this.store.entities.tutorials) {
      this.lastSavedTutorials.set(id, JSON.parse(JSON.stringify(t)));
    }
  }

  render(): void {
    this.ensureInitialData();
    const tutorialsMap = this.store.entities.tutorials;
    const allTutorialIds = Array.from(tutorialsMap.keys());
    const currentTutorial = this.selectedTutorialId ? tutorialsMap.get(this.selectedTutorialId) ?? null : null;

    const currentChapter = currentTutorial?.Chapters ? currentTutorial.Chapters[this.selectedChapterIndex] ?? null : null;
    const currentStep =
      currentChapter && this.selectedStepIndex !== null && currentChapter.Steps
        ? currentChapter.Steps[this.selectedStepIndex] ?? null
        : null;

    this.container.innerHTML = `
      <div class="tutorials-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);">
        <!-- Topbar Navigation -->
        <div class="tut-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="font-size:11px;font-weight:700;color:var(--text);text-transform:uppercase;letter-spacing:0.05em;">Tutorials Editor</span>
            <select id="tut-select" style="padding:3px 8px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-weight:600;">
              ${allTutorialIds
                .map((id) => `<option value="${escapeHtml(id)}" ${id === this.selectedTutorialId ? 'selected' : ''}>${escapeHtml(id)}</option>`)
                .join('')}
            </select>
            <button type="button" id="tut-new-tutorial-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-weight:600;font-size:11px;cursor:pointer;">+ New Tutorial</button>
            <button type="button" id="tut-dup-btn" title="Duplicate Tutorial" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">Duplicate</button>
            <button type="button" id="tut-delete-btn" class="btn-danger" title="Delete Tutorial" style="padding:3px 8px;font-size:11px;">Delete</button>
          </div>
          <div style="display:flex;gap:4px;">
            <button type="button" id="tut-raw-json-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">{ } Raw JSON</button>
          </div>
        </div>

        <!-- 2-Column Stage Layout -->
        <div class="tut-stage" style="flex:1;overflow:hidden;display:flex;">
          <!-- Left Column: Tree Hierarchy (Tutorial -> Chapters -> Steps) -->
          <div class="tut-tree-container dcc-pane" style="width:320px;border-right:1px solid var(--line);display:flex;flex-direction:column;background:var(--panel);overflow-y:auto;">
            ${this.renderTree(currentTutorial)}
          </div>

          <!-- Right Column: Inspector (Chapter or Step + Tasks) -->
          <div class="tut-inspector-container dcc-pane" style="flex:1;overflow-y:auto;background:var(--panel);display:flex;flex-direction:column;">
            ${this.renderInspector(currentTutorial, currentChapter, currentStep)}
          </div>
        </div>
      </div>
    `;

    this.bindEvents(currentTutorial, currentChapter, currentStep);
    installFieldTooltips(
      this.container,
      () => this.store.fieldSchema,
      currentStep ? 'TutorialStepJSON' : currentChapter ? 'TutorialChapterJSON' : 'TutorialJSON',
    );
  }

  private renderTree(tut: TutorialJSON | null): string {
    if (!tut) {
      return `<div style="padding:20px;text-align:center;color:var(--dim);">No tutorial selected</div>`;
    }

    const chapters = tut.Chapters ?? [];

    return `
      <!-- Tutorial Meta Summary -->
      <div style="padding:8px 10px;border-bottom:1px solid var(--line);background:var(--panel2);">
        <div style="font-size:12px;font-weight:700;color:var(--text);">${escapeHtml(tut.Name || tut.Id)}</div>
        <div style="font-size:10px;color:var(--dim);margin-top:2px;font-family:var(--mono);">ID: <code>${escapeHtml(tut.Id)}</code>, Order: ${escapeHtml(tut.Order ?? 1)}</div>
        <div style="font-size:10px;color:var(--dim);margin-top:2px;">Modes: ${escapeHtml((tut.GameModes ?? ['all']).join(', '))}</div>
      </div>

      <!-- Chapters List -->
      <div class="dcc-pane-hdr">
        <span>Chapters (${escapeHtml(chapters.length)})</span>
        <button type="button" id="tut-add-chapter-btn" style="padding:1px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;font-weight:600;cursor:pointer;">+ Chapter</button>
      </div>

      <div class="tut-tree-body" style="padding:4px;display:flex;flex-direction:column;gap:4px;">
        ${
          chapters.length === 0
            ? `<div style="padding:16px;text-align:center;color:var(--dim);font-size:11px;">No chapters defined. Click "+ Chapter" to create one.</div>`
            : chapters
                .map((ch, chIdx) => {
                  const isChSelected = chIdx === this.selectedChapterIndex && this.selectedStepIndex === null;
                  const isFirstCh = chIdx === 0;
                  const isLastCh = chIdx === chapters.length - 1;
                  const steps = ch.Steps ?? [];

                  return `
                    <div class="tut-chapter-node" data-chindex="${chIdx}" style="background:var(--bg);border:1px solid ${isChSelected ? 'var(--accent)' : 'var(--line)'};border-radius:2px;overflow:hidden;">
                      <div class="tut-ch-header" data-chindex="${chIdx}" style="padding:5px 8px;background:${isChSelected ? 'var(--sel)' : 'var(--panel2)'};display:flex;align-items:center;justify-content:space-between;cursor:pointer;">
                        <div style="flex:1;overflow:hidden;margin-right:6px;">
                          <div style="font-size:11px;font-weight:700;color:var(--accent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                            ${chIdx + 1}. ${escapeHtml(ch.Title || ch.Id)}
                          </div>
                          <div style="font-size:10px;color:var(--dim);">${escapeHtml(steps.length)} steps ${ch.Optional ? 'Optional' : ''}</div>
                        </div>
                        <div style="display:flex;gap:2px;" data-stop-click>
                          <button type="button" class="tut-ch-move-up" title="Move chapter up" data-chindex="${chIdx}" ${isFirstCh ? 'disabled' : ''} style="padding:1px 4px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:${isFirstCh ? 'not-allowed' : 'pointer'};opacity:${isFirstCh ? 0.3 : 1};font-size:9px;">▲</button>
                          <button type="button" class="tut-ch-move-down" title="Move chapter down" data-chindex="${chIdx}" ${isLastCh ? 'disabled' : ''} style="padding:1px 4px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:${isLastCh ? 'not-allowed' : 'pointer'};opacity:${isLastCh ? 0.3 : 1};font-size:9px;">▼</button>
                          <button type="button" class="tut-ch-dup" data-chindex="${chIdx}" title="Duplicate Chapter" style="padding:1px 4px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:9px;">Copy</button>
                          <button type="button" class="tut-ch-del btn-danger" data-chindex="${chIdx}" title="Delete Chapter" style="padding:1px 4px;font-size:9px;">✕</button>
                        </div>
                      </div>

                      <!-- Steps inside this Chapter -->
                      <div class="tut-steps-sublist" style="padding:4px;display:flex;flex-direction:column;gap:2px;background:var(--bg);">
                        ${steps
                          .map((step, stIdx) => {
                            const isStepSelected = chIdx === this.selectedChapterIndex && stIdx === this.selectedStepIndex;
                            const isFirstStep = stIdx === 0;
                            const isLastStep = stIdx === steps.length - 1;
                            const taskCount = step.Tasks ? step.Tasks.length : 0;
                            return `
                              <div class="tut-step-node ${isStepSelected ? 'active' : ''}" data-chindex="${chIdx}" data-stepindex="${stIdx}" style="padding:4px 8px;background:${isStepSelected ? 'var(--sel)' : 'var(--panel)'};border:1px solid ${isStepSelected ? 'var(--accent)' : 'var(--line)'};border-radius:2px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;">
                                <div style="flex:1;overflow:hidden;margin-right:4px;">
                                  <div style="font-size:11px;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                    ${stIdx + 1}. ${escapeHtml(step.Title || step.Id)}
                                  </div>
                                  <div style="font-size:9px;color:var(--dim);">${taskCount} tasks</div>
                                </div>
                                <div style="display:flex;gap:2px;" data-stop-click>
                                  <button type="button" class="tut-step-move-up" title="Move step up" data-chindex="${chIdx}" data-stepindex="${stIdx}" ${isFirstStep ? 'disabled' : ''} style="padding:1px 4px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:${isFirstStep ? 'not-allowed' : 'pointer'};opacity:${isFirstStep ? 0.3 : 1};font-size:9px;">▲</button>
                                  <button type="button" class="tut-step-move-down" title="Move step down" data-chindex="${chIdx}" data-stepindex="${stIdx}" ${isLastStep ? 'disabled' : ''} style="padding:1px 4px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:${isLastStep ? 'not-allowed' : 'pointer'};opacity:${isLastStep ? 0.3 : 1};font-size:9px;">▼</button>
                                  <button type="button" class="tut-step-dup" data-chindex="${chIdx}" data-stepindex="${stIdx}" title="Duplicate Step" style="padding:1px 4px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:9px;">Copy</button>
                                  <button type="button" class="tut-step-del btn-danger" data-chindex="${chIdx}" data-stepindex="${stIdx}" title="Delete Step" style="padding:1px 4px;font-size:9px;">✕</button>
                                </div>
                              </div>
                            `;
                          })
                          .join('')}
                        <button type="button" class="tut-add-step-btn" data-chindex="${chIdx}" style="padding:3px 6px;background:var(--panel2);border:1px dashed var(--line2);border-radius:2px;color:var(--dim);font-size:10px;cursor:pointer;text-align:center;">
                          + Add Step
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    `;
  }

  private renderInspector(
    tut: TutorialJSON | null,
    chapter: TutorialChapterJSON | null,
    step: TutorialStepJSON | null
  ): string {
    if (!tut) {
      return `<div style="padding:32px;text-align:center;color:var(--dim);">No tutorial selected.</div>`;
    }

    // The tutorial's own settings come first in every view: they used to show only for a tutorial with no chapters.
    const general = `
        <!-- Tutorial Properties Inspector -->
        <div class="dcc-pane-hdr"><span>Tutorial Configuration</span></div>
        <div class="dcc-sec">
          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>General Settings</span></div>
          <div class="dcc-sec-body">
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Tutorial ID</label>
              <div class="dcc-prop-val"><input type="text" id="tut-id-in" value="${escapeHtml(tut.Id)}" /></div>
            </div>
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Display Name</label>
              <div class="dcc-prop-val"><input type="text" id="tut-name-in" value="${escapeHtml(tut.Name)}" /></div>
            </div>
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Description</label>
              <div class="dcc-prop-val"><textarea id="tut-desc-in" rows="2">${escapeHtml(tut.Description || '')}</textarea></div>
            </div>
          </div>
        </div>
      `;
    if (!chapter) return general;

    if (!step) {
      // Chapter Inspector
      const chReward = chapter.Reward && chapter.Reward.length > 0 ? chapter.Reward[0] : null;
      return general + `
        <div class="dcc-pane-hdr"><span>Chapter Inspector: ${escapeHtml(chapter.Title || chapter.Id)}</span></div>
        <div class="dcc-sec">
          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Chapter Properties</span></div>
          <div class="dcc-sec-body">
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Optional Chapter</label>
              <div class="dcc-prop-val"><input type="checkbox" id="tut-ch-optional-cb" ${chapter.Optional ? 'checked' : ''} /></div>
            </div>
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Chapter ID</label>
              <div class="dcc-prop-val"><input type="text" id="tut-ch-id-in" value="${escapeHtml(chapter.Id)}" /></div>
            </div>
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Chapter Title</label>
              <div class="dcc-prop-val"><input type="text" id="tut-ch-title-in" value="${escapeHtml(chapter.Title)}" /></div>
            </div>
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Icon</label>
              <div class="dcc-prop-val"><input type="text" id="tut-ch-icon-in" value="${escapeHtml(chapter.Icon || '')}" placeholder="e.g. flight_icon" /></div>
            </div>
            <div class="dcc-prop-row">
              <label class="dcc-prop-label">Completion Reward</label>
              <div class="dcc-prop-val" style="display:flex;gap:4px;">
                <input type="text" id="tut-ch-reward-item-in" value="${escapeHtml(chReward?.Item || '')}" placeholder="Reward Item ID" style="flex:1;" />
                <input type="number" id="tut-ch-reward-count-in" min="1" max="255" value="${escapeHtml(chReward?.Count || 1)}" style="width:65px;" />
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // Step Inspector + Live Token Preview + Complete 26-Task-Type Inspector
    const stepReward = step.Reward && step.Reward.length > 0 ? step.Reward[0] : null;

    // Build Live Token Preview
    const keyMap: Record<string, string> = {
      use: 'E',
      jump: 'Space',
      forward: 'W',
      backward: 'S',
      left: 'A',
      right: 'D',
      inventory: 'Tab',
      flashlight: 'F',
      flight: 'F',
    };
    const previewText = substituteTutorialTokens(
      step.Text || '',
      keyMap,
      (id) => this.store.entities.items.get(id)?.Name || id,
      (id) => this.store.workspace.projects.find((p) => p.meta.blockId === id)?.meta.name || id,
      (target) => target || 'Objective'
    );
    const previewHint = step.Hint
      ? substituteTutorialTokens(
          step.Hint,
          keyMap,
          (id) => this.store.entities.items.get(id)?.Name || id,
          (id) => this.store.workspace.projects.find((p) => p.meta.blockId === id)?.meta.name || id,
          (target) => target || 'Objective'
        )
      : '';

    return general + `
      <div class="dcc-pane-hdr"><span>Step Inspector: ${escapeHtml(step.Title || step.Id)}</span></div>
      <!-- Step Metadata & Details -->
      <div class="dcc-sec">
        <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Step Attributes</span></div>
        <div class="dcc-sec-body">
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Skippable</label>
            <div class="dcc-prop-val"><input type="checkbox" id="tut-step-skippable-cb" ${step.Skippable ? 'checked' : ''} /></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Step ID</label>
            <div class="dcc-prop-val"><input type="text" id="tut-step-id-in" value="${escapeHtml(step.Id)}" style="font-family:var(--mono);" /></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Step Title</label>
            <div class="dcc-prop-val"><input type="text" id="tut-step-title-in" value="${escapeHtml(step.Title)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Icon</label>
            <div class="dcc-prop-val"><input type="text" id="tut-step-icon-in" value="${escapeHtml(step.Icon || '')}" placeholder="e.g. pilot_icon" /></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Step Text</label>
            <div class="dcc-prop-val"><textarea id="tut-step-text-in" rows="2">${escapeHtml(step.Text || '')}</textarea></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Hint Text</label>
            <div class="dcc-prop-val"><textarea id="tut-step-hint-in" rows="2">${escapeHtml(step.Hint || '')}</textarea></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Delay (Sec)</label>
            <div class="dcc-prop-val"><input type="number" id="tut-step-delay-in" step="0.5" min="0" value="${escapeHtml(step.Delay ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Read Seconds</label>
            <div class="dcc-prop-val"><input type="number" id="tut-step-read-sec-in" step="0.5" min="0" value="${escapeHtml(step.ReadSeconds ?? 0)}" /></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Complete Sound</label>
            <div class="dcc-prop-val"><input type="text" id="tut-step-sound-in" value="${escapeHtml(step.CompleteSound || '')}" placeholder="e.g. Sounds/UI/quest_complete.ogg" /></div>
          </div>
          <div class="dcc-prop-row">
            <label class="dcc-prop-label">Reward Item & Count</label>
            <div class="dcc-prop-val" style="display:flex;gap:4px;">
              <input type="text" id="tut-step-reward-item-in" value="${escapeHtml(stepReward?.Item || '')}" placeholder="Item ID" style="flex:1;" />
              <input type="number" id="tut-step-reward-count-in" min="1" max="255" value="${escapeHtml(stepReward?.Count || 1)}" style="width:55px;" />
              <button type="button" id="tut-step-reward-pick" style="padding:2px 6px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:10px;">Pick</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Live Token Substitution Preview Box -->
      <div class="dcc-sec">
        <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Live Formatted Token Preview</span></div>
        <div id="tut-token-preview-box" class="tut-token-preview dcc-sec-body" style="padding:8px;">
          <div style="font-size:12px;color:var(--text);line-height:1.4;">${previewText ? escapeHtml(previewText) : '<span style="color:var(--dim);">(No text)</span>'}</div>
          ${previewHint ? `<div style="font-size:11px;color:var(--dim);margin-top:4px;border-top:1px dashed var(--line2);padding-top:4px;">Hint: ${escapeHtml(previewHint)}</div>` : ''}
        </div>
      </div>

      <!-- Step Tasks Inspector (ALL 26 Task Types) -->
      <div class="dcc-sec">
        <div class="dcc-sec-hdr">
          <span class="chev">▾</span>
          <span>Step Tasks (${escapeHtml(step.Tasks?.length ?? 0)})</span>
          <div style="margin-left:auto;display:flex;gap:4px;align-items:center;" data-stop-click>
            <select id="tut-add-task-dropdown" style="padding:1px 6px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:10px;">
              ${ALL_26_TASK_TYPES.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}
            </select>
            <button type="button" id="tut-add-task-btn" style="padding:1px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-weight:600;font-size:10px;cursor:pointer;">+ Add Task</button>
          </div>
        </div>
        <div class="dcc-sec-body" style="padding:6px 8px;">
          ${
            !step.Tasks || step.Tasks.length === 0
              ? `<div style="padding:16px;text-align:center;color:var(--dim);font-size:11px;">No tasks defined for this step. Select a type and click "+ Add Task".</div>`
              : `
                <div style="display:flex;flex-direction:column;gap:6px;">
                  ${step.Tasks.map((task, tIdx) => this.renderTaskCard(task, tIdx)).join('')}
                </div>
              `
          }
        </div>
      </div>
    `;
  }

  private renderTaskCard(task: TutorialTaskJSON, tIdx: number): string {
    const type = task.Type;

    return `
      <div class="tut-task-card" data-tindex="${tIdx}" style="background:var(--bg);border:1px solid var(--line);border-radius:2px;padding:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;border-bottom:1px solid var(--line);padding-bottom:6px;">
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="font-size:10px;color:var(--dim);font-family:var(--mono);font-weight:bold;">#${tIdx + 1}</span>
            <span style="background:var(--panel2);padding:1px 6px;border-radius:2px;font-size:11px;font-weight:700;color:var(--accent);border:1px solid var(--line2);font-family:var(--mono);">${escapeHtml(String(type))}</span>
            <input type="text" class="tut-task-label-in" data-tindex="${tIdx}" placeholder="Custom Label (optional)" value="${escapeHtml(task.Label || '')}" style="width:170px;padding:2px 6px;background:var(--panel);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;" />
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <label style="display:flex;align-items:center;gap:4px;font-size:10px;color:var(--dim);cursor:pointer;">
              <input type="checkbox" class="tut-task-optional-cb" data-tindex="${tIdx}" ${task.Optional ? 'checked' : ''} />
              <span>Optional</span>
            </label>
            <button type="button" class="tut-task-remove-btn btn-danger" data-tindex="${tIdx}" title="Remove Task" style="padding:1px 5px;font-size:10px;">✕</button>
          </div>
        </div>

        <!-- Task-Specific Inputs for all 26 types -->
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          ${this.renderTaskTypeInputs(task, tIdx)}
        </div>
      </div>
    `;
  }

  private renderTaskTypeInputs(task: TutorialTaskJSON, tIdx: number): string {
    const t = task as Record<string, unknown>;

    switch (task.Type) {
      case 'press':
      case 'hold':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Action/Key:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Action" value="${escapeHtml(String(t.Action || 'use'))}" style="width:100px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
          ${
            task.Type === 'hold'
              ? `
            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:11px;color:#94a3b8;">Seconds:</label>
              <input type="number" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Seconds" min="0.1" step="0.5" value="${Number(t.Seconds ?? 2)}" style="width:70px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
            </div>
          `
              : ''
          }
        `;

      case 'wait':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Wait Seconds:</label>
            <input type="number" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Seconds" min="0.1" step="0.5" value="${Number(t.Seconds ?? 3)}" style="width:80px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
        `;

      case 'look':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Degrees:</label>
            <input type="number" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Degrees" value="${Number(t.Degrees ?? 90)}" style="width:70px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
        `;

      case 'move':
      case 'ship_travel':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Distance (meters):</label>
            <input type="number" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Distance" min="1" value="${Number(t.Distance ?? 10)}" style="width:80px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
        `;

      case 'stat':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Stat:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Stat" value="${escapeHtml(String(t.Stat || 'health'))}" style="width:100px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Delta/Value:</label>
            <input type="number" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Delta" value="${Number(t.Delta ?? 10)}" style="width:70px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
        `;

      case 'place_block':
      case 'destroy_block':
      case 'use_block':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Block ID:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Block" value="${escapeHtml(String(t.Block || 'hull_iron'))}" style="width:120px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
            <button type="button" class="tut-tprop-pick-btn" data-tindex="${tIdx}" data-prop="Block" data-kind="block" style="padding:4px 8px;background:#3b82f6;border:none;border-radius:4px;color:#fff;font-size:10px;cursor:pointer;">Pick</button>
          </div>
          ${
            task.Type !== 'use_block'
              ? `
            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:11px;color:#94a3b8;">Count:</label>
              <input type="number" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Count" min="1" value="${Number(t.Count ?? 1)}" style="width:60px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
            </div>
          `
              : ''
          }
        `;

      case 'pickup':
      case 'craft':
      case 'use_item':
      case 'have_item':
      case 'select_hotbar':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Item ID:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Item" value="${escapeHtml(String(t.Item || 'iron_plate'))}" style="width:120px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
            <button type="button" class="tut-tprop-pick-btn" data-tindex="${tIdx}" data-prop="Item" data-kind="item" style="padding:4px 8px;background:#3b82f6;border:none;border-radius:4px;color:#fff;font-size:10px;cursor:pointer;">Pick</button>
          </div>
          ${
            task.Type !== 'select_hotbar' && task.Type !== 'use_item'
              ? `
            <div style="display:flex;align-items:center;gap:6px;">
              <label style="font-size:11px;color:#94a3b8;">Count:</label>
              <input type="number" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Count" min="1" value="${Number(t.Count ?? 1)}" style="width:60px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
            </div>
          `
              : ''
          }
        `;

      case 'process':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Machine:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Machine" value="${escapeHtml(String(t.Machine || 'furnace'))}" style="width:100px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Product:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Item" value="${escapeHtml(String(t.Item || 'iron_ingot'))}" style="width:100px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Count:</label>
            <input type="number" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Count" min="1" value="${Number(t.Count ?? 1)}" style="width:60px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
        `;

      case 'equip':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Item:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Item" value="${escapeHtml(String(t.Item || 'spacesuit_helmet'))}" style="width:110px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Slot:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Slot" value="${escapeHtml(String(t.Slot || 'helmet'))}" style="width:90px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
        `;

      case 'open_ui':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">Window:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="Window" value="${escapeHtml(String(t.Window || 'inventory'))}" style="width:120px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
        `;

      case 'toggle':
        return `
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">What:</label>
            <input type="text" class="tut-tprop-in" data-tindex="${tIdx}" data-prop="What" value="${escapeHtml(String(t.What || 'flashlight'))}" style="width:100px;padding:4px 6px;background:#1e293b;border:1px solid #475569;border-radius:4px;color:#fff;font-size:11px;" />
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <label style="font-size:11px;color:#94a3b8;">State:</label>
            <input type="checkbox" class="tut-tprop-cb" data-tindex="${tIdx}" data-prop="State" ${t.State ? 'checked' : ''} />
          </div>
        `;

      case 'bind_ship_part':
      case 'create_waypoint':
      case 'pilot':
      case 'ship_camera':
      case 'enter_gravity':
        return `
          <span style="font-size:11px;color:#64748b;font-style:italic;">Standard engine parameters apply for this objective.</span>
        `;

      case 'all_of':
      case 'any_of':
        return `
          <span style="font-size:11px;color:#60a5fa;">Compound subtasks evaluated simultaneously by engine.</span>
        `;

      default:
        return `<span style="font-size:11px;color:#64748b;">No extra parameters.</span>`;
    }
  }

  /** List actions for the ribbon and the command search: they act on the tutorial tracks, like the buttons above the list. */
  entryActions(): Required<Pick<EntryActions, 'new' | 'duplicate' | 'delete'>> {
    const selected = () => (this.selectedTutorialId ? this.store.entities.tutorials.get(this.selectedTutorialId) : undefined);
    return {
      new: {
        enabled: () => true,
        run: () => {
          let base = 'new_tutorial';
          let c = 1;
          while (this.store.entities.tutorials.has(`${base}_${c}`)) {
            c++;
          }
          const newId = `${base}_${c}`;
          const newTut: TutorialJSON = {
            Id: newId,
            Name: 'New Tutorial Track',
            Description: 'Custom player progression tutorial',
            GameModes: ['survival'],
            Order: this.store.entities.tutorials.size + 1,
            Chapters: [
              {
                Id: 'ch_1',
                Title: 'Chapter 1: Getting Started',
                Steps: [
                  {
                    Id: 'step_1',
                    Title: 'First Objective',
                    Text: 'Press {key:use} to begin your journey.',
                    Tasks: [{ Type: 'press', Action: 'use' }],
                  },
                ],
              },
            ],
          };
          this.store.entities.tutorials.set(newId, newTut);
          this.selectedTutorialId = newId;
          this.selectedChapterIndex = 0;
          this.selectedStepIndex = 0;
          this.saveTutorialChanges(newId, 'Create Tutorial Track');
          this.render();
        },
      },
      duplicate: {
        enabled: () => Boolean(selected()),
        run: () => {
          const tut = selected();
          if (!tut || !this.selectedTutorialId) return;
          const cloneId = freeId(`${this.selectedTutorialId}_copy`, (k) => this.store.entities.tutorials.has(k));
          const cloneTut: TutorialJSON = JSON.parse(JSON.stringify(tut));
          cloneTut.Id = cloneId;
          cloneTut.Name = `${cloneTut.Name} (Copy)`;
          this.store.entities.tutorials.set(cloneId, cloneTut);
          this.selectedTutorialId = cloneId;
          this.selectedChapterIndex = 0;
          this.selectedStepIndex = 0;
          this.saveTutorialChanges(cloneId, 'Duplicate Tutorial Track');
          this.render();
        },
      },
      delete: {
        enabled: () => Boolean(selected()),
        run: () => {
          const tut = selected();
          if (!tut || !this.selectedTutorialId) return;
          const id = this.selectedTutorialId;
          this.store.entities.tutorials.delete(id);
          const remaining = Array.from(this.store.entities.tutorials.keys());
          this.selectedTutorialId = remaining[0] ?? null;
          this.selectedChapterIndex = 0;
          this.selectedStepIndex = 0;

          const filePath = `Tutorials/${id}.json`;
          this.store.pushEntityChange({
            kind: 'tutorial',
            entityId: id,
            filePath,
            description: `Delete Tutorial Track ${id}`,
            before: tut,
            after: null,
          });
          this.store.markDirty(filePath, 'tutorial');
          this.store.notify('tutorial', { entityId: id, filePath, action: 'delete' });
          this.render();
        },
      },
    };
  }

  private bindEvents(
    tut: TutorialJSON | null,
    chapter: TutorialChapterJSON | null,
    step: TutorialStepJSON | null
  ): void {
    bindStopClick(this.container);
    linkPropLabels(this.container);
    // Raw JSON
    this.container.querySelector('#tut-raw-json-btn')?.addEventListener('click', () => {
      this.openRawJson();
    });

    // Tutorial selector
    const tutSelect = this.container.querySelector('#tut-select') as HTMLSelectElement | null;
    tutSelect?.addEventListener('change', () => {
      this.selectedTutorialId = tutSelect.value;
      this.selectedChapterIndex = 0;
      this.selectedStepIndex = 0;
      this.render();
    });

    const entry = this.entryActions();
    this.container.querySelector('#tut-new-tutorial-btn')?.addEventListener('click', () => entry.new.run());

    // Rename Tutorial (the Id field had no handler, so typing a new id did nothing)
    const tutIdIn = this.container.querySelector('#tut-id-in') as HTMLInputElement | null;
    tutIdIn?.addEventListener('change', () => {
      if (!tut || !this.selectedTutorialId) return;
      const oldId = this.selectedTutorialId;
      const newId = tutIdIn.value.trim();
      if (newId === oldId) return;
      const problem = !newId ? 'A tutorial needs an id' : this.store.entities.tutorials.has(newId) ? `Another tutorial already uses the id "${newId}"` : null;
      if (problem) {
        this.cb.onError(problem);
        tutIdIn.value = oldId;
        return;
      }
      const before = JSON.parse(JSON.stringify(tut)) as TutorialJSON;
      tut.Id = newId;
      this.store.entities.tutorials.delete(oldId);
      this.store.entities.tutorials.set(newId, tut);
      this.lastSavedTutorials.delete(oldId);
      this.lastSavedTutorials.set(newId, JSON.parse(JSON.stringify(tut)) as TutorialJSON);
      this.selectedTutorialId = newId;
      this.store.pushEntityChange({
        kind: 'tutorial',
        entityId: newId,
        previousEntityId: oldId,
        filePath: `Tutorials/${newId}.json`,
        previousFilePath: `Tutorials/${oldId}.json`,
        description: `Rename Tutorial ${oldId} to ${newId}`,
        before,
        after: JSON.parse(JSON.stringify(tut)) as TutorialJSON,
      });
      this.render();
    });

    // Tutorial name and description
    const tutNameIn = this.container.querySelector('#tut-name-in') as HTMLInputElement | null;
    tutNameIn?.addEventListener('change', () => {
      if (!tut || tutNameIn.value === tut.Name) return;
      tut.Name = tutNameIn.value;
      this.saveTutorialChanges(tut.Id, 'Rename Tutorial');
      this.render();
    });
    const tutDescIn = this.container.querySelector('#tut-desc-in') as HTMLTextAreaElement | null;
    tutDescIn?.addEventListener('change', () => {
      if (!tut || tutDescIn.value === (tut.Description ?? '')) return;
      tut.Description = tutDescIn.value;
      this.saveTutorialChanges(tut.Id, 'Edit Tutorial Description');
    });

    this.container.querySelector('#tut-dup-btn')?.addEventListener('click', () => entry.duplicate.run());

    this.container.querySelector('#tut-delete-btn')?.addEventListener('click', () => entry.delete.run());

    if (!tut) return;

    // Add Chapter
    this.container.querySelector('#tut-add-chapter-btn')?.addEventListener('click', () => {
      const chIdx = (tut.Chapters ?? []).length + 1;
      const newChapter: TutorialChapterJSON = {
        Id: freeId(`chapter_${chIdx}`, (k) => (tut.Chapters ?? []).some((c) => c.Id === k)),
        Title: `Chapter ${chIdx}`,
        Steps: [
          {
            Id: freeId(`step_ch${chIdx}_1`, stepIdTaken(tut)),
            Title: 'Objective 1',
            Text: 'Look around using your mouse or press {key:use}.',
            Tasks: [{ Type: 'press', Action: 'use' }],
          },
        ],
      };
      if (!tut.Chapters) tut.Chapters = [];
      tut.Chapters.push(newChapter);
      this.selectedChapterIndex = tut.Chapters.length - 1;
      this.selectedStepIndex = 0;
      this.saveTutorialChanges(tut.Id, 'Add Chapter');
      this.render();
    });

    // Chapter header clicks
    this.container.querySelectorAll<HTMLElement>('.tut-ch-header').forEach((el) => {
      el.addEventListener('click', () => {
        const chIdx = Number(el.dataset.chindex);
        if (!isNaN(chIdx)) {
          this.selectedChapterIndex = chIdx;
          this.selectedStepIndex = null; // select chapter
          this.render();
        }
      });
    });

    // Step node clicks
    this.container.querySelectorAll<HTMLElement>('.tut-step-node').forEach((el) => {
      el.addEventListener('click', () => {
        const chIdx = Number(el.dataset.chindex);
        const stIdx = Number(el.dataset.stepindex);
        if (!isNaN(chIdx) && !isNaN(stIdx)) {
          this.selectedChapterIndex = chIdx;
          this.selectedStepIndex = stIdx;
          this.render();
        }
      });
    });

    // Move Chapter Up
    this.container.querySelectorAll<HTMLElement>('.tut-ch-move-up').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        if (chIdx > 0 && tut.Chapters) {
          const temp = tut.Chapters[chIdx]!;
          tut.Chapters[chIdx] = tut.Chapters[chIdx - 1]!;
          tut.Chapters[chIdx - 1] = temp;
          this.selectedChapterIndex = chIdx - 1;
          this.saveTutorialChanges(tut.Id, 'Move Chapter Up');
          this.render();
        }
      });
    });

    // Move Chapter Down
    this.container.querySelectorAll<HTMLElement>('.tut-ch-move-down').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        if (tut.Chapters && chIdx >= 0 && chIdx < tut.Chapters.length - 1) {
          const temp = tut.Chapters[chIdx]!;
          tut.Chapters[chIdx] = tut.Chapters[chIdx + 1]!;
          tut.Chapters[chIdx + 1] = temp;
          this.selectedChapterIndex = chIdx + 1;
          this.saveTutorialChanges(tut.Id, 'Move Chapter Down');
          this.render();
        }
      });
    });

    // Duplicate Chapter
    this.container.querySelectorAll<HTMLElement>('.tut-ch-dup').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        if (tut.Chapters && chIdx >= 0 && chIdx < tut.Chapters.length) {
          const src = tut.Chapters[chIdx]!;
          const clone: TutorialChapterJSON = JSON.parse(JSON.stringify(src));
          clone.Id = freeId(`${clone.Id}_copy`, (k) => tut.Chapters!.some((c) => c.Id === k));
          const taken = stepIdTaken(tut);
          const given = new Set<string>();
          for (const s of clone.Steps ?? []) {
            s.Id = freeId(`${s.Id}_copy`, (k) => taken(k) || given.has(k));
            given.add(s.Id);
          }
          clone.Title = `${clone.Title} (Copy)`;
          tut.Chapters.splice(chIdx + 1, 0, clone);
          this.selectedChapterIndex = chIdx + 1;
          this.selectedStepIndex = 0;
          this.saveTutorialChanges(tut.Id, 'Duplicate Chapter');
          this.render();
        }
      });
    });

    // Delete Chapter
    this.container.querySelectorAll<HTMLElement>('.tut-ch-del').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        if (tut.Chapters && chIdx >= 0 && chIdx < tut.Chapters.length) {
          tut.Chapters.splice(chIdx, 1);
          if (this.selectedChapterIndex >= tut.Chapters.length) {
            this.selectedChapterIndex = Math.max(0, tut.Chapters.length - 1);
          }
          this.selectedStepIndex = null;
          this.saveTutorialChanges(tut.Id, 'Delete Chapter');
          this.render();
        }
      });
    });

    // Add Step button
    this.container.querySelectorAll<HTMLElement>('.tut-add-step-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        if (tut.Chapters && tut.Chapters[chIdx]) {
          const ch = tut.Chapters[chIdx]!;
          if (!ch.Steps) ch.Steps = [];
          const sIdx = ch.Steps.length + 1;
          const newStep: TutorialStepJSON = {
            Id: freeId(`step_${ch.Id}_${sIdx}`, stepIdTaken(tut)),
            Title: `Step ${sIdx}`,
            Text: 'Press {key:use} to complete objective.',
            Tasks: [{ Type: 'press', Action: 'use' }],
          };
          ch.Steps.push(newStep);
          this.selectedChapterIndex = chIdx;
          this.selectedStepIndex = ch.Steps.length - 1;
          this.saveTutorialChanges(tut.Id, 'Add Step');
          this.render();
        }
      });
    });

    // Move Step Up
    this.container.querySelectorAll<HTMLElement>('.tut-step-move-up').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        const stIdx = Number(btn.dataset.stepindex);
        if (tut.Chapters && tut.Chapters[chIdx]?.Steps && stIdx > 0) {
          const steps = tut.Chapters[chIdx]!.Steps;
          const temp = steps[stIdx]!;
          steps[stIdx] = steps[stIdx - 1]!;
          steps[stIdx - 1] = temp;
          this.selectedChapterIndex = chIdx;
          this.selectedStepIndex = stIdx - 1;
          this.saveTutorialChanges(tut.Id, 'Move Step Up');
          this.render();
        }
      });
    });

    // Move Step Down
    this.container.querySelectorAll<HTMLElement>('.tut-step-move-down').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        const stIdx = Number(btn.dataset.stepindex);
        if (tut.Chapters && tut.Chapters[chIdx]?.Steps) {
          const steps = tut.Chapters[chIdx]!.Steps;
          if (stIdx >= 0 && stIdx < steps.length - 1) {
            const temp = steps[stIdx]!;
            steps[stIdx] = steps[stIdx + 1]!;
            steps[stIdx + 1] = temp;
            this.selectedChapterIndex = chIdx;
            this.selectedStepIndex = stIdx + 1;
            this.saveTutorialChanges(tut.Id, 'Move Step Down');
            this.render();
          }
        }
      });
    });

    // Duplicate Step
    this.container.querySelectorAll<HTMLElement>('.tut-step-dup').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        const stIdx = Number(btn.dataset.stepindex);
        if (tut.Chapters && tut.Chapters[chIdx]?.Steps) {
          const steps = tut.Chapters[chIdx]!.Steps;
          if (stIdx >= 0 && stIdx < steps.length) {
            const src = steps[stIdx]!;
            const clone: TutorialStepJSON = JSON.parse(JSON.stringify(src));
            clone.Id = freeId(`${clone.Id}_copy`, stepIdTaken(tut));
            clone.Title = `${clone.Title} (Copy)`;
            steps.splice(stIdx + 1, 0, clone);
            this.selectedChapterIndex = chIdx;
            this.selectedStepIndex = stIdx + 1;
            this.saveTutorialChanges(tut.Id, 'Duplicate Step');
            this.render();
          }
        }
      });
    });

    // Delete Step
    this.container.querySelectorAll<HTMLElement>('.tut-step-del').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const chIdx = Number(btn.dataset.chindex);
        const stIdx = Number(btn.dataset.stepindex);
        if (tut.Chapters && tut.Chapters[chIdx]?.Steps) {
          const steps = tut.Chapters[chIdx]!.Steps;
          if (stIdx >= 0 && stIdx < steps.length) {
            steps.splice(stIdx, 1);
            if (this.selectedStepIndex !== null && this.selectedStepIndex >= steps.length) {
              this.selectedStepIndex = steps.length > 0 ? steps.length - 1 : null;
            }
            this.saveTutorialChanges(tut.Id, 'Delete Step');
            this.render();
          }
        }
      });
    });

    // Chapter Property Changes
    if (chapter && this.selectedStepIndex === null) {
      const chIdIn = this.container.querySelector('#tut-ch-id-in') as HTMLInputElement | null;
      chIdIn?.addEventListener('change', () => {
        const val = chIdIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        if (val) {
          chapter.Id = val;
          this.saveTutorialChanges(tut.Id, 'Update Chapter ID');
          this.render();
        }
      });

      const chTitleIn = this.container.querySelector('#tut-ch-title-in') as HTMLInputElement | null;
      chTitleIn?.addEventListener('change', () => {
        chapter.Title = chTitleIn.value.trim();
        this.saveTutorialChanges(tut.Id, 'Update Chapter Title');
        this.render();
      });

      const chIconIn = this.container.querySelector('#tut-ch-icon-in') as HTMLInputElement | null;
      chIconIn?.addEventListener('change', () => {
        chapter.Icon = chIconIn.value.trim();
        this.saveTutorialChanges(tut.Id, 'Update Chapter Icon');
      });

      // Completion reward: the first Reward entry (more stay as they are). These fields had no handlers.
      const rewardItemIn = this.container.querySelector('#tut-ch-reward-item-in') as HTMLInputElement | null;
      const rewardCountIn = this.container.querySelector('#tut-ch-reward-count-in') as HTMLInputElement | null;
      const saveReward = () => {
        const item = rewardItemIn?.value.trim() ?? '';
        const count = Math.max(1, Math.min(255, Math.round(Number(rewardCountIn?.value) || 1)));
        const rest = (chapter.Reward ?? []).slice(1);
        if (item) chapter.Reward = [{ ...(chapter.Reward?.[0] ?? {}), Item: item, Count: count }, ...rest];
        else if (rest.length) chapter.Reward = rest;
        else delete chapter.Reward;
        if (rewardCountIn) rewardCountIn.value = String(count);
        this.saveTutorialChanges(tut.Id, 'Update Chapter Reward');
      };
      rewardItemIn?.addEventListener('change', saveReward);
      rewardCountIn?.addEventListener('change', saveReward);

      const chOptCb = this.container.querySelector('#tut-ch-optional-cb') as HTMLInputElement | null;
      chOptCb?.addEventListener('change', () => {
        chapter.Optional = chOptCb.checked;
        this.saveTutorialChanges(tut.Id, 'Toggle Chapter Optional');
        this.render();
      });
    }

    // Step Property Changes
    if (step) {
      const stepIdIn = this.container.querySelector('#tut-step-id-in') as HTMLInputElement | null;
      stepIdIn?.addEventListener('change', () => {
        const val = stepIdIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        if (val) {
          step.Id = val;
          this.saveTutorialChanges(tut.Id, 'Update Step ID');
          this.render();
        }
      });

      const stepTitleIn = this.container.querySelector('#tut-step-title-in') as HTMLInputElement | null;
      stepTitleIn?.addEventListener('change', () => {
        step.Title = stepTitleIn.value.trim();
        this.saveTutorialChanges(tut.Id, 'Update Step Title');
        this.render();
      });

      const stepIconIn = this.container.querySelector('#tut-step-icon-in') as HTMLInputElement | null;
      stepIconIn?.addEventListener('change', () => {
        step.Icon = stepIconIn.value.trim();
        this.saveTutorialChanges(tut.Id, 'Update Step Icon');
      });

      const stepSkipCb = this.container.querySelector('#tut-step-skippable-cb') as HTMLInputElement | null;
      stepSkipCb?.addEventListener('change', () => {
        step.Skippable = stepSkipCb.checked;
        this.saveTutorialChanges(tut.Id, 'Toggle Step Skippable');
      });

      const stepTextIn = this.container.querySelector('#tut-step-text-in') as HTMLTextAreaElement | null;
      stepTextIn?.addEventListener('input', () => {
        step.Text = stepTextIn.value;
        const previewEl = this.container.querySelector('#tut-token-preview-box');
        if (previewEl) {
          const keyMap: Record<string, string> = { use: 'E', jump: 'Space' };
          const formatted = substituteTutorialTokens(
            step.Text,
            keyMap,
            (id) => this.store.entities.items.get(id)?.Name || id,
            (id) => this.store.workspace.projects.find((p) => p.meta.blockId === id)?.meta.name || id,
            (target) => target || 'Objective'
          );
          const formattedHint = step.Hint
            ? substituteTutorialTokens(
                step.Hint,
                keyMap,
                (id) => this.store.entities.items.get(id)?.Name || id,
                (id) => this.store.workspace.projects.find((p) => p.meta.blockId === id)?.meta.name || id,
                (target) => target || 'Objective'
              )
            : '';
          previewEl.innerHTML = `
            <div style="font-size:12px;color:var(--text);line-height:1.4;">${formatted ? escapeHtml(formatted) : '<span style="color:var(--dim);">(No text)</span>'}</div>
            ${formattedHint ? `<div style="font-size:11px;color:var(--dim);margin-top:4px;border-top:1px dashed var(--line2);padding-top:4px;">Hint: ${escapeHtml(formattedHint)}</div>` : ''}
          `;
        }
        this.saveTutorialChanges(tut.Id, 'Update Step Text');
      });

      const stepHintIn = this.container.querySelector('#tut-step-hint-in') as HTMLTextAreaElement | null;
      stepHintIn?.addEventListener('input', () => {
        step.Hint = stepHintIn.value;
        this.saveTutorialChanges(tut.Id, 'Update Step Hint');
      });

      const delayIn = this.container.querySelector('#tut-step-delay-in') as HTMLInputElement | null;
      delayIn?.addEventListener('change', () => {
        step.Delay = Math.max(0, Number(delayIn.value || 0));
        this.saveTutorialChanges(tut.Id, 'Update Step Delay');
      });

      const readSecIn = this.container.querySelector('#tut-step-read-sec-in') as HTMLInputElement | null;
      readSecIn?.addEventListener('change', () => {
        step.ReadSeconds = Math.max(0, Number(readSecIn.value || 0));
        this.saveTutorialChanges(tut.Id, 'Update Step Read Seconds');
      });

      const soundIn = this.container.querySelector('#tut-step-sound-in') as HTMLInputElement | null;
      soundIn?.addEventListener('change', () => {
        step.CompleteSound = soundIn.value.trim();
        this.saveTutorialChanges(tut.Id, 'Update Step Complete Sound');
      });

      // Reward Inputs
      const rewItemIn = this.container.querySelector('#tut-step-reward-item-in') as HTMLInputElement | null;
      const rewCountIn = this.container.querySelector('#tut-step-reward-count-in') as HTMLInputElement | null;
      const updateReward = () => {
        const item = rewItemIn?.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        const count = Math.min(255, Math.max(1, Math.round(Number(rewCountIn?.value || 1))));
        if (item) {
          step.Reward = [{ Item: item, Count: count }];
        } else {
          delete step.Reward;
        }
        this.saveTutorialChanges(tut.Id, 'Update Step Reward');
      };
      rewItemIn?.addEventListener('change', updateReward);
      rewCountIn?.addEventListener('change', updateReward);

      this.container.querySelector('#tut-step-reward-pick')?.addEventListener('click', async () => {
        const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'item_or_block' });
        if (picked && rewItemIn) {
          rewItemIn.value = picked;
          updateReward();
        }
      });

      // Add Task button
      this.container.querySelector('#tut-add-task-btn')?.addEventListener('click', () => {
        const dd = this.container.querySelector('#tut-add-task-dropdown') as HTMLSelectElement | null;
        const taskType = dd?.value || 'press';
        if (!step.Tasks) step.Tasks = [];
        step.Tasks.push(createDefaultTask(taskType));
        this.saveTutorialChanges(tut.Id, `Add Task ${taskType}`);
        this.render();
      });

      // Remove Task
      this.container.querySelectorAll<HTMLElement>('.tut-task-remove-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tIdx = Number(btn.dataset.tindex);
          if (step.Tasks && tIdx >= 0 && tIdx < step.Tasks.length) {
            step.Tasks.splice(tIdx, 1);
            this.saveTutorialChanges(tut.Id, 'Remove Task');
            this.render();
          }
        });
      });

      // Task Label
      this.container.querySelectorAll<HTMLInputElement>('.tut-task-label-in').forEach((input) => {
        input.addEventListener('change', () => {
          const tIdx = Number(input.dataset.tindex);
          if (step.Tasks && step.Tasks[tIdx]) {
            step.Tasks[tIdx]!.Label = input.value.trim() || undefined;
            this.saveTutorialChanges(tut.Id, 'Update Task Label');
          }
        });
      });

      // Task Optional
      this.container.querySelectorAll<HTMLInputElement>('.tut-task-optional-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
          const tIdx = Number(cb.dataset.tindex);
          if (step.Tasks && step.Tasks[tIdx]) {
            step.Tasks[tIdx]!.Optional = cb.checked;
            this.saveTutorialChanges(tut.Id, 'Toggle Task Optional');
          }
        });
      });

      // Task Property Inputs (text, number)
      this.container.querySelectorAll<HTMLInputElement>('.tut-tprop-in').forEach((input) => {
        input.addEventListener('change', () => {
          const tIdx = Number(input.dataset.tindex);
          const prop = input.dataset.prop;
          if (step.Tasks && step.Tasks[tIdx] && prop) {
            const taskObj = step.Tasks[tIdx] as Record<string, unknown>;
            if (input.type === 'number') {
              taskObj[prop] = Number(input.value);
            } else {
              taskObj[prop] = input.value.trim();
            }
            this.saveTutorialChanges(tut.Id, `Update Task ${prop}`);
          }
        });
      });

      // Task Property Checkbox
      this.container.querySelectorAll<HTMLInputElement>('.tut-tprop-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
          const tIdx = Number(cb.dataset.tindex);
          const prop = cb.dataset.prop;
          if (step.Tasks && step.Tasks[tIdx] && prop) {
            (step.Tasks[tIdx] as Record<string, unknown>)[prop] = cb.checked;
            this.saveTutorialChanges(tut.Id, `Update Task ${prop}`);
          }
        });
      });

      // Task Item/Block Pickers
      this.container.querySelectorAll<HTMLElement>('.tut-tprop-pick-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tIdx = Number(btn.dataset.tindex);
          const prop = btn.dataset.prop;
          const kind = (btn.dataset.kind || 'item_or_block') as 'item' | 'block' | 'item_or_block';
          if (step.Tasks && step.Tasks[tIdx] && prop) {
            const picked = await ItemPickerModal.pick({ store: this.store, targetKind: kind });
            if (picked) {
              (step.Tasks[tIdx] as Record<string, unknown>)[prop] = picked;
              this.saveTutorialChanges(tut.Id, `Pick Task ${prop}`);
              this.render();
            }
          }
        });
      });
    }
  }

  private saveTutorialChanges(tutId: string, desc: string): void {
    const tut = this.store.entities.tutorials.get(tutId);
    const filePath = `Tutorials/${tutId}.json`;
    const before = this.lastSavedTutorials.get(tutId) ? JSON.parse(JSON.stringify(this.lastSavedTutorials.get(tutId))) : null;
    const after = tut ? JSON.parse(JSON.stringify(tut)) : null;
    if (tut) {
      this.lastSavedTutorials.set(tutId, JSON.parse(JSON.stringify(tut)));
    } else {
      this.lastSavedTutorials.delete(tutId);
    }
    this.store.pushEntityChange({
      kind: 'tutorial',
      entityId: tutId,
      filePath,
      description: desc,
      before,
      after,
    });
  }

  private openRawJson(): void {
    if (!this.selectedTutorialId) return;
    const tut = this.store.entities.tutorials.get(this.selectedTutorialId);
    if (!tut) return;

    const filePath = `Tutorials/${this.selectedTutorialId}.json`;
    const modal = new RawJsonEditorComponent({
      title: filePath,
      filePath,
      initialValue: tut,
      onApply: (parsed: unknown) => {
        if (parsed && typeof parsed === 'object') {
          const obj = parsed as TutorialJSON;
          this.store.entities.tutorials.set(this.selectedTutorialId!, obj);
          this.saveTutorialChanges(this.selectedTutorialId!, 'Edit Raw Tutorial JSON');
          this.render();
        }
      },
    });
    modal.open();
  }
}
