// The Tutorials section's inspector: the tutorial's settings, then the selected chapter or step with its tasks.

import type {
  TutorialJSON,
  TutorialChapterJSON,
  TutorialStepJSON,
  TutorialTaskJSON,
} from '../../../core/tutorials';
import { substituteTutorialTokens } from '../../../core/tutorials';
import { escapeHtml } from '../../../core/syntax-highlight';
import { ItemPickerModal } from '../../components/item-picker-modal';
import { ALL_26_TASK_TYPES, createDefaultTask, type TutorialEditorContext } from './tutorial-editor';

export class TutorialInspectorPanel {
  private container!: HTMLElement;

  constructor(private readonly ctx: TutorialEditorContext) {}

  private get store() {
    return this.ctx.store;
  }

  private get cb() {
    return this.ctx.cb;
  }

  /** Draws the inspector for the selection into `host`. */
  render(
    host: HTMLElement,
    tut: TutorialJSON | null,
    chapter: TutorialChapterJSON | null,
    step: TutorialStepJSON | null,
  ): void {
    this.container = host;
    host.innerHTML = this.renderInspector(tut, chapter, step);
    this.bindEvents(tut, chapter, step);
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

  private bindEvents(
    tut: TutorialJSON | null,
    chapter: TutorialChapterJSON | null,
    step: TutorialStepJSON | null,
  ): void {
    // Rename Tutorial (the Id field had no handler, so typing a new id did nothing)
    const tutIdIn = this.container.querySelector('#tut-id-in') as HTMLInputElement | null;
    tutIdIn?.addEventListener('change', () => {
      if (!tut || !this.ctx.sel.tutorialId) return;
      const oldId = this.ctx.sel.tutorialId;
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
      this.ctx.lastSaved.delete(oldId);
      this.ctx.lastSaved.set(newId, JSON.parse(JSON.stringify(tut)) as TutorialJSON);
      this.ctx.sel.tutorialId = newId;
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
      this.ctx.render();
    });

    // Tutorial name and description
    const tutNameIn = this.container.querySelector('#tut-name-in') as HTMLInputElement | null;
    tutNameIn?.addEventListener('change', () => {
      if (!tut || tutNameIn.value === tut.Name) return;
      tut.Name = tutNameIn.value;
      this.ctx.save(tut.Id, 'Rename Tutorial');
      this.ctx.render();
    });
    const tutDescIn = this.container.querySelector('#tut-desc-in') as HTMLTextAreaElement | null;
    tutDescIn?.addEventListener('change', () => {
      if (!tut || tutDescIn.value === (tut.Description ?? '')) return;
      tut.Description = tutDescIn.value;
      this.ctx.save(tut.Id, 'Edit Tutorial Description');
    });

    if (!tut) return;

    // Chapter Property Changes
    if (chapter && this.ctx.sel.stepIndex === null) {
      const chIdIn = this.container.querySelector('#tut-ch-id-in') as HTMLInputElement | null;
      chIdIn?.addEventListener('change', () => {
        const val = chIdIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        if (val) {
          chapter.Id = val;
          this.ctx.save(tut.Id, 'Update Chapter ID');
          this.ctx.render();
        }
      });

      const chTitleIn = this.container.querySelector('#tut-ch-title-in') as HTMLInputElement | null;
      chTitleIn?.addEventListener('change', () => {
        chapter.Title = chTitleIn.value.trim();
        this.ctx.save(tut.Id, 'Update Chapter Title');
        this.ctx.render();
      });

      const chIconIn = this.container.querySelector('#tut-ch-icon-in') as HTMLInputElement | null;
      chIconIn?.addEventListener('change', () => {
        chapter.Icon = chIconIn.value.trim();
        this.ctx.save(tut.Id, 'Update Chapter Icon');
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
        this.ctx.save(tut.Id, 'Update Chapter Reward');
      };
      rewardItemIn?.addEventListener('change', saveReward);
      rewardCountIn?.addEventListener('change', saveReward);

      const chOptCb = this.container.querySelector('#tut-ch-optional-cb') as HTMLInputElement | null;
      chOptCb?.addEventListener('change', () => {
        chapter.Optional = chOptCb.checked;
        this.ctx.save(tut.Id, 'Toggle Chapter Optional');
        this.ctx.render();
      });
    }

    // Step Property Changes
    if (step) {
      const stepIdIn = this.container.querySelector('#tut-step-id-in') as HTMLInputElement | null;
      stepIdIn?.addEventListener('change', () => {
        const val = stepIdIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        if (val) {
          step.Id = val;
          this.ctx.save(tut.Id, 'Update Step ID');
          this.ctx.render();
        }
      });

      const stepTitleIn = this.container.querySelector('#tut-step-title-in') as HTMLInputElement | null;
      stepTitleIn?.addEventListener('change', () => {
        step.Title = stepTitleIn.value.trim();
        this.ctx.save(tut.Id, 'Update Step Title');
        this.ctx.render();
      });

      const stepIconIn = this.container.querySelector('#tut-step-icon-in') as HTMLInputElement | null;
      stepIconIn?.addEventListener('change', () => {
        step.Icon = stepIconIn.value.trim();
        this.ctx.save(tut.Id, 'Update Step Icon');
      });

      const stepSkipCb = this.container.querySelector('#tut-step-skippable-cb') as HTMLInputElement | null;
      stepSkipCb?.addEventListener('change', () => {
        step.Skippable = stepSkipCb.checked;
        this.ctx.save(tut.Id, 'Toggle Step Skippable');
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
        this.ctx.save(tut.Id, 'Update Step Text');
      });

      const stepHintIn = this.container.querySelector('#tut-step-hint-in') as HTMLTextAreaElement | null;
      stepHintIn?.addEventListener('input', () => {
        step.Hint = stepHintIn.value;
        this.ctx.save(tut.Id, 'Update Step Hint');
      });

      const delayIn = this.container.querySelector('#tut-step-delay-in') as HTMLInputElement | null;
      delayIn?.addEventListener('change', () => {
        step.Delay = Math.max(0, Number(delayIn.value || 0));
        this.ctx.save(tut.Id, 'Update Step Delay');
      });

      const readSecIn = this.container.querySelector('#tut-step-read-sec-in') as HTMLInputElement | null;
      readSecIn?.addEventListener('change', () => {
        step.ReadSeconds = Math.max(0, Number(readSecIn.value || 0));
        this.ctx.save(tut.Id, 'Update Step Read Seconds');
      });

      const soundIn = this.container.querySelector('#tut-step-sound-in') as HTMLInputElement | null;
      soundIn?.addEventListener('change', () => {
        step.CompleteSound = soundIn.value.trim();
        this.ctx.save(tut.Id, 'Update Step Complete Sound');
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
        this.ctx.save(tut.Id, 'Update Step Reward');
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
        this.ctx.save(tut.Id, `Add Task ${taskType}`);
        this.ctx.render();
      });

      // Remove Task
      this.container.querySelectorAll<HTMLElement>('.tut-task-remove-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tIdx = Number(btn.dataset.tindex);
          if (step.Tasks && tIdx >= 0 && tIdx < step.Tasks.length) {
            step.Tasks.splice(tIdx, 1);
            this.ctx.save(tut.Id, 'Remove Task');
            this.ctx.render();
          }
        });
      });

      // Task Label
      this.container.querySelectorAll<HTMLInputElement>('.tut-task-label-in').forEach((input) => {
        input.addEventListener('change', () => {
          const tIdx = Number(input.dataset.tindex);
          if (step.Tasks && step.Tasks[tIdx]) {
            step.Tasks[tIdx]!.Label = input.value.trim() || undefined;
            this.ctx.save(tut.Id, 'Update Task Label');
          }
        });
      });

      // Task Optional
      this.container.querySelectorAll<HTMLInputElement>('.tut-task-optional-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
          const tIdx = Number(cb.dataset.tindex);
          if (step.Tasks && step.Tasks[tIdx]) {
            step.Tasks[tIdx]!.Optional = cb.checked;
            this.ctx.save(tut.Id, 'Toggle Task Optional');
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
            this.ctx.save(tut.Id, `Update Task ${prop}`);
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
            this.ctx.save(tut.Id, `Update Task ${prop}`);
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
              this.ctx.save(tut.Id, `Pick Task ${prop}`);
              this.ctx.render();
            }
          }
        });
      });
    }
  }
}
