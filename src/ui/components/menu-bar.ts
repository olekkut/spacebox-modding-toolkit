import { escapeHtml } from '../../core/syntax-highlight';

export type BuiltinMenuActionId =
  | 'view:ui-scale-down'
  | 'view:ui-scale-up'
  | 'view:ui-scale-reset'
  | 'view:ui-scale-90'
  | 'view:ui-scale-100'
  | 'view:ui-scale-110'
  | 'view:ui-scale-125'
  | 'view:ui-scale-140'
  // File
  | 'file:new-mod'
  | 'file:open-folder'
  | 'file:demo-mechworks'
  | 'file:save-folder'
  | 'file:load-gameset'
  | 'file:load-default-online'
  | 'file:open-structure'
  | 'file:import-model'
  | 'file:export-mod-zip'
  | 'file:export-sbs'
  // Edit
  | 'edit:undo'
  | 'edit:redo'
  | 'edit:reset-remaps'
  | 'edit:auto-unwrap-uvs'
  | 'edit:bake-rotation'
  // View
  | 'view:cam-fit'
  | 'view:cam-iso'
  | 'view:cam-front'
  | 'view:cam-top'
  | 'view:cam-side'
  | 'view:toggle-autorotate'
  | 'view:toggle-wireframe'
  | 'view:preview-inactive'
  // Window
  | 'window:toggle-left'
  | 'window:toggle-right'
  | 'window:toggle-float'
  | 'window:toggle-monocle'
  | 'window:toggle-split'
  | 'window:preset-default-studio'
  | 'window:preset-wide-3d'
  | 'window:preset-dual-inspector'
  | 'window:preset-tiling-focus'
  | 'window:save-preset'
  | 'window:reset-splitters'
  | 'window:reset-layout'
  | 'app:preferences'
  // Tools
  | 'tools:generate-sdf'
  | 'tools:compile-atlas'
  | 'tools:export-wiki-pack'
  | 'tools:toggle-sync-mod'
  // Help
  | 'help:shortcuts'
  | 'help:schema-rules'
  | 'help:welcome'
  | 'help:github';

export type MenuActionId = BuiltinMenuActionId | (string & {});

export interface MenuItemDef {
  id?: MenuActionId;
  label?: string;
  shortcut?: string;
  separator?: boolean;
}

export interface MenuGroupDef {
  label: string;
  items: MenuItemDef[];
}

export const STUDIO_MENUS: MenuGroupDef[] = [
  {
    label: 'File',
    items: [
      { id: 'file:new-mod', label: 'New Mod Workspace', shortcut: 'Ctrl+Alt+N' },
      { id: 'file:open-folder', label: 'Open Folder (Mod / GameSet)...', shortcut: 'Ctrl+O' },
      { id: 'file:demo-mechworks', label: 'Load MechWorks Demo' },
      { id: 'file:save-folder', label: 'Save Folder (Direct Disk Write)', shortcut: 'Ctrl+S' },
      { id: 'file:load-default-online', label: 'Load Default GameSet (Online)' },
      { id: 'file:load-gameset', label: 'Load Base GameSet Folder...' },
      { separator: true },
      { id: 'file:open-structure', label: 'Open Ship / Structure (.sbs/.litematic)...' },
      { id: 'file:import-model', label: 'Import 3D Model (.bbmodel/.obj/.json)...' },
      { separator: true },
      { id: 'file:export-mod-zip', label: 'Export Mod Pack (.zip)', shortcut: 'Ctrl+Shift+E' },
      { id: 'file:export-sbs', label: 'Export Ship Blueprint (.sbs)', shortcut: 'Ctrl+E' },
    ],
  },
  {
    label: 'Edit',
    items: [
      { id: 'edit:undo', label: 'Undo', shortcut: 'Ctrl+Z' },
      { id: 'edit:redo', label: 'Redo', shortcut: 'Ctrl+Y' },
      { separator: true },
      { id: 'edit:reset-remaps', label: 'Reset Ship Block Remaps' },
      { separator: true },
      { id: 'edit:auto-unwrap-uvs', label: 'Auto-Unwrap 3D Box UVs' },
      { id: 'edit:bake-rotation', label: 'Bake Element Rotation to 90° Axis' },
    ],
  },
  {
    label: 'View',
    items: [
      { id: 'view:cam-fit', label: 'Frame / Fit Selection', shortcut: 'F' },
      { id: 'view:cam-iso', label: 'Isometric Camera' },
      { id: 'view:cam-front', label: 'Front View' },
      { id: 'view:cam-top', label: 'Top View' },
      { id: 'view:cam-side', label: 'Right View' },
      { separator: true },
      { id: 'view:toggle-autorotate', label: 'Toggle Turntable Auto-Rotate' },
      { id: 'view:toggle-wireframe', label: 'Toggle 3D Wireframe Overlay' },
      { id: 'view:preview-inactive', label: 'Toggle Active / Inactive Block State', shortcut: 'T' },
      { separator: true },
      { id: 'view:ui-scale-down', label: 'UI Scale: Smaller (A-)', shortcut: 'Ctrl+-' },
      { id: 'view:ui-scale-up', label: 'UI Scale: Larger (A+)', shortcut: 'Ctrl+=' },
      { id: 'view:ui-scale-90', label: 'UI Scale 90%' },
      { id: 'view:ui-scale-100', label: 'UI Scale 100%' },
      { id: 'view:ui-scale-110', label: 'UI Scale 110%' },
      { id: 'view:ui-scale-125', label: 'UI Scale 125%' },
      { id: 'view:ui-scale-140', label: 'UI Scale 140%' },
    ],
  },
  {
    label: 'Window',
    items: [
      { id: 'window:toggle-left', label: 'Toggle Left Outliner / Tree' },
      { id: 'window:toggle-right', label: 'Toggle Right Inspector' },
      { separator: true },
      { id: 'window:toggle-float', label: 'Toggle Active Window Float / Tile', shortcut: 'Alt+F' },
      { id: 'window:toggle-monocle', label: 'Toggle Active Window Monocle', shortcut: 'Alt+M' },
      { id: 'window:toggle-split', label: 'Toggle Split Direction', shortcut: 'Alt+V' },
      { separator: true },
      { id: 'window:preset-default-studio', label: 'Layout Preset: Default Studio' },
      { id: 'window:preset-wide-3d', label: 'Layout Preset: Wide 3D' },
      { id: 'window:preset-dual-inspector', label: 'Layout Preset: Dual Inspector' },
      { id: 'window:preset-tiling-focus', label: 'Layout Preset: Tiling Focus' },
      { id: 'window:save-preset', label: 'Save Current Window Layout as Preset...' },
      { separator: true },
      { id: 'window:reset-splitters', label: 'Reset All Panel Splitters to Default' },
      { id: 'window:reset-layout', label: 'Reset Window Layout (docked and floating panels)' },
      { separator: true },
      { id: 'app:preferences', label: 'Preferences...', shortcut: 'Ctrl+,' },
    ],
  },
  {
    label: 'Tools',
    items: [
      { id: 'tools:generate-sdf', label: 'Procedural SDF Hull Generator' },
      { id: 'tools:compile-atlas', label: 'Recompile Texture Atlases' },
      { id: 'tools:export-wiki-pack', label: 'Export MediaWiki Pack (.zip: Blocks, Items, Mobs + PNGs)' },
      { separator: true },
      { id: 'tools:toggle-sync-mod', label: 'Sync Mod to Ships (merge mod blocks into the ship palette)' },
    ],
  },
  {
    label: 'Help',
    items: [
      { id: 'help:welcome', label: 'Welcome Screen' },
      { id: 'help:shortcuts', label: 'Keyboard Shortcuts & Controls...' },
      { id: 'help:schema-rules', label: 'Spacebox v0.1.5.1 Schema Rules...' },
      { separator: true },
      { id: 'help:github', label: 'Spacebox Modding Reference (GitHub)' },
    ],
  },
];

export interface DesktopMenuBarCallbacks {
  onAction: (action: MenuActionId) => void;
}

const isInsideMenu = (node: EventTarget | null, root: HTMLElement): boolean => {
  if (!node || typeof node !== 'object') return false;
  if (typeof root.contains === 'function') return root.contains(node as Node);
  for (let cur = node as HTMLElement | null; cur; cur = cur.parentElement ?? null) {
    if (cur === root) return true;
  }
  return false;
};

export class DesktopMenuBar {
  private container: HTMLElement;
  private cb: DesktopMenuBarCallbacks;
  private openIndex: number | null = null;
  private dynamicItems = new Map<string, MenuItemDef[]>();
  private hiddenActions = new Set<string>();
  private boundOutsideClick: (e: MouseEvent) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;

  constructor(container: HTMLElement, cb: DesktopMenuBarCallbacks) {
    this.container = container;
    this.cb = cb;
    this.boundOutsideClick = (e: MouseEvent) => {
      if (this.openIndex !== null && !isInsideMenu(e.target, this.container)) {
        this.closeAll();
      }
    };
    this.boundKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.openIndex !== null) {
        this.closeAll();
      }
    };
    this.mount();
  }

  public setDynamicItems(groupLabel: string, items: MenuItemDef[]): void {
    if (items.length === 0) {
      this.dynamicItems.delete(groupLabel);
    } else {
      this.dynamicItems.set(groupLabel, items.slice());
    }
    this.renderMenus();
  }

  public setHiddenActions(actionIds: Iterable<string>): void {
    this.hiddenActions = new Set(actionIds);
    this.renderMenus();
  }

  public effectiveGroups(): MenuGroupDef[] {
    return STUDIO_MENUS.map((group) => {
      const baseItems = group.items.filter(
        (it) => it.separator || !it.id || !this.hiddenActions.has(it.id),
      );
      const staticIds = new Set(baseItems.filter((it) => it.id).map((it) => it.id!));
      const extras = (this.dynamicItems.get(group.label) ?? []).filter(
        (it) => !it.separator && it.id && !staticIds.has(it.id) && !this.hiddenActions.has(it.id),
      );
      const merged = extras.length > 0 ? [...baseItems, { separator: true }, ...extras] : baseItems;
      // Collapse consecutive or leading/trailing separators cleanly
      const cleaned: MenuItemDef[] = [];
      for (const item of merged) {
        if (item.separator) {
          if (cleaned.length === 0 || cleaned[cleaned.length - 1]?.separator) continue;
        }
        cleaned.push(item);
      }
      if (cleaned[cleaned.length - 1]?.separator) cleaned.pop();
      return { label: group.label, items: cleaned };
    });
  }

  private mount(): void {
    this.container.classList.add('app-menubar');
    this.renderMenus();
    if (typeof window !== 'undefined') {
      window.addEventListener('click', this.boundOutsideClick);
      window.addEventListener('keydown', this.boundKeyDown);
    }
  }

  private renderMenus(): void {
    const prevOpen = this.openIndex;
    const groups = this.effectiveGroups();
    this.container.innerHTML = groups
      .map(
        (group, gIdx) => `
      <div class="mb-group${prevOpen === gIdx ? ' open' : ''}" data-group-idx="${gIdx}">
        <button type="button" class="mb-trigger" data-trigger-idx="${gIdx}">${escapeHtml(group.label)}</button>
        <div class="mb-dropdown" data-dropdown-idx="${gIdx}">
          ${group.items
            .map((item) =>
              item.separator
                ? `<div class="mb-sep"></div>`
                : `<button type="button" class="mb-item" data-menu-action="${escapeHtml(String(item.id ?? ''))}">
                    <span class="mb-item-label">${escapeHtml(item.label ?? String(item.id ?? ''))}</span>
                    ${item.shortcut ? `<span class="mb-item-kbd">${escapeHtml(item.shortcut)}</span>` : ''}
                  </button>`,
            )
            .join('')}
        </div>
      </div>
    `,
      )
      .join('');

    this.container.querySelectorAll<HTMLButtonElement>('.mb-trigger').forEach((btn) => {
      const idx = Number(btn.dataset.triggerIdx);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.openIndex === idx) {
          this.closeAll();
        } else {
          this.openGroup(idx);
        }
      });
      btn.addEventListener('mouseenter', () => {
        if (this.openIndex !== null && this.openIndex !== idx) {
          this.openGroup(idx);
        }
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.mb-item').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.dataset.menuAction as MenuActionId | undefined;
        this.closeAll();
        if (act) this.cb.onAction(act);
      });
    });
  }

  private openGroup(idx: number): void {
    this.openIndex = idx;
    this.container.querySelectorAll<HTMLElement>('.mb-group').forEach((grp, i) => {
      grp.classList.toggle('open', i === idx);
    });
  }

  public closeAll(): void {
    this.openIndex = null;
    this.container.querySelectorAll<HTMLElement>('.mb-group').forEach((grp) => {
      grp.classList.remove('open');
    });
  }

  public destroy(): void {
    window.removeEventListener('click', this.boundOutsideClick);
    window.removeEventListener('keydown', this.boundKeyDown);
  }
}

export function showInfoModal(title: string, bodyHtml: string): void {
  const existing = document.querySelector('#app-info-modal');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'app-info-modal';
  overlay.style.cssText =
    'position:fixed;inset:0;background:rgba(10,10,12,0.75);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;';
  overlay.innerHTML = `
    <div style="background:var(--panel);border:1px solid var(--line2);max-width:560px;width:100%;box-shadow:0 12px 32px rgba(0,0,0,0.65);overflow:hidden;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:var(--panel2);border-bottom:1px solid var(--line);">
        <strong style="font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:var(--text);">${escapeHtml(title)}</strong>
        <button type="button" id="app-info-modal-close" style="padding:1px 6px;font-size:11px;">✕</button>
      </div>
      <div style="padding:12px 14px;font-size:11.5px;line-height:1.55;color:var(--text);max-height:70vh;overflow:auto;">
        ${bodyHtml}
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('#app-info-modal-close')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
}
