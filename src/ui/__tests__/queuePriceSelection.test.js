import { describe, expect, it } from 'vitest';
import { buildChangedEquipmentKeys, buildSelectionKey } from '../queuePriceSelection.js';
import { evaluateManualPriceDraft, normalizeManualPriceDraft } from '../queueManualPriceValidation.js';

describe('buildSelectionKey', () => {
  it('covers normal, fractional, invalid-level, and missing-item inputs', () => {
    for (const [itemHrid, enhancementLevel, expected] of [
      ['/items/sword', 5, '/items/sword|5'],
      ['/items/sword', 5.9, '/items/sword|5'],
      ['/items/sword', -3, '/items/sword|0'],
      ['/items/sword', undefined, '/items/sword|0'],
      ['/items/sword', NaN, '/items/sword|0'],
      ['/items/sword', null, '/items/sword|0'],
      ['', 5, '|5'],
      [undefined, 5, '|5'],
      [null, 5, '|5'],
    ]) {
      expect(buildSelectionKey(itemHrid, enhancementLevel)).toBe(expected);
    }
  });
});

describe('buildChangedEquipmentKeys', () => {
  // 使用实际 EQUIPMENT_SLOT_KEYS 中的槽位做测试
  const WEAPON_HRID = '/items/iron_sword';
  const HEAD_HRID = '/items/iron_helm';

  it('ignores missing, unchanged and removed equipment', () => {
    const equipment = { weapon: { itemHrid: WEAPON_HRID, enhancementLevel: 5 } };
    for (const [item, baseline] of [
      [null, null],
      [undefined, undefined],
      [{}, {}],
      [{ snapshot: { equipment: {} } }, { equipment: {} }],
      [{ snapshot: { equipment } }, { equipment }],
      [{ snapshot: { equipment: { weapon: { itemHrid: '', enhancementLevel: 0 } } } }, { equipment }],
    ]) {
      expect(buildChangedEquipmentKeys(item, baseline).size).toBe(0);
    }
  });

  it('uses the selected item and floored level for new, replaced and upgraded equipment', () => {
    const sword = { itemHrid: WEAPON_HRID, enhancementLevel: 3 };
    const steel = { itemHrid: '/items/steel_sword', enhancementLevel: 0 };
    for (const [before, after, expected] of [
      [undefined, steel, buildSelectionKey(steel.itemHrid, 0)],
      [sword, steel, buildSelectionKey(steel.itemHrid, 0)],
      [sword, { ...sword, enhancementLevel: 7.9 }, buildSelectionKey(WEAPON_HRID, 7)],
    ]) {
      const item = { snapshot: { equipment: { weapon: after } } };
      const keys = buildChangedEquipmentKeys(item, { equipment: { weapon: before } });
      expect(keys).toEqual(new Set([expected]));
    }
  });

  it('detects multiple equipment changes across different slots', () => {
    const baseline = {
      equipment: {
        weapon: { itemHrid: WEAPON_HRID, enhancementLevel: 0 },
        head: { itemHrid: HEAD_HRID, enhancementLevel: 2 },
      },
    };
    const item = {
      snapshot: {
        equipment: {
          weapon: { itemHrid: '/items/steel_sword', enhancementLevel: 5 },
          head: { itemHrid: '/items/steel_helm', enhancementLevel: 2 },
        },
      },
    };
    const keys = buildChangedEquipmentKeys(item, baseline);
    expect(keys.size).toBe(2);
    expect(keys.has(buildSelectionKey('/items/steel_sword', 5))).toBe(true);
    expect(keys.has(buildSelectionKey('/items/steel_helm', 2))).toBe(true);
  });
});

describe('normalizeManualPriceDraft', () => {
  it('normalizes digits, leading zeros and missing drafts while flagging letters', () => {
    for (const [input, normalized, containsLetters] of [
      ['12345', '12345', false],
      ['12a3b', '123', true],
      ['1,000', '1000', false],
      ['12.5', '125', false],
      ['1三2', '12', true],
      ['007', '7', false],
      ['0', '0', false],
      ['', '', false],
      [undefined, '', false],
    ]) {
      expect(normalizeManualPriceDraft(input), String(input)).toEqual({ normalized, containsLetters });
    }
  });
});

describe('evaluateManualPriceDraft', () => {
  it('covers valid, invalid, overflow, and default multiplier drafts', () => {
    expect(evaluateManualPriceDraft('12', 1000)).toEqual({ valid: true, draftNumber: 12, actualPrice: 12000 });
    expect(evaluateManualPriceDraft('5')).toEqual({ valid: true, draftNumber: 5, actualPrice: 5000 });

    for (const [draft, multiplier, valid] of [
      ...['', '0', '-5', 'abc', '1.5'].map((draft) => [draft, 1000, false]),
      ['9007199254740991', 1, true],
      ['9007199254740993', 1, false],
      ['9007199254740991', 1000, false],
      ['99999999999999999999', 1000, false],
      ['9007199', 1_000_000_000, true],
      ['9007200', 1_000_000_000, false],
    ]) {
      const result = evaluateManualPriceDraft(draft, multiplier);
      expect(result.valid, `draft="${draft}", multiplier=${multiplier}`).toBe(valid);
    }
  });
});
