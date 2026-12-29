import { describe, expect, it } from 'vitest';
import {
  constrainEditedQueuePerformanceWeights,
  resolveQueuePerformanceSubweights,
} from '../queuePerformanceWeights.js';

describe('queuePerformanceWeights', () => {
  it('covers normalized profit/xp weight input shapes', () => {
    for (const { input, expected } of [
      {
        input: { weightProfit: 0.25, weightXp: 0.35 },
        expected: { weightProfit: 0.3, weightXp: 0.4, weightDeathSafety: 0.3, weightDps: 0.15, weightKills: 0.15 },
      },
      {
        input: { weightProfit: 0.25, weightXp: 0.85 },
        // 0.25 + 0.85 exceeds one, so the ratio is allocated as 2 and 8 tenths.
        expected: { weightProfit: 0.2, weightXp: 0.8, weightDeathSafety: 0 },
      },
      {
        input: { weightProfit: 0.3, weightXp: 1.7 },
        expected: { weightProfit: 0.1, weightXp: 0.9, weightDeathSafety: 0, weightDps: 0, weightKills: 0 },
      },
    ]) {
      const resolved = resolveQueuePerformanceSubweights(input);
      for (const [key, value] of Object.entries(expected)) {
        expect(resolved[key]).toBeCloseTo(value, 6);
      }
    }
  });

  it('covers edited weight caps, rounding, and remaining budget limits', () => {
    for (const { input, editedKey, expected } of [
      {
        input: { weightProfit: 0.6, weightXp: 0.7 },
        editedKey: 'weightProfit',
        expected: { weightProfit: 0.3, weightXp: 0.7 },
      },
      {
        input: { weightProfit: 0.6, weightXp: 0.7 },
        editedKey: 'weightXp',
        expected: { weightProfit: 0.6, weightXp: 0.4 },
      },
      {
        input: { weightProfit: 0.3, weightXp: 0.35 },
        editedKey: 'weightProfit',
        expected: { weightProfit: 0.3, weightXp: 0.4 },
      },
      {
        input: { weightProfit: 0.25, weightXp: 0.4 },
        editedKey: 'weightXp',
        expected: { weightProfit: 0.3, weightXp: 0.4 },
      },
      {
        input: { weightProfit: 0.65, weightXp: 0.4 },
        editedKey: 'weightProfit',
        expected: { weightProfit: 0.6, weightXp: 0.4 },
      },
      {
        input: { weightProfit: 0.7, weightXp: 0.35 },
        editedKey: 'weightXp',
        expected: { weightProfit: 0.7, weightXp: 0.3 },
      },
    ]) {
      expect(constrainEditedQueuePerformanceWeights(input, editedKey)).toEqual(expected);
    }
  });
});
