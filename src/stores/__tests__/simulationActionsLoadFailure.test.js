import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useSimulatorStore } from '../simulatorStore.js';
import { createSimulationActions } from '../simulatorSimulationActions.js';
import { createQueueActions } from '../simulatorQueueActions.js';
import { RUN_SCOPE_SINGLE } from '../../services/simulationDomain.js';
import { GAME_MODE_IRONCOW } from '../../services/gameMode.js';
import { cancelSharedWorkerRun } from '../../services/simulatorWorkerRuns.js';

function createLocalStorageMock() {
  const storage = new Map();
  return {
    getItem: vi.fn((key) => (storage.has(key) ? storage.get(key) : null)),
    setItem: vi.fn((key, value) => {
      storage.set(key, String(value));
    }),
    removeItem: vi.fn((key) => {
      storage.delete(key);
    }),
    clear: vi.fn(() => {
      storage.clear();
    }),
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  global.localStorage = createLocalStorageMock();
});

afterEach(() => {
  cancelSharedWorkerRun();
  vi.restoreAllMocks();
});

function createStore() {
  const simulator = useSimulatorStore();
  simulator.players.forEach((player, index) => {
    player.selected = index === 0;
  });
  return simulator;
}

// 入口段模块加载失败契约（G2 范围外两处同款缺口的修复回归）：
// ① startSimulation：调用方为模板事件直连（Vue 仅 console.error），失败必须
//    转入 runtime.error 错误通道（App.vue watch → i18n key 翻译弹窗），
//    不得向上抛出，否则用户端完全静默。
// ② setQueueBaselineForActivePlayer：throw-by-contract 动作，失败必须转为
//    i18n key 的 Error，由调用方（App.vue 顶栏 / SettingsPage）catch 后本地化
//    显示，不得透传浏览器原生错误文本。
// 测试用「真实 store + 工厂注入失败 loader」：store 层无法注入失败 loader
//（真实动态导入经模块级缓存），故直接调用动作工厂并以真实 store 作为 this。
describe('simulation/queue entry module-load failure funnel', () => {
  it('startSimulation clears the preparation flag and reports a failed module load without rejecting', async () => {
    const simulator = createStore();
    const actions = createSimulationActions({
      loadPlayerMapperModule: () => Promise.reject(new Error('Failed to fetch dynamically imported module')),
      workerClient: {},
    });

    const pending = actions.startSimulation.call(simulator);
    expect(simulator.runtime.preparing).toBe(true);
    await expect(pending).resolves.toBeUndefined();
    expect(simulator.runtime.preparing).toBe(false);
    expect(simulator.runtime.error).toBe('common:simulation.errorLoadModule');
    expect(simulator.runtime.isRunning).toBe(false);
  });

  it('startSimulation funnels buildPlayersForSimulation throwbacks into errorBuildPlayerData', async () => {
    const simulator = createStore();
    const actions = createSimulationActions({
      loadPlayerMapperModule: async () => ({
        buildPlayersForSimulation: () => {
          throw new Error('player build failed');
        },
      }),
      workerClient: {},
    });

    await expect(actions.startSimulation.call(simulator)).resolves.toBeUndefined();
    expect(simulator.runtime.error).toBe('common:simulation.errorBuildPlayerData');
    expect(simulator.runtime.isRunning).toBe(false);
  });

  it('setQueueBaselineForActivePlayer throws the i18n key contract on module load failure', async () => {
    const simulator = createStore();
    simulator.setImportedProfileState(simulator.activePlayerId, true);
    simulator.simulationSettings.runScope = RUN_SCOPE_SINGLE;
    simulator.simulationSettings.mode = 'zone';
    const actions = createQueueActions({
      ensureQueueMarketPriceSnapshot: async () => {},
      loadPlayerMapperModule: () => Promise.reject(new Error('Failed to fetch dynamically imported module')),
      workerClient: {},
    });

    await expect(actions.setQueueBaselineForActivePlayer.call(simulator, { runSimulation: true })).rejects.toThrow(
      'common:queue.errorLoadModule',
    );
    // throw 位于状态置位之前：无运行态残留。
    expect(simulator.activeQueueState.isRunning).toBe(false);
    expect(simulator.runtime.isRunning).toBe(false);
  });

  it('setQueueBaselineForActivePlayer maps buildPlayersForSimulation throwbacks to errorBuildPlayerData', async () => {
    const simulator = createStore();
    simulator.setImportedProfileState(simulator.activePlayerId, true);
    simulator.simulationSettings.runScope = RUN_SCOPE_SINGLE;
    simulator.simulationSettings.mode = 'zone';
    const actions = createQueueActions({
      ensureQueueMarketPriceSnapshot: async () => {},
      loadPlayerMapperModule: async () => ({
        buildPlayersForSimulation: () => {
          throw new Error('player build failed');
        },
      }),
      workerClient: {},
    });

    await expect(actions.setQueueBaselineForActivePlayer.call(simulator, { runSimulation: true })).rejects.toThrow(
      'common:queue.errorBuildPlayerData',
    );
    expect(simulator.activeQueueState.isRunning).toBe(false);
  });
});

// 动态导入窗口的铁牛模式闸门：startSimulation / setQueueBaselineForActivePlayer 的
// runtime.isRunning 要到首个 await 之后才置位，窗口内切入铁牛会让任务在无停止入口的
// 占位态下继续运行。runtime.preparing 覆盖该窗口，await 后再复查 gameMode 兜底。
describe('simulation start preparation window in ironcow mode', () => {
  function createSingleRoundStore() {
    const simulator = createStore();
    simulator.simulationSettings.mode = 'zone';
    simulator.simulationSettings.runScope = RUN_SCOPE_SINGLE;
    simulator.simulationSettings.simulationRounds = 1;
    return simulator;
  }

  it('manual simulation exposes preparing during the loader await and rejects after switching to ironcow', async () => {
    const simulator = createSingleRoundStore();
    let resolveLoader;
    const loaderPromise = new Promise((resolve) => {
      resolveLoader = resolve;
    });
    const startSimulationStub = vi.fn();
    const actions = createSimulationActions({
      loadPlayerMapperModule: () => loaderPromise,
      workerClient: { startSimulation: startSimulationStub },
    });

    const startPromise = actions.startSimulation.call(simulator);
    expect(simulator.runtime.preparing).toBe(true);
    expect(simulator.runtime.isRunning).toBe(false);

    simulator.setGameMode(GAME_MODE_IRONCOW);
    resolveLoader({ buildPlayersForSimulation: () => [{}] });

    await expect(startPromise).resolves.toBeUndefined();
    expect(simulator.runtime.preparing).toBe(false);
    expect(simulator.runtime.isRunning).toBe(false);
    expect(simulator.runtime.error).toBe('common:simulation.errorIroncowMode');
    expect(startSimulationStub).not.toHaveBeenCalled();
  });
  it('manual simulation is rejected synchronously when already in ironcow mode', async () => {
    const simulator = createSingleRoundStore();
    simulator.setGameMode(GAME_MODE_IRONCOW);
    const loadPlayerMapperModule = vi.fn();
    const actions = createSimulationActions({
      loadPlayerMapperModule,
      workerClient: { startSimulation: vi.fn() },
    });

    await actions.startSimulation.call(simulator);
    expect(loadPlayerMapperModule).not.toHaveBeenCalled();
    expect(simulator.runtime.preparing).toBe(false);
    expect(simulator.runtime.error).toBe('common:simulation.errorIroncowMode');
  });

  it('queue baseline exposes preparing during the loader await and rejects after switching to ironcow', async () => {
    const simulator = createSingleRoundStore();
    simulator.setImportedProfileState(simulator.activePlayerId, true);
    let resolveLoader;
    const loaderPromise = new Promise((resolve) => {
      resolveLoader = resolve;
    });
    const actions = createQueueActions({
      ensureQueueMarketPriceSnapshot: async () => {},
      loadPlayerMapperModule: () => loaderPromise,
      workerClient: {},
    });

    const pending = actions.setQueueBaselineForActivePlayer.call(simulator, { runSimulation: true });
    expect(simulator.runtime.preparing).toBe(true);
    expect(simulator.activeQueueState.isRunning).toBe(false);

    simulator.setGameMode(GAME_MODE_IRONCOW);
    resolveLoader({ buildPlayersForSimulation: () => [{}] });

    await expect(pending).rejects.toThrow('common:queue.errorIroncowMode');
    expect(simulator.runtime.preparing).toBe(false);
    expect(simulator.runtime.isRunning).toBe(false);
    expect(simulator.activeQueueState.isRunning).toBe(false);
  });

  it('setting only the queue baseline snapshot stays available in ironcow mode', async () => {
    const simulator = createSingleRoundStore();
    simulator.setGameMode(GAME_MODE_IRONCOW);
    const loadPlayerMapperModule = vi.fn();
    const actions = createQueueActions({
      ensureQueueMarketPriceSnapshot: async () => {},
      loadPlayerMapperModule,
      workerClient: {},
    });

    const baseline = await actions.setQueueBaselineForActivePlayer.call(simulator);
    expect(baseline).toBeTruthy();
    expect(loadPlayerMapperModule).not.toHaveBeenCalled();
    expect(simulator.runtime.preparing).toBe(false);
    expect(simulator.activeQueueState.isRunning).toBe(false);
  });
});
