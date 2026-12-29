// @vitest-environment jsdom

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import i18next, { initI18n } from '../i18n/i18n.js';
import HomeLoadoutPanels from '../components/home/HomeLoadoutPanels.vue';
import InlineTriggerEditor from '../components/home/InlineTriggerEditor.vue';
import { Select } from '../components/ui/select/index.js';
import { useHomeTriggerEditor } from '../composables/useHomeTriggerEditor.js';
import { abilityDetailIndex } from '../../shared/gameDataIndex.js';
import { useSimulatorStore } from '../../stores/simulatorStore.js';

let controller;

const Harness = defineComponent({
  components: { HomeLoadoutPanels },
  setup() {
    controller = useHomeTriggerEditor();
    return { controller };
  },
  template: '<HomeLoadoutPanels :trigger-controller="controller" />',
});

const stubs = {
  SearchCombobox: true,
  Select: { template: '<div><slot /></div>' },
  SelectTrigger: { template: "<button type='button'><slot /></button>" },
  SelectContent: { template: '<div><slot /></div>' },
  SelectItem: { template: '<span><slot /></span>' },
};

beforeAll(async () => {
  localStorage.setItem('i18nextLng', 'en');
  await initI18n();
  // useI18nText 的 language ref 是模块级默认值、要等首个组件 onMounted 才与 i18next 同步，
  // 这里显式锁定语言，保证取到的是 en 文案（按钮 aria-label 断言语言相关）。
  await i18next.changeLanguage('en');
});

// 真实形状：index 0 = 特殊技能槽（固定），1-4 = 普通技能槽。
function seedAbilitySlots(simulator) {
  const catalog = Object.values(abilityDetailIndex).filter((ability) => ability?.hrid);
  const normalHrids = catalog
    .filter((ability) => ability?.isSpecialAbility !== true)
    .slice(0, 4)
    .map((ability) => String(ability.hrid));
  const specialHrid = String(catalog.find((ability) => ability?.isSpecialAbility === true)?.hrid || '');
  const player = simulator.activePlayer;
  player.abilities = [
    { abilityHrid: specialHrid, level: 1 },
    ...normalHrids.map((hrid, index) => ({ abilityHrid: hrid, level: index + 2 })),
  ];
  return { player, normalHrids, specialHrid };
}

function arrowButton(wrapper, slotLabel, directionLabel) {
  const expected = `${slotLabel} ${directionLabel}`;
  const button = wrapper
    .findAll('button')
    .find((candidate) => String(candidate.attributes('aria-label') || '') === expected);
  if (!button) {
    throw new Error(`Ability slot arrow button not found: ${expected}`);
  }
  return button;
}

function abilityHrids(simulator) {
  return simulator.activePlayer.abilities.map((entry) => String(entry.abilityHrid || ''));
}

// 技能槽上的「升级成本」框（模板里 v-if="abilityUpgradeCostDrafts[slotIndex - 1]" 的那一块，
// 含手填覆盖输入框）——按文案定位，避免绑死 tailwind 类名。
function upgradeCostBoxes(wrapper) {
  return wrapper.findAll('p').filter((paragraph) => String(paragraph.text() || '').includes('Upgrade Cost'));
}

async function mountPanels() {
  const wrapper = mount(Harness, { global: { stubs } });
  // 首帧可能仍用模块加载期的默认语言渲染，等一拍再取按钮文案。
  await flushPromises();
  return wrapper;
}

describe('HomeLoadoutPanels ability slot swap vs trigger editor', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    controller = null;
  });

  it('keeps unrelated ability and food editors open across swaps', async () => {
    const simulator = useSimulatorStore();
    const { normalHrids, specialHrid } = seedAbilitySlots(simulator);
    const wrapper = await mountPanels();

    // 只有四个普通槽能移动，首尾不能越界。
    expect(wrapper.findAll('button[aria-label$="Move up"]')).toHaveLength(4);
    expect(wrapper.findAll('button[aria-label$="Move down"]')).toHaveLength(4);
    expect(arrowButton(wrapper, 'Ability 1', 'Move up').element.disabled).toBe(true);
    expect(arrowButton(wrapper, 'Ability 4', 'Move down').element.disabled).toBe(true);

    controller.request('ability', 3);
    expect(controller.isActive('ability', 3)).toBe(true);

    // 下移「技能 1」= 互换 0-based 槽位 1 ↔ 2（槽位 3 不参与互换）。
    await arrowButton(wrapper, 'Ability 1', 'Move down').trigger('click');

    expect(abilityHrids(simulator)).toEqual([
      specialHrid,
      normalHrids[1],
      normalHrids[0],
      normalHrids[2],
      normalHrids[3],
    ]);
    // 互换与槽位 3 的编辑器无关：草稿仍然对得上，编辑器不得被顺手关掉——DOM 上仍应处于展开态，
    // 也不能冒出「草稿与新内容不一致」的假 Unsaved 标记。
    expect(controller.isActive('ability', 3)).toBe(true);
    const unrelated = wrapper.find('[data-trigger-target="ability:3"]');
    expect(unrelated.find('[data-trigger-editor]').exists()).toBe(true);
    expect(unrelated.text()).not.toContain('Unsaved');

    controller.cancel();
    const foodHrid = String(simulator.options.food[0]?.hrid || '');
    simulator.activePlayer.food[0] = foodHrid;
    controller.request('food', 0);
    expect(controller.isActive('food', 0)).toBe(true);

    await arrowButton(wrapper, 'Ability 1', 'Move down').trigger('click');
    expect(abilityHrids(simulator).slice(1, 3)).toEqual(normalHrids.slice(0, 2));

    expect(controller.isActive('food', 0)).toBe(true);
    expect(wrapper.find('[data-trigger-target="food:0"] [data-trigger-editor]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('closes the editor on either swapped slot, including normalized fractional indices', async () => {
    const simulator = useSimulatorStore();
    const { normalHrids } = seedAbilitySlots(simulator);
    const wrapper = await mountPanels();

    controller.request('ability', 1);
    expect(controller.isActive('ability', 1)).toBe(true);

    await arrowButton(wrapper, 'Ability 1', 'Move down').trigger('click');

    // 槽位 ↔ 技能 的对应关系变了：旧草稿属于「已经搬到槽位 2」的那个技能，必须关闭。
    expect(abilityHrids(simulator).slice(1, 3)).toEqual([normalHrids[1], normalHrids[0]]);
    expect(controller.isActive('ability', 1)).toBe(false);
    expect(wrapper.find('[data-trigger-target="ability:1"] [data-trigger-editor]').exists()).toBe(false);
    expect(controller.activeDraft.value).toEqual([]);
    expect(controller.canLeave()).toBe(true);

    // 另一个被互换的槽位（上移「技能 2」= 互换 1 ↔ 2）同样要被关闭。
    controller.request('ability', 2);
    expect(controller.isActive('ability', 2)).toBe(true);

    await arrowButton(wrapper, 'Ability 2', 'Move up').trigger('click');

    expect(controller.isActive('ability', 2)).toBe(false);
    expect(wrapper.find('[data-trigger-target="ability:2"] [data-trigger-editor]').exists()).toBe(false);
    expect(abilityHrids(simulator).slice(1, 3)).toEqual(normalHrids.slice(0, 2));

    controller.request('ability', 1);
    expect(controller.isActive('ability', 1)).toBe(true);

    wrapper.findComponent(HomeLoadoutPanels).vm.swapAbilitySlots(1.9, 2.4);
    await flushPromises();

    expect(abilityHrids(simulator).slice(1, 3)).toEqual([normalHrids[1], normalHrids[0]]);
    expect(controller.isActive('ability', 1)).toBe(false);
    expect(wrapper.find('[data-trigger-target="ability:1"] [data-trigger-editor]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('still blocks the swap on a dirty draft and keeps it open', async () => {
    const simulator = useSimulatorStore();
    seedAbilitySlots(simulator);
    const wrapper = await mountPanels();

    controller.request('ability', 1);
    controller.updateDraft([{ type: 'always' }]);
    controller.updateDirty('ability', 1, true);
    const before = abilityHrids(simulator);

    await arrowButton(wrapper, 'Ability 1', 'Move down').trigger('click');

    expect(abilityHrids(simulator)).toEqual(before);
    expect(controller.isActive('ability', 1)).toBe(true);
    expect(controller.canLeave()).toBe(false);
    wrapper.unmount();
  });

  it('shows upgrade cost for a level increase but not for a pure reorder', async () => {
    const simulator = useSimulatorStore();
    const { normalHrids } = seedAbilitySlots(simulator);
    // 基准 = 当前配置（普通技能等级 2..5）⇒ 本来就没有任何升级项，五个槽位都不该有成本框。
    await simulator.setQueueBaselineForActivePlayer();

    const wrapper = await mountPanels();
    expect(upgradeCostBoxes(wrapper)).toHaveLength(0);

    // 箭头重排（等级随技能走）：旧的槽位锚定口径把两个被搬动的槽当成「该槽换了个技能」、从 1 级起
    // 全额计价，于是首页这两行同时冒出「升级成本」框（并诱导手填覆盖）。技能锚定口径下应当是 0 个。
    await arrowButton(wrapper, 'Ability 1', 'Move down').trigger('click');
    await flushPromises();

    expect(abilityHrids(simulator).slice(1, 3)).toEqual([normalHrids[1], normalHrids[0]]);
    expect(upgradeCostBoxes(wrapper)).toHaveLength(0);

    // 换回原槽再真正升级，确认成本框能随等级变化出现。
    await arrowButton(wrapper, 'Ability 2', 'Move up').trigger('click');
    expect(abilityHrids(simulator).slice(1, 3)).toEqual(normalHrids.slice(0, 2));
    expect(upgradeCostBoxes(wrapper)).toHaveLength(0);
    simulator.activePlayer.abilities[1].level = 6;
    await flushPromises();

    expect(upgradeCostBoxes(wrapper)).toHaveLength(1);
    wrapper.unmount();
  });
});

describe('InlineTriggerEditor', () => {
  const VALID_RULE = {
    dependencyHrid: '/combat_trigger_dependencies/self',
    conditionHrid: '/combat_trigger_conditions/missing_hp',
    comparatorHrid: '/combat_trigger_comparators/greater_than_equal',
    value: 1,
  };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function mountEditor(overrides = {}) {
    const currentRules = overrides.currentRules ?? [clone(VALID_RULE)];
    return mount(InlineTriggerEditor, {
      attachTo: document.body,
      props: {
        targetId: 'ability:0',
        targetName: 'Test ability',
        state: 'default',
        currentRules,
        defaultRules: [clone(VALID_RULE)],
        draft: clone(currentRules),
        expanded: true,
        maxRules: 4,
        ...overrides,
      },
    });
  }

  function buttonByText(wrapper, text) {
    return wrapper.findAll('button').find((button) => button.text().includes(text));
  }

  it('renders default, custom, and no-condition summaries', async () => {
    const wrapper = mountEditor({ expanded: false });
    await flushPromises();
    expect(wrapper.text()).toContain('Default');
    expect(wrapper.text()).toContain('1 conditions');

    await wrapper.setProps({ state: 'custom' });
    expect(wrapper.text()).toContain('Custom');

    await wrapper.setProps({ state: 'disabled', currentRules: [], draft: [] });
    expect(wrapper.text()).toContain('No conditions');
    expect(wrapper.text()).toContain('Activates whenever it is ready.');

    await wrapper.setProps({ state: 'default' });
    expect(wrapper.text()).toContain('No conditions');
    wrapper.unmount();
  });

  it('keeps additions, removals, defaults and empty rules in the draft until save', async () => {
    const currentRules = [{ ...clone(VALID_RULE), value: 75 }];
    const defaultRules = [clone(VALID_RULE)];
    const wrapper = mountEditor({ currentRules, defaultRules, draft: clone(currentRules) });

    await buttonByText(wrapper, 'Add condition').trigger('click');
    expect(wrapper.emitted('update:draft').at(-1)[0]).toHaveLength(2);
    await buttonByText(wrapper, 'Remove').trigger('click');
    expect(wrapper.emitted('update:draft').at(-1)[0]).toEqual([]);
    await buttonByText(wrapper, 'Restore default').trigger('click');
    expect(wrapper.emitted('update:draft').at(-1)[0]).toEqual(defaultRules);
    expect(wrapper.emitted('save')).toBeUndefined();
    expect(currentRules[0].value).toBe(75);

    await buttonByText(wrapper, 'No conditions').trigger('click');
    expect(wrapper.emitted('update:draft').at(-1)[0]).toEqual([]);
    expect(wrapper.emitted('save')).toBeUndefined();
    expect(currentRules).toEqual([{ ...VALID_RULE, value: 75 }]);

    const rules = Array.from({ length: 4 }, () => clone(VALID_RULE));
    await wrapper.setProps({ draft: rules });
    expect(buttonByText(wrapper, 'Add condition').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  it('disables the value for a flag and resets dependent fields when the dependency changes', async () => {
    const rule = {
      dependencyHrid: '/combat_trigger_dependencies/self',
      conditionHrid: '/combat_trigger_conditions/frenzy',
      comparatorHrid: '/combat_trigger_comparators/is_active',
      value: 0,
    };
    const wrapper = mountEditor({ currentRules: [rule], draft: clone([rule]) });

    expect(wrapper.get('input[type="number"]').attributes('disabled')).toBeDefined();

    wrapper.findAllComponents(Select)[0].vm.$emit('update:modelValue', '/combat_trigger_dependencies/all_enemies');
    await flushPromises();

    expect(wrapper.emitted('update:draft').at(-1)[0][0]).toEqual({
      dependencyHrid: '/combat_trigger_dependencies/all_enemies',
      conditionHrid: '',
      comparatorHrid: '',
      value: 0,
    });
    wrapper.unmount();
  });

  it('blocks invalid saves and emits valid save and cancel actions', async () => {
    const wrapper = mountEditor({
      currentRules: [],
      draft: [
        {
          dependencyHrid: '/combat_trigger_dependencies/self',
          conditionHrid: '',
          comparatorHrid: '',
          value: 0,
        },
      ],
    });
    expect(buttonByText(wrapper, 'Save').attributes('disabled')).toBeDefined();

    await wrapper.setProps({ draft: [clone(VALID_RULE)] });
    await buttonByText(wrapper, 'Save').trigger('click');
    expect(wrapper.emitted('save').at(-1)[0]).toEqual([VALID_RULE]);

    await buttonByText(wrapper, 'Cancel').trigger('click');
    expect(wrapper.emitted('cancel')).toHaveLength(1);
    wrapper.unmount();
  });
});
