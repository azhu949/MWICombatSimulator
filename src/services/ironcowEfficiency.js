// 铁牛模式：获得物品的效率。
//
// 定义（2026-11-25 与用户确认）：
//   efficiencyPerHour = 加权掉落量/h ÷ (1 + 生产工时/h)
// 其中：
// - 加权掉落量 = Σ（目标物品掉落量/h × 该物品权重），权重由用户自行调节；
// - 生产工时 = 战斗每小时消耗的食物 + 饮料，用「自给自足递归全链工时」
//   （见 ironcowProductionCost.js）折算成小时，战斗时长本身按 1 小时计。
// 因此效率的物理含义是：把「打怪 + 种田做饭」的全部时间算在一起，
// 平均每小时能产出多少件加权物品。
//
// 归一化口径：只统计 metric player 自己的掉落与消耗，与既有 advisor 掉落
// 指标保持同一主体（全队掉落 ≠ 全员消耗，混用会得出无意义的比值）。

import { itemDetailIndex } from '../shared/gameDataIndex.js';
import { buildNoRngDropCountMap } from './profitEstimator.js';
import { computeIroncowConsumableProduction, getDefaultIroncowItemProductionIndex } from './ironcowProductionCost.js';

export const IRONCOW_EFFICIENCY_METRIC_KEY = 'efficiencyPerHour';
export const IRONCOW_QUANTITY_METRIC_KEY = 'weightedDropsPerHour';
export const IRONCOW_PRODUCTION_SECONDS_METRIC_KEY = 'productionSecondsPerHour';

export const IRONCOW_DEFAULT_DROP_ITEM_WEIGHT = 1;
export const IRONCOW_DROP_ITEM_WEIGHT_MAX = 1000;
export const SECONDS_PER_HOUR = 3600;

function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeIroncowDropItemWeight(value) {
  const numeric = toFiniteNumber(value, IRONCOW_DEFAULT_DROP_ITEM_WEIGHT);
  if (!(numeric > 0)) {
    return IRONCOW_DEFAULT_DROP_ITEM_WEIGHT;
  }
  return Math.min(numeric, IRONCOW_DROP_ITEM_WEIGHT_MAX);
}

// 逐物品权重清洗：只为当前所选物品保留键，非法/缺失回退默认 1。
export function normalizeIroncowDropItemWeights(rawWeights, dropItemHrids = []) {
  const source = rawWeights != null && typeof rawWeights === 'object' && !Array.isArray(rawWeights) ? rawWeights : {};
  const result = {};
  const seen = new Set();
  for (const rawHrid of Array.isArray(dropItemHrids) ? dropItemHrids : []) {
    const itemHrid = String(rawHrid || '').trim();
    if (!itemHrid || seen.has(itemHrid)) {
      continue;
    }
    seen.add(itemHrid);
    result[itemHrid] = normalizeIroncowDropItemWeight(source[itemHrid]);
  }
  return result;
}

// consumablesUsed 的键与 metric player hrid 的匹配：优先精确键，其次
// 单玩家表的唯一键兜底（与 profitEstimator.resolvePlayerFromSimResult 同口径的
// 保守子集；多玩家表且无精确键时返回空表，避免把别人的消耗算进来）。
function resolveConsumablesUsed(simResult, playerHrid) {
  const table = simResult?.consumablesUsed;
  if (!table || typeof table !== 'object') {
    return {};
  }
  if (table[playerHrid] != null && typeof table[playerHrid] === 'object') {
    return table[playerHrid];
  }
  const keys = Object.keys(table);
  if (keys.length === 1) {
    const only = table[keys[0]];
    return only && typeof only === 'object' ? only : {};
  }
  return {};
}

export function computeIroncowEfficiencyMetrics({
  simResult = null,
  playerHrid = '',
  hours = 0,
  dropItemHrids = [],
  dropItemWeights = {},
  productionIndex = getDefaultIroncowItemProductionIndex(),
  itemDetailMap = itemDetailIndex,
} = {}) {
  const safeHours = Math.max(1e-9, toFiniteNumber(hours, 0));
  const normalizedWeights = normalizeIroncowDropItemWeights(dropItemWeights, dropItemHrids);
  const targetHrids = Object.keys(normalizedWeights);
  // 非铁牛模式不消费效率指标（dropItemHrids 为空）：直接返回零值，避免每候选
  // 每轮额外遍历整张掉落表（buildNoRngDropCountMap）与消耗品表。
  if (targetHrids.length === 0) {
    return {
      dropRatesByItem: {},
      dropItemWeights: {},
      weightedDropsPerHour: 0,
      dropsPerHour: 0,
      productionSecondsPerHour: 0,
      foodProductionSecondsPerHour: 0,
      drinkProductionSecondsPerHour: 0,
      productionHoursPerCombatHour: 0,
      totalHoursPerCombatHour: 1,
      consumablesByItem: {},
      unproducibleConsumableHrids: [],
      unresolvedProductionInputHrids: [],
      efficiencyPerHour: 0,
    };
  }

  const dropCountMap = simResult ? buildNoRngDropCountMap(simResult, playerHrid) : new Map();

  const dropRatesByItem = {};
  let dropsPerHour = 0;
  let weightedDropsPerHour = 0;
  for (const itemHrid of Object.keys(normalizedWeights)) {
    const perHour = toFiniteNumber(dropCountMap.get(itemHrid), 0) / safeHours;
    dropRatesByItem[itemHrid] = perHour;
    dropsPerHour += perHour;
    weightedDropsPerHour += perHour * normalizedWeights[itemHrid];
  }

  const consumablesUsed = resolveConsumablesUsed(simResult, playerHrid);
  const production = computeIroncowConsumableProduction(productionIndex, consumablesUsed, itemDetailMap);
  const productionSecondsPerHour = production.totalSeconds / safeHours;
  const foodSecondsPerHour = production.foodSeconds / safeHours;
  const drinkSecondsPerHour = production.drinkSeconds / safeHours;
  const productionHoursPerCombatHour = productionSecondsPerHour / SECONDS_PER_HOUR;
  const totalHoursPerCombatHour = 1 + productionHoursPerCombatHour;
  const efficiencyPerHour = totalHoursPerCombatHour > 0 ? weightedDropsPerHour / totalHoursPerCombatHour : 0;

  return {
    dropRatesByItem,
    dropItemWeights: normalizedWeights,
    weightedDropsPerHour,
    dropsPerHour,
    productionSecondsPerHour,
    foodProductionSecondsPerHour: foodSecondsPerHour,
    drinkProductionSecondsPerHour: drinkSecondsPerHour,
    productionHoursPerCombatHour,
    totalHoursPerCombatHour,
    consumablesByItem: production.byItem,
    unproducibleConsumableHrids: production.unproducibleItemHrids,
    unresolvedProductionInputHrids: production.unresolvedItemHrids,
    efficiencyPerHour,
  };
}
