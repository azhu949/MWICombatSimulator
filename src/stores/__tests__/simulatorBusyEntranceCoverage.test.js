import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useSimulatorStore } from '../simulatorStore.js';
import { createQueueActions } from '../simulatorQueueActions.js';
import { RUN_SCOPE_SINGLE } from '../../services/simulationDomain.js';
import {
  DEDICATED_WORKER_SCOPE_DUNGEON_CALCULATOR,
  DEDICATED_WORKER_SCOPE_HOME_MULTI_ROUND,
  hasHomeMultiRoundWorkerRunInProgress,
  runSimulationBatchWithDedicatedWorker,
  stopDungeonCalculatorWorkerRuns,
  stopHomeMultiRoundWorkerRuns,
} from '../../services/simulatorWorkerRuns.js';
import {
  hasBudgetOptimizerRunInProgress,
  registerBudgetOptimizerRun,
  unregisterBudgetOptimizerRun,
} from '../../services/budgetOptimizerRunRegistry.js';

// 防漏项覆盖：统一忙碌判定（simulatorRunConflicts.isSimulationBusy）在各运行入口的
// 拦截。用「首页多轮批运行在途」句柄作代表性占用 —— 它是最近一次补漏涉及的标志
//（此前多处清单只靠 runtime.isRunning 的等价覆盖，属最易漏项的一类）。
// 句柄经真实运行入口（runSimulationBatchWithDedicatedWorker + 不结算的 Ctor 桩）注册，
// 保证测的是真实注册 → 判定可见的链路，而不是判定函数本身的 mock。
class HangingBatchWorkerClient {
  startSimulationBatch() {}
  stopSimulation() {}
}

const pendingBatches = [];

function startHangingHomeMultiRoundBatch() {
  const batch = runSimulationBatchWithDedicatedWorker([{ id: 1 }], () => {}, {
    scope: DEDICATED_WORKER_SCOPE_HOME_MULTI_ROUND,
    WorkerClientCtor: HangingBatchWorkerClient,
  });
  pendingBatches.push(batch.catch(() => {}));
}

// 地下城计算器「模拟每轮时长」批运行（2026-10-10 登记）：与首页多轮同款句柄，走真实注册入口。
function startHangingDungeonCalculatorBatch() {
  const batch = runSimulationBatchWithDedicatedWorker([{ id: 1 }], () => {}, {
    scope: DEDICATED_WORKER_SCOPE_DUNGEON_CALCULATOR,
    WorkerClientCtor: HangingBatchWorkerClient,
  });
  pendingBatches.push(batch.catch(() => {}));
}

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

describe('simulator busy checks before and after loading player data', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    global.localStorage = createLocalStorageMock();
  });

  afterEach(async () => {
    stopHomeMultiRoundWorkerRuns();
    stopDungeonCalculatorWorkerRuns();
    await Promise.all(pendingBatches.splice(0));
    vi.restoreAllMocks();
  });

  function createStore() {
    const simulator = useSimulatorStore();
    simulator.players.forEach((player, index) => {
      player.selected = index === 0;
    });
    simulator.simulationSettings.runScope = RUN_SCOPE_SINGLE;
    simulator.simulationSettings.mode = 'zone';
    return simulator;
  }

  it('manual simulation entry is rejected while a home multi-round batch is in flight', async () => {
    const simulator = createStore();
    startHangingHomeMultiRoundBatch();
    expect(hasHomeMultiRoundWorkerRunInProgress()).toBe(true);

    await simulator.startSimulation();

    expect(simulator.runtime.error).toBe('common:simulation.errorAnotherRunInProgress');
    expect(simulator.runtime.isRunning).toBe(false);
  });

  it('queue baseline first gate is rejected synchronously', async () => {
    const simulator = createStore();
    simulator.setImportedProfileState(simulator.activePlayerId, true);
    startHangingHomeMultiRoundBatch();
    expect(hasHomeMultiRoundWorkerRunInProgress()).toBe(true);

    await expect(simulator.setQueueBaselineForActivePlayer({ runSimulation: true })).rejects.toThrow(
      'common:queue.errorBusy',
    );
    expect(simulator.activeQueueState.isRunning).toBe(false);
  });

  it('rejects a queue baseline before loading when a manual simulation is running', async () => {
    const simulator = createStore();
    simulator.setImportedProfileState(simulator.activePlayerId, true);
    simulator.runtime.isRunning = true;
    const loadPlayerMapperModule = vi.fn();
    const actions = createQueueActions({
      ensureQueueMarketPriceSnapshot: async () => {},
      loadPlayerMapperModule,
      workerClient: {},
    });

    await expect(actions.setQueueBaselineForActivePlayer.call(simulator, { runSimulation: true })).rejects.toThrow(
      'common:queue.errorBusy',
    );
    expect(loadPlayerMapperModule).not.toHaveBeenCalled();
    expect(simulator.activeQueueState.isRunning).toBe(false);
  });

  it.each(['manual', 'home multi-round'])('rechecks a %s run started during queue baseline loading', async (run) => {
    const simulator = createStore();
    simulator.setImportedProfileState(simulator.activePlayerId, true);
    let resolveLoader;
    const actions = createQueueActions({
      ensureQueueMarketPriceSnapshot: async () => {},
      loadPlayerMapperModule: () =>
        new Promise((resolve) => {
          resolveLoader = resolve;
        }),
      workerClient: {},
    });

    const pending = actions.setQueueBaselineForActivePlayer.call(simulator, { runSimulation: true });
    if (run === 'manual') {
      simulator.runtime.isRunning = true;
    } else {
      startHangingHomeMultiRoundBatch();
    }
    resolveLoader({ buildPlayersForSimulation: () => [{}] });

    await expect(pending).rejects.toThrow('common:queue.errorBusy');
    expect(simulator.activeQueueState.isRunning).toBe(false);
    expect(simulator.runtime.isRunning).toBe(run === 'manual');
  });

  it('active queue run entry is rejected', async () => {
    const simulator = createStore();
    startHangingHomeMultiRoundBatch();
    expect(hasHomeMultiRoundWorkerRunInProgress()).toBe(true);

    const rows = await simulator.runActiveQueue();

    expect(rows).toEqual([]);
    expect(simulator.activeQueueState.error).toBe('common:queue.errorBusy');
    expect(simulator.activeQueueState.isRunning).toBe(false);
  });

  // 预算优化注册表（2026-10-04 登记）：与非响应式句柄同款，统一忙碌判定必须拦住手动模拟入口。
  // 这里用**真实注册路径**（搜索层在 optimizeBudgetUpgrades 里就是 registerBudgetOptimizerRun
  // 这一调用）让判定可见，而不是直接 mock 判定函数。
  it('manual simulation entry is rejected while a budget optimizer run is in flight', async () => {
    const simulator = createStore();
    const run = { cancelRequested: false };
    registerBudgetOptimizerRun(run);
    try {
      expect(hasBudgetOptimizerRunInProgress()).toBe(true);

      await simulator.startSimulation();

      expect(simulator.runtime.error).toBe('common:simulation.errorAnotherRunInProgress');
      expect(simulator.runtime.isRunning).toBe(false);
    } finally {
      unregisterBudgetOptimizerRun(run);
    }
  });

  // 地下城计算器批运行句柄（2026-10-10 登记）：与非响应式句柄同款，统一忙碌判定必须拦住手动模拟入口。
  it('manual simulation entry is rejected while a dungeon-calculator batch is in flight', async () => {
    const simulator = createStore();
    startHangingDungeonCalculatorBatch();

    await simulator.startSimulation();

    expect(simulator.runtime.error).toBe('common:simulation.errorAnotherRunInProgress');
    expect(simulator.runtime.isRunning).toBe(false);
  });
});
