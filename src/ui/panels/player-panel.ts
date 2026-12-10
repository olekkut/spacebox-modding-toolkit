import { createDefaultSurvivalRules, createDefaultCreativeRules } from '../../core/player';
import { StudioStore } from '../studio-store';
import type { EntryAction, EntryActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import type { PlayerPreview } from '../preview/player-preview';
import { GameModesPanel } from './player/game-modes-panel';
import { PlayerSpawnPanel } from './player/player-spawn-panel';

// The Player section: a tab host for its two panels, the spawn tab and the game modes tab (one panel per list).

export type PlayerSubtab = 'spawn' | 'game_modes';

export class PlayerPanel {
  private container: HTMLElement;
  private store: StudioStore;

  private currentSubtab: PlayerSubtab = 'spawn';
  /** One panel per tab; both live as long as the section, so the selected mode survives a tab switch. */
  private readonly spawn: PlayerSpawnPanel;
  private readonly modes: GameModesPanel;
  private unsub: (() => void) | null = null;
  private mounted = false;

  constructor(container: HTMLElement, store: StudioStore, cb: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.spawn = new PlayerSpawnPanel(container, store, cb);
    this.modes = new GameModesPanel(container, store);
  }

  public getPreview(): PlayerPreview | null {
    return this.spawn.getPreview();
  }

  /**
   * List actions for the ribbon and the command search: the game modes' New, Duplicate and Delete, only while the Game
   * Modes tab is open (the spawn tab has no such list).
   */
  entryActions(): Required<Pick<EntryActions, 'new' | 'duplicate' | 'delete'>> {
    const onModes = () => this.currentSubtab === 'game_modes';
    const acts = this.modes.entryActions();
    const gate = (a: EntryAction): EntryAction => ({
      enabled: () => onModes() && a.enabled(),
      run: () => {
        if (onModes()) a.run();
      },
    });
    return { new: gate(acts.new), duplicate: gate(acts.duplicate), delete: gate(acts.delete) };
  }

  mount(container?: HTMLElement): void {
    if (container) {
      this.container = container;
    }
    this.ensureInitialData();

    if (!this.mounted) {
      this.unsub = this.store.subscribe((kind) => {
        if (kind === 'player' || kind === 'workspace' || kind === 'resources') {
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
    this.spawn.dispose();
    this.container.innerHTML = '';
    this.mounted = false;
  }

  destroy(): void {
    this.unmount();
  }

  private ensureInitialData(): void {
    if (!this.store.entities.player) {
      this.store.entities.player = {
        GiveItemsOnStart: [
          { ID: 'survival_drill', Count: 1, PutIn: 'hand', SlotId: 0 },
          { ID: 'oxygen_canister', Count: 3, PutIn: 'inventory', SlotId: -1 },
        ],
        SpawnSettings: {
          PreferredSpawnBiome: '',
          MinDistanceFromCenter: 0,
          MaxDistanceFromCenter: 0,
          MinAsteroidRadius: 24,
          ExcludedAsteroids: [],
          HealthOnSpawn: 100,
          PowerOnSpawn: 100,
          OxygenOnSpawn: 100,
        },
      };
    }
    if (!this.store.entities.gameModes || this.store.entities.gameModes.length === 0) {
      this.store.entities.gameModes = [
        {
          Id: 0,
          Key: 'survival',
          Name: 'Survival',
          Tag: 'S',
          TagColor: '#4E9A4A',
          Rules: createDefaultSurvivalRules(),
        },
        {
          Id: 1,
          Key: 'creative',
          Name: 'Creative',
          Tag: 'C',
          TagColor: '#3F7CC4',
          Rules: createDefaultCreativeRules(),
        },
      ];
    }
    this.store.seedMissingEntityBaselines();
  }

  render(): void {
    this.ensureInitialData();
    this.container.innerHTML = `
      <div class="player-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--panel);color:var(--text);">
        <!-- Panel Header -->
        <div class="player-topbar dcc-subbar" style="justify-content:space-between;">
          <div class="player-subtabs" style="display:flex;gap:4px;">
            <button type="button" id="pl-tab-spawn" class="${this.currentSubtab === 'spawn' ? 'active' : ''}" style="padding:2px 10px;border:1px solid ${this.currentSubtab === 'spawn' ? 'var(--accent)' : 'var(--line2)'};background:${this.currentSubtab === 'spawn' ? 'var(--sel)' : 'var(--panel3)'};color:${this.currentSubtab === 'spawn' ? 'var(--accent)' : 'var(--text)'};font-weight:600;font-size:11px;">Player Spawn &amp; Starting Inventory</button>
            <button type="button" id="pl-tab-modes" class="${this.currentSubtab === 'game_modes' ? 'active' : ''}" style="padding:2px 10px;border:1px solid ${this.currentSubtab === 'game_modes' ? 'var(--accent)' : 'var(--line2)'};background:${this.currentSubtab === 'game_modes' ? 'var(--sel)' : 'var(--panel3)'};color:${this.currentSubtab === 'game_modes' ? 'var(--accent)' : 'var(--text)'};font-weight:600;font-size:11px;">Game Modes Rules</button>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="pl-raw-json-btn">{ } Raw JSON</button>
          </div>
        </div>

        <!-- Body Content: the open tab's panel draws here -->
        <div class="player-content-body" style="flex:1;overflow:hidden;display:flex;min-height:0;"></div>
      </div>
    `;

    this.bindEvents();
    const body = this.container.querySelector<HTMLElement>('.player-content-body');
    if (!body) return;
    if (this.currentSubtab === 'spawn') {
      this.spawn.render(body);
    } else {
      this.spawn.hide();
      this.modes.render(body);
    }
  }

  private bindEvents(): void {
    // Subtab navigation
    const spawnTabBtn = this.container.querySelector('#pl-tab-spawn') as HTMLElement | null;
    const modesTabBtn = this.container.querySelector('#pl-tab-modes') as HTMLElement | null;

    spawnTabBtn?.addEventListener('click', () => {
      this.currentSubtab = 'spawn';
      this.render();
    });
    modesTabBtn?.addEventListener('click', () => {
      this.currentSubtab = 'game_modes';
      this.render();
    });

    // Raw JSON modal
    const rawBtn = this.container.querySelector('#pl-raw-json-btn') as HTMLElement | null;
    rawBtn?.addEventListener('click', () => this.openRawJson());
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    if (this.currentSubtab === 'spawn') this.spawn.openRawJson();
    else this.modes.openRawJson();

  }
}
