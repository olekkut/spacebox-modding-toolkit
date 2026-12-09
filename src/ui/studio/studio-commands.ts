// 3D Design commands: one definition per action, used by the ribbon and the keyboard (and later by toolbars, menus
// and plugins). Registered when the workspace mounts. See docs/architecture/ui-modules.md, migration step 1.
//
// Commands built with `legacy()` still press the panel's own button, whose handler holds the logic. They switch to
// calling a function directly when that panel becomes a module (migration step 3); the ribbon does not change.

import type { TextureLayer } from '../../core/model-studio';
import type { Command } from '../commands/registry';
import { addBoxPart, addCylinderPart, autoUvParts, deleteSelectedPart, duplicateSelected, runPartAction } from './outliner-and-inspector';
import { setActiveLayer, setBrushSize, setDrawTool } from './pixel-painter';
import { selectedElement, type DrawTool, type StudioContext, type ViewportTool } from './studio-state-and-shell';
import { setEditMode, setViewportTool, toggleGizmoSpace } from './viewport-gizmos';
import type { StudioLayoutController } from './studio-layout';

export interface StudioCommandHooks {
  undo(): void;
  redo(): void;
  /** Centre split and side columns; null before the workspace is laid out. */
  layout?(): StudioLayoutController | null;
}

type El = HTMLElement & { disabled?: boolean; checked?: boolean; value?: string };

function el(ctx: StudioContext, sel: string): El | null {
  return ctx.root.querySelector<El>(sel);
}

/** A command that presses a panel button (see the note at the top). */
function legacy(ctx: StudioContext, id: string, label: string, sel: string, extra: Partial<Command> = {}): Command {
  return {
    id,
    label,
    enabled: () => {
      const b = el(ctx, sel);
      return Boolean(b) && !b!.disabled;
    },
    run: () => el(ctx, sel)?.click(),
    ...extra,
  };
}

/** Lit state read from a panel button that shows it with `.on` or `checked`. */
function litFrom(ctx: StudioContext, sel: string): () => boolean {
  return () => {
    const b = el(ctx, sel);
    return Boolean(b && (b.classList?.contains('on') || b.checked === true));
  };
}

/** A command that sets a select box and fires its change handler. */
function selectValue(ctx: StudioContext, id: string, label: string, sel: string, value: string): Command {
  return {
    id,
    label,
    enabled: () => {
      const s = el(ctx, sel);
      return Boolean(s) && !s!.disabled;
    },
    run: () => {
      const s = el(ctx, sel);
      if (!s) return;
      s.value = value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    },
  };
}

const VIEWPORT_TOOLS: ReadonlyArray<[ViewportTool, string, string]> = [
  ['translate', 'Move', '1'],
  ['scale', 'Resize', '2'],
  ['rotate', 'Rotate', '3'],
  ['pivot', 'Pivot', '4'],
  ['paint3d', 'Paint on model', '5'],
];

/** Tool, label, shortcut (empty for none) and icon. */
const DRAW_TOOLS: ReadonlyArray<[DrawTool, string, string, string]> = [
  ['pencil', 'Pencil', 'B', 'brush'],
  ['glow', 'Glow', 'G', 'glow'],
  ['eraser', 'Eraser', 'E', 'eraser'],
  ['fill', 'Fill', 'F', 'fill'],
  ['line', 'Line', 'L', 'lineTool'],
  ['rect', 'Rectangle', 'R', 'rectTool'],
  ['circle', 'Circle', 'O', 'circleTool'],
  ['shade', 'Shade', 'S', 'shade'],
  ['noise', 'Noise', 'N', 'noise'],
  ['eyedropper', 'Eyedropper', 'I', 'eyedropper'],
  ['shift', 'Shift pixels', '', 'shift'],
];

const LAYERS: ReadonlyArray<[TextureLayer, string, string]> = [
  ['on', 'active', 'Active'],
  ['off', 'inactive', 'Inactive'],
  ['em', 'emissions', 'Emissions'],
];

export function createStudioCommands(ctx: StudioContext, hooks: StudioCommandHooks): Command[] {
  const S = '#st-';
  const hasPart = () => Boolean(selectedElement(ctx));
  // Transform quick actions leave locked parts alone, as their disabled buttons did.
  const editablePart = () => { const el = selectedElement(ctx); return Boolean(el && !el.locked); };
  return [
    // History
    { id: 'studio.undo', label: 'Undo', shortcut: 'Ctrl+Z', run: () => hooks.undo() },
    { id: 'studio.redo', label: 'Redo', shortcut: ['Ctrl+Shift+Z', 'Ctrl+Y'], run: () => hooks.redo() },

    // Mode
    { id: 'studio.mode.edit', label: 'Edit UV/Mesh', checked: () => ctx.editMode === 'edit', run: () => setEditMode(ctx, 'edit') },
    { id: 'studio.mode.paint', label: 'Paint 2D/3D', checked: () => ctx.editMode === 'paint', run: () => setEditMode(ctx, 'paint') },

    // Create
    legacy(ctx, 'studio.block.new', 'New Block', `${S}new-block`),
    { id: 'studio.part.addBox', label: '+ Cube', run: () => addBoxPart(ctx) },
    { id: 'studio.part.addCylinder', label: '+ Cylinder', run: () => addCylinderPart(ctx) },
    { id: 'studio.part.duplicate', label: 'Duplicate', shortcut: 'Ctrl+D', enabled: hasPart, run: () => duplicateSelected(ctx) },
    {
      id: 'studio.part.delete',
      label: 'Delete',
      shortcut: 'Delete',
      enabled: hasPart,
      // In Paint mode the Delete key is left to the painter.
      keyWhen: () => ctx.editMode === 'edit',
      run: () => deleteSelectedPart(ctx),
    },
    legacy(ctx, 'studio.import', 'Import', `${S}import`),

    // Transform
    ...VIEWPORT_TOOLS.map(([tool, label, key]): Command => ({
      id: `studio.tool.${tool}`,
      label,
      shortcut: key,
      checked: () => ctx.vpTool === tool,
      run: () => setViewportTool(ctx, tool),
    })),
    { id: 'studio.gizmo.space', label: 'World / Local', shortcut: 'X', run: () => toggleGizmoSpace(ctx) },
    legacy(ctx, 'studio.snap', 'Snap', `${S}snap-grid`, { checked: () => ctx.snapGrid }),

    // Arrange
    { id: 'studio.part.mirrorX', label: 'Mirror X', enabled: editablePart, run: () => runPartAction(ctx, 'mirror-x') },
    { id: 'studio.part.mirrorY', label: 'Mirror Y', enabled: editablePart, run: () => runPartAction(ctx, 'mirror-y') },
    { id: 'studio.part.mirrorZ', label: 'Mirror Z', enabled: editablePart, run: () => runPartAction(ctx, 'mirror-z') },
    { id: 'studio.part.floor', label: 'Floor', enabled: editablePart, run: () => runPartAction(ctx, 'floor-y') },
    { id: 'studio.part.bakeRotation', label: 'Bake', enabled: editablePart, run: () => runPartAction(ctx, 'rot-bake') },

    // UV
    { id: 'studio.uv.auto', label: 'Auto-UV', run: () => autoUvParts(ctx) },
    selectValue(ctx, 'studio.uv.boxNet', 'Box Net', `${S}uv-mode`, 'box'),

    // Stamp
    legacy(ctx, 'studio.stamp.bevel', 'Bevel', `${S}stamp-bevel`),
    legacy(ctx, 'studio.stamp.rivets', 'Rivets', `${S}stamp-rivets`),
    legacy(ctx, 'studio.stamp.hazard', 'Hazard', `${S}stamp-hazard`),
    legacy(ctx, 'studio.layer.generateInactive', 'Gen Inactive', `${S}auto-off`),

    // Layers
    ...LAYERS.map(([layer, key, label]): Command => ({
      id: `studio.layer.${key}`,
      label,
      checked: () => ctx.store.activeLayer === layer,
      run: () => setActiveLayer(ctx, layer),
    })),

    // Layout
    {
      id: 'studio.layout.balanced',
      label: 'Balanced Split',
      title: 'Keep the texture editor and the 3D view sharing the centre as the window changes size',
      enabled: () => Boolean(hooks.layout?.()),
      checked: () => hooks.layout?.()?.prefs.center === 'balanced',
      run: () => {
        const l = hooks.layout?.();
        l?.setCenter(l.prefs.center === 'balanced' ? 'classic' : 'balanced');
      },
    },
    ...(['left', 'right'] as const).map((side): Command => ({
      id: `studio.side.${side}`,
      label: side === 'left' ? 'Left Panels' : 'Right Panels',
      enabled: () => Boolean(hooks.layout?.()),
      checked: () => hooks.layout?.()?.isFolded(side) === false,
      run: () => hooks.layout?.()?.toggleSide(side),
    })),

    // Camera
    legacy(ctx, 'studio.camera.home', 'Home', '#st-cam-btns button[data-cam="iso"]'),
    legacy(ctx, 'studio.camera.front', 'Front', '#st-cam-btns button[data-cam="front"]'),
    legacy(ctx, 'studio.camera.top', 'Top', '#st-cam-btns button[data-cam="top"]'),
    legacy(ctx, 'studio.camera.side', 'Side', '#st-cam-btns button[data-cam="side"]'),

    // Display
    legacy(ctx, 'studio.display.wireframe', 'Wireframe', `${S}wire-vis`, { checked: litFrom(ctx, `${S}wire-vis`) }),
    legacy(ctx, 'studio.display.grid', 'Grid', `${S}grid-vis`, { checked: litFrom(ctx, `${S}grid-vis`) }),
    legacy(ctx, 'studio.display.cellBounds', 'Cell Bounds', `${S}cell-vis`, { checked: litFrom(ctx, `${S}cell-vis`) }),
    legacy(ctx, 'studio.display.turntable', 'Turntable', `${S}auto-rot`, { checked: litFrom(ctx, `${S}auto-rot`) }),
    legacy(ctx, 'studio.display.previewState', 'Active / Off', `${S}prev-state`, { shortcut: 'T' }),
    legacy(ctx, 'studio.display.doorTest', 'Test Door', `${S}door-test`),

    // Export
    legacy(ctx, 'studio.export.obj', 'Export .obj', `${S}btn-obj`),
    legacy(ctx, 'studio.export.bbmodel', 'Export .bbmodel', `${S}btn-bb`),
    legacy(ctx, 'studio.export.modZip', 'Export Mod .zip', `${S}btn-packzip`),

    // Painting
    ...DRAW_TOOLS.map(([tool, label, key, icon]): Command => ({
      id: `studio.draw.${tool}`,
      label,
      icon,
      ...(key ? { shortcut: key } : {}),
      checked: () => ctx.drawTool === tool,
      run: () => setDrawTool(ctx, tool),
    })),
    { id: 'studio.brush.smaller', label: 'Smaller brush', shortcut: '[', run: () => setBrushSize(ctx, ctx.brushSize - 1) },
    { id: 'studio.brush.larger', label: 'Larger brush', shortcut: ']', run: () => setBrushSize(ctx, ctx.brushSize + 1) },
  ];
}
