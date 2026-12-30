import {
  drinkOptions,
  foodOptions,
  itemDetailIndex,
  equipmentOptionsBySlot,
  abilityBookInfoByAbilityHrid,
} from '../shared/gameDataIndex.js';
import {
  getDefaultIroncowItemProductionIndex,
  isIroncowFoodOrDrinkItem,
  IRONCOW_FOOD_CATEGORY_HRID,
} from './ironcowProductionCost.js';

let supplyItems;
// Import and manual entry must use the same set, including intermediate ingredients.
function productionInputs(roots) {
  const index = getDefaultIroncowItemProductionIndex();
  const items = new Set();
  function visit(key) {
    if (!key || items.has(key)) return;
    items.add(key);
    for (const recipe of index.recipesByItem.get(key) || [])
      for (const input of recipe.inputItems) visit(input.itemHrid);
  }
  for (const key of roots) visit(key);
  return items;
}

export function ironcowSupplyItems() {
  return (supplyItems ??= productionInputs([...foodOptions, ...drinkOptions].map((item) => item.hrid)));
}

export const gearSlots = new Map(
  Object.entries(equipmentOptionsBySlot).flatMap(([slot, options]) => options.map(({ hrid }) => [hrid, slot])),
);
let growthItems;
export function ironcowGrowthItems() {
  if (growthItems) return growthItems;
  const items = productionInputs([...ironcowSupplyItems(), ...gearSlots.keys()]);
  for (const book of Object.values(abilityBookInfoByAbilityHrid)) items.add(book.itemHrid);
  growthItems = items;
  return items;
}

export function initialStock(profile) {
  const stock = { ...profile.inventory };
  for (const entry of profile.supplies) stock[entry.itemHrid] = Number(entry.stock) || 0;
  return stock;
}

export function ironcowEndurance(row) {
  const items = [];
  let incomplete = false;
  for (const [i, member] of row.members.entries()) {
    for (const [key, needed] of Object.entries(member.supply.consumed)) {
      const count = member.supply.opening[key];
      const rate = row.sample.members[i].used[key] / row.sample.hours;
      if (count == null) incomplete = true;
      items.push({
        id: member.id,
        key,
        rate,
        count,
        needed,
        hours: count == null ? null : count / rate,
        shortage: Math.max(0, needed - (count ?? 0)),
      });
    }
  }
  const hours = incomplete || !items.length ? null : Math.min(...items.map((item) => item.hours));
  return { items, hours, bottlenecks: hours == null ? [] : items.filter((item) => item.hours === hours) };
}

// A single ledger per player. Returning a batch surplus immediately lets every branch use
// it, including another consumable that needs the same precursor or raw material.
export function planIroncowSupply(
  used,
  drops,
  profile,
  stock = initialStock(profile),
  index = profile.productionIndex ?? getDefaultIroncowItemProductionIndex(),
  catalog = itemDetailIndex,
  elapsed = 0,
) {
  if (index.lasting && elapsed * 3600 >= index.windowSeconds)
    return planIroncowSupply(used, drops, profile, stock, index.lasting, catalog, elapsed);
  const batch = profile.batch;
  const overrides = new Map(
    profile.supplies.filter((x) => !profile.growth && x.seconds > 0).map((x) => [x.itemHrid, x]),
  );
  const excluded = new Set(profile.forbidden);
  const stack = new Set();
  const ledger = {
    remaining: batch ? { ...stock } : {},
    actions: {},
    external: {},
    teas: {},
    unknown: new Set(),
    locked: new Set(),
    forbidden: new Set(),
    precursorSeconds: 0,
  };

  // Trial branches own their read/write ledger. Only the chosen branch may
  // consume ingredients, credit batch surplus or incur tea and upstream costs.
  function copy(state) {
    return {
      ...state,
      remaining: { ...state.remaining },
      actions: { ...state.actions },
      external: { ...state.external },
      teas: { ...state.teas },
      unknown: new Set(state.unknown),
      locked: new Set(state.locked),
      forbidden: new Set(state.forbidden),
    };
  }
  function shortage(state) {
    return Object.entries(state.external).reduce(
      (sum, [item, count]) => sum + Math.max(0, count - (batch ? 0 : drops[item] || 0)),
      0,
    );
  }
  function make(state, key, amount, root = false, recipes = index) {
    if (!(amount > 0)) return 0;
    if (excluded.has(key)) state.forbidden.add(key);
    if (batch) {
      const taken = Math.min(state.remaining[key] || 0, amount);
      state.remaining[key] = (state.remaining[key] || 0) - taken;
      amount -= taken;
      if (amount < 1e-9) return 0;
    }
    const override = overrides.get(key);
    const choices = recipes.recipesByItem.get(key) || [];
    if (stack.has(key) || (!choices.length && !override && root)) {
      state.unknown.add(key);
      return 0;
    }
    const available = override?.inclusive || !choices.length ? [null] : choices.filter((r) => override || !r.locked);
    // Only a growth goal can wait for combat loot. The current fight's supplies
    // must still be available before departure.
    if ((!choices.length && !override) || (!available.length && profile.canDrop?.(key))) {
      state.external[key] = (state.external[key] || 0) + amount;
      return 0;
    }
    if (!available.length) {
      state.locked.add(key);
      state.unknown.add(key);
      return 0;
    }
    stack.add(key);
    let best;
    for (const recipe of available) {
      const trial = available.length > 1 ? copy(state) : state;
      const output = recipe?.outputCount ?? 1;
      const batches = batch ? Math.ceil(amount / output - 1e-10) : amount / output;
      const own = batches * (override ? Number(override.seconds) * output : recipe.baseSeconds);
      const row = trial.actions[key];
      trial.actions[key] = {
        count: (row?.count || 0) + batches * output,
        seconds: (row?.seconds || 0) + own,
        source: override ? 'manualTime' : recipe.personal ? 'personalTime' : 'baseTime',
        action: recipe?.actionHrid,
      };
      if (!override)
        for (const tea of recipe.teas || []) trial.teas[tea.key] = (trial.teas[tea.key] || 0) + own / tea.seconds;
      let seconds = own;
      for (const input of recipe?.inputItems || []) {
        if (!input?.itemHrid || !(input.count > 0)) continue;
        const upstream = make(trial, input.itemHrid, batches * input.count, false, recipes);
        if (root && input.itemHrid === recipe.upgradeItemHrid) trial.precursorSeconds += upstream;
        seconds += upstream;
      }
      if (batch) trial.remaining[key] += Math.max(0, batches * output - amount);
      if (available.length === 1) {
        stack.delete(key);
        return seconds;
      }
      const failures = trial.unknown.size + trial.forbidden.size;
      const missing = shortage(trial);
      if (
        !best ||
        failures < best.failures ||
        (failures === best.failures && (missing < best.missing || (missing === best.missing && seconds < best.seconds)))
      ) {
        best = { trial, seconds, failures, missing };
      }
    }
    stack.delete(key);
    Object.assign(state, best.trial);
    return best.seconds;
  }
  let foodSeconds = 0,
    drinkSeconds = 0;
  const consumed = {};
  const opening = {};
  for (const [key, count] of Object.entries(used)) {
    if ((!profile.crafting && !isIroncowFoodOrDrinkItem(key, catalog)) || !(count > 0)) continue;
    if (batch) opening[key] = stock[key] ?? (profile.inventory ? 0 : null);
    consumed[key] = batch ? Math.max(1, Math.ceil(count - 1e-9)) : count;
    const seconds = make(ledger, key, consumed[key], !profile.crafting);
    if (profile.crafting || catalog[key].categoryHrid === IRONCOW_FOOD_CATEGORY_HRID) foodSeconds += seconds;
    else drinkSeconds += seconds;
  }
  const teas = {};
  for (const [key, count] of Object.entries(ledger.teas)) {
    teas[key] = batch ? Math.ceil(count - 1e-10) : count;
    drinkSeconds += make(ledger, key, teas[key], true, index.withoutTea);
  }
  if (index.lasting && elapsed * 3600 + foodSeconds + drinkSeconds > index.windowSeconds)
    return planIroncowSupply(used, drops, profile, stock, index.lasting, catalog, elapsed);
  const { locked, forbidden, remaining, external, actions, unknown, precursorSeconds } = ledger;
  const missing = {};
  // A batch must be ready before combat. Its loot belongs to the next leg.
  const credited = {};
  for (const [key, count] of Object.entries(external)) {
    const loot = batch ? 0 : drops[key] || 0;
    credited[key] = Math.min(count, loot);
    if (count - credited[key] > 1e-9) missing[key] = count - credited[key];
  }
  if (batch) {
    for (const [key, amount] of Object.entries(drops)) {
      if (
        profile.growth
          ? ironcowGrowthItems().has(key)
          : !catalog[key]?.abilityBookAbilityHrid && (!index.recipesByItem.has(key) || ironcowSupplyItems().has(key))
      )
        remaining[key] = (remaining[key] || 0) + amount;
    }
  }
  return {
    remaining,
    opening,
    locked: [...locked],
    forbidden: [...forbidden],
    teas,
    temporary: Boolean(index.lasting && Object.values(actions).some((a) => a.source === 'personalTime')),
    consumed,
    actions,
    missing,
    credited,
    unknown: [...unknown],
    foodSeconds,
    drinkSeconds,
    precursorSeconds,
    hours: (foodSeconds + drinkSeconds) / 3600,
  };
}
