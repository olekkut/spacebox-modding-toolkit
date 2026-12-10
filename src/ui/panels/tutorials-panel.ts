// TutorialsPanel: Tutorials Editor, Chapter/Step Tree, Live Token Preview & 26-Task-Type Inspector.
// Milestone 3 — Feature 13.

import type { TutorialJSON } from '../../core/tutorials';
import { escapeHtml } from '../../core/syntax-highlight';
import { freeId } from '../../core/free-id';

import { bindStopClick } from '../components/stop-click';
import { linkPropLabels } from '../components/prop-labels';
import { StudioStore } from '../studio-store';
import type { EntryActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { installFieldTooltips } from '../components/field-help-tooltip';
import type { TutorialEditorContext, TutorialSelection } from './tutorials/tutorial-editor';
import { TutorialInspectorPanel } from './tutorials/tutorial-inspector-panel';
import { TutorialTreePanel } from './tutorials/tutorial-tree-panel';

export { ALL_26_TASK_TYPES, createDefaultTask } from './tutorials/tutorial-editor';

export class TutorialsPanel {
  private container: HTMLElement;
  private store: StudioStore;

  /** The open tutorial, chapter and step, shared with the tree and the inspector. */
  private readonly sel: TutorialSelection = { tutorialId: null, chapterIndex: 0, stepIndex: 0 };
  private readonly tree: TutorialTreePanel;
  private readonly inspector: TutorialInspectorPanel;

  private unsub: (() => void) | null = null;
  private mounted = false;
  private lastSavedTutorials: Map<string, TutorialJSON> = new Map();

  constructor(container: HTMLElement, store: StudioStore, cb: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    const ctx: TutorialEditorContext = {
      store,
      cb,
      sel: this.sel,
      lastSaved: this.lastSavedTutorials,
      save: (tutId, desc) => this.saveTutorialChanges(tutId, desc),
      render: () => this.render(),
    };
    this.tree = new TutorialTreePanel(ctx);
    this.inspector = new TutorialInspectorPanel(ctx);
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
            this.sel.tutorialId = detail.entityId;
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

    if (!this.sel.tutorialId || !this.store.entities.tutorials.has(this.sel.tutorialId)) {
      this.sel.tutorialId = Array.from(this.store.entities.tutorials.keys())[0] ?? null;
    }

    const tut = this.sel.tutorialId ? this.store.entities.tutorials.get(this.sel.tutorialId) : null;
    if (tut) {
      if (!Array.isArray(tut.Chapters)) {
        tut.Chapters = [];
      }
      if (this.sel.chapterIndex >= tut.Chapters.length) {
        this.sel.chapterIndex = Math.max(0, tut.Chapters.length - 1);
      }
      const ch = tut.Chapters[this.sel.chapterIndex];
      if (ch) {
        if (!Array.isArray(ch.Steps)) ch.Steps = [];
        if (this.sel.stepIndex !== null && this.sel.stepIndex >= ch.Steps.length) {
          this.sel.stepIndex = ch.Steps.length > 0 ? ch.Steps.length - 1 : null;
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
    const currentTutorial = this.sel.tutorialId ? tutorialsMap.get(this.sel.tutorialId) ?? null : null;

    const currentChapter = currentTutorial?.Chapters ? currentTutorial.Chapters[this.sel.chapterIndex] ?? null : null;
    const currentStep =
      currentChapter && this.sel.stepIndex !== null && currentChapter.Steps
        ? currentChapter.Steps[this.sel.stepIndex] ?? null
        : null;

    this.container.innerHTML = `
      <div class="tutorials-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);">
        <!-- Topbar Navigation -->
        <div class="tut-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="font-size:11px;font-weight:700;color:var(--text);text-transform:uppercase;letter-spacing:0.05em;">Tutorials Editor</span>
            <select id="tut-select" style="padding:3px 8px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;font-weight:600;">
              ${allTutorialIds
                .map((id) => `<option value="${escapeHtml(id)}" ${id === this.sel.tutorialId ? 'selected' : ''}>${escapeHtml(id)}</option>`)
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

          </div>

          <!-- Right Column: Inspector (Chapter or Step + Tasks) -->
          <div class="tut-inspector-container dcc-pane" style="flex:1;overflow-y:auto;background:var(--panel);display:flex;flex-direction:column;">

          </div>
        </div>
      </div>
    `;

    const treeHost = this.container.querySelector<HTMLElement>('.tut-tree-container');
    const inspectorHost = this.container.querySelector<HTMLElement>('.tut-inspector-container');
    if (treeHost) this.tree.render(treeHost, currentTutorial, currentChapter, currentStep);
    if (inspectorHost) this.inspector.render(inspectorHost, currentTutorial, currentChapter, currentStep);
    this.bindEvents();
    installFieldTooltips(
      this.container,
      () => this.store.fieldSchema,
      currentStep ? 'TutorialStepJSON' : currentChapter ? 'TutorialChapterJSON' : 'TutorialJSON',
    );
  }

  /** The top bar: picker, New / Duplicate / Delete and Raw JSON (the tree and the inspector bind their own). */
  private bindEvents(): void {
    bindStopClick(this.container);
    linkPropLabels(this.container);
    // Raw JSON
    this.container.querySelector('#tut-raw-json-btn')?.addEventListener('click', () => {
      this.openRawJson();
    });

    // Tutorial selector
    const tutSelect = this.container.querySelector('#tut-select') as HTMLSelectElement | null;
    tutSelect?.addEventListener('change', () => {
      this.sel.tutorialId = tutSelect.value;
      this.sel.chapterIndex = 0;
      this.sel.stepIndex = 0;
      this.render();
    });

    const entry = this.entryActions();
    this.container.querySelector('#tut-new-tutorial-btn')?.addEventListener('click', () => entry.new.run());

    this.container.querySelector('#tut-dup-btn')?.addEventListener('click', () => entry.duplicate.run());

    this.container.querySelector('#tut-delete-btn')?.addEventListener('click', () => entry.delete.run());
  }

  /** List actions for the ribbon and the command search: they act on the tutorial tracks, like the buttons above the list. */
  entryActions(): Required<Pick<EntryActions, 'new' | 'duplicate' | 'delete'>> {
    const selected = () => (this.sel.tutorialId ? this.store.entities.tutorials.get(this.sel.tutorialId) : undefined);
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
          this.sel.tutorialId = newId;
          this.sel.chapterIndex = 0;
          this.sel.stepIndex = 0;
          this.saveTutorialChanges(newId, 'Create Tutorial Track');
          this.render();
        },
      },
      duplicate: {
        enabled: () => Boolean(selected()),
        run: () => {
          const tut = selected();
          if (!tut || !this.sel.tutorialId) return;
          const cloneId = freeId(`${this.sel.tutorialId}_copy`, (k) => this.store.entities.tutorials.has(k));
          const cloneTut: TutorialJSON = JSON.parse(JSON.stringify(tut));
          cloneTut.Id = cloneId;
          cloneTut.Name = `${cloneTut.Name} (Copy)`;
          this.store.entities.tutorials.set(cloneId, cloneTut);
          this.sel.tutorialId = cloneId;
          this.sel.chapterIndex = 0;
          this.sel.stepIndex = 0;
          this.saveTutorialChanges(cloneId, 'Duplicate Tutorial Track');
          this.render();
        },
      },
      delete: {
        enabled: () => Boolean(selected()),
        run: () => {
          const tut = selected();
          if (!tut || !this.sel.tutorialId) return;
          const id = this.sel.tutorialId;
          this.store.entities.tutorials.delete(id);
          const remaining = Array.from(this.store.entities.tutorials.keys());
          this.sel.tutorialId = remaining[0] ?? null;
          this.sel.chapterIndex = 0;
          this.sel.stepIndex = 0;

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

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    if (!this.sel.tutorialId) return;
    const tut = this.store.entities.tutorials.get(this.sel.tutorialId);
    if (!tut) return;

    const filePath = `Tutorials/${this.sel.tutorialId}.json`;
    const modal = new RawJsonEditorComponent({
      title: filePath,
      filePath,
      initialValue: tut,
      onApply: (parsed: unknown) => {
        if (parsed && typeof parsed === 'object') {
          const obj = parsed as TutorialJSON;
          this.store.entities.tutorials.set(this.sel.tutorialId!, obj);
          this.saveTutorialChanges(this.sel.tutorialId!, 'Edit Raw Tutorial JSON');
          this.render();
        }
      },
    });
    modal.open();
  }
}
