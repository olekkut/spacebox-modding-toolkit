// Lightweight autocomplete popover for text inputs, with optional 16x16 pixelated thumbnails.
import type { StudioStore } from '../studio-store';
import { refChipHtml } from './ref-chip';
import { iconSvg } from './icons';

export interface AutocompleteOption {
  value: string;
  label?: string;
  iconUrl?: string;
}

export interface AutocompleteOptions {
  getOptions: () => AutocompleteOption[];
  onPick?: (value: string) => void;
  maxResults?: number;
}

/** Ranks options: prefix matches first, then substring matches, both case-insensitive and alphabetical. */
export function filterAutocomplete(options: AutocompleteOption[], query: string, max = 60): AutocompleteOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options.slice(0, max);
  const starts: AutocompleteOption[] = [];
  const contains: AutocompleteOption[] = [];
  for (const o of options) {
    const hay = `${o.value} ${o.label ?? ''}`.toLowerCase();
    if (o.value.toLowerCase().startsWith(q)) starts.push(o);
    else if (hay.includes(q)) contains.push(o);
  }
  const byValue = (a: AutocompleteOption, b: AutocompleteOption) => a.value.localeCompare(b.value);
  return [...starts.sort(byValue), ...contains.sort(byValue)].slice(0, max);
}

export class Autocomplete {
  private pop: HTMLElement | null = null;
  private results: AutocompleteOption[] = [];
  private active = 0;
  private readonly handlers: Array<[string, EventListener]> = [];

  constructor(private readonly input: HTMLInputElement, private readonly opts: AutocompleteOptions) {
    this.on('input', () => this.open());
    this.on('focus', () => this.open());
    this.on('blur', () => setTimeout(() => this.close(), 120));
    this.on('keydown', (e) => this.onKey(e as KeyboardEvent));
  }

  private on(type: string, fn: EventListener): void {
    this.input.addEventListener(type, fn);
    this.handlers.push([type, fn]);
  }

  private open(): void {
    this.results = filterAutocomplete(this.opts.getOptions(), this.input.value, this.opts.maxResults ?? 60);
    if (this.results.length === 0) { this.close(); return; }
    if (!this.pop) {
      this.pop = document.createElement('div');
      this.pop.className = 'ac-popover';
      this.pop.style.cssText =
        'position:fixed;z-index:10000;max-height:240px;overflow-y:auto;background:var(--panel2,#25252a);border:1px solid var(--line2,#383842);box-shadow:0 4px 12px rgba(0,0,0,.5);font-size:11px;';
      document.body.appendChild(this.pop);
    }
    this.active = 0;
    this.render();
    this.watch();
    const r = this.input.getBoundingClientRect();
    this.pop.style.left = `${Math.max(0, Math.min(r.left, window.innerWidth - 200))}px`;
    this.pop.style.minWidth = `${Math.max(180, r.width)}px`;
    // Open upward when the space below the input is too small (inputs docked at the bottom of the window).
    const h = Math.min(240, this.pop.scrollHeight || 240);
    const below = window.innerHeight - r.bottom;
    if (below < h + 8 && r.top > below) {
      this.pop.style.top = '';
      this.pop.style.bottom = `${window.innerHeight - r.top + 1}px`;
      this.pop.style.maxHeight = `${Math.min(240, r.top - 8)}px`;
    } else {
      this.pop.style.bottom = '';
      this.pop.style.top = `${r.bottom + 1}px`;
      this.pop.style.maxHeight = `${Math.min(240, below - 8)}px`;
    }
  }

  private watchId = 0;

  /** Closes the popover when its input is removed by a re-render or loses focus without a blur event. */
  private watch(): void {
    if (this.watchId || typeof requestAnimationFrame === 'undefined') return;
    const tick = () => {
      this.watchId = 0;
      if (!this.pop) return;
      if (!this.input.isConnected || document.activeElement !== this.input) { this.close(); return; }
      this.watchId = requestAnimationFrame(tick);
    };
    this.watchId = requestAnimationFrame(tick);
  }

  private render(): void {
    if (!this.pop) return;
    this.pop.innerHTML = '';
    this.results.forEach((o, i) => {
      const row = document.createElement('div');
      row.className = `ac-row${i === this.active ? ' sel' : ''}`;
      row.dataset.value = o.value;
      row.style.cssText = `display:flex;align-items:center;gap:6px;padding:2px 6px;cursor:pointer;color:var(--text,#dcdce0);${i === this.active ? 'background:var(--sel,#2c2218);' : ''}`;
      if (o.iconUrl) {
        const img = document.createElement('img');
        img.src = o.iconUrl;
        img.width = 16;
        img.height = 16;
        img.style.cssText = 'width:16px;height:16px;image-rendering:pixelated;flex-shrink:0;';
        row.appendChild(img);
      } else {
        const sp = document.createElement('span');
        sp.style.cssText = 'width:16px;height:16px;flex-shrink:0;';
        row.appendChild(sp);
      }
      const t = document.createElement('span');
      t.textContent = o.label && o.label !== o.value ? `${o.value}  ${o.label}` : o.value;
      row.appendChild(t);
      row.addEventListener('mousedown', (e) => { e.preventDefault(); this.pick(o.value); });
      this.pop!.appendChild(row);
    });
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.pop) return;
    if (e.key === 'ArrowDown') { this.active = Math.min(this.results.length - 1, this.active + 1); this.render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { this.active = Math.max(0, this.active - 1); this.render(); e.preventDefault(); }
    else if (e.key === 'Enter' && this.results[this.active]) { this.pick(this.results[this.active]!.value); e.preventDefault(); }
    else if (e.key === 'Escape') this.close();
  }

  private pick(value: string): void {
    this.input.value = value;
    this.input.dispatchEvent(new Event('input', { bubbles: true }));
    this.opts.onPick?.(value);
    this.close();
  }

  close(): void {
    this.pop?.remove();
    this.pop = null;
  }

  destroy(): void {
    this.close();
    for (const [t, fn] of this.handlers) this.input.removeEventListener(t, fn);
    this.handlers.length = 0;
  }
}

export type IdKind = 'texture' | 'item_or_block' | 'item' | 'block' | 'projectile' | 'sound' | 'model' | 'loot';

/** Autocomplete for a text input, with candidates drawn from the loaded GameSet. */
export function attachIdAutocomplete(input: HTMLInputElement, store: StudioStore, kind: IdKind, onPick?: (v: string) => void): Autocomplete {
  const getOptions = (): AutocompleteOption[] => {
    switch (kind) {
      case 'texture':
        return Array.from(store.entities.blockTextures.keys()).map((k) => ({ value: k, iconUrl: store.getBlockTextureUrl(k) }));
      case 'item':
        return store.getAvailableItems().map((i) => ({ value: i.id, label: i.name, iconUrl: i.iconUrl }));
      case 'block':
        return store.getAvailableBlocks().map((b) => ({ value: b.id, label: b.name, iconUrl: b.iconUrl }));
      case 'item_or_block':
        return [
          ...store.getAvailableBlocks().map((b) => ({ value: b.id, label: b.name, iconUrl: b.iconUrl })),
          ...store.getAvailableItems().map((i) => ({ value: i.id, label: i.name, iconUrl: i.iconUrl })),
        ];
      case 'projectile':
        return store.getAvailableProjectiles().map((p) => ({ value: p.id }));
      case 'sound':
        return store.getAvailableSounds().map((s) => ({ value: s }));
      case 'loot':
        return store.getAvailableLootTables().map((l) => ({ value: l }));
      case 'model':
        return Array.from(store.entities.mobAssets.keys()).filter((k) => /\.obj$/i.test(k)).map((k) => ({ value: k }));
    }
  };
  input.dataset.acBound = '1';
  return new Autocomplete(input, { getOptions, onPick });
}

const ID_RULES: Array<[RegExp, IdKind]> = [
  [/-(sound|snd(-[a-z]+)?)(-in)?$/i, 'sound'],
  [/(^|-)proj(ectile)?(-in)?$/i, 'projectile'],
  [/-loot(-in)?$/i, 'loot'],
  [/-model-in$/i, 'model'],
  [/(item(-id)?-in|-item|prod-item|-icon(-in)?|reward-item-in)$/i, 'item_or_block'],
];

const CLASS_RULES: Array<[RegExp, IdKind]> = [
  [/(^|\s)blk-face-input(\s|$)/, 'texture'],
  [/(^|\s)(rcp-ing-item|dis-prod-item-in|lt-entry-id-in|gen-layer-item|gen-layer-fill|gen-vein-block)(\s|$)/, 'item_or_block'],
];

/** Which kind of reference an input holds, from its `data-ref` attribute, its id or its class; null for ordinary inputs. */
export function refKindForInput(id: string, dataRef?: string, className = ''): IdKind | null {
  if (dataRef) return dataRef as IdKind;
  if (id === 'blk-drop') return 'item_or_block';
  for (const [re, kind] of CLASS_RULES) if (re.test(className)) return kind;
  if (!id) return null;
  for (const [re, kind] of ID_RULES) if (re.test(id)) return kind;
  return null;
}

/**
 * Decorates every reference input under `root` (now and after later re-renders): a small icon chip and an
 * autocomplete popover. Safe to call once per workspace shell; does nothing where MutationObserver is missing.
 */
export function installRefDecorations(root: HTMLElement, store: StudioStore): () => void {
  const done = new WeakSet<Element>();
  const acs: Autocomplete[] = [];
  const iconUrl = (kind: IdKind, v: string): string => {
    if (!v) return '';
    if (kind === 'texture') return store.getBlockTextureUrl(v);
    return store.getIconUrl(v);
  };
  const decorate = (input: HTMLInputElement) => {
    if (done.has(input) || input.type !== 'text') return;
    const kind = refKindForInput(input.id, input.dataset.ref, input.className);
    if (!kind) return;
    done.add(input);
    if (input.dataset.acBound !== '1') acs.push(attachIdAutocomplete(input, store, kind));
    if (kind === 'model') return;
    const parent = input.parentElement;
    if (!parent) return;

    if (kind === 'texture' || kind === 'item' || kind === 'block' || kind === 'item_or_block') {
      // 16x16 pixelated icon of the referenced texture/item/block, drawn inside the left edge of the input box.
      const wrap = document.createElement('span');
      wrap.className = 'dcc-input-wrap';
      wrap.style.cssText = 'position:relative;display:inline-flex;align-items:center;flex:1;min-width:0;';
      const img = document.createElement('img');
      img.className = 'dcc-input-icon';
      img.width = 16;
      img.height = 16;
      img.alt = '';
      img.style.cssText = 'position:absolute;left:4px;width:16px;height:16px;image-rendering:pixelated;pointer-events:none;';
      parent.insertBefore(wrap, input);
      wrap.appendChild(input);
      wrap.appendChild(img);
      input.style.paddingLeft = '24px';
      input.style.width = '100%';
      const paint = () => {
        const url = iconUrl(kind, input.value.trim());
        if (url) { img.src = url; img.style.visibility = 'visible'; } else img.style.visibility = 'hidden';
      };
      paint();
      input.addEventListener('input', paint);
      input.addEventListener('change', paint);
      return;
    }

    if (kind === 'sound') {
      // Clickable speaker next to every sound field: plays the referenced sound.
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dcc-speaker-btn dcc-icon-btn';
      btn.title = 'Play sound';
      btn.innerHTML = iconSvg('sound', 13);
      btn.style.cssText = 'cursor:pointer;pointer-events:auto;flex-shrink:0;margin-left:4px;padding:1px 4px;';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        void store.playSoundKey(input.value);
      });
      input.insertAdjacentElement?.('afterend', btn) ?? parent.appendChild(btn);
      return;
    }

    // Projectiles and loot tables have no image: keep a small text chip.
    const slot = document.createElement('span');
    slot.className = 'ref-chip-slot';
    slot.style.cssText = 'display:inline-flex;align-items:center;margin-right:4px;flex-shrink:0;';
    const paint = () => {
      const v = input.value.trim();
      slot.innerHTML = v ? refChipHtml(store, kind, v, { showId: false }) : '';
    };
    paint();
    input.addEventListener('input', paint);
    input.addEventListener('change', paint);
    parent.insertBefore(slot, input);
  };
  const scan = () => root.querySelectorAll<HTMLInputElement>('input[type="text"]').forEach(decorate);
  scan();
  if (typeof MutationObserver === 'undefined') return () => {};
  let queued = false;
  const mo = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; scan(); });
  });
  mo.observe(root, { childList: true, subtree: true });
  return () => { mo.disconnect(); acs.forEach((a) => a.destroy()); };
}
