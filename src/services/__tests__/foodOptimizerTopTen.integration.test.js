import { describe, it } from 'vitest';
import { runSearchModeEquivalence, runTopTenScenario, topTenScenarios } from './support/foodOptimizerTopTenHarness.js';

describe('exact top ten versus an exhaustive per-candidate evaluation oracle', () => {
  it.each(topTenScenarios)(
    'preserves the full search domain and the exact physical top ten in $name',
    runTopTenScenario,
  );

  it('keeps omitted searchMode equivalent to explicit complete mode', runSearchModeEquivalence);
});
