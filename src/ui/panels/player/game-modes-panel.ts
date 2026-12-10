// Split out of player-panel.ts (docs/architecture/ui-modules.md, Mod IDE step 3: one panel per list).

import type { GameMode, GameModeRules } from '../../../core/player';
import { createDefaultSurvivalRules } from '../../../core/player';
import { escapeHtml } from '../../../core/syntax-highlight';
import { freeId } from '../../../core/free-id';
import { StudioStore } from '../../studio-store';
import type { EntryActions } from '../../mod/mod-state';
import type { ModHubCallbacks } from '../../mod-hub-types';
import { DynamicParamsEditor } from '../../components/dynamic-params';
import { RawJsonEditorComponent } from '../../components/raw-json-editor';
import { fieldHelpBadgeHtml, installFieldTooltips } from '../../components/field-help-tooltip';

/**
 * The Player section's game modes tab (GameModes/*.json): the list of modes with its list actions, and the selected
 * mode's rules. The Player tab host draws it into the tab's body frame.
 */
export class GameModesPanel {
  private container: HTMLElement;
  private selectedModeIndex = 0;
  private modeDynamicParams: DynamicParamsEditor | null = null;

  constructor(container: HTMLElement, private readonly store: StudioStore, private readonly cb: ModHubCallbacks) {
    this.container = container;
  }

  /** Draws the tab into `host` (or its current frame). */
  render(host?: HTMLElement): void {
    if (host) this.container = host;
    this.container.innerHTML = this.renderGameModesTabHtml();
    this.bindGameModesEvents();
    this.mountModeDynamicParams();
    installFieldTooltips(this.container, () => this.store.fieldSchema, (row) => row.dataset.helpType || 'GameModeJSON');
  }

  /** Opens the selected mode's file in the raw JSON editor. */
  openRawJson(): void {
    const mode = this.store.entities.gameModes[this.selectedModeIndex];
    if (!mode) return;
    const filePath = `GameModes/${mode.Key}.json`;
    const modal = new RawJsonEditorComponent({
      title: filePath,
      filePath,
      initialValue: mode,
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object') {
          this.store.pushEntityChange({
            kind: 'player',
            entityId: `mode_${mode.Key}`,
            filePath,
            description: `Raw JSON edit ${filePath}`,
            before: JSON.parse(JSON.stringify(mode)),
            after: parsed,
          });
          this.store.entities.gameModes[this.selectedModeIndex] = parsed as GameMode;
          this.store.notify('player');
          this.render();
        }
      },
    });
    modal.open();
  }

  private renderGameModesTabHtml(): string {
    const modes = this.store.entities.gameModes;
    if (this.selectedModeIndex >= modes.length) {
      this.selectedModeIndex = Math.max(0, modes.length - 1);
    }
    const currentMode = modes[this.selectedModeIndex];

    const modesListHtml = modes
      .map((m, idx) => {
        const isSelected = idx === this.selectedModeIndex;
        return `
          <div class="pl-mode-card dcc-outliner-row ${isSelected ? 'on' : ''}" data-idx="${idx}" style="height:auto;padding:6px 8px;">
            <span style="display:inline-block;padding:1px 6px;background:${escapeHtml(m.TagColor || '#d9822b')};color:#fff;font-weight:bold;font-size:10px;">${escapeHtml(m.Tag || 'M')}</span>
            <div style="flex:1;overflow:hidden;">
              <div class="label" style="font-weight:600;font-size:11px;">${escapeHtml(m.Name)}</div>
              <div class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(m.Key)}, ID: ${escapeHtml(m.Id)}</div>
            </div>
          </div>
        `;
      })
      .join('');

    if (!currentMode) {
      return `<div style="padding:20px;color:var(--dim);">No game modes configured.</div>`;
    }

    const rules = currentMode.Rules ?? {};

    const renderCheckbox = (key: keyof GameModeRules, label: string) => {
      const checked = !!rules[key];
      return `
        <label style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--text);cursor:pointer;">
          <input type="checkbox" class="pl-rule-chk" data-rule="${key}" ${checked ? 'checked' : ''} />
          <span>${label}</span>
          ${fieldHelpBadgeHtml(this.store.fieldSchema, 'GameModeRulesJSON', String(key))}
        </label>
      `;
    };

    return `
      <div style="display:grid;grid-template-columns:240px 1fr;width:100%;height:100%;overflow:hidden;">
        <!-- Left: Game Mode Selector -->
        <div class="dcc-pane" style="border-right:1px solid var(--line);">
          <div class="dcc-pane-hdr">
            <span>Game Modes</span>
            <button type="button" id="pl-new-mode-btn" style="padding:1px 6px;font-size:10px;text-transform:none;letter-spacing:0;">+ New Mode</button>
          </div>
          <div class="dcc-outliner">
            ${modesListHtml}
          </div>
          <div style="display:flex;gap:4px;padding:6px;border-top:1px solid var(--line);background:var(--panel2);">
            <button type="button" id="pl-dup-mode-btn" style="flex:1;padding:2px 6px;">Duplicate</button>
            <button type="button" id="pl-del-mode-btn" class="btn-danger" ${currentMode.Id <= 2 ? 'disabled' : ''} style="flex:1;padding:2px 6px;">Delete</button>
          </div>
        </div>

        <!-- Right: Mode Inspector -->
        <div class="dcc-pane" style="overflow-y:auto;">
          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Game Mode: ${escapeHtml(currentMode.Name)}</span></div>
          <div class="dcc-sec-body dcc-prop-grid">
            <div class="dcc-prop-row" data-help-field="Id">
              <div class="dcc-prop-label">Id (0-31)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-mode-id" class="dcc-input" value="${escapeHtml(currentMode.Id)}" min="0" max="31" ${currentMode.Id <= 2 ? 'disabled' : ''} /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Key">
              <div class="dcc-prop-label">Key</div>
              <div class="dcc-prop-val"><input type="text" id="pl-mode-key" class="dcc-input mono" value="${escapeHtml(currentMode.Key)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Name">
              <div class="dcc-prop-label">Name</div>
              <div class="dcc-prop-val"><input type="text" id="pl-mode-name" class="dcc-input" value="${escapeHtml(currentMode.Name)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="Base">
              <div class="dcc-prop-label">Base Mode</div>
              <div class="dcc-prop-val">
                <select id="pl-mode-base" class="dcc-input">
                  <option value="survival" ${currentMode.Base === 'survival' ? 'selected' : ''}>survival</option>
                  <option value="creative" ${currentMode.Base === 'creative' ? 'selected' : ''}>creative</option>
                  <option value="spectator" ${currentMode.Base === 'spectator' ? 'selected' : ''}>spectator</option>
                </select>
              </div>
            </div>
            <div class="dcc-prop-row" data-help-field="Tag">
              <div class="dcc-prop-label">Tag (up to 3 chars)</div>
              <div class="dcc-prop-val"><input type="text" id="pl-mode-tag" class="dcc-input mono" maxlength="3" value="${escapeHtml(currentMode.Tag || '')}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-field="TagColor">
              <div class="dcc-prop-label">Tag Color</div>
              <div class="dcc-prop-val">
                <input type="color" id="pl-mode-color-picker" value="${typeof currentMode.TagColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(currentMode.TagColor) ? currentMode.TagColor : '#4E9A4A'}" style="width:24px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex:none;" />
                <input type="text" id="pl-mode-color-text" class="dcc-input mono" value="${escapeHtml(currentMode.TagColor || '#4E9A4A')}" style="flex:1;" />
              </div>
            </div>
            <div class="dcc-prop-row" data-help-type="GameModeRulesJSON" data-help-field="HotbarSlots">
              <div class="dcc-prop-label">Hotbar Slots (1-20)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-hotbar-slots" class="dcc-input" min="1" max="20" value="${escapeHtml(rules.HotbarSlots ?? 10)}" /></div>
            </div>
            <div class="dcc-prop-row" data-help-type="GameModeRulesJSON" data-help-field="HotbarRows">
              <div class="dcc-prop-label">Hotbar Rows (1-3)</div>
              <div class="dcc-prop-val"><input type="number" id="pl-hotbar-rows" class="dcc-input" min="1" max="3" value="${escapeHtml(rules.HotbarRows ?? 1)}" /></div>
            </div>
          </div>

          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Building &amp; Mining Rules</span></div>
          <div class="dcc-sec-body" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px 8px;">
            ${renderCheckbox('BreakBlocks', 'BreakBlocks')}
            ${renderCheckbox('PlaceBlocks', 'PlaceBlocks')}
            ${renderCheckbox('InstantBreak', 'InstantBreak')}
            ${renderCheckbox('BreakUnbreakable', 'BreakUnbreakable')}
            ${renderCheckbox('AreaTools', 'AreaTools')}
          </div>

          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Survival &amp; Combat Rules</span></div>
          <div class="dcc-sec-body" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px 8px;">
            ${renderCheckbox('UseWeapons', 'UseWeapons')}
            ${renderCheckbox('TakeDamage', 'TakeDamage')}
            ${renderCheckbox('NeedOxygen', 'NeedOxygen')}
            ${renderCheckbox('Collide', 'Collide')}
            ${renderCheckbox('UseGravity', 'UseGravity')}
            ${renderCheckbox('MobsAttack', 'MobsAttack')}
          </div>

          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Inventory &amp; Items Rules</span></div>
          <div class="dcc-sec-body" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px 8px;">
            ${renderCheckbox('ConsumeItems', 'ConsumeItems')}
            ${renderCheckbox('DropItemsOnDeath', 'DropItemsOnDeath')}
            ${renderCheckbox('UseItems', 'UseItems')}
            ${renderCheckbox('CreativeInventory', 'CreativeInventory')}
            ${renderCheckbox('StartItems', 'StartItems')}
          </div>

          <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Utility Rules</span></div>
          <div class="dcc-sec-body" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px 8px;">
            ${renderCheckbox('ShipLibrary', 'ShipLibrary')}
            ${renderCheckbox('FreeFlashlight', 'FreeFlashlight')}
            ${renderCheckbox('FullRadar', 'FullRadar')}
            ${renderCheckbox('CountStatistics', 'CountStatistics')}
          </div>

          <div id="pl-mode-dyn-mount"></div>
        </div>
      </div>
    `;
  }

  private mountModeDynamicParams(): void {
    const mountEl = this.container.querySelector('#pl-mode-dyn-mount') as HTMLElement | null;
    const mode = this.store.entities.gameModes[this.selectedModeIndex];
    if (!mountEl || !mode) return;

    this.modeDynamicParams = new DynamicParamsEditor({
      container: mountEl,
      target: mode as Record<string, unknown>,
      excludeKeys: ['Id', 'Key', 'Name', 'Base', 'Tag', 'TagColor', 'Rules'],
      title: 'Game Mode Custom Parameters',
      onChange: (updated) => {
        this.saveModeChanges('Update mode custom parameters');
      },
    });
    this.modeDynamicParams.mount();
  }

  /** List actions on the game modes, like the buttons above the list. */
  entryActions(): Required<Pick<EntryActions, 'new' | 'duplicate' | 'delete'>> {
    const current = () => this.store.entities.gameModes[this.selectedModeIndex];
    return {
      new: {
        enabled: () => true,
        run: () => {
          const modes = this.store.entities.gameModes;
          const beforeModes = JSON.parse(JSON.stringify(modes)) as GameMode[];
          let nextId = 3;
          while (modes.some((m) => m.Id === nextId)) {
            nextId++;
          }
          const newMode: GameMode = {
            Id: nextId,
            Key: `custom_${nextId}`,
            Name: `Custom Mode ${nextId}`,
            Base: 'survival',
            Tag: 'N',
            TagColor: '#FFB830',
            Rules: createDefaultSurvivalRules(),
          };
          modes.push(newMode);
          this.selectedModeIndex = modes.length - 1;
          this.saveGameModesListChanges(`Create new game mode ${newMode.Key}`, beforeModes, `GameModes/${newMode.Key}.json`);
          this.render();
        },
      },
      duplicate: {
        enabled: () => Boolean(current()),
        run: () => {
          const modes = this.store.entities.gameModes;
          const currentMode = current();
          if (!currentMode) return;
          const beforeModes = JSON.parse(JSON.stringify(modes)) as GameMode[];
          let nextId = Math.max(3, currentMode.Id + 1);
          while (modes.some((m) => m.Id === nextId)) {
            nextId++;
          }
          const cloned: GameMode = JSON.parse(JSON.stringify(currentMode));
          cloned.Id = nextId;
          cloned.Key = freeId(`${currentMode.Key}_copy`, (k) => modes.some((m) => m.Key === k));
          cloned.Name = `${currentMode.Name} (Copy)`;
          modes.push(cloned);
          this.selectedModeIndex = modes.length - 1;
          this.saveGameModesListChanges(`Duplicate game mode ${currentMode.Key}`, beforeModes, `GameModes/${cloned.Key}.json`);
          this.render();
        },
      },
      delete: {
        // The built-in modes (Id 0-2) cannot be deleted.
        enabled: () => Boolean(current() && current()!.Id > 2),
        run: () => {
          const modes = this.store.entities.gameModes;
          const currentMode = current();
          if (!currentMode || currentMode.Id <= 2) return;
          const beforeModes = JSON.parse(JSON.stringify(modes)) as GameMode[];
          const oldKey = currentMode.Key;
          modes.splice(this.selectedModeIndex, 1);
          this.selectedModeIndex = Math.max(0, this.selectedModeIndex - 1);
          this.saveGameModesListChanges(`Delete game mode ${oldKey}`, beforeModes, `GameModes/${oldKey}.json`);
          this.render();
        },
      },
    };
  }

  private bindGameModesEvents(): void {
    const modes = this.store.entities.gameModes;
    const currentMode = modes[this.selectedModeIndex];

    this.container.querySelectorAll('.pl-mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.selectedModeIndex = Number((card as HTMLElement).dataset.idx);
        this.render();
      });
    });

    const entry = this.entryActions();
    this.container.querySelector('#pl-new-mode-btn')?.addEventListener('click', () => entry.new.run());
    this.container.querySelector('#pl-dup-mode-btn')?.addEventListener('click', () => entry.duplicate.run());
    this.container.querySelector('#pl-del-mode-btn')?.addEventListener('click', () => entry.delete.run());

    if (!currentMode) return;

    // Mode properties
    const idInput = this.container.querySelector('#pl-mode-id') as HTMLInputElement | null;
    idInput?.addEventListener('change', () => {
      currentMode.Id = Math.min(31, Math.max(0, Math.round(Number(idInput.value))));
      this.saveModeChanges('Update mode Id');
    });

    const keyInput = this.container.querySelector('#pl-mode-key') as HTMLInputElement | null;
    keyInput?.addEventListener('change', () => {
      const v = keyInput.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (v && v !== currentMode.Key) {
        const beforeModes = JSON.parse(JSON.stringify(modes)) as GameMode[];
        currentMode.Key = v;
        this.saveGameModesListChanges('Update mode Key', beforeModes, `GameModes/${v}.json`);
        this.render();
      }
    });

    const nameInput = this.container.querySelector('#pl-mode-name') as HTMLInputElement | null;
    nameInput?.addEventListener('change', () => {
      currentMode.Name = nameInput.value.trim();
      this.saveModeChanges('Update mode Name');
    });

    const baseSel = this.container.querySelector('#pl-mode-base') as HTMLSelectElement | null;
    baseSel?.addEventListener('change', () => {
      currentMode.Base = baseSel.value as 'survival' | 'creative' | 'spectator';
      this.saveModeChanges('Update mode Base');
    });

    const tagInput = this.container.querySelector('#pl-mode-tag') as HTMLInputElement | null;
    tagInput?.addEventListener('change', () => {
      currentMode.Tag = tagInput.value.slice(0, 3).toUpperCase();
      this.saveModeChanges('Update mode Tag');
    });

    const colorPicker = this.container.querySelector('#pl-mode-color-picker') as HTMLInputElement | null;
    const colorText = this.container.querySelector('#pl-mode-color-text') as HTMLInputElement | null;
    colorPicker?.addEventListener('input', () => {
      if (colorText) colorText.value = colorPicker.value;
      currentMode.TagColor = colorPicker.value;
      this.saveModeChanges('Update mode TagColor');
    });
    colorText?.addEventListener('change', () => {
      if (/^#[0-9A-Fa-f]{6}$/.test(colorText.value)) {
        if (colorPicker) colorPicker.value = colorText.value;
        currentMode.TagColor = colorText.value;
        this.saveModeChanges('Update mode TagColor');
      }
    });

    const slotsInput = this.container.querySelector('#pl-hotbar-slots') as HTMLInputElement | null;
    slotsInput?.addEventListener('change', () => {
      currentMode.Rules.HotbarSlots = Math.min(20, Math.max(1, Math.round(Number(slotsInput.value))));
      this.saveModeChanges('Update HotbarSlots');
    });

    const rowsInput = this.container.querySelector('#pl-hotbar-rows') as HTMLInputElement | null;
    rowsInput?.addEventListener('change', () => {
      currentMode.Rules.HotbarRows = Math.min(3, Math.max(1, Math.round(Number(rowsInput.value))));
      this.saveModeChanges('Update HotbarRows');
    });

    // Checkboxes for rules
    this.container.querySelectorAll('.pl-rule-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const ruleKey = (chk as HTMLElement).dataset.rule as keyof GameModeRules;
        if (ruleKey) {
          currentMode.Rules[ruleKey] = (chk as HTMLInputElement).checked;
          this.saveModeChanges(`Toggle ${ruleKey}`);
        }
      });
    });
  }

  private saveModeChanges(description: string): void {
    const mode = this.store.entities.gameModes[this.selectedModeIndex];
    if (!mode) return;
    this.store.pushEntityChange({
      kind: 'player',
      entityId: `mode_${mode.Key}`,
      filePath: `GameModes/${mode.Key}.json`,
      description,
      before: JSON.parse(JSON.stringify(mode)),
      after: JSON.parse(JSON.stringify(mode)),
    });
  }

  private saveGameModesListChanges(description: string, beforeModes: GameMode[], filePath: string): void {
    this.store.pushEntityChange({
      kind: 'player',
      entityId: 'game_modes',
      filePath,
      description,
      before: beforeModes,
      after: JSON.parse(JSON.stringify(this.store.entities.gameModes)) as GameMode[],
    });
  }
}
