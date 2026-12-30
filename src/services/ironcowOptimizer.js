import { deepClone } from './utils.js';
import { buildSimulationExtra } from './simulationDomain.js';
import { isSimulationBusy, dungeonCalculatorRunInFlight } from './simulatorRunConflicts.js';
import { hasTriggerOptimizerRunInProgress } from './triggerOptimizerRunRegistry.js';
import {
  createWorkerRunCancellationError,
  isWorkerRunCancelledError,
  stopIroncowWorkerRuns,
} from './simulatorWorkerRuns.js';
import { normalizeParallelWorkerLimit } from './queueScoring.js';
import { createIroncowProfile, knownAbilities } from './ironcowCandidates.js';
import { ironcowSkillLevels } from './ironcowRequirements.js';
import { createBookProgress, maxBookLevel, planIroncowBooks } from './ironcowBookPlanner.js';
import { planIroncowGrowth, validGrowthGoal } from './ironcowGrowth.js';
import { pendingIroncowWinner, searchIroncow } from './ironcowSearch.js';
import { abilityBookInfoByAbilityHrid, levelExperienceTable as table } from '../shared/gameDataIndex.js';

export function createIroncowDraft(players, sources = {}) {
  return {
    goal: 'supply',
    subject: '',
    memberIds: players.filter((p) => p.selected).map((p) => p.id),
    profiles: Object.fromEntries(players.map((p) => [p.id, createIroncowProfile(sources[p.id]?.inventory)])),
    scope: 'group',
    zones: [],
    minTier: 0,
    maxTier: 5,
    quick: 1,
    top: 3,
    refine: 3,
    sampleHours: 2,
    hours: 24,
    strict: false,
    serial: false,
    minKills: 0,
    minXp: 0,
    maxDeaths: '',
    noManaLoss: false,
    maxManaPercent: '',
    maxXpLoss: '',
    maxDeathIncrease: '',
    extraRounds: 0,
    pairBudget: 0,
    bookRoute: 'manual',
    bookPreference: 'fast',
    items: [],
    weights: {},
    quantity: 50,
    itemMode: 'net',
    xpSkill: '',
    books: [],
    growthGoals: [],
    deadline: '',
  };
}

export function addIroncowBook(config, players, ability) {
  const item = abilityBookInfoByAbilityHrid[ability].itemHrid;
  config.books.push({
    ability,
    stage: Math.max(0, ...config.books.map((b) => b.stage)) + 1,
    progress: Object.fromEntries(
      players.map((p) => [
        p.id,
        {
          ...createBookProgress(p, ability),
          stock: config.profiles[p.id].inventory?.[item] ?? 0,
        },
      ]),
    ),
  });
}

export function normalizeIroncowInput(players, draft, sources, goal = draft.goal) {
  const config = deepClone(draft);
  config.goal = goal;
  const party = deepClone(players.filter((p) => config.memberIds.includes(p.id)));
  for (const p of party) {
    p.selected = true;
    p.abilityLevels = knownAbilities(p);
    config.profiles[p.id].skillLevels = ironcowSkillLevels(sources?.[p.id]);
    delete p.assetScore;
  }
  if (config.goal === 'books') {
    config.subject = '';
    config.hours = config.sampleHours;
    // Hidden manual stages are retained in the draft but don't affect automatic runs.
    if (config.bookRoute === 'auto') {
      for (const book of config.books) book.stage = null;
    }
  } else config.books = [];
  if (config.goal === 'growth') {
    config.subject = '';
    config.hours = config.sampleHours;
    config.strict = true;
    for (const profile of Object.values(config.profiles)) {
      Object.assign(profile, { batch: true, personal: true, growth: true, loadouts: [], gear: [] });
    }
  } else config.growthGoals = [];
  if (config.goal !== 'xp') config.xpSkill = '';
  if (config.goal !== 'items') config.items = [];
  if (config.goal !== 'supply') {
    config.minXp = 0;
    config.minKills = 0;
  }
  for (const id of Object.keys(config.profiles)) {
    if (!config.memberIds.includes(id)) delete config.profiles[id];
  }
  if (config.subject) config.serial = false;
  return { party, config };
}

export function ironcowInput(store, goal) {
  const { draft, sources } = store.ironcowOptimizer;
  const extra = { ...buildSimulationExtra(store.simulationSettings), enableHpMpVisualization: false };
  return { ...normalizeIroncowInput(store.players, draft, sources, goal), extra };
}

export function ironcowSignature({ party, config, extra }) {
  const { weights, quantity, itemMode, ...scope } = config;
  // The shared draft retains planning settings even on pages that do not use them.
  if (scope.goal !== 'books') {
    delete scope.bookRoute;
    delete scope.bookPreference;
    if (scope.goal !== 'growth') delete scope.deadline;
  }
  return JSON.stringify([party, scope, extra]);
}

export function ironcowValidation({ party, config: c }) {
  if (!party.length || (c.subject && !party.some((p) => p.id === c.subject))) return 'noPlayers';
  if (
    c.goal === 'growth' &&
    (!c.growthGoals?.length ||
      !c.growthGoals.every((g) =>
        validGrowthGoal(
          g,
          party.map((p) => p.id),
        ),
      ))
  )
    return 'growthInvalid';
  if (c.goal === 'books' && party.length !== 3) return 'three';
  if (c.goal === 'items' && !c.items.length) return 'selectItems';
  if (c.goal === 'books' && !c.books.length) return 'selectBooks';
  const integer = (n, min, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(n) && n >= min && n <= max;
  const positive = (n) => Number.isFinite(n) && n > 0;
  if (
    !integer(c.minTier, 0, 5) ||
    !integer(c.maxTier, c.minTier, 5) ||
    !integer(c.quick, 1, 10) ||
    !integer(c.refine, 1, 30) ||
    !integer(c.top, 1, 32) ||
    !integer(c.extraRounds, 0, 20) ||
    !integer(c.pairBudget, 0, 32) ||
    !['manual', 'auto'].includes(c.bookRoute ?? 'manual') ||
    !['fast', 'steady', 'frugal'].includes(c.bookPreference) ||
    [c.maxXpLoss, c.maxManaPercent].some((n) => n !== '' && !(Number.isFinite(n) && n >= 0 && n <= 100)) ||
    (c.maxDeathIncrease !== '' && !(Number.isFinite(c.maxDeathIncrease) && c.maxDeathIncrease >= 0)) ||
    !integer(c.sampleHours, 1, 168) ||
    !positive(c.hours) ||
    (c.maxDeaths !== '' && !(Number.isFinite(c.maxDeaths) && c.maxDeaths >= 0)) ||
    (c.goal === 'supply' && ![c.minKills, c.minXp].every((n) => Number.isFinite(n) && n >= 0)) ||
    (['books', 'growth'].includes(c.goal) && c.deadline !== '' && !positive(c.deadline))
  )
    return 'invalid';
  if (c.goal === 'items' && c.items.some((key) => !positive(c.weights[key]) || c.weights[key] > 1000)) return 'weights';
  for (const p of party) {
    const profile = c.profiles[p.id];
    if (
      profile.loadouts.some((id) => !p.loadouts.some((k) => k.id === id)) ||
      profile.required.some((key) => !p.abilities.some((a) => a.abilityHrid === key))
    )
      return 'changed';
    if (
      profile.supplies.some(
        (s) =>
          ((profile.batch || c.goal === 'growth') && !integer(s.stock, 0)) ||
          (c.goal !== 'growth' && s.seconds !== '' && !positive(s.seconds)),
      )
    )
      return 'invalid';
    if (c.goal !== 'books') continue;
    const learned = knownAbilities(p);
    for (const book of c.books) {
      const entry = book.progress[p.id];
      if (
        !entry ||
        (c.bookRoute !== 'auto' && !integer(book.stage, 1)) ||
        !integer(entry.level, 0) ||
        (entry.level > maxBookLevel && entry.level !== learned[book.ability]) ||
        !integer(entry.goal, 0, maxBookLevel) ||
        !integer(entry.stock, 0) ||
        (entry.into !== '' &&
          !(
            Number.isFinite(entry.into) &&
            entry.into >= 0 &&
            (entry.into === 0 || entry.into < table[entry.level + 1] - table[entry.level])
          ))
      )
        return 'bookRange';
    }
  }
  return '';
}

export function stopIroncow(store) {
  const runtime = store.ironcowOptimizer.runtime;
  if (!runtime.isRunning) return;
  runtime.cancelled = true;
  stopIroncowWorkerRuns();
}

function busy(store) {
  return (
    isSimulationBusy(store) ||
    store.runtime.preparing ||
    dungeonCalculatorRunInFlight.value ||
    hasTriggerOptimizerRunInProgress() ||
    store.triggerOptimizer.runtime.serviceRunInFlight ||
    store.budgetOptimizer.runtime.serviceRunInFlight
  );
}

export async function runIroncow(store, supplement = false) {
  const state = store.ironcowOptimizer;
  const runtime = state.runtime;
  if (runtime.isRunning) return;
  const draft = state.draft;
  const input = ironcowInput(store);
  runtime.goal = input.config.goal;
  runtime.error = busy(store) ? 'busy' : ironcowValidation(input);
  if (runtime.error || store.gameMode !== 'ironcow') return;
  const { party, config, extra } = input;
  const previous = state.reports[config.goal];
  const winner =
    supplement && previous?.signature === ironcowSignature(input) && pendingIroncowWinner(previous, config);
  if (supplement && !winner) {
    runtime.error = 'changed';
    return;
  }
  Object.assign(runtime, {
    runId: (runtime.runId || 0) + 1,
    isRunning: true,
    cancelled: false,
    phase: 'prepare',
    stage: 0,
    completed: 0,
    total: 0,
  });
  // Keep the last complete report intact if the user stops a supplemental run.
  if (!supplement) delete state.reports[config.goal];
  const ensureActive = () => {
    if (runtime.cancelled || !runtime.isRunning) throw createWorkerRunCancellationError();
  };
  try {
    const { buildPlayersForSimulation } = await import('./playerMapper.js');
    ensureActive();
    const context = {
      ensureActive,
      extra,
      buildPlayers: buildPlayersForSimulation,
      workerLimit: normalizeParallelWorkerLimit(
        store.queueRuntime.parallelWorkerLimit,
        store.queueParallelWorkerHardMax,
      ),
      progress: (update) => Object.assign(runtime, update),
    };
    const estimatedAt = supplement ? previous.estimatedAt : Date.now();
    let searchConfig = config;
    if (party.some((p) => config.profiles[p.id].personal)) {
      const { withPersonalProduction } = await import('./ironcowSkilling.js');
      ensureActive();
      searchConfig = withPersonalProduction(config, state.sources, estimatedAt);
    }
    const result =
      config.goal === 'growth'
        ? await planIroncowGrowth(party, searchConfig, context)
        : config.goal === 'books'
          ? await planIroncowBooks(party, searchConfig, context)
          : await searchIroncow(
              party,
              searchConfig,
              context,
              supplement ? { supplement: { report: previous, winner } } : {},
            );
    ensureActive();
    // Navigating between optimizer pages changes the viewed goal, not the in-flight run.
    if (
      draft !== state.draft ||
      (supplement &&
        (previous !== state.reports[config.goal] ||
          ironcowSignature(ironcowInput(store, config.goal)) !== previous.signature))
    ) {
      runtime.phase = '';
      runtime.error = 'changed';
      return;
    }
    state.reports[config.goal] = { ...result, estimatedAt, signature: ironcowSignature(input), config, party };
    runtime.phase = 'done';
  } catch (error) {
    stopIroncowWorkerRuns();
    if (isWorkerRunCancelledError(error)) runtime.phase = 'stopped';
    else {
      runtime.phase = 'failed';
      runtime.error = error?.message === 'invalidResult' ? 'invalidResult' : 'failed';
    }
  } finally {
    runtime.isRunning = false;
  }
}

// Only copy combat slots. Forecast skill levels, XP, inventory and other account data
// stay inside the plan. The UI confirms and verifies the snapshot again before writing.
export function applyIroncowRow(store, row) {
  const state = store.ironcowOptimizer;
  const report = state.reports[state.draft?.goal];
  if (
    !report ||
    !row ||
    !store.ironcowOptimizer.draft ||
    report.steps ||
    store.gameMode !== 'ironcow' ||
    busy(store) ||
    ironcowValidation(ironcowInput(store)) ||
    ironcowSignature(ironcowInput(store)) !== report.signature
  )
    return false;
  const verified = report.legs ? report.legs[0] : report.verified.find((r) => r.sample === row.sample);
  if (
    !verified ||
    verified.sample !== row.sample ||
    (report.legs && !verified.baseline) ||
    verified.reasons.length ||
    !verified.changes.length ||
    (!report.legs && !report.verified.some((r) => !r.changes.length && r.zone.id === verified.zone.id))
  )
    return false;
  const edits = verified.party.map((p) => {
    const target = store.players.find((member) => member.id === p.id);
    const levels = knownAbilities(target);
    // Apply exactly the simulated levels, but never write a projected unlock or upgrade.
    if (p.abilities.some((a) => a.abilityHrid && !(levels[a.abilityHrid] >= a.level))) return null;
    return {
      target,
      patch: deepClone({
        equipment: p.equipment,
        talismans: p.talismans,
        food: p.food,
        drinks: p.drinks,
        abilities: p.abilities,
        triggerMap: p.triggerMap,
      }),
    };
  });
  if (edits.some((e) => !e)) return false;
  for (const { target, patch } of edits) {
    store.rememberActivePlayerAbilityLevels(target);
    Object.assign(target, patch);
  }
  return true;
}
