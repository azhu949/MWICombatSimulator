import { describe, expect, it } from 'vitest';
import { buildFoodCandidate } from '../foodOptimizerDomain.js';
import { createFoodOptimizerEvaluator } from '../foodOptimizerSimulation.js';
import { createFoodOptimizerFixture, physicalFoodOptimizerResult } from './support/foodOptimizerTestSupport.js';
import { pruningScenarios, runPruningScenario } from './support/foodOptimizerPruningHarness.js';

describe('complete food coverage versus an exhaustive per-candidate evaluation oracle', () => {
  it.each(pruningScenarios)(
    'classifies every candidate, including every feasible result, in $name',
    runPruningScenario,
  );
});

describe('inactive foods across real combat compositions', () => {
  it.each(['zone', 'dungeon'])(
    'adds and removes unused food without changing any round result in %s',
    async (target) => {
      const { request, items } = createFoodOptimizerFixture({ target, foodSlots: 3 });
      const evaluate = createFoodOptimizerEvaluator(request, { items });
      const baseline = await evaluate(null);
      let core;
      let coreResult;
      for (const item of items.filter((item) => item.kind === 'mp')) {
        for (const threshold of [...item.thresholds].reverse()) {
          const candidate = buildFoodCandidate([{ ...item, threshold }]);
          const result = await evaluate(candidate, baseline.deaths);
          if (result.feasible && result.samples.every((sample) => sample.foodUsed[item.hrid] > 0)) {
            core = candidate;
            coreResult = result;
            break;
          }
        }
        if (core) break;
      }
      expect(core, 'fixture must consume a core food in every complete round').toBeDefined();
      const original = structuredClone(coreResult);
      const expanded = buildFoodCandidate([
        ...core.slots,
        ...items
          .filter((item) => item.kind === 'hp')
          .map((item) => ({ ...item, threshold: Math.max(...item.thresholds) })),
      ]);
      expect(expanded.slots).toHaveLength(3);
      // JS 引擎已删除——参照改为独立缓存的 evaluator 真跑同一候选（wasm
      // 确定性下与「缓存复用」路径的物理结果必须逐字段一致）。
      const referenceEvaluator = createFoodOptimizerEvaluator(request, { items });
      const expected = await referenceEvaluator(expanded, baseline.deaths);
      const reused = await evaluate(expanded, baseline.deaths);
      expect(reused).toMatchObject({ feasible: true, simulatedRounds: 0, reusedRounds: request.rounds });
      expect(physicalFoodOptimizerResult(reused)).toEqual(physicalFoodOptimizerResult(expected));
      expect(coreResult).toEqual(original);

      // The independent reference evaluator has only seen the expanded candidate.
      expect(expected.simulatedRounds).toBe(request.rounds);
      const reduced = await referenceEvaluator(core, baseline.deaths);
      expect(reduced).toMatchObject({ feasible: true, simulatedRounds: 0, reusedRounds: request.rounds });
      expect(physicalFoodOptimizerResult(reduced)).toEqual(physicalFoodOptimizerResult(coreResult));
    },
  );
});
