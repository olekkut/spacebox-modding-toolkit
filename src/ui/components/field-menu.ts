// Per-field "..." action menu: Reset to default, Copy JSON, Paste JSON, Remove <Field>.
import type { FieldSchemaRegistry } from '../../core/field-schema';

export interface FieldMenuTarget {
  schemaType: string;
  field: string;
  schema: FieldSchemaRegistry;
  /** The form control showing the value; its text is updated and an `input` event is fired so existing handlers run. */
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  /** Current value of the field in the data model (undefined when absent). */
  get: () => unknown;
  /** Replaces the field's value in the data model (used for values a text control cannot show, e.g. objects). */
  set?: (value: unknown) => void;
  /** Removes an optional field from the data model; when omitted, "Remove" is not offered. */
  remove?: () => void;
  /** Called after any action changed the model. */
  onChange?: () => void;
}

export type FieldMenuAction = 'reset' | 'copy' | 'paste' | 'remove';

export interface FieldMenuItem {
  action: FieldMenuAction;
  label: string;
  enabled: boolean;
}

export function fieldMenuItems(t: Pick<FieldMenuTarget, 'schemaType' | 'field' | 'schema' | 'remove'>): FieldMenuItem[] {
  const hasDefault = t.schema.defaultValue(t.schemaType, t.field) !== undefined;
  const items: FieldMenuItem[] = [
    { action: 'reset', label: 'Reset to default', enabled: hasDefault },
    { action: 'copy', label: 'Copy JSON', enabled: true },
    { action: 'paste', label: 'Paste JSON', enabled: true },
  ];
  if (t.remove) items.push({ action: 'remove', label: `Remove ${t.field}`, enabled: true });
  return items;
}

function writeToInput(t: FieldMenuTarget, value: unknown): void {
  const el = t.input as HTMLInputElement;
  if (el.type === 'checkbox') el.checked = value === true;
  else el.value = value === undefined || value === null ? '' : String(value);
  // Panels bind either `input` or `change`; fire both so whichever one they use runs.
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Runs one menu action. Exported so it can be tested without a DOM popup. */
export async function runFieldAction(t: FieldMenuTarget, action: FieldMenuAction, clip?: { read: () => Promise<string>; write: (s: string) => Promise<void> }): Promise<boolean> {
  const clipboard = clip ?? (typeof navigator !== 'undefined' && navigator.clipboard
    ? { read: () => navigator.clipboard.readText(), write: (s: string) => navigator.clipboard.writeText(s) }
    : undefined);
  if (action === 'reset') {
    const d = t.schema.defaultValue(t.schemaType, t.field);
    if (d === undefined) return false;
    writeToInput(t, d);
  } else if (action === 'copy') {
    if (!clipboard) return false;
    await clipboard.write(JSON.stringify(t.get() ?? null, null, 2));
    return true;
  } else if (action === 'paste') {
    if (!clipboard) return false;
    let v: unknown;
    try { v = JSON.parse(await clipboard.read()); } catch { return false; }
    if (v !== null && typeof v === 'object') {
      if (!t.set) return false;
      t.set(v);
    } else {
      writeToInput(t, v);
    }
  } else if (action === 'remove') {
    if (!t.remove) return false;
    t.remove();
    const el = t.input as HTMLInputElement;
    if (el.type === 'checkbox') el.checked = false; else el.value = '';
  }
  t.onChange?.();
  return true;
}

/** Adds a "..." button after the control that opens the field's action menu. Returns the button. */
export function attachFieldMenu(t: FieldMenuTarget): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dcc-icon-btn dcc-field-menu-btn';
  btn.textContent = '...';
  btn.title = `${t.field} actions`;
  btn.dataset.field = t.field;
  btn.style.cssText = 'flex-shrink:0;padding:0 5px;margin-left:4px;';
  (t.input.parentElement ?? t.input.parentNode)?.appendChild(btn);

  let menu: HTMLElement | null = null;
  const close = () => { menu?.remove(); menu = null; document.removeEventListener('mousedown', outside, true); };
  const outside = (e: Event) => { if (menu && !menu.contains(e.target as Node) && e.target !== btn) close(); };

  btn.addEventListener('click', () => {
    if (menu) { close(); return; }
    menu = document.createElement('div');
    menu.className = 'dcc-field-menu';
    menu.style.cssText = 'position:fixed;z-index:10000;min-width:150px;background:var(--panel2,#25252a);border:1px solid var(--line2,#383842);box-shadow:0 4px 12px rgba(0,0,0,.5);font-size:11px;';
    for (const it of fieldMenuItems(t)) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'dcc-field-menu-item';
      row.dataset.action = it.action;
      row.textContent = it.label;
      row.disabled = !it.enabled;
      row.style.cssText = `display:block;width:100%;text-align:left;padding:4px 10px;background:none;border:0;color:${it.enabled ? 'var(--text,#dcdce0)' : 'var(--dim,#8c8c96)'};cursor:${it.enabled ? 'pointer' : 'default'};`;
      row.addEventListener('click', () => { close(); void runFieldAction(t, it.action); });
      menu.appendChild(row);
    }
    const r = btn.getBoundingClientRect();
    menu.style.left = `${Math.max(4, r.right - 150)}px`;
    menu.style.top = `${r.bottom + 2}px`;
    document.body.appendChild(menu);
    document.addEventListener('mousedown', outside, true);
  });
  return btn;
}

const SECTION_TYPES: Record<string, string> = {
  overview: 'ModConfig',
  player: 'PlayerSpawnJSON',
  blocks: 'BlockJSON',
  items: 'ItemJSON',
  projectiles: 'ProjectileJSON',
  mobs: 'MobJSON',
  disassembly: 'DisassemblyItemJSON',
  loot: 'LootEntry',
  generation: 'AsteroidJSON',
  recipes: 'RecipeJSON',
};

/** Schema field name from a row label: "Tier (0-255)" -> "Tier", "ReloadTime (s)" -> "ReloadTime". */
export function fieldNameFromLabel(label: string): string {
  return label.replace(/\(.*?\)/g, '').replace(/[^A-Za-z0-9_]/g, '').trim();
}

/**
 * Gives every single-control property row under `root` a "..." menu (Reset to default, Copy JSON, Paste JSON),
 * now and after later re-renders. Rows that already have a menu (with model-aware Remove) are left alone.
 */
export function installFieldMenus(root: HTMLElement, schema: () => FieldSchemaRegistry): () => void {
  const done = new WeakSet<Element>();
  const decorate = (row: HTMLElement) => {
    if (done.has(row)) return;
    done.add(row);
    if (row.querySelector('.dcc-field-menu-btn')) return;
    const labelEl = row.querySelector<HTMLElement>('.dcc-prop-label');
    const val = row.querySelector<HTMLElement>('.dcc-prop-val');
    if (!labelEl || !val) return;
    const controls = val.querySelectorAll<HTMLInputElement>('input:not([type="range"]):not([type="file"]), select, textarea');
    if (controls.length !== 1) return;
    const input = controls[0]!;
    const field = fieldNameFromLabel(labelEl.textContent ?? '');
    if (!field) return;
    const section = row.closest('.mh-stage')?.id.replace('mh-sec-', '') ?? '';
    attachFieldMenu({
      schemaType: SECTION_TYPES[section] ?? '',
      field,
      schema: schema(),
      input,
      get: () => (input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value),
    });
  };
  const scan = () => root.querySelectorAll<HTMLElement>('.dcc-prop-row').forEach(decorate);
  scan();
  if (typeof MutationObserver === 'undefined') return () => {};
  let queued = false;
  const mo = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; scan(); });
  });
  mo.observe(root, { childList: true, subtree: true });
  return () => mo.disconnect();
}
