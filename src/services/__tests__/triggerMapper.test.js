import { describe, expect, it } from 'vitest';
import { reactive } from 'vue';
import abilityDetailMap from '../../combatsimulator/data/abilityDetailMap.json';
import itemDetailMap from '../../combatsimulator/data/itemDetailMap.json';
import {
  applyTriggerStateToTriggerMap,
  buildTriggerChangeDescriptor,
  getComparableTriggerTargetHrids,
  getDefaultTriggerDtosForHrid,
  getEffectiveTriggerState,
  sanitizeTriggerList,
  sanitizeTriggerMap,
  toTriggerInstances,
} from '../triggerMapper.js';
import Ability from '../../combatsimulator/ability.js';
import { createEmptyPlayerConfig } from '../../shared/playerConfig.js';
import { buildPlayersForSimulation } from '../playerMapper.js';
import { buildSingleSimulationPayload, ONE_HOUR } from '../simulationDomain.js';

function findFirstFoodWithDefaultTriggers() {
  const item = Object.values(itemDetailMap).find(
    (entry) =>
      entry?.categoryHrid === '/item_categories/food' &&
      Array.isArray(entry?.consumableDetail?.defaultCombatTriggers) &&
      entry.consumableDetail.defaultCombatTriggers.length > 0,
  );
  return item?.hrid ?? '';
}

function findFirstAbilityWithDefaultTriggers(excludeHrid = '') {
  const ability = Object.values(abilityDetailMap).find(
    (entry) =>
      String(entry?.hrid || '') !== String(excludeHrid || '') &&
      entry?.isSpecialAbility !== true &&
      Array.isArray(entry?.defaultCombatTriggers) &&
      entry.defaultCombatTriggers.length > 0,
  );
  return ability?.hrid ?? '';
}

function createAbilityEntry(abilityHrid = '') {
  return {
    abilityHrid: String(abilityHrid || ''),
    level: 1,
  };
}

describe('triggerMapper', () => {
  it('treats missing entries as default triggers and explicit empty entries as disabled', () => {
    const foodHrid = findFirstFoodWithDefaultTriggers();
    expect(foodHrid).toBeTruthy();

    const defaultTriggers = getDefaultTriggerDtosForHrid(foodHrid);
    expect(defaultTriggers.length).toBeGreaterThan(0);

    expect(getEffectiveTriggerState({}, foodHrid)).toEqual({
      targetHrid: foodHrid,
      state: 'default',
      triggers: defaultTriggers,
      signature: JSON.stringify(defaultTriggers),
    });
    expect(getEffectiveTriggerState({ [foodHrid]: [] }, foodHrid)).toEqual({
      targetHrid: foodHrid,
      state: 'disabled',
      triggers: [],
      signature: '[]',
    });
  });

  it('compares effective trigger semantics instead of raw storage shape', () => {
    const abilityHrid = findFirstAbilityWithDefaultTriggers();
    expect(abilityHrid).toBeTruthy();

    const defaultTriggers = getDefaultTriggerDtosForHrid(abilityHrid);
    expect(defaultTriggers.length).toBeGreaterThan(0);

    const explicit = { [abilityHrid]: defaultTriggers };
    const disabled = { [abilityHrid]: [] };
    expect(getEffectiveTriggerState(explicit, abilityHrid)).toEqual(getEffectiveTriggerState({}, abilityHrid));
    expect(buildTriggerChangeDescriptor({}, explicit, abilityHrid)).toBeNull();
    for (const before of [{}, explicit]) {
      expect(buildTriggerChangeDescriptor(before, disabled, abilityHrid)).toMatchObject({
        targetHrid: abilityHrid,
        beforeState: 'default',
        afterState: 'disabled',
      });
    }
  });

  it('normalizes reactive trigger entries before comparing signatures', () => {
    const abilityHrid = findFirstAbilityWithDefaultTriggers();
    expect(abilityHrid).toBeTruthy();

    const defaultTriggers = getDefaultTriggerDtosForHrid(abilityHrid);
    const reactiveTriggers = reactive(
      defaultTriggers.map((trigger, index) => ({
        ...trigger,
        value: String(trigger.value),
        ...(index === 0
          ? {
              toJSON: () => ({ dependencyHrid: '/trigger_dependencies/not_equivalent' }),
            }
          : {}),
      })),
    );
    const reactiveTriggerMap = reactive({
      [abilityHrid]: reactiveTriggers,
    });

    expect(
      buildTriggerChangeDescriptor(
        {
          [abilityHrid]: defaultTriggers,
        },
        reactiveTriggerMap,
        abilityHrid,
      ),
    ).toBeNull();
  });

  it('collects trigger targets that remain active after slot swaps', () => {
    const foodHrid = findFirstFoodWithDefaultTriggers();
    const abilityHrid = findFirstAbilityWithDefaultTriggers();
    const otherAbilityHrid = findFirstAbilityWithDefaultTriggers(abilityHrid);
    expect(foodHrid).toBeTruthy();
    expect(abilityHrid).toBeTruthy();
    expect(otherAbilityHrid).toBeTruthy();

    const baseline = { food: [foodHrid], abilities: [createAbilityEntry(abilityHrid)] };
    const candidate = { food: [foodHrid], abilities: [createAbilityEntry(otherAbilityHrid)] };
    expect(getComparableTriggerTargetHrids(baseline, candidate)).toEqual([foodHrid, otherAbilityHrid]);
    expect(getComparableTriggerTargetHrids(baseline, { food: [], abilities: [] })).toEqual([]);
  });
});

const SELF = '/combat_trigger_dependencies/self';
const CURRENT_HP = '/combat_trigger_conditions/current_hp';
const LTE = '/combat_trigger_comparators/less_than_equal';
const GTE = '/combat_trigger_comparators/greater_than_equal';

// 技能槽 1 的智力要求是 abilitySlotsLevelRequirementList[2] === 1，
// createEmptyPlayerConfig 的全 1 等级即可让它进入模拟。
const ABILITY_SLOT = 1;

const ABILITY_HRID = findFirstAbilityWithDefaultTriggers();

function customTrigger(value) {
  return { dependencyHrid: SELF, conditionHrid: CURRENT_HP, comparatorHrid: LTE, value };
}

function buildPlayerConfig(triggerMap) {
  const config = createEmptyPlayerConfig('1');
  config.abilities[ABILITY_SLOT] = { abilityHrid: ABILITY_HRID, level: 1 };
  config.triggerMap = triggerMap;
  return config;
}

describe('trigger optimizer mapping', () => {
  describe('triggerMap 四态在 sanitize 层的保持', () => {
    it('保留空数组键（hasOwnProperty 分叉点）', () => {
      // 空数组必须被原样保留：playerMapper 用 hasOwnProperty 判定走自定义分支。
      expect(sanitizeTriggerMap({})).toEqual({});
      expect(sanitizeTriggerMap({ [ABILITY_HRID]: [] })).toEqual({ [ABILITY_HRID]: [] });
      expect(sanitizeTriggerMap({ [ABILITY_HRID]: [customTrigger(500)] })).toEqual({
        [ABILITY_HRID]: [customTrigger(500)],
      });
      // sanitize 不与默认值比较，写默认值不会被折叠。
      const defaults = getDefaultTriggerDtosForHrid(ABILITY_HRID);
      expect(defaults.length).toBeGreaterThan(0);
      expect(sanitizeTriggerMap({ [ABILITY_HRID]: defaults })).toEqual({ [ABILITY_HRID]: defaults });
    });

    it('丢弃非法键与非法触发器条目', () => {
      expect(sanitizeTriggerMap({ '': [customTrigger(1)] })).toEqual({});
      // sanitize 只校验触发器条目内容，不校验 target hrid 是否存在于游戏数据：
      // 未知 hrid 的键被保留，其合法触发器条目也原样保留。
      expect(sanitizeTriggerMap({ '/abilities/nonexistent': [customTrigger(1)] })).toEqual({
        '/abilities/nonexistent': [customTrigger(1)],
      });
      // 多目标 condition 配单目标 dependency → 非法，条目被丢弃。
      expect(
        sanitizeTriggerList([
          {
            dependencyHrid: SELF,
            conditionHrid: '/combat_trigger_conditions/number_of_active_units',
            comparatorHrid: GTE,
            value: 2,
          },
        ]),
      ).toEqual([]);
      // 缺字段 / 非法 comparator → 丢弃。
      expect(sanitizeTriggerList([{ dependencyHrid: SELF, conditionHrid: CURRENT_HP }])).toEqual([]);
    });
  });

  it('round-trips custom, unconditional and default rules through the trigger map', () => {
    const map = {};
    for (const empty of [null, undefined, []]) expect(toTriggerInstances(empty)).toEqual([]);

    applyTriggerStateToTriggerMap(map, ABILITY_HRID, 'custom', [customTrigger('500')]);
    expect(map).toEqual({ [ABILITY_HRID]: [customTrigger(500)] });
    expect(getEffectiveTriggerState(map, ABILITY_HRID)).toMatchObject({
      state: 'custom',
      triggers: [customTrigger(500)],
    });
    const instances = toTriggerInstances(map[ABILITY_HRID]);
    expect(instances).toMatchObject([customTrigger(500)]);
    expect(typeof instances[0].isActive).toBe('function');

    applyTriggerStateToTriggerMap(map, ABILITY_HRID, 'disabled');
    expect(map).toEqual({ [ABILITY_HRID]: [] });
    expect(getEffectiveTriggerState(map, ABILITY_HRID).state).toBe('disabled');
    applyTriggerStateToTriggerMap(map, ABILITY_HRID, 'default');
    expect(map).toEqual({});
    expect(getEffectiveTriggerState(map, ABILITY_HRID).state).toBe('default');
  });

  it('uses default ability triggers for null and fires unconditionally for an empty list', () => {
    const defaults = getDefaultTriggerDtosForHrid(ABILITY_HRID);
    expect(new Ability(ABILITY_HRID, 1, null).triggers).toMatchObject(defaults);
    expect(new Ability(ABILITY_HRID, 1, []).triggers).toEqual([]);
  });

  it('changes only the selected ability triggers in the simulation payload', () => {
    const settings = {
      mode: 'zone',
      zoneHrid: '/actions/combat/green_slimes',
      difficultyTier: 0,
      simulationTimeHours: 24,
    };
    function payloadFor(map) {
      const players = buildPlayersForSimulation([buildPlayerConfig(map)]);
      return buildSingleSimulationPayload(players, settings);
    }

    const baseline = payloadFor({});
    const abilities = baseline.players[0].abilities;
    const defaults = getDefaultTriggerDtosForHrid(ABILITY_HRID);
    expect(defaults.length).toBeGreaterThan(0);
    expect(abilities[ABILITY_SLOT].triggers).toMatchObject(defaults);
    expect(baseline).toMatchObject({ type: 'start_simulation', simulationTimeLimit: 24 * ONE_HOUR });

    for (const triggers of [[], [customTrigger(500)]]) {
      const payload = payloadFor({ [ABILITY_HRID]: triggers });
      expect(payload.zone).toEqual(baseline.zone);
      expect(payload.extra).toEqual(baseline.extra);
      expect(payload.simulationTimeLimit).toBe(baseline.simulationTimeLimit);
      const changed = payload.players[0].abilities;
      expect(changed[ABILITY_SLOT].triggers).toMatchObject(triggers);
      expect(changed[ABILITY_SLOT].triggers).not.toEqual(abilities[ABILITY_SLOT].triggers);
      const otherSlots = (slots) => slots.map((ability, index) => (index === ABILITY_SLOT ? null : ability?.triggers));
      expect(otherSlots(changed)).toEqual(otherSlots(abilities));
    }
  });
});
