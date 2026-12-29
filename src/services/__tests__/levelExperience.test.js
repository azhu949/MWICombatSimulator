import { describe, expect, it } from 'vitest';
import {
  calculateSkillUpgradeEta,
  getMaxSkillLevelWithExperienceTable,
  getSkillLevelExperience,
} from '../levelExperience.js';

describe('levelExperience', () => {
  it('returns current skill experience thresholds', () => {
    expect(getSkillLevelExperience(1)).toBe(0);
    expect(getSkillLevelExperience(2)).toBe(33);
    expect(getSkillLevelExperience(100)).toBe(10000000);
    expect(getSkillLevelExperience(getMaxSkillLevelWithExperienceTable())).toBe(100000000000);
  });

  it('covers valid, inapplicable, incomplete, and out-of-range ETA inputs', () => {
    const cases = [
      {
        input: {
          currentLevel: 10,
          currentExperience: 900,
          targetLevel: 11,
          xpPerHour: 500,
        },
        expectedStatus: 'ok',
        assertResult: (result) => {
          expect(result.xpNeeded).toBe(964 - 900);
          expect(result.hoursNeeded).toBeCloseTo((964 - 900) / 500, 10);
        },
      },
      {
        input: { currentLevel: 20, currentExperience: 40000, targetLevel: 20, xpPerHour: 1000 },
        expectedStatus: 'not_applicable',
      },
      {
        input: { currentLevel: 20, currentExperience: null, targetLevel: 21, xpPerHour: 1000 },
        expectedStatus: 'missing_current_experience',
      },
      {
        input: { currentLevel: 20, currentExperience: 50000, targetLevel: 21, xpPerHour: null },
        expectedStatus: 'missing_xp_rate',
      },
      {
        input: { currentLevel: 20, currentExperience: 50000, targetLevel: 21, xpPerHour: 0 },
        expectedStatus: 'zero_xp_rate',
      },
      {
        input: {
          currentLevel: 199,
          currentExperience: getSkillLevelExperience(199),
          targetLevel: 400,
          xpPerHour: 100000,
        },
        expectedStatus: 'target_out_of_range',
      },
    ];

    for (const { input, expectedStatus, assertResult } of cases) {
      const result = calculateSkillUpgradeEta(input);
      expect(result.status).toBe(expectedStatus);
      assertResult?.(result);
    }
  });
});
