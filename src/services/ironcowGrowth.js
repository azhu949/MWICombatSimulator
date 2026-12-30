import itemDetailMap from '../combatsimulator/data/itemDetailMap.json';
import {
  abilityBookInfoByAbilityHrid as books,
  levelExperienceTable as table,
  LEVEL_KEYS,
} from '../shared/gameDataIndex.js';
import { gearSlots, initialStock, ironcowGrowthItems, planIroncowSupply } from './ironcowSupply.js';
import { knownAbilities } from './ironcowCandidates.js';
import { unmetIroncowRequirements } from './ironcowRequirements.js';
import { searchIroncow, ironcowZones } from './ironcowSearch.js';
import { advanceSkills, booksNeeded, consumeBooks, syncAbilities } from './ironcowBookPlanner.js';
import { evaluateIroncowLeg, evaluateIroncowSample, rankIroncowRows, rejectedIroncowLeg } from './ironcowMetrics.js';
import { deepClone } from './utils.js';

const epsilon = 1e-8;
export function validGrowthGoal(g, ids) {
  if (!g || !ids.includes(g.id) || !Number.isSafeInteger(g.goal) || g.goal < 1) return false;
  if (g.kind === 'gear') return gearSlots.has(g.key) && g.goal === 1;
  if (g.kind === 'material')
    return (
      ironcowGrowthItems().has(g.key) && !gearSlots.has(g.key) && !itemDetailMap[g.key]?.abilityBookDetail?.abilityHrid
    );
  if (g.goal >= table.length) return false;
  if (g.kind === 'learn') return Object.hasOwn(books, g.key);
  return g.kind === 'train' && LEVEL_KEYS.includes(g.key);
}

// Resolve the next milestone against one character's current ledger. A preview
// never commits partial crafting or spends loot from the upcoming combat.
function inspectGoal(g, state, config) {
  const player = state.party.find((p) => p.id === g.id);
  const stock = state.stocks[g.id];
  const profile = config.profiles[g.id];
  const { key, goal } = g;
  const needs = [];
  const result = { needs };
  function needLevel(skill, level) {
    if (!LEVEL_KEYS.includes(skill) || level >= table.length) {
      result.error = 'growthRequirement';
      return;
    }
    if (player.levels[skill] >= level) return;
    const current = Math.max(table[player.levels[skill]], player.skillExperience[skill] || 0);
    if (table[level] > current + epsilon) needs.push({ skill, amount: table[level] - current });
    else player.levels[skill] = level;
  }
  function checkRequirements(detail) {
    for (const req of unmetIroncowRequirements(player, detail, profile))
      needLevel(req.skillHrid.split('/').at(-1), req.level);
  }
  if (g.kind === 'train') {
    needLevel(key, goal);
    return result;
  }
  if (g.kind === 'learn') {
    const { itemHrid: item, xpPerBook } = books[key];
    const level = knownAbilities(player)[key] || 0;
    if (level >= goal) return result;
    if (profile.forbidden.includes(item)) return { needs, error: 'forbidden', blocked: [item] };
    if (!level) checkRequirements(itemDetailMap[item].abilityBookDetail);
    const entry = {
      id: g.id,
      ability: key,
      item,
      xpPerBook,
      goal,
      level,
      stock: stock[item] || 0,
      xp: state.bookXp[g.id][key] ?? table[level],
    };
    const amount = booksNeeded(entry) - entry.stock;
    if (amount > epsilon) needs.push({ item, amount });
    else {
      result.commit = () => {
        consumeBooks(entry, player, profile);
        stock[item] = entry.stock;
        state.bookXp[g.id][key] = entry.xp;
        syncAbilities([player], [entry]);
      };
    }
    return result;
  }
  const gear = g.kind === 'gear';
  const slot = gearSlots.get(key);
  if (gear) {
    if (player.equipment[slot]?.itemHrid === key) return result;
    const detail = itemDetailMap[key].equipmentDetail;
    if (
      (detail.type === '/equipment_types/two_hand' && player.equipment.off_hand?.itemHrid) ||
      (slot === 'off_hand' &&
        itemDetailMap[player.equipment.weapon?.itemHrid]?.equipmentDetail?.type === '/equipment_types/two_hand')
    )
      return { needs, error: 'handConflict' };
    checkRequirements(detail);
  } else if ((stock[key] || 0) + epsilon >= goal) return result;

  const craft = planIroncowSupply(
    { [key]: goal },
    {},
    { ...profile, crafting: true, canDrop: (item) => ironcowZones(config, [item]).length > 0 },
    stock,
    undefined,
    undefined,
    state.elapsed,
  );
  if (craft.forbidden.length) return { needs, error: 'forbidden', blocked: craft.forbidden };
  if (craft.unknown.length) {
    // Some items also drop directly. A locked gathering action doesn't exclude that route.
    if (ironcowZones(config, [key]).length) {
      needs.push({ item: key, amount: goal - (stock[key] || 0) });
      return result;
    }
    return { needs, error: 'growthLocked', blocked: craft.unknown };
  }
  for (const [item, amount] of Object.entries(craft.missing)) needs.push({ item, amount });
  if (!needs.length) {
    result.craft = craft;
    result.commit = () => {
      state.stocks[g.id] = craft.remaining;
      if (gear) {
        const old = player.equipment[slot];
        if (old?.itemHrid && !old.enhancementLevel)
          craft.remaining[old.itemHrid] = (craft.remaining[old.itemHrid] || 0) + 1;
        player.equipment[slot] = { itemHrid: key, enhancementLevel: 0 };
      } else craft.remaining[key] = (craft.remaining[key] || 0) + goal;
    };
  }
  return result;
}

async function findLeg(g, state, needs, config, context) {
  const items = needs.some((n) => n.skill) ? [] : needs.map((n) => n.item);
  const measure = (sample) => {
    const member = sample.members.find((m) => m.id === g.id);
    const rates = needs.map((n) => ((n.skill ? member.xp[n.skill] : member.drops[n.item]) || 0) / sample.hours);
    // Switch at the first dependency reached, then re-evaluate with the gained
    // levels, unused materials and any incidental progress on later goals.
    const horizon = Math.min(...needs.map((n, i) => (rates[i] > 0 ? n.amount / rates[i] : Infinity)));
    const row = evaluateIroncowLeg(sample, config, Number.isFinite(horizon) ? horizon : config.hours, state.stocks);
    const ending = row.members.find((m) => m.id === g.id).supply.remaining;
    const gains = needs.map((n, i) =>
      n.skill ? rates[i] * row.hours : (ending[n.item] || 0) - (state.stocks[g.id][n.item] || 0),
    );
    const progress = gains.reduce((sum, value, i) => sum + Math.min(1, value / needs[i].amount), 0);
    row.bookScore = progress / row.total;
    if (!Number.isFinite(horizon) || !(progress > 0)) row.reasons.push(items.length ? 'noDrops' : 'noXp');
    return row;
  };
  const scan = await searchIroncow(state.party, config, context, { items, measure });
  const ranked = rankIroncowRows(scan.verified, config);
  const leg = ranked.find((r) => !r.reasons.length);
  if (!leg) return rejectedIroncowLeg(scan, ranked);
  const baseline = scan.verified.find((r) => !r.changes.length && r.zone.id === leg.zone.id);
  return {
    leg,
    baseline:
      leg.changes.length && baseline ? evaluateIroncowSample(baseline.sample, config, leg.hours, state.stocks) : null,
  };
}

export async function planIroncowGrowth(players, config, context) {
  const state = { party: deepClone(players), elapsed: 0, stocks: {}, bookXp: {} };
  for (const p of state.party) {
    state.stocks[p.id] = initialStock(config.profiles[p.id]);
    state.bookXp[p.id] = {};
  }
  const steps = [];
  let completed = 0;
  const report = (error = '', details = {}) => ({
    steps,
    completed,
    error,
    elapsed: state.elapsed,
    ...details,
  });
  for (const g of config.growthGoals) {
    const stage = completed + 1;
    context.progress({ stage });
    let partial = false;
    for (;;) {
      context.ensureActive();
      const { needs, error, blocked, craft, commit } = inspectGoal(g, state, config);
      if (error) return report(error, { needs, blocked });
      if (!needs.length) {
        const hours = craft?.hours || 0;
        if (config.deadline && state.elapsed + hours > config.deadline)
          return report('deadline', { pendingHours: hours });
        commit?.();
        state.elapsed += hours;
        steps.push({ stage, craft, changed: Boolean(commit), elapsed: state.elapsed });
        completed++;
        break;
      }
      if (partial || (config.deadline && state.elapsed >= config.deadline)) return report('deadline', { needs });
      if (steps.length >= 128) return report('growthLimit', { needs });
      const choice = await findLeg(g, state, needs, { ...config, elapsed: state.elapsed }, context);
      if (choice.error) return report(choice.error, { needs, rejected: choice.rejected });
      const { leg, baseline } = choice;
      partial = leg.partial;
      state.party = deepClone(leg.party);
      for (const member of leg.members) {
        state.stocks[member.id] = member.supply.remaining;
        advanceSkills(
          state.party.find((p) => p.id === member.id),
          member,
        );
      }
      state.elapsed += leg.total;
      steps.push({ stage, leg, needs, baseline, elapsed: state.elapsed });
    }
  }
  return report();
}
