// RawJsonEditorComponent: Modal dialog or inline panel for viewing, syntax-validating,
// formatting, and applying loose-JSON edits for Spacebox GameSet entities.

import { parseLooseJson, serializeJson } from '../../core/json';
import { escapeHtml, highlightJsonHtml } from '../../core/syntax-highlight';
import { rememberFocus } from './dialog-focus';

export interface RawJsonEditorOptions {
  title?: string;
  filePath?: string;
  initialValue: unknown; // Object, array, or raw string
  readOnly?: boolean;
  isModal?: boolean; // Default true (modal), false for inline embedding
  container?: HTMLElement; // Required if isModal is false
  onApply?: (parsedValue: unknown, rawText: string) => void;
  onClose?: () => void;
}

export class RawJsonEditorComponent {
  private options: RawJsonEditorOptions;
  private rawText = '';
  private parsedValue: unknown = null;
  private hasSyntaxError = false;
  private errorMessage = '';
  private errorPosition: { line: number; col: number } | null = null;
  private modalEl: HTMLElement | null = null;
  private textareaEl: HTMLTextAreaElement | null = null;
  private highlightEl: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;
  private applyBtnEl: HTMLButtonElement | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private restoreFocus: (() => void) | null = null;

  constructor(options: RawJsonEditorOptions) {
    this.options = {
      isModal: true,
      readOnly: false,
      ...options,
    };
    this.initText(options.initialValue);
  }

  private initText(val: unknown): void {
    if (typeof val === 'string') {
      this.rawText = val;
    } else {
      this.rawText = serializeJson(val);
    }
    this.validateNow();
  }

  open(): void {
    if (this.options.isModal) {
      this.mount(document.body);
    } else if (this.options.container) {
      this.mount(this.options.container);
    }
  }

  mount(container?: HTMLElement): void {
    const parent = container ?? this.options.container ?? document.body;
    this.destroy();

    const isModal = this.options.isModal !== false;
    if (isModal) this.restoreFocus = rememberFocus();

    // Container / Modal element
    const wrap = document.createElement('div');
    if (isModal) {
      wrap.className = 'st-modal st-raw-json-modal show';
      wrap.style.display = 'flex';
      wrap.style.alignItems = 'center';
      wrap.style.justifyContent = 'center';
      wrap.style.position = 'fixed';
      wrap.style.inset = '0';
      wrap.style.background = '#000a';
      wrap.style.zIndex = '100';
      wrap.setAttribute?.('role', 'dialog');
      wrap.setAttribute?.('aria-modal', 'true');
      wrap.setAttribute?.('aria-label', this.options.title || 'Raw JSON Editor');
      wrap.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault?.();
        e.stopPropagation?.();
        this.requestClose();
      });
    } else {
      wrap.className = 'st-raw-json-inline';
    }
    this.modalEl = wrap;

    const card = document.createElement('div');
    card.className = 'st-cardbox st-raw-cardbox';
    card.style.width = isModal ? 'min(760px, calc(100vw - 32px))' : '100%';
    card.style.maxHeight = isModal ? '85vh' : '100%';
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.gap = '8px';

    // Header Toolbar
    const head = document.createElement('div');
    head.className = 'st-raw-toolbar';
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';

    const titleDiv = document.createElement('div');
    titleDiv.innerHTML = `
      <h3 style="margin:0;font-size:14px;color:var(--accent,#e8a321);">${escapeHtml(this.options.title || 'Raw JSON Editor')}</h3>
      ${this.options.filePath ? `<span class="muted mono" style="font-size:11px;color:var(--dim,#8390a8);">${escapeHtml(this.options.filePath)}</span>` : ''}
    `;
    head.appendChild(titleDiv);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'chips';
    actionsDiv.style.display = 'flex';
    actionsDiv.style.gap = '6px';

    const fmtBtn = document.createElement('button');
    fmtBtn.type = 'button';
    fmtBtn.className = 'st-raw-fmt';
    fmtBtn.textContent = 'Format';
    fmtBtn.title = 'Prettify JSON with 2-space indentation';
    fmtBtn.addEventListener('click', () => this.format());
    actionsDiv.appendChild(fmtBtn);

    const revBtn = document.createElement('button');
    revBtn.type = 'button';
    revBtn.className = 'st-raw-revert';
    revBtn.textContent = 'Revert';
    revBtn.title = 'Revert to initial state';
    revBtn.addEventListener('click', () => this.revert());
    actionsDiv.appendChild(revBtn);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'st-raw-copy';
    copyBtn.textContent = 'Copy';
    copyBtn.title = 'Copy JSON to clipboard';
    copyBtn.addEventListener('click', () => this.copy());
    actionsDiv.appendChild(copyBtn);

    if (!this.options.readOnly) {
      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'primary st-raw-apply';
      applyBtn.textContent = 'Apply';
      applyBtn.addEventListener('click', () => this.apply());
      this.applyBtnEl = applyBtn;
      actionsDiv.appendChild(applyBtn);
    }

    if (isModal) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'st-raw-close';
      closeBtn.innerHTML = '&times;';
      closeBtn.title = 'Close (Esc)';
      closeBtn.setAttribute?.('aria-label', 'Close');
      closeBtn.style.fontSize = '16px';
      closeBtn.style.padding = '0 6px';
      closeBtn.addEventListener('click', () => this.requestClose());
      actionsDiv.appendChild(closeBtn);
    }
    head.appendChild(actionsDiv);
    card.appendChild(head);

    // Status Banner
    const status = document.createElement('div');
    status.className = 'st-raw-status badge ok';
    status.style.fontSize = '11px';
    status.style.padding = '4px 8px';
    this.statusEl = status;
    card.appendChild(status);

    // Live Syntax-Highlighted JSON Editor (highlighted <pre> backdrop + transparent editable <textarea>)
    const editorHost = document.createElement('div');
    editorHost.className = 'st-rawjson-host';
    editorHost.style.position = 'relative';
    editorHost.style.flex = '1';
    editorHost.style.minHeight = isModal ? '380px' : '240px';
    editorHost.style.background = '#0a0d13';
    editorHost.style.border = '1px solid var(--line2,#333f55)';
    editorHost.style.borderRadius = '4px';
    editorHost.style.overflow = 'hidden';

    const pre = document.createElement('pre');
    pre.className = 'st-rawjson-hl mono';
    pre.setAttribute?.('aria-hidden', 'true');
    pre.style.position = 'absolute';
    pre.style.inset = '0';
    pre.style.margin = '0';
    pre.style.padding = '8px';
    pre.style.fontFamily = '"Cascadia Mono", Consolas, monospace';
    pre.style.fontSize = '12px';
    pre.style.lineHeight = '1.45';
    pre.style.whiteSpace = 'pre';
    pre.style.overflow = 'hidden';
    pre.style.pointerEvents = 'none';
    pre.style.color = '#d6deeb';
    pre.innerHTML = highlightJsonHtml(this.rawText) + '\n';
    this.highlightEl = pre;

    const ta = document.createElement('textarea');
    ta.className = 'st-rawjson mono';
    ta.spellcheck = false;
    ta.setAttribute?.('aria-label', 'JSON text');
    ta.wrap = 'off';
    ta.value = this.rawText;
    ta.readOnly = !!this.options.readOnly;
    ta.style.position = 'relative';
    ta.style.width = '100%';
    ta.style.height = '100%';
    ta.style.minHeight = isModal ? '380px' : '240px';
    ta.style.resize = 'none';
    ta.style.boxSizing = 'border-box';
    ta.style.fontFamily = '"Cascadia Mono", Consolas, monospace';
    ta.style.fontSize = '12px';
    ta.style.lineHeight = '1.45';
    ta.style.background = 'transparent';
    ta.style.color = 'transparent';
    ta.style.caretColor = '#e8a321';
    ta.style.border = '0';
    ta.style.padding = '8px';
    ta.style.whiteSpace = 'pre';
    ta.style.overflow = 'auto';

    const syncHighlight = () => {
      if (this.highlightEl) {
        this.highlightEl.innerHTML = highlightJsonHtml(ta.value) + '\n';
        this.highlightEl.scrollTop = ta.scrollTop;
        this.highlightEl.scrollLeft = ta.scrollLeft;
      }
    };
    ta.addEventListener('scroll', () => {
      if (this.highlightEl) {
        this.highlightEl.scrollTop = ta.scrollTop;
        this.highlightEl.scrollLeft = ta.scrollLeft;
      }
    });
    ta.addEventListener('input', () => {
      this.rawText = ta.value;
      syncHighlight();
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.validateNow();
      }, 150);
    });

    this.textareaEl = ta;
    editorHost.appendChild(pre);
    editorHost.appendChild(ta);
    card.appendChild(editorHost);

    wrap.appendChild(card);
    parent.appendChild(wrap);

    this.updateStatusUI();
    if (isModal) ta.focus?.();
  }

  /** True when the text differs from what the editor opened with. */
  get isDirty(): boolean {
    const initial = this.options.initialValue;
    const base = typeof initial === 'string' ? initial : serializeJson(initial);
    return (this.textareaEl?.value ?? this.rawText) !== base;
  }

  /** Close from the close button or Escape; asks before dropping unapplied edits. */
  requestClose(): void {
    if (!this.options.readOnly && this.isDirty && typeof confirm === 'function' && !confirm('Discard unapplied JSON changes?')) return;
    this.close();
  }

  private validateNow(): void {
    try {
      this.parsedValue = parseLooseJson(this.rawText);
      this.hasSyntaxError = false;
      this.errorMessage = '';
      this.errorPosition = null;
    } catch (err: unknown) {
      this.hasSyntaxError = true;
      this.errorMessage = err instanceof Error ? err.message : String(err);
      this.parsedValue = null;
    }
    this.updateStatusUI();
  }

  private updateStatusUI(): void {
    if (!this.statusEl) return;

    if (this.hasSyntaxError) {
      this.statusEl.className = 'st-raw-status badge bad';
      this.statusEl.textContent = `Syntax Error: ${this.errorMessage}`;
      if (this.applyBtnEl) this.applyBtnEl.disabled = true;
    } else {
      const lines = this.rawText.split('\n').length;
      const bytes = new TextEncoder().encode(this.rawText).length;
      this.statusEl.className = 'st-raw-status badge ok';
      this.statusEl.textContent = `Valid Spacebox JSON, ${lines} lines, ${bytes} bytes`;
      if (this.applyBtnEl) this.applyBtnEl.disabled = false;
    }
  }

  setValue(value: unknown): void {
    this.initText(value);
    if (this.textareaEl) {
      this.textareaEl.value = this.rawText;
    }
    if (this.highlightEl) this.highlightEl.innerHTML = highlightJsonHtml(this.rawText) + '\n';
  }

  getValue<T = unknown>(): T {
    return this.parsedValue as T;
  }

  format(): void {
    if (this.hasSyntaxError || this.parsedValue === null) return;
    this.rawText = serializeJson(this.parsedValue);
    if (this.textareaEl) {
      this.textareaEl.value = this.rawText;
    }
    if (this.highlightEl) this.highlightEl.innerHTML = highlightJsonHtml(this.rawText) + '\n';
    this.validateNow();
  }

  revert(): void {
    this.initText(this.options.initialValue);
    if (this.textareaEl) {
      this.textareaEl.value = this.rawText;
    }
    if (this.highlightEl) this.highlightEl.innerHTML = highlightJsonHtml(this.rawText) + '\n';
    this.updateStatusUI();
  }

  async copy(): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(this.rawText);
      }
    } catch (e) {
      console.warn('Clipboard copy failed:', e);
    }
  }

  apply(): void {
    if (this.textareaEl) {
      this.rawText = this.textareaEl.value;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.validateNow();
    if (this.hasSyntaxError) return;
    this.options.onApply?.(this.parsedValue, this.rawText);
    if (this.options.isModal) {
      this.close();
    }
  }

  close(): void {
    this.destroy();
    this.options.onClose?.();
  }

  destroy(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.modalEl) {
      this.modalEl.remove();
      this.modalEl = null;
    }
    this.restoreFocus?.();
    this.restoreFocus = null;
  }
}
