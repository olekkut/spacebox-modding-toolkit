// Writes olekkut's Blast Doors (an original Spacebox v0.1.5 Extension) into a Spacebox install.
// Usage: npx tsx scripts/build-doors-mod.ts [target-folder]
// Default target: <Spacebox>/Mods/Extensions/<DOORS_FOLDER_NAME>, derived from SPACEBOX_GAMESET (Mods/GameSets/Default).
// Also removes the retired "olekkut's Capital Shipwright" folder from the same Extensions folder.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DOORS_FOLDER_NAME, buildDoorsFiles } from '../src/core/doors';

let target = process.argv[2];
if (!target) {
  const gs = process.env.SPACEBOX_GAMESET;
  if (!gs) throw new Error('Pass a target folder or set SPACEBOX_GAMESET (.../Mods/GameSets/Default)');
  target = join(resolve(gs), '..', '..', 'Extensions', DOORS_FOLDER_NAME);
}
target = resolve(target);
if (!/blast doors$/i.test(target)) throw new Error(`Refusing to write to "${target}": the folder name must end with Blast Doors`);

const old = join(dirname(target), "olekkut's Capital Shipwright");
if (existsSync(old)) { rmSync(old, { recursive: true, force: true }); console.log(`Doors: removed old folder ${old}`); }

rmSync(target, { recursive: true, force: true });
const files = buildDoorsFiles();
for (const [rel, bytes] of Object.entries(files)) {
  const p = join(target, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, bytes);
}
console.log(`Doors: wrote ${Object.keys(files).length} files to ${target}`);
