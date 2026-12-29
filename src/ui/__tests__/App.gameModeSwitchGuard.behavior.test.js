// @vitest-environment jsdom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import MarketPriceIndicator from '../components/MarketPriceIndicator.vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import App from '../App.vue';
import { useSimulatorStore } from '../../stores/simulatorStore.js';
import { GAME_MODE_IRONCOW, GAME_MODE_STANDARD } from '../../services/gameMode.js';
import {
  hasBudgetOptimizerRunInProgress,
  registerBudgetOptimizerRun,
  unregisterBudgetOptimizerRun,
} from '../../services/budgetOptimizerRunRegistry.js';
import { setDungeonCalculatorRunInFlight } from '../../services/simulatorRunConflicts.js';
import {
  hasTriggerOptimizerRunInProgress,
  registerTriggerOptimizerRun,
  unregisterTriggerOptimizerRun,
} from '../../services/triggerOptimizerRunRegistry.js';
import i18next, { initI18n } from '../i18n/i18n.js';
import itemDetailMap from '../../combatsimulator/data/itemDetailMap.json';
import { MARKET_PRICE_REFRESH_ATTEMPT_COOLDOWN_MS } from '../../services/marketPriceService.js';

// 行为级验证：顶栏模式切换（标准 / 铁牛）的运行态闸门。
// ① 忙窗拦截：仅完整版 isSimulationBusy 可见的运行窗口（预算优化注册表登记中，响应式
//    清单不命中、disabled 展示失真为可点）下点击模式按钮不发生切换；
// ② 对照：无忙窗时同一按钮正常切换到铁牛模式（兜底不得误杀正常路径）；
// ③ 计算器运行态（响应式锚点）下按钮真实禁用：disabled 出现、点击不切换，复位后恢复；
// ④ 单向锁定回归：铁牛态即使存在运行残留，也必须始终能切回标准（防锁死）。
// jsdom 局限：不计算 CSS 层叠，无法真实模拟「元素被遮罩遮挡后点击落空」的点击路径，
// 铁牛态占位对顶栏的视觉覆盖等场景不在本文件覆盖范围；断言只看事件绑定与 store 状态。

const EmptyPage = { template: '<div />' };

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/:pathMatch(.*)*',
        name: 'home',
        component: EmptyPage,
        meta: { navLabelKey: 'home', navGroup: 'simulation', navOrder: 1 },
      },
    ],
  });
}

async function mountApp({ withPlayer = false, ironcow = false } = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const simulator = useSimulatorStore();
  // 延迟初始化仍然执行，但不会触发真实请求。
  simulator.ensureMarketPricesLoaded = vi.fn();
  simulator.ensureAbilityUpgradeReferenceDataLoaded = vi.fn();
  const player = withPlayer ? setupWeaponPlayer(simulator) : null;
  if (ironcow) simulator.setGameMode(GAME_MODE_IRONCOW);
  // 假时钟只推进防抖定时器，先加载异步计分模块，再观测挂载时的刷新。
  if (withPlayer) await import('../../services/assetScoreService.js');
  const refreshSpy = ironcow ? vi.spyOn(simulator, 'refreshAssetScores') : null;

  const router = createTestRouter();
  await router.push('/home');
  await router.isReady();
  const wrapper = mount(App, { global: { plugins: [pinia, router] } });
  if (withPlayer) await settleAssetScoreRefresh();
  return { wrapper, simulator, player, refreshSpy };
}

beforeAll(() => initI18n());
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('App 顶栏模式切换运行态闸门行为', () => {
  it('预算和触发器优化器登记运行时阻止切换，注销后恢复', async () => {
    const { wrapper, simulator } = await mountApp();
    try {
      for (const [register, isRunning, unregister] of [
        [registerBudgetOptimizerRun, hasBudgetOptimizerRunInProgress, unregisterBudgetOptimizerRun],
        [registerTriggerOptimizerRun, hasTriggerOptimizerRunInProgress, unregisterTriggerOptimizerRun],
      ]) {
        expect(simulator.gameMode).toBe(GAME_MODE_STANDARD);
        const run = register({ cancelRequested: false });
        try {
          expect(isRunning()).toBe(true);
          // 注册表不是响应式状态，按钮可以点击，事件处理器必须复查。
          const toggle = wrapper.get('[data-game-mode-toggle]');
          expect(toggle.attributes('disabled')).toBeUndefined();
          await toggle.trigger('click');
          expect(simulator.gameMode).toBe(GAME_MODE_STANDARD);
          expect(wrapper.get('p.text-warning').text()).toBe(i18next.t('common:vue.app.gameModeSwitchLocked'));
        } finally {
          unregister(run);
        }
        expect(isRunning()).toBe(false);
        await wrapper.get('[data-game-mode-toggle]').trigger('click');
        expect(simulator.gameMode).toBe(GAME_MODE_IRONCOW);
        simulator.setGameMode(GAME_MODE_STANDARD);
        await nextTick();
      }
    } finally {
      wrapper.unmount();
    }
  });

  it('响应式忙碌状态阻止切入铁牛模式，但不阻止切回标准模式', async () => {
    const { wrapper, simulator } = await mountApp();

    async function checkLock(source, setBusy) {
      expect(simulator.gameMode, source).toBe(GAME_MODE_STANDARD);
      setBusy(true);
      try {
        await nextTick();
        const toggle = wrapper.get('[data-game-mode-toggle]');
        expect(toggle.attributes('disabled'), source).toBeDefined();
        expect(toggle.attributes('title'), source).toBe(toggle.attributes('aria-label'));
        await toggle.trigger('click');
        expect(simulator.gameMode, source).toBe(GAME_MODE_STANDARD);
      } finally {
        setBusy(false);
      }
      await nextTick();
      const unlocked = wrapper.get('[data-game-mode-toggle]');
      expect(unlocked.attributes('disabled'), source).toBeUndefined();
      await unlocked.trigger('click');
      expect(simulator.gameMode, source).toBe(GAME_MODE_IRONCOW);
      simulator.setGameMode(GAME_MODE_STANDARD);
      await nextTick();
    }

    try {
      expect(hasBudgetOptimizerRunInProgress()).toBe(false);
      const toggle = wrapper.get('[data-game-mode-toggle]');
      expect(toggle.get('[data-game-mode-icon]').attributes('data-game-mode-icon')).toBe('standard');
      expect(toggle.text()).toContain(i18next.t('common:vue.app.gameModeStandard'));
      expect(toggle.attributes('aria-label')).toBe(i18next.t('common:vue.app.switchToIroncowMode'));
      expect(toggle.attributes('disabled')).toBeUndefined();
      await toggle.trigger('click');
      expect(simulator.gameMode).toBe(GAME_MODE_IRONCOW);
      expect(toggle.get('[data-game-mode-icon]').attributes('data-game-mode-icon')).toBe('ironcow');
      expect(toggle.classes()).toContain('text-primary');
      expect(toggle.text()).toContain(i18next.t('common:vue.app.gameModeIroncow'));
      expect(toggle.attributes('aria-label')).toBe(i18next.t('common:vue.app.switchToStandardMode'));
      simulator.runtime.isRunning = true;
      await nextTick();
      await wrapper.get('[data-game-mode-toggle]').trigger('click');
      expect(simulator.gameMode).toBe(GAME_MODE_STANDARD);
      simulator.runtime.isRunning = false;
      await nextTick();

      await checkLock('手动模拟运行', (busy) => {
        simulator.runtime.isRunning = busy;
      });
      // 下列状态独立生效，主运行标记始终为假。
      await checkLock('手动模拟动态导入', (busy) => {
        simulator.runtime.preparing = busy;
      });
      await checkLock('地下城计算器', setDungeonCalculatorRunInFlight);
      await checkLock('触发器优化器换难度复核', (busy) => {
        simulator.triggerOptimizer.runtime.robustness.isRunning = busy;
      });
      await checkLock('触发器优化器追加复验', (busy) => {
        simulator.triggerOptimizer.runtime.verifyAppend.isRunning = busy;
      });
      await checkLock('触发器优化器停止收尾', (busy) => {
        simulator.triggerOptimizer.runtime.serviceRunInFlight = busy;
      });
      simulator.budgetOptimizer.runtime.isRunning = false;
      await checkLock('预算优化停止收尾', (busy) => {
        simulator.budgetOptimizer.runtime.serviceRunInFlight = busy;
      });
    } finally {
      wrapper.unmount();
    }
  });
});

function setupWeaponPlayer(simulator) {
  // 与 simulatorStore.test.js 的 refreshAssetScores 夹具同款：动态取有卖店价的
  // 物品做武器（带就地守卫，防参考数据漂移时静默空转）。
  const vendorPricedEntry = Object.entries(itemDetailMap).find(([, item]) => Number(item?.sellPrice || 0) > 0);
  expect(vendorPricedEntry).toBeTruthy();
  const weaponHrid = String(vendorPricedEntry[0]);
  const player = simulator.players.find((entry) => String(entry.id) === String(simulator.activePlayerId));
  player.equipment.weapon = { itemHrid: weaponHrid, enhancementLevel: 0 };
  // 行情可用（lastFetchedAt > 0 → pricingReady=true → refreshAssetScores 恒重算路径，
  // 触发计数不被「行情不可用分支的签名守卫短路」掩盖）。
  simulator.pricing.lastFetchedAt = Date.now();
  simulator.pricing.marketItemValues = { [weaponHrid]: { 0: 100, 1: 500 } };
  return player;
}

async function settleAssetScoreRefresh() {
  for (let flush = 0; flush < 20; flush += 1) {
    await Promise.resolve();
  }
}

async function flushScoreDebounce() {
  await vi.advanceTimersByTimeAsync(300);
  await settleAssetScoreRefresh();
}

describe('App 资产分触发向量行为', () => {
  it('改名不重算资产分，装备和行情触发防抖，切入铁牛模式取消待执行的刷新', async () => {
    const { wrapper, simulator, player } = await mountApp({ withPlayer: true });

    // onMounted 初算发生在 spy 之前 → 计数从 0 起，断言纯净。
    const initial = player.assetScore;
    expect(initial).not.toBeNull();
    expect(initial.items.equipment[0].enhancementLevel).toBe(0);

    const refreshSpy = vi.spyOn(simulator, 'refreshAssetScores');
    expect(refreshSpy).not.toHaveBeenCalled();

    // 名称不在签名向量与行情引用元组的依赖内——deep watch 时代该输入会触发
    // 全量遍历 + 空转重算（等值守卫挡写回），新触发面下必须零触发。
    player.name = 'Renamed Player';
    await nextTick();
    await vi.advanceTimersByTimeAsync(300);
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(player.assetScore).toBe(initial);

    // ① 配置变化（强化等级 0 → 1，签名向量依赖）。
    player.equipment.weapon.enhancementLevel = 1;
    await nextTick();
    await flushScoreDebounce();
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    // 重算写回携带新等级与官方估算值的快照（marketItemValues[weaponHrid][1] = 500）。
    expect(player.assetScore).not.toBe(initial);
    expect(player.assetScore.items.equipment[0].enhancementLevel).toBe(1);
    expect(player.assetScore.items.equipment[0].value).toBe(500);

    // ② 行情引用变化（透传合并的「整体替换引用」写点形态，1 档价值 500 → 900）。
    simulator.pricing.marketItemValues = {
      ...simulator.pricing.marketItemValues,
      [player.equipment.weapon.itemHrid]: { 0: 100, 1: 900 },
    };
    await nextTick();
    await flushScoreDebounce();
    expect(refreshSpy).toHaveBeenCalledTimes(2);
    expect(player.assetScore).not.toBe(initial);
    expect(player.assetScore.items.equipment[0].value).toBe(900);

    refreshSpy.mockClear();
    const stable = player.assetScore;

    // 标准态触发一次排程（250ms 防抖，尚未到期）。
    player.equipment.weapon.enhancementLevel = 0;
    await nextTick();

    // 在防抖到期前切铁牛：触发向量里的 isIroncowMode 依赖会重跑 watch。修复前
    // 提前返回跳过 clearTimeout，残留定时器仍会执行一次全量资产分重算。
    simulator.setGameMode(GAME_MODE_IRONCOW);
    await nextTick();
    await flushScoreDebounce();
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(player.assetScore).toBe(stable);

    // 切回标准态仍由模式依赖补一次防抖重算（清理不得误杀切回补偿）。
    simulator.setGameMode(GAME_MODE_STANDARD);
    await nextTick();
    await flushScoreDebounce();
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(player.assetScore).not.toBe(stable);
    expect(player.assetScore.items.equipment[0].enhancementLevel).toBe(0);

    wrapper.unmount();
  });

  it('铁牛态启动不拉行情也不初算资产分，切回标准态重算且遵守行情冷却', async () => {
    const { wrapper, simulator, player, refreshSpy } = await mountApp({ withPlayer: true, ironcow: true });

    // 铁牛态主内容区已放行首页（数据导入入口），其余页才是占位；行情消费方仍
    // 全部卸载：市场价指示器与顶栏资产分徽章均不挂载。
    expect(wrapper.find('[data-ironcow-placeholder]').exists()).toBe(false);

    // 推进延迟初始化窗口（requestIdleCallback timeout 1200 与 setTimeout 60 两条
    // 路径都覆盖）：行情强制拉取被门控跳过，而升级参考数据加载仍照常执行——后者
    // 是本断言的非空洞对照（证明延迟初始化确实已经跑到）。
    await vi.advanceTimersByTimeAsync(1500);
    await settleAssetScoreRefresh();
    expect(simulator.ensureAbilityUpgradeReferenceDataLoaded).toHaveBeenCalled();
    expect(simulator.ensureMarketPricesLoaded).not.toHaveBeenCalled();
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(player.assetScore).toBeNull();

    // 刚尝试过拉取，切回标准态只补算资产分。
    simulator.setGameMode(GAME_MODE_STANDARD);
    await nextTick();
    await flushScoreDebounce();
    expect(simulator.ensureMarketPricesLoaded).not.toHaveBeenCalled();
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(player.assetScore).not.toBeNull();

    // 再次切回时行情已过冷却窗，应补拉一次。
    simulator.setGameMode(GAME_MODE_IRONCOW);
    await nextTick();
    refreshSpy.mockClear();
    simulator.pricing.lastFetchedAt = Date.now() - MARKET_PRICE_REFRESH_ATTEMPT_COOLDOWN_MS - 1;
    simulator.setGameMode(GAME_MODE_STANDARD);
    await nextTick();
    await flushScoreDebounce();
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(player.assetScore).not.toBeNull();

    expect(simulator.ensureMarketPricesLoaded).toHaveBeenCalledTimes(1);
    expect(simulator.ensureMarketPricesLoaded).toHaveBeenCalledWith(true);

    wrapper.unmount();
  });
});

const ERROR_DETAIL = 'Fetch market prices failed.';

function mountIndicator(marketTimestamp = Math.floor(Date.now() / 1000)) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const simulator = useSimulatorStore();
  // 组件唯一数据动作是点击触发的 ensureMarketPricesLoaded(true)，这里打桩控制成败。
  simulator.ensureMarketPricesLoaded = vi.fn();
  simulator.pricing.marketTimestamp = marketTimestamp;
  simulator.pricing.error = '';
  const wrapper = mount(MarketPriceIndicator, { global: { plugins: [pinia] } });
  return { wrapper, simulator };
}

function getMarketButton(wrapper) {
  return wrapper.find('[data-market-price-indicator]');
}

describe('MarketPriceIndicator 刷新状态与冷却', () => {
  it('后台首次拉取失败时展示缺失和错误详情，重试时清除失败状态', async () => {
    const { wrapper, simulator } = mountIndicator(0);
    simulator.pricing.error = ERROR_DETAIL;
    await wrapper.vm.$nextTick();

    const button = getMarketButton(wrapper);
    expect(button.text()).toContain('刷新失败');
    expect(wrapper.html()).toContain('text-destructive');
    expect(button.attributes('title')).toContain('未获取市场数据');
    expect(button.attributes('title')).toContain(ERROR_DETAIL);
    expect(button.attributes('aria-label')).toBeTruthy();
    const status = wrapper.get('[role="status"]');
    expect(status.text()).toContain(ERROR_DETAIL);
    expect(button.element.contains(status.element)).toBe(false);

    simulator.pricing.error = '';
    simulator.pricing.isLoading = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.html()).not.toContain('text-destructive');
    expect(button.text()).toContain('市场数据刷新中');
    expect(status.text()).toContain('市场数据刷新中');
    expect(button.attributes('aria-busy')).toBe('true');
    expect(button.element.disabled).toBe(true);
    await button.trigger('click');
    expect(simulator.ensureMarketPricesLoaded).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('刷新失败后允许立即重试：第二次点击真实发起第二次拉取', async () => {
    const { wrapper, simulator } = mountIndicator();
    const stub = simulator.ensureMarketPricesLoaded.mockImplementation(async () => {
      simulator.pricing.error = ERROR_DETAIL;
      return null;
    });

    const button = getMarketButton(wrapper);
    await button.trigger('click');
    await flushPromises();
    expect(stub).toHaveBeenCalledTimes(1);
    expect(stub).toHaveBeenCalledWith(true);
    expect(wrapper.html()).toContain('text-destructive');
    expect(button.attributes('title')).toContain(ERROR_DETAIL);
    expect(wrapper.get('[role="status"]').text()).toContain(ERROR_DETAIL);

    // 即便重试时没有可用快照，也要展示本次失败的详情。
    simulator.pricing.marketTimestamp = 0;
    simulator.pricing.error = '';
    await wrapper.vm.$nextTick();
    await button.trigger('click');
    await flushPromises();
    expect(stub).toHaveBeenCalledTimes(2);
    expect(button.attributes('title')).toContain(ERROR_DETAIL);
    expect(wrapper.get('[role="status"]').text()).toContain(ERROR_DETAIL);
    wrapper.unmount();
  });

  it('成功后只在冷却结束时接受下一次点击，时间显示更新不会主动拉取', async () => {
    const { wrapper, simulator } = mountIndicator();
    const stub = simulator.ensureMarketPricesLoaded.mockResolvedValue({ lastFetchedAt: Date.now() });
    const button = getMarketButton(wrapper);
    await button.trigger('click');
    await flushPromises();
    expect(stub).toHaveBeenCalledTimes(1);

    const initialText = button.text();
    const announcement = wrapper.get('[role="status"]').text();
    await vi.advanceTimersByTimeAsync(MARKET_PRICE_REFRESH_ATTEMPT_COOLDOWN_MS - 1);
    await button.trigger('click');
    expect(stub).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(button.text()).not.toBe(initialText);
    expect(wrapper.get('[role="status"]').text()).toBe(announcement);
    expect(stub).toHaveBeenCalledTimes(1);
    await button.trigger('click');
    await flushPromises();
    expect(stub).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });
});
