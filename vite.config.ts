import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// Dev-server only helper: lets `npm run dev` open `/?dev` with a GameSet folder and a model taken from the
// BLOCKPORT_DEV_GAMESET and BLOCKPORT_DEV_MODEL environment variables, so the app can be checked without file dialogs.
/** Finds a Spacebox install in the user's Downloads folder (folder name Spacebox_v<version>_windows), newest first. */
function detectInstall(): string | undefined {
  try {
    const dl = join(homedir(), 'Downloads');
    const names = readdirSync(dl).filter((n) => /^Spacebox_v[\d.]+_windows$/i.test(n)).sort().reverse();
    for (const n of names) if (existsSync(join(dl, n, 'Resources'))) return join(dl, n);
  } catch { /* no Downloads folder */ }
  return undefined;
}

function devFiles(): Plugin {
  return {
    name: 'blockport-dev-files',
    apply: 'serve',
    configureServer(server) {
      const gs = process.env.BLOCKPORT_DEV_GAMESET || process.env.SPACEBOX_GAMESET;
      // Install root: three levels above a GameSet folder when one is given, otherwise auto-detected.
      const install = gs ? join(gs, '..', '..', '..') : detectInstall();
      const model = process.env.BLOCKPORT_DEV_MODEL;
      server.middlewares.use('/__dev', (req, res) => {
        const url = new URL(req.url ?? '/', 'http://x');
        try {
          if (url.pathname === '/info') {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ gameset: !!gs, model: model ? model.split(/[\\/]/).pop() : null }));
          } else if (url.pathname === '/list' && gs) {
            const out: string[] = [];
            const walk = (rel: string) => {
              for (const n of readdirSync(join(gs, rel))) {
                const r = rel ? `${rel}/${n}` : n;
                if (statSync(join(gs, r)).isDirectory()) walk(r); else out.push(r);
              }
            };
            walk('');
            // Install Resources/ live three levels above a GameSet folder (Mobs, Editor, Audio, Player, Skins, UI/Effects/Items).
            const installRoot = install!;
            const walkInstall = (sub: string) => {
              try {
                for (const n of readdirSync(join(installRoot, sub))) {
                  const rel = `${sub}/${n}`;
                  if (statSync(join(installRoot, rel)).isDirectory()) walkInstall(rel);
                  else out.push(rel);
                }
              } catch { /* not present */ }
            };
            for (const sub of [
              'Resources/Models/Mobs',
              'Resources/Textures/Mobs',
              'Resources/Editor',
              'Resources/Audio',
              'Resources/Models/Player',
              'Resources/Textures/Skins',
              'Resources/Textures/UI',
              'Resources/Textures/Effects',
              'Resources/Textures/Items',
            ]) {
              walkInstall(sub);
            }
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(out));
          } else if (url.pathname === '/file' && (gs || install)) {
            const p = (url.searchParams.get('p') ?? '').replace(/\\/g, '/');
            if (p.split('/').includes('..')) throw new Error('bad path');
            if (p.startsWith('Resources/') && install) res.end(readFileSync(join(install, p)));
            else if (gs) res.end(readFileSync(join(gs, p)));
            else { res.statusCode = 404; res.end(); }
          } else if (url.pathname === '/sound' && (gs || install)) {
            // Finds a sound by key (file-name stem) in the GameSet, the base Empty set and the game's own audio folder.
            const key = (url.searchParams.get('key') ?? '').replace(/\\/g, '/').split('/').pop()!.replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase();
            const roots = [gs && join(gs, 'Sounds'), install && join(install, 'Mods', 'GameSets', 'Empty', 'Sounds'), install && join(install, 'Resources', 'Audio')].filter(Boolean) as string[];
            const find = (dir: string): string | undefined => {
              for (const n of readdirSync(dir)) {
                const full = join(dir, n);
                if (statSync(full).isDirectory()) { const r = find(full); if (r) return r; }
                else if (n.replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase() === key && /\.(ogg|wav|mp3)$/i.test(n)) return full;
              }
              return undefined;
            };
            let found: string | undefined;
            for (const r of roots) { try { found = find(r); } catch { /* missing folder */ } if (found) break; }
            if (!key || !found) { res.statusCode = 404; res.end(); }
            else {
              res.setHeader('content-type', /\.wav$/i.test(found) ? 'audio/wav' : /\.mp3$/i.test(found) ? 'audio/mpeg' : 'audio/ogg');
              res.end(readFileSync(found));
            }
          } else if (url.pathname === '/model' && model) {
            res.end(readFileSync(model));
          } else { res.statusCode = 404; res.end(); }
        } catch { res.statusCode = 500; res.end(); }
      });
    },
  };
}

// Production build: ship Nucleation's wasm next to the page and point its loader at it.
function nucleationWasm(): Plugin {
  return {
    name: 'blockport-nucleation-wasm',
    apply: 'build',
    transform(_code, id) {
      if (id.replace(/\\/g, '/').endsWith('nucleation/diplomat.config.mjs')) {
        return { code: "export default { wasm_path: new URL('nucleation.wasm', document.baseURI) };", map: null };
      }
      return null;
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'nucleation.wasm', source: readFileSync(join('node_modules', 'nucleation', 'nucleation.wasm')) });
    },
  };
}

function detectBuildChannel(): 'main' | 'dev' {
  const raw =
    process.env.VITE_APP_CHANNEL ||
    process.env.CF_PAGES_BRANCH ||
    process.env.GITHUB_REF_NAME ||
    (() => {
      try {
        return execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      } catch {
        return 'main';
      }
    })();
  const norm = raw.trim().toLowerCase();
  return norm === 'main' || norm === 'master' ? 'main' : 'dev';
}

/** Runs a git command for the build stamp; '' on any failure. */
function git(args: string): string {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 }).trim();
  } catch {
    return '';
  }
}

/** Build stamp shown in the app: commit count (build number), short commit and commit date. */
function detectBuildInfo(): { number: number | null; sha: string; date: string } {
  // CI and Cloudflare Pages clone shallowly; the commit count needs the full history.
  if (git('rev-parse --is-shallow-repository') === 'true') git('fetch --unshallow --quiet');
  const full = git('rev-parse --is-shallow-repository') === 'false';
  const count = Number(git('rev-list --count HEAD'));
  const sha = (process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || git('rev-parse HEAD')).slice(0, 7);
  return { number: full && count > 0 ? count : null, sha, date: git('log -1 --format=%cI') };
}

// Set base to the repository name when publishing to GitHub Pages.
export default defineConfig({
  base: './',
  define: {
    __APP_CHANNEL__: JSON.stringify(detectBuildChannel()),
    __APP_BUILD__: JSON.stringify(detectBuildInfo()),
  },
  plugins: [devFiles(), nucleationWasm()],
  optimizeDeps: { include: ['three', 'fast-png', 'fflate'], exclude: ['nucleation'], rolldownOptions: {} },
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /node_modules[\\/]three[\\/]build/ },
            { name: 'three-controls', test: /node_modules[\\/]three[\\/]examples/ },
            { name: 'vendor-codecs', test: /node_modules[\\/](?:fflate|fast-png|nucleation)/ },
            { name: 'schema-rules', test: /src[\\/]schema[\\/]/ },
            { name: 'field-help', test: /src[\\/]core[\\/](?:spacebox-help|field-schema)/ },
            { name: 'schema-core', test: /src[\\/](?:core|schema)[\\/]/ },
            { name: 'ui-previews', test: /src[\\/]ui[\\/](?:preview[\\/]|block-thumb-renderer)/ },
            {
              name: 'mod-ide-world',
              test: /src[\\/]ui[\\/]panels[\\/](?:generation|recipes|tutorials|loot|disassembly|atlases|texture-pack|sounds|all-files)-panel/,
            },
          ],
        },
      },
    },
  },
});
