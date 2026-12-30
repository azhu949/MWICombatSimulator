import { abilityBookInfoByAbilityHrid, levelExperienceTable as table } from '../shared/gameDataIndex.js';
import itemDetailMap from '../combatsimulator/data/itemDetailMap.json';
import { unmetIroncowRequirements } from './ironcowRequirements.js';
import { initialStock } from './ironcowSupply.js';
import { evaluateIroncowLeg, evaluateIroncowSample, rankIroncowRows, rejectedIroncowLeg } from './ironcowMetrics.js';
import { searchIroncow } from './ironcowSearch.js';
import { knownAbilities } from './ironcowCandidates.js';
import { bookLegTargets, estimateBookLeg, estimateBookRoute, steadyBookHours } from './ironcowBookOdds.js';
import { deepClone } from './utils.js';

export const maxBookLevel = table.length - 1;

export function createBookProgress(player, ability) {
  // The table limits forecasts, but an imported combat level can be higher.
  const level = knownAbilities(player)[ability] || 0;
  return { level, into: '', stock: 0, goal: Math.min(maxBookLevel, level + 1) };
}

export function bookExperience({ level, into }) {
  return level > maxBookLevel ? null : table[level] + Number(into || 0);
}

function levelAt(xp, level) {
  while (level < maxBookLevel && xp >= table[level + 1]) level++;
  return level;
}

export function booksNeeded({ level, xp, goal, xpPerBook }) {
  if (!goal || level >= goal) return 0;
  return Number(level === 0) + Math.max(0, Math.ceil((table[goal] - xp) / xpPerBook));
}

export function missingBooks(book, id) {
  const progress = book.progress[id];
  const { xpPerBook } = abilityBookInfoByAbilityHrid[book.ability];
  return Math.max(0, booksNeeded({ ...progress, xp: bookExperience(progress), xpPerBook }) - progress.stock);
}

export function consumeBooks(entry, player, profile) {
  let count = Math.min(booksNeeded(entry), Math.floor(entry.stock + 1e-8));
  if (!count) return;
  if (!entry.level && unmetIroncowRequirements(player, itemDetailMap[entry.item].abilityBookDetail, profile).length)
    return;
  entry.stock = Math.max(0, entry.stock - count);
  if (!entry.level) {
    count--;
    entry.level = 1;
  }
  if (count > 0) {
    entry.xp += count * entry.xpPerBook;
    entry.level = levelAt(entry.xp, entry.level);
  }
}

export function syncAbilities(party, ledger) {
  for (const p of party) {
    p.abilityLevels = knownAbilities(p);
    for (const entry of ledger.filter((e) => e.id === p.id)) {
      if (entry.level) p.abilityLevels[entry.ability] = entry.level;
      else delete p.abilityLevels[entry.ability];
      for (const slot of p.abilities) {
        if (slot.abilityHrid === entry.ability) {
          if (!entry.level) slot.abilityHrid = '';
          slot.level = entry.level || 1;
        }
      }
    }
  }
}

export function advanceSkills(p, member) {
  for (const [skill, xp] of Object.entries(member.xp)) {
    const level = p.levels[skill];
    if (!level || level >= maxBookLevel) continue;
    const total = Math.max(table[level], p.skillExperience[skill] || 0) + xp;
    p.skillExperience[skill] = total;
    p.levels[skill] = levelAt(total, level);
  }
}

function deficits(ledger, stage) {
  return ledger
    .filter((e) => e.stage === stage)
    .map((e) => ({
      id: e.id,
      ability: e.ability,
      item: e.item,
      needed: booksNeeded(e),
      requiredStock: e.requiredStock,
      amount: Math.max(0, booksNeeded(e) - e.stock),
    }))
    .filter((n) => n.amount > 1e-8);
}

// A missing rate can never be substituted by a teammate's duplicate book.
// If no map covers the whole stage, finish the attainable subset and rescan.
export function measureBookLeg(sample, needs, config, stocks) {
  let hours = 0,
    covered = 0;
  for (const need of needs) {
    const member = sample.members.find((m) => m.id === need.id);
    const rate = member.drops[need.item] / sample.hours;
    if (rate > 0) {
      hours = Math.max(hours, need.amount / rate);
      covered++;
    }
  }
  const rateHours = hours;
  if (covered && config.bookPreference === 'steady')
    hours = Math.max(hours, steadyBookHours(bookLegTargets({ needs, sample })));
  const row = evaluateIroncowLeg(sample, config, hours || config.hours, stocks);
  row.rateHours = rateHours;
  if (!covered) row.reasons.push('noDrops');
  const cost = config.bookPreference === 'frugal' ? row.production : row.total;
  row.bookScore = covered === needs.length ? 1 + 1 / (1 + cost) : covered / needs.length / (1 + cost);
  if (row.partial && hours) row.bookScore *= row.hours / hours;
  return row;
}

function applyLeg(state, leg, stage) {
  const party = deepClone(leg.party);
  const ledger = deepClone(state.ledger);
  const stocks = {};
  for (const member of leg.members) {
    stocks[member.id] = member.supply.remaining;
    const player = party.find((p) => p.id === member.id);
    advanceSkills(player, member);
    for (const entry of ledger.filter((e) => e.id === member.id)) {
      entry.stock += member.drops[entry.item] || 0;
      // An earlier stage may have collected the book before unlocking the skill.
      if (stage === null ? entry.stage !== null : entry.stage > stage) continue;
      consumeBooks(entry, player);
      if (stage === null && entry.level >= entry.goal) entry.stage = leg.stage;
    }
  }
  syncAbilities(party, ledger);
  return { party, ledger, stocks, elapsed: state.elapsed + leg.total, production: state.production + leg.production };
}

function prepareStage(state, stage) {
  for (const entry of state.ledger.filter((e) => e.stage === stage))
    consumeBooks(
      entry,
      state.party.find((p) => p.id === entry.id),
    );
  syncAbilities(state.party, state.ledger);
  return deficits(state.ledger, stage);
}

function completed(state) {
  return state.ledger.filter((e) => e.goal && e.level >= e.goal).length;
}

function plannedLeg(leg, scan, config, state, stage, needs) {
  const baseline = scan.verified.find((r) => !r.changes.length && r.zone.id === leg.zone.id);
  return {
    ...leg,
    stage,
    needs,
    baseline:
      leg.changes.length && baseline ? evaluateIroncowSample(baseline.sample, config, leg.hours, state.stocks) : null,
  };
}

// Keep the paired finalists on the current map and a distinct source. Use a second
// simulation after leveling to compare their next leg, without merging inventories.
async function chooseBookLeg(state, stages, config, context, lookAhead) {
  const [stage, nextStage] = stages;
  config = { ...config, elapsed: state.elapsed };
  const needs = prepareStage(state, stage);
  if (!needs.length) return { skipped: true };
  if (config.deadline && state.elapsed >= config.deadline - 1e-9) return { error: 'deadline', remaining: needs };
  context.progress({ stage });
  const measure = (sample) => measureBookLeg(sample, needs, config, state.stocks);
  const scan = await searchIroncow(state.party, config, context, { needs, measure });
  const ranked = rankIroncowRows(scan.verified, config);
  const valid = ranked.filter((row) => !row.reasons.length);
  if (!valid.length) return { ...rejectedIroncowLeg(scan, ranked), remaining: needs };

  const candidates = [valid[0]];
  if (lookAhead && (nextStage || valid[0].bookScore < 1 || config.deadline)) {
    const other = valid.find((row) => row.zone.targetHrid !== valid[0].zone.targetHrid);
    if (other) candidates.push(other);
  }
  const results = [];
  for (const candidate of candidates) {
    const leg = plannedLeg(candidate, scan, config, state, stage, needs);
    const next = applyLeg(state, leg, stage);
    const remaining = deficits(next.ledger, stage);
    if (!leg.partial && remaining.length >= needs.length) throw new Error('invalidResult');
    const entry = { leg, next, remaining };
    let projected = next;
    if (!leg.partial && candidates.length > 1 && (remaining.length || nextStage)) {
      // The forecast may consume books or change levels even if the stage is skipped.
      // Isolate this branch and commit only its first leg.
      const preview = deepClone(next);
      const future = await chooseBookLeg(preview, remaining.length ? stages : stages.slice(1), config, context, false);
      projected = future.next || preview;
    }
    entry.completed = completed(projected);
    entry.time = projected.elapsed;
    entry.production = projected.production;
    entry.progress = projected.ledger.reduce((sum, e) => sum + Math.max(0, booksNeeded(e) - e.stock), 0);
    results.push(entry);
  }
  results.sort(
    (a, b) =>
      b.completed - a.completed ||
      (config.deadline ? a.progress - b.progress : 0) ||
      (config.bookPreference === 'frugal' ? a.production - b.production : 0) ||
      a.time - b.time,
  );
  return results[0];
}

// A switch can happen when the party has enough of one more type of book.
// Shorter stops still earn every incidental drop, but only the selected targets
// count toward the switch condition and its joint probability.
function automaticStops(sample, needs, config, stocks) {
  const groups = new Map();
  for (const need of needs) {
    const rate = sample.members.find((m) => m.id === need.id).drops[need.item] / sample.hours;
    if (!(rate > 0)) continue;
    if (!groups.has(need.item)) groups.set(need.item, { hours: 0, targets: [] });
    const group = groups.get(need.item);
    group.hours = Math.max(group.hours, need.amount / rate);
    group.targets.push(need);
  }
  const ordered = [...groups.values()].sort((a, b) => a.hours - b.hours);
  const stops = [];
  const targets = [];
  for (const [i, group] of ordered.entries()) {
    targets.push(...group.targets);
    if (ordered[i + 1]?.hours === group.hours) continue;
    const row = measureBookLeg(sample, targets, config, stocks);
    // Steady preparation can cover the next book's average time too. In that
    // case the forecast would finish both, so budget for their joint odds.
    if (ordered[i + 1]?.hours <= row.hours) continue;
    const progress = needs.reduce((sum, n) => {
      const drops = row.members.find((m) => m.id === n.id).drops[n.item] || 0;
      return sum + Math.min(1, drops / n.amount);
    }, 0);
    const cost = config.bookPreference === 'frugal' ? row.production : row.total;
    stops.push({ ...row, needs: [...targets], bookScore: progress / Math.max(cost, 1e-9) });
  }
  return stops;
}

function screenAutomaticLeg(sample, needs, config, stocks) {
  const stops = automaticStops(sample, needs, config, stocks);
  if (!stops.length) return measureBookLeg(sample, needs, config, stocks);
  const valid = stops.filter((s) => !s.reasons.length);
  if (!valid.length) return stops[0];
  const best = valid.reduce((a, b) => (a.bookScore >= b.bookScore ? a : b));
  const full = valid.find((s) => s.needs.length === needs.length);
  // Preserve a complete single-map option through tuning even if its earlier
  // switch scores better, or the top tiers all favor one of the books.
  if (full) best.fullBookCost = config.bookPreference === 'frugal' ? full.production : full.total;
  return best;
}

async function planAutomaticBooks(initial, config, context) {
  const needs = prepareStage(initial, null);
  for (const entry of initial.ledger) if (entry.level >= entry.goal) entry.stage = 0;
  const start = { ...initial, legs: [], remaining: needs, error: '' };
  const startingAmounts = new Map(needs.map((n) => [n.id + n.item, n.amount]));
  const frugal = config.bookPreference === 'frugal';
  const cost = (a, b) => (frugal ? a.production - b.production : 0) || a.elapsed - b.elapsed;
  const missing = (route) => route.remaining.reduce((sum, n) => sum + n.amount, 0);
  const compare = (a, b) =>
    a.remaining.length - b.remaining.length || missing(a) - missing(b) || cost(a, b) || a.legs.length - b.legs.length;
  let best = null;
  let singleMap = null;
  function finish(route) {
    if (!best || compare(route, best) < 0) best = route;
    if (!route.remaining.length && route.legs.length === 1 && (!singleMap || cost(route, singleMap) < 0)) {
      singleMap = { zone: route.legs[0].zone, elapsed: route.elapsed, production: route.production };
    }
  }

  let frontier = needs.length ? [start] : [];
  for (let stage = 1; frontier.length; stage++) {
    const pending = [];
    for (const state of frontier) {
      context.ensureActive();
      context.progress({ stage });
      const settings = { ...config, elapsed: state.elapsed };
      const measure = (sample) => screenAutomaticLeg(sample, state.remaining, settings, state.stocks);
      const scan = await searchIroncow(state.party, settings, context, { needs: state.remaining, measure });
      const ranked = rankIroncowRows(scan.verified, settings);
      const valid = ranked.filter((row) => !row.reasons.length);
      if (!valid.length) {
        finish({ ...state, ...rejectedIroncowLeg(scan, ranked) });
        continue;
      }
      for (const row of valid) {
        const stops = automaticStops(row.sample, state.remaining, settings, state.stocks);
        for (const stop of stops) {
          if (stop.reasons.length) continue;
          const leg = plannedLeg({ ...row, ...stop }, scan, settings, state, stage, stop.needs);
          leg.incidental = state.remaining
            .filter((n) => !leg.needs.includes(n))
            .map(({ id, ability, item }) => ({
              id,
              ability,
              amount: leg.members.find((m) => m.id === id).drops[item],
            }))
            .filter((n) => n.amount > 0);
          const next = applyLeg(state, leg, null);
          const remaining = deficits(next.ledger, null);
          if (!leg.partial && remaining.length >= state.remaining.length) throw new Error('invalidResult');
          const route = { ...next, remaining, legs: [...state.legs, leg], error: '' };
          if (!remaining.length) finish(route);
          else if (leg.partial || (config.deadline && next.elapsed >= config.deadline - 1e-9))
            finish({ ...route, error: 'deadline' });
          else {
            const outstanding = remaining.reduce((sum, n) => sum + n.amount / startingAmounts.get(n.id + n.item), 0);
            pending.push({ ...route, progress: needs.length - outstanding });
          }
          if (leg.partial) break;
        }
      }
    }
    // Only unfinished routes need new simulations. Keep two different sets of
    // outstanding targets, crediting partial progress from side drops. Each new
    // stage must retire at least one target, so the search is bounded.
    const perGoal = (a, b) =>
      (frugal ? a.production / a.progress - b.production / b.progress : 0) ||
      a.elapsed / a.progress - b.elapsed / b.progress ||
      compare(a, b);
    frontier = [];
    const seen = new Set();
    for (const route of pending.sort(perGoal)) {
      if (best && !best.remaining.length && cost(route, best) >= 0) continue;
      const key = route.remaining.map((n) => n.id + n.item).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      frontier.push(route);
      if (frontier.length === 2) break;
    }
  }
  const { ledger, legs, remaining, elapsed, error, rejected, production } = best || start;
  return {
    ledger,
    remaining,
    elapsed,
    error,
    rejected,
    production,
    singleMap,
    skipped: [],
    legs: legs.map((leg) => ({ ...leg, odds: estimateBookLeg(leg) })),
    routeOdds: estimateBookRoute(ledger, legs),
  };
}

export async function planIroncowBooks(players, config, context) {
  context.ensureActive();
  const party = deepClone(players);
  const automatic = config.bookRoute === 'auto';
  const ledger = config.books.flatMap(({ stage, ability, progress }) =>
    party.map(({ id }) => {
      const { itemHrid: item, xpPerBook } = abilityBookInfoByAbilityHrid[ability];
      const { level, stock, goal } = progress[id];
      const entry = {
        id,
        stage: automatic ? null : stage,
        ability,
        item,
        xpPerBook,
        goal,
        level,
        stock,
        xp: bookExperience(progress[id]),
      };
      return { ...entry, initialStock: stock, requiredStock: booksNeeded(entry) };
    }),
  );
  const stocks = Object.fromEntries(party.map((p) => [p.id, initialStock(config.profiles[p.id])]));
  const state = { party, ledger, stocks, elapsed: 0, production: 0 };
  const report = automatic
    ? await planAutomaticBooks(state, config, context)
    : await planManualBooks(state, config, context);
  // Collection can finish before learning. Keep those books in the ledger.
  if (!report.error && report.ledger.some((e) => e.level < e.goal)) report.error = 'bookRequirement';
  return report;
}

async function planManualBooks(state, config, context) {
  const result = { legs: [], skipped: [], error: '', remaining: [] };
  const stages = [...new Set(state.ledger.map((e) => e.stage))].sort((a, b) => a - b);
  while (stages.length) {
    context.ensureActive();
    const choice = await chooseBookLeg(state, stages, config, context, true);
    if (choice.skipped) {
      result.skipped.push(stages.shift());
      continue;
    }
    if (choice.error) {
      Object.assign(result, choice);
      break;
    }
    result.legs.push({ ...choice.leg, odds: estimateBookLeg(choice.leg) });
    state = choice.next;
    if (choice.leg.partial && choice.remaining.length) {
      result.error = 'deadline';
      result.remaining = choice.remaining;
      break;
    }
    if (!choice.remaining.length) stages.shift();
  }
  return {
    ...result,
    ledger: state.ledger,
    elapsed: state.elapsed,
    routeOdds: estimateBookRoute(state.ledger, result.legs),
  };
}
