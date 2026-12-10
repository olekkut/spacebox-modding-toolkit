// Ship Builder commands (docs/architecture/ui-modules.md, Ship Builder step 1). One command per Ships ribbon button,
// running the builder's own actions instead of clicking its controls. The ribbon, the command search and plugins reach
// them by id. The builder's keyboard shortcuts stay in the builder for now, so the commands carry none.

import type { Command } from '../commands/registry';
import type { Tool } from '../../viewer/viewer';
import type { ShipActions, ShipView } from './ship-builder-panel';

/** Tools of the Tool group: command id suffix, label and what the tool does. */
const TOOLS: ReadonlyArray<readonly [Tool, string, string]> = [
  ['remap', 'Remap', 'Click a block to pick its source type'],
  ['place', 'Place', 'Attach the selected Spacebox block'],
  ['erase', 'Erase', 'Remove blocks'],
];

/** Camera views of the View group. */
const VIEWS: ReadonlyArray<readonly [ShipView, string, string]> = [
  ['fit', 'Fit', 'Fit the structure (F)'],
  ['front', 'Front', 'Front view'],
  ['top', 'Top', 'Top view'],
  ['side', 'Side', 'Side view'],
  ['iso', 'Iso', 'Isometric view'],
];

/**
 * The Ship Builder's commands. `actions()` is null until the builder exists; its commands are greyed out meanwhile.
 */
export function createShipCommands(actions: () => ShipActions | null): Command[] {
  const has = () => actions() !== null;
  const cmds: Command[] = [
    {
      id: 'ships.source.open',
      label: 'Open Structure',
      title: 'Open .schem, .litematic, .nbt or .sbs',
      enabled: has,
      run: () => actions()?.openStructure(),
    },
    {
      id: 'ships.source.generate',
      label: 'Generate 3D',
      title: 'Generate a structure from a formula, SDF or fractal',
      enabled: has,
      run: () => actions()?.generate(),
    },
    { id: 'ships.source.demo', label: 'Demo Ship', title: 'Load the demo ship', enabled: has, run: () => actions()?.loadDemo() },
  ];
  for (const [tool, label, title] of TOOLS) {
    cmds.push({
      id: `ships.tool.${tool}`,
      label,
      title,
      enabled: has,
      checked: () => actions()?.tool() === tool,
      run: () => actions()?.setTool(tool),
    });
  }
  cmds.push(
    {
      id: 'ships.history.undo',
      label: 'Undo',
      title: 'Undo the last ship edit (Ctrl+Z)',
      enabled: () => Boolean(actions()?.canUndo()),
      run: () => actions()?.undo(),
    },
    {
      id: 'ships.history.redo',
      label: 'Redo',
      title: 'Redo (Ctrl+Y)',
      enabled: () => Boolean(actions()?.canRedo()),
      run: () => actions()?.redo(),
    },
    {
      id: 'ships.shape.hollow',
      label: 'Hollow',
      title: 'Keep only the shell of the structure',
      enabled: has,
      checked: () => Boolean(actions()?.hollow()),
      run: () => {
        const a = actions();
        a?.setHollow(!a.hollow());
      },
    },
    { id: 'ships.shape.resetCrop', label: 'Reset Crop', title: 'Reset the crop box', enabled: has, run: () => actions()?.resetCrop() },
    {
      id: 'ships.shape.mirror',
      label: 'Mirror Z',
      title: 'Mirror the structure front to back',
      enabled: has,
      checked: () => Boolean(actions()?.mirror()),
      run: () => {
        const a = actions();
        a?.setMirror(!a.mirror());
      },
    },
    {
      id: 'ships.view.autoRotate',
      label: 'Auto-Rotate',
      title: 'Turntable',
      enabled: has,
      checked: () => Boolean(actions()?.autoRotate()),
      run: () => {
        const a = actions();
        a?.setAutoRotate(!a.autoRotate());
      },
    },
  );
  for (const [view, label, title] of VIEWS) {
    cmds.push({ id: `ships.view.${view}`, label, title, enabled: has, run: () => actions()?.view(view) });
  }
  cmds.push(
    {
      id: 'ships.export.saveProfile',
      label: 'Save Profile',
      title: 'Save the block mapping profile',
      enabled: () => Boolean(actions()?.canSaveProfile()),
      run: () => actions()?.saveProfile(),
    },
    {
      id: 'ships.export.loadProfile',
      label: 'Load Profile',
      title: 'Load a block mapping profile',
      enabled: has,
      run: () => actions()?.loadProfile(),
    },
    {
      id: 'ships.export.sbs',
      label: 'Export .sbs',
      title: 'Export the Spacebox ship blueprint',
      enabled: () => Boolean(actions()?.canExport()),
      run: () => actions()?.exportSbs(),
    },
  );
  return cmds;
}
