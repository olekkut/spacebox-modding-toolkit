// The Tutorials section's chapter and step tree: chapters and their steps, with add, move, duplicate and delete.

import type { TutorialJSON, TutorialChapterJSON, TutorialStepJSON } from '../../../core/tutorials';
import { escapeHtml } from '../../../core/syntax-highlight';
import { freeId } from '../../../core/free-id';
import { stepIdTaken, type TutorialEditorContext } from './tutorial-editor';

export class TutorialTreePanel {
  private container!: HTMLElement;

  constructor(private readonly ctx: TutorialEditorContext) {}

  /** Draws the tree of `tut` into `host`. */
  render(
    host: HTMLElement,
    tut: TutorialJSON | null,
    chapter: TutorialChapterJSON | null,
    step: TutorialStepJSON | null,
  ): void {
    this.container = host;
    host.innerHTML = this.renderTree(tut);
    this.bindEvents(tut, chapter, step);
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
                  const isChSelected = chIdx === this.ctx.sel.chapterIndex && this.ctx.sel.stepIndex === null;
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
                            const isStepSelected = chIdx === this.ctx.sel.chapterIndex && stIdx === this.ctx.sel.stepIndex;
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

  private bindEvents(
    tut: TutorialJSON | null,
    chapter: TutorialChapterJSON | null,
    step: TutorialStepJSON | null,
  ): void {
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
      this.ctx.sel.chapterIndex = tut.Chapters.length - 1;
      this.ctx.sel.stepIndex = 0;
      this.ctx.save(tut.Id, 'Add Chapter');
      this.ctx.render();
    });

    // Chapter header clicks
    this.container.querySelectorAll<HTMLElement>('.tut-ch-header').forEach((el) => {
      el.addEventListener('click', () => {
        const chIdx = Number(el.dataset.chindex);
        if (!isNaN(chIdx)) {
          this.ctx.sel.chapterIndex = chIdx;
          this.ctx.sel.stepIndex = null; // select chapter
          this.ctx.render();
        }
      });
    });

    // Step node clicks
    this.container.querySelectorAll<HTMLElement>('.tut-step-node').forEach((el) => {
      el.addEventListener('click', () => {
        const chIdx = Number(el.dataset.chindex);
        const stIdx = Number(el.dataset.stepindex);
        if (!isNaN(chIdx) && !isNaN(stIdx)) {
          this.ctx.sel.chapterIndex = chIdx;
          this.ctx.sel.stepIndex = stIdx;
          this.ctx.render();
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
          this.ctx.sel.chapterIndex = chIdx - 1;
          this.ctx.save(tut.Id, 'Move Chapter Up');
          this.ctx.render();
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
          this.ctx.sel.chapterIndex = chIdx + 1;
          this.ctx.save(tut.Id, 'Move Chapter Down');
          this.ctx.render();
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
          this.ctx.sel.chapterIndex = chIdx + 1;
          this.ctx.sel.stepIndex = 0;
          this.ctx.save(tut.Id, 'Duplicate Chapter');
          this.ctx.render();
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
          if (this.ctx.sel.chapterIndex >= tut.Chapters.length) {
            this.ctx.sel.chapterIndex = Math.max(0, tut.Chapters.length - 1);
          }
          this.ctx.sel.stepIndex = null;
          this.ctx.save(tut.Id, 'Delete Chapter');
          this.ctx.render();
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
          this.ctx.sel.chapterIndex = chIdx;
          this.ctx.sel.stepIndex = ch.Steps.length - 1;
          this.ctx.save(tut.Id, 'Add Step');
          this.ctx.render();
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
          this.ctx.sel.chapterIndex = chIdx;
          this.ctx.sel.stepIndex = stIdx - 1;
          this.ctx.save(tut.Id, 'Move Step Up');
          this.ctx.render();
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
            this.ctx.sel.chapterIndex = chIdx;
            this.ctx.sel.stepIndex = stIdx + 1;
            this.ctx.save(tut.Id, 'Move Step Down');
            this.ctx.render();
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
            this.ctx.sel.chapterIndex = chIdx;
            this.ctx.sel.stepIndex = stIdx + 1;
            this.ctx.save(tut.Id, 'Duplicate Step');
            this.ctx.render();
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
            if (this.ctx.sel.stepIndex !== null && this.ctx.sel.stepIndex >= steps.length) {
              this.ctx.sel.stepIndex = steps.length > 0 ? steps.length - 1 : null;
            }
            this.ctx.save(tut.Id, 'Delete Step');
            this.ctx.render();
          }
        }
      });
    });
  }
}
