<div align="center">

# Modding Toolkit for Spacebox

**Browser-based Mod & GameSet IDE, 3D Block Designer & Pixel Painter, and `.sbs` Ship Builder for Spacebox**

[![Main Channel (Stable)](https://img.shields.io/badge/Launch_Main_(Stable)-olekkut.github.io-38bdf8?style=for-the-badge&logo=googlechrome&logoColor=white)](https://olekkut.github.io/spacebox-modding-toolkit/)
[![Dev Channel (Preview)](https://img.shields.io/badge/Dev_Preview_(Unstable)-pages.dev-f59e0b?style=for-the-badge)](https://dev.spacebox-modding-toolkit.pages.dev)
[![Release](https://img.shields.io/badge/Release-Epoch_0_(Early_Alpha)-d9822b?style=for-the-badge)](https://github.com/olekkut/spacebox-modding-toolkit)
[![Spacebox](https://img.shields.io/badge/Spacebox-0.1.5.1_(0.1.6_WIP)-34d399?style=for-the-badge)](https://github.com/olekkut/spacebox-modding-toolkit)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0--only-a78bfa?style=for-the-badge)](LICENSE)

*100% local in your browser (Chrome, Edge, or Firefox). Zero installs, zero server uploads, zero hosted game assets.*

<br/>

[![Modding Toolkit for Spacebox - Epoch 0 Showcase](docs/assets/showcase.png)](https://olekkut.github.io/spacebox-modding-toolkit/)

</div>

> **Status: Epoch 0 (Early Alpha / Experimental).**
> Built for **Spacebox `v0.1.5.1`** and actively updating for **`v0.1.6`**. Expect bugs and rough edges as the toolkit moves toward **Epoch 1 (0.1.6 parity and stability)**. Unofficial community tool, not affiliated with Spacebox or its developer.

---

## Release Channels & Try It Right Away

| Channel | Branch | Live URL | Stability |
|---|---|---|---|
| **Main (Recommended because relatively "stable" :D)** | `main` | https://olekkut.github.io/spacebox-modding-toolkit/ | Tested Epoch releases; recommended for regular modding work. |
| **Dev (Unstable because it's bleeding-edge preview)** | `dev` | https://dev.spacebox-modding-toolkit.pages.dev | Latest experimental features and UI updates; may contain bugs or breaking changes. |

> Note: Browser preferences and `File > Recover` autosaves are stored locally per domain, so Main and Dev keep separate browser storage.

- **Instant Demo Ship (`?demo`):** Click **Starter Corvette Mk1** on the Start screen (or open `https://olekkut.github.io/spacebox-modding-toolkit/?demo`) to preview an original 989-block procedural `.sbs` ship immediately.
- **Built-in Sample Mods:** Open **MechWorks** (26 volumetric 3D machines), **Blast Doors** (14 sliding airlocks & hangar gates), **AeroShapes** (21 slopes, wedges, slabs, stairs & catwalks), or **ChromaHull** (34 colored composite hull blocks) straight from the Start screen.
- **Load Your Own GameSet:** Click **Default GameSet (Local Folder)** or **Open GameSet / Mod Folder...** to edit your own local `Mods/GameSets/Default` or Extension folder directly from disk.

---

## Workspaces at a Glance

| Workspace | What It Does | Key Highlights |
|---|---|---|
| **Mod IDE** | Full GameSet, Extension & Texture Pack editor | 15 structured editors (Overview, Player, Blocks, Items, Projectiles, Recipes, Disassembly, Loot, Mobs with 3D sensing spheres, World Generation with 3D voxel asteroids & biome maps, Tutorials, Sounds, Atlases up to `4096px`, All Files, Texture Pack) |
| **3D Design Studio** | Clean-room volumetric 3D block modeler & texture painter | Boxes, cylinders (`6-64` segments), `.obj` & `.bbmodel` import/export, 1-Face & 6-Face unfolded cross mapping, native cube export, universal UV editing, `2D / Split / 3D` painter (`16px-1024px`) with `Active`, `Inactive`, and `Emissions` layers |
| **Ship Builder** | `.sbs` blueprint editor, converter & 3D math generator | Convert Minecraft `.schem`, `.litematic`, `.schematic`, `.nbt`, and `.mcstructure` files to `.sbs`; WorldEdit-style math formula generator; click-to-remap, manual Place/Erase with orientation & roll (`R` / `Shift+R`), cross-section crop, hollowing, and direct `.sbs` export |

---

## Epoch Roadmap

- **Epoch 0 (Current - Early Alpha):** Browser Mod IDE, 3D Block Designer & 2D/3D Pixel Painter, `.sbs` Ship Builder, and 4 procedural sample Extensions targeting Spacebox `0.1.5.1`.
- **Epoch 1 (Next):** Full Spacebox `0.1.6` schema parity, stability improvements, and community-reported fixes.
- **Epoch 2 (Future):** Deeper visual tooling, advanced multi-block/animation workflows, and expanded template libraries.

---

## Command-Line Structure Converter

Convert Minecraft structures to Spacebox `.sbs` directly from the terminal:

```bash
npm install
npx tsx scripts/convert.ts model.litematic out.sbs --gameset "<Spacebox>/Mods/GameSets/Default" --crop-min ,1, --report
```

Pick the GameSet folder itself (for example `Mods/GameSets/Default`), not the game's root folder.

Options: `--profile ship|asteroid|file.json`, `--crop-min x,y,z`, `--crop-max x,y,z`, `--hollow [thickness]`, `--no-hollow`, `--flip-z`, `--name`, `--author`, `--description`, `--report`.

---

## Development

```bash
npm install
npm run dev       # local dev server
npm run typecheck # TypeScript type check (tsc --noEmit)
npm test          # unit & component test suite (local-file tests skip automatically when env vars are unset)
npm run build     # production static build in dist/ (emits nucleation.wasm alongside the page)
```

Optional environment variables for local-file integration tests (see `tests/local-paths.ts`):
- `SPACEBOX_GAMESET`: path to a local Spacebox `Mods/GameSets/Default` folder
- `SPACEBOX_STRUCTURES`: path to a local Spacebox `Structures` folder
- `SMT_TEST_LITEMATIC` / `SMT_TEST_SCHEM`: optional local Minecraft schematics for converter tests
- `SPACEBOX_MECHWORKS`: optional exported MechWorks extension folder

```text
src/core/     Pure TypeScript schemas, parsers, converters, 3D geometry & pixel engine (zero DOM / Three.js imports)
src/viewer/   Three.js instanced ship & blueprint viewport
src/ui/       Application shell, Mod IDE panels, 3D Design Studio UI, previews, dock manager & ribbon
src/node/     Node-only filesystem helpers for CLI & tests
data/         Minecraft block metadata generated from Nucleation's block database (MIT)
public/demo/  Original procedural demo ship (starter_corvette.sbs, generated by scripts/generate-demo-ship.ts)
docs/assets/  Clean-room showcase visual (only original procedural sample assets)
```

No Spacebox textures, models, sounds, or other game files are included in this repository. The built-in fallback block list in `src/core/fallback.ts` holds only default block IDs, categories, sizes, and approximate colors so `.sbs` files can be previewed before you select your own GameSet folder.

---

## Licensing, Trademarks & Third-Party Notices

### Code License (`AGPL-3.0-only`)
Copyright © 2026 olekkut.

The source code of **Modding Toolkit for Spacebox** is licensed exclusively under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** (see [LICENSE](LICENSE)).
If you modify this software and make it available over a network (including hosting a modified web deployment), you must make the corresponding source code of your modified version available under `AGPL-3.0-only`.

See [CONTRIBUTING.md](CONTRIBUTING.md) regarding bug reports, feature suggestions, and the repository's copyright/CLA policy for external pull requests.

### Branding & Trademarks
The name **"Modding Toolkit for Spacebox"**, associated logos, and visual branding are reserved by the author and are **not** granted under the `AGPL-3.0-only` code license. Forks must use a distinct name and branding so as not to imply official affiliation or endorsement.

Spacebox is the property of its respective developer; this project is an independent, unofficial community tool.

### Third-Party Runtime Dependencies (MIT)
This project bundles the following open-source libraries, each licensed under the **MIT License**:
- **[Three.js](https://threejs.org/)**: 3D WebGL rendering engine (MIT)
- **[fflate](https://github.com/101arrowz/fflate)**: GZIP / ZIP compression and decompression (MIT)
- **[fast-png](https://github.com/image-js/fast-png)**: PNG encoding and decoding (MIT)
- **[Nucleation](https://github.com/Schem-at/Nucleation)**: Minecraft schematic parser (WebAssembly) and block metadata in `data/` (MIT)
- **[FastNoiseLite](https://github.com/Auburn/FastNoiseLite)**: TypeScript noise ports used in procedural world generation previews (MIT)
