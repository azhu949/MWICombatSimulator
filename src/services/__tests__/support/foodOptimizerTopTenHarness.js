import { expect } from 'vitest';
import {
  buildFoodCandidate,
  buildFoodDefaultCandidate,
  compareFoodOptimizerResults,
  countFoodOptimizerCandidates,
  generateFoodOptimizerCandidates,
} from '../../foodOptimizerDomain.js';
import { simulateFoodOptimizerRound } from '../../foodOptimizerSimulation.js';
import {
  createFoodOptimizerFixture,
  physicalFoodOptimizerResult,
  rankedPhysical,
  referenceDeathBudget,
  runSerialFoodSearch,
} from './foodOptimizerTestSupport.js';

// 独立 JS 引擎 oracle 已随引擎删除。参照臂逐轮直调生产模拟轮
// （simulateFoodOptimizerRound，wasm）后自行聚合：不走生产 evaluator、不用轮次
// 缓存、无成本剪枝，预算 Infinity 强制每个种子跑满（含不可行候选）。死亡预算
// 沿用 slot-aware 独立实现（少带食物必须严格更少死），不共享生产 helper。
async function referenceResult(request, candidate, baselineDeaths = Infinity) {
  const samples = [];
  for (const seed of request.seeds)
    samples.push(await simulateFoodOptimizerRound(request, candidate, seed, undefined, Infinity));
  const deaths = samples.reduce((sum, sample) => sum + sample.deaths, 0);
  const ranOutOfMana = samples.some((sample) => sample.ranOutOfMana);
  const foodUsed = {};
  for (const sample of samples)
    for (const [hrid, count] of Object.entries(sample.foodUsed))
      foodUsed[hrid] = (foodUsed[hrid] || 0) + count / samples.length;
  const budget = referenceDeathBudget(request, candidate, baselineDeaths);
  const rejected = candidate ? (ranOutOfMana ? 'mana' : deaths > budget ? 'deaths' : '') : '';
  return {
    feasible: !rejected,
    rejected,
    deaths,
    ranOutOfMana,
    samples,
    roundsCompleted: samples.length,
    foodUsed,
    costPerHour: samples.reduce((sum, sample) => sum + sample.costPerHour, 0) / samples.length,
  };
}

export const topTenScenarios = [
  {
    name: 'ordinary zone with feasible defaults, MP demand and app seeds',
    foodSlots: 2,
    thresholdStepPercent: 50,
    intelligenceLevel: 30,
    feasibleDefaults: true,
    seeds: Array.from({ length: 3 }, (_, index) => (0x4d574946 + Math.imul(index, 0x9e3779b9)) >>> 0),
  },
  {
    name: 'ordinary zone requiring HP food but no mana',
    foodSlots: 3,
    rounds: 1,
    thresholdStepPercent: 50,
    intelligenceLevel: 30,
    staminaLevel: 30,
    zoneHrid: '/actions/combat/snake',
    noManaUse: true,
    equippedHpThreshold: 80,
  },
  {
    name: 'equipped dungeon baseline with inactive food',
    target: 'dungeon',
    foodSlots: 2,
    equipped: 'inactive',
    seconds: 180,
    rounds: 1,
    thresholdStepPercent: 50,
  },
  {
    name: 'equipped dungeon baseline with a stricter death budget',
    target: 'dungeon',
    foodSlots: 2,
    equipped: 'active',
    seconds: 180,
    rounds: 1,
    thresholdStepPercent: 50,
    // 让角色有机会实际消耗食物，覆盖有成本的基线和少带食物时的死亡预算。
    level: 100,
  },
  {
    name: 'second player and a finite combat scroll',
    foodSlots: 2,
    party: true,
    activePlayerId: '2',
    scrolls: true,
    seconds: 1801,
    rounds: 2,
    thresholdStepPercent: 50,
  },
  {
    name: 'zero-cost ties from entirely unused food',
    foodSlots: 3,
    noManaUse: true,
    unusedDomain: true,
    rounds: 2,
    thresholdStepPercent: 50,
  },
  {
    // 产品默认口径（1 轮 + app 的第 0 个种子 0x4d574946）也要与穷举 oracle 逐候选
    // 一致：rounds=1 时没有跨轮成本下界可用，剪枝只能来自轮内早期停止与排名界，
    // 正是最容易出偏差的路径。
    name: 'single round at the product default',
    foodSlots: 2,
    seconds: 600,
    rounds: 1,
    thresholdStepPercent: 25,
    expectPruned: true,
    seeds: [0x4d574946],
  },
  {
    name: 'wrapped and nonconsecutive seeds',
    foodSlots: 2,
    seconds: 240,
    rounds: 3,
    thresholdStepPercent: 50,
    seeds: [0xffffffff, 0x100000000, 17],
  },
];

export async function runTopTenScenario(scenario) {
  const fixture = createFoodOptimizerFixture(scenario);
  if (scenario.seeds) fixture.request.seeds = scenario.seeds;
  if (scenario.equipped) {
    const foods = fixture.items.filter((item) =>
      ['/items/blueberry_cake', '/items/star_fruit_yogurt'].includes(item.hrid),
    );
    const equipped =
      scenario.equipped === 'inactive'
        ? buildFoodCandidate(foods.map((item) => ({ ...item, threshold: Number.MAX_SAFE_INTEGER })))
        : buildFoodDefaultCandidate(foods);
    fixture.request.payload.players.find((player) => player.hrid === `player${fixture.request.activePlayerId}`).food =
      Array.from({ length: 3 }, (_, index) =>
        equipped.food[index]
          ? { hrid: equipped.food[index], triggers: equipped.triggerMap[equipped.food[index]] }
          : null,
      );
  }
  const baseline = await referenceResult(fixture.request, null);
  if (scenario.feasibleDefaults) expect(baseline.ranOutOfMana).toBe(true);
  if (scenario.equippedHpThreshold) {
    expect(baseline.deaths).toBe(0);
    expect(baseline.costPerHour).toBeGreaterThan(0);
  }
  if (scenario.equipped) expect(baseline.costPerHour > 0).toBe(scenario.equipped === 'active');
  const expected = new Map();
  const feasible = [];
  for (const candidate of generateFoodOptimizerCandidates(fixture.items, fixture.foodSlots)) {
    expect(expected.has(candidate.signature)).toBe(false);
    const result = await referenceResult(fixture.request, candidate, baseline.deaths);
    const entry = { ...candidate, ...result };
    expected.set(candidate.signature, entry);
    if (result.feasible) feasible.push(entry);
  }
  feasible.sort(compareFoodOptimizerResults);
  if (scenario.feasibleDefaults || scenario.equippedHpThreshold) {
    expect(expected.get('').feasible).toBe(false);
    expect(feasible[0].costPerHour).toBeGreaterThan(0);
  }
  // 未触发的食物不改变战斗轨迹。空方案少带两件食物，同样的死亡数也会超出预算。
  if (scenario.equipped === 'inactive') expect(expected.get('').deaths).toBe(baseline.deaths);
  const expectedTop = rankedPhysical(feasible.slice(0, 10));
  expect(expected.size).toBe(countFoodOptimizerCandidates(fixture.items, fixture.foodSlots));

  // 完整搜索的逐候选对照由 runPruningScenario 执行。
  const { report, covered, sentCutoffs } = await runSerialFoodSearch(fixture, 'top10');
  if (scenario.equipped) {
    expect(expected.get('')).toMatchObject({ feasible: false, rejected: 'deaths' });
    expect(covered.get('')).toMatchObject({ feasible: false, rejected: 'deaths' });
  }
  if (scenario.feasibleDefaults) expect(report.stats.passedCompositions).toBeGreaterThan(0);
  expect(new Set(covered.keys())).toEqual(new Set(expected.keys()));
  expect(physicalFoodOptimizerResult(report.baseline)).toEqual(physicalFoodOptimizerResult(baseline));
  expect(rankedPhysical(report.topResults)).toEqual(expectedTop);
  expect(report.topResults.every((result) => result.feasible === true && !result.pruned)).toBe(true);

  let pruned = 0;
  let knownFeasible = 0;
  let rejectedMana = 0;
  let rejectedDeaths = 0;
  for (const [signature, result] of covered) {
    const oracle = expected.get(signature);
    if (result.pruned === 'cost' || result.pruned === 'rank') {
      pruned += 1;
      expect(result.feasible).toBeNull();
      expect(result.rejected).toBe('');
      expect(expectedTop.some((entry) => entry.signature === signature)).toBe(false);
      // Feasible candidates with equal cost can still lose on deaths,
      // slot count, or signature. Check the full ordering independently.
      if (oracle.feasible) {
        expect(feasible.length).toBeGreaterThanOrEqual(10);
        expect(compareFoodOptimizerResults(oracle, feasible[9])).toBeGreaterThan(0);
      }
    } else {
      expect(physicalFoodOptimizerResult(result)).toEqual(physicalFoodOptimizerResult(oracle));
      if (result.feasible) knownFeasible += 1;
      else if (result.rejected === 'mana') rejectedMana += 1;
      else if (result.rejected === 'deaths') rejectedDeaths += 1;
      else throw new Error(`Candidate has no final classification: ${signature}`);
    }
  }
  const stats = report.stats;
  expect(stats.prunedCandidates).toBe(pruned);
  expect(stats.feasibleCandidates).toBe(knownFeasible);
  expect(stats.rejectedMana).toBe(rejectedMana);
  expect(stats.rejectedDeaths).toBe(rejectedDeaths);
  expect(stats.totalCandidates).toBe(expected.size);
  expect(stats.completedCandidates).toBe(expected.size);
  expect(stats.simulatedCandidates + stats.reusedCandidates + stats.skippedCandidates + pruned).toBe(expected.size);
  expect(knownFeasible + rejectedMana + rejectedDeaths + pruned).toBe(expected.size);
  expect(knownFeasible).toBeLessThanOrEqual(feasible.length);
  expect(knownFeasible + pruned).toBeGreaterThanOrEqual(feasible.length);
  expect(stats.completedRounds).toBeLessThanOrEqual(stats.maxSimulationRounds);
  if (scenario.expectPruned) expect(pruned).toBeGreaterThan(0);
  if (scenario.expectPruned || scenario.equipped || scenario.feasibleDefaults) {
    // 非空保证：前 10 名必须真实存在，否则与 oracle 的比较是空对空。
    expect(feasible.length).toBeGreaterThanOrEqual(10);
    expect(report.topResults).toHaveLength(10);
  }
  if (scenario.equipped === 'inactive') {
    // 改造前：空方案（0 槽）与 inactive 基线同轨迹，复用它即可立刻建立 0 成本排名下界。
    // 改造后：空方案少带食物却不多死，先被死亡预算淘汰，下界只能由真实候选逐步建立。
    expect(sentCutoffs[0]).toBeUndefined();
    expect(sentCutoffs.slice(1, 10)).not.toContain(0);
  }
  if (scenario.unusedDomain) {
    expect(stats.completedRounds).toBe(fixture.request.rounds);
    expect(report.topResults.every((result) => result.costPerHour === 0)).toBe(true);

    // 全部食物都未触发时，两种模式共用同一份逐候选穷举结果，避免再跑一遍模拟。
    const complete = await runSerialFoodSearch(fixture, 'complete');
    expect(complete.report.stats).toMatchObject({
      simulatedCandidates: 0,
      completedRounds: fixture.request.rounds,
      completedCandidates: expected.size,
      feasibleCandidates: feasible.length,
      reusedCandidates: expected.size,
    });
    expect(rankedPhysical(complete.report.topResults)).toEqual(expectedTop);
    expect(complete.covered.size).toBe(expected.size);
    for (const [signature, oracle] of expected) {
      expect(physicalFoodOptimizerResult(complete.covered.get(signature)), signature).toEqual(
        physicalFoodOptimizerResult(oracle),
      );
    }
  }
}

export async function runSearchModeEquivalence() {
  const fixture = createFoodOptimizerFixture({ foodSlots: 2, seconds: 120, rounds: 2, thresholdStepPercent: 50 });
  const implicit = await runSerialFoodSearch(fixture);
  const complete = await runSerialFoodSearch(fixture, 'complete');
  expect(implicit.report.stats).toEqual(complete.report.stats);
  expect(rankedPhysical(implicit.report.topResults)).toEqual(rankedPhysical(complete.report.topResults));
  expect(physicalFoodOptimizerResult(implicit.report.baseline)).toEqual(
    physicalFoodOptimizerResult(complete.report.baseline),
  );
  expect([...implicit.covered].map(([signature, result]) => [signature, physicalFoodOptimizerResult(result)])).toEqual(
    [...complete.covered].map(([signature, result]) => [signature, physicalFoodOptimizerResult(result)]),
  );
}
