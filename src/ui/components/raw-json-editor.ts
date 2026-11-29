// RawJsonEditorComponent: Modal dialog or inline panel for viewing, syntax-validating,
// formatting, and applying loose-JSON edits for Spacebox GameSet entities.

import { parseLooseJson, serializeJson } from '../../core/json';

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
  private statusEl: HTMLElement | null = null;
  private applyBtnEl: HTMLButtonElement | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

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
      <h3 style="margin:0;font-size:14px;color:var(--accent,#e8a321);">${this.options.title || 'Raw JSON Editor'}</h3>
      ${this.options.filePath ? `<span class="muted mono" style="font-size:11px;color:var(--dim,#8390a8);">${this.options.filePath}</span>` : ''}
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
      closeBtn.style.fontSize = '16px';
      closeBtn.style.padding = '0 6px';
      closeBtn.addEventListener('click', () => this.close());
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

    // Textarea Editor
    const ta = document.createElement('textarea');
    ta.className = 'st-rawjson mono';
    ta.spellcheck = false;
    ta.wrap = 'off';
    ta.value = this.rawText;
    ta.readOnly = !!this.options.readOnly;
    ta.style.width = '100%';
    ta.style.minHeight = isModal ? '380px' : '240px';
    ta.style.flex = '1';
    ta.style.resize = 'vertical';
    ta.style.boxSizing = 'border-box';
    ta.style.fontFamily = '"Cascadia Mono", Consolas, monospace';
    ta.style.fontSize = '12px';
    ta.style.lineHeight = '1.4';
    ta.style.background = '#0a0d13';
    ta.style.color = '#b8c6db';
    ta.style.border = '1px solid var(--line2,#333f55)';
    ta.style.borderRadius = '4px';
    ta.style.padding = '8px';

    ta.addEventListener('input', () => {
      this.rawText = ta.value;
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.validateNow();
      }, 150);
    });

    this.textareaEl = ta;
    card.appendChild(ta);

    wrap.appendChild(card);
    parent.appendChild(wrap);

    this.updateStatusUI();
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
    this.validateNow();
  }

  revert(): void {
    this.initText(this.options.initialValue);
    if (this.textareaEl) {
      this.textareaEl.value = this.rawText;
    }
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
  }
}
