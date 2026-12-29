// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import FoodOptimizerPage from '../pages/FoodOptimizerPage.vue';
import { useSimulatorStore } from '../../stores/simulatorStore.js';
import { initI18n } from '../i18n/i18n.js';
import FoodOptimizerDetails from '../components/FoodOptimizerDetails.vue';
import { createFoodOptimizerReport } from '../../services/foodOptimizerSearch.js';
import {
  FOOD_OPTIMIZER_MAX_ROUNDS,
  FOOD_OPTIMIZER_MAX_STEP_PERCENT,
  FOOD_OPTIMIZER_MIN_ROUNDS,
  FOOD_OPTIMIZER_MIN_STEP_PERCENT,
  buildFoodCandidate,
  getFoodOptimizerCatalogHrids,
  getFoodOptimizerItems,
} from '../../services/foodOptimizerDomain.js';
import { snapshotFoodOptimizerInput } from '../../services/foodOptimizerSnapshot.js';

vi.mock('../../services/itemIconSprite.js', () => ({
  ensureItemIconSymbols: vi.fn(async () => {}),
  hasItemIconSymbol: () => false,
  itemIconHref: () => '#',
}));
// 弹窗内容默认 Teleport 到 body，模板测试改为内联渲染的开/关容器。
const baseModalStub = defineComponent({
  props: {
    open: { type: Boolean, default: false },
    title: { type: String, default: '' },
  },
  template: '<div v-if="open" role="dialog"><h2>{{ title }}</h2><slot /></div>',
});
const wrappers = [];
beforeAll(() => initI18n());
beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});
afterEach(() => {
  wrappers.forEach((wrapper) => wrapper.unmount());
  wrappers.length = 0;
  vi.restoreAllMocks();
});

async function mountPage(configure = () => {}) {
  const store = useSimulatorStore();
  configure(store);
  vi.spyOn(store, 'refreshFoodOptimizerPreview').mockImplementation(async () => {
    store.foodOptimizer.preview = {
      inputSignature: store.foodOptimizerInputSignature,
      totalCandidates: 100,
      resources: { maxHp: 110, maxMp: 110, foodSlots: 1 },
    };
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/food-optimizer', component: FoodOptimizerPage },
      { path: '/home', component: { template: '<div />' } },
    ],
  });
  await router.push('/food-optimizer');
  const wrapper = mount(FoodOptimizerPage, {
    global: { plugins: [router], stubs: { BaseModal: baseModalStub } },
  });
  wrappers.push(wrapper);
  await flushPromises();
  return { wrapper, store, router };
}

describe('food optimizer page', () => {
  it('labels reused reports and preserves their original statistics', async () => {
    const { wrapper, store } = await mountPage((current) => {
      const input = snapshotFoodOptimizerInput(current);
      const request = { ...input, inputSignature: current.foodOptimizerInputSignature };
      const report = createFoodOptimizerReport(request, [], 0);
      Object.assign(report, { complete: true, status: 'completed', fromCache: true });
      report.stats.completedRounds = 12;
      current.foodOptimizer.report = report;
      current.foodOptimizer.runtime.phase = 'completed';
    });
    expect(wrapper.get('[data-food-optimizer-report-reuse]').text()).toContain('本次无需重新模拟');
    expect(wrapper.get('[data-food-optimizer-report-reuse]').text()).toContain('统计来自原搜索');
    expect(wrapper.text()).toContain('已完成模拟轮数: 12');
    store.foodOptimizer.runtime.isRunning = true;
    await flushPromises();
    expect(wrapper.find('[data-food-optimizer-report-reuse]').exists()).toBe(false);
  });

  it('blocks labyrinth optimization and restores both zone and dungeon searches', async () => {
    const { wrapper, store } = await mountPage((current) => {
      current.setImportedProfileState('1', true);
      current.setSimulationMode('labyrinth');
    });
    const start = () => wrapper.findAll('button').find((button) => button.text().includes('开始搜索'));
    expect(start().element.disabled).toBe(true);
    expect(wrapper.text()).toContain('食物优化不支持迷宫，请选择普通地图或地下城。');
    // The preview stub deliberately supplies an old, matching preview. The page
    // must still avoid presenting it as a supported labyrinth search.
    expect(wrapper.findAll('dd').filter((entry) => entry.text() === '—')).toHaveLength(2);
    expect(wrapper.text()).not.toContain('110 / 110');

    for (const useDungeon of [false, true]) {
      store.setSimulationMode('zone');
      store.simulationSettings.useDungeon = useDungeon;
      await flushPromises();
      expect(start().element.disabled).toBe(false);
      expect(wrapper.text()).not.toContain('食物优化不支持迷宫');
      store.setSimulationMode('labyrinth');
      await flushPromises();
      expect(start().element.disabled).toBe(true);
    }
  });

  it('blocks old labyrinth results whether the target is stored in simulation or payload', async () => {
    const { wrapper, store } = await mountPage((current) => current.setImportedProfileState('1', true));
    const input = snapshotFoodOptimizerInput(store);
    const request = {
      ...input,
      inputSignature: store.foodOptimizerInputSignature,
      payload: { ...input.simulation, players: [{ hrid: 'player1', food: [null, null, null] }] },
    };
    const food = getFoodOptimizerItems({ maxHp: 110, maxMp: 110, thresholdStepPercent: 10 })[0];
    const candidate = buildFoodCandidate([{ ...food, threshold: 40 }]);
    for (const key of ['simulation', 'payload']) {
      const target = {
        ...request[key],
        zone: null,
        labyrinth: { labyrinthHrid: store.simulationSettings.labyrinthHrid, roomLevel: 40 },
      };
      const report = createFoodOptimizerReport({ ...request, [key]: target }, [food], 1);
      Object.assign(report, {
        complete: true,
        status: 'completed',
        baseline: { foodUsed: {}, costPerHour: 0, deaths: 0, ranOutOfMana: false },
        topResults: [{ ...candidate, foodUsed: {}, costPerHour: 0, savingsPerHour: 0, deaths: 0 }],
      });
      store.foodOptimizer.report = report;
      await flushPromises();

      expect(store.foodOptimizerReportStale, key).toBe(false);
      const apply = wrapper.findAll('button').find((button) => button.text().includes('应用方案'));
      expect(apply.element.disabled, key).toBe(true);
      expect(wrapper.text(), key).toContain('食物优化不支持迷宫，请选择普通地图或地下城。');
      expect(wrapper.get('[data-food-optimizer-open-scope]').element.disabled, key).toBe(false);

      store.foodOptimizer.report.request = request;
      await flushPromises();
      expect(apply.element.disabled, key).toBe(false);
      expect(wrapper.text(), key).not.toContain('食物优化不支持迷宫');
    }
  });

  it('keeps a stale report applicable and confirms before force-applying or restarting', async () => {
    let candidate;
    const { wrapper, store } = await mountPage((current) => {
      current.setImportedProfileState('1', true);
      const input = snapshotFoodOptimizerInput(current);
      const request = {
        ...input,
        inputSignature: current.foodOptimizerInputSignature,
        payload: { ...input.simulation, players: [{ hrid: 'player1', food: [null, null, null] }] },
      };
      const food = getFoodOptimizerItems({ maxHp: 110, maxMp: 110, thresholdStepPercent: 10 })[0];
      candidate = buildFoodCandidate([{ ...food, threshold: 40 }]);
      const report = createFoodOptimizerReport(request, [food], 1);
      Object.assign(report, {
        complete: true,
        status: 'completed',
        baseline: { foodUsed: {}, costPerHour: 0, deaths: 0, ranOutOfMana: false },
        topResults: [
          {
            ...candidate,
            feasible: true,
            roundsCompleted: request.rounds,
            foodUsed: {},
            costPerHour: 0,
            savingsPerHour: 0,
            deaths: 0,
          },
        ],
      });
      current.foodOptimizer.report = report;
    });
    // 改设置让报告过期：按钮不再置灰，点击后弹确认框。
    expect(store.setFoodOptimizerSettings({ rounds: 2 })).toBe(true);
    await flushPromises();
    expect(store.foodOptimizerReportStale).toBe(true);
    const apply = wrapper.findAll('button').find((button) => button.text().includes('应用方案'));
    expect(apply.element.disabled).toBe(false);

    const dialog = () => wrapper.find('[data-food-optimizer-stale-apply]');
    await apply.trigger('click');
    expect(dialog().exists()).toBe(true);
    expect(wrapper.text()).toContain('报告已过期');
    expect(store.foodOptimizer.report.appliedSignature).toBeNull();

    // 取消：关闭弹窗且不应用。
    await wrapper.get('[data-food-optimizer-stale-cancel]').trigger('click');
    expect(dialog().exists()).toBe(false);
    expect(store.foodOptimizer.report.appliedSignature).toBeNull();

    // 重新搜索：关闭弹窗并触发一次新搜索。
    const startSpy = vi.spyOn(store, 'startFoodOptimizer').mockImplementation(async () => {});
    await apply.trigger('click');
    await wrapper.get('[data-food-optimizer-stale-restart]').trigger('click');
    expect(startSpy).toHaveBeenCalledOnce();
    expect(dialog().exists()).toBe(false);

    // 仍要应用：以 force 应用过期报告。
    startSpy.mockRestore();
    await apply.trigger('click');
    await wrapper.get('[data-food-optimizer-stale-apply]').trigger('click');
    expect(dialog().exists()).toBe(false);
    expect(store.foodOptimizer.report.appliedSignature).toBe(candidate.signature);
    expect(store.activePlayer.food[0]).toBe(candidate.food[0]);
  });

  it('shows shared food usage only once when the baseline repeats an item in multiple slots', () => {
    const slots = [0, 2].map((slotIndex) => ({ hrid: '/items/donut', slotIndex, price: 5, triggers: [] }));
    const wrapper = mount(FoodOptimizerDetails, { props: { slots, usage: { '/items/donut': 4 }, hours: 2 } });
    wrappers.push(wrapper);
    expect(wrapper.findAll('tbody tr')).toHaveLength(1);
    const cells = wrapper.findAll('tbody td');
    expect(cells[0].text()).toBe('1, 3');
    expect(cells[4].text()).toBe('4');
    expect(cells[5].text()).toBe('10');
  });
  it('requires valid inputs before opening the default scope with all foods selected', async () => {
    const { wrapper, store } = await mountPage();
    const start = wrapper.get('[data-food-optimizer-open-scope]');
    expect(wrapper.text()).toContain('尚未导入');
    expect(wrapper.find('a').attributes('href')).toBe('/home');
    expect(start.element.disabled).toBe(true);

    store.setImportedProfileState('1', true);
    await flushPromises();
    expect(start.element.disabled).toBe(false);
    const inputs = wrapper.findAll('input[type="number"]');
    expect(inputs).toHaveLength(2);
    expect(inputs.map((input) => input.attributes('min'))).toEqual([
      String(FOOD_OPTIMIZER_MIN_STEP_PERCENT),
      String(FOOD_OPTIMIZER_MIN_ROUNDS),
    ]);
    expect(inputs.map((input) => input.attributes('max'))).toEqual([
      String(FOOD_OPTIMIZER_MAX_STEP_PERCENT),
      String(FOOD_OPTIMIZER_MAX_ROUNDS),
    ]);
    expect(inputs[0].element.value).toBe('10');
    expect(inputs[1].element.value).toBe('1');
    // 默认 1 轮是产品口径，页面必须同时披露“结论只由单次抽样证明”。
    expect(store.foodOptimizer.settings.rounds).toBe(1);
    const hint = wrapper.get('[data-food-optimizer-rounds-hint]').text();
    expect(hint).toContain('重复次数越少');
    expect(hint).toContain('单次抽样');

    await inputs[0].setValue('15');
    expect(store.foodOptimizer.settings.thresholdStepPercent).toBe(15);
    await inputs[0].setValue('1.5');
    await flushPromises();
    expect(inputs[0].attributes('aria-invalid')).toBe('true');
    expect(start.element.disabled).toBe(true);

    await inputs[0].setValue('10');
    await start.trigger('click');
    await flushPromises();
    const items = wrapper.findAll('[data-food-optimizer-scope-item]');
    expect(items.length).toBeGreaterThan(2);
    expect(items.every((box) => box.element.checked)).toBe(true);
  });

  it('opens the food scope dialog before starting and searches with the chosen foods', async () => {
    const catalog = getFoodOptimizerCatalogHrids();
    const equipped = [catalog[0], catalog[1]];
    const { wrapper, store } = await mountPage((current) => {
      current.setImportedProfileState('1', true);
      current.activePlayer.food = [equipped[0], null, equipped[1]];
    });
    const start = vi.spyOn(store, 'startFoodOptimizer').mockImplementation(() => {});
    const scopeItems = () => wrapper.findAll('[data-food-optimizer-scope-item]');
    const checkedHrids = () =>
      scopeItems()
        .filter((box) => box.element.checked)
        .map((box) => box.attributes('data-food-optimizer-scope-item'));
    const scopeButton = (text) => wrapper.findAll('button').find((button) => button.text().includes(text));

    expect(wrapper.find('[data-food-optimizer-scope-item]').exists()).toBe(false);
    await wrapper.get('[data-food-optimizer-open-scope]').trigger('click');
    await flushPromises();

    // 新用户（未保存过范围）默认只勾选当前佩戴的食物：快照层把 null 解析为
    // 装备∩目录，页面标签与弹窗勾选同口径，且解析结果不落盘。
    expect(scopeItems().length).toBeGreaterThan(equipped.length);
    expect(checkedHrids().sort()).toEqual([...equipped].sort());
    expect(wrapper.get('[data-food-optimizer-scope-summary]').text()).toContain(`已选 ${equipped.length}`);
    expect(wrapper.get('[data-food-optimizer-scope]').text()).toBe(`${equipped.length}/${scopeItems().length}`);
    expect(wrapper.text()).toContain('默认只勾选当前佩戴的食物');
    expect(wrapper.text()).toContain('当前佩戴');
    expect(store.foodOptimizer.settings.foodHrids).toBeNull();
    const total = scopeItems().length;

    // 恢复生命值与恢复法力值分列成组，每组带自己的计数、全选/清空与食物图标（缺图标时用占位图标）。
    const hpGroup = wrapper.get('[data-food-optimizer-scope-group="hp"]');
    const mpGroup = wrapper.get('[data-food-optimizer-scope-group="mp"]');
    const groupItems = (group) => group.findAll('[data-food-optimizer-scope-item]');
    expect(groupItems(hpGroup).length).toBeGreaterThan(0);
    expect(groupItems(mpGroup).length).toBeGreaterThan(0);
    expect(hpGroup.text()).toContain('恢复生命值');
    expect(mpGroup.text()).toContain('恢复法力值');
    expect(groupItems(hpGroup).length + groupItems(mpGroup).length).toBe(scopeItems().length);
    expect(hpGroup.findAll('svg').length).toBe(groupItems(hpGroup).length);

    // 组内交互、清空校验与确认搜索的既有行为保持不变。
    await scopeButton('全选').trigger('click');
    await flushPromises();
    expect(scopeItems().every((box) => box.element.checked)).toBe(true);
    expect(hpGroup.text()).toContain(`已选 ${groupItems(hpGroup).length}/${groupItems(hpGroup).length}`);
    await groupItems(hpGroup)[0].setValue(false);
    await flushPromises();
    expect(hpGroup.text()).toContain(`已选 ${groupItems(hpGroup).length - 1}/${groupItems(hpGroup).length}`);
    expect(hpGroup.findAll('button').find((button) => button.text().includes('清空')).element.disabled).toBe(false);
    await hpGroup
      .findAll('button')
      .find((button) => button.text().includes('全选'))
      .trigger('click');
    await flushPromises();
    expect(groupItems(hpGroup).every((box) => box.element.checked)).toBe(true);

    await scopeButton('清空').trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-food-optimizer-scope-start]').element.disabled).toBe(true);
    expect(wrapper.text()).toContain('请至少选择一种食物。');

    await scopeButton('全选').trigger('click');
    await flushPromises();
    expect(scopeItems().every((box) => box.element.checked)).toBe(true);

    await scopeItems()[0].setValue(false);
    await flushPromises();
    const kept = scopeItems()
      .slice(1)
      .map((box) => box.attributes('data-food-optimizer-scope-item'));
    expect(kept.length).toBeGreaterThan(0);
    await wrapper.get('[data-food-optimizer-scope-start]').trigger('click');
    await flushPromises();

    // 存储口径按目录顺序归一化，与弹窗里的分组展示顺序无关。
    expect([...store.foodOptimizer.settings.foodHrids].sort()).toEqual([...kept].sort());
    expect(wrapper.find('[data-food-optimizer-scope-item]').exists()).toBe(false);
    expect(start).toHaveBeenCalledOnce();
    expect(wrapper.get('[data-food-optimizer-scope]').text()).toBe(`${kept.length}/${total}`);

    // 再次打开恢复上次保存的范围：与页面「食物范围」标签同口径，不再静默改回装备集。
    await wrapper.get('[data-food-optimizer-open-scope]').trigger('click');
    await flushPromises();
    expect(checkedHrids().sort()).toEqual([...kept].sort());
    expect(wrapper.get('[data-food-optimizer-scope-summary]').text()).toContain(`已选 ${kept.length}`);

    // 显式全选需保留完整数组。重开时不能回退到只勾选装备的食物。
    await scopeButton('全选').trigger('click');
    await wrapper.get('[data-food-optimizer-scope-start]').trigger('click');
    await flushPromises();
    expect(store.foodOptimizer.settings.foodHrids).toEqual(catalog);
    await wrapper.get('[data-food-optimizer-open-scope]').trigger('click');
    await flushPromises();
    expect(checkedHrids().sort()).toEqual([...catalog].sort());
  });

  it('labels deaths by report rounds and filtering, falling back for legacy reports', async () => {
    const { wrapper, store } = await mountPage((current) => current.setImportedProfileState('1', true));
    const food = getFoodOptimizerItems({ maxHp: 110, maxMp: 110, thresholdStepPercent: 10 })[0];
    const candidate = buildFoodCandidate([{ ...food, threshold: 40 }]);
    store.foodOptimizer.runtime.phase = 'completed';

    for (const { rounds, deaths, requireZeroDeaths } of [
      { rounds: 1, deaths: 0, requireZeroDeaths: true },
      { rounds: 1, deaths: 0, requireZeroDeaths: false },
      { rounds: 2, deaths: 1, requireZeroDeaths: false },
    ]) {
      store.setFoodOptimizerSettings({ rounds, requireZeroDeaths });
      const input = snapshotFoodOptimizerInput(store);
      const request = {
        ...input,
        inputSignature: store.foodOptimizerInputSignature,
        payload: { ...input.simulation, players: [{ hrid: 'player1', food: [null, null, null] }] },
      };
      const report = createFoodOptimizerReport(request, [food], 1);
      Object.assign(report, {
        complete: true,
        status: 'completed',
        baseline: { foodUsed: {}, costPerHour: 12, deaths, ranOutOfMana: false },
        topResults: [{ ...candidate, foodUsed: {}, costPerHour: 10, savingsPerHour: 2, deaths }],
      });
      // 旧报告没有该字段：按未启用处理，与引擎的缺失回落一致。
      if (!requireZeroDeaths) delete report.request.requireZeroDeaths;
      store.foodOptimizer.report = report;
      await flushPromises();

      // 「累计死亡」是各轮死亡数之和：标签必须写明轮数；rounds=1 时还要在榜单旁披露
      // 单条抽样风险，避免用户按 0 死落地、提高重复次数复核时被翻案。
      expect(wrapper.text()).toContain(`累计死亡（${rounds} 轮抽样之和）`);
      const hint = wrapper.find('[data-food-optimizer-single-round-deaths-hint]');
      expect(hint.exists(), 'rounds=' + rounds).toBe(rounds === 1);
      if (rounds === 1) expect(hint.text()).toContain('单条抽样');

      const note = wrapper.find('[data-food-optimizer-zero-deaths-report-hint]');
      expect(note.exists()).toBe(requireZeroDeaths);
      if (requireZeroDeaths) {
        expect(note.text()).toContain('排除有死亡的方案');
        expect(note.text()).toContain('累计死亡为 0');
      }
    }

    const { request, baseline } = store.foodOptimizer.report;
    const legacy = createFoodOptimizerReport({ ...request }, [], 0);
    delete legacy.request.rounds;
    store.foodOptimizer.report = {
      ...legacy,
      complete: true,
      status: 'completed',
      baseline: { ...baseline, deaths: 0 },
    };
    await flushPromises();

    // 旧报告/异常请求缺 rounds 时退回原标签，不显示带轮数文案与单轮提示。
    expect(wrapper.find('[data-food-optimizer-single-round-deaths-hint]').exists()).toBe(false);
    expect(wrapper.text()).toContain('累计死亡');
    expect(wrapper.text()).not.toContain('轮抽样之和');
  });

  it('persists zero-death filtering, locks controls during search and keeps the search running on unmount', async () => {
    const { wrapper, store } = await mountPage();
    const box = () => wrapper.get('[data-food-optimizer-zero-deaths]');
    expect(box().element.checked).toBe(false);
    expect(wrapper.find('[data-food-optimizer-zero-deaths-hint]').exists()).toBe(false);

    await box().setValue(true);
    await flushPromises();
    expect(store.foodOptimizer.settings.requireZeroDeaths).toBe(true);
    expect(JSON.parse(localStorage.getItem('mwi.foodOptimizer.settings.v1')).requireZeroDeaths).toBe(true);
    expect(wrapper.get('[data-food-optimizer-zero-deaths-hint]').text()).toContain('累计死亡');

    const stop = vi.spyOn(store, 'stopFoodOptimizer');
    store.foodOptimizer.runtime.isRunning = true;
    await flushPromises();
    expect(box().element.disabled).toBe(true);
    expect(wrapper.find('select').element.disabled).toBe(true);
    expect(wrapper.get('[data-food-optimizer-search-mode]').element.disabled).toBe(true);
    expect(wrapper.findAll('input[type="number"]').every((input) => input.element.disabled)).toBe(true);
    wrapper.unmount();
    wrappers.length = 0;
    expect(stop).not.toHaveBeenCalled();
    expect(store.foodOptimizer.runtime.isRunning).toBe(true);
  });

  it('persists the change from top 10 to complete and unlocks each mode after stopping', async () => {
    const { wrapper, store } = await mountPage();
    const stop = vi.spyOn(store, 'stopFoodOptimizer');
    const mode = wrapper.get('[data-food-optimizer-search-mode]');
    expect(mode.element.value).toBe('top10');
    expect(mode.find('option[value="top10"]').text()).toBe('精确前 10（推荐）');
    expect(wrapper.get('[data-food-optimizer-mode-hint]').text()).toContain('精确找出');

    async function stopSearch(searchMode) {
      stop.mockClear();
      store.foodOptimizer.runtime.isRunning = true;
      store.foodOptimizer.runtime.phase = 'searching';
      await flushPromises();
      expect(mode.element.disabled).toBe(true);
      await wrapper
        .findAll('button')
        .find((button) => button.text().includes('停止搜索'))
        .trigger('click');
      await flushPromises();

      expect(stop).toHaveBeenCalledOnce();
      expect(store.foodOptimizer.runtime.isRunning).toBe(false);
      expect(store.foodOptimizer.runtime.phase).toBe('cancelled');
      expect(mode.element.disabled).toBe(false);
      expect(mode.element.value).toBe(searchMode);
    }

    await stopSearch('top10');
    await mode.setValue('complete');
    await flushPromises();
    expect(store.foodOptimizer.settings.searchMode).toBe('complete');
    expect(JSON.parse(localStorage.getItem('mwi.foodOptimizer.settings.v1')).searchMode).toBe('complete');
    expect(wrapper.get('[data-food-optimizer-mode-hint]').text()).toContain('统计全部候选的可行性');
    expect(store.foodOptimizer.preview.totalCandidates).toBe(100);
    await stopSearch('complete');
  });

  it('keeps top-10 counts across cancellation and mode changes', async () => {
    const { wrapper, store } = await mountPage((current) => {
      current.setImportedProfileState('1', true);
      const input = snapshotFoodOptimizerInput(current);
      const request = {
        ...input,
        inputSignature: current.foodOptimizerInputSignature,
        payload: { ...input.simulation, players: [{ hrid: 'player1', food: [null, null, null] }] },
      };
      const food = getFoodOptimizerItems({ maxHp: 110, maxMp: 110, thresholdStepPercent: 10 })[0];
      const candidate = buildFoodCandidate([{ ...food, threshold: 40 }]);
      const report = createFoodOptimizerReport(request, [food], 1);
      Object.assign(report, {
        complete: true,
        status: 'completed',
        baseline: { foodUsed: {}, costPerHour: 15, deaths: 0, ranOutOfMana: false },
        topResults: [{ ...candidate, foodUsed: {}, costPerHour: 10, savingsPerHour: 5, deaths: 0 }],
      });
      Object.assign(report.stats, {
        totalCandidates: 100,
        completedCandidates: 100,
        simulatedCandidates: 10,
        reusedCandidates: 5,
        skippedCandidates: 5,
        prunedCandidates: 80,
        feasibleCandidates: 14,
        rejectedMana: 4,
        rejectedDeaths: 2,
      });
      current.foodOptimizer.report = report;
      current.foodOptimizer.runtime.phase = report.status;
    });

    expect(wrapper.get('[data-food-optimizer-pruned-count]').text()).toBe('已排除无法入榜: 80');
    expect(wrapper.text()).toContain('已确认可行: 14');
    expect(wrapper.get('[data-food-optimizer-stats-hint]').text()).toContain('不代表可行方案总数');
    expect(wrapper.text()).not.toContain('所有可行方案都参与排名');
    const incomplete = () => wrapper.findAll('h3').some((heading) => heading.text().includes('搜索未完成'));
    expect(incomplete()).toBe(false);
    Object.assign(store.foodOptimizer.report, { complete: false, status: 'cancelled' });
    store.foodOptimizer.runtime.phase = 'cancelled';
    await flushPromises();
    expect(incomplete()).toBe(true);
    expect(wrapper.text()).toContain('已确认可行: 14');

    await wrapper.get('[data-food-optimizer-search-mode]').setValue('complete');
    await flushPromises();

    expect(store.foodOptimizer.settings.searchMode).toBe('complete');
    expect(store.foodOptimizer.report.request.searchMode).toBe('top10');
    expect(wrapper.get('[data-food-optimizer-pruned-count]').text()).toBe('已排除无法入榜: 80');
    expect(wrapper.get('[data-food-optimizer-stats-hint]').text()).toContain('不代表可行方案总数');
  });

  it('shows composition screening as a separate phase with accurate counts', async () => {
    const { wrapper, store } = await mountPage();
    store.foodOptimizer.report = createFoodOptimizerReport(
      { rounds: 3, inputSignature: store.foodOptimizerInputSignature },
      [],
      0,
    );
    Object.assign(store.foodOptimizer.report.stats, {
      totalCompositions: 100,
      screenedCompositions: 25,
      passedCompositions: 7,
      completedCandidates: 48,
      simulatedCandidates: 25,
      skippedCandidates: 15,
      reusedCandidates: 8,
      reusedRounds: 12,
    });
    Object.assign(store.foodOptimizer.runtime, { phase: 'screening', isRunning: true, progress: 0.1 });
    await flushPromises();
    expect(wrapper.text()).toContain('预筛选食物组合');
    expect(wrapper.text()).toMatch(/已预筛选组合: 25\s*\/\s*100/);
    expect(wrapper.text()).toContain('默认阈值通过组合: 7');
    expect(wrapper.text()).toContain('已模拟方案: 25');
    expect(wrapper.text()).toContain('无效方案提前排除: 15');
    expect(wrapper.text()).toContain('可行方案复用: 8');
    expect(wrapper.text()).toContain('单轮结果复用: 12');
    expect(wrapper.text()).toContain('所有可行方案都参与排名');
    expect(wrapper.find('[data-food-optimizer-pruned-count]').exists()).toBe(false);
    expect(wrapper.find('progress').element.value).toBe(0.1);
    expect(wrapper.text()).not.toContain('安全筛选跳过');
  });
});
