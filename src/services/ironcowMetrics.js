import { buildNoRngDropCountMap } from './profitEstimator.js';
import { ONE_HOUR, toPlayerHrid } from './simulationDomain.js';
import { ironcowTimeMetrics, normalizeIroncowDropItemWeight } from './ironcowEfficiency.js';
import { planIroncowSupply } from './ironcowSupply.js';

function accumulate(target, source, factor = 1) {
  for (const [key, count] of Object.entries(source || {})) {
    if (Number.isFinite(count)) target[key] = (target[key] || 0) + count * factor;
  }
  return target;
}

export function createIroncowSample(party) {
  return {
    rounds: 0,
    hours: 0,
    encounters: 0,
    members: party.map(({ id }) => ({
      id,
      xp: {},
      drops: {},
      used: {},
      deaths: 0,
      oom: 0,
      fatalRounds: 0,
    })),
  };
}

// Average over simulated time, then round stock batches once for
// the actual planning horizon. The engine already allocated the drops to each player.
export function recordIroncowRound(sample, result) {
  const hours = result?.simulatedTime / ONE_HOUR;
  if (!(hours > 0) || !Number.isFinite(hours)) throw new Error('invalidResult');
  sample.rounds++;
  sample.hours += hours;
  sample.encounters += Number(result.encounters || 0);
  for (const member of sample.members) {
    const key = toPlayerHrid(member.id);
    accumulate(member.xp, result.experienceGained?.[key]);
    accumulate(member.used, result.consumablesUsed?.[key]);
    accumulate(member.drops, Object.fromEntries(buildNoRngDropCountMap(result, key, { exactPlayer: true })));
    member.deaths += Number(result.deaths?.[key] || 0);
    if (result.deaths?.[key] > 0) member.fatalRounds++;
    if (result.playerRanOutOfMana?.[key]) member.oom++;
  }
}

export function evaluateIroncowSample(sample, config, hours = config.hours, stocks = {}) {
  const factor = hours / sample.hours;
  let preparationStart = config.elapsed || 0;
  const members = sample.members.map((member) => {
    const drops = accumulate({}, member.drops, factor);
    const used = accumulate({}, member.used, factor);
    const xp = accumulate({}, member.xp, factor);
    const supply = planIroncowSupply(
      used,
      drops,
      config.profiles[member.id],
      stocks[member.id],
      undefined,
      undefined,
      preparationStart,
    );
    if (config.serial) preparationStart += supply.hours;
    return {
      id: member.id,
      xp,
      drops,
      supply,
      deaths: member.deaths * factor,
      oom: member.oom,
      fatalRounds: member.fatalRounds,
    };
  });
  const selected = config.subject ? members.filter((m) => m.id === config.subject) : members;
  const labor = selected.reduce((sum, m) => sum + m.supply.hours, 0);
  const production = config.serial ? labor : Math.max(...selected.map((m) => m.supply.hours));
  const total = hours + production;
  const deaths = selected.reduce((sum, m) => sum + m.deaths, 0);
  const drops = {},
    experience = {};
  for (const member of selected) {
    accumulate(experience, member.xp);
    accumulate(drops, member.drops);
    accumulate(drops, member.supply.credited, -1);
  }
  const xp = config.xpSkill ? experience[config.xpSkill] || 0 : Object.values(experience).reduce((a, b) => a + b, 0);
  const killsPerHour = sample.encounters / sample.hours;
  const time = ironcowTimeMetrics(hours, production, xp, sample.encounters);
  const reasons = [];
  if (!selected.length || selected.some((m) => m.supply.unknown.length)) reasons.push('unknown');
  if (config.strict && selected.some((m) => Object.keys(m.supply.missing).length)) reasons.push('shortage');
  if (!(killsPerHour > 0)) reasons.push('noKills');
  if (config.maxDeaths !== '' && deaths / hours > config.maxDeaths) reasons.push('deaths');
  const manaLimit = config.noManaLoss ? 0 : config.maxManaPercent;
  if (manaLimit != null && manaLimit !== '' && selected.some((m) => 100 * m.oom > manaLimit * sample.rounds))
    reasons.push('mana');
  if (members.some((m) => m.supply.forbidden.length)) reasons.push('forbidden');
  if (config.goal === 'supply' && (killsPerHour < config.minKills || time.xpPerHour < config.minXp))
    reasons.push('minimum');
  if (config.goal === 'xp' && !(xp > 0)) reasons.push('noXp');
  return {
    ...time,
    members,
    hours,
    production,
    total,
    labor,
    deathsPerHour: deaths / hours,
    oom: selected.some((m) => m.oom),
    killsPerHour,
    drops,
    reasons,
  };
}

// Score and screen the same duration that the route will actually commit.
// Batch preparation can jump at whole-item boundaries, so fit by total time.
export function evaluateIroncowLeg(sample, config, targetHours, stocks) {
  const remaining = (config.deadline || Infinity) - (config.elapsed || 0);
  let high = Math.min(targetHours, remaining);
  let row = evaluateIroncowSample(sample, config, high, stocks);
  if (row.total > remaining) {
    let low = 0;
    for (let i = 0; i < 40; i++) {
      const hours = (low + high) / 2;
      const trial = evaluateIroncowSample(sample, config, hours, stocks);
      if (trial.total <= remaining) {
        row = trial;
        low = hours;
      } else high = hours;
    }
    if (!low) row.reasons.push('deadline');
  }
  row.partial = row.hours < targetHours;
  return row;
}

export function rejectedIroncowLeg(scan, ranked) {
  if (ranked.some((row) => row.reasons.length === 1 && row.reasons[0] === 'deadline')) return { error: 'deadline' };
  return { error: scan.error || 'noViable', rejected: ranked[0] };
}

// Same-zone constraints are evaluated separately for each seed set. The baseline
// remains available even when another constraint excluded it from the ranking.
export function compareIroncowBaseline(row, baseline, config) {
  if (!row.changes.length || !baseline) return row;
  const reasons = [...row.reasons];
  if (
    config.maxXpLoss != null &&
    config.maxXpLoss !== '' &&
    row.xpPerHour < baseline.xpPerHour * (1 - config.maxXpLoss / 100)
  )
    reasons.push('xpLoss');
  if (
    config.maxDeathIncrease != null &&
    config.maxDeathIncrease !== '' &&
    row.deathsPerHour > baseline.deathsPerHour + config.maxDeathIncrease
  )
    reasons.push('deathIncrease');
  return { ...row, reasons };
}

// Retain only the fields required to compare each round under new item weights.
export function roundSummary(metrics, config) {
  const { combatShare, hours, total, netXpPerHour, bookScore, deathsPerHour, killsPerHour } = metrics;
  const drops = Object.fromEntries(config.items.map((key) => [key, metrics.drops[key] || 0]));
  return { combatShare, hours, total, netXpPerHour, bookScore, deathsPerHour, killsPerHour, drops, reasons: [] };
}

export function closeIroncowLeaders(rows, config) {
  const ranked = rankIroncowRows(rows, config).filter((r) => !r.reasons.length);
  if (ranked.length < 2 || ranked[0].rounds.length < 2) return false;
  const differences = ranked[0].rounds.map((_, i) => {
    const scores = rankIroncowRows(
      ranked.map((r, index) => ({ ...r.rounds[i], index })),
      config,
    );
    return scores.find((r) => r.index === 0).score - scores.find((r) => r.index === 1).score;
  });
  const mean = differences.reduce((sum, diff) => sum + diff, 0) / differences.length;
  const variance = differences.reduce((sum, diff) => sum + (diff - mean) ** 2, 0) / (differences.length - 1);
  return ranked[0].score - ranked[1].score < Math.sqrt(variance);
}

function percentiles(rows, key) {
  const sorted = rows.map((r) => r[key]).sort((a, b) => a - b);
  const ranks = new Map();
  for (let i = 0; i < sorted.length;) {
    let end = i + 1;
    while (end < sorted.length && sorted[i] === sorted[end]) end++;
    ranks.set(sorted[i], sorted.length === 1 ? 1 : (i + end - 1) / 2 / (sorted.length - 1));
    i = end;
  }
  return ranks;
}

// No mutation of the report. Reweighting never changes which samples were verified.
export function rankIroncowRows(rows, config) {
  const ranked = rows.map((row) => {
    const weighted = config.items.reduce(
      (n, key) => n + (row.drops[key] || 0) * normalizeIroncowDropItemWeight(config.weights[key]),
      0,
    );
    const reasons = [...row.reasons];
    if (config.goal === 'items' && !(weighted > 0) && !reasons.includes('noDrops')) reasons.push('noDrops');
    return { ...row, reasons, weightedPerHour: weighted / row.hours, netItems: weighted / row.total };
  });
  const eligible = ranked.filter((r) => !r.reasons.length);
  const supply = percentiles(eligible, 'combatShare');
  const quantity = percentiles(eligible, 'weightedPerHour');
  const q = config.quantity / 100;
  for (const row of ranked) {
    if (row.reasons.length) row.score = -Infinity;
    else if (config.goal === 'supply') row.score = row.combatShare;
    else if (config.goal === 'xp') row.score = row.netXpPerHour;
    else if (config.goal === 'books' || config.goal === 'growth') row.score = row.bookScore;
    else if (config.itemMode === 'net') row.score = row.netItems;
    else row.score = 100 * ((1 - q) * supply.get(row.combatShare) + q * quantity.get(row.weightedPerHour));
  }
  return ranked.sort(
    (a, b) => b.score - a.score || a.deathsPerHour - b.deathsPerHour || b.netXpPerHour - a.netXpPerHour,
  );
}
