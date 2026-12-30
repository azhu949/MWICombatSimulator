import {
  actionDetailIndex,
  abilityDetailIndex,
  isKnownNonCombatDrink,
  itemDetailIndex,
  monsterDetailIndex,
} from '../shared/gameDataIndex.js';
import itemLocationDetailMap from '../combatsimulator/data/itemLocationDetailMap.json';
import {
  createEmptyPlayerConfig,
  createEmptySkillExperienceMap,
  EQUIPMENT_SLOT_KEYS,
  LEVEL_KEYS,
  normalizeAbilityLevels,
  normalizeHouseRoomLevels,
  normalizePlayerLoadouts,
} from '../shared/playerConfig.js';
import { isMonsterOnlyAbility } from '../shared/playerAbilities.mjs';
import { LABYRINTH_ROOM_LEVEL_DEFAULT, LABYRINTH_ROOM_LEVEL_MIN } from '../shared/labyrinthConfig.js';
import { combatGuildBuffDetails, getGuildBuffMaxLevel, normalizeGuildBuffLevels } from '../shared/guildBuffs.js';
import { sanitizeTriggerList, sanitizeTriggerMap } from './triggerMapper.js';
import { normalizeTalismans, readSlottedTalismans } from '../shared/talismans.js';
import { normalizeCombatScrolls } from '../shared/combatScrolls.js';
import {
  COMBAT_LABYRINTH_SHOP_UPGRADES,
  normalizeLabyrinthShopUpgrades,
  readLabyrinthShopUpgradeLevel,
} from '../shared/labyrinthShopUpgrades.js';
import { sanitizeAssetScorePayload } from './assetScorePresentation.js';
import { ironcowGrowthItems } from './ironcowSupply.js';
import { ironcowSkillLevels } from './ironcowRequirements.js';
import { normalizeSkillingProfile } from './skillingImportMapper.js';

const NON_WEAPON_SLOTS = EQUIPMENT_SLOT_KEYS.filter((slot) => slot !== 'weapon');
const COMBAT_ABILITY_SLOT_COUNT = 5;
const SPECIAL_ABILITY_SLOT_INDEX = 0;
const FIRST_STANDARD_ABILITY_SLOT_INDEX = SPECIAL_ABILITY_SLOT_INDEX + 1;
const ITEM_LOCATION_HRID_PREFIX = '/item_locations/';
const WEAPON_ITEM_LOCATION_HRIDS = new Set(['/item_locations/main_hand', '/item_locations/two_hand']);
const PREVIEW_ONLY_EQUIPMENT_SLOTS = new Set(['trinket']);
const IMPORTABLE_EQUIPMENT_SLOTS = [...EQUIPMENT_SLOT_KEYS, ...Array.from(PREVIEW_ONLY_EQUIPMENT_SLOTS)];

const LEGACY_ABILITY_ALIAS_MAP = {
  '/abilities/aqua_aura': '/abilities/mystic_aura',
  '/abilities/flame_aura': '/abilities/mystic_aura',
  '/abilities/sylvan_aura': '/abilities/mystic_aura',
  '/abilities/arcane_reflection': '/abilities/retribution',
};

function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function compactHouseRooms(houseRooms) {
  // PlayerConfig 在内存中数据密集；可移植格式特意省略零级房间，
  // 在导入时于 Store 边界重新展开。
  const compact = {};

  for (const [hrid, level] of Object.entries(normalizeHouseRoomLevels(houseRooms))) {
    if (level > 0) {
      compact[hrid] = level;
    }
  }

  return compact;
}

function buildExportPlayer(player) {
  const normalized = sanitizePlayerConfig(player, player);
  normalized.houseRooms = compactHouseRooms(normalized.houseRooms);
  return normalized;
}

function resolveAbilityAlias(abilityHrid) {
  const raw = String(abilityHrid || '').trim();
  return LEGACY_ABILITY_ALIAS_MAP[raw] || raw;
}

function normalizeAbilityHrid(abilityHrid) {
  const hrid = resolveAbilityAlias(abilityHrid);
  return isMonsterOnlyAbility(hrid) ? '' : hrid;
}

// 游戏强化等级上限 20（与 enhancementSimulator normalizeEnhancementConfig 的
// clamp(..., 1, 20)、enhancementImportMapper clampInteger(..., 0, 20, 0) 同口径）。
// 手注 JSON 的超限值（如 enhancementLevel=999）必须钳到 20：否则行元数据显示 +999
// 而计价按 +20，且战斗模拟 equipment.js 直接以等级索引 21 元素倍率表（999 → undefined）。
const MAX_ENHANCEMENT_LEVEL = 20;

function clampEnhancementLevel(level) {
  const parsed = Math.floor(toFiniteNumber(level, 0));
  return Math.min(Math.max(parsed, 0), MAX_ENHANCEMENT_LEVEL);
}

function resolveEquipmentSlotFromItemLocationHrid(itemLocationHrid) {
  const normalizedHrid = String(itemLocationHrid || '').trim();
  if (!normalizedHrid) {
    return '';
  }

  const locationDetail = itemLocationDetailMap?.[normalizedHrid];
  if (!locationDetail || String(locationDetail?.type || '') !== '/item_location_types/equipment') {
    return '';
  }

  if (WEAPON_ITEM_LOCATION_HRIDS.has(normalizedHrid)) {
    return 'weapon';
  }

  if (!normalizedHrid.startsWith(ITEM_LOCATION_HRID_PREFIX)) {
    return '';
  }

  const slot = normalizedHrid.slice(ITEM_LOCATION_HRID_PREFIX.length);
  if (PREVIEW_ONLY_EQUIPMENT_SLOTS.has(slot)) {
    return slot;
  }
  return NON_WEAPON_SLOTS.includes(slot) ? slot : '';
}

function getLegacyAbilityEntryCount(rawAbilities) {
  if (Array.isArray(rawAbilities)) {
    return Object.keys(rawAbilities).length;
  }

  if (rawAbilities && typeof rawAbilities === 'object') {
    return Object.keys(rawAbilities).filter((key) => /^\d+$/.test(String(key))).length;
  }

  return 0;
}

function detectLegacyAbilityIndexOffset(rawAbilities) {
  if (Array.isArray(rawAbilities)) {
    if (rawAbilities[0] != null) {
      return 0;
    }
    if (rawAbilities[1] != null) {
      return 1;
    }
    return 0;
  }

  if (rawAbilities && typeof rawAbilities === 'object') {
    if (
      Object.prototype.hasOwnProperty.call(rawAbilities, 0) ||
      Object.prototype.hasOwnProperty.call(rawAbilities, '0')
    ) {
      return 0;
    }
    if (
      Object.prototype.hasOwnProperty.call(rawAbilities, 1) ||
      Object.prototype.hasOwnProperty.call(rawAbilities, '1')
    ) {
      return 1;
    }
  }

  return 0;
}

function getLegacyAbilityEntry(rawAbilities, absoluteIndex) {
  if (absoluteIndex < 0) {
    return null;
  }

  if (Array.isArray(rawAbilities)) {
    return rawAbilities[absoluteIndex] ?? null;
  }

  if (rawAbilities && typeof rawAbilities === 'object') {
    return rawAbilities[absoluteIndex] ?? rawAbilities[String(absoluteIndex)] ?? null;
  }

  return null;
}

function normalizeSkillExperience(value) {
  if (value == null || value === '') {
    return null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

function resolveImportedCombatScrolls(source, fallbackCombatScrolls, preserveWhenMissing) {
  const hasCombatScrolls = Object.prototype.hasOwnProperty.call(source, 'combatScrolls');
  if (hasCombatScrolls) {
    return normalizeCombatScrolls(source.combatScrolls);
  }

  return preserveWhenMissing ? normalizeCombatScrolls(fallbackCombatScrolls) : {};
}

// 清洗饮品槽：已知战斗不可用饮品（如各类 *_tea）置空，其余（含未知 hrid）
// 原样保留。战斗不可用饮品进入引擎会以"恒触发 + 零冷却"造成
// checkTriggers 死循环（模拟永久挂起），且不在下拉选项中（显示空白）。
function normalizeDrinkSlotValue(rawValue) {
  const drinkHrid = String(rawValue || '');
  return isKnownNonCombatDrink(drinkHrid) ? '' : drinkHrid;
}

// 角色身份判据：仅用于决定「能否沿用 fallback 的已学技能等级表」。
// 只比较角色名且名字缺失时按同一角色处理（保守保留）——id 在本项目是玩家槽位键
// （solo 导入在 store 层恒归一为目标槽位 id，group 导入按载荷 id 路由槽位后也恒等），
// 同一角色换槽位导出/导入时 id 会变，拿它判身份会误清表，反而重新制造截断。
function isSamePlayerIdentity(source, fallback) {
  const normalizeName = (value) =>
    String(value ?? '')
      .trim()
      .toLowerCase();
  const sourceName = normalizeName(source?.name);
  const fallbackName = normalizeName(fallback?.name);
  if (!sourceName || !fallbackName) {
    return true;
  }
  return sourceName === fallbackName;
}

function sanitizePlayerConfig(
  raw,
  fallbackPlayer,
  { preserveMissingGuildBuffs = false, preserveMissingCombatScrolls = false, explicitAbilityLevels = null } = {},
) {
  const fallback = deepClone(fallbackPlayer || createEmptyPlayerConfig(1));
  const source = raw && typeof raw === 'object' ? raw : {};
  const sourceSkillExperience =
    source.skillExperience && typeof source.skillExperience === 'object' ? source.skillExperience : null;

  const normalized = deepClone(fallback);
  normalized.id = String(source.id || fallback.id);
  normalized.name = String(source.name || fallback.name || `Player ${normalized.id}`);
  normalized.selected = source.selected == null ? fallback.selected : Boolean(source.selected);

  for (const key of LEVEL_KEYS) {
    normalized.levels[key] = Math.max(1, Math.floor(toFiniteNumber(source.levels?.[key], fallback.levels[key] || 1)));
    normalized.skillExperience[key] = sourceSkillExperience
      ? normalizeSkillExperience(sourceSkillExperience[key])
      : null;
  }

  for (const slot of IMPORTABLE_EQUIPMENT_SLOTS) {
    const sourceSlot = source.equipment?.[slot] ?? {};
    normalized.equipment[slot] = {
      itemHrid: String(sourceSlot.itemHrid || ''),
      enhancementLevel: clampEnhancementLevel(sourceSlot.enhancementLevel),
    };
  }

  normalized.food = [0, 1, 2].map((index) => String(source.food?.[index] || ''));
  normalized.drinks = [0, 1, 2].map((index) => normalizeDrinkSlotValue(source.drinks?.[index]));
  normalized.craftingTeaSlots = sanitizeCraftingTeaSlots(source.craftingTeaSlots ?? fallback.craftingTeaSlots ?? {});

  normalized.abilities = [0, 1, 2, 3, 4].map((index) => {
    const sourceAbility = source.abilities?.[index] ?? {};
    return {
      abilityHrid: normalizeAbilityHrid(sourceAbility.abilityHrid || sourceAbility.ability || ''),
      level: Math.max(1, Math.floor(toFiniteNumber(sourceAbility.level, 1))),
    };
  });

  // 已学技能等级权威表：技能等级属于技能本身（不随配装走），套用配装按 hrid 查表。
  // 等级证据分两类：payload 自带的 abilityLevels 表，或槽位条目自身显式携带的等级
  // （必须由 extractExplicitAbilityLevels 在归一化前提取——normalizeCombatAbilities
  // 会把缺失等级的槽位回退成 1，缺省 1 不是显式等级证据）。
  // 只有表级证据才以 payload 为权威整体替换。仅有槽位证据时（旧版导出 / 旧版主站脚本
  // 载荷 / 缓存队伍档案都没有 characterAbilities）槽位最多 5 条，不足以代表「全量已学
  // 技能」：整表重建会把「已学但不在当前槽位」的等级截断成 1 级，套用配装后回落 1 级
  // 并随导出/导入永久固化——正是本改动要修的缺陷。此时按角色身份决定：
  //   同一角色（名字一致，或载荷未带名字）→ 沿用 fallback 旧表，再与槽位等级取高合并；
  //   换角色（名字不同）→ 整表重建，避免跨角色残留已学等级。
  // payload 完全没有任何等级证据时保持原有回退语义。表与槽位冲突时仍取高，避免缺省
  // 展示值把已学等级降下来。
  const slotAbilityLevels = explicitAbilityLevels ?? extractExplicitAbilityLevels(source.abilities);
  const hasAbilityLevelTable =
    source.abilityLevels !== null && typeof source.abilityLevels === 'object' && !Array.isArray(source.abilityLevels);
  const hasSlotAbilityEvidence = Object.keys(slotAbilityLevels).length > 0;
  const reuseFallbackAbilityLevels =
    !hasAbilityLevelTable && (!hasSlotAbilityEvidence || isSamePlayerIdentity(source, fallback));
  normalized.abilityLevels = normalizeAbilityLevels(
    hasAbilityLevelTable ? source.abilityLevels : reuseFallbackAbilityLevels ? (fallback.abilityLevels ?? {}) : {},
  );
  for (const [hrid, level] of Object.entries(slotAbilityLevels)) {
    const known = normalized.abilityLevels[hrid];
    if (known === undefined || level > known) {
      normalized.abilityLevels[hrid] = level;
    }
  }

  normalized.triggerMap = sanitizeTriggerMap(source.triggerMap ?? fallback.triggerMap ?? {});

  // 配装快照：字段缺失（旧版脚本载荷 / 原生 solo 导出无配装）保留现有配置；
  // 携带时经 shared 层归一化整包覆盖（主站 characterLoadoutMap 是权威快照）。
  normalized.loadouts = Object.prototype.hasOwnProperty.call(source, 'loadouts')
    ? normalizePlayerLoadouts(source.loadouts)
    : deepClone(fallback.loadouts ?? []);

  normalized.talismans = normalizeTalismans(source.talismans);
  normalized.combatScrolls = resolveImportedCombatScrolls(source, fallback.combatScrolls, preserveMissingCombatScrolls);

  normalized.houseRooms = normalizeHouseRoomLevels(
    source.houseRooms && typeof source.houseRooms === 'object' ? source.houseRooms : fallback.houseRooms,
  );

  // preserveMissingGuildBuffs 仅在 source.guildBuffs 整体缺失时生效（fallback 兜底）。
  // share-profile 路径的 guildBuffLevelMap 经 extractEffectiveGuildBuffLevels 归一化后
  // 恒为完整战斗键映射（缺失键一律 0），不存在缺失键，fallback 不会命中；旧式 solo
  // 配置的局部 guildBuffs 映射（合并导入语义）缺失键才回退到 fallback.guildBuffs。
  normalized.guildBuffs = normalizeGuildBuffLevels(
    source.guildBuffs,
    preserveMissingGuildBuffs ? fallback.guildBuffs : {},
  );

  normalized.achievements = Object.prototype.hasOwnProperty.call(source, 'achievements')
    ? source.achievements && typeof source.achievements === 'object'
      ? deepClone(source.achievements)
      : {}
    : deepClone(fallback.achievements ?? {});

  // 资产分快照：形状合法则原样保留（含导出携带与共享 JSON 导入），
  // 缺失或形状非法时置 null，由 store 的 refreshAssetScores 重新计算。
  normalized.assetScore = sanitizeAssetScorePayload(source.assetScore);

  return normalized;
}

function applyLegacySoloToPlayer(legacySoloPayload, fallbackPlayer, { preserveMissingCombatScrolls = false } = {}) {
  const fallback = deepClone(fallbackPlayer || createEmptyPlayerConfig(1));
  const payload = legacySoloPayload && typeof legacySoloPayload === 'object' ? legacySoloPayload : {};

  const merged = deepClone(fallback);
  merged.skillExperience = createEmptySkillExperienceMap();

  for (const key of LEVEL_KEYS) {
    const sourceKey = `${key}Level`;
    const fallbackValue = fallback.levels[key] || 1;
    let value = payload.player?.[sourceKey];

    if (key === 'melee' && (value == null || value === '') && payload.player?.powerLevel != null) {
      value = payload.player.powerLevel;
    }

    merged.levels[key] = Math.max(1, Math.floor(toFiniteNumber(value, fallbackValue)));
  }

  const equipmentEntries = Array.isArray(payload.player?.equipment) ? payload.player.equipment : [];
  for (const slot of IMPORTABLE_EQUIPMENT_SLOTS) {
    merged.equipment[slot] = {
      itemHrid: '',
      enhancementLevel: 0,
    };
  }

  for (const entry of equipmentEntries) {
    const location = String(entry?.itemLocationHrid || '').trim();
    const itemHrid = String(entry?.itemHrid || '');
    const enhancementLevel = clampEnhancementLevel(entry?.enhancementLevel);

    if (!location || !itemHrid) {
      continue;
    }

    const slot = resolveEquipmentSlotFromItemLocationHrid(location);
    if (slot) {
      merged.equipment[slot] = { itemHrid, enhancementLevel };
    }
  }

  const foodEntries = payload.food?.['/action_types/combat'];
  const drinkEntries = payload.drinks?.['/action_types/combat'];

  for (let i = 0; i < 3; i++) {
    merged.food[i] = String(foodEntries?.[i]?.itemHrid || '');
    merged.drinks[i] = normalizeDrinkSlotValue(String(drinkEntries?.[i]?.itemHrid || '').replace('power', 'melee'));
  }

  const legacyAbilities = payload.abilities;
  const hasSpecialAbilitySlot = getLegacyAbilityEntryCount(legacyAbilities) === 5;
  const abilityIndexOffset = detectLegacyAbilityIndexOffset(legacyAbilities);

  for (let i = 0; i < 5; i++) {
    const legacyIndex = hasSpecialAbilitySlot ? i : i - 1;
    const sourceAbility = getLegacyAbilityEntry(legacyAbilities, legacyIndex + abilityIndexOffset) ?? {};
    merged.abilities[i] = {
      abilityHrid: normalizeAbilityHrid(sourceAbility.abilityHrid || sourceAbility.ability || ''),
      level: Math.max(1, Math.floor(toFiniteNumber(sourceAbility.level, 1))),
    };
  }

  merged.triggerMap = sanitizeTriggerMap(payload.triggerMap ?? fallback.triggerMap ?? {});

  merged.talismans = readSlottedTalismans(payload.player);
  merged.combatScrolls = resolveImportedCombatScrolls(payload, fallback.combatScrolls, preserveMissingCombatScrolls);

  merged.houseRooms = normalizeHouseRoomLevels(
    payload.houseRooms && typeof payload.houseRooms === 'object' ? payload.houseRooms : fallback.houseRooms,
  );

  merged.guildBuffs = normalizeGuildBuffLevels(payload.guildBuffs);

  merged.achievements = Object.prototype.hasOwnProperty.call(payload, 'achievements')
    ? payload.achievements && typeof payload.achievements === 'object'
      ? deepClone(payload.achievements)
      : {}
    : deepClone(fallback.achievements ?? {});

  return merged;
}

const SHAREABLE_PROFILE_COMBAT_ACTION_TYPE_HRID = '/action_types/combat';
// 制作茶槽键前缀：非战斗行动类型键形如 /action_types/<skill>（战斗键由白名单显式剔除）。
const CRAFTING_TEA_ACTION_TYPE_KEY_PREFIX = '/action_types/';

function resolveShareableProfileSource(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  const wrappedProfile = parsed?.profile;
  if (wrappedProfile && typeof wrappedProfile === 'object' && wrappedProfile?.sharableCharacter) {
    return wrappedProfile;
  }

  return parsed;
}

function isShareableProfilePayload(parsed) {
  const source = resolveShareableProfileSource(parsed);
  return Boolean(source?.sharableCharacter && Array.isArray(source?.characterSkills));
}

function isMainSiteCurrentCharacterPayload(parsed) {
  if (!parsed || typeof parsed !== 'object' || isShareableProfilePayload(parsed)) {
    return false;
  }

  return Boolean(
    parsed?.character &&
    typeof parsed.character === 'object' &&
    Array.isArray(parsed?.characterSkills) &&
    (Object.prototype.hasOwnProperty.call(parsed, 'characterItems') ||
      Object.prototype.hasOwnProperty.call(parsed, 'combatUnit') ||
      Object.prototype.hasOwnProperty.call(parsed, 'actionTypeFoodSlotsMap') ||
      Object.prototype.hasOwnProperty.call(parsed, 'actionTypeDrinkSlotsMap')),
  );
}

function mapShareableSkillHridToLevelKey(skillHrid) {
  const normalized = String(skillHrid || '').trim();
  if (!normalized.startsWith('/skills/')) {
    return '';
  }

  const key = normalized.slice('/skills/'.length);
  if (key === 'power') {
    return 'melee';
  }

  return LEVEL_KEYS.includes(key) ? key : '';
}

// Choose ONE configuration object before extracting any combat fields. Saved
// loadout maps are a library, not evidence that any particular loadout is active.
function selectShareableCombatSnapshot(profile) {
  for (const key of ['currentCombatLoadout', 'combatLoadout', 'currentLoadout', 'loadout']) {
    if (!Object.prototype.hasOwnProperty.call(profile || {}, key)) continue;
    const candidate = profile[key];
    // An explicitly empty current loadout means personal profile, not a lower-priority saved build.
    if (candidate == null || (isCombatMap(candidate) && Object.keys(candidate).length === 0)) {
      return { source: profile, label: 'profile' };
    }
    return { source: candidate, label: key };
  }
  return { source: profile, label: 'profile' };
}

function isCombatMap(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireCompleteCombatSnapshot(source, label, current = false) {
  const missing = [];
  const map = isCombatMap;
  if (!map(source)) throw new Error(`导入配置不完整（${label}）：缺少有效配置对象，请重新打开该角色的完整装配后导入。`);
  if (current) {
    if (!(Array.isArray(source.characterItems) || map(source.characterItems))) missing.push('装备');
    if (!Array.isArray(source.combatUnit?.combatAbilities)) missing.push('技能');
    if (!map(source.actionTypeFoodSlotsMap)) missing.push('食物');
    if (!map(source.actionTypeDrinkSlotsMap)) missing.push('饮品/咖啡');
  } else {
    if (!(map(source.wearableItemMap) || map(source.wearableMap))) missing.push('装备');
    if (!(Array.isArray(source.equippedAbilities) || map(source.abilityMap))) missing.push('技能');
    if (!(
      Array.isArray(source.foodItemHrids) ||
      Array.isArray(source.foodHrids) ||
      Array.isArray(source.combatConsumables?.foodItemHrids) ||
      Array.isArray(source.combatConsumables)
    ))
      missing.push('食物');
    if (!(
      Array.isArray(source.drinkItemHrids) ||
      Array.isArray(source.drinkHrids) ||
      Array.isArray(source.combatConsumables?.drinkItemHrids) ||
      Array.isArray(source.combatConsumables)
    ))
      missing.push('饮品/咖啡');
  }
  if (!(
    map(source.triggerMap) ||
    map(source.abilityCombatTriggersMap) ||
    map(source.combatAbilities?.abilityCombatTriggersMap)
  ))
    missing.push('技能 trigger');
  if (!(
    map(source.triggerMap) ||
    map(source.consumableCombatTriggersMap) ||
    map(source.combatConsumables?.consumableCombatTriggersMap)
  ))
    missing.push('消耗品 trigger');
  if (missing.length)
    throw new Error(
      `导入配置不完整（${label}）：缺少 ${missing.join('、')}。请重新获取完整装配；已取消导入，未从其他配装或旧配置补齐。`,
    );
}

function readSnapshotAbilities(snapshot, profile) {
  if (Array.isArray(snapshot.equippedAbilities)) return snapshot.equippedAbilities;
  // Learned levels are character metadata, not equipment/slot selection. Never
  // borrow slot order or levels from the simulator's previously imported player.
  const levels = {
    ...extractExplicitAbilityLevels(profile?.equippedAbilities),
    ...extractShareableAbilityLevels(profile),
  };
  return Object.entries(snapshot.abilityMap).map(([slot, abilityHrid]) => {
    const hrid = String(abilityHrid || '').trim();
    if (hrid && !isMonsterOnlyAbility(hrid) && !levels[hrid]) {
      throw new Error(`导入配置不完整：缺少技能 ${hrid} 的等级，请重新获取角色资料。`);
    }
    return { slot: Number(slot), abilityHrid: hrid, level: levels[hrid] || 1 };
  });
}

function pickShareableCandidateValue(candidates, resolvers, fallbackValue = null) {
  for (const candidate of candidates) {
    for (const resolve of resolvers) {
      const value = resolve(candidate);
      if (value != null) {
        return value;
      }
    }
  }

  return fallbackValue;
}

// 游戏内配装 wearableMap 的值是「characterId::槽位 hrid::物品 hrid::强化等级」
// 哈希串（Toolasha loadout-state.js parseLoadoutWearable 同款口径）：取以 /items/
// 开头的段为物品，末段为强化等级（末段以 / 开头 = 无等级段，视为 0）。
function parseShareableLoadoutWearableHash(wearableHash) {
  const raw = String(wearableHash || '');
  if (!raw) {
    return null;
  }

  const parts = raw.split('::');
  const itemHrid = parts.find((part) => part.startsWith('/items/'));
  if (!itemHrid) {
    return null;
  }

  const lastPart = parts[parts.length - 1] || '';
  const enhancementLevel = lastPart.startsWith('/') ? 0 : clampEnhancementLevel(lastPart);

  return { itemHrid, enhancementLevel };
}

// 主站的「使用最高强化等级」对应 !useExactEnhancement。哈希记录的是保存时的等级，
// 只用它确定物品和槽位。当前有同款时按实际持有量解析，缺少物品数据时保留原值。
function extractLoadoutEquipment(loadout, gear) {
  const equipment = Object.fromEntries(
    IMPORTABLE_EQUIPMENT_SLOTS.map((slot) => [slot, { itemHrid: '', enhancementLevel: 0 }]),
  );
  if (!isCombatMap(loadout.wearableMap)) return equipment;

  for (const [location, hash] of Object.entries(loadout.wearableMap)) {
    const slot = resolveEquipmentSlotFromItemLocationHrid(location);
    const wearable = parseShareableLoadoutWearableHash(hash);
    if (!slot || !wearable) continue;

    if (!loadout.useExactEnhancement) {
      const worn = gear.equipped[slot];
      const highest = Math.max(
        worn?.itemHrid === wearable.itemHrid ? worn.enhancementLevel : -1,
        gear.inventory.get(wearable.itemHrid) ?? -1,
      );
      if (highest >= 0) wearable.enhancementLevel = highest;
    }
    equipment[slot] = wearable;
  }
  return equipment;
}

// 游戏内配装（characterLoadoutMap，init_character_data 与共享档案 profile 均携带）
// → 玩家 loadouts 快照列表。abilityMap 是「槽位数字串 → 技能 hrid」映射，经
// normalizeCombatAbilities 统一槽位策略（0/1 起始、特殊技能槽识别），与共享档案
// equippedAbilities 走同一实现。技能等级不随配装走：条目里无等级信息，套用时
// 按技能 hrid 从玩家当前配置取等级。
// 未携带配装字段时返回 undefined（调用方保留现有配置）；携带但为空（玩家未建
// 配装）返回 [] 整包覆盖。
function extractShareableLoadouts(loadoutSource, owner, gear) {
  const loadoutMap =
    loadoutSource && typeof loadoutSource === 'object' && !Array.isArray(loadoutSource) ? loadoutSource : null;
  if (!loadoutMap || Object.keys(loadoutMap).length === 0) {
    return [];
  }

  const loadouts = [];
  for (const [loadoutId, rawLoadout] of Object.entries(loadoutMap)) {
    if (!rawLoadout || typeof rawLoadout !== 'object') {
      continue;
    }

    const name = String(rawLoadout.name || '').trim();
    if (!name) {
      continue;
    }

    const abilityMap =
      rawLoadout.abilityMap && typeof rawLoadout.abilityMap === 'object' && !Array.isArray(rawLoadout.abilityMap)
        ? rawLoadout.abilityMap
        : {};
    const abilities = normalizeCombatAbilities(
      Object.entries(abilityMap).map(([slotKey, abilityHrid]) => ({
        abilityHrid: String(abilityHrid || ''),
        slot: Number(slotKey),
      })),
    );

    const triggerMap = {};
    for (const rawTriggerMap of [rawLoadout.consumableCombatTriggersMap, rawLoadout.abilityCombatTriggersMap]) {
      if (!rawTriggerMap || typeof rawTriggerMap !== 'object' || Array.isArray(rawTriggerMap)) {
        continue;
      }

      for (const [targetHrid, triggerList] of Object.entries(rawTriggerMap)) {
        const hrid = String(targetHrid || '').trim();
        if (!hrid) {
          continue;
        }
        triggerMap[hrid] = sanitizeTriggerList(triggerList);
      }
    }

    loadouts.push({
      id: String(loadoutId),
      name,
      actionTypeHrid: String(rawLoadout.actionTypeHrid || ''),
      isDefault: rawLoadout.isDefault === true,
      ordinal: Math.floor(toFiniteNumber(rawLoadout.ordinal, 0)),
      equipment: extractLoadoutEquipment(rawLoadout, gear),
      talismans: readSlottedTalismans(rawLoadout, owner),
      food: [0, 1, 2].map((index) => String(rawLoadout.foodItemHrids?.[index] || '')),
      drinks: [0, 1, 2].map((index) => normalizeDrinkSlotValue(rawLoadout.drinkItemHrids?.[index])),
      abilities,
      triggerMap,
    });
  }

  loadouts.sort((left, right) => left.ordinal - right.ordinal || left.name.localeCompare(right.name));
  return loadouts;
}

function toObjectValueList(source) {
  if (Array.isArray(source)) {
    return source;
  }

  if (source && typeof source === 'object') {
    return Object.values(source);
  }

  return [];
}

// 槽位条目的「显式等级证据」：只认条目自身携带且为正数的 level / abilityLevel。
// 必须在 normalizeCombatAbilities 归一化之前从原始载荷提取——归一化会把缺失等级的
// 槽位回退成 1（缺省展示值），若拿归一化结果判断，会把「未学过」误当成真实 1 级。
function extractExplicitAbilityLevels(rawAbilities) {
  const explicitLevels = {};

  for (const rawAbility of toObjectValueList(rawAbilities)) {
    if (!rawAbility || typeof rawAbility !== 'object') {
      continue;
    }

    const hrid = normalizeAbilityHrid(
      rawAbility?.abilityHrid || rawAbility?.ability?.abilityHrid || rawAbility?.ability || '',
    );
    const rawLevel = rawAbility?.level ?? rawAbility?.abilityLevel;
    const level = Math.floor(toFiniteNumber(rawLevel, 0));
    if (hrid && rawLevel != null && level > 0) {
      explicitLevels[hrid] = Math.min(Math.max(level, 1), 400);
    }
  }

  return explicitLevels;
}

function createEmptyAbilitySlots() {
  return Array.from({ length: COMBAT_ABILITY_SLOT_COUNT }, () => ({ abilityHrid: '', level: 1 }));
}

function buildNormalizedCombatAbilityEntry(rawAbility) {
  if (!rawAbility || typeof rawAbility !== 'object') {
    return null;
  }

  // 怪物技能也保留占位，避免丢失起始槽号或让顺序排列的后续技能前移。
  const abilityHrid = resolveAbilityAlias(
    rawAbility?.abilityHrid || rawAbility?.ability?.abilityHrid || rawAbility?.ability || '',
  );
  if (!abilityHrid) {
    return null;
  }

  const rawSlotNumber = rawAbility?.slotNumber ?? rawAbility?.slot ?? rawAbility?.slotIndex ?? rawAbility?.position;
  const explicitSlotNumber = Math.floor(toFiniteNumber(rawSlotNumber, Number.NaN));

  return {
    abilityHrid,
    level: Math.max(1, Math.floor(toFiniteNumber(rawAbility?.level ?? rawAbility?.abilityLevel, 1))),
    isSpecialAbility: abilityDetailIndex?.[abilityHrid]?.isSpecialAbility === true,
    explicitSlotNumber,
    hasExplicitSlot: Number.isFinite(explicitSlotNumber),
  };
}

function resolveExplicitNormalAbilitySlotStrategy(normalEntries, explicitSpecialEntries) {
  const explicitSpecialSlotNumbers = explicitSpecialEntries
    .map((entry) => entry.explicitSlotNumber)
    .filter((slotNumber) => Number.isFinite(slotNumber));
  if (explicitSpecialSlotNumbers.some((slotNumber) => slotNumber <= 0)) {
    return 'zero-based-all-slots';
  }
  if (explicitSpecialSlotNumbers.length > 0) {
    return 'one-based-all-slots';
  }

  const explicitNormalSlotNumbers = normalEntries
    .map((entry) => entry.explicitSlotNumber)
    .filter((slotNumber) => Number.isFinite(slotNumber));

  if (explicitNormalSlotNumbers.length === 0) {
    return 'one-based-standard-slots';
  }

  const minExplicitNormalSlot = Math.min(...explicitNormalSlotNumbers);
  const maxExplicitNormalSlot = Math.max(...explicitNormalSlotNumbers);

  if (minExplicitNormalSlot <= 0) {
    return maxExplicitNormalSlot <= COMBAT_ABILITY_SLOT_COUNT - 2
      ? 'zero-based-standard-slots'
      : 'zero-based-all-slots';
  }

  if (
    maxExplicitNormalSlot >= COMBAT_ABILITY_SLOT_COUNT ||
    minExplicitNormalSlot >= FIRST_STANDARD_ABILITY_SLOT_INDEX + 1
  ) {
    return 'one-based-all-slots';
  }

  return 'one-based-standard-slots';
}

function resolveExplicitNormalAbilitySlotIndex(explicitSlotNumber, strategy) {
  if (!Number.isFinite(explicitSlotNumber)) {
    return null;
  }

  if (strategy === 'zero-based-all-slots') {
    return explicitSlotNumber;
  }

  if (strategy === 'zero-based-standard-slots') {
    return explicitSlotNumber + 1;
  }

  if (strategy === 'one-based-all-slots') {
    return explicitSlotNumber - 1;
  }

  return explicitSlotNumber;
}

function normalizeCombatAbilities(rawAbilities) {
  const normalized = createEmptyAbilitySlots();
  const abilityEntries = toObjectValueList(rawAbilities)
    .map((rawAbility) => buildNormalizedCombatAbilityEntry(rawAbility))
    .filter((entry) => entry !== null);

  const explicitSpecialEntries = abilityEntries.filter((entry) => entry.isSpecialAbility && entry.hasExplicitSlot);
  const implicitSpecialEntries = abilityEntries.filter((entry) => entry.isSpecialAbility && !entry.hasExplicitSlot);
  const explicitNormalEntries = abilityEntries.filter((entry) => !entry.isSpecialAbility && entry.hasExplicitSlot);
  const sequentialNormalEntries = abilityEntries.filter((entry) => !entry.isSpecialAbility && !entry.hasExplicitSlot);

  if (explicitSpecialEntries.length > 0) {
    const specialEntry = explicitSpecialEntries[explicitSpecialEntries.length - 1];
    normalized[SPECIAL_ABILITY_SLOT_INDEX] = {
      abilityHrid: specialEntry.abilityHrid,
      level: specialEntry.level,
    };
  } else if (implicitSpecialEntries.length > 0) {
    const specialEntry = implicitSpecialEntries[0];
    normalized[SPECIAL_ABILITY_SLOT_INDEX] = {
      abilityHrid: specialEntry.abilityHrid,
      level: specialEntry.level,
    };
  }

  const explicitNormalSlotStrategy = resolveExplicitNormalAbilitySlotStrategy(
    explicitNormalEntries,
    explicitSpecialEntries,
  );

  for (const entry of explicitNormalEntries) {
    const targetSlotIndex = resolveExplicitNormalAbilitySlotIndex(entry.explicitSlotNumber, explicitNormalSlotStrategy);
    if (
      !Number.isFinite(targetSlotIndex) ||
      targetSlotIndex < FIRST_STANDARD_ABILITY_SLOT_INDEX ||
      targetSlotIndex >= COMBAT_ABILITY_SLOT_COUNT
    ) {
      sequentialNormalEntries.push(entry);
      continue;
    }

    normalized[targetSlotIndex] = {
      abilityHrid: entry.abilityHrid,
      level: entry.level,
    };
  }

  let nextSequentialNormalSlotIndex = FIRST_STANDARD_ABILITY_SLOT_INDEX;
  for (const entry of sequentialNormalEntries) {
    while (
      nextSequentialNormalSlotIndex < COMBAT_ABILITY_SLOT_COUNT &&
      String(normalized[nextSequentialNormalSlotIndex]?.abilityHrid || '').trim()
    ) {
      nextSequentialNormalSlotIndex += 1;
    }

    if (nextSequentialNormalSlotIndex >= COMBAT_ABILITY_SLOT_COUNT) {
      break;
    }

    normalized[nextSequentialNormalSlotIndex] = {
      abilityHrid: entry.abilityHrid,
      level: entry.level,
    };
    nextSequentialNormalSlotIndex += 1;
  }

  return normalized.map((entry) => (isMonsterOnlyAbility(entry.abilityHrid) ? { abilityHrid: '', level: 1 } : entry));
}

function resolveCurrentCharacterItemEntry(rawEntry) {
  if (!rawEntry || typeof rawEntry !== 'object') {
    return null;
  }

  const nestedCurrentItem = rawEntry?.currentItem;
  if (nestedCurrentItem && typeof nestedCurrentItem === 'object') {
    return nestedCurrentItem;
  }

  const nestedItem = rawEntry?.item;
  if (nestedItem && typeof nestedItem === 'object') {
    return nestedItem;
  }

  return rawEntry;
}

function normalizeCurrentCharacterSlotItemHrid(slotValue) {
  if (!slotValue) {
    return '';
  }

  if (typeof slotValue === 'string') {
    return String(slotValue || '');
  }

  if (typeof slotValue === 'object') {
    return String(slotValue?.itemHrid || slotValue?.hrid || '');
  }

  return '';
}

function extractCurrentCharacterConsumableHrids(actionTypeMap) {
  const combatSlots = Array.isArray(actionTypeMap?.[SHAREABLE_PROFILE_COMBAT_ACTION_TYPE_HRID])
    ? actionTypeMap[SHAREABLE_PROFILE_COMBAT_ACTION_TYPE_HRID]
    : [];

  return [0, 1, 2].map((index) => normalizeCurrentCharacterSlotItemHrid(combatSlots[index]));
}

// 制作茶槽键白名单：仅接受 /action_types/ 前缀的非战斗行动类型键。前缀白名单对未来新增
// 生活技能前向兼容（未知合法前缀键放行：消费端只扫槽值、未知键不参与茶效判定，无副作
// 用），同时天然拦截手工伪造的非前缀伪键（__proto__/constructor/任意字符串）——此前伪
// 键会被放行，其中 __proto__ 自有键（JSON.parse 产物）在 result[actionTypeHrid] = items
// 赋值时触发 Object.prototype.__proto__ setter：槽值被静默吞掉、result 原型被换成槽值
// 数组（自伤型，2026-09-01 审计修复）。
function isCraftingTeaActionTypeKey(actionTypeHrid) {
  return (
    typeof actionTypeHrid === 'string' &&
    actionTypeHrid.startsWith(CRAFTING_TEA_ACTION_TYPE_KEY_PREFIX) &&
    actionTypeHrid !== SHAREABLE_PROFILE_COMBAT_ACTION_TYPE_HRID
  );
}

// 非战斗行动类型（制作/生活技能）的茶槽：{ [actionTypeHrid]: [茶 hrid, ...] }。
// 供资产分的精炼材料折扣使用（工匠茶 lessResource，对齐 MWITools 的茶效）。
// 主站 current-character 的 actionTypeDrinkSlotsMap 提取与配置白名单保留共用此单一
// 实现（两份逐行重复实现已收敛，2026-09-01 审计）。
function sanitizeCraftingTeaSlots(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const result = {};
  for (const [actionTypeHrid, slots] of Object.entries(source)) {
    // 键白名单 + 显式剔除战斗键：战斗槽不是制作茶槽，正常流（主站导出/桥接）不可能产出
    // 该键，仅手工构造的导入 JSON 可达；否则消费者 resolveCraftingTeaLessResource 对全部
    // 槽值扫 artisan_tea（不看键类型），战斗键或伪键漏进来会无中生有精炼折扣、装备分
    // 偏低（校验边界缺口，2026-08-31 修复；2026-09-01 收敛单一实现并补键前缀白名单）。
    if (!isCraftingTeaActionTypeKey(actionTypeHrid)) {
      continue;
    }
    if (!Array.isArray(slots)) {
      continue;
    }
    const items = slots.map(normalizeCurrentCharacterSlotItemHrid).filter(Boolean);
    if (items.length > 0) {
      result[actionTypeHrid] = items;
    }
  }
  return result;
}

function readCharacterGear(parsed, stock = null, worn = null) {
  const equipped = {};
  const inventory = new Map();
  const ownerId = parsed.character?.id ?? parsed.sharableCharacter?.id;

  for (const rawEntry of toObjectValueList(parsed?.characterItems)) {
    const entry = resolveCurrentCharacterItemEntry(rawEntry);
    if (!entry || Number(entry.count ?? rawEntry.count ?? 1) <= 0) continue;
    const characterId = entry.characterID ?? entry.characterId ?? rawEntry.characterID ?? rawEntry.characterId;
    if (ownerId != null && characterId != null && String(ownerId) !== String(characterId)) continue;

    const location = String(entry?.itemLocationHrid || rawEntry?.itemLocationHrid || '').trim();
    const itemHrid = String(entry?.itemHrid || entry?.hrid || '').trim();
    const enhancementLevel = clampEnhancementLevel(entry?.enhancementLevel ?? rawEntry?.enhancementLevel);

    if (!location || !itemHrid) {
      continue;
    }

    if (location === '/item_locations/inventory') {
      inventory.set(itemHrid, Math.max(inventory.get(itemHrid) ?? 0, enhancementLevel));
      const rawCount = entry.count ?? rawEntry.count;
      const count = typeof rawCount === 'number' || typeof rawCount === 'string' ? Number(rawCount) : NaN;
      if (
        stock &&
        Number.isSafeInteger(count) &&
        count > 0 &&
        itemHrid !== '/items/coin' &&
        ironcowGrowthItems().has(itemHrid) &&
        (!itemDetailIndex[itemHrid]?.equipmentType || enhancementLevel === 0)
      ) {
        const total = (stock[itemHrid] || 0) + count;
        if (Number.isSafeInteger(total)) stock[itemHrid] = total;
      }
      continue;
    }

    worn?.push({ itemHrid, itemLocationHrid: location, enhancementLevel, count: 1 });
    const slot = resolveEquipmentSlotFromItemLocationHrid(location);
    if (slot) {
      equipped[slot] = { itemHrid, enhancementLevel };
    }
  }

  return { equipped, inventory };
}

function readIroncowSkills(parsed, worn) {
  const { skills, equipment, talismans, buffsBySource, drinkSlotsByActionType } = normalizeSkillingProfile({
    ...parsed,
    characterItems: worn ?? [],
  });
  // A shared or partial snapshot can verify equipment requirements even when
  // it cannot supply a personal production estimate.
  if (
    !worn ||
    !['cooking', 'brewing', 'foraging', 'milking', 'woodcutting', 'cheesesmithing', 'tailoring', 'crafting'].some(
      (k) => skills['/skills/' + k],
    )
  )
    return { skillLevels: ironcowSkillLevels({ skilling: { skills } }), skilling: null };
  // Keep explicit expiry data for the voluntary short-run estimate. Imported
  // personal drink buffs would duplicate the effects of the same active slots.
  return {
    skilling: {
      skills,
      equipment: equipment.filter((e) => e.isEquipped),
      talismans,
      buffsBySource,
      drinkSlotsByActionType,
    },
  };
}

function extractCurrentCharacterAbilities(parsed) {
  return normalizeCombatAbilities(parsed?.combatUnit?.combatAbilities);
}

// 已学技能等级（abilityLevels 权威表）的提取：主站 init_character_data 顶层
// characterAbilities 是「全量已学技能等级」数组（【实测确认 2026-10-26】用户导入日志
// 「imported 34 ability levels from characterAbilities:34」），是「切配装技能变 1 级」
// 修复实际生效的字段，按用户要求收窄为只读该字段（不再保留多候选字段名兜底）。
// 当前装备槽（combatAbilities / equippedAbilities）的等级由 normalizeCombatAbilities
// → sanitizePlayerConfig 从槽位合并，不在此重复提取。
// 只接受明确的技能等级形状——数组条目 { abilityHrid|hrid|ability, level }，或键为
// hrid 形状（/ 开头）的对象 { [hrid]: level | { level } }——形状不匹配整体忽略。
// 返回原始 { [hrid]: level }（字段缺失时返回 undefined 表示「无表级证据」），
// 由 sanitizePlayerConfig / normalizeAbilityLevels 统一钳制清洗。
function extractShareableAbilityLevels(source) {
  // 字段缺失 / 非数组非对象 → undefined（无表级证据），与「字段存在但为空」
  // 返回 {}（显式空表，权威清空）区分开；调用方据此决定是否沿用 fallback 旧表。
  const rawAbilities = source?.characterAbilities;
  if (rawAbilities == null || (!Array.isArray(rawAbilities) && typeof rawAbilities !== 'object')) {
    return undefined;
  }

  const result = {};

  if (Array.isArray(rawAbilities)) {
    for (const entry of rawAbilities) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      const hrid = String(entry.abilityHrid || entry.hrid || entry.ability || '').trim();
      const level = Math.floor(toFiniteNumber(entry.level, 0));
      if (hrid && level > 0) {
        result[hrid] = level;
      }
    }
  } else if (rawAbilities && typeof rawAbilities === 'object') {
    for (const [key, value] of Object.entries(rawAbilities)) {
      const hrid = String(key || '').trim();
      if (!hrid.startsWith('/')) {
        continue;
      }
      const level = Math.floor(toFiniteNumber(value && typeof value === 'object' ? (value.level ?? value) : value, 0));
      if (level > 0) {
        result[hrid] = level;
      }
    }
  }

  // 诊断日志：输出实际提取到的已学技能等级条数，供确认 characterAbilities 字段
  // 仍被主站携带（字段改名/消失时条数变化或不再输出，便于对照「切配装技能变 1 级」）。
  // 生产构建中 import.meta.env.DEV 被 Vite 静态替换为 false 并被 tree-shaking 移除，
  // 零开销零副作用（与 patchNotes.js / queueUpgradeCost.js 开发期诊断同款）。
  if (import.meta.env.DEV && Object.keys(result).length > 0) {
    console.info(`[abilityLevels] imported ${Object.keys(result).length} ability levels from characterAbilities`);
  }

  return result;
}

function normalizeShareableCombatConsumableArray(rawConsumables, categoryHrid) {
  if (!Array.isArray(rawConsumables)) {
    return null;
  }

  const resolved = rawConsumables
    .map((entry) => {
      const itemHrid = String(entry?.itemHrid || entry?.hrid || '').trim();
      if (!itemHrid) {
        return '';
      }

      return itemDetailIndex?.[itemHrid]?.categoryHrid === categoryHrid ? itemHrid : '';
    })
    .filter(Boolean)
    .slice(0, 3);

  if (resolved.length === 0) {
    return null;
  }

  return [0, 1, 2].map((index) => String(resolved[index] || ''));
}

function extractShareableFoodItemHrids(candidates, parsed) {
  const mainSiteFoodItemHrids = Array.isArray(parsed?.mainSiteConsumables?.foodItemHrids)
    ? parsed.mainSiteConsumables.foodItemHrids
    : null;
  if (mainSiteFoodItemHrids) {
    return [0, 1, 2].map((index) => String(mainSiteFoodItemHrids[index] || ''));
  }

  const resolved = pickShareableCandidateValue(
    candidates,
    [
      (candidate) => (Array.isArray(candidate?.foodItemHrids) ? candidate.foodItemHrids : null),
      (candidate) =>
        Array.isArray(candidate?.combatConsumables?.foodItemHrids) ? candidate.combatConsumables.foodItemHrids : null,
      (candidate) => normalizeShareableCombatConsumableArray(candidate?.combatConsumables, '/item_categories/food'),
      (candidate) => (Array.isArray(candidate?.foodHrids) ? candidate.foodHrids : null),
    ],
    [],
  );

  return [0, 1, 2].map((index) => String(resolved?.[index] || ''));
}

function extractShareableDrinkItemHrids(candidates, parsed) {
  const mainSiteDrinkItemHrids = Array.isArray(parsed?.mainSiteConsumables?.drinkItemHrids)
    ? parsed.mainSiteConsumables.drinkItemHrids
    : null;
  if (mainSiteDrinkItemHrids) {
    return [0, 1, 2].map((index) => String(mainSiteDrinkItemHrids[index] || ''));
  }

  const resolved = pickShareableCandidateValue(
    candidates,
    [
      (candidate) => (Array.isArray(candidate?.drinkItemHrids) ? candidate.drinkItemHrids : null),
      (candidate) =>
        Array.isArray(candidate?.combatConsumables?.drinkItemHrids) ? candidate.combatConsumables.drinkItemHrids : null,
      (candidate) => normalizeShareableCombatConsumableArray(candidate?.combatConsumables, '/item_categories/drink'),
      (candidate) => (Array.isArray(candidate?.drinkHrids) ? candidate.drinkHrids : null),
    ],
    [],
  );

  return [0, 1, 2].map((index) => String(resolved?.[index] || ''));
}

function extractShareableTriggerMap(candidates, parsed) {
  const triggerMap = {};

  const mainSiteConsumableTriggerMap = parsed?.mainSiteConsumables?.consumableCombatTriggersMap;
  if (
    mainSiteConsumableTriggerMap &&
    typeof mainSiteConsumableTriggerMap === 'object' &&
    !Array.isArray(mainSiteConsumableTriggerMap)
  ) {
    for (const [targetHrid, triggerList] of Object.entries(mainSiteConsumableTriggerMap)) {
      const hrid = String(targetHrid || '').trim();
      if (!hrid) {
        continue;
      }
      triggerMap[hrid] = sanitizeTriggerList(triggerList);
    }
  }

  const mainSiteAbilityTriggerMap = parsed?.mainSiteConsumables?.abilityCombatTriggersMap;
  if (
    mainSiteAbilityTriggerMap &&
    typeof mainSiteAbilityTriggerMap === 'object' &&
    !Array.isArray(mainSiteAbilityTriggerMap)
  ) {
    for (const [targetHrid, triggerList] of Object.entries(mainSiteAbilityTriggerMap)) {
      const hrid = String(targetHrid || '').trim();
      if (!hrid) {
        continue;
      }
      triggerMap[hrid] = sanitizeTriggerList(triggerList);
    }
  }

  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const candidate = candidates[index];
    const rawMaps = [
      candidate?.consumableCombatTriggersMap,
      candidate?.abilityCombatTriggersMap,
      candidate?.triggerMap,
      candidate?.combatConsumables?.consumableCombatTriggersMap,
      candidate?.combatAbilities?.abilityCombatTriggersMap,
    ];

    for (const rawMap of rawMaps) {
      if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
        continue;
      }

      for (const [targetHrid, triggerList] of Object.entries(rawMap)) {
        const hrid = String(targetHrid || '').trim();
        if (!hrid) {
          continue;
        }

        triggerMap[hrid] = sanitizeTriggerList(triggerList);
      }
    }
  }

  return triggerMap;
}

function extractShareableHouseRooms(profile, fallbackPlayer) {
  const hasShareableHouseRooms =
    Object.prototype.hasOwnProperty.call(profile || {}, 'characterHouseRoomMap') ||
    Object.prototype.hasOwnProperty.call(profile || {}, 'houseRooms');
  if (!hasShareableHouseRooms) {
    return undefined;
  }

  const sourceMap =
    profile?.characterHouseRoomMap && typeof profile.characterHouseRoomMap === 'object'
      ? profile.characterHouseRoomMap
      : profile?.houseRooms && typeof profile.houseRooms === 'object'
        ? profile.houseRooms
        : {};

  const baseline =
    fallbackPlayer?.houseRooms && typeof fallbackPlayer.houseRooms === 'object'
      ? deepClone(fallbackPlayer.houseRooms)
      : {};

  for (const roomHrid of Object.keys(baseline)) {
    baseline[roomHrid] = 0;
  }

  for (const [roomKey, rawValue] of Object.entries(sourceMap)) {
    const normalizedHrid = String(
      rawValue?.houseRoomHrid || rawValue?.roomHrid || rawValue?.hrid || roomKey || '',
    ).trim();
    if (!normalizedHrid) {
      continue;
    }

    const level = Math.max(0, Math.floor(toFiniteNumber(rawValue?.level ?? rawValue, 0)));
    baseline[normalizedHrid] = level;
  }

  return baseline;
}

function extractShareableAchievements(profile) {
  const hasShareableAchievements =
    Object.prototype.hasOwnProperty.call(profile || {}, 'characterAchievements') ||
    Object.prototype.hasOwnProperty.call(profile || {}, 'achievements');
  if (!hasShareableAchievements) {
    return undefined;
  }

  if (Array.isArray(profile?.characterAchievements)) {
    const achievementMap = {};

    for (const entry of profile.characterAchievements) {
      const achievementHrid = String(entry?.achievementHrid || '').trim();
      if (!achievementHrid || entry?.isCompleted !== true) {
        continue;
      }

      achievementMap[achievementHrid] = true;
    }

    return achievementMap;
  }

  if (profile?.characterAchievements && typeof profile.characterAchievements === 'object') {
    const achievementMap = {};

    for (const [achievementKey, rawValue] of Object.entries(profile.characterAchievements)) {
      const achievementHrid = String(rawValue?.achievementHrid || rawValue?.hrid || achievementKey || '').trim();
      if (!achievementHrid) {
        continue;
      }

      const isCompleted = rawValue === true || rawValue?.isCompleted === true || rawValue?.completed === true;
      if (!isCompleted) {
        continue;
      }

      achievementMap[achievementHrid] = true;
    }

    return achievementMap;
  }

  if (profile?.achievements && typeof profile.achievements === 'object') {
    const entries = Object.entries(profile.achievements);
    const isNormalizedAchievementMap = entries.every(([achievementHrid]) =>
      String(achievementHrid || '')
        .trim()
        .startsWith('/achievements/'),
    );
    if (isNormalizedAchievementMap) {
      return deepClone(profile.achievements);
    }

    const achievementMap = {};
    for (const [achievementKey, rawValue] of entries) {
      const achievementHrid = String(rawValue?.achievementHrid || rawValue?.hrid || achievementKey || '').trim();
      if (!achievementHrid) {
        continue;
      }

      const isCompleted = rawValue === true || rawValue?.isCompleted === true || rawValue?.completed === true;
      if (!isCompleted) {
        continue;
      }

      achievementMap[achievementHrid] = true;
    }

    return achievementMap;
  }

  return {};
}

function extractEffectiveGuildBuffLevels(profile) {
  // 可分享档案（队友）直接以 buff-hrid -> 等级映射携带有效的战斗神龛等级，
  // 例如 { "/guild_buffs/force_combat": 3, "/guild_buffs/tempo_combat": 2 }。
  // 该值已由服务端计算并生效；仅保留每项增益的等级上限约束。
  //
  // map 语义（权威快照）：主站下发的是该角色完整的有效增益等级，且只含已拥有的键
  // （空 map {} = 未拥有任何公会增益，见下方分支；稀疏形状由空 map 分支的存在自证，
  // 同一载荷的 characterGuildBuffMap 旧分支同样是稀疏映射）。因此无论 map 是否为空，
  // 缺失的战斗键一律归 0，不回退到 fallbackGuildBuffLevels——否则队友未拥有的增益
  // 会被静默继承为导入者自己的手动配置，模拟出错误的队友属性。
  //
  // 字段整体缺失（undefined）才走下方旧分支：characterGuildBuffMap × 公会神龛等级计算
  // （同样「缺失归 0」），或数据不足时返回 undefined 交由调用方保留 fallback 配置。
  // 可逆出口（若未来实测主站为覆盖型载荷，应恢复回退语义：重新引入 fallbackGuildBuffLevels
  // 参数与两个调用点的传参，并同步还原测试）：
  //   return normalizeGuildBuffLevels(guildBuffLevelMap, fallbackGuildBuffLevels);
  const guildBuffLevelMap = profile?.guildBuffLevelMap;
  if (guildBuffLevelMap && typeof guildBuffLevelMap === 'object' && !Array.isArray(guildBuffLevelMap)) {
    return normalizeGuildBuffLevels(guildBuffLevelMap, {});
  }

  const hasCharacterGuildBuffs = Object.prototype.hasOwnProperty.call(profile || {}, 'characterGuildBuffMap');
  const hasGuildBuildingLevels = Object.prototype.hasOwnProperty.call(profile || {}, 'guildBuildingLevelMap');
  if (!hasCharacterGuildBuffs || !hasGuildBuildingLevels) {
    return undefined;
  }

  const characterGuildBuffMap = profile?.characterGuildBuffMap;
  const guildBuildingLevelMap = profile?.guildBuildingLevelMap;
  const purchasedLevels = {};
  const entries = Array.isArray(characterGuildBuffMap)
    ? characterGuildBuffMap.map((entry, index) => [String(index), entry])
    : Object.entries(characterGuildBuffMap && typeof characterGuildBuffMap === 'object' ? characterGuildBuffMap : {});

  for (const [entryKey, rawValue] of entries) {
    const guildBuffHrid = String(rawValue?.guildBuffHrid || rawValue?.hrid || entryKey || '').trim();
    if (!guildBuffHrid) {
      continue;
    }
    purchasedLevels[guildBuffHrid] = Math.max(0, Math.floor(toFiniteNumber(rawValue?.level ?? rawValue, 0)));
  }

  const effectiveLevels = {};
  for (const detail of combatGuildBuffDetails) {
    const guildBuffHrid = String(detail?.hrid || '');
    const shrineHrid = String(detail?.shrineHrid || '');
    const rawShrineLevel =
      guildBuildingLevelMap && typeof guildBuildingLevelMap === 'object' ? guildBuildingLevelMap[shrineHrid] : 0;
    const shrineLevel = Math.max(0, Math.floor(toFiniteNumber(rawShrineLevel?.level ?? rawShrineLevel, 0)));
    effectiveLevels[guildBuffHrid] = Math.min(
      purchasedLevels[guildBuffHrid] || 0,
      shrineLevel,
      getGuildBuffMaxLevel(guildBuffHrid),
    );
  }

  return normalizeGuildBuffLevels(effectiveLevels);
}

function extractShareableSimulationSettings(parsed, existingSimulationSettings) {
  const baseline = deepClone(existingSimulationSettings || {});
  const actionHrid = normalizeActionValueToHrid(parsed?.mainSiteCombat?.actionHrid || '');
  if (!actionHrid) {
    return baseline;
  }

  const action = actionDetailIndex[actionHrid];
  if (!action || String(action?.type || '') !== '/action_types/combat') {
    return baseline;
  }

  const maxDifficulty = Math.max(0, Math.floor(toFiniteNumber(action?.maxDifficulty, 0)));
  // 难度层级只借「取整+非负」，不借强化等级的 20 上限（未来动作 maxDifficulty
  // 可能 >20）；上界交给下方 Math.min(maxDifficulty, ...) 按动作数据收紧。
  const difficultyTier = Math.max(0, Math.floor(toFiniteNumber(parsed?.mainSiteCombat?.difficultyTier, 0)));

  baseline.mode = 'zone';
  baseline.useDungeon = Boolean(action?.combatZoneInfo?.isDungeon);
  baseline.difficultyTier = Math.max(0, Math.min(maxDifficulty, difficultyTier));

  if (baseline.useDungeon) {
    baseline.dungeonHrid = actionHrid;
  } else {
    baseline.zoneHrid = actionHrid;
  }

  baseline.runScope = 'single';
  return baseline;
}

function importShareableProfile(parsed, existingPlayer, existingSimulationSettings) {
  const profile = resolveShareableProfileSource(parsed);
  const fallbackPlayer = deepClone(existingPlayer || createEmptyPlayerConfig(1));
  const { source: snapshot, label: snapshotLabel } = selectShareableCombatSnapshot(profile);
  requireCompleteCombatSnapshot(snapshot, snapshotLabel);
  const candidateLoadouts = [snapshot];
  const snapshotAbilities = readSnapshotAbilities(snapshot, profile);
  const rawPlayer = {
    id: String(fallbackPlayer.id || '1'),
    name: String(
      profile?.sharableCharacter?.name || profile?.name || fallbackPlayer.name || `Player ${fallbackPlayer.id}`,
    ),
    levels: Object.fromEntries(LEVEL_KEYS.map((key) => [key, 1])),
    skillExperience: createEmptySkillExperienceMap(),
    equipment: {},
    talismans: readSlottedTalismans(snapshot, profile),
    food: extractShareableFoodItemHrids(candidateLoadouts, {}),
    drinks: extractShareableDrinkItemHrids(candidateLoadouts, {}),
    craftingTeaSlots: sanitizeCraftingTeaSlots(parsed?.actionTypeDrinkSlotsMap),
    abilities: Array.from({ length: 5 }, () => ({ abilityHrid: '', level: 1 })),
  };

  for (const skill of Array.isArray(profile?.characterSkills) ? profile.characterSkills : []) {
    const levelKey = mapShareableSkillHridToLevelKey(skill?.skillHrid);
    if (!levelKey) {
      continue;
    }

    rawPlayer.levels[levelKey] = Math.max(1, Math.floor(toFiniteNumber(skill?.level, 1)));
    rawPlayer.skillExperience[levelKey] = normalizeSkillExperience(skill?.experience);
  }

  const gear = readCharacterGear(profile);
  const wearableEntries =
    snapshot?.wearableItemMap && typeof snapshot.wearableItemMap === 'object'
      ? Object.values(snapshot.wearableItemMap)
      : [];
  for (const rawEntry of wearableEntries) {
    const entry = rawEntry?.currentItem && typeof rawEntry.currentItem === 'object' ? rawEntry.currentItem : rawEntry;
    const location = String(entry?.itemLocationHrid || '').trim();
    const itemHrid = String(entry?.itemHrid || '').trim();
    const enhancementLevel = clampEnhancementLevel(entry?.enhancementLevel);

    if (!location || !itemHrid) {
      continue;
    }

    const slot = resolveEquipmentSlotFromItemLocationHrid(location);
    if (slot) {
      rawPlayer.equipment[slot] = { itemHrid, enhancementLevel };
    }
  }

  if (!isCombatMap(snapshot.wearableItemMap)) {
    rawPlayer.equipment = extractLoadoutEquipment(snapshot, gear);
  }
  rawPlayer.abilities = normalizeCombatAbilities(snapshotAbilities);
  // 全量已学技能等级：共享档案 equippedAbilities 可能含超出当前 5 槽的「已学但未装备」
  // 技能等级，全量提取并入权威表（表级权威替换 + 槽位等级取高合并），
  // 切换配装按 hrid 查表不再回落 1 级。
  rawPlayer.abilityLevels = extractShareableAbilityLevels(profile);

  rawPlayer.triggerMap = extractShareableTriggerMap(candidateLoadouts, {});

  // 配装快照：共享档案 profile.characterLoadoutMap（主站脚本整包透传）。
  // 字段缺失（旧载荷）时保留 undefined 语义，交由 sanitizePlayerConfig 回退现有配置。
  if (profile && Object.prototype.hasOwnProperty.call(profile, 'characterLoadoutMap')) {
    rawPlayer.loadouts = extractShareableLoadouts(profile.characterLoadoutMap, profile, gear);
  }

  const houseRooms = extractShareableHouseRooms(profile, fallbackPlayer);
  if (houseRooms !== undefined) {
    rawPlayer.houseRooms = houseRooms;
  }

  const achievements = extractShareableAchievements(profile);
  if (achievements !== undefined) {
    rawPlayer.achievements = achievements;
  }

  const guildBuffs = extractEffectiveGuildBuffLevels(profile);
  if (guildBuffs !== undefined) {
    rawPlayer.guildBuffs = guildBuffs;
  }

  return {
    // 主站载荷有意不携带当前的战斗卷轴状态；
    // 导入角色档案其余部分时，保留用户的手动卷轴配置。
    player: sanitizePlayerConfig(rawPlayer, fallbackPlayer, {
      preserveMissingGuildBuffs: true,
      preserveMissingCombatScrolls: true,
      explicitAbilityLevels: extractExplicitAbilityLevels(snapshotAbilities),
    }),
    simulationSettings: extractShareableSimulationSettings(parsed, existingSimulationSettings),
    detectedFormat: 'main-site-share-profile',
    ironcowSource: {
      owner: String(profile.sharableCharacter?.id || ''),
      inventory: null,
      ...readIroncowSkills(profile),
    },
    combatConfigSource: snapshotLabel,
  };
}

// characterInfo 上的迷宫商店升级等级字段（官方经 init_character_data / character_info_updated
// 下发，不在 init_client_data；字段名与取值口径见 shared/labyrinthShopUpgrades.js 头注释）。
// 「目录 key → characterInfo 字段」对照表由升级目录单点维护（catalog 条目的 characterInfoField），
// 此处只做派生：目录 key 改名时映射自动跟随，不会再出现「映射陈旧 → normalizeLabyrinthShopUpgrades
// 静默剔除未知 key → 导入结果静默变空」的失配。
// 映射只遍历 COMBAT_LABYRINTH_SHOP_UPGRADES（combatRelevant 过滤），生活向 4 项天然不进本映射
// （它们也刻意不携带 characterInfoField：战斗模拟不消费，将来误加也不会被带进来）；目录新增战斗向
// 升级时若漏填 characterInfoField，该项会被 filter 静默跳过——该不变量由目录侧用例锚定
// （src/combatsimulator/__tests__/labyrinth.test.js：每项战斗向条目必须携带非空且互不重复的字段名），
// 导入侧另有从目录生成夹具的端到端用例（importExportMapper.test.js「derives the characterInfo
// upgrade mapping from the shop catalog」）随目录自动覆盖新键。
// 官方下掉/改名这些字段时，只改目录 characterInfoField 不算修完：改名须与目录同批发布（否则同步前那次
// 导入会按「缺失 = 未购买」把该 key 静默清零——前提是携带门仍通过，5 项同时全部改名时反之），下线须一并
// 给出用户持久配置（labyrinthUpgrades 落盘）的清理路径——完整操作要求见 shared/labyrinthShopUpgrades.js
// 头注释。
const CHARACTER_INFO_LABYRINTH_UPGRADE_FIELDS = Object.freeze(
  Object.fromEntries(
    COMBAT_LABYRINTH_SHOP_UPGRADES.filter((upgrade) => Boolean(upgrade.characterInfoField)).map((upgrade) => [
      upgrade.key,
      upgrade.characterInfoField,
    ]),
  ),
);

// 返回 undefined 表示载荷未携带可用等级（旧版脚本快照无 characterInfo，或等级字段
// 为 null/空串/布尔/数组等「无数据」伪值或负数这类「无意义值」），调用方据此保留现有配置；
// 携带时整包归一化（缺字段/0 级自然落空）。
// 取值口径 = 归一化口径：与 normalizeLabyrinthShopUpgrades 共用 shared/labyrinthShopUpgrades.js 的
// readLabyrinthShopUpgradeLevel（own 属性 + 有限数字或非空白十进制数字串），因此不存在
// 「门放行、归一化又按另一套规则取值」的分叉——分叉会让伪值凭空变成有效等级并落盘：
// 混合载荷 {damageField: true, speedField: 5} 里布尔字段被门拒绝，但同包真实数字字段
// 让整包通过，归一化若各自 Number() 一把转换，true 会变成用户从未购买的 damage: 1。
// 真正的数字 0 仍算携带（整包权威快照语义，全 0 显式覆盖）。
//
// 门必须在「非正值」里区分两类：0 = 玩家真实的「未购买」（整包权威覆盖才是正确语义），
// 负数 = 游戏内不可能出现的无意义数据（等级恒为非负整数，与 null/'' 同类）。旧门只判
// `!== undefined`，-1 / '-2' / -0.5 也放行 → 归一化把全部非正数字段剔除、整包落空为 {} →
// 调用方 `labyrinthUpgrades !== undefined` 成立 → 用空对象覆盖，静默清空用户手填的 5 项等级。
// 故门额外要求 level >= 0。数字 -0 与串 '-0' 落在同一侧（`-0 >= 0` 为真）＝ 与 0 同待遇，
// 这是有意的而非疏漏：JSON.stringify(-0) 写成 0，但 JSON.parse('-0') 仍得 -0（Object.is 为真），
// 二者数值等同且同样表示「0 级」，拆成两种行为只会给未来读者埋坑。
// 导出仅供测试锚定「门与取值同一口径」不变量（JSON/结构化克隆通道构造不出原型链形状，
// 端到端无法覆盖）；业务侧唯一调用方是下方 importMainSiteCurrentCharacter，
// 反馈面禁止各自重算 characterInfo（重复口径迟早与导入门口径分叉）。
export function extractMainSiteLabyrinthUpgrades(characterInfo) {
  if (!characterInfo || typeof characterInfo !== 'object') {
    return undefined;
  }

  const hasLevelField = Object.values(CHARACTER_INFO_LABYRINTH_UPGRADE_FIELDS).some((field) => {
    const level = readLabyrinthShopUpgradeLevel(characterInfo, field);
    return level !== undefined && level >= 0;
  });
  if (!hasLevelField) {
    return undefined;
  }

  // 中间对象的取值必须与门走同一函数（readLabyrinthShopUpgradeLevel）：若此处裸读
  // characterInfo[field]，原型链继承值会被 Object.fromEntries 提升为中间对象的自有键，
  // 恰好绕过 normalize 侧的 own 属性守卫（own 守卫作用于中间对象，而非原始 characterInfo），
  // 让「门用 own 守卫、取值走原型链」的隐性分叉把从未下发的等级凭空写入导入结果。
  // shared 模块口径：原型链继承值一律不算携带。
  return normalizeLabyrinthShopUpgrades(
    Object.fromEntries(
      Object.entries(CHARACTER_INFO_LABYRINTH_UPGRADE_FIELDS).map(([upgradeKey, field]) => [
        upgradeKey,
        readLabyrinthShopUpgradeLevel(characterInfo, field),
      ]),
    ),
  );
}

// 迷宫商店升级等级在主站载荷携带时是「整包权威快照」：显式 0 级 = 玩家未购买，
// 整包覆盖当前配置（与相邻 combatScrolls / guildBuffs 的「缺失即保留」并不矛盾——
// 那是「字段缺失」，这里是「显式携带 0」）。语义自洽，却是破坏性的：角色未购买任何升级时
// 导入会把用户手工填入的多选框等级静默清零（用例「resets labyrinth upgrades to empty…」
// 已锚定该覆盖），而导入反馈此前只报格式与官方估值计数，用户无从察觉。
// 因此把「覆盖前 → 覆盖后」的差异以数据形式随导入结果回传（labyrinthUpgradesImport），
// 文案由各反馈面自行本地化：UI 侧 HomeImportExportModal，桥接侧
// scripts/mwi-main-site-import.user.js 状态栏。判定单点在本函数——反馈面禁止各自
// 重算 characterInfo（重复口径迟早与导入门口径分叉）。
//
// 返回值：null = 载荷未携带等级（保留现有配置，无需提示）；
// 其余字段含义——levelCount/previousLevelCount 为覆盖后/覆盖前的有效项数，
// changed 为「与覆盖前是否不同」（相等则反馈面保持沉默，避免每次导入刷同一行噪音），
// cleared 为「原有手动配置被清零」（破坏性最强的一类覆盖，反馈面单独措辞）。
function describeLabyrinthUpgradesImport(importedUpgrades, existingSimulationSettings) {
  if (importedUpgrades === undefined) {
    return null;
  }

  const previous = normalizeLabyrinthShopUpgrades(existingSimulationSettings?.labyrinthUpgrades);
  const previousKeys = Object.keys(previous);
  const importedKeys = Object.keys(importedUpgrades);
  const previousLevelCount = previousKeys.length;
  const levelCount = importedKeys.length;
  // 两侧都只含目录内的 5 个战斗向键 ⇒ 键数相同 + previous 每个键值都相等即两映射相等，
  // 无需比较 imported 侧的键集。
  const changed = !(
    previousLevelCount === levelCount && previousKeys.every((key) => previous[key] === importedUpgrades[key])
  );

  return {
    levelCount,
    previousLevelCount,
    changed,
    cleared: previousLevelCount > 0 && levelCount === 0,
  };
}

function importMainSiteCurrentCharacter(parsed, existingPlayer, existingSimulationSettings) {
  const selected = selectShareableCombatSnapshot(parsed);
  // Reuse atomic loadout parsing, while keeping the raw self-character metadata
  // path (including labyrinth upgrades and the learned ability table) intact.
  const combatPlayer =
    selected.source !== parsed
      ? importShareableProfile(
          { profile: { ...parsed, sharableCharacter: parsed.character } },
          existingPlayer,
          existingSimulationSettings,
        ).player
      : null;
  if (!combatPlayer) requireCompleteCombatSnapshot(parsed, 'current-character', true);
  const inventory = parsed.characterItems && typeof parsed.characterItems === 'object' ? {} : null;
  const worn = [];
  const gear = readCharacterGear(parsed, inventory, worn);
  const fallbackPlayer = deepClone(existingPlayer || createEmptyPlayerConfig(1));
  const rawPlayer = {
    id: String(fallbackPlayer.id || '1'),
    name: String(parsed?.character?.name || fallbackPlayer.name || `Player ${fallbackPlayer.id}`),
    levels: Object.fromEntries(LEVEL_KEYS.map((key) => [key, 1])),
    skillExperience: createEmptySkillExperienceMap(),
    equipment: combatPlayer?.equipment ?? gear.equipped,
    talismans: combatPlayer?.talismans ?? readSlottedTalismans(parsed),
    food: combatPlayer?.food ?? extractCurrentCharacterConsumableHrids(parsed?.actionTypeFoodSlotsMap),
    drinks: combatPlayer?.drinks ?? extractCurrentCharacterConsumableHrids(parsed?.actionTypeDrinkSlotsMap),
    craftingTeaSlots: sanitizeCraftingTeaSlots(parsed?.actionTypeDrinkSlotsMap),
    abilities: combatPlayer?.abilities ?? extractCurrentCharacterAbilities(parsed),
    // 全量已学技能等级：主站载荷除当前装备槽外可能携带全量映射（含「已学但未装备」
    // 的技能等级），宽容提取并入权威表，切换配装按 hrid 查表不再回落 1 级。
    abilityLevels: extractShareableAbilityLevels(parsed),
  };

  for (const skill of Array.isArray(parsed?.characterSkills) ? parsed.characterSkills : []) {
    const levelKey = mapShareableSkillHridToLevelKey(skill?.skillHrid);
    if (!levelKey) {
      continue;
    }

    rawPlayer.levels[levelKey] = Math.max(1, Math.floor(toFiniteNumber(skill?.level, 1)));
    rawPlayer.skillExperience[levelKey] = normalizeSkillExperience(skill?.experience);
  }

  rawPlayer.triggerMap = combatPlayer?.triggerMap ?? extractShareableTriggerMap([parsed], {});

  // 配装快照：单人快照路径经白名单携带 characterLoadoutMap（官方 init_character_data
  // 内嵌该字段）。旧版脚本载荷缺失该字段时保留现有配置。
  if (Object.prototype.hasOwnProperty.call(parsed || {}, 'characterLoadoutMap')) {
    rawPlayer.loadouts = combatPlayer?.loadouts ?? extractShareableLoadouts(parsed.characterLoadoutMap, parsed, gear);
  }

  const houseRooms = extractShareableHouseRooms(parsed, fallbackPlayer);
  if (houseRooms !== undefined) {
    rawPlayer.houseRooms = houseRooms;
  }

  const achievements = extractShareableAchievements(parsed);
  if (achievements !== undefined) {
    rawPlayer.achievements = achievements;
  }

  const guildBuffs = extractEffectiveGuildBuffLevels(parsed);
  if (guildBuffs !== undefined) {
    rawPlayer.guildBuffs = guildBuffs;
  }

  // 主站导入只回填迷宫商店升级等级，不强制切换模拟模式（extractShareableSimulationSettings
  // 保持 zone 语义不动；与 combatScrolls 的 preserve 策略同语义）：旧版脚本载荷无
  // characterInfo 时保留现有 labyrinthUpgrades 不覆盖。
  // 携带时则是整包权威覆盖（可能是「主站未购买」= 全 0 → 空映射），故同时算出
  // labyrinthUpgradesImport 差异摘要随结果回传，让反馈面在导入瞬间把覆盖/清零说清楚
  //（见 describeLabyrinthUpgradesImport）。
  const simulationSettings = extractShareableSimulationSettings(parsed, existingSimulationSettings);
  const labyrinthUpgrades = extractMainSiteLabyrinthUpgrades(parsed?.characterInfo);
  const labyrinthUpgradesImport = describeLabyrinthUpgradesImport(labyrinthUpgrades, existingSimulationSettings);
  if (labyrinthUpgrades !== undefined) {
    simulationSettings.labyrinthUpgrades = labyrinthUpgrades;
  }

  return {
    player: sanitizePlayerConfig(rawPlayer, fallbackPlayer, {
      preserveMissingGuildBuffs: true,
      preserveMissingCombatScrolls: true,
      explicitAbilityLevels: extractExplicitAbilityLevels(
        combatPlayer?.abilities ?? parsed?.combatUnit?.combatAbilities,
      ),
    }),
    simulationSettings,
    detectedFormat: 'main-site-current-character',
    ironcowSource: {
      owner: String(parsed.character?.id || ''),
      inventory,
      ...readIroncowSkills(parsed, worn),
    },
    combatConfigSource: combatPlayer ? selected.label : 'current-character',
    labyrinthUpgradesImport,
  };
}

export function exportGroupConfig(players, simulationSettings) {
  const playerList = Array.isArray(players) ? players : [];

  return JSON.stringify(
    {
      version: 2,
      format: 'mwi-vue-group',
      simulationSettings: deepClone(simulationSettings || {}),
      players: playerList.map((player) => buildExportPlayer(player)),
    },
    null,
    2,
  );
}

export function exportSoloConfig(player, simulationSettings) {
  const payload = {
    version: 2,
    format: 'mwi-vue-solo',
    simulationSettings: deepClone(simulationSettings || {}),
    player: buildExportPlayer(player),
  };

  return JSON.stringify(payload, null, 2);
}

function parseJsonText(text) {
  const raw = String(text || '').trim();
  if (!raw) {
    throw new Error('Input is empty.');
  }

  return JSON.parse(raw);
}

// 主站导入载荷顶层可携带官方估算市场价值快照（marketItemValues），
// 供 store 应用到 pricing 状态（资产分取价链第 ① 级）。缺失时返回 null。
function extractPayloadMarketItemValues(parsed) {
  const raw = parsed && typeof parsed === 'object' ? parsed.marketItemValues : null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length === 0) {
    return null;
  }
  return raw;
}

// 主站脚本在载荷顶层挂估值来源标记 marketEstimateSource（'official' / 'synthetic'，
// 见 scripts/mwi-main-site-import.user.js N5）：官方估算整体为空、回落合成中价时标
// 'synthetic'，tooltip / 明细 / 导入反馈据此区分「官方估算 / 合成中价」。白名单外
// （旧载荷 / 复制粘贴载荷无该字段 / 非法值）返回 null，app 侧按现状显示官方估算
// （向后兼容，不劣化）。
function extractPayloadMarketEstimateSource(parsed) {
  const raw = parsed && typeof parsed === 'object' ? parsed.marketEstimateSource : '';
  const value = String(raw || '')
    .trim()
    .toLowerCase();
  return value === 'official' || value === 'synthetic' ? value : null;
}

// #18（2026-08-31）：混合载荷的逐件来源真值——主站脚本在「载荷级标记为 official
// 但 merged 混有合成独有物品」时附 syntheticItemHrids（仅含数值完全来自合成中价的
// 物品 hrid，见 scripts/mwi-main-site-import.user.js）。缺失 / 非数组 / 元素非
// 字符串返回 null，app 侧落全量 official 兼容分支（旧载荷 / 复制粘贴载荷向后兼容，
// 不劣化）。
function extractPayloadSyntheticItemHrids(parsed) {
  const raw = parsed && typeof parsed === 'object' ? parsed.syntheticItemHrids : null;
  if (!Array.isArray(raw)) {
    return null;
  }
  const cleaned = raw.filter((itemHrid) => typeof itemHrid === 'string' && itemHrid.trim().length > 0);
  return cleaned.length > 0 ? cleaned : null;
}

// 【一般-5】（2026-09-02）：混合载荷的等级级来源真值——主站脚本在「载荷级标记为
// official 且存在混合物品（官方估算仅覆盖部分等级）」时附 syntheticLevelKeys
//（{ [itemHrid]: [levelKey, ...] }，仅含该物品由合成中价补齐的等级键，见
// scripts/mwi-main-site-import.user.js collectSyntheticLevelKeys）。缺失 / 非对象 /
// 值非数组返回 null（视为无清单，app 侧维持物品级标注，向后兼容不劣化）；清单存在
// 但合法条目为空返回 {}（明确「本载荷无等级级合成补齐」，配合 store 侧对覆盖 hrid
// 的陈旧等级覆盖清理）。与 syntheticItemHrids 并列提取，六个导入分支同构透传。
function extractPayloadSyntheticLevelKeys(parsed) {
  const raw = parsed && typeof parsed === 'object' ? parsed.syntheticLevelKeys : null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const sanitized = {};
  for (const [rawHrid, rawLevels] of Object.entries(raw)) {
    const itemHrid = String(rawHrid || '').trim();
    if (!itemHrid || !Array.isArray(rawLevels)) {
      continue;
    }
    const levelKeys = rawLevels.map((level) => String(level ?? '').trim()).filter((level) => level.length > 0);
    if (levelKeys.length > 0) {
      sanitized[itemHrid] = levelKeys;
    }
  }
  return sanitized;
}

function normalizeActionValueToHrid(value) {
  const source = String(value || '').trim();
  if (!source) {
    return '';
  }
  if (source.startsWith('/actions/')) {
    return source;
  }

  const normalized = source.toLowerCase();
  for (const action of Object.values(actionDetailIndex || {})) {
    const actionName = String(action?.name || '')
      .trim()
      .toLowerCase();
    if (actionName && actionName === normalized) {
      return String(action?.hrid || source);
    }
  }
  return source;
}

function normalizeMonsterValueToHrid(value) {
  const source = String(value || '').trim();
  if (!source) {
    return '';
  }
  if (source.startsWith('/monsters/')) {
    return source;
  }

  const normalized = source.toLowerCase();
  for (const monster of Object.values(monsterDetailIndex || {})) {
    const monsterName = String(monster?.name || '')
      .trim()
      .toLowerCase();
    if (monsterName && monsterName === normalized) {
      return String(monster?.hrid || source);
    }
  }
  return source;
}

function normalizeImportedSimulationSettings(raw, existingSettings) {
  const baseline = deepClone(existingSettings || {});
  const source = raw && typeof raw === 'object' ? raw : {};

  const hasLegacyKeys = ['zone', 'dungeon', 'difficulty', 'simulationTime', 'labyrinth', 'roomLevel'].some(
    (key) => key in source,
  );

  if (hasLegacyKeys) {
    const hasZoneKey = Object.prototype.hasOwnProperty.call(source, 'zone');
    const hasDungeonKey = Object.prototype.hasOwnProperty.call(source, 'dungeon');
    const hasLabyrinthKey = Object.prototype.hasOwnProperty.call(source, 'labyrinth');

    const zoneHrid = hasZoneKey ? normalizeActionValueToHrid(source.zone) : String(baseline.zoneHrid || '');
    const dungeonHrid = hasDungeonKey ? normalizeActionValueToHrid(source.dungeon) : String(baseline.dungeonHrid || '');
    const labyrinthHrid = hasLabyrinthKey
      ? normalizeMonsterValueToHrid(source.labyrinth)
      : String(baseline.labyrinthHrid || '');

    baseline.zoneHrid = zoneHrid;
    baseline.dungeonHrid = dungeonHrid;
    baseline.difficultyTier = Math.max(0, Math.floor(toFiniteNumber(source.difficulty, baseline.difficultyTier || 0)));
    baseline.simulationTimeHours = Math.max(
      1,
      Math.floor(toFiniteNumber(source.simulationTime, baseline.simulationTimeHours || 24)),
    );
    baseline.labyrinthHrid = labyrinthHrid;
    baseline.roomLevel = Math.max(
      LABYRINTH_ROOM_LEVEL_MIN,
      Math.floor(toFiniteNumber(source.roomLevel, baseline.roomLevel || LABYRINTH_ROOM_LEVEL_DEFAULT)),
    );

    if (dungeonHrid) {
      baseline.mode = 'zone';
      baseline.useDungeon = true;
    } else if (zoneHrid) {
      baseline.mode = 'zone';
      baseline.useDungeon = false;
    } else if (labyrinthHrid) {
      baseline.mode = 'labyrinth';
      baseline.useDungeon = false;
    }

    baseline.runScope = 'single';
    return baseline;
  }

  if (source.simulationSettings && typeof source.simulationSettings === 'object') {
    return {
      ...baseline,
      ...deepClone(source.simulationSettings),
    };
  }

  return baseline;
}

export function importGroupConfig(text, existingPlayers, existingSimulationSettings) {
  const parsed = parseJsonText(text);
  const playersById = Object.fromEntries(
    (existingPlayers || []).map((player) => [String(player.id), deepClone(player)]),
  );

  if (parsed && parsed.version === 2 && Array.isArray(parsed.players)) {
    for (const importedPlayer of parsed.players) {
      const playerId = String(importedPlayer?.id || '');
      if (!playersById[playerId]) {
        continue;
      }
      playersById[playerId] = sanitizePlayerConfig(importedPlayer, playersById[playerId]);
    }

    return {
      players: Object.values(playersById),
      simulationSettings: normalizeImportedSimulationSettings(parsed, existingSimulationSettings),
      detectedFormat: 'modern-group',
      marketItemValues: extractPayloadMarketItemValues(parsed),
      marketEstimateSource: extractPayloadMarketEstimateSource(parsed),
      syntheticItemHrids: extractPayloadSyntheticItemHrids(parsed),
      syntheticLevelKeys: extractPayloadSyntheticLevelKeys(parsed),
    };
  }

  throw new Error('Unsupported group import format.');
}

export function importSoloConfig(text, existingPlayer, existingSimulationSettings) {
  const parsed = parseJsonText(text);
  const importError = parsed?._mwiImportError || parsed?.profile?._mwiImportError;
  if (importError) throw new Error(String(importError));

  if (isShareableProfilePayload(parsed)) {
    return {
      ...importShareableProfile(parsed, existingPlayer, existingSimulationSettings),
      marketItemValues: extractPayloadMarketItemValues(parsed),
      marketEstimateSource: extractPayloadMarketEstimateSource(parsed),
      syntheticItemHrids: extractPayloadSyntheticItemHrids(parsed),
      syntheticLevelKeys: extractPayloadSyntheticLevelKeys(parsed),
    };
  }

  if (isMainSiteCurrentCharacterPayload(parsed)) {
    return {
      ...importMainSiteCurrentCharacter(parsed, existingPlayer, existingSimulationSettings),
      marketItemValues: extractPayloadMarketItemValues(parsed),
      marketEstimateSource: extractPayloadMarketEstimateSource(parsed),
      syntheticItemHrids: extractPayloadSyntheticItemHrids(parsed),
      syntheticLevelKeys: extractPayloadSyntheticLevelKeys(parsed),
    };
  }

  if (parsed && parsed.version === 2 && parsed.player) {
    return {
      player: sanitizePlayerConfig(parsed.player, existingPlayer),
      simulationSettings: normalizeImportedSimulationSettings(parsed, existingSimulationSettings),
      detectedFormat: 'modern-solo',
      marketItemValues: extractPayloadMarketItemValues(parsed),
      marketEstimateSource: extractPayloadMarketEstimateSource(parsed),
      syntheticItemHrids: extractPayloadSyntheticItemHrids(parsed),
      syntheticLevelKeys: extractPayloadSyntheticLevelKeys(parsed),
    };
  }

  if (parsed && parsed.player) {
    return {
      // 旧版 solo 载荷早于战斗卷轴选择功能。因此缺失字段
      // 不能视为清除它的指令。
      player: applyLegacySoloToPlayer(parsed, existingPlayer, {
        preserveMissingCombatScrolls: true,
      }),
      simulationSettings: normalizeImportedSimulationSettings(parsed, existingSimulationSettings),
      detectedFormat: 'legacy-solo',
      marketItemValues: extractPayloadMarketItemValues(parsed),
      marketEstimateSource: extractPayloadMarketEstimateSource(parsed),
      syntheticItemHrids: extractPayloadSyntheticItemHrids(parsed),
      syntheticLevelKeys: extractPayloadSyntheticLevelKeys(parsed),
    };
  }

  if (parsed && typeof parsed === 'object' && parsed.levels && parsed.equipment) {
    return {
      player: sanitizePlayerConfig(parsed, existingPlayer),
      simulationSettings: normalizeImportedSimulationSettings(parsed, existingSimulationSettings),
      detectedFormat: 'modern-player-only',
      marketItemValues: extractPayloadMarketItemValues(parsed),
      marketEstimateSource: extractPayloadMarketEstimateSource(parsed),
      syntheticItemHrids: extractPayloadSyntheticItemHrids(parsed),
      syntheticLevelKeys: extractPayloadSyntheticLevelKeys(parsed),
    };
  }

  throw new Error('Unsupported solo import format.');
}
