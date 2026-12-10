// Mod IDE commands (docs/architecture/ui-modules.md, Mod IDE step 1). One command per Mod IDE ribbon button, doing what
// the button did: a menu action, a click on a fixed control, or a click on the open section's own button found by its
// label (New, Duplicate, Raw JSON, Wireframe, ...). The ribbon, the command search and plugins reach them by id.

import { DUPLICATE_LABEL, findWorkspaceControl } from '../components/ribbon';
import type { Command } from '../commands/registry';
import { LIST_ACTION_KINDS, type EntryAction, type EntryActionKind, type EntryActions } from './mod-state';
import type { ModLayoutController } from './mod-layout';

export interface ModCommandHooks {
  /** Runs an app menu action (`file:open-folder`, `file:save-folder`, ...). */
  action(id: string): void;
  /** The Mod IDE workspace element (`#ws-mod`): section buttons are looked for inside it. */
  scope(): HTMLElement | null;
  /** Where fixed controls (`#btn-gameset`, `#chk-sync-mod`) are looked up. */
  doc(): { querySelector(sel: string): Element | null };
  /**
   * The open section's own action (New, Duplicate, Raw JSON, Wireframe, ...), when the section offers it
   * (`EntryActions`). Without one, the command finds the section's button by its label (see `sectionAction`).
   */
  entryAction?(kind: EntryActionKind): EntryAction | null;
  /** The open Mod IDE's layout, for the Section List command. */
  layout?(): ModLayoutController | null;
}

/** Mod IDE commands that are the same as a menu action: the command search lists them once, under the menu item. */
export const MOD_COMMAND_ACTIONS: Readonly<Record<string, string>> = Object.freeze({
  'mod.project.openFolder': 'file:open-folder',
  'mod.validate.rebuildAtlases': 'tools:compile-atlas',
  'mod.validate.schemaRules': 'help:schema-rules',
  'mod.package.save': 'file:save-folder',
  'mod.package.exportZip': 'file:export-mod-zip',
  'mod.package.wikiPack': 'tools:export-wiki-pack',
});

/** Section buttons found by label: command id, label, pattern, and whether the control is a checkbox label. */
export const MOD_SECTION_CONTROLS: ReadonlyArray<readonly [string, string, RegExp, boolean?]> = [
  ['mod.entry.new', 'New', /^\+?\s*New\b/i],
  ['mod.entry.duplicate', 'Duplicate', DUPLICATE_LABEL],
  ['mod.entry.delete', 'Delete', /^(Delete|Del)\b/i],
  ['mod.entry.moveUp', 'Move Up', /^Move up(\s|$)/i],
  ['mod.entry.moveDown', 'Move Down', /^Move down(\s|$)/i],
  ['mod.inspector.rawJson', 'Raw JSON', /^(\{\s*\}\s*)?(Raw )?JSON$/i],
  ['mod.inspector.wiki', 'Wiki', /^Wiki$/i],
  ['mod.inspector.reset', 'Reset Default', /^Reset( Default| view)?$/i],
  ['mod.inspector.edit3d', 'Edit 3D Mesh', /^Edit 3D Mesh$/i],
  ['mod.preview.inactive', 'Active / Off', /^Inactive$/i, true],
  ['mod.preview.wireframe', 'Wireframe', /^Wireframe$/i, true],
  ['mod.preview.turntable', 'Turntable', /^Turntable$/i, true],
  ['mod.preview.doorTest', 'Test Door', /^Test Open \/ Close$/i],
];

/** A list action that is never available (a section that offers list actions but not this one). */
export const NO_ENTRY_ACTION: EntryAction = Object.freeze({ enabled: () => false, run: () => {} });

/**
 * The action a command runs for the open section's `acts` (null: the section offers none, so the command finds the
 * button by its label). A list action left out by a section that offers list actions is greyed out; any other action
 * a section leaves out is still found by its label (plugin buttons such as Wiki always are).
 */
export function sectionAction(acts: EntryActions | null, kind: EntryActionKind): EntryAction | null {
  if (!acts) return null;
  const direct = acts[kind];
  if (direct) return direct;
  // Greyed out only where the section has a list: then its buttons are its list actions, and a missing one is off.
  const offersList = [...LIST_ACTION_KINDS].some((k) => acts[k]);
  return offersList && LIST_ACTION_KINDS.has(kind) ? NO_ENTRY_ACTION : null;
}

/** Section commands and the `EntryActions` member they run when the section offers one. */
const ENTRY_KINDS: Readonly<Record<string, EntryActionKind>> = {
  'mod.entry.new': 'new',
  'mod.entry.duplicate': 'duplicate',
  'mod.entry.delete': 'delete',
  'mod.entry.moveUp': 'moveUp',
  'mod.entry.moveDown': 'moveDown',
  'mod.inspector.edit3d': 'edit3d',
  'mod.preview.inactive': 'inactive',
  'mod.preview.wireframe': 'wireframe',
  'mod.preview.turntable': 'turntable',
  'mod.inspector.rawJson': 'rawJson',
  'mod.inspector.reset': 'reset',
  'mod.preview.doorTest': 'doorTest',
};

const ACTION_LABELS: Readonly<Record<string, string>> = {
  'mod.project.openFolder': 'Open Folder',
  'mod.validate.rebuildAtlases': 'Rebuild Atlases',
  'mod.validate.schemaRules': 'Schema Rules',
  'mod.package.save': 'Save Folder',
  'mod.package.exportZip': 'Export .zip',
  'mod.package.wikiPack': 'Wiki Pack',
};

const usable = (el: Element | null): el is HTMLElement => Boolean(el) && !(el as HTMLButtonElement).disabled;

export function createModCommands(h: ModCommandHooks): Command[] {
  const cmds: Command[] = [];
  cmds.push({
    id: 'mod.layout.nav',
    label: 'Section List',
    title: 'Show or fold the section list (it folds by itself on narrow windows)',
    enabled: () => Boolean(h.layout?.()),
    checked: () => h.layout?.()?.isNavFolded() === false,
    run: () => h.layout?.()?.toggleNav(),
  });
  for (const [id, action] of Object.entries(MOD_COMMAND_ACTIONS)) {
    cmds.push({ id, label: ACTION_LABELS[id] ?? id, run: () => h.action(action) });
  }
  cmds.push({
    id: 'mod.project.loadGameSet',
    label: 'Load GameSet',
    enabled: () => usable(h.doc().querySelector('#btn-gameset')),
    run: () => (h.doc().querySelector('#btn-gameset') as HTMLElement | null)?.click(),
  });
  for (const [id, label, re, checkbox] of MOD_SECTION_CONTROLS) {
    const find = () => findWorkspaceControl(h.scope(), re, Boolean(checkbox));
    const kind = ENTRY_KINDS[id];
    const direct = () => (kind && h.entryAction ? h.entryAction(kind) : null);
    cmds.push({
      id,
      label,
      enabled: () => {
        const act = direct();
        return act ? act.enabled() : Boolean(find());
      },
      // Checkbox toggles (Wireframe, Turntable, Inactive) are lit while their checkbox is ticked.
      ...(checkbox
        ? {
          checked: () => {
            const act = direct();
            if (act?.checked) return act.checked();
            return Boolean((find()?.querySelector?.('input[type="checkbox"]') as HTMLInputElement | null)?.checked);
          },
        }
        : {}),
      run: () => {
        const act = direct();
        if (act) {
          if (act.enabled()) act.run();
          return;
        }
        find()?.click();
      },
    });
  }
  cmds.push({
    id: 'mod.package.syncToShips',
    label: 'Sync to Ships',
    enabled: () => usable(h.doc().querySelector('#chk-sync-mod')),
    checked: () => Boolean((h.doc().querySelector('#chk-sync-mod') as HTMLInputElement | null)?.checked),
    run: () => {
      const box = h.doc().querySelector('#chk-sync-mod') as HTMLInputElement | null;
      if (!box) return;
      box.checked = !box.checked;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      box.dispatchEvent(new Event('input', { bubbles: true }));
    },
  });
  return cmds;
}
