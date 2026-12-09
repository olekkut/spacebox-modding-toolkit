// Commands: every user action defined once (label, icon, shortcut, enabled / checked state, run) and used by the
// ribbon, toolbars, menus and keyboard shortcuts. A workspace registers its commands when it mounts and removes them
// when it is disposed. See docs/architecture/ui-modules.md.

export interface Command {
  /** Namespaced id: `studio.part.addBox`. */
  id: string;
  label: string;
  icon?: string;
  title?: string;
  /** Keyboard shortcuts, e.g. `'Ctrl+D'`, `'1'`, `'['`, `'Delete'`. Modifiers must match exactly. */
  shortcut?: string | readonly string[];
  /** Greyed out when false. Defaults to true. */
  enabled?(): boolean;
  /** Lit state for tools and toggles. */
  checked?(): boolean;
  /** Extra condition for the keyboard shortcut only (the ribbon button ignores it). */
  keyWhen?(): boolean;
  run(): void;
}

/** The parts of a KeyboardEvent a shortcut is matched against. */
export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

/** True when `e` is the key combination `combo` ("Ctrl+Shift+Z", "1", "["); Ctrl also matches Cmd. */
export function shortcutMatches(combo: string, e: KeyLike): boolean {
  const parts = combo.split('+');
  // "Ctrl++" style combos end with an empty part: the key is "+".
  const key = parts.length > 1 && parts[parts.length - 1] === '' ? '+' : parts[parts.length - 1]!;
  const mods = new Set(parts.slice(0, key === '+' && parts.length > 1 ? -2 : -1).map((m) => m.toLowerCase()));
  const ctrl = Boolean(e.ctrlKey || e.metaKey);
  if (mods.has('ctrl') !== ctrl) return false;
  if (mods.has('alt') !== Boolean(e.altKey)) return false;
  const k = e.key;
  // Letters: Shift is part of the combo; other keys (digits, brackets) already change with Shift.
  if (/^[a-z]$/i.test(key)) {
    if (mods.has('shift') !== Boolean(e.shiftKey)) return false;
    return k.toLowerCase() === key.toLowerCase();
  }
  if (mods.has('shift') && !e.shiftKey) return false;
  return k === key || k.toLowerCase() === key.toLowerCase();
}

export class CommandRegistry {
  private readonly cmds = new Map<string, Command>();
  private readonly ranListeners = new Set<(id: string) => void>();

  /** Called after any command runs (the ribbon relights its buttons). Returns a remover. */
  onRun(fn: (id: string) => void): () => void {
    this.ranListeners.add(fn);
    return () => this.ranListeners.delete(fn);
  }

  /** Runs a command found by `findByShortcut` (or any command object) and notifies `onRun` listeners. */
  runCommand(c: Command): void {
    c.run();
    for (const fn of this.ranListeners) fn(c.id);
  }

  /** Adds commands (a later registration with the same id replaces the earlier one). Returns a remover. */
  register(list: Command | readonly Command[]): () => void {
    const arr = Array.isArray(list) ? (list as readonly Command[]) : [list as Command];
    for (const c of arr) this.cmds.set(c.id, c);
    return () => {
      for (const c of arr) if (this.cmds.get(c.id) === c) this.cmds.delete(c.id);
    };
  }

  get(id: string): Command | undefined {
    return this.cmds.get(id);
  }

  has(id: string): boolean {
    return this.cmds.has(id);
  }

  list(prefix = ''): Command[] {
    return [...this.cmds.values()].filter((c) => c.id.startsWith(prefix));
  }

  isEnabled(id: string): boolean {
    const c = this.cmds.get(id);
    if (!c) return false;
    try {
      return c.enabled ? c.enabled() : true;
    } catch {
      return false;
    }
  }

  isChecked(id: string): boolean {
    const c = this.cmds.get(id);
    try {
      return Boolean(c?.checked?.());
    } catch {
      return false;
    }
  }

  /** Runs a command if it exists and is enabled. */
  run(id: string): boolean {
    const c = this.cmds.get(id);
    if (!c || !this.isEnabled(id)) return false;
    this.runCommand(c);
    return true;
  }

  /** The first enabled command under `prefix` whose shortcut matches the key event. */
  findByShortcut(e: KeyLike, prefix = ''): Command | undefined {
    for (const c of this.cmds.values()) {
      if (!c.shortcut || !c.id.startsWith(prefix)) continue;
      const combos = typeof c.shortcut === 'string' ? [c.shortcut] : c.shortcut;
      if (!combos.some((s) => shortcutMatches(s, e))) continue;
      if (!this.isEnabled(c.id) || (c.keyWhen && !c.keyWhen())) continue;
      return c;
    }
    return undefined;
  }
}

/** Commands of the open workspaces. */
export const appCommands = new CommandRegistry();
