# Spacebox Modding Schema Diff: `0.1.5.1` -> `0.1.6`

Audit of the official [SpaceboxModding](https://github.com/PasterLak/SpaceboxModding) documentation (`v0.1.5` vs `v0.1.6` and `changes.md`).

---

## 1. Version Identification (`config.json` & `pack.json`)

- **GameSet (`Mods/GameSets/<Name>/config.json`):**
  - `Version`: string compared component-by-component numerically (a leading `v` is ignored; e.g. `"0.1.5"`, `"0.1.5.1"`, `"0.1.6"`). Default `"0"`.
  - `Extends`: `"empty"` for a base GameSet (like Default).
- **Extension (`Mods/Extensions/<Name>/config.json`):**
  - `Version`: the extension's own version (e.g. `"1.0"`).
  - `MinBaseVersion` / `MaxBaseVersion`: bounds checked against the base GameSet's `Version`. Mods created with `0.1.6` set `"MinBaseVersion": "0.1.6"` when using `0.1.6` IDs or fields; extensions targeting `0.1.5` / `0.1.5.1` (or with empty `MinBaseVersion`) trigger automatic Default ID rename remapping in-game.
  - `OptionalIncludes` *(new in 0.1.6)*: soft extension dependencies paired with conditional `With/<id>/` folders.
- **Texture Pack (`Mods/TexturePacks/<Name>/pack.json`):**
  - `Id`, `Name`, `Description`, `Author`, `Version` (no base-version constraint field; `0.1.6` adds translucent alpha 10%-90%, lamp `Inactive`, and tank/oxygen `Empty` / `Full` / `EmptyInactive` textures).

---

## 2. New in `0.1.6`

### Block Types (14 new)
Added to the 28 types from `0.1.5.1` (`block`, `mineral`, `invisible`, `storage`, `craftingtable`, `furnace`, `crusher`, `modular`, `disassembler`, `generator`, `cable`, `consumer`, `analyzer`, `radar`, `oxygengenerator`, `gravity`, `dnareconstructor`, `claim`, `door`, `sign`, `frame`, `pipe`, `explosive`, `thruster`, `shipconsole`, `cannon`, `shipcamera`, `interactive`):
- **Ships & fuel:** `gyroscope`, `tank`, `fuelport`, `spotlight`
- **Docking & air/doors:** `airlock`, `vent`
- **Logistics & production:** `sorter`, `assembler`
- **Devices & furniture:** `repairbench`, `charger`, `neonsign`, `waypointbeacon`, `bait`, `repellent`

### Block Components (2 new)
Added to `0.1.5.1` components (`processing`, `storage`, `generator`, `consumer`, `light`):
- `dispenser` (requires `storage`; settings section `Dispenser`)
- `assembler` (crafts crafting-table blueprints; settings section `Assembler`; also implicit on block type `assembler`)

### Block JSON Fields (new in `0.1.6`)
- **Placement / interaction:** `Rotatable`, `Upright`, `FacesPlayer`, `Steps`, `Climbable`, `Seat`
- **Visual / sensing:** `SenseColor`, `GlowsWhenDropped`
- **Textures:** `Textures.Empty`, `Textures.Full`, `Textures.EmptyInactive` (plus translucent alpha `10%-90%` rendering and lamp `Inactive` support)
- **Type-specific sections / fields:**
  - `Door.AutoCloseMode` (`"powered"` | `"never"` | `"always"`)
  - `OxygenGenerator.Volume` (air volume budget replacing fixed radius)
  - `Gravity.InsideOnly`, `Gravity.PlayerGravityScale`, `Gravity.BlackHole`
  - `Explosive.OreDropChance`, `Explosive.RockDropChance`
  - `Pipe.FilterSlots` (replaces single filter slot)
  - `Thruster.MaxSpeed`
  - New sections: `Gyroscope`, `Tank`, `FuelPort`, `Spotlight`, `Airlock`, `Vent`, `Sorter`, `Assembler`, `RepairBench`, `Charger`, `NeonSign`, `WaypointBeacon`, `Repellent`, `Dispenser`

### Item Types & Fields (new in `0.1.6`)
- **3 new item types:** `melee`, `locator`, `death_beacon` (added to `item`, `drill`, `weapon`, `consumable`, `equipment`, `repair_tool`, `mob_spawner`, `picture`)
- **Common item fields:** `Durability`, `RepairMaterials`, `BindsToOwner`
- **Weapon fields:** `Charge`, `Homing`, `ClickToFire`, `ClickFireRateBonus`, `Silent`
- **Consumable fields:** `Boost`, `SoundVolume`
- **Equipment fields:** `ShotProtection`

### Projectiles, Mobs, Loot, World Gen & Folder Layout (new in `0.1.6`)
- **Projectiles:** `Look`, `LookScale`, `ImpactSound`, `BreaksOnly`, `AfterDestroyBlockDeviation`, `Emp`
- **Mobs:** new behaviours `guard`, `egg`, `homing`; sections `Gun`, `Combat`, `Beam`, `Glow`, `Parts`, `Variants`, `Launcher`, `Homing`; fields `BaitBlocks`, `HostileMobs`, `Electronic`, `IgnoresGravity`, `SneakNoticeRange`
- **Loot:** weighted pick groups (`Pick`, `Weight`, `MinRolls`, `MaxRolls`), `MaxPerStructure`
- **Ships (`ships.json`):** `FuelPerThrust`, `FuelPerTorque`, `AngularDrag`, updated `MaxSpeed` (40 in Default)
- **Settings & game modes:** `disassembly.json` `UncraftableTimeMultiplier`; `Optional/lighting.json` `CaveAmbient`; GameMode rule `ToggleFlight`
- **Tutorials:** task types `pin_recipe`, `set_ship_key`
- **New folders:**
  - `Structures/` and `Structures/Pools/` (JSON generated structures + `generator.json` `Structures` & `Spacers`, generator version 3+)
  - `Presets/` (start presets)
  - `Languages/<code>/` (localization files)
  - `With/<id>/` (conditional extension content paired with `OptionalIncludes`)

---

## 3. Renamed, Deprecated, or Removed Between `0.1.5.1` and `0.1.6`

### Default GameSet ID Renames / Removals
| Old ID (`0.1.5.1`) | New ID (`0.1.6`) | Kind |
|---|---|---|
| `safe` | `armored_titanium_crate` | block |
| `cobalt_bomb` | `thulium_bomb` | block + item |
| `cobalt_flashlight` | `iron_flashlight` | item |
| `picture_mystic_eye` | `picture_ringed_planet` | item |
| `picture_moon_ladder` | `picture_retro_rocket` | item |
| `picture_snail_city` | `picture_synth_highway` | item |
| `picture_book_tree` | `picture_spiral_galaxy` | item |
| `revolver` | *(removed)* | item |

### Behavioral / Field Deprecations
- `Door.AutoClose: false` now maps to `AutoCloseMode: "powered"`; use `"AutoCloseMode": "never"` for doors that never auto-close.
- `Pipe` single filter slot superseded by `FilterSlots`.
- `OxygenGenerator` fixed-radius model superseded by air volume budget (`Volume`).
- `Console` turn/roll keys removed in favor of powered `gyroscope` + mouse steering.
- Non-craftable pictures (`picture_space_station`, `picture_retro_terminal`, `picture_asteroid_belt`, `picture_parasite_hunt`) moved to station/outpost loot.

---

## 4. `.sbs` Ship Blueprint Format

- **No breaking changes to the `.sbs` GZIP-NBT structure format** are documented between `0.1.5.1` and `0.1.6`.
- Note: Generated world structures in `Structures/*.json` use a separate run-length JSON format (`Palette` + `Blocks` + `Slots`), distinct from player-saved `.sbs` ships.
- Saved player structures moved on disk to `%AppData%/Spacebox` (Windows) / `~/.local/share/Spacebox` (Linux), while `Mods/` stays in the game folder.
