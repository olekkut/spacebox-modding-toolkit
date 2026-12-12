// Writes the olekkut's MechWorks Extension into a Spacebox install.
// Usage: npx tsx scripts/build-mechworks-mod.ts [target-folder]
// Default target: <Spacebox>/Mods/Extensions/<MECHWORKS_FOLDER_NAME>, derived from SPACEBOX_GAMESET.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DEFAULT_OBJ_SPEC, detectObjSpec } from '../src/core/aeroshapes';
import { MECHWORKS_FOLDER_NAME, MECH_MOBS, MECH_SPECS, buildMechWorksFiles } from '../src/core/mechworks';

const gsEnv = process.env.SPACEBOX_GAMESET;
let target = process.argv[2];
if (!target) {
  if (!gsEnv) throw new Error('Pass a target folder or set SPACEBOX_GAMESET (.../Mods/GameSets/Default)');
  target = join(resolve(gsEnv), '..', '..', 'Extensions', MECHWORKS_FOLDER_NAME);
}
target = resolve(target);
if (!/mechworks$/i.test(target)) throw new Error(`Refusing to write to "${target}": the folder name must end with MechWorks`);

let spec = DEFAULT_OBJ_SPEC;
if (gsEnv) {
  const obj = join(resolve(gsEnv), 'Models', 'Blocks', 'torch.obj');
  const json = join(resolve(gsEnv), 'Blocks', 'Lights', 'light_white', 'light_white.json');
  if (existsSync(obj) && existsSync(json)) {
    spec = detectObjSpec(readFileSync(obj, 'utf8'), readFileSync(json, 'utf8'));
    console.log(`MechWorks: model spec from torch.obj: min [${spec.min.join(', ')}], model suffix "${spec.modelSuffix}"`);
  }
}

rmSync(target, { recursive: true, force: true });
const files = buildMechWorksFiles(spec);
for (const [rel, bytes] of Object.entries(files)) {
  const p = join(target, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, bytes);
}
console.log(
  `MechWorks: wrote ${Object.keys(files).length} files for ${MECH_SPECS.length} volumetric blocks and ${MECH_MOBS.length} mobs to ${target}`,
);
