import { describe, expect, it } from 'vitest';
import { EQUIPMENT_SLOT_KEYS, createEmptyPlayerConfig } from '../../shared/playerConfig.js';
import { combatScrollOptions } from '../../shared/combatScrolls.js';
import { buildStaticPriceCatalog, createCombatPreviewPlayerConfig } from '../pageOptimizationHelpers.js';
import { buildCombatStatBreakdownParts, COMBAT_PREVIEW_RECONCILIATION_EPSILON } from '../lib/combatStatBreakdown.js';

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

describe('pageOptimizationHelpers', () => {
  it('creates a combat preview config that ignores unrelated player fields', () => {
    const basePlayer = createEmptyPlayerConfig('1');
    const firstEquipmentSlot = EQUIPMENT_SLOT_KEYS[0];
    basePlayer.levels.attack = 99;
    basePlayer.food[0] = '/items/basic_food';
    basePlayer.drinks[0] = '/items/basic_drink';
    basePlayer.abilities[0] = { abilityHrid: '/abilities/punch', level: 80 };
    basePlayer.triggerMap = {
      '/abilities/punch': [
        {
          dependencyHrid: '/trigger_dependencies/current_hp',
          conditionHrid: '/trigger_conditions/number',
          comparatorHrid: '/trigger_comparators/less_than',
          value: 50,
        },
      ],
    };
    basePlayer.houseRooms['/house_rooms/kitchen'] = 3;
    basePlayer.achievements['/achievements/total_level_100'] = true;
    const scrollHrid = combatScrollOptions[0]?.itemHrid;
    if (scrollHrid) {
      basePlayer.combatScrolls[scrollHrid] = { quantity: 3 };
    }
    if (firstEquipmentSlot) {
      basePlayer.equipment[firstEquipmentSlot] = {
        itemHrid: '/items/training_sword',
        enhancementLevel: 7,
      };
    }

    basePlayer.equipment.trinket = { itemHrid: '/items/expert_task_badge', enhancementLevel: 3 };
    const left = {
      ...cloneValue(basePlayer),
      name: 'Left',
      selected: false,
      skillExperience: {
        attack: 123456,
      },
    };
    const right = {
      ...cloneValue(basePlayer),
      name: 'Right',
      selected: true,
      skillExperience: {
        attack: 1,
      },
    };

    const preview = createCombatPreviewPlayerConfig(left);
    expect(preview).toEqual(createCombatPreviewPlayerConfig(right));
    expect(preview.equipment.trinket).toEqual(basePlayer.equipment.trinket);
    expect(preview).toEqual(
      expect.objectContaining({
        id: '1',
        selected: true,
        combatScrolls: scrollHrid ? { [scrollHrid]: { quantity: 3 } } : {},
      }),
    );
  });

  it('builds a stable static price catalog from item details', () => {
    const catalog = buildStaticPriceCatalog(
      {
        knownA: {
          hrid: '/items/alpha',
          categoryHrid: '/item_categories/armor',
          name: 'Alpha Armor',
        },
        duplicate: {
          hrid: '/items/alpha',
          categoryHrid: '/item_categories/armor',
          name: 'Alpha Duplicate',
        },
        knownB: {
          hrid: '/items/zulu',
          categoryHrid: '/item_categories/weapons',
          name: 'Zulu Blade',
        },
      },
      {
        formatPriceCategoryName: (categoryHrid) => (categoryHrid === '/item_categories/armor' ? 'Armor' : 'Weapons'),
        formatPriceItemName: (itemHrid, fallbackName) => `${fallbackName}:${itemHrid}`,
      },
    );

    expect(catalog).toEqual([
      {
        hrid: '/items/alpha',
        categoryHrid: '/item_categories/armor',
        categoryName: 'Armor',
        name: 'Alpha Armor:/items/alpha',
      },
      {
        hrid: '/items/zulu',
        categoryHrid: '/item_categories/weapons',
        categoryName: 'Weapons',
        name: 'Zulu Blade:/items/zulu',
      },
    ]);
  });
});

describe('buildCombatStatBreakdownParts', () => {
  const deps = {
    formatDelta: (stat) => 'Δ' + stat.deltaValue,
    formatValue: (value) => 'V' + value,
    formatHighlightLabel: (source) => source.sourceName,
    t: (_key, fallback) => fallback,
  };
  const breakdown = {
    baseValue: 100,
    finalValue: 106,
    format: 'int',
    reconciliationDelta: 0,
    sources: [{ sourceKey: 'guild-buff-1', sourceName: 'Shrine of Force', deltaValue: 6 }],
  };

  it('builds a base part and one source part with i18n-formatted text', () => {
    const result = buildCombatStatBreakdownParts(breakdown, 'stabMaxDamage', deps);
    expect(result.hasSources).toBe(true);
    expect(result.value).toBe('V106');
    expect(result.breakdownParts).toHaveLength(2);
    expect(result.breakdownParts[0]).toEqual({
      key: 'base-stabMaxDamage',
      kind: 'base',
      text: 'Base V100',
    });
    expect(result.breakdownParts[1]).toEqual({
      key: 'guild-buff-1-stabMaxDamage',
      kind: 'source',
      text: 'Δ6 (Shrine of Force)',
    });
    expect(result.breakdownText).toBe('Base V100 Δ6 (Shrine of Force)');

    const localized = buildCombatStatBreakdownParts(breakdown, 'stabMaxDamage', {
      ...deps,
      t: (key, fallback) => (key === 'common:vue.home.combatStatSourceFormat' ? '{{delta}}【{{source}}】' : fallback),
    });
    expect(localized.breakdownParts[1].text).toBe('Δ6【Shrine of Force】');
  });

  it('appends a reconciliation part when the delta exceeds the epsilon', () => {
    const result = buildCombatStatBreakdownParts(
      { ...breakdown, finalValue: 107, reconciliationDelta: 1 },
      'maxHitpoints',
      deps,
    );
    expect(result.breakdownParts).toHaveLength(3);
    expect(result.breakdownParts[2].kind).toBe('reconciliation');
    expect(result.breakdownParts[2].text).toBe('Δ1 (Adjustment)');
  });

  it('shows only the base value without sources or a significant adjustment', () => {
    for (const reconciliationDelta of [0, COMBAT_PREVIEW_RECONCILIATION_EPSILON / 2]) {
      const result = buildCombatStatBreakdownParts(
        { ...breakdown, finalValue: 100 + reconciliationDelta, reconciliationDelta, sources: [] },
        'maxHitpoints',
        deps,
      );
      expect(result.breakdownParts).toHaveLength(1);
      expect(result.hasSources).toBe(false);
    }
  });
});
