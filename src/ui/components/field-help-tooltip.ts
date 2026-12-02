// Compact DCC "?" field-help badges & popover tooltips backed by FieldSchemaRegistry
// (surfaces official Resources/Editor/field-help.json when loaded, with BUILTIN_FIELD_HELP fallback,
// including nested Spacebox 0.1.6 section paths like BlockJSON -> Gravity.BlackHole.Power).

import {
  resolveNestedSchemaType,
  type FieldSchema,
  type FieldSchemaRegistry,
} from '../../core/field-schema';
import { escapeHtml } from '../../core/syntax-highlight';
import { fieldNameFromLabel } from './field-menu';

export interface ResolvedFieldHelp {
  type: string;
  field: string;
  description: string;
  schema?: FieldSchema;
}

const SECTION_FALLBACKS: Record<string, readonly string[]> = {
  ModConfig: ['ModConfig', 'Modlighting', 'ShipPhysicsSettings', 'StartPresetJSON', 'WorldRulesData', 'ServerRules'],
  ShipPhysicsSettings: ['ShipPhysicsSettings', 'ModConfig'],
  StartPresetJSON: ['StartPresetJSON', 'WorldRulesData', 'ServerRules', 'GameModeJSON', 'GameModeRulesJSON', 'DefaultItem'],
  WorldRulesData: ['WorldRulesData', 'ServerRules', 'StartPresetJSON'],
  ServerRules: ['ServerRules', 'WorldRulesData', 'StartPresetJSON'],
  BlockJSON: [
    'BlockJSON',
    'CannonJSON',
    'ExplosiveJSON',
    'PowerGeneratorJSON',
    'ThrusterJSON',
    'DoorJSON',
    'AirlockJSON',
    'SeatJSON',
    'SignJSON',
    'NeonSignJSON',
    'PictureFrameJSON',
    'ChargerJSON',
    'PipeJSON',
    'SorterJSON',
    'GravityGeneratorJSON',
    'GravityBlackHoleJSON',
    'GravityPresetJSON',
    'FallDamageJSON',
    'OxygenGeneratorJSON',
    'DnaReconstructorJSON',
    'DnaReconstructorSoundsJSON',
    'DisassemblerJSON',
    'AssemblerJSON',
    'RepairBenchJSON',
    'DispenserJSON',
    'ProcessingJSON',
    'ConsumerJSON',
    'ShipConsoleJSON',
    'ShipCameraJSON',
    'GyroscopeJSON',
    'SpotlightJSON',
    'TankJSON',
    'FuelPortJSON',
    'RepellentJSON',
    'CableJSON',
    'SoundGroup',
    'FaceTextures',
    'TextureGroup',
    'BlockTypes',
    'BlockComponents',
  ],
  ItemJSON: [
    'ItemJSON',
    'WeaponItemJSON',
    'WeaponChargeJSON',
    'WeaponHomingJSON',
    'ChargeRangeJSON',
    'DrillItemJSON',
    'ConsumableItemJSON',
    'BoostJSON',
    'EquipmentJSON',
    'MobSpawnerItemJSON',
    'RepairToolItemJSON',
    'RepairMaterialJSON',
    'PictureItemJSON',
    'LocatorItemJSON',
    'MeleeItemJSON',
    'FlashlightSettings',
    'RadarSettings',
    'ItemTypes',
  ],
  ProjectileJSON: ['ProjectileJSON', 'ProjectileEmpJSON'],
  MobJSON: [
    'MobJSON',
    'MobGunJSON',
    'MobCombatJSON',
    'MobBeamJSON',
    'MobGlowJSON',
    'MobLauncherJSON',
    'MobHomingJSON',
    'MobPartJSON',
    'MobVariantJSON',
    'MobVectorJSON',
    'MobSoundsJSON',
    'MobDeathParticlesJSON',
    'MobSpawnJSON',
    'MobBehaviours',
  ],
  PlayerSpawnJSON: ['PlayerSpawnJSON', 'SpawnParametersJSON', 'DefaultItem', 'GameModeJSON', 'GameModeRulesJSON'],
  GameModeJSON: ['GameModeJSON', 'GameModeRulesJSON', 'PlayerSpawnJSON', 'ServerRules'],
  GameModeRulesJSON: ['GameModeRulesJSON', 'GameModeJSON', 'ServerRules'],
  AsteroidJSON: [
    'AsteroidJSON',
    'AsteroidShapeJSON',
    'AsteroidLobesJSON',
    'AsteroidDoubleJSON',
    'AsteroidTorusJSON',
    'AsteroidBiteJSON',
    'AsteroidCratersJSON',
    'AsteroidLayerJSON',
    'AsteroidVeinJSON',
    'AsteroidCavitiesJSON',
    'AsteroidMobJSON',
    'WormSettingsJSON',
    'BiomeJSON',
    'GeneratorJSON',
    'SpacerSpawnJSON',
    'StructureRuleJSON',
    'StructureFogJSON',
  ],
  AsteroidVeinJSON: ['AsteroidVeinJSON', 'AsteroidLayerJSON', 'AsteroidJSON'],
  BiomeJSON: ['BiomeJSON', 'GeneratorJSON', 'AsteroidJSON', 'WormSettingsJSON', 'StructureRuleJSON'],
  GeneratorJSON: [
    'GeneratorJSON',
    'SpacerSpawnJSON',
    'StructureRuleJSON',
    'StructureFogJSON',
    'BiomeJSON',
    'AsteroidJSON',
    'PlayerSpawnJSON',
  ],
  StructureJSON: [
    'StructureJSON',
    'StructurePaletteJSON',
    'StructureSlotJSON',
    'StructurePoolJSON',
    'StructurePoolPieceJSON',
    'StructureRuleJSON',
    'StructureFogJSON',
  ],
  StructureRuleJSON: ['StructureRuleJSON', 'StructureFogJSON', 'StructureJSON', 'GeneratorJSON'],
  RecipeJSON: ['RecipeJSON', 'BlueprintJSON', 'CraftingCategory', 'CraftingJSON', 'RecipesJSON', 'RecipejSONType', 'ingredient', 'ingridient', 'product'],
  BlueprintJSON: ['BlueprintJSON', 'RecipeJSON', 'CraftingCategory', 'CraftingJSON', 'ingridient', 'ingredient', 'product'],
  CraftingCategory: ['CraftingCategory', 'CraftingJSON', 'BlueprintJSON', 'RecipeJSON'],
  DisassemblyItemJSON: ['DisassemblyItemJSON', 'DisassemblyJSON', 'DisassemblyProductJSON'],
  DisassemblyJSON: ['DisassemblyJSON', 'DisassemblyItemJSON', 'DisassemblyProductJSON'],
  LootEntry: ['LootEntry'],
  TutorialJSON: ['TutorialJSON', 'TutorialChapterJSON', 'TutorialStepJSON', 'TutorialTaskJSON', 'TutorialRewardJSON', 'TutorialTasks'],
  TutorialChapterJSON: ['TutorialChapterJSON', 'TutorialJSON', 'TutorialStepJSON', 'TutorialRewardJSON'],
  TutorialStepJSON: ['TutorialStepJSON', 'TutorialTaskJSON', 'TutorialChapterJSON', 'TutorialJSON', 'TutorialRewardJSON', 'TutorialTasks'],
  TexturePackInfo: ['TexturePackInfo'],
};

const FIELD_ALIASES: Record<string, readonly string[]> = {
  OxygenInterval: ['OxygenConsumeInterval'],
  OptionalMods: ['OptionalIncludes'],
  BlockID: ['ID', 'BlockId', 'Id'],
  BlockType: ['Type'],
  DropItemID: ['Drop'],
  DoorAutoCloseMode: ['AutoCloseMode', 'AutoClose'],
  Singularity: ['BlackHole'],
  ProjectileID: ['Projectile', 'ID'],
  BlastRadius: ['Radius'],
  PowerOutput: ['Power'],
  ColumnsRows: ['StorageSize'],
  CraftDuration: ['CraftTime'],
  FuelCapacity: ['Capacity'],
  UnitsItem: ['UnitsPerItem'],
  ItemType: ['Type'],
  SpriteKeyPath: ['Sprite'],
  AmmoItem: ['Ammo'],
  HealthBonus: ['Health'],
  PowerBonus: ['Power'],
  MobIDtoSpawn: ['Mob'],
  PictureFile: ['Picture'],
  EntityDamage: ['Damage'],
  MaxBlocksDestroy: ['MaximumBlocksCanDestroy'],
  ImpactRadius: ['ImpactExplosionRadius'],
  EmpSettings: ['Emp'],
  MobID: ['Id', 'ID'],
  DisplayName: ['Name'],
  WanderSpeed: ['Speed'],
  LootTable: ['Loot'],
  AlertSound: ['Alert'],
  BiteSound: ['Bite'],
  HurtSound: ['Hurt'],
  DeathSound: ['Death'],
  SpawnEnabled: ['Enabled'],
  MaxLight: ['MaxLightLevel'],
  MaxPopulation: ['MaxTotal'],
  MinDistFromCenter: ['MinDistanceFromCenter'],
  MaxDistFromCenter: ['MaxDistanceFromCenter'],
  BaseMode: ['Base'],
  AsteroidID: ['Id'],
  HollowCore: ['HollowCorePercent'],
  InternalCavities: ['HasCavities', 'Cavities'],
  '3DPerlinWorms': ['UsePerlinWorms', 'WormSettings'],
  Size: ['Size', 'MinVeinSize'],
  BiomeID: ['Id'],
  MinDistance: ['MinDistanceFromCenter'],
  MaxDistance: ['MaxDistanceFromCenter'],
  AsteroidDensity: ['Density'],
  MinAsteroidsSector: ['MinAsteroidsInSector'],
  MaxAsteroidsSector: ['MaxAsteroidsInSector'],
  MinDistanceBetween: ['MinDistanceBetweenAsteroids'],
  BiomesNoiseFreq: ['BiomesMapNoiseFrequency'],
  ProductItem: ['Product', 'Item'],
  IngredientItem: ['Ingredient', 'Ingredients', 'Item'],
  Duration: ['DurationSec'],
  ItemID: ['Item', 'ID', 'Id'],
  DefaultReturn: ['DefaultReturnPercent'],
  DefaultDuration: ['DefaultDurationSec'],
  TutorialID: ['Id'],
  OptionalChapter: ['Optional'],
  ChapterID: ['Id'],
  ChapterTitle: ['Title'],
  CompletionReward: ['Reward'],
  StepID: ['Id'],
  StepTitle: ['Title'],
  StepText: ['Text'],
  HintText: ['Hint'],
  RewardItemCount: ['Reward'],
  PackID: ['Id'],
  PackName: ['Name'],
  MinCount: ['MinCount'],
  MaxCount: ['MaxCount'],
};

const STAGE_SECTION_TYPES: Record<string, string> = {
  overview: 'ModConfig',
  player: 'PlayerSpawnJSON',
  blocks: 'BlockJSON',
  items: 'ItemJSON',
  projectiles: 'ProjectileJSON',
  mobs: 'MobJSON',
  recipes: 'RecipeJSON',
  disassembly: 'DisassemblyItemJSON',
  loot: 'LootEntry',
  generation: 'AsteroidJSON',
  structures: 'StructureJSON',
  ships: 'ShipPhysicsSettings',
  presets: 'StartPresetJSON',
  tutorials: 'TutorialJSON',
  pack: 'TexturePackInfo',
};

const BADGE_STYLE =
  'display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;margin-left:3px;border-radius:2px;' +
  'background:var(--panel3,#2e2e35);border:1px solid var(--line2,#383842);color:var(--dim,#8c8c96);' +
  'font-size:9.5px;font-weight:700;line-height:1;cursor:help;flex-shrink:0;user-select:none;';

function normalizeLabelToField(rawLabel: string): string {
  const withoutBrackets = rawLabel.replace(/\[.*?\]/g, '');
  return fieldNameFromLabel(withoutBrackets);
}

/**
 * Resolves a field's schema description across nested 0.1.6 section paths
 * (e.g. `BlockJSON` + `Gravity.BlackHole.Power` or `BlockJSON.Airlock` + `PullSeconds`),
 * primary type, section fallbacks, and UI label aliases.
 */
export function resolveFieldHelp(
  registry: FieldSchemaRegistry,
  primaryType: string,
  rawField: string,
  fallback?: string,
): ResolvedFieldHelp | null {
  const cleaned = rawField.trim();
  if (!cleaned) {
    return fallback ? { type: primaryType, field: rawField, description: fallback } : null;
  }

  let effectivePrimary = primaryType.trim();
  let effectiveField = cleaned;

  // Resolve dotted nested paths (e.g. BlockJSON + "Gravity.BlackHole.Power" or "BlockJSON.Door" + "SlideDirections")
  if (effectivePrimary.includes('.') || effectiveField.includes('.')) {
    const directNested = registry.resolvePath(effectivePrimary, effectiveField);
    if (directNested && directNested.description) {
      return {
        type: directNested.type,
        field: directNested.field,
        description: directNested.description,
        schema: directNested,
      };
    }

    const typeParts = effectivePrimary
      .split('.')
      .map((s) => s.replace(/\[\d*\]/g, '').trim())
      .filter(Boolean);
    const fieldParts = effectiveField
      .split('.')
      .map((s) => s.replace(/\[\d*\]/g, '').trim())
      .filter(Boolean);

    if (fieldParts.length > 0) {
      const leaf = fieldParts[fieldParts.length - 1]!;
      const sectionChain = [
        ...(typeParts.length > 1 ? typeParts.slice(1) : []),
        ...fieldParts.slice(0, -1),
      ];
      const known = new Set(registry.types());
      const narrowedType = resolveNestedSchemaType(typeParts[0] ?? '', sectionChain, known);
      if (narrowedType) {
        effectivePrimary = narrowedType;
      }
      effectiveField = leaf;

      // Retry nested path with field aliases on the leaf segment (e.g. "Gravity.BlackHole.BlastRadius" -> "Radius")
      const leafAliases = FIELD_ALIASES[leaf] ?? [];
      for (const alias of leafAliases) {
        const hit = registry.get(effectivePrimary, alias);
        if (hit && hit.description) {
          return { type: effectivePrimary, field: alias, description: hit.description, schema: hit };
        }
      }
    }
  } else {
    effectiveField = effectiveField.replace(/\[\d*\]/g, '');
  }

  const candidateTypes = SECTION_FALLBACKS[effectivePrimary] ?? (effectivePrimary ? [effectivePrimary] : []);
  const aliasFields = FIELD_ALIASES[effectiveField] ?? [];
  const candidateFields = [effectiveField, ...aliasFields.filter((f) => f !== effectiveField)];

  for (const t of candidateTypes) {
    for (const f of candidateFields) {
      const hit = registry.get(t, f);
      if (hit && hit.description) {
        return { type: t, field: f, description: hit.description, schema: hit };
      }
      const desc = registry.describe(t, f);
      if (desc) {
        return { type: t, field: f, description: desc };
      }
    }
  }

  // Case-insensitive field lookup within candidate sections as a secondary pass
  const lowerCandidates = new Set(candidateFields.map((c) => c.toLowerCase()));
  for (const t of candidateTypes) {
    for (const f of registry.fields(t)) {
      if (lowerCandidates.has(f.toLowerCase())) {
        const hit = registry.get(t, f);
        const desc = hit?.description || registry.describe(t, f);
        if (desc) {
          return { type: t, field: f, description: desc, ...(hit ? { schema: hit } : {}) };
        }
      }
    }
  }

  if (fallback) {
    return { type: effectivePrimary || 'Schema', field: effectiveField, description: fallback };
  }
  return null;
}

/** Renders a compact inline `?` badge HTML snippet when a description exists in the registry (or `fallback` is given). */
export function fieldHelpBadgeHtml(
  registry: FieldSchemaRegistry,
  type: string,
  field: string,
  fallback?: string,
): string {
  const resolved = resolveFieldHelp(registry, type, field, fallback);
  if (!resolved || !resolved.description) return '';
  return (
    `<span class="dcc-help-tip" data-help-type="${escapeHtml(resolved.type)}" ` +
    `data-help-field="${escapeHtml(resolved.field)}" data-help-desc="${escapeHtml(resolved.description)}" ` +
    `title="${escapeHtml(resolved.description)}" tabindex="0" role="note" style="${BADGE_STYLE}">` +
    `<span class="dcc-help-q">?</span></span>`
  );
}

function setHelpDataCompat(el: HTMLElement, type: string, field: string, desc: string): void {
  el.dataset.helpType = type;
  el.dataset.helpField = field;
  el.dataset.helpDesc = desc;
  const maybeSetAttr = (el as unknown as { setAttribute?: (k: string, v: string) => void }).setAttribute;
  if (typeof maybeSetAttr === 'function') {
    maybeSetAttr.call(el, 'data-help-type', type);
    maybeSetAttr.call(el, 'data-help-field', field);
    maybeSetAttr.call(el, 'data-help-desc', desc);
  } else if ('attributes' in el) {
    const attrs = (el as unknown as { attributes?: Record<string, string> }).attributes;
    if (attrs && typeof attrs === 'object') {
      attrs['data-help-type'] = type;
      attrs['data-help-field'] = field;
      attrs['data-help-desc'] = desc;
    }
  }
}

function setElementTitleCompat(el: HTMLElement, text: string): void {
  el.title = text;
  const maybeSetAttr = (el as unknown as { setAttribute?: (k: string, v: string) => void }).setAttribute;
  if (typeof maybeSetAttr === 'function') {
    maybeSetAttr.call(el, 'title', text);
  } else if ('attributes' in el) {
    const attrs = (el as unknown as { attributes?: Record<string, string> }).attributes;
    if (attrs && typeof attrs === 'object') {
      attrs['title'] = text;
    }
  }
}

let activePopover: HTMLElement | null = null;
const boundRoots = new WeakSet<object>();

function hidePopover(): void {
  if (activePopover) {
    activePopover.remove();
    activePopover = null;
  }
}

function showPopoverForBadge(badge: HTMLElement): void {
  if (typeof document === 'undefined' || !document.body) return;
  const desc = badge.dataset.helpDesc || badge.title || '';
  if (!desc) return;
  hidePopover();

  const hType = badge.dataset.helpType || '';
  const hField = badge.dataset.helpField || '';
  const pop = document.createElement('div');
  pop.id = 'dcc-field-help-popover';
  pop.className = 'dcc-help-popover';
  pop.style.cssText =
    'position:fixed;z-index:10050;max-width:300px;padding:6px 8px;' +
    'background:var(--panel2,#25252a);border:1px solid var(--line2,#383842);' +
    'border-left:2px solid var(--accent,#d9822b);color:var(--text,#dcdce0);' +
    'box-shadow:0 4px 14px rgba(0,0,0,0.55);font-size:11px;line-height:1.4;pointer-events:none;border-radius:2px;';

  const hdr = hType && hField ? `${hType}.${hField}` : hField || hType;
  pop.innerHTML =
    (hdr
      ? `<div class="mono" style="font-size:10px;color:var(--accent,#d9822b);margin-bottom:2px;font-weight:600;">${escapeHtml(hdr)}</div>`
      : '') + `<div>${escapeHtml(desc)}</div>`;

  document.body.appendChild(pop);
  activePopover = pop;

  if (typeof badge.getBoundingClientRect === 'function') {
    const rect = badge.getBoundingClientRect();
    const vw = typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' && typeof window.innerHeight === 'number' ? window.innerHeight : 768;
    const left = Math.max(6, Math.min(rect.left, vw - 312));
    const top = rect.bottom + 72 > vh ? Math.max(6, rect.top - 58) : rect.bottom + 5;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }
}

function bindPopoverDelegation(root: HTMLElement): void {
  if (boundRoots.has(root) || typeof root.addEventListener !== 'function') return;
  boundRoots.add(root);

  const findBadge = (ev: Event): HTMLElement | null => {
    const t = ev.target as HTMLElement | null;
    return t && typeof t.closest === 'function' ? (t.closest('.dcc-help-tip') as HTMLElement | null) : null;
  };

  root.addEventListener('mouseover', (ev) => {
    const b = findBadge(ev);
    if (b) showPopoverForBadge(b);
  });
  root.addEventListener('mouseout', (ev) => {
    const b = findBadge(ev);
    if (b) hidePopover();
  });
  root.addEventListener('focusin', (ev) => {
    const b = findBadge(ev);
    if (b) showPopoverForBadge(b);
  });
  root.addEventListener('focusout', (ev) => {
    const b = findBadge(ev);
    if (b) hidePopover();
  });
}

function collectAncestorSectionContext(
  row: HTMLElement,
  stopRoot: HTMLElement,
): { ancestorType: string; sectionChain: string[] } {
  let ancestorType = '';
  const sections: string[] = [];
  let cur: HTMLElement | null = row.parentElement;
  while (cur) {
    const sec = cur.dataset?.helpSection;
    if (sec) {
      sections.unshift(sec);
    }
    if (!ancestorType && cur.dataset?.helpType) {
      ancestorType = cur.dataset.helpType;
    }
    if (cur === stopRoot || cur.classList?.contains('mh-stage')) {
      break;
    }
    cur = cur.parentElement;
  }
  return { ancestorType, sectionChain: sections };
}

function inferRowType(
  row: HTMLElement,
  labelEl: HTMLElement,
  stopRoot: HTMLElement,
  defaultType: string | ((row: HTMLElement) => string),
): string {
  const explicit = labelEl.dataset.helpType || row.dataset.helpType;
  const rowSection = labelEl.dataset.helpSection || row.dataset.helpSection || '';
  if (explicit) {
    return rowSection ? `${explicit}.${rowSection}` : explicit;
  }

  const { ancestorType, sectionChain } = collectAncestorSectionContext(row, stopRoot);
  if (rowSection) {
    sectionChain.push(rowSection);
  }

  let base = ancestorType;
  if (!base) {
    if (typeof defaultType === 'function') {
      base = defaultType(row) || '';
    } else if (defaultType) {
      base = defaultType;
    }
  }
  if (!base) {
    const stage = typeof row.closest === 'function' ? row.closest('.mh-stage') : null;
    if (stage && stage.id.startsWith('mh-sec-')) {
      const sec = stage.id.slice('mh-sec-'.length);
      base = STAGE_SECTION_TYPES[sec] ?? '';
    }
  }

  if (sectionChain.length > 0) {
    return base ? `${base}.${sectionChain.join('.')}` : sectionChain.join('.');
  }
  return base;
}

/**
 * Inspects `.dcc-prop-row` / `.dcc-prop-label` elements under `root` and attaches or refreshes
 * compact `?` help badges using `getSchema()`. Safe and idempotent across re-renders and MockElement.
 */
export function installFieldTooltips(
  root: HTMLElement,
  getSchema: () => FieldSchemaRegistry,
  defaultType: string | ((row: HTMLElement) => string),
): void {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const schema = getSchema();
  if (!schema) return;

  bindPopoverDelegation(root);

  const rows = root.querySelectorAll<HTMLElement>('.dcc-prop-row');
  rows.forEach((row) => {
    const labelEl = row.querySelector<HTMLElement>('.dcc-prop-label');
    if (!labelEl) return;

    const existingTip = labelEl.querySelector<HTMLElement>('.dcc-help-tip');
    let rawLabel = labelEl.dataset.rawLabel;
    if (rawLabel === undefined) {
      if (existingTip) {
        rawLabel = existingTip.dataset.helpField || '';
      } else {
        rawLabel = (labelEl.textContent ?? '').trim();
      }
      labelEl.dataset.rawLabel = rawLabel;
    }

    const explicitField = labelEl.dataset.helpField || row.dataset.helpField || existingTip?.dataset.helpField;
    const fieldCandidate = explicitField || normalizeLabelToField(rawLabel);
    if (!fieldCandidate) return;

    const primaryType = inferRowType(row, labelEl, root, defaultType);
    const resolved = resolveFieldHelp(schema, primaryType, fieldCandidate);
    if (!resolved || !resolved.description) return;

    setElementTitleCompat(labelEl, resolved.description);

    if (existingTip) {
      setHelpDataCompat(existingTip, resolved.type, resolved.field, resolved.description);
      setElementTitleCompat(existingTip, resolved.description);
      return;
    }

    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;

    // Preserve text node cleanly for both real DOM and MockElement (where children.length > 0 hides .text)
    if (labelEl.children.length === 0) {
      const txtSpan = document.createElement('span');
      txtSpan.className = 'dcc-prop-label-text';
      txtSpan.style.overflow = 'hidden';
      txtSpan.style.textOverflow = 'ellipsis';
      txtSpan.style.minWidth = '0';
      txtSpan.textContent = rawLabel;
      labelEl.textContent = '';
      labelEl.style.display = 'inline-flex';
      labelEl.style.alignItems = 'center';
      labelEl.style.gap = '3px';
      labelEl.style.maxWidth = '100%';
      labelEl.appendChild(txtSpan);
    }

    const tipSpan = document.createElement('span');
    tipSpan.className = 'dcc-help-tip';
    setHelpDataCompat(tipSpan, resolved.type, resolved.field, resolved.description);
    tipSpan.tabIndex = 0;
    tipSpan.style.cssText = BADGE_STYLE;
    const maybeSetAttr = (tipSpan as unknown as { setAttribute?: (k: string, v: string) => void }).setAttribute;
    if (typeof maybeSetAttr === 'function') {
      maybeSetAttr.call(tipSpan, 'style', BADGE_STYLE);
      maybeSetAttr.call(tipSpan, 'role', 'note');
      maybeSetAttr.call(tipSpan, 'aria-label', `${resolved.field}: ${resolved.description}`);
    }
    setElementTitleCompat(tipSpan, resolved.description);

    const qSpan = document.createElement('span');
    qSpan.className = 'dcc-help-q';
    qSpan.textContent = '?';
    tipSpan.appendChild(qSpan);

    labelEl.appendChild(tipSpan);
  });

  // Also refresh any standalone inline `fieldHelpBadgeHtml` badges outside `.dcc-prop-row` (e.g. Loot entries)
  root.querySelectorAll<HTMLElement>('.dcc-help-tip').forEach((tip) => {
    const t = tip.dataset.helpType || '';
    const f = tip.dataset.helpField || '';
    if (!t || !f) return;
    const resolved = resolveFieldHelp(schema, t, f);
    if (resolved && resolved.description) {
      setHelpDataCompat(tip, resolved.type, resolved.field, resolved.description);
      setElementTitleCompat(tip, resolved.description);
    }
  });
}
