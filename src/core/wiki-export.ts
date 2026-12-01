// Clean-room MediaWiki page & Special:Import XML generator for Spacebox Blocks, Items, and Mobs.
// Pure TypeScript: zero DOM or Three.js imports.

import { decode as decodePng, encode as encodePng } from 'fast-png';
import { decodePngToRgba, type StudioProject } from './model-studio';
import type { ItemJSON } from './items';
import type { MobJSON } from './mobs';
import type { BlueprintJSON, CraftingCategories, MachineRecipeCatalog } from './recipes';
import type { LootTable } from './loot';
import type { AsteroidConfig } from './generation';
import { BUILTIN_WIKI_PRESETS, type WikiParserPreset } from './wiki-prefs';

export interface WikiPageOutput {
  title: string;
  slug: string;
  filename: string;
  imageFilename: string;
  wikitext: string;
}

export interface WikiEntityContext {
  modName: string;
  modId: string;
  blocks: StudioProject[];
  items: Map<string, ItemJSON>;
  itemOrder?: string[];
  mobs: Map<string, MobJSON>;
  blueprints: Map<string, BlueprintJSON>;
  machineRecipes: Map<string, MachineRecipeCatalog>;
  categories?: CraftingCategories | null;
  lootTables: Map<string, LootTable>;
  asteroids: Map<string, AsteroidConfig>;
  /** Optional parser preset from Preferences -> Add-ons (defaults to Spacebox Miraheze Wiki). */
  preset?: WikiParserPreset;
}

interface DropRef {
  sourceLabel: string;
  kind: 'mob' | 'chest';
  probability: number;
  minCount: number;
  maxCount: number;
}

interface MachineUseRef {
  inQty: number;
  productId: string;
  outQty: number;
  durationSec: number;
}

interface MachineSourceRef {
  machine: string;
  ingredientId: string;
  inQty: number;
  outQty: number;
  durationSec: number;
}

interface CraftUseRef {
  productId: string;
  inQty: number;
  outQty: number;
}

export const SPACEBOX_WIKI_BASE = 'https://spacebox.miraheze.org/wiki';

export const SPACEBOX_WIKI_LINKS = {
  mainPage: `${SPACEBOX_WIKI_BASE}/Main_Page`,
  blocks: `${SPACEBOX_WIKI_BASE}/Blocks`,
  mobs: `${SPACEBOX_WIKI_BASE}/Mobs`,
  categoryBlocks: `${SPACEBOX_WIKI_BASE}/Category:Blocks`,
  categoryItems: `${SPACEBOX_WIKI_BASE}/Category:Items`,
  categoryMobs: `${SPACEBOX_WIKI_BASE}/Category:Mobs`,
  templateBlockInfobox: `${SPACEBOX_WIKI_BASE}/Template:BlockInfobox`,
  templateItemInfobox: `${SPACEBOX_WIKI_BASE}/Template:ItemInfobox`,
  templateMobInfobox: `${SPACEBOX_WIKI_BASE}/Template:MobInfobox`,
} as const;

export const TEMPLATE_BLOCK_INFOBOX_XML = `<infobox theme="spacebox-block">
  <title source="title">
    <default>{{PAGENAME}}</default>
  </title>

  <image source="image">
    <caption source="caption"/>
  </image>

  <group>
    <header>Specifications</header>
    <data source="Power">
      <label>Power to Drill</label>
      <format>{{{Power}}}</format>
    </data>
    <data source="Mass">
      <label>Mass</label>
      <format>{{{Mass}}} kg</format>
    </data>
    <data source="Health">
      <label>Durability / HP</label>
    </data>
  </group>

  <group collapse="open">
    <header>Crafting &amp; Acquisition</header>
    <data source="Recipe">
      <label>Recipe</label>
    </data>
  </group>
</infobox>
`;

export const TEMPLATE_ITEM_INFOBOX_XML = `<infobox theme="spacebox-item">
  <title source="title">
    <default>{{PAGENAME}}</default>
  </title>
  <image source="image">
    <caption source="caption"/>
  </image>
  <group>
    <header>Specifications</header>
    <data source="Type"><label>Type</label></data>
    <data source="Stack"><label>Max Stack</label></data>
    <data source="Tier"><label>Tier</label></data>
    <data source="Durability"><label>Durability</label></data>
  </group>
</infobox>
`;

export const TEMPLATE_MOB_INFOBOX_XML = `<infobox theme="spacebox-mob">
  <title source="title">
    <default>{{PAGENAME}}</default>
  </title>
  <image source="image">
    <caption source="caption"/>
  </image>
  <group>
    <header>Specifications</header>
    <data source="Health"><label>Health</label></data>
    <data source="Damage"><label>Damage</label></data>
    <data source="Speed"><label>Speed</label></data>
    <data source="Behaviour"><label>Behaviour</label></data>
  </group>
</infobox>
`;

/** Converts a display name to a safe MediaWiki URL/file slug. */
export function wikiPageSlug(name: string): string {
  return String(name ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[<>:"/\\|?*#[\]{}]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Builds a direct Spacebox Miraheze Wiki URL for an entry title (e.g. "Iron Ore" -> ".../wiki/Iron_Ore"). */
export function wikiPageUrl(title: string, baseUrl = SPACEBOX_WIKI_BASE): string {
  const slug = wikiPageSlug(title) || 'Main_Page';
  return `${baseUrl.replace(/\/+$/, '')}/${encodeURIComponent(slug).replace(/%3A/g, ':')}`;
}

/** Permits only valid absolute http: or https: URLs; blocks javascript:, data:, vbscript:, control chars, etc. */
export function sanitizeExternalHttpUrl(rawUrl: string | undefined | null): string | null {
  if (rawUrl === null || rawUrl === undefined) return null;
  const trimmed = String(rawUrl).trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    /* invalid URL */
  }
  return null;
}

/**
 * Produces the canonical Spacebox Miraheze Wiki image filename
 * (e.g. "Iron Ore" -> "Iron_ore.png", "Heavy Rock" -> "Heavy_rock.png").
 */
export function wikiImageFilename(name: string): string {
  const slug = wikiPageSlug(name) || 'Block';
  return `${slug.charAt(0).toUpperCase()}${slug.slice(1).toLowerCase()}.png`;
}

function stripInvalidXmlChars(s: string): string {
  return String(s ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');
}

function escapeXml(s: string): string {
  return stripInvalidXmlChars(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeWikiLinkTitle(s: string): string {
  return String(s ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/[[\]{}|#<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeWikiCell(v: unknown): string {
  return String(v ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\{\{/g, '&#123;&#123;')
    .replace(/\}\}/g, '&#125;&#125;')
    .replace(/\|/g, '&#124;')
    .trim();
}

function buildLookupIndex(ctx: WikiEntityContext) {
  const idToName = new Map<string, string>();
  const catNames = new Map<string, string>();
  const catOrder: string[] = [];

  for (const c of ctx.categories?.Categories ?? []) {
    const cid = c.Id.toLowerCase();
    catNames.set(cid, c.Name);
    catOrder.push(cid);
  }

  for (const p of ctx.blocks) {
    idToName.set(p.meta.blockId, p.meta.name || p.meta.blockId);
  }

  const drillsByTier = new Map<number, Array<{ powerUsage: number; name: string }>>();
  for (const [id, it] of ctx.items) {
    const rec = it as unknown as Record<string, unknown>;
    const name = String(rec.Name ?? id);
    idToName.set(id, name);
    if (String(rec.Type ?? '').toLowerCase() === 'drill' && typeof rec.Tier === 'number') {
      const list = drillsByTier.get(rec.Tier) ?? [];
      list.push({ powerUsage: Number(rec.PowerUsage ?? 999), name });
      drillsByTier.set(rec.Tier, list);
    }
  }
  const tierMinDrill = new Map<number, string>();
  for (const [tier, list] of drillsByTier) {
    list.sort((a, b) => a.powerUsage - b.powerUsage || a.name.localeCompare(b.name));
    if (list[0]) tierMinDrill.set(tier, list[0].name);
  }

  // Crafting recipes (by product ID + reverse used-in lookup)
  const craftByProduct = new Map<string, BlueprintJSON>();
  const usedInCrafts = new Map<string, CraftUseRef[]>();
  const recordBp = (bp: BlueprintJSON) => {
    const prodId = bp.Product?.Item;
    if (!prodId) return;
    if (!craftByProduct.has(prodId)) craftByProduct.set(prodId, bp);
    for (const ing of bp.Ingredients ?? []) {
      if (!ing.Item) continue;
      const list = usedInCrafts.get(ing.Item) ?? [];
      list.push({ productId: prodId, inQty: ing.Quantity ?? 1, outQty: bp.Product.Quantity ?? 1 });
      usedInCrafts.set(ing.Item, list);
    }
  };
  for (const bp of ctx.blueprints.values()) recordBp(bp);
  // Also include inline StudioBlockMeta ingredients for custom mod blocks
  for (const p of ctx.blocks) {
    if (!craftByProduct.has(p.meta.blockId) && p.meta.ingredients.length > 0) {
      recordBp({
        Product: { Item: p.meta.blockId, Quantity: p.meta.makes || 1 },
        Ingredients: p.meta.ingredients.map((i) => ({ Item: i.item, Quantity: i.qty })),
      });
    }
  }

  // Machine recipes (furnace / crusher / etc.)
  const machineUses = new Map<string, Map<string, MachineUseRef[]>>();
  const machineSources = new Map<string, MachineSourceRef[]>();
  for (const [mKey, cat] of ctx.machineRecipes) {
    const mType = String(cat.Type ?? mKey).toLowerCase();
    let byIng = machineUses.get(mType);
    if (!byIng) {
      byIng = new Map();
      machineUses.set(mType, byIng);
    }
    for (const rec of cat.Recipes ?? []) {
      const ingId = rec.Ingredient?.Item;
      const prodId = rec.Product?.Item;
      if (!ingId || !prodId) continue;
      const uList = byIng.get(ingId) ?? [];
      uList.push({
        inQty: rec.Ingredient.Quantity ?? 1,
        productId: prodId,
        outQty: rec.Product.Quantity ?? 1,
        durationSec: rec.DurationSec ?? 0,
      });
      byIng.set(ingId, uList);

      const sList = machineSources.get(prodId) ?? [];
      sList.push({
        machine: mType,
        ingredientId: ingId,
        inQty: rec.Ingredient.Quantity ?? 1,
        outQty: rec.Product.Quantity ?? 1,
        durationSec: rec.DurationSec ?? 0,
      });
      machineSources.set(prodId, sList);
    }
  }

  // Asteroid spawns for blocks & mobs
  const blockAsteroids = new Map<string, Array<{ asteroid: string; kind: string }>>();
  const mobAsteroids = new Map<string, Array<{ asteroid: string; chance: number; maxPerEntity: number }>>();
  for (const [aid, ast] of ctx.asteroids) {
    const rec = ast as unknown as Record<string, unknown>;
    const aname = String(rec.Name ?? rec.Id ?? aid);
    const layers = (rec.Layers as Array<Record<string, unknown>> | undefined) ?? [];
    for (const layer of layers) {
      const fb = typeof layer.FillBlockID === 'string' ? layer.FillBlockID : '';
      if (fb && fb !== 'void') {
        const list = blockAsteroids.get(fb) ?? [];
        if (!list.some((x) => x.asteroid === aname)) list.push({ asteroid: aname, kind: 'main layer' });
        blockAsteroids.set(fb, list);
      }
      const veins = (layer.Veins as Array<Record<string, unknown>> | undefined) ?? [];
      for (const v of veins) {
        const vb = typeof v.BlockId === 'string' ? v.BlockId : '';
        if (vb && vb !== 'void') {
          const list = blockAsteroids.get(vb) ?? [];
          if (!list.some((x) => x.asteroid === aname)) list.push({ asteroid: aname, kind: 'ore/rock vein' });
          blockAsteroids.set(vb, list);
        }
      }
    }
    const mobs = (rec.Mobs as Array<Record<string, unknown>> | undefined) ?? [];
    for (const m of mobs) {
      const mid = typeof m.Mob === 'string' ? m.Mob : '';
      if (!mid) continue;
      const list = mobAsteroids.get(mid) ?? [];
      if (!list.some((x) => x.asteroid === aname)) {
        list.push({
          asteroid: aname,
          chance: Number(m.Chance ?? 0),
          maxPerEntity: Number(m.MaxPerEntity ?? 1),
        });
      }
      mobAsteroids.set(mid, list);
    }
  }

  // Loot tables (mob drops & chests)
  const dropsByItem = new Map<string, DropRef[]>();
  const mobIdsLower = new Set(Array.from(ctx.mobs.keys()).map((k) => k.toLowerCase()));
  for (const [ltKey, table] of ctx.lootTables) {
    const norm = ltKey.toLowerCase();
    const isMob = mobIdsLower.has(norm) || norm === 'mineral_parasite' || norm === 'spacer';
    const mobObj = ctx.mobs.get(ltKey) ?? Array.from(ctx.mobs.entries()).find(([k]) => k.toLowerCase() === norm)?.[1];
    const label = mobObj?.Name
      ? String(mobObj.Name)
      : ltKey.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const entries = Array.isArray(table) ? table : [];
    for (const ent of entries) {
      const eid = (ent as unknown as Record<string, unknown>).ID;
      if (typeof eid !== 'string' || !eid) continue;
      const list = dropsByItem.get(eid) ?? [];
      list.push({
        sourceLabel: label,
        kind: isMob ? 'mob' : 'chest',
        probability: Number((ent as unknown as Record<string, unknown>).Probability ?? 0),
        minCount: Number((ent as unknown as Record<string, unknown>).MinCount ?? 1),
        maxCount: Number((ent as unknown as Record<string, unknown>).MaxCount ?? 1),
      });
      dropsByItem.set(eid, list);
    }
  }

  return {
    idToName,
    catNames,
    catOrder,
    tierMinDrill,
    craftByProduct,
    usedInCrafts,
    machineUses,
    machineSources,
    blockAsteroids,
    mobAsteroids,
    dropsByItem,
  };
}

function drillRequirementPhrase(power: number, tierMinDrill: Map<number, string>): string {
  if (!power || power <= 0) return 'any drill';
  if (tierMinDrill.has(power)) return `a [[${tierMinDrill.get(power)}]] or higher`;
  const higher = Array.from(tierMinDrill.keys()).filter((t) => t >= power).sort((a, b) => a - b);
  if (higher.length > 0) return `a [[${tierMinDrill.get(higher[0]!)}]] or higher`;
  return `a Tier ${power} drill or higher`;
}

function displayName(idToName: Map<string, string>, id: string): string {
  return idToName.get(id) ?? id.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function blockCategoryLabel(project: StudioProject, catNames: Map<string, string>): string {
  const cat = (project.meta.category ?? '').toLowerCase();
  if (cat && catNames.has(cat)) return catNames.get(cat)!;
  const rawType = String(project.meta.rawType ?? project.meta.type ?? '').toLowerCase();
  if (rawType === 'mineral') return 'Minerals & Ores';
  if (cat) return cat.charAt(0).toUpperCase() + cat.slice(1);
  return 'Other';
}

export function generateBlockWiki(ctx: WikiEntityContext, project: StudioProject): WikiPageOutput {
  const preset = ctx.preset ?? BUILTIN_WIKI_PRESETS[0]!;
  const idx = buildLookupIndex(ctx);
  const m = project.meta;
  const raw = (m.rawBlockJson ?? {}) as Record<string, unknown>;
  const bid = m.blockId;
  const title = sanitizeWikiLinkTitle(m.name || bid) || bid;
  const slug = wikiPageSlug(title) || wikiPageSlug(bid) || 'Block';
  const imageFilename = wikiImageFilename(title);
  const imageValue = preset.imageSyntax === 'file-thumb' ? `[[File:${imageFilename}|thumb]]` : imageFilename;
  const btype = String(m.rawType ?? m.type ?? 'block').toLowerCase();
  const power = m.powerToDrill ?? Number(raw.PowerToDrill ?? 0);
  const mass = m.mass ?? Number(raw.Mass ?? 1);
  const dur = m.durability ?? (typeof raw.Durability === 'number' ? raw.Durability : undefined);
  const catLbl = blockCategoryLabel(project, idx.catNames);

  const bpForInfobox = idx.craftByProduct.get(bid);
  const recipeInline = preset.includeRecipeInInfobox && bpForInfobox && bpForInfobox.Ingredients.length > 0
    ? bpForInfobox.Ingredients.map((ing) => `${ing.Quantity || 1}x [[${displayName(idx.idToName, ing.Item)}]]`).join('<br/>')
    : '';

  const lines: string[] = [
    `{{${preset.blockTemplate || 'BlockInfobox'}`,
    `| image = ${imageValue}`,
    `| Mass = ${mass}`,
    `| Power = ${power}`,
    ...(dur !== undefined ? [`| Health = ${dur}`] : []),
    ...(recipeInline ? [`| Recipe = ${recipeInline}`] : []),
    '}}',
    '',
  ];

  // Lead paragraph
  const spawns = idx.blockAsteroids.get(bid) ?? [];
  let lead = btype === 'mineral' && spawns.length > 0
    ? `'''${title}''' is a mineral block found in ${spawns.map((s) => `'''${s.asteroid}'''`).join(', ')}.`
    : btype === 'mineral'
    ? `'''${title}''' is a mineral block in Spacebox.`
    : `'''${title}''' is a ${catLbl.toLowerCase()} block in Spacebox.`;
  const desc = (m.description || String(raw.Description ?? '')).trim();
  if (desc) lead += ` ${desc.endsWith('.') ? desc : `${desc}.`}`;
  lines.push(lead, '');

  // Specifications
  const specs: string[] = [];
  if (dur !== undefined) specs.push(`* '''Durability:''' ${dur}`);
  if (m.efficiency !== undefined && m.efficiency !== 1) specs.push(`* '''Efficiency:''' ${m.efficiency}x`);
  if (m.size && (m.size.x > 1 || m.size.y > 1 || m.size.z > 1)) {
    specs.push(`* '''Size:''' ${m.size.x}x${m.size.y}x${m.size.z} blocks`);
  }
  if (m.storageSize) {
    specs.push(`* '''Storage slots:''' ${m.storageSize.x * m.storageSize.y} (${m.storageSize.x}x${m.storageSize.y})`);
  }
  const gen = (m.generator ?? raw.Generator) as Record<string, unknown> | undefined;
  if (gen && (gen.PowerOutput ?? gen.Output ?? gen.Power) !== undefined) {
    specs.push(`* '''Power output:''' ${gen.PowerOutput ?? gen.Output ?? gen.Power}`);
  }
  const proc = raw.Processing as Record<string, unknown> | undefined;
  if (proc && proc.Power !== undefined) specs.push(`* '''Power consumption:''' ${proc.Power}`);
  const thr = raw.Thruster as Record<string, unknown> | undefined;
  if (thr?.Force !== undefined || m.thrusterForce !== undefined) {
    specs.push(`* '''Thrust force:''' ${thr?.Force ?? m.thrusterForce}`);
  }
  if (thr?.Power !== undefined) specs.push(`* '''Power usage:''' ${thr.Power}`);
  const can = (m.cannon ?? raw.Cannon) as Record<string, unknown> | undefined;
  if (can?.Projectile) specs.push(`* '''Projectile:''' ${displayName(idx.idToName, String(can.Projectile))}`);
  if (can?.FireRate !== undefined) specs.push(`* '''Fire rate:''' ${can.FireRate}`);
  const exp = (m.explosive ?? raw.Explosive) as Record<string, unknown> | undefined;
  if (exp?.Radius !== undefined) specs.push(`* '''Blast radius:''' ${exp.Radius} blocks`);
  if (exp?.Damage !== undefined) specs.push(`* '''Blast damage:''' ${exp.Damage}`);
  if (preset.includeSpecs && specs.length > 0) {
    lines.push('== Specifications ==', ...specs, '');
  }

  // Obtaining
  if (preset.includeObtaining) {
    lines.push('== Obtaining ==', '=== Breaking ===');
    lines.push(`${title} can be obtained by mining it with ${drillRequirementPhrase(power, idx.tierMinDrill)}.`, '');

    if (spawns.length > 0) {
      lines.push('=== Natural Generation ===');
      for (const s of spawns) lines.push(`* Found in '''${s.asteroid}''' (${s.kind}).`);
      lines.push('');
    }

    if (preset.includeMobDrops) {
      const allDrops = idx.dropsByItem.get(bid) ?? [];
      const mobDrops = allDrops.filter((d) => d.kind === 'mob');
      const chestDrops = allDrops.filter((d) => d.kind === 'chest');
      if (mobDrops.length > 0) {
        lines.push('=== Mob Drops ===');
        for (const d of mobDrops) {
          const cnt = d.minCount === d.maxCount ? `${d.minCount}` : `${d.minCount}-${d.maxCount}`;
          lines.push(`* A '''${d.sourceLabel}''' has a ${d.probability}% chance to drop ${cnt} ${title} on death.`);
        }
        lines.push('');
      }
      if (chestDrops.length > 0) {
        lines.push('=== Loot Chests ===');
        for (const d of chestDrops) {
          const cnt = d.minCount === d.maxCount ? `${d.minCount}` : `${d.minCount}-${d.maxCount}`;
          lines.push(`* '''${d.sourceLabel}''': ${d.probability}% chance (${cnt}).`);
        }
        lines.push('');
      }
    }

    const bp = idx.craftByProduct.get(bid);
    if (bp && bp.Ingredients.length > 0) {
      lines.push('=== Crafting ===');
      lines.push(`Produces '''${bp.Product.Quantity || 1}x ${title}''' from:`);
      for (const ing of bp.Ingredients) {
        lines.push(`* ${ing.Quantity || 1}x [[${displayName(idx.idToName, ing.Item)}]]`);
      }
      lines.push('');
    }
  }

  // Usage
  if (preset.includeUsage) {
    lines.push('== Usage ==');
    let hasUsage = false;
    const fUses = idx.machineUses.get('furnace')?.get(bid) ?? [];
    if (fUses.length > 0) {
      hasUsage = true;
      lines.push('=== Smelting (Furnace) ===');
      for (const u of fUses) {
        lines.push(`* ${u.inQty}x ${title} -> ${u.outQty}x [[${displayName(idx.idToName, u.productId)}]] (${u.durationSec}s)`);
      }
      lines.push('');
    }
    const cUses = idx.machineUses.get('crusher')?.get(bid) ?? [];
    if (cUses.length > 0) {
      hasUsage = true;
      lines.push('=== Crushing (Crusher) ===');
      for (const u of cUses) {
        lines.push(`* ${u.inQty}x ${title} -> ${u.outQty}x [[${displayName(idx.idToName, u.productId)}]] (${u.durationSec}s)`);
      }
      lines.push('');
    }
    const craftUses = idx.usedInCrafts.get(bid) ?? [];
    if (craftUses.length > 0) {
      hasUsage = true;
      lines.push('=== Crafting Ingredient ===');
      const seen = new Set<string>();
      for (const u of craftUses) {
        if (seen.has(u.productId)) continue;
        seen.add(u.productId);
        lines.push(`* Used to craft [[${displayName(idx.idToName, u.productId)}]] (${u.inQty}x required)`);
      }
      lines.push('');
    }
    if (!hasUsage) {
      const fallback = btype === 'storage'
        ? `${title} is placed on ships or stations to store items.`
        : btype === 'generator'
        ? `${title} supplies electrical power to connected ship or station systems.`
        : btype === 'thruster'
        ? `${title} provides propulsion for player-built ships.`
        : btype === 'cannon'
        ? `${title} mounts on ships or stations for combat defense and offense.`
        : btype === 'door'
        ? `${title} provides an opening hatch or airlock barrier for ships and bases.`
        : `${title} is used in ship and station construction.`;
      lines.push(fallback, '');
    }
  }

  lines.push(`[[Category:${preset.blockCategory || 'Blocks'}]]`);
  return { title, slug, filename: `${slug}.wikitext`, imageFilename, wikitext: `${lines.join('\n').trim()}\n` };
}

export function generateItemWiki(ctx: WikiEntityContext, itemId: string, item: ItemJSON): WikiPageOutput {
  const idx = buildLookupIndex(ctx);
  const preset = ctx.preset ?? BUILTIN_WIKI_PRESETS[0]!;
  const rec = item as unknown as Record<string, unknown>;
  const title = sanitizeWikiLinkTitle(String(rec.Name ?? itemId)) || itemId;
  const slug = wikiPageSlug(title) || wikiPageSlug(itemId) || 'Item';
  const imageFilename = wikiImageFilename(title);
  const imageValue = preset.imageSyntax === 'file-thumb' ? `[[File:${imageFilename}|thumb]]` : imageFilename;
  const itype = String(rec.Type ?? 'item');
  const maxStack = rec.MaxStack ?? 64;
  const cat = String(rec.Category ?? '').toLowerCase();
  const catLbl = idx.catNames.get(cat) ?? (cat || itype);

  const lines: string[] = [
    `{{${preset.itemTemplate || 'ItemInfobox'}`,
    `| image = ${imageValue}`,
    `| Type = ${itype}`,
    `| Stack = ${maxStack}`,
    ...(typeof rec.Tier === 'number' ? [`| Tier = ${rec.Tier}`] : []),
    ...(typeof rec.Durability === 'number' ? [`| Durability = ${rec.Durability}`] : []),
    '}}',
    '',
  ];

  let lead = `'''${title}''' is an item (${catLbl}) in Spacebox.`;
  const desc = String(rec.Description ?? '').trim();
  if (desc) lead += ` ${desc.endsWith('.') ? desc : `${desc}.`}`;
  lines.push(lead, '');

  const specs: string[] = [];
  if (typeof rec.Tier === 'number') specs.push(`* '''Tier:''' ${rec.Tier}`);
  if (typeof rec.Damage === 'number') specs.push(`* '''Damage:''' ${rec.Damage}`);
  if (typeof rec.Range === 'number') specs.push(`* '''Range:''' ${rec.Range}`);
  if (typeof rec.PowerUsage === 'number') specs.push(`* '''Power usage:''' ${rec.PowerUsage}`);
  if (typeof rec.FireRate === 'number') specs.push(`* '''Fire rate:''' ${rec.FireRate}`);
  if (typeof rec.Projectile === 'string' && rec.Projectile) specs.push(`* '''Projectile:''' ${displayName(idx.idToName, rec.Projectile)}`);
  if (typeof rec.HealAmount === 'number') specs.push(`* '''Restores health:''' ${rec.HealAmount}`);
  if (typeof rec.OxygenAmount === 'number') specs.push(`* '''Restores oxygen:''' ${rec.OxygenAmount}`);
  if (typeof rec.Durability === 'number') specs.push(`* '''Durability:''' ${rec.Durability}`);
  if (preset.includeSpecs && specs.length > 0) lines.push('== Specifications ==', ...specs, '');

  // Obtaining
  if (preset.includeObtaining) {
    lines.push('== Obtaining ==');
    let hasObtain = false;
    const bp = idx.craftByProduct.get(itemId);
    if (bp && bp.Ingredients.length > 0) {
      hasObtain = true;
      lines.push('=== Crafting ===');
      lines.push(`Produces '''${bp.Product.Quantity || 1}x ${title}''' from:`);
      for (const ing of bp.Ingredients) {
        lines.push(`* ${ing.Quantity || 1}x [[${displayName(idx.idToName, ing.Item)}]]`);
      }
      lines.push('');
    }
    const mSources = idx.machineSources.get(itemId) ?? [];
    if (mSources.length > 0) {
      hasObtain = true;
      lines.push('=== Processing ===');
      for (const s of mSources) {
        const mLbl = s.machine.charAt(0).toUpperCase() + s.machine.slice(1);
        lines.push(`* '''${mLbl}:''' ${s.inQty}x [[${displayName(idx.idToName, s.ingredientId)}]] -> ${s.outQty}x ${title} (${s.durationSec}s)`);
      }
      lines.push('');
    }
    if (preset.includeMobDrops) {
      const drops = idx.dropsByItem.get(itemId) ?? [];
      if (drops.length > 0) {
        hasObtain = true;
        lines.push('=== Drops & Loot ===');
        for (const d of drops) {
          const cnt = d.minCount === d.maxCount ? `${d.minCount}` : `${d.minCount}-${d.maxCount}`;
          lines.push(`* '''${d.sourceLabel}''': ${d.probability}% chance (${cnt}).`);
        }
        lines.push('');
      }
    }
    if (!hasObtain) {
      lines.push(`${title} is obtained through gameplay or custom mod loot tables.`, '');
    }
  }

  // Usage
  if (preset.includeUsage) {
    lines.push('== Usage ==');
    let hasUsage = false;
    const craftUses = idx.usedInCrafts.get(itemId) ?? [];
    if (craftUses.length > 0) {
      hasUsage = true;
      lines.push('=== Crafting Ingredient ===');
      const seen = new Set<string>();
      for (const u of craftUses) {
        if (seen.has(u.productId)) continue;
        seen.add(u.productId);
        lines.push(`* Used to craft [[${displayName(idx.idToName, u.productId)}]] (${u.inQty}x required)`);
      }
      lines.push('');
    }
    const fUses = idx.machineUses.get('furnace')?.get(itemId) ?? [];
    if (fUses.length > 0) {
      hasUsage = true;
      lines.push('=== Smelting (Furnace) ===');
      for (const u of fUses) {
        lines.push(`* ${u.inQty}x ${title} -> ${u.outQty}x [[${displayName(idx.idToName, u.productId)}]] (${u.durationSec}s)`);
      }
      lines.push('');
    }
    const cUses = idx.machineUses.get('crusher')?.get(itemId) ?? [];
    if (cUses.length > 0) {
      hasUsage = true;
      lines.push('=== Crushing (Crusher) ===');
      for (const u of cUses) {
        lines.push(`* ${u.inQty}x ${title} -> ${u.outQty}x [[${displayName(idx.idToName, u.productId)}]] (${u.durationSec}s)`);
      }
      lines.push('');
    }
    if (!hasUsage) {
      lines.push(`${title} is equipped or used directly by the player.`, '');
    }
  }

  lines.push(`[[Category:${preset.itemCategory || 'Items'}]]`);
  return { title, slug, filename: `${slug}.wikitext`, imageFilename, wikitext: `${lines.join('\n').trim()}\n` };
}

export function generateMobWiki(ctx: WikiEntityContext, mobId: string, mob: MobJSON): WikiPageOutput {
  const idx = buildLookupIndex(ctx);
  const preset = ctx.preset ?? BUILTIN_WIKI_PRESETS[0]!;
  const rec = mob as unknown as Record<string, unknown>;
  const title = sanitizeWikiLinkTitle(String(rec.Name ?? mobId)) || mobId;
  const slug = wikiPageSlug(title) || wikiPageSlug(mobId) || 'Mob';
  const imageFilename = wikiImageFilename(title);
  const imageValue = preset.imageSyntax === 'file-thumb' ? `[[File:${imageFilename}|thumb]]` : imageFilename;
  const health = rec.Health ?? rec.MaxHealth ?? '-';
  const damage =
    typeof rec.MinDamage === 'number' && typeof rec.MaxDamage === 'number'
      ? rec.MinDamage === rec.MaxDamage
        ? String(rec.MinDamage)
        : `${rec.MinDamage}-${rec.MaxDamage}`
      : (rec.Damage ?? rec.AttackDamage ?? '-');
  const speed = rec.Speed ?? rec.MoveSpeed ?? '-';
  const behaviour = String(rec.Behaviour ?? 'parasite');

  const lines: string[] = [
    `{{${preset.mobTemplate || 'MobInfobox'}`,
    `| image = ${imageValue}`,
    `| Health = ${health}`,
    `| Damage = ${damage}`,
    `| Speed = ${speed}`,
    `| Behaviour = ${behaviour}`,
    '}}',
    '',
  ];

  const spawns = idx.mobAsteroids.get(mobId) ?? [];
  let lead = spawns.length > 0
    ? `'''${title}''' is a creature found on ${spawns.map((s) => `'''${s.asteroid}'''`).join(', ')}.`
    : `'''${title}''' is a creature in Spacebox.`;
  const desc = String(rec.Description ?? '').trim();
  if (desc) lead += ` ${desc.endsWith('.') ? desc : `${desc}.`}`;
  lines.push(lead, '');

  const specs: string[] = [];
  if (rec.SightRange !== undefined) specs.push(`* '''Sight range:''' ${rec.SightRange} blocks`);
  if (rec.HearingRange !== undefined) specs.push(`* '''Hearing range:''' ${rec.HearingRange} blocks`);
  if (rec.AttackRange !== undefined) specs.push(`* '''Attack range:''' ${rec.AttackRange} blocks`);
  if (rec.AttackCooldown !== undefined) specs.push(`* '''Attack cooldown:''' ${rec.AttackCooldown}s`);
  if (preset.includeSpecs && specs.length > 0) lines.push('== Behavior & Stats ==', ...specs, '');

  if (spawns.length > 0) {
    lines.push('== Spawning ==');
    for (const s of spawns) {
      lines.push(`* '''${s.asteroid}''': ${s.chance}% chance (up to ${s.maxPerEntity} per asteroid).`);
    }
    lines.push('');
  }

  const edible = Array.isArray(rec.EdibleBlocks) ? (rec.EdibleBlocks as string[]) : [];
  if (edible.length > 0) {
    lines.push('== Edible Blocks ==');
    for (const b of edible) lines.push(`* [[${displayName(idx.idToName, b)}]]`);
    lines.push('');
  }

  // Drops from matching loot table
  if (preset.includeMobDrops) {
    const ltKey = Array.from(ctx.lootTables.keys()).find((k) => k.toLowerCase() === mobId.toLowerCase());
    const lt = ltKey ? ctx.lootTables.get(ltKey) : undefined;
    if (Array.isArray(lt) && lt.length > 0) {
      lines.push('== Drops ==');
      for (const ent of lt) {
        const e = ent as unknown as Record<string, unknown>;
        const id = String(e.ID ?? '');
        if (!id) continue;
        const mn = Number(e.MinCount ?? 1);
        const mx = Number(e.MaxCount ?? mn);
        const cnt = mn === mx ? `${mn}` : `${mn}-${mx}`;
        lines.push(`* [[${displayName(idx.idToName, id)}]]: ${e.Probability ?? 0}% chance (${cnt}).`);
      }
      lines.push('');
    }
  }

  lines.push(`[[Category:${preset.mobCategory || 'Mobs'}]]`);
  return { title, slug, filename: `${slug}.wikitext`, imageFilename, wikitext: `${lines.join('\n').trim()}\n` };
}

export function generateBlocksIndexWiki(ctx: WikiEntityContext): WikiPageOutput {
  const idx = buildLookupIndex(ctx);
  const preset = ctx.preset ?? BUILTIN_WIKI_PRESETS[0]!;
  const grouped = new Map<string, StudioProject[]>();
  for (const p of ctx.blocks) {
    const cat = blockCategoryLabel(p, idx.catNames);
    const list = grouped.get(cat) ?? [];
    list.push(p);
    grouped.set(cat, list);
  }

  const lines: string[] = [
    'Blocks are the basic units of structure in Spacebox that make up the world. Many blocks can be collected and used as a resource, or placed elsewhere. Some blocks function as machines, and can be used for various purposes, such as processing resources.',
    '',
    '== Behavior ==',
    'When placed, blocks snap to the three-dimensional grid of the nearest asteroid, ship, or structure. If there is no asteroid, ship, or structure within a certain distance of the newly placed block, a new ship will be created. When broken, blocks emit sounds and particles.',
    '',
    '== List of blocks ==',
    `[[:Category:${preset.blockCategory || 'Blocks'}|Browse all blocks alphabetically]]`,
    '',
  ];

  const preferred = ['Minerals & Ores', ...idx.catOrder.map((c) => idx.catNames.get(c)!).filter(Boolean), 'Other'];
  const cats = Array.from(new Set([...preferred.filter((c) => grouped.has(c)), ...Array.from(grouped.keys()).sort()]));

  for (const cat of cats) {
    lines.push(`=== ${sanitizeWikiCell(cat)} ===`, '{| class="wikitable sortable"', '! Block !! Type !! Power to Drill !! Mass (kg) !! Durability');
    for (const p of grouped.get(cat) ?? []) {
      const name = sanitizeWikiLinkTitle(p.meta.name || p.meta.blockId) || p.meta.blockId;
      const btype = sanitizeWikiCell(p.meta.rawType ?? p.meta.type ?? 'block');
      lines.push('|-', `| [[${name}]] || ${btype} || ${p.meta.powerToDrill ?? 0} || ${p.meta.mass ?? 1} || ${p.meta.durability ?? '-'}`);
    }
    lines.push('|}', '');
  }

  return { title: 'Blocks', slug: 'Blocks', filename: 'Blocks_index.wikitext', imageFilename: '', wikitext: `${lines.join('\n').trim()}\n` };
}

export function generateItemsIndexWiki(ctx: WikiEntityContext): WikiPageOutput {
  const preset = ctx.preset ?? BUILTIN_WIKI_PRESETS[0]!;
  const lines: string[] = [
    'Items are tools, weapons, equipment, crafting components, and consumables in Spacebox.',
    '',
    '== List of items ==',
    `[[:Category:${preset.itemCategory || 'Items'}|Browse all items alphabetically]]`,
    '',
    '{| class="wikitable sortable"',
    '! Item !! Type !! Category !! Max Stack',
  ];
  const order = ctx.itemOrder?.length ? ctx.itemOrder : Array.from(ctx.items.keys());
  const seen = new Set<string>();
  for (const id of [...order, ...Array.from(ctx.items.keys())]) {
    if (seen.has(id) || !ctx.items.has(id)) continue;
    seen.add(id);
    const rec = ctx.items.get(id) as unknown as Record<string, unknown>;
    const name = sanitizeWikiLinkTitle(String(rec.Name ?? id)) || id;
    lines.push('|-', `| [[${name}]] || ${sanitizeWikiCell(rec.Type ?? 'item')} || ${sanitizeWikiCell(rec.Category ?? '-')} || ${sanitizeWikiCell(rec.MaxStack ?? 64)}`);
  }
  lines.push('|}', '');
  return { title: 'Items', slug: 'Items', filename: 'Items_index.wikitext', imageFilename: '', wikitext: `${lines.join('\n').trim()}\n` };
}

export function generateMobsIndexWiki(ctx: WikiEntityContext): WikiPageOutput {
  const preset = ctx.preset ?? BUILTIN_WIKI_PRESETS[0]!;
  const lines: string[] = [
    'Mobs are creatures and entities encountered across asteroids and stations in Spacebox.',
    '',
    '== List of mobs ==',
    `[[:Category:${preset.mobCategory || 'Mobs'}|Browse all mobs alphabetically]]`,
    '',
    '{| class="wikitable sortable"',
    '! Mob !! Behaviour !! Health !! Damage',
  ];
  for (const [id, mob] of ctx.mobs) {
    const rec = mob as unknown as Record<string, unknown>;
    const name = sanitizeWikiLinkTitle(String(rec.Name ?? id)) || id;
    const damage =
      typeof rec.MinDamage === 'number' && typeof rec.MaxDamage === 'number'
        ? rec.MinDamage === rec.MaxDamage
          ? String(rec.MinDamage)
          : `${rec.MinDamage}-${rec.MaxDamage}`
        : (rec.Damage ?? rec.AttackDamage ?? '-');
    lines.push(
      '|-',
      `| [[${name}]] || ${sanitizeWikiCell(rec.Behaviour ?? 'parasite')} || ${sanitizeWikiCell(rec.MaxHealth ?? rec.Health ?? '-')} || ${sanitizeWikiCell(damage)}`,
    );
  }
  lines.push('|}', '');
  return { title: 'Mobs', slug: 'Mobs', filename: 'Mobs_index.wikitext', imageFilename: '', wikitext: `${lines.join('\n').trim()}\n` };
}

export function buildMediaWikiImportXml(
  pages: Array<{ title: string; wikitext: string }>,
  opts?: { siteName?: string; username?: string; comment?: string; timestampIso?: string },
): string {
  const siteName = opts?.siteName ?? 'Spacebox Wiki';
  const username = opts?.username ?? 'ModAuthor';
  const comment = opts?.comment ?? 'Generated by Modding Toolkit for Spacebox';
  const ts = opts?.timestampIso ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const te = new TextEncoder();

  const out: string[] = [
    '<mediawiki xmlns="http://www.mediawiki.org/xml/export-0.11/" version="0.11" xml:lang="en">',
    '  <siteinfo>',
    `    <sitename>${escapeXml(siteName)}</sitename>`,
    '    <case>first-letter</case>',
    '  </siteinfo>',
  ];

  for (const page of pages) {
    const cleanWikitext = stripInvalidXmlChars(page.wikitext);
    const bytes = te.encode(cleanWikitext).length;
    const cleanTitle = sanitizeWikiLinkTitle(page.title) || 'Untitled';
    out.push(
      '  <page>',
      `    <title>${escapeXml(cleanTitle)}</title>`,
      '    <ns>0</ns>',
      '    <revision>',
      `      <timestamp>${escapeXml(ts)}</timestamp>`,
      `      <contributor><username>${escapeXml(username)}</username></contributor>`,
      `      <comment>${escapeXml(comment)}</comment>`,
      '      <model>wikitext</model>',
      '      <format>text/x-wiki</format>',
      `      <text bytes="${bytes}" xml:space="preserve">${escapeXml(cleanWikitext)}</text>`,
      '    </revision>',
      '  </page>',
    );
  }

  out.push('</mediawiki>\n');
  return out.join('\n');
}

const MAX_UPSCALE_DIM = 4096;

/**
 * Upscales a pixel-art PNG by the largest integer multiplier that fits within `targetSize`
 * using strict nearest-neighbor pixel replication (zero blurring or color blending).
 * Returns original bytes unchanged if the image is already >= `targetSize` or cannot be decoded.
 */
export function upscalePixelPngNearest(pngBytes: Uint8Array, targetSize: number): Uint8Array {
  if (!pngBytes || pngBytes.byteLength === 0 || !(targetSize > 0)) return pngBytes;
  const cappedTarget = Number.isFinite(targetSize)
    ? Math.min(Math.floor(targetSize), MAX_UPSCALE_DIM)
    : MAX_UPSCALE_DIM;
  try {
    const info = decodePng(pngBytes);
    const srcW = info.width;
    const srcH = info.height;
    const maxDim = Math.max(srcW, srcH);
    if (maxDim <= 0 || maxDim >= cappedTarget) return pngBytes;
    const scale = Math.floor(cappedTarget / maxDim);
    if (scale <= 1) return pngBytes;

    const outW = srcW * scale;
    const outH = srcH * scale;
    if (outW > MAX_UPSCALE_DIM || outH > MAX_UPSCALE_DIM) return pngBytes;
    const srcRgba = decodePngToRgba(pngBytes, srcW, srcH);
    const outRgba = new Uint8Array(outW * outH * 4);

    for (let sy = 0; sy < srcH; sy++) {
      const rowBase = sy * srcW;
      for (let sx = 0; sx < srcW; sx++) {
        const si = (rowBase + sx) * 4;
        const r = srcRgba[si]!;
        const g = srcRgba[si + 1]!;
        const b = srcRgba[si + 2]!;
        const a = srcRgba[si + 3]!;
        if (a === 0) continue;
        const dyStart = sy * scale;
        const dxStart = sx * scale;
        for (let oy = 0; oy < scale; oy++) {
          let di = ((dyStart + oy) * outW + dxStart) * 4;
          for (let ox = 0; ox < scale; ox++) {
            outRgba[di] = r;
            outRgba[di + 1] = g;
            outRgba[di + 2] = b;
            outRgba[di + 3] = a;
            di += 4;
          }
        }
      }
    }

    return new Uint8Array(encodePng({ width: outW, height: outH, data: outRgba, channels: 4, depth: 8 }));
  } catch {
    return pngBytes;
  }
}

/** Packages all Block, Item, and Mob wiki pages + overview indexes + Special:Import XML into a file map. */
export function buildWikiExportFiles(ctx: WikiEntityContext): Record<string, Uint8Array> {
  const enc = new TextEncoder();
  const files: Record<string, Uint8Array> = {};
  const xmlPages: Array<{ title: string; wikitext: string }> = [];

  const blocksIdx = generateBlocksIndexWiki(ctx);
  files[`index/${blocksIdx.filename}`] = enc.encode(blocksIdx.wikitext);
  xmlPages.push(blocksIdx);

  if (ctx.items.size > 0) {
    const itemsIdx = generateItemsIndexWiki(ctx);
    files[`index/${itemsIdx.filename}`] = enc.encode(itemsIdx.wikitext);
    xmlPages.push(itemsIdx);
  }

  if (ctx.mobs.size > 0) {
    const mobsIdx = generateMobsIndexWiki(ctx);
    files[`index/${mobsIdx.filename}`] = enc.encode(mobsIdx.wikitext);
    xmlPages.push(mobsIdx);
  }

  const putEntityPage = (folder: string, entityId: string, page: WikiPageOutput): void => {
    let relPath = `${folder}/${page.filename}`;
    let xmlTitle = page.title;
    if (files[relPath]) {
      const disambigSlug = wikiPageSlug(`${page.slug}_${entityId}`) || wikiPageSlug(entityId) || `${page.slug}_2`;
      relPath = `${folder}/${disambigSlug}.wikitext`;
      xmlTitle = `${page.title} (${entityId})`;
    }
    files[relPath] = enc.encode(page.wikitext);
    xmlPages.push({ title: xmlTitle, wikitext: page.wikitext });
  };

  for (const p of ctx.blocks) {
    putEntityPage('blocks', p.meta.blockId, generateBlockWiki(ctx, p));
  }

  for (const [id, item] of ctx.items) {
    putEntityPage('items', id, generateItemWiki(ctx, id, item));
  }

  for (const [id, mob] of ctx.mobs) {
    putEntityPage('mobs', id, generateMobWiki(ctx, id, mob));
  }

  files['templates/Template_BlockInfobox.wikitext'] = enc.encode(TEMPLATE_BLOCK_INFOBOX_XML);
  files['templates/Template_ItemInfobox.wikitext'] = enc.encode(TEMPLATE_ITEM_INFOBOX_XML);
  files['templates/Template_MobInfobox.wikitext'] = enc.encode(TEMPLATE_MOB_INFOBOX_XML);

  const xml = buildMediaWikiImportXml(xmlPages, {
    siteName: `${ctx.modName || ctx.modId} Wiki`,
    comment: `Generated from ${ctx.modName || ctx.modId} via Modding Toolkit for Spacebox`,
  });
  files['mediawiki_import.xml'] = enc.encode(xml);

  return files;
}
