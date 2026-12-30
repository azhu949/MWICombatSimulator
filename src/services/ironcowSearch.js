import { buildAdvisorCandidates, createAdvisorSimulationPayload } from './advisorDomain.js';
import { runAdvisorRounds } from './advisorRunExecution.js';
import { deriveSeedSet } from './seededRandom.js';
import { ONE_HOUR } from './simulationDomain.js';
import {
  DEDICATED_WORKER_SCOPE_IRONCOW,
  runSingleSimulationPayloadWithDedicatedWorker,
} from './simulatorWorkerRuns.js';
import {
  closeIroncowLeaders,
  compareIroncowBaseline,
  roundSummary,
  createIroncowSample,
  evaluateIroncowSample,
  rankIroncowRows,
  recordIroncowRound,
} from './ironcowMetrics.js';
import { ironcowAxes, ironcowChanges, loadoutVariants, slotVariants } from './ironcowCandidates.js';

export function ironcowZones(config, items = []) {
  return buildAdvisorCandidates(
    {
      includeGroupZones: config.scope !== 'solo',
      includeSoloZones: config.scope !== 'group',
      dropItemHrids: items,
    },
    'ironcow',
  ).filter(
    (zone) =>
      (!config.zones.length || config.zones.includes(zone.targetHrid)) &&
      zone.difficultyTier >= config.minTier &&
      zone.difficultyTier <= config.maxTier,
  );
}

function formations(party, profiles, pairBudget) {
  const kits = party.map((p) => loadoutVariants(p, profiles[p.id]));
  const teams = [party];
  // Compare coordinated switches as well as individual changes without taking the
  // Cartesian product of the entire team's loadout collection.
  for (let i = 1; i < Math.max(...kits.map((k) => k.length)); i++) teams.push(kits.map((k) => k[i] || k[0]));
  for (const [i, variants] of kits.entries()) {
    for (const p of variants.slice(1)) teams.push(party.map((m, j) => (i === j ? p : m)));
  }
  // Off-diagonal pairs are optional and capped, regardless of the size of the party.
  if (pairBudget) {
    let left = pairBudget;
    for (let i = 0; i < kits.length; i++) {
      for (let j = i + 1; j < kits.length; j++) {
        for (const a of kits[i].slice(1))
          for (const b of kits[j].slice(1)) {
            const team = [...party];
            team[i] = a;
            team[j] = b;
            if (teams.some((existing) => existing.every((p, k) => p === team[k]))) continue;
            teams.push(team);
            if (--left === 0) return teams;
          }
      }
    }
  }
  return teams;
}

function distinct(candidates) {
  const seen = new Set();
  return candidates.filter(({ zone, party }) => {
    const key =
      zone.id +
      JSON.stringify(party.map((p) => [p.equipment, p.talismans, p.abilities, p.food, p.drinks, p.triggerMap]));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function finalists(ranked, top, needs) {
  const result = ranked.slice(0, top);
  // Keep the strongest current formation and a representative of each alternative.
  const seen = new Set(result.map((r) => r.formation));
  for (const row of ranked) {
    if (!seen.has(row.formation)) {
      seen.add(row.formation);
      result.push(row);
    }
  }
  if (needs) {
    // Preserve sources that cover different deficits even if the leading tiers
    // all belong to the same map. Otherwise a multi-book stage may lose a route.
    const coverage = new Set();
    const zones = new Set();
    let full;
    for (const row of ranked) {
      if (row.reasons.length) continue;
      if (row.fullBookCost < (full?.fullBookCost ?? Infinity)) full = row;
      const covered = needs
        .filter((n) => row.members.some((m) => m.id === n.id && m.drops[n.item] > 0))
        .map((n) => n.id + n.item)
        .join('|');
      const alternate = zones.size < 2 && !zones.has(row.zone.targetHrid);
      if (!coverage.has(covered) || alternate) {
        if (!result.includes(row)) result.push(row);
        coverage.add(covered);
        zones.add(row.zone.targetHrid);
      }
    }
    if (full && !result.includes(full)) result.push(full);
  }
  return result;
}

export function pendingIroncowWinner(report, config) {
  if (config.goal !== 'items' || !report?.quick?.length) return null;
  const first = rankIroncowRows(report.quick, config)[0];
  if (first.reasons.length) return null;
  const tested = report.verified.some(
    (row) => row.zone.id === first.zone.id && JSON.stringify(row.changes) === JSON.stringify(first.changes),
  );
  return tested ? null : first;
}

export async function searchIroncow(party, config, context, stage = {}) {
  const {
    buildPlayers,
    extra,
    workerLimit,
    ensureActive,
    progress,
    simulate = runSingleSimulationPayloadWithDedicatedWorker,
  } = context;
  const items = stage.items ?? stage.needs?.map((n) => n.item) ?? (config.goal === 'items' ? config.items : []);
  const zones = ironcowZones(config, items);
  if (!zones.length) return { quick: [], verified: [], error: 'noZones' };
  const makePayload = ({ zone, party }) =>
    createAdvisorSimulationPayload(zone, buildPlayers(party), config.sampleHours * ONE_HOUR, extra, {
      workerId: 'ironcow',
    });
  const measure = stage.measure || ((sample) => evaluateIroncowSample(sample, config));
  const seeds = deriveSeedSet(734623, config.quick + config.refine + (config.extraRounds || 0));
  const quickBaselines = new Map();
  async function evaluate(candidates, phase, count, offset = 0, previous = []) {
    ensureActive();
    const refine = offset > 0;
    const rows = distinct(candidates).map(({ party, zone, formation, sample, rounds }) => ({
      party,
      zone,
      formation,
      sample: phase === 'extend' ? sample : createIroncowSample(party),
      rounds: phase === 'extend' ? rounds : [],
    }));
    if (!rows.length) return [];
    let done = 0;
    const report = () => progress({ phase, completed: done, total: count * rows.length });
    report();
    await runAdvisorRounds(
      rows,
      count,
      workerLimit,
      async (row, round) => {
        const payload = makePayload(row);
        payload.seed = seeds[offset + round];
        const result = await simulate(payload, () => {}, {
          scope: DEDICATED_WORKER_SCOPE_IRONCOW,
          poolCapacity: workerLimit,
        });
        ensureActive();
        recordIroncowRound(row.sample, result);
        if (refine) {
          const single = createIroncowSample(row.party);
          recordIroncowRound(single, result);
          row.rounds.push(roundSummary(measure(single), config));
        }
        done++;
        report();
      },
      ensureActive,
    );
    const measured = rows.map((row) => ({ ...row, ...measure(row.sample), changes: ironcowChanges(party, row.party) }));
    const baselines = refine ? new Map() : quickBaselines;
    for (const row of [...previous, ...measured]) if (!row.changes.length) baselines.set(row.zone.id, row);
    return measured.map((row) => compareIroncowBaseline(row, baselines.get(row.zone.id), config));
  }
  if (stage.supplement) {
    const { report, winner } = stage.supplement;
    const matched = report.verified.some((row) => row.zone.id === winner.zone.id && !row.changes.length);
    const checks = matched ? [winner] : [winner, { zone: winner.zone, party, formation: 0 }];
    const rounds = report.verified[0]?.sample.rounds || config.refine;
    const verified = await evaluate(checks, 'verify', rounds, config.quick, report.verified);
    return { quick: report.quick, verified: [...report.verified, ...verified] };
  }
  const teams = formations(party, config.profiles, config.pairBudget);
  const quick = await evaluate(
    teams.flatMap((team, formation) => zones.map((zone) => ({ party: team, zone, formation }))),
    'scan',
    config.quick,
  );
  let best = finalists(rankIroncowRows(quick, config), config.top, stage.needs);
  for (const [index, player] of party.entries()) {
    const profile = config.profiles[player.id];
    for (const axis of ironcowAxes(profile)) {
      ensureActive();
      const variants = best.flatMap((row) =>
        slotVariants(row.party[index], profile, axis, makePayload(row)).map((p) => ({
          zone: row.zone,
          formation: row.formation,
          party: row.party.map((m, i) => (i === index ? p : m)),
        })),
      );
      const trials = await evaluate(variants, 'tune', config.quick);
      if (config.goal === 'items') quick.push(...trials);
      if (!trials.length) continue;
      // Compare all alternatives for this coordinate in one population.
      best = finalists(rankIroncowRows(distinct([...best, ...trials]), config), config.top, stage.needs);
    }
  }
  const matched = best.map(({ zone }) => ({ zone, party, formation: 0 }));
  let verified = await evaluate([...best, ...matched], 'verify', config.refine, config.quick);
  if (config.extraRounds && closeIroncowLeaders(verified, config)) {
    verified = await evaluate(verified, 'extend', config.extraRounds, config.quick + config.refine);
  }
  return { quick: distinct(quick), verified };
}
