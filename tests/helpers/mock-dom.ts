// Lightweight DOM Mock for testing Spacebox Studio UI Panels in headless Vitest environments.

export interface MockRect {
  width: number;
  height: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type EventListener = (event: any) => void;

export class MockElement {
  public tagName: string;
  public attributes: Record<string, string> = {};
  public style: Record<string, any> = {
    setProperty(k: string, v: string) { this[k] = v; },
    getPropertyValue(k: string) { return this[k] || ''; },
    removeProperty(k: string) { delete this[k]; },
  };
  public dataset: Record<string, string> = {};
  public children: MockElement[] = [];
  public parentElement: MockElement | null = null;
  public text = '';
  public clientWidth = 320;
  public clientHeight = 240;

  private _listeners: Record<string, EventListener[]> = {};
  private _value: string | null = null;
  private _checked = false;
  private _disabled = false;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = String(value);
  }
  getAttribute(name: string): string | null {
    return name in this.attributes ? this.attributes[name]! : null;
  }
  hasAttribute(name: string): boolean {
    return name in this.attributes;
  }
  removeAttribute(name: string): void {
    delete this.attributes[name];
  }

  get id(): string {
    return this.attributes['id'] || '';
  }
  set id(v: string) {
    this.attributes['id'] = v;
  }

  get className(): string {
    return this.attributes['class'] || '';
  }
  set className(v: string) {
    this.attributes['class'] = v;
  }

  get classList() {
    return {
      add: (...names: string[]) => {
        const set = new Set((this.attributes['class'] || '').split(/\s+/).filter(Boolean));
        names.forEach((n) => set.add(n));
        this.attributes['class'] = Array.from(set).join(' ');
      },
      remove: (...names: string[]) => {
        const set = new Set((this.attributes['class'] || '').split(/\s+/).filter(Boolean));
        names.forEach((n) => set.delete(n));
        this.attributes['class'] = Array.from(set).join(' ');
      },
      toggle: (name: string, force?: boolean): boolean => {
        const set = new Set((this.attributes['class'] || '').split(/\s+/).filter(Boolean));
        const shouldAdd = force !== undefined ? force : !set.has(name);
        if (shouldAdd) set.add(name);
        else set.delete(name);
        this.attributes['class'] = Array.from(set).join(' ');
        return shouldAdd;
      },
      contains: (name: string): boolean => {
        const set = new Set((this.attributes['class'] || '').split(/\s+/).filter(Boolean));
        return set.has(name);
      },
    };
  }

  get value(): string {
    if (this._value !== null) return this._value;
    if (this.tagName === 'TEXTAREA') return this.textContent;
    return this.attributes['value'] || '';
  }
  set value(v: string) {
    this._value = String(v);
  }

  get checked(): boolean {
    return this._checked;
  }
  set checked(v: boolean) {
    this._checked = !!v;
  }

  get disabled(): boolean {
    return this._disabled;
  }
  set disabled(v: boolean) {
    this._disabled = !!v;
  }

  get textContent(): string {
    if (this.children.length === 0) return this.text;
    return this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.children = [];
    this.text = String(v);
  }

  get innerHTML(): string {
    return this.textContent;
  }
  set innerHTML(html: string) {
    this.children = parseHtmlToNodes(html, this);
    this.text = '';
  }

  get firstChild(): MockElement | null {
    return this.children[0] ?? null;
  }

  insertBefore(newNode: MockElement, refNode: MockElement | null): MockElement {
    newNode.parentElement = this;
    if (!refNode) {
      this.children.push(newNode);
      return newNode;
    }
    const idx = this.children.indexOf(refNode);
    if (idx >= 0) this.children.splice(idx, 0, newNode);
    else this.children.push(newNode);
    return newNode;
  }

  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  setPointerCapture(_pointerId?: number): void {}
  releasePointerCapture(_pointerId?: number): void {}
  hasPointerCapture(_pointerId?: number): boolean { return false; }

  removeChild(child: MockElement): MockElement {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      child.parentElement = null;
      this.children.splice(idx, 1);
    }
    return child;
  }

  remove(): void {
    if (this.parentElement) {
      this.parentElement.removeChild(this);
    }
  }

  replaceWith(node: MockElement): void {
    const parent = this.parentElement;
    if (!parent) return;
    const idx = parent.children.indexOf(this);
    if (idx < 0) return;
    node.parentElement = parent;
    parent.children[idx] = node;
    this.parentElement = null;
  }

  focus(): void {
    this.dispatchEvent({ type: 'focus' });
  }

  select(): void {}

  replaceChildren(...nodes: MockElement[]): void {
    for (const c of this.children) c.parentElement = null;
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }

  addEventListener(event: string, fn: EventListener): void {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(fn);
  }

  removeEventListener(event: string, fn: EventListener): void {
    if (!this._listeners[event]) return;
    this._listeners[event] = this._listeners[event].filter((l) => l !== fn);
  }

  dispatchEvent(ev: { type: string; target?: MockElement; currentTarget?: MockElement; [k: string]: any }): boolean {
    ev.target = ev.target || this;
    ev.currentTarget = this;
    if (!ev.stopPropagation) ev.stopPropagation = () => { ev.cancelBubble = true; };
    if (!ev.preventDefault) ev.preventDefault = () => {};
    const list = this._listeners[ev.type] || [];
    for (const l of list) {
      l(ev);
    }
    if (this.parentElement && !ev.cancelBubble) {
      this.parentElement.dispatchEvent(ev);
    }
    return true;
  }

  click(): void {
    this.dispatchEvent({ type: 'click', target: this });
  }

  getBoundingClientRect(): MockRect {
    return { width: 320, height: 240, left: 0, top: 0, right: 320, bottom: 240 };
  }

  getContext(type: string): any {
    if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
      return null;
    }
    return {
      canvas: this,
      clearRect: () => {},
      fillRect: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      strokeRect: () => {},
      rect: () => {},
      clip: () => {},
      drawImage: () => {},
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      putImageData: () => {},
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      fill: () => {},
      stroke: () => {},
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      rotate: () => {},
      fillText: () => {},
      strokeText: () => {},
      measureText: (t: string) => ({ width: (t || '').length * 8 }),
      setLineDash: () => {},
      getLineDash: () => [],
      setTransform: () => {},
      resetTransform: () => {},
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      font: '10px sans-serif',
      textAlign: 'start',
      textBaseline: 'alphabetic',
      imageSmoothingEnabled: false,
      getExtension: () => null,
      getParameter: () => 0,
    };
  }

  toDataURL(): string {
    return 'data:image/png;base64,mock';
  }

  closest(selector: string): MockElement | null {
    let cur: MockElement | null = this;
    while (cur) {
      if (matchesSelector(cur, selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelector<T extends MockElement = MockElement>(sel: string): T | null {
    const all = this.querySelectorAll<T>(sel);
    return all.length > 0 ? all[0]! : null;
  }

  querySelectorAll<T extends MockElement = MockElement>(sel: string): T[] {
    const commaParts = sel.split(',').map((s) => s.trim()).filter(Boolean);
    if (commaParts.length > 1) {
      const set = new Set<T>();
      for (const p of commaParts) {
        for (const el of this.querySelectorAll<T>(p)) set.add(el);
      }
      return Array.from(set);
    }

    const parts = sel.split(/\s+/).filter(Boolean);
    let currentCandidates: MockElement[] = [];
    this.collectDescendants(currentCandidates);

    for (const part of parts) {
      currentCandidates = currentCandidates.filter((el) => matchesSelector(el, part));
      if (parts.indexOf(part) < parts.length - 1) {
        const next: MockElement[] = [];
        for (const p of currentCandidates) p.collectDescendants(next);
        currentCandidates = next;
      }
    }
    return currentCandidates as T[];
  }

  private collectDescendants(out: MockElement[]): void {
    for (const c of this.children) {
      out.push(c);
      c.collectDescendants(out);
    }
  }
}

function matchesSelector(el: MockElement, sel: string): boolean {
  if (sel === '*') return true;
  if (sel.startsWith('#') && !sel.includes('.') && !sel.includes('[')) {
    return el.id === sel.slice(1);
  }
  if (sel.startsWith('.') && !sel.includes('#') && !sel.includes('[')) {
    return el.classList.contains(sel.slice(1));
  }
  // Tag with optional class/id/attr: e.g. button[data-sec], button.on, label.mh-rawchk
  const tagMatch = sel.match(/^([a-zA-Z0-9]+)?(\.[a-zA-Z0-9_-]+)?(\#[a-zA-Z0-9_-]+)?(\[[^\]]+\])?$/);
  if (tagMatch) {
    const [, tag, cls, id, attr] = tagMatch;
    if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    if (cls && !el.classList.contains(cls.slice(1))) return false;
    if (id && el.id !== id.slice(1)) return false;
    if (attr) {
      const inner = attr.slice(1, -1);
      const eqIdx = inner.indexOf('=');
      if (eqIdx >= 0) {
        const k = inner.slice(0, eqIdx).trim();
        const v = inner.slice(eqIdx + 1).replace(/^['"]|['"]$/g, '').trim();
        return el.attributes[k] === v || el.dataset[datasetKey(k)] === v;
      } else {
        return kInAttrs(el, inner);
      }
    }
    return true;
  }
  if (sel.startsWith('[') && sel.endsWith(']')) {
    const inner = sel.slice(1, -1);
    const eqIdx = inner.indexOf('=');
    if (eqIdx >= 0) {
      const k = inner.slice(0, eqIdx).trim();
      const v = inner.slice(eqIdx + 1).replace(/^['"]|['"]$/g, '').trim();
      return el.attributes[k] === v || el.dataset[datasetKey(k)] === v;
    } else {
      return kInAttrs(el, inner);
    }
  }
  return el.tagName.toLowerCase() === sel.toLowerCase();
}

/** `data-dock-id` -> `dockId`, as `element.dataset` names it. */
function datasetKey(attr: string): string {
  return attr.replace(/^data-/, '').replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function kInAttrs(el: MockElement, k: string): boolean {
  if (k in el.attributes) return true;
  const dKey = datasetKey(k);
  return dKey in el.dataset;
}

const VOID_TAGS = new Set(['IMG', 'INPUT', 'BR', 'HR', 'META', 'LINK']);

export function parseHtmlToNodes(html: string, parent: MockElement | null = null): MockElement[] {
  const nodes: MockElement[] = [];
  const tagRegex = /<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  const stack: MockElement[] = parent ? [parent] : [];

  while ((match = tagRegex.exec(html)) !== null) {
    const [full, tagName, attrString, textContent] = match;
    if (textContent) {
      const trimmed = textContent.trim();
      if (trimmed && stack.length > 0) {
        const top = stack[stack.length - 1]!;
        top.text += (top.text ? ' ' : '') + trimmed;
      }
      continue;
    }

    const isClose = full.startsWith('</');
    const uTag = tagName!.toUpperCase();

    if (isClose) {
      if (stack.length > 1 && stack[stack.length - 1]!.tagName === uTag) {
        stack.pop();
      }
    } else {
      const el = new MockElement(uTag);
      parseAttributes(attrString || '', el);

      if (stack.length > 0) {
        stack[stack.length - 1]!.appendChild(el);
      }
      if (stack.length === 0 || (parent && stack.length === 1)) {
        nodes.push(el);
      }

      if (!VOID_TAGS.has(uTag) && !full.endsWith('/>')) {
        stack.push(el);
      }
    }
  }

  return nodes;
}

function parseAttributes(attrStr: string, el: MockElement): void {
  const attrRegex = /([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^>\s]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(attrStr)) !== null) {
    const k = m[1]!;
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    el.attributes[k] = val;
    if (k.startsWith('data-')) {
      const dataKey = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      el.dataset[dataKey] = val;
    }
    if (k === 'value') el.value = val;
    if (k === 'checked') el.checked = true;
    if (k === 'disabled') el.disabled = true;
    if (k === 'type') el.attributes['type'] = val;
    if (k === 'style') {
      const stylePairs = val.split(';').map((s) => s.trim()).filter(Boolean);
      for (const pair of stylePairs) {
        const colon = pair.indexOf(':');
        if (colon > 0) {
          el.style[pair.slice(0, colon).trim()] = pair.slice(colon + 1).trim();
        }
      }
    }
  }
}

export class MockAudio {
  public src = '';
  public volume = 1.0;
  public currentTime = 0;
  public paused = true;
  public duration = 2.5;
  private _listeners: Record<string, ((e: any) => void)[]> = {};

  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  addEventListener(event: string, fn: (e: any) => void): void {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(fn);
  }
  removeEventListener(event: string, fn: (e: any) => void): void {
    if (!this._listeners[event]) return;
    this._listeners[event] = this._listeners[event].filter((l) => l !== fn);
  }
}

export class MockAudioContext {
  public state = 'running';
  public currentTime = 0;
  public sampleRate = 44100;
  public destination = {};
  createGain() { return { gain: { value: 1.0 }, connect() {} }; }
  createBufferSource() { return { buffer: null, connect() {}, start() {}, stop() {} }; }
  decodeAudioData() { return Promise.resolve({ duration: 3.0, numberOfChannels: 1 }); }
  close() { return Promise.resolve(); }
}

export class MockImageData {
  public width: number;
  public height: number;
  public data: Uint8ClampedArray;
  constructor(dataOrW: Uint8ClampedArray | number, wOrH?: number, h?: number) {
    if (typeof dataOrW === 'number') {
      this.width = dataOrW;
      this.height = wOrH ?? 0;
      this.data = new Uint8ClampedArray(this.width * this.height * 4);
    } else {
      this.data = dataOrW;
      this.width = wOrH!;
      this.height = h!;
    }
  }
}

export function installMockDom(): () => void {
  const origDoc = (globalThis as any).document;
  const origWin = (globalThis as any).window;
  const origRO = (globalThis as any).ResizeObserver;
  const origRAF = (globalThis as any).requestAnimationFrame;
  const origCAF = (globalThis as any).cancelAnimationFrame;
  const origAudio = (globalThis as any).Audio;
  const origAudioContext = (globalThis as any).AudioContext;
  const origImageData = (globalThis as any).ImageData;

  const docElement = new MockElement('HTML');
  const body = new MockElement('BODY');
  docElement.appendChild(body);

  const docMock = {
    createElement: (tag: string) => new MockElement(tag),
    querySelector: (sel: string) => docElement.querySelector(sel),
    querySelectorAll: (sel: string) => docElement.querySelectorAll(sel),
    body,
    documentElement: docElement,
    activeElement: null as MockElement | null,
  };

  const winMock = {
    document: docMock,
    devicePixelRatio: 1,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    Audio: MockAudio,
    AudioContext: MockAudioContext,
    ImageData: MockImageData,
  };

  (globalThis as any).document = docMock;
  (globalThis as any).window = winMock;
  (globalThis as any).HTMLElement = MockElement;
  (globalThis as any).HTMLInputElement = MockElement;
  (globalThis as any).HTMLButtonElement = MockElement;
  (globalThis as any).HTMLSelectElement = MockElement;
  (globalThis as any).HTMLTextAreaElement = MockElement;
  (globalThis as any).HTMLCanvasElement = MockElement;
  (globalThis as any).HTMLImageElement = MockElement;
  (globalThis as any).Audio = MockAudio;
  (globalThis as any).AudioContext = MockAudioContext;
  (globalThis as any).ImageData = MockImageData;
  (globalThis as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  (globalThis as any).requestAnimationFrame = (cb: () => void) => 1;
  (globalThis as any).cancelAnimationFrame = () => {};

  return () => {
    (globalThis as any).document = origDoc;
    (globalThis as any).window = origWin;
    (globalThis as any).ResizeObserver = origRO;
    (globalThis as any).requestAnimationFrame = origRAF;
    (globalThis as any).cancelAnimationFrame = origCAF;
    (globalThis as any).Audio = origAudio;
    (globalThis as any).AudioContext = origAudioContext;
    (globalThis as any).ImageData = origImageData;
  };
}
