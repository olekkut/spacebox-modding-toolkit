// Tests that need proprietary or large local files read their paths from environment variables and are skipped
// when a variable is not set, so CI stays green with no game files in the repo.
//   SPACEBOX_GAMESET     Spacebox install: Mods/GameSets/Default (or another GameSet folder)
//   SPACEBOX_STRUCTURES  Spacebox install: Structures folder (ship.sbs, asteroid.sbs)
//   SMT_TEST_LITEMATIC   an optional local .litematic test model
//   SMT_TEST_SCHEM       an optional local .schem test model
//   SPACEBOX_MECHWORKS   an exported MechWorks Extension mod folder
import { existsSync } from 'node:fs';

function path(name: string): string | undefined {
  const v = process.env[name];
  return v && existsSync(v) ? v : undefined;
}

export const local = {
  gameSet: path('SPACEBOX_GAMESET'),
  structures: path('SPACEBOX_STRUCTURES'),
  litematic: path('SMT_TEST_LITEMATIC'),
  schem: path('SMT_TEST_SCHEM'),
  mechworks: path('SPACEBOX_MECHWORKS'),
};
