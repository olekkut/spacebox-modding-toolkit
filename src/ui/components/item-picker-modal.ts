import { iconSvg } from './icons';
import { escapeHtml } from '../../core/syntax-highlight';
// ItemPickerModal: Interactive modal dialog for browsing and selecting blocks, items,
// projectiles, sounds, and loot drop tables from the loaded GameSet context.

import type { StudioStore } from '../studio-store';

export type CatalogFilterKind = 'item' | 'block' | 'item_or_block' | 'projectile' | 'sound' | 'loot';

export interface ItemPickerItem {
  id: string;
  name: string;
  kind: 'item' | 'block' | 'projectile' | 'sound' | 'loot';
  category?: string;
  iconUrl?: string;
  description?: string;
  subtitle?: string;
}

export interface ItemPickerOptions {
  store: StudioStore;
  targetKind?: CatalogFilterKind; // Default 'item_or_block'
  title?: string;
  currentId?: string;
  allowNone?: boolean; // If true, provides "None" option to clear selection
}

export class ItemPickerModal {
  private options: ItemPickerOptions;
  private selectedId: string | null = null;
  private modalEl: HTMLElement | null = null;
  private resolveFn: ((val: string | null) => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private allItems: ItemPickerItem[] = [];
  private currentTab = 'all';
  private searchQuery = '';

  static pick(options: ItemPickerOptions): Promise<string | null> {
    const modal = new ItemPickerModal(options);
    return modal.open();
  }

  constructor(options: ItemPickerOptions) {
    this.options = {
      targetKind: 'item_or_block',
      ...options,
    };
    this.selectedId = options.currentId ?? null;
    this.collectItems();
  }

  private collectItems(): void {
    const store = this.options.store;
    const kind = this.options.targetKind ?? 'item_or_block';
    const items: ItemPickerItem[] = [];

    // Blocks
    if (kind === 'block' || kind === 'item_or_block') {
      const blocks = store.getAvailableBlocks();
      for (const b of blocks) {
        items.push({
          id: b.id,
          name: b.name,
          kind: 'block',
          category: b.category,
          iconUrl: b.iconUrl,
        });
      }
    }

    // Items
    if (kind === 'item' || kind === 'item_or_block') {
      const itms = store.getAvailableItems();
      for (const it of itms) {
        items.push({
          id: it.id,
          name: it.name,
          kind: 'item',
          category: it.category,
          iconUrl: it.iconUrl,
        });
      }
    }

    // Projectiles
    if (kind === 'projectile') {
      const projs = store.getAvailableProjectiles();
      for (const p of projs) {
        items.push({
          id: p.id,
          name: p.name,
          kind: 'projectile',
        });
      }
    }

    // Sounds
    if (kind === 'sound') {
      const snds = store.getAvailableSounds();
      for (const s of snds) {
        items.push({
          id: s,
          name: s,
          kind: 'sound',
        });
      }
    }

    // Loot Tables
    if (kind === 'loot') {
      const loots = store.getAvailableLootTables();
      for (const l of loots) {
        items.push({
          id: l,
          name: l,
          kind: 'loot',
        });
      }
    }

    this.allItems = items;
  }

  open(): Promise<string | null> {
    return new Promise((resolve) => {
      this.resolveFn = resolve;
      this.render();
    });
  }

  private filterItems(): ItemPickerItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.allItems.filter((it) => {
      if (this.currentTab !== 'all' && it.kind !== this.currentTab) {
        return false;
      }
      if (!q) return true;
      return (
        it.id.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        (it.category && it.category.toLowerCase().includes(q))
      );
    });
  }

  private render(): void {
    this.destroy();

    const wrap = document.createElement('div');
    wrap.className = 'st-modal st-picker-modal show';
    wrap.style.display = 'flex';
    wrap.style.alignItems = 'center';
    wrap.style.justifyContent = 'center';
    wrap.style.position = 'fixed';
    wrap.style.inset = '0';
    wrap.style.background = '#000a';
    wrap.style.zIndex = '120';
    this.modalEl = wrap;

    const card = document.createElement('div');
    card.className = 'st-cardbox st-picker-cardbox';
    card.style.width = 'min(740px, calc(100vw - 32px))';
    card.style.maxHeight = '85vh';
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.gap = '10px';

    // Header
    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.innerHTML = `
      <h2 style="margin:0;font-size:15px;color:var(--accent,#e8a321);">${escapeHtml(this.options.title || 'Select Item or Block')}</h2>
    `;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'st-picker-close';
    closeBtn.innerHTML = '&times;';
    closeBtn.style.fontSize = '18px';
    closeBtn.style.padding = '0 6px';
    closeBtn.addEventListener('click', () => this.cancel());
    head.appendChild(closeBtn);
    card.appendChild(head);

    // Search bar & Tabs
    const searchBar = document.createElement('div');
    searchBar.className = 'st-picker-searchbar';
    searchBar.style.display = 'flex';
    searchBar.style.gap = '8px';
    searchBar.style.alignItems = 'center';

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'st-picker-search';
    searchInput.placeholder = 'Search by name, ID, or category...';
    searchInput.value = this.searchQuery;
    searchInput.style.flex = '1';
    searchInput.style.padding = '6px 10px';
    searchInput.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      this.renderGrid(gridEl, confirmBtn, selSummary);
    });
    searchBar.appendChild(searchInput);

    // Filter Tabs
    const kind = this.options.targetKind ?? 'item_or_block';
    if (kind === 'item_or_block') {
      const seg = document.createElement('div');
      seg.className = 'seg st-picker-tabs';
      const tabs: { id: string; label: string }[] = [
        { id: 'all', label: 'All' },
        { id: 'block', label: 'Blocks' },
        { id: 'item', label: 'Items' },
      ];
      for (const tab of tabs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = tab.label;
        btn.className = this.currentTab === tab.id ? 'on' : '';
        btn.addEventListener('click', () => {
          this.currentTab = tab.id;
          for (const c of Array.from(seg.children)) c.classList.remove('on');
          btn.classList.add('on');
          this.renderGrid(gridEl, confirmBtn, selSummary);
        });
        seg.appendChild(btn);
      }
      searchBar.appendChild(seg);
    }
    card.appendChild(searchBar);

    // Items Grid
    const gridEl = document.createElement('div');
    gridEl.className = 'st-picker-grid';
    gridEl.style.flex = '1';
    gridEl.style.overflowY = 'auto';
    gridEl.style.maxHeight = '50vh';
    gridEl.style.display = 'grid';
    gridEl.style.gridTemplateColumns = 'repeat(auto-fill, minmax(130px, 1fr))';
    gridEl.style.gap = '8px';
    gridEl.style.padding = '4px';
    card.appendChild(gridEl);

    // Footer Selection & Action Bar
    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.justifyContent = 'space-between';
    footer.style.alignItems = 'center';
    footer.style.paddingTop = '8px';
    footer.style.borderTop = '1px solid var(--line,#262f40)';

    const selSummary = document.createElement('div');
    selSummary.className = 'st-picker-selection mono';
    selSummary.style.fontSize = '12px';
    footer.appendChild(selSummary);

    const btnGroup = document.createElement('div');
    btnGroup.style.display = 'flex';
    btnGroup.style.gap = '6px';

    if (this.options.allowNone) {
      const noneBtn = document.createElement('button');
      noneBtn.type = 'button';
      noneBtn.className = 'st-picker-none';
      noneBtn.textContent = 'Clear (None)';
      noneBtn.addEventListener('click', () => {
        this.finish(null);
      });
      btnGroup.appendChild(noneBtn);
    }

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'st-picker-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => this.cancel());
    btnGroup.appendChild(cancelBtn);

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'primary st-picker-confirm';
    confirmBtn.textContent = 'Select';
    confirmBtn.disabled = !this.selectedId;
    confirmBtn.addEventListener('click', () => {
      this.finish(this.selectedId);
    });
    btnGroup.appendChild(confirmBtn);

    footer.appendChild(btnGroup);
    card.appendChild(footer);

    wrap.appendChild(card);
    document.body.appendChild(wrap);

    // Initial grid render
    this.renderGrid(gridEl, confirmBtn, selSummary);
    this.focusTimer = setTimeout(() => {
      this.focusTimer = null;
      searchInput.focus?.();
    }, 50);

    // Keydown handlers
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
    }
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.cancel();
      } else if (e.key === 'Enter' && this.selectedId) {
        this.finish(this.selectedId);
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  private renderGrid(
    gridEl: HTMLElement,
    confirmBtn: HTMLButtonElement,
    selSummary: HTMLElement
  ): void {
    gridEl.innerHTML = '';
    const filtered = this.filterItems();

    selSummary.innerHTML = this.selectedId
      ? `Selected: <b style="color:var(--accent,#e8a321);">${escapeHtml(this.selectedId)}</b>`
      : 'Selected: <span class="muted">- none -</span>';

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:24px;color:var(--dim,#8390a8);">
          No matching items or blocks found.
        </div>
      `;
      return;
    }

    for (const it of filtered) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `st-picker-card ${it.id === this.selectedId ? 'on' : ''}`;
      card.style.display = 'flex';
      card.style.flexDirection = 'column';
      card.style.alignItems = 'center';
      card.style.textAlign = 'center';
      card.style.padding = '8px 6px';
      card.style.borderRadius = '4px';
      card.style.background = it.id === this.selectedId ? 'var(--sel,#2f2410)' : 'var(--panel2,#171d29)';
      card.style.border = it.id === this.selectedId ? '1px solid var(--accent,#e8a321)' : '1px solid var(--line,#262f40)';
      card.style.cursor = 'pointer';
      card.style.gap = '4px';

      // Thumbnail / Icon
      if (it.iconUrl) {
        const img = document.createElement('img');
        img.src = it.iconUrl;
        img.className = 'st-picker-img';
        img.style.width = '32px';
        img.style.height = '32px';
        img.style.objectFit = 'contain';
        img.style.imageRendering = 'pixelated';
        card.appendChild(img);
      } else {
        const placeholder = document.createElement('div');
        placeholder.style.width = '32px';
        placeholder.style.height = '32px';
        placeholder.style.background = 'var(--panel3,#1e2634)';
        placeholder.style.borderRadius = '4px';
        placeholder.style.display = 'flex';
        placeholder.style.alignItems = 'center';
        placeholder.style.justifyContent = 'center';
        placeholder.style.fontSize = '10px';
        placeholder.style.color = 'var(--dim,#8390a8)';
        placeholder.innerHTML = iconSvg(it.kind === 'block' ? 'cube' : it.kind === 'sound' ? 'fileAudio' : 'fileImage', 14);
        card.appendChild(placeholder);
      }

      // Name & ID
      const nameEl = document.createElement('span');
      nameEl.style.fontSize = '11px';
      nameEl.style.fontWeight = '500';
      nameEl.style.color = 'var(--text,#d5dceb)';
      nameEl.style.overflow = 'hidden';
      nameEl.style.textOverflow = 'ellipsis';
      nameEl.style.whiteSpace = 'nowrap';
      nameEl.style.width = '100%';
      nameEl.textContent = it.name;
      card.appendChild(nameEl);

      const idEl = document.createElement('span');
      idEl.className = 'mono muted';
      idEl.style.fontSize = '9px';
      idEl.style.overflow = 'hidden';
      idEl.style.textOverflow = 'ellipsis';
      idEl.style.whiteSpace = 'nowrap';
      idEl.style.width = '100%';
      idEl.textContent = it.id;
      card.appendChild(idEl);

      card.addEventListener('click', () => {
        this.selectedId = it.id;
        confirmBtn.disabled = false;
        for (const c of Array.from(gridEl.children) as HTMLElement[]) {
          c.classList.remove('on');
          c.style.background = 'var(--panel2,#171d29)';
          c.style.border = '1px solid var(--line,#262f40)';
        }
        card.classList.add('on');
        card.style.background = 'var(--sel,#2f2410)';
        card.style.border = '1px solid var(--accent,#e8a321)';
        selSummary.innerHTML = `Selected: <b style="color:var(--accent,#e8a321);">${escapeHtml(this.selectedId)}</b>`;
      });

      card.addEventListener('dblclick', () => {
        this.selectedId = it.id;
        this.finish(it.id);
      });

      gridEl.appendChild(card);
    }
  }

  private finish(id: string | null): void {
    const fn = this.resolveFn;
    this.resolveFn = null;
    this.destroy();
    fn?.(id);
  }

  private cancel(): void {
    const fn = this.resolveFn;
    this.resolveFn = null;
    this.destroy();
    fn?.(null);
  }

  destroy(): void {
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
    if (this.modalEl) {
      this.modalEl.remove();
      this.modalEl = null;
    }
  }
}
