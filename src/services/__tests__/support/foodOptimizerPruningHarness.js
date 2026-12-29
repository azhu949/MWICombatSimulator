import { expect } from 'vitest';
import { compareFoodOptimizerResults, generateFoodOptimizerCandidates } from '../../foodOptimizerDomain.js';
import { evaluateFoodOptimizerCandidate } from '../../foodOptimizerSimulation.js';
import {
  createFoodOptimizerFixture,
  physicalFoodOptimizerResult,
  rankedPhysical,
  runSerialFoodSearch,
} from './foodOptimizerTestSupport.js';

export const pruningScenarios = [
  { name: 'three-slot zone', target: 'zone', foodSlots: 3, rounds: 2, thresholdStepPercent: 50 },
  { name: 'single-slot dungeon', target: 'dungeon', foodSlots: 1, rounds: 2, thresholdStepPercent: 50 },
  {
    name: 'entire food catalog',
    target: 'zone',
    foodSlots: 1,
    fullCatalog: true,
    rounds: 2,
    thresholdStepPercent: 25,
  },
];

export async function runPruningScenario(scenario) {
  const fixture = createFoodOptimizerFixture(scenario);
  const { request, items, foodSlots } = fixture;
  // JS 引擎 oracle 已删除。参照臂改走生产 evaluator 默认 wasm 轮（与
  // 搜索臂同引擎同种子，确定性保证逐候选一致；引擎语义漂移防线在 fixtures/golden
  // 快照 + cargo test）。不再传 simulateRound 覆盖参数。
  const baseline = await evaluateFoodOptimizerCandidate(request, null);
  const expected = new Map();
  const ranked = [];
  for (const candidate of generateFoodOptimizerCandidates(items, foodSlots)) {
    const result = await evaluateFoodOptimizerCandidate(request, candidate, baseline.deaths);
    expected.set(candidate.signature, physicalFoodOptimizerResult(result));
    if (result.feasible) ranked.push({ ...candidate, ...result });
  }
  ranked.sort(compareFoodOptimizerResults);

  const { report, covered } = await runSerialFoodSearch(fixture);
  const actual = new Map();
  for (const [signature, result] of covered) actual.set(signature, physicalFoodOptimizerResult(result));
  expect(actual).toEqual(expected);
  expect(report.stats.feasibleCandidates).toBe(ranked.length);
  expect(rankedPhysical(report.topResults)).toEqual(rankedPhysical(ranked.slice(0, 10)));
  expect(report.stats.completedCandidates).toBe(expected.size);
  expect(report.stats.simulatedCandidates + report.stats.skippedCandidates + report.stats.reusedCandidates).toBe(
    expected.size,
  );
  expect(report.stats.feasibleCandidates + report.stats.rejectedMana + report.stats.rejectedDeaths).toBe(expected.size);
  expect(report.stats.completedRounds).toBeLessThanOrEqual(report.stats.maxSimulationRounds);
  expect(report.stats.reusedCandidates + report.stats.skippedCandidates).toBeGreaterThan(0);
}
