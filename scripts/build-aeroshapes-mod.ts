// Writes the AeroShapes Extension (an original Spacebox v0.1.5 mod) into a Spacebox install.
// Usage: npx tsx scripts/build-aeroshapes-mod.ts [target-folder]
// Default target: <Spacebox>/Mods/Extensions/<AERO_FOLDER_NAME>, derived from SPACEBOX_GAMESET (Mods/GameSets/Default).
// The model origin and the "Model" naming style are read from the GameSet's own torch.obj and light_white.json.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { AERO_FOLDER_NAME, DEFAULT_OBJ_SPEC, buildAeroShapesFiles, detectObjSpec } from '../src/core/aeroshapes';

const gsEnv = process.env.SPACEBOX_GAMESET;
let target = process.argv[2];
if (!target) {
  if (!gsEnv) throw new Error('Pass a target folder or set SPACEBOX_GAMESET (.../Mods/GameSets/Default)');
  target = join(resolve(gsEnv), '..', '..', 'Extensions', AERO_FOLDER_NAME);
}
target = resolve(target);
if (!/aeroshapes$/i.test(target)) throw new Error(`Refusing to write to "${target}": the folder name must end with AeroShapes`);

let spec = DEFAULT_OBJ_SPEC;
if (gsEnv) {
  const obj = join(resolve(gsEnv), 'Models', 'Blocks', 'torch.obj');
  const json = join(resolve(gsEnv), 'Blocks', 'Lights', 'light_white', 'light_white.json');
  if (existsSync(obj) && existsSync(json)) {
    spec = detectObjSpec(readFileSync(obj, 'utf8'), readFileSync(json, 'utf8'));
    console.log(`AeroShapes: model spec from torch.obj: min [${spec.min.join(', ')}], model suffix "${spec.modelSuffix}"`);
  } else console.warn('AeroShapes: torch.obj or light_white.json not found, using the default model spec');
}

rmSync(target, { recursive: true, force: true });
const files = buildAeroShapesFiles(spec);
for (const [rel, bytes] of Object.entries(files)) {
  const p = join(target, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, bytes);
}
console.log(`AeroShapes: wrote ${Object.keys(files).length} files to ${target}`);
