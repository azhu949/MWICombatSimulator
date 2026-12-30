// 铁牛模式：自给自足生产工时（递归全链）。
//
// 口径（2026-11-25 与用户确认）：
// - 铁牛角色不能使用玩家市场，战斗消耗的食物 / 饮料只能自己生产，
//   因此「获得物品的效率」= 掉落收益 ÷（战斗时长 + 生产这些消耗品的时长）；
// - 生产工时递归到最底层原料：成品动作自身工时 + 前级成品与全部普通原料的递归工时；
// - 单件工时 = 动作标准工时 ÷ 该动作对目标物品的期望产出数量：
//   · production 动作（烹饪 / 冲泡 / 加工 / 制作等）取 outputItems 的固定 count；
//   · gathering 动作（采集 / 挤奶 / 伐木等）主产物在 dropTable，
//     期望产出 = dropRate × (minCount + maxCount) / 2；
// - 动作标准工时取 baseTimeCost（纳秒），是不含玩家属性加成的基准工时，
//   保证候选之间可比（玩家自身生产速度差异不在第一期口径内）；
// - 同一物品存在多条配方时取「单位工时最小」的路径（自给自足最优解）；
// - 原料链中出现「没有任何生产动作」的物品（宝石、精华、茶叶等只能打怪 / 稀有
//   掉落获得的战利品）时，按 0 工时计入，并把它们收集到 unresolved 集合里：
//   这些物品本身是战斗副产物，若再折算生产工时会与被评估的战斗时长形成循环；
// - 配方环属于脏数据，整条路径作废（返回 null），不按 0 兜底。

import actionDetailMap from '../combatsimulator/data/actionDetailMap.json';

const NANOSECONDS_PER_SECOND = 1e9;

export const IRONCOW_FOOD_CATEGORY_HRID = '/item_categories/food';
export const IRONCOW_DRINK_CATEGORY_HRID = '/item_categories/drink';

function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function pushRecipe(recipesByItem, itemHrid, recipe) {
  const existing = recipesByItem.get(itemHrid);
  if (existing) {
    existing.push(recipe);
    return;
  }
  recipesByItem.set(itemHrid, [recipe]);
}

// 建立「物品 → 可产出它的动作」索引。每次扫描只建一次，之后递归走缓存。
export function buildIroncowItemProductionIndex(actionMap = actionDetailMap) {
  const recipesByItem = new Map();
  const actionEntries = Object.values(actionMap || {});

  for (const action of actionEntries) {
    if (!action || typeof action !== 'object') {
      continue;
    }
    const baseSeconds = toFiniteNumber(action.baseTimeCost, 0) / NANOSECONDS_PER_SECOND;
    if (!(baseSeconds > 0)) {
      continue;
    }

    const outputItems = Array.isArray(action.outputItems) ? action.outputItems : [];
    const inputs = Array.isArray(action.inputItems) ? action.inputItems : [];
    const upgradeItemHrid = String(action.upgradeItemHrid || '').trim();
    const inputItems =
      upgradeItemHrid && !inputs.some((item) => item?.itemHrid === upgradeItemHrid)
        ? [...inputs, { itemHrid: upgradeItemHrid, count: 1 }]
        : inputs;
    for (const output of outputItems) {
      const itemHrid = String(output?.itemHrid || '').trim();
      const outputCount = toFiniteNumber(output?.count, 0);
      if (!itemHrid || !(outputCount > 0)) {
        continue;
      }
      pushRecipe(recipesByItem, itemHrid, {
        actionHrid: String(action.hrid || ''),
        baseSeconds,
        outputCount,
        inputItems,
        upgradeItemHrid,
        source: 'production',
      });
    }

    const dropTable = Array.isArray(action.dropTable) ? action.dropTable : [];
    for (const drop of dropTable) {
      const itemHrid = String(drop?.itemHrid || '').trim();
      if (!itemHrid) {
        continue;
      }
      const dropRate = toFiniteNumber(drop?.dropRate, 0);
      const minCount = toFiniteNumber(drop?.minCount, 0);
      const maxCount = toFiniteNumber(drop?.maxCount, minCount);
      const expectedCount = dropRate * ((minCount + maxCount) / 2);
      if (!(expectedCount > 0)) {
        continue;
      }
      pushRecipe(recipesByItem, itemHrid, {
        actionHrid: String(action.hrid || ''),
        baseSeconds,
        outputCount: expectedCount,
        inputItems: [],
        source: 'gathering',
      });
    }
  }

  return {
    recipesByItem,
    cache: new Map(),
    bestRecipes: new Map(),
    // 每个物品「最优配方子树内的 0 工时战利品原料」缓存：与 cache 同 key 同步写入，
    // 缓存命中时调用方仍能取回该子树原料（见 resolveIroncowItemProductionSeconds）。
    lootInputsByItem: new Map(),
    // 仅作诊断的全局集合：提示用的原料列表改为每次调用局部收集（见
    // computeIroncowConsumableProduction），不再从这里读取。
    unresolvedItemHrids: new Set(),
  };
}

let defaultProductionIndex = null;

export function getDefaultIroncowItemProductionIndex() {
  if (!defaultProductionIndex) {
    defaultProductionIndex = buildIroncowItemProductionIndex();
  }
  return defaultProductionIndex;
}

// 无生产动作的战利品原料集合为空哨兵：避免为每个无配方物品单独 new 一个空 Set。
const EMPTY_LOOT_INPUT_HRIDS = new Set();

// 单件物品的自给自足工时（秒）。返回 null 表示无法自给。
// stack 用于防御配方环（正常数据不会出现，但脏数据 / 未来配方改动不应死循环）。
// lootSink 非空时，把该物品「最终采信配方」子树内按 0 工时计的战利品原料合并进去
// （缓存命中同样合并，避免只有首次解析才能收集）。
export function resolveIroncowItemProductionSeconds(index, itemHrid, stack = new Set(), lootSink = null) {
  const key = String(itemHrid || '').trim();
  if (!key) {
    return null;
  }
  if (index.cache.has(key)) {
    const cachedSeconds = index.cache.get(key);
    if (lootSink) {
      for (const hrid of index.lootInputsByItem?.get(key) || []) {
        lootSink.add(hrid);
      }
    }
    return cachedSeconds;
  }
  if (stack.has(key)) {
    return null;
  }

  const recipes = index.recipesByItem.get(key);
  if (!recipes || recipes.length === 0) {
    index.cache.set(key, null);
    index.lootInputsByItem?.set(key, EMPTY_LOOT_INPUT_HRIDS);
    return null;
  }

  stack.add(key);
  let bestSeconds = null;
  let bestLootInputHrids = EMPTY_LOOT_INPUT_HRIDS;
  for (const recipe of recipes) {
    let totalSeconds = recipe.baseSeconds;
    let feasible = true;
    // 本条配方子树内的战利品原料：只有最终采信（单位工时最小）的配方才会写入缓存，
    // 落选/不可行配方链上的原料不会混入提示。
    const recipeLootInputHrids = new Set();
    for (const input of recipe.inputItems) {
      const inputHrid = String(input?.itemHrid || '').trim();
      const inputCount = toFiniteNumber(input?.count, 0);
      if (!inputHrid || !(inputCount > 0)) {
        continue;
      }
      const inputRecipes = index.recipesByItem.get(inputHrid);
      if (!inputRecipes || inputRecipes.length === 0) {
        // 战利品原料（宝石 / 精华 / 茶叶等）：没有任何生产动作，按 0 工时计入
        // 并记录，不阻断整条配方——它们的获取时间已包含在战斗时长里。
        recipeLootInputHrids.add(inputHrid);
        index.unresolvedItemHrids?.add(inputHrid);
        continue;
      }
      const inputSeconds = resolveIroncowItemProductionSeconds(index, inputHrid, stack, recipeLootInputHrids);
      if (inputSeconds == null) {
        feasible = false;
        break;
      }
      totalSeconds += inputSeconds * inputCount;
    }
    if (!feasible) {
      continue;
    }
    const unitSeconds = totalSeconds / recipe.outputCount;
    if (!Number.isFinite(unitSeconds) || unitSeconds <= 0) {
      continue;
    }
    if (bestSeconds == null || unitSeconds < bestSeconds) {
      bestSeconds = unitSeconds;
      index.bestRecipes?.set(key, recipe);
      bestLootInputHrids = recipeLootInputHrids;
    }
  }
  stack.delete(key);

  // 递归子树可能只因祖先正在解析才无解，不应污染独立请求的缓存。
  if (bestSeconds == null && stack.size) return null;
  index.cache.set(key, bestSeconds);
  index.lootInputsByItem?.set(key, bestSeconds == null ? EMPTY_LOOT_INPUT_HRIDS : bestLootInputHrids);
  if (lootSink && bestSeconds != null) {
    for (const hrid of bestLootInputHrids) {
      lootSink.add(hrid);
    }
  }
  return bestSeconds;
}

export function resolveIroncowItemCategory(itemHrid, itemDetailIndex = {}) {
  return String(itemDetailIndex?.[itemHrid]?.categoryHrid || '').trim();
}

export function isIroncowFoodOrDrinkItem(itemHrid, itemDetailIndex = {}) {
  const category = resolveIroncowItemCategory(itemHrid, itemDetailIndex);
  return category === IRONCOW_FOOD_CATEGORY_HRID || category === IRONCOW_DRINK_CATEGORY_HRID;
}

// 把一次模拟的消耗品（consumablesUsed 单玩家表）折算成生产工时。
// 只统计食物与饮料；其余消耗品（卷轴等）不计入工时。
// 无法自给的物品单独收集，调用方负责提示（不能静默按 0 工时处理）。
export function computeIroncowConsumableProduction(index, consumablesUsed = {}, itemDetailIndex = {}) {
  let totalSeconds = 0;
  let foodSeconds = 0;
  let drinkSeconds = 0;
  const byItem = {};
  const unproducibleItemHrids = [];
  // 本轮消耗品子树内按 0 工时计的战利品原料：每次调用重建，只反映本次入参的
  // 食物/饮料链，避免历史候选/地图累计把提示数量越滚越大（也避免大 Set 复制进每一行）。
  const unresolvedItemHrids = new Set();

  for (const [itemHrid, rawCount] of Object.entries(consumablesUsed || {})) {
    const count = toFiniteNumber(rawCount, 0);
    if (!(count > 0)) {
      continue;
    }
    const category = resolveIroncowItemCategory(itemHrid, itemDetailIndex);
    if (category !== IRONCOW_FOOD_CATEGORY_HRID && category !== IRONCOW_DRINK_CATEGORY_HRID) {
      continue;
    }

    const secondsPerItem = resolveIroncowItemProductionSeconds(index, itemHrid, new Set(), unresolvedItemHrids);
    if (secondsPerItem == null) {
      unproducibleItemHrids.push(itemHrid);
      continue;
    }

    const seconds = secondsPerItem * count;
    byItem[itemHrid] = { count, secondsPerItem, seconds, category };
    totalSeconds += seconds;
    if (category === IRONCOW_FOOD_CATEGORY_HRID) {
      foodSeconds += seconds;
    } else {
      drinkSeconds += seconds;
    }
  }

  return {
    totalSeconds,
    foodSeconds,
    drinkSeconds,
    byItem,
    unproducibleItemHrids,
    // 原料链里按 0 工时处理的战利品物品：只含本轮消耗品采信配方链上的物品，
    // 仅用于 UI 标注「部分原料未计入工时」，不参与数值计算。排序保证输出稳定。
    unresolvedItemHrids: Array.from(unresolvedItemHrids).sort(),
  };
}
