// RecipesPanel: Crafting Blueprints, Machine Processing Recipes, and Categories Layout Editor.
// Milestone 3 — Feature 10.

import { escapeHtml } from '../../core/syntax-highlight';
import { bindStopClick } from '../components/stop-click';
import { linkPropLabels } from '../components/prop-labels';
import type { BlueprintJSON, MachineRecipeCatalog } from '../../core/recipes';
import { StudioStore } from '../studio-store';
import type { EntryActions } from '../mod/mod-state';
import type { ModHubCallbacks } from '../mod-hub-types';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { installFieldTooltips } from '../components/field-help-tooltip';
import { CraftingRecipesPanel } from './recipes/crafting-recipes-panel';
import { ProcessingRecipesPanel } from './recipes/processing-recipes-panel';
import { RecipeCategoriesPanel } from './recipes/recipe-categories-panel';
import type { RecipesContext } from './recipes/recipes-shared';
import {
  createLazyMediaHydrator,
  mountInlineProgress,
  type LazyMediaHydrator,
} from '../components/progress-bar';

export type RecipesSubtab = 'crafting' | 'processing' | 'categories';


export class RecipesPanel {
  private container: HTMLElement;
  private store: StudioStore;

  private currentSubtab: RecipesSubtab = 'crafting';
  /** One panel per tab; all three live as long as the section, so each keeps its selection and filters. */
  private readonly crafting: CraftingRecipesPanel;
  private readonly processing: ProcessingRecipesPanel;
  private readonly categories: RecipeCategoriesPanel;


  private unsub: (() => void) | null = null;
  private unsubProgress: (() => void) | null = null;
  private readonly progress: RecipesContext['progress'] = { handle: null, complete: true };
  private iconHydrator: LazyMediaHydrator | null = null;
  private storeRev = 0;
  private renderedDomKey = '';
  private mounted = false;
  private destroyed = false;

  constructor(container: HTMLElement, store: StudioStore, cb: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    const host = this;
    const ctx: RecipesContext = {
      store,
      cb,
      progress: this.progress,
      get destroyed() {
        return host.destroyed;
      },
      get storeRev() {
        return host.storeRev;
      },
      observeIcon: (slot) => this.iconHydrator?.observe(slot),
      markRendered: () => {
        this.renderedDomKey = this.computeDomKey();
      },
      render: () => this.render(),
    };
    this.crafting = new CraftingRecipesPanel(ctx);
    this.processing = new ProcessingRecipesPanel(ctx);
    this.categories = new RecipeCategoriesPanel(ctx);
  }

  /** The open tab's panel. */
  private tab(): CraftingRecipesPanel | ProcessingRecipesPanel | RecipeCategoriesPanel {
    return this.currentSubtab === 'crafting' ? this.crafting : this.currentSubtab === 'processing' ? this.processing : this.categories;
  }

  /**
   * List actions for the ribbon and the command search: those of the open tab's list, like the buttons above it.
   */
  entryActions(): EntryActions {
    return this.tab().entryActions();
  }

  mount(container?: HTMLElement): void {
    if (container) {
      this.container = container;
    }
    this.destroyed = false;
    this.ensureInitialData();

    if (!this.mounted) {
      this.unsub = this.store.subscribe((kind) => {
        if (kind !== 'saved') {
          this.storeRev++;
        }
        if (kind === 'recipe' || kind === 'workspace') {
          if (this.container.dataset?.hubHidden === '1') {
            this.renderedDomKey = '';
            return;
          }
          this.render();
        }
      });
      this.mounted = true;
    }
    this.render();
  }

  private computeDomKey(): string {
    return [
      this.storeRev,
      this.currentSubtab,
      this.store.entities.blueprints.size,
      this.store.entities.machineRecipes.size,
      this.store.entities.categories?.Categories.length ?? 0,
      this.crafting.domKey(),
      this.processing.domKey(),
      this.categories.domKey(),
    ].join('|');
  }

  activateCached(): boolean {
    if (this.destroyed || !this.mounted || this.container.children.length === 0 || !this.progress.complete) {
      return false;
    }
    return this.renderedDomKey === this.computeDomKey();
  }

  unmount(): void {
    this.destroyed = true;
    this.renderedDomKey = '';
    this.progress.handle?.cancel();
    this.progress.handle = null;
    this.iconHydrator?.disconnect();
    this.iconHydrator = null;
    if (this.unsubProgress) {
      this.unsubProgress();
      this.unsubProgress = null;
    }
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

  setSubtab(tab: RecipesSubtab): void {
    this.currentSubtab = tab;
    this.render();
  }

  getSubtab(): RecipesSubtab {
    return this.currentSubtab;
  }

  private ensureInitialData(): void {
    // 1. Ensure default blueprint if none exist
    if (this.store.entities.blueprints.size === 0) {
      const defaultBp: BlueprintJSON = {
        Product: { Item: 'hull_iron', Quantity: 1 },
        Ingredients: [{ Item: 'iron_plate', Quantity: 2 }],
        Category: 'Blocks',
      };
      this.store.entities.blueprints.set('hull_iron', defaultBp);
    }

    // 2. Ensure default machine recipes if none exist
    if (this.store.entities.machineRecipes.size === 0) {
      const furnaceCatalog: MachineRecipeCatalog = {
        Type: 'furnace',
        Recipes: [
          {
            DurationSec: 4.5,
            Ingredient: { Item: 'iron_ore', Quantity: 1 },
            Product: { Item: 'iron_ingot', Quantity: 1 },
          },
          {
            DurationSec: 6.0,
            Ingredient: { Item: 'titanium_ore', Quantity: 2 },
            Product: { Item: 'titanium_ingot', Quantity: 1 },
          },
        ],
      };
      const crusherCatalog: MachineRecipeCatalog = {
        Type: 'crusher',
        Recipes: [
          {
            DurationSec: 3.0,
            Ingredient: { Item: 'stone', Quantity: 2 },
            Product: { Item: 'gravel', Quantity: 1 },
          },
        ],
      };
      this.store.entities.machineRecipes.set('furnace', furnaceCatalog);
      this.store.entities.machineRecipes.set('crusher', crusherCatalog);
    }

    // 3. Ensure default categories if null
    if (!this.store.entities.categories || !this.store.entities.categories.Categories) {
      this.store.entities.categories = {
        Categories: [
          { Id: 'blocks_hull', Name: 'Hulls & Armor', Icon: 'icon_hull', Row: 1, Group: 'Blocks' },
          { Id: 'blocks_tech', Name: 'Machinery & Power', Icon: 'icon_power', Row: 1, Group: 'Blocks' },
          { Id: 'blocks_decor', Name: 'Interior & Lights', Icon: 'icon_light', Row: 2, Group: 'Blocks' },
          { Id: 'items_weapons', Name: 'Weapons & Ammo', Icon: 'icon_gun', Row: 1, Group: 'Items' },
          { Id: 'items_tools', Name: 'Drills & Tools', Icon: 'icon_drill', Row: 2, Group: 'Items' },
          { Id: 'ships_shuttle', Name: 'Small Craft', Icon: 'icon_ship', Row: 1, Group: 'Ships' },
        ],
      };
    }
    this.crafting.ensureSelection();
    this.processing.ensureSelection();
    this.categories.ensureSelection();
    this.store.seedMissingEntityBaselines();
  }

  render(): void {
    this.progress.handle?.cancel();
    this.progress.handle = null;
    this.iconHydrator?.disconnect();
    this.iconHydrator = null;
    this.ensureInitialData();

    this.container.innerHTML = `
      <div class="recipes-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);position:relative;">
        <!-- Topbar Navigation -->
        <div class="recipes-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div class="recipes-subtabs" style="display:flex;gap:4px;">
            <button type="button" id="rcp-tab-crafting" class="${this.currentSubtab === 'crafting' ? 'active' : ''}" style="padding:3px 10px;border-radius:2px;border:1px solid ${this.currentSubtab === 'crafting' ? 'var(--accent)' : 'var(--line2)'};cursor:pointer;background:${this.currentSubtab === 'crafting' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);font-weight:600;font-size:11px;">Crafting (Blueprints)</button>
            <button type="button" id="rcp-tab-processing" class="${this.currentSubtab === 'processing' ? 'active' : ''}" style="padding:3px 10px;border-radius:2px;border:1px solid ${this.currentSubtab === 'processing' ? 'var(--accent)' : 'var(--line2)'};cursor:pointer;background:${this.currentSubtab === 'processing' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);font-weight:600;font-size:11px;">Processing (Machines)</button>
            <button type="button" id="rcp-tab-categories" class="${this.currentSubtab === 'categories' ? 'active' : ''}" style="padding:3px 10px;border-radius:2px;border:1px solid ${this.currentSubtab === 'categories' ? 'var(--accent)' : 'var(--line2)'};cursor:pointer;background:${this.currentSubtab === 'categories' ? 'var(--sel)' : 'var(--panel3)'};color:var(--text);font-weight:600;font-size:11px;">Categories Layout</button>
          </div>
          <div style="display:flex;gap:4px;">
            <button type="button" id="rcp-raw-json-btn" style="padding:3px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;">{ } Raw JSON</button>
          </div>
        </div>

        <!-- Body Content: the open tab's panel draws here -->
        <div class="recipes-content-body" style="flex:1;overflow:hidden;display:flex;"></div>
      </div>
    `;

    const body = this.container.querySelector<HTMLElement>('.recipes-content-body');
    const deferredWork = body ? this.tab().render(body) : null;

    this.unsubProgress?.();
    this.unsubProgress = mountInlineProgress(this.container, 'mh-sec-recipes');

    const scrollHost =
      (this.container.querySelector('.rcp-bp-list') as HTMLElement | null) ??
      (this.container.querySelector('.rcp-proc-list') as HTMLElement | null) ??
      this.container;
    this.iconHydrator = createLazyMediaHydrator({
      root: scrollHost,
      batchPerFrame: 5,
      idleBatch: 2,
      hydrate: (slotEl) => {
        if (this.destroyed) return;
        const iconId = slotEl.dataset.iconId;
        const sz = parseInt(slotEl.dataset.iconSize || '20', 10) || 20;
        if (!iconId) return;
        const url = this.store.getIconUrl(iconId);
        if (!url) return;
        slotEl.innerHTML = `<img src="${escapeHtml(url)}" alt="" width="${sz}" height="${sz}" style="width:${sz}px;height:${sz}px;image-rendering:pixelated;display:block;" />`;
        slotEl.style.background = 'transparent';
        slotEl.style.border = 'none';
      },
    });
    this.container.querySelectorAll<HTMLElement>('.rcp-lazy-icon').forEach((slot) => {
      this.iconHydrator?.observe(slot);
    });

    this.bindEvents();
    const schemaType =
      this.currentSubtab === 'crafting'
        ? 'BlueprintJSON'
        : this.currentSubtab === 'categories'
          ? 'CraftingCategory'
          : 'RecipeJSON';
    installFieldTooltips(this.container, () => this.store.fieldSchema, schemaType);

    if (deferredWork) {
      deferredWork();
    } else {
      this.progress.complete = true;
      this.renderedDomKey = this.computeDomKey();
    }
  }




  // ==========================================================================
  // Event Bindings
  // ==========================================================================

  private bindEvents(): void {
    bindStopClick(this.container);
    linkPropLabels(this.container);
    // Subtab Buttons
    this.container.querySelector('#rcp-tab-crafting')?.addEventListener('click', () => this.setSubtab('crafting'));
    this.container.querySelector('#rcp-tab-processing')?.addEventListener('click', () => this.setSubtab('processing'));
    this.container.querySelector('#rcp-tab-categories')?.addEventListener('click', () => this.setSubtab('categories'));

    // Raw JSON Modal
    this.container.querySelector('#rcp-raw-json-btn')?.addEventListener('click', () => this.openRawJson());

  }

  /** Opens the raw JSON editor for the open tab (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    const target = this.tab().rawJson();
    if (!target?.value) return;
    const modal = new RawJsonEditorComponent({
      title: target.filePath,
      filePath: target.filePath,
      initialValue: target.value,
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object') target.apply(parsed);
      },
    });
    modal.open();
  }

  // ==========================================================================
  // Store Mutation Helpers & Raw JSON Modal
  // ==========================================================================

}
