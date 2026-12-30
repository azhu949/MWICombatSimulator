import { defineStore } from 'pinia';
import {
  abilityOptions,
  actionDetailIndex,
  drinkOptions,
  dungeonOptions,
  equipmentOptionsBySlot,
  foodOptions,
  groupZoneHrids,
  itemDetailIndex,
  labyrinthCrateOptions,
  labyrinthOptions,
  resolveEquipmentComboboxItems,
  soloZoneHrids,
  zoneOptions,
} from '../shared/gameDataIndex.js';
import { createEmptyPlayerConfig, ensurePlayerAdvancedState, MAX_ABILITY_LEVEL } from '../shared/playerConfig.js';
import workerClient from '../services/workerClient.js';
import {
  applyPersistedAchievementsToPlayers,
  clearPlayerAchievementsFromStorage,
  clearPlayerDataSnapshotFromStorage,
  createPlayerDataSnapshotState,
  createPricingState,
  getStorageItem,
  loadAdvisorSettingsFromStorage,
  loadEquipmentSetsFromStorage,
  loadGameModeFromStorage,
  loadPlayerAchievementsFromStorage,
  loadPlayerDataSnapshotFromStorage,
  loadQueueRunSettingsByPlayerFromStorage,
  loadQueueRuntimeSettingsFromStorage,
  loadSimulationUiSettingsFromStorage,
  parsePlayerSnapshotSummary,
  persistEquipmentSetsToStorage,
  persistGameModeToStorage,
  persistPlayerAchievementsToStorage,
  savePlayerDataSnapshotToStorage,
  upsertPlayerDataSnapshotToStorage,
} from '../services/simulatorStorage.js';
// 候选 A（2026-10-03）：资产分轻符号（快照等值守卫 / 玩家配置签名）静态导入轻层
// 模块（常驻 index chunk）；重计算链（computePlayerAssetScore / pricing 可用性判定，
// 含 enhancementSimulator 成本法与商店/制作取价）改走下方 loadAssetScoreModule 按需加载。
import { assetScoreEquals, computeAssetScoreConfigSignature } from '../services/assetScorePresentation.js';
import {
  ensureTriggerMapEntry,
  getDefaultTriggerDtosForHrid,
  sanitizeTriggerList,
  sanitizeTriggerMap,
} from '../services/triggerMapper.js';
import {
  RUN_SCOPE_ALL_GROUP_ZONES,
  RUN_SCOPE_ALL_LABYRINTHS,
  RUN_SCOPE_ALL_SOLO_ZONES,
  RUN_SCOPE_SINGLE,
  LABYRINTH_ROOM_LEVEL_DEFAULT,
  buildQueueBaselineSettings,
  normalizeLabyrinthCrates,
  toPlayerHrid,
} from '../services/simulationDomain.js';
import { normalizeLabyrinthShopUpgrades } from '../shared/labyrinthShopUpgrades.js';
import { createAdvisorState, resolveAdvisorMetricPlayer } from '../services/advisorDomain.js';
import {
  getDetectedHardwareCoreCount,
  getParallelWorkerHardMaxForCurrentMachine,
  getRecommendedParallelWorkerLimit,
} from '../services/queueScoring.js';
import {
  buildEquipmentSetQueueChangesFromQueueState,
  buildQueueItemsFromQueueChangeTemplates,
  createEquipmentSetSnapshotFromPlayer,
  normalizeEquipmentSetQueueChanges,
  queueStateHasUnsupportedEquipmentSetQueueChanges,
} from '../services/queueVariants.js';
import { clamp, deepClone, isPlainObject, normalizeAbilitySlotIndex } from '../services/utils.js';
import {
  QUEUE_PLAYER_IDS,
  buildQueuePartyComparisonPlayers,
  buildQueuePartySignature,
  createImportedBaselineByPlayer,
  createImportedProfileByPlayer,
  createQueueActions,
  createQueueBaselineRecord,
  createQueuePlayerState,
  createQueueStateByPlayer,
} from './simulatorQueueActions.js';
import { createPricingActions, ensureQueueMarketPriceSnapshot } from './simulatorPricingActions.js';
import { createAdvisorActions } from './simulatorAdvisorActions.js';
import { createSimulationActions } from './simulatorSimulationActions.js';
import { createCachedModuleLoader } from '../services/cachedModuleLoader.js';
import { runPlayerConfigMutationExclusive } from '../services/playerConfigMutationQueue.js';
import { createFoodOptimizerActions, createFoodOptimizerState } from './simulatorFoodOptimizerActions.js';
import { snapshotFoodOptimizerInput } from '../services/foodOptimizerSnapshot.js';
import { createFoodOptimizerInputSignature } from '../services/foodOptimizerDomain.js';
import {
  createTriggerOptimizerActions,
  createTriggerOptimizerState,
  snapshotTriggerOptimizerInput,
} from './simulatorTriggerOptimizerActions.js';
import { createTriggerOptimizerInputSignature } from '../services/triggerOptimizerDomain.js';
import {
  createBudgetOptimizerActions,
  createBudgetOptimizerState,
  snapshotBudgetOptimizerInput,
} from './simulatorBudgetOptimizerActions.js';
import { createBudgetOptimizerInputSignature } from '../services/budgetOptimizerDomain.js';

const ABILITY_BOOK_CATEGORY_HRID = '/item_categories/ability_book';

// 动态导入缓存去重 + 失败可重试（见 cachedModuleLoader 注释）：并发调用共享
// 同一次导入；一次瞬态失败（弱网抖动）不再让 Home 模拟 / advisor 扫描 /
// queue 基线三个功能整会话持续失败，下次调用自动重试。
const loadPlayerMapperModule = createCachedModuleLoader(() => import('../services/playerMapper.js'));

// ③ importExportMapper 动态化（2026-10-03）：导入导出与快照序列化仅为用户触发路径
//（导入导出模态框 / 主站桥接 / 手动存档），改为按需加载——其实现（含清洗与槽位路由）
// 不再进入首屏 index chunk；失败自动清缓存、下次调用可重试（语义同 playerMapper）。
const loadImportExportMapperModule = createCachedModuleLoader(() => import('../services/importExportMapper.js'));

// 候选 A（2026-10-03）：资产分重计算链按需加载——refreshAssetScores 首次调用
//（首屏初算 / 配置或行情变化 / 导入导出前刷新）时拉取并缓存，不再进入首屏
// index chunk；失败自动清缓存、下次调用可重试（语义同前两个 loader）。
// 加载失败由调用方兜底为「本次不刷新」（导入导出入口 .catch 静默继续）。
const loadAssetScoreModule = createCachedModuleLoader(() => import('../services/assetScoreService.js'));

function sortByNameThenLevel(a, b) {
  if (a.itemLevel !== b.itemLevel) {
    return a.itemLevel - b.itemLevel;
  }
  return a.name.localeCompare(b.name);
}

function resolveFoodConsumableSortGroup(option) {
  const itemHrid = String(option?.hrid || '');
  const item = itemDetailIndex?.[itemHrid];
  const hitpointRestore = Number(item?.hitpointRestore ?? 0);
  const manapointRestore = Number(item?.manapointRestore ?? 0);
  const recoveryDuration = Number(item?.recoveryDuration ?? 0);

  if (hitpointRestore > 0 && manapointRestore <= 0) {
    return recoveryDuration > 0 ? 1 : 0;
  }

  if (manapointRestore > 0 && hitpointRestore <= 0) {
    return recoveryDuration > 0 ? 3 : 2;
  }

  return 99;
}

// 装备下拉口径与饮品一致：过滤发生在选项「出品」层（store 状态）而不是各消费方——
// 战斗惰性护符（构建期 isCombatInert 标记 = 引擎口径下战斗上读不到贡献，是产出语义而非
// 「生活技能护符」身份判定；当前这类护符即生活技能护符，只提供生活经验加成）在
// options.equipmentBySlot 里本就不存在，新消费方直接读该状态也不会漏进生活护符。
// 唯一读原始索引的地方是 getEquipmentComboboxOptions 的「保留已选中」例外（见其注释）。
function getEquipmentOptionsBySlot() {
  return Object.fromEntries(
    Object.entries(equipmentOptionsBySlot).map(([slot, options]) => [slot, resolveEquipmentComboboxItems(options)]),
  );
}

function getConsumableOptions(categoryHrid) {
  if (categoryHrid === '/item_categories/food') {
    return foodOptions;
  }

  if (categoryHrid === '/item_categories/drink') {
    // 依据构建期从物品数据 usableInActionTypeMap['/action_types/combat'] 投影出的
    // combatUsable 语义标记过滤（替代旧的 *_tea 后缀命名启发式），确保未来新增的
    // 战斗可用饮品（即使以 *_tea 命名）不会被静默误伤。字段缺失时回退为不过滤。
    return drinkOptions.filter((option) => option?.combatUsable !== false);
  }

  return [];
}

function getAbilityOptions() {
  return abilityOptions;
}

function getZoneOptions() {
  return { zones: zoneOptions, dungeons: dungeonOptions };
}

function getLabyrinthOptions() {
  return labyrinthOptions;
}

// 已学技能等级权威表（abilityLevels）的唯一写入口径：只升不降、跳过 1 级。
// 槽位上的 level 是「当前模拟等级」（可自由调低做 what-if），不是已学等级证据：1 是
// 「未学过 / 导入归一化回退」的缺省展示值，写进表里没有意义；更低的值只会污染权威表——
// 套用配装按表解析后再导出/导入，就会把 what-if 值固化成已学等级。批量记住与单条记住共用
// 本函数，避免两套口径再次分叉（见 store actions 内的权威表注释）。
function rememberAbilityLevelInto(table, abilityHrid, rawLevel) {
  const hrid = String(abilityHrid || '').trim();
  const level = Math.floor(Number(rawLevel));
  if (!hrid || !Number.isFinite(level)) {
    return false;
  }
  const clamped = clamp(level, 1, MAX_ABILITY_LEVEL);
  if (clamped <= 1) {
    return false;
  }
  const known = Number(table[hrid]);
  const hasKnownLevel = Object.prototype.hasOwnProperty.call(table, hrid);
  if (hasKnownLevel && Number.isFinite(known) && clamped <= known) {
    return false;
  }
  table[hrid] = clamped;
  return true;
}

/**
 * @typedef {Object} SimulatorStoreState
 * @property {Array<any>} players
 * @property {string} activePlayerId
 * @property {Object} simulationSettings
 * @property {{ isRunning: boolean, progress: number, error: string, startedAt: number, elapsedSeconds: number, workerMode: "single" | "multi" }} runtime
 * @property {{ simResult: any, simResults: Array<any>, summaryRows: Array<any>, batchRows: Array<any>, batchResultType: string, activeResultPlayerHrid: string, timeSeriesData: any, multiRound: any }} results
 * @property {any} results.multiRound 首页多轮模拟的聚合与逐轮数据，运行后由多轮执行链路填充（未运行时为 null）
 */
export const useSimulatorStore = defineStore('simulator', {
  state: () => {
    const playerAchievementsById = loadPlayerAchievementsFromStorage();
    const playerList = applyPersistedAchievementsToPlayers(
      [1, 2, 3, 4, 5].map((id) => createEmptyPlayerConfig(id)),
      playerAchievementsById,
    );
    playerList.forEach((player) => ensurePlayerAdvancedState(player));
    const persistedQueueRunSettingsByPlayer = loadQueueRunSettingsByPlayerFromStorage();
    const simulationUiSettings = loadSimulationUiSettingsFromStorage();
    const { zones, dungeons } = getZoneOptions();
    const labyrinths = getLabyrinthOptions();
    const initialGroupZoneHrids = groupZoneHrids;
    const initialSoloZoneHrids = soloZoneHrids;

    return {
      players: playerList,
      activePlayerId: '1',
      // 全局游戏模式（标准 / 铁牛）：账号级状态，切换即持久化（mwi.gameMode.v1）；
      // 铁牛模式的计算差异（市场价口径、收益估值等）由后续功能逐步接入。
      gameMode: loadGameModeFromStorage(),
      options: {
        equipmentBySlot: getEquipmentOptionsBySlot(),
        food: getConsumableOptions('/item_categories/food'),
        drinks: getConsumableOptions('/item_categories/drink'),
        abilities: getAbilityOptions(),
        zones,
        dungeons,
        labyrinths,
        labyrinthCrates: {
          coffee: labyrinthCrateOptions.coffee,
          food: labyrinthCrateOptions.food,
          tea: labyrinthCrateOptions.tea,
        },
      },
      simulationSettings: {
        mode: 'zone',
        runScope: RUN_SCOPE_SINGLE,
        useDungeon: false,
        zoneHrid: zones[0]?.hrid ?? '',
        dungeonHrid: dungeons[0]?.hrid ?? '',
        difficultyTier: 0,
        labyrinthHrid: labyrinths[0]?.hrid ?? '',
        roomLevel: LABYRINTH_ROOM_LEVEL_DEFAULT,
        simulationTimeHours: 24,
        // 首页多轮模拟的重复次数（默认 1，有效范围 [1,100] 整数）：随 UI 设置持久化
        // （mwi.simulation.ui.v1 白名单字段，刷新后保留上次选择；归一化走
        // homeMultiRoundSimulation.clampSimulationRounds）；store 不做 clamp，
        // 非法值由读取端（多轮执行链路）兜底。
        simulationRounds: simulationUiSettings.simulationRounds,
        mooPass: simulationUiSettings.mooPass,
        combatScrollsEnabled: simulationUiSettings.combatScrollsEnabled,
        comExpEnabled: simulationUiSettings.comExpEnabled,
        comExp: simulationUiSettings.comExp,
        comDropEnabled: simulationUiSettings.comDropEnabled,
        comDrop: simulationUiSettings.comDrop,
        enableHpMpVisualization: simulationUiSettings.enableHpMpVisualization,
        selectedGroupZoneHrids: initialGroupZoneHrids,
        selectedSoloZoneHrids: initialSoloZoneHrids,
        labyrinthCrates: normalizeLabyrinthCrates({}),
        labyrinthUpgrades: normalizeLabyrinthShopUpgrades(simulationUiSettings.labyrinthUpgrades),
      },
      runtime: {
        isRunning: false,
        // 启动准备窗口（loadPlayerMapperModule 动态导入期间）：isRunning 尚未置位，
        // 仅供顶栏模式闸门判忙，不并入统一忙碌判定——两个启动动作在 await 后仍会用
        // isSimulationBusy 自查，并入会把自己拦下（并破坏既有抢占语义）。
        preparing: false,
        progress: 0,
        error: '',
        startedAt: 0,
        elapsedSeconds: 0,
        workerMode: 'single',
        completionNoticeId: 0,
        // 备忘录 0364491149911703552：导出前资产分刷新失败标记（会话内瞬态，不落盘；
        // exportGroupConfig / exportSoloConfig 每次导出开始时重置，刷新失败时置位）。
        assetScoreRefreshFailedOnExport: false,
      },
      results: {
        simResult: null,
        simResults: [],
        summaryRows: [],
        batchRows: [],
        batchResultType: '',
        activeResultPlayerHrid: 'player1',
        timeSeriesData: null,
        // 首页多轮模拟的聚合与逐轮数据：运行后由多轮执行链路填充，未运行时为 null。
        multiRound: null,
      },
      // advisor 仅恢复持久化配置（goalPreset/customWeights/ironcowWeights/filters），
      // 不恢复结果行（quickRows/refinedRows/topCards）与扫描运行时状态（scanned*/
      // dropDataStale 等会话内字段随 createAdvisorState 重置）。
      advisor: {
        ...createAdvisorState(),
        ...loadAdvisorSettingsFromStorage(),
      },
      ironcowOptimizer: {
        sources: {},
        draft: null,
        reports: {},
        runtime: { goal: '', isRunning: false, cancelled: false, phase: '', completed: 0, total: 0, error: '' },
      },
      foodOptimizer: createFoodOptimizerState(),
      triggerOptimizer: createTriggerOptimizerState(),
      budgetOptimizer: createBudgetOptimizerState(),
      queue: {
        byPlayer: createQueueStateByPlayer(playerList, persistedQueueRunSettingsByPlayer),
        importedProfileByPlayer: createImportedProfileByPlayer(),
        importedBaselineByPlayer: createImportedBaselineByPlayer(),
      },
      queueRuntime: loadQueueRuntimeSettingsFromStorage({
        parallelWorkerLimit: getRecommendedParallelWorkerLimit(),
      }),
      playerDataSnapshot: createPlayerDataSnapshotState(),
      equipmentSets: loadEquipmentSetsFromStorage(),
      pricing: createPricingState(),
      abilityUpgradeReferenceVersion: 0,
      ui: {
        language: getStorageItem('i18nextLng', { fallback: 'zh' }),
      },
    };
  },
  getters: {
    foodOptimizerInputSignature() {
      return createFoodOptimizerInputSignature(snapshotFoodOptimizerInput(this));
    },
    foodOptimizerReportStale(state) {
      const report = state.foodOptimizer.report;
      return Boolean(
        report &&
        (report.stale || this.foodOptimizerInputSignature !== (report.appliedInputSignature || report.inputSignature)),
      );
    },
    triggerOptimizerInputSignature() {
      return createTriggerOptimizerInputSignature(snapshotTriggerOptimizerInput(this));
    },
    triggerOptimizerReportStale(state) {
      const results = state.triggerOptimizer.results;
      return Boolean(
        results?.createdAt &&
        (results.stale ||
          this.triggerOptimizerInputSignature !== (results.appliedInputSignature || results.inputSignature)),
      );
    },
    budgetOptimizerInputSignature() {
      return createBudgetOptimizerInputSignature(snapshotBudgetOptimizerInput(this));
    },
    budgetOptimizerReportStale(state) {
      const results = state.budgetOptimizer.results;
      return Boolean(
        results?.createdAt &&
        (results.stale ||
          this.budgetOptimizerInputSignature !== (results.appliedInputSignature || results.inputSignature)),
      );
    },
    activePlayer(state) {
      return state.players.find((player) => player.id === state.activePlayerId) ?? state.players[0];
    },
    selectedPlayers(state) {
      return state.players.filter((player) => player.selected);
    },
    resolvedAdvisorMetricPlayer(state) {
      const selectedPlayers = state.players
        .filter((player) => player.selected)
        .map((player) => ({ id: player.id, name: player.name }));
      return resolveAdvisorMetricPlayer(selectedPlayers, state.activePlayerId);
    },
    currentActionOptions(state) {
      if (state.simulationSettings.mode === 'labyrinth') {
        return state.options.labyrinths;
      }
      return state.simulationSettings.useDungeon ? state.options.dungeons : state.options.zones;
    },
    groupZoneOptions(state) {
      return (state.options.zones || []).filter(
        (zone) => Number(actionDetailIndex?.[zone?.hrid]?.maxSpawnCount ?? 0) > 1,
      );
    },
    soloZoneOptions(state) {
      return (state.options.zones || []).filter(
        (zone) => Number(actionDetailIndex?.[zone?.hrid]?.maxSpawnCount ?? 0) === 1,
      );
    },
    currentMaxDifficulty(state) {
      if (state.simulationSettings.mode === 'labyrinth') {
        return 0;
      }

      const targetHrid = state.simulationSettings.useDungeon
        ? state.simulationSettings.dungeonHrid
        : state.simulationSettings.zoneHrid;
      const source = state.simulationSettings.useDungeon ? state.options.dungeons : state.options.zones;
      const action = source.find((entry) => entry.hrid === targetHrid);
      return Number(action?.maxDifficulty ?? 0);
    },
    availableRunScopes(state) {
      if (state.simulationSettings.mode === 'labyrinth') {
        return [
          { value: RUN_SCOPE_SINGLE, label: 'Single labyrinth' },
          { value: RUN_SCOPE_ALL_LABYRINTHS, label: 'All labyrinths' },
        ];
      }

      return [
        { value: RUN_SCOPE_SINGLE, label: 'Single target' },
        { value: RUN_SCOPE_ALL_GROUP_ZONES, label: 'All group zones' },
        { value: RUN_SCOPE_ALL_SOLO_ZONES, label: 'All solo zones' },
      ];
    },
    activeResultRow(state) {
      return state.results.summaryRows.find((row) => row.playerHrid === state.results.activeResultPlayerHrid) ?? null;
    },
    activeQueueState(state) {
      return state.queue.byPlayer[state.activePlayerId] ?? createQueuePlayerState();
    },
    activeQueuePartyStatus(state) {
      const queueState = state.queue.byPlayer[state.activePlayerId] ?? createQueuePlayerState();
      const hasBaselineSnapshot = Boolean(queueState?.baseline?.snapshot);
      if (!hasBaselineSnapshot) {
        return {
          hasMismatch: false,
          messageKey: '',
          memberNames: [],
        };
      }
      const baselinePartyPlayers = Array.isArray(queueState?.baseline?.partySnapshot?.selectedPlayers)
        ? queueState.baseline.partySnapshot.selectedPlayers
        : [];
      const memberNames = baselinePartyPlayers
        .map((player) => String(player?.name || `Player ${player?.id || ''}`).trim())
        .filter(Boolean);
      const selectedTeammateCount = buildQueuePartyComparisonPlayers(state.players, state.activePlayerId).length;
      if (baselinePartyPlayers.length <= 0) {
        return {
          hasMismatch: selectedTeammateCount > 0,
          messageKey: selectedTeammateCount > 0 ? 'common:queue.partyChangedSinceBaseline' : '',
          memberNames: [],
        };
      }

      const baselineSignature = String(
        queueState?.baseline?.partySnapshot?.signature ||
          buildQueuePartySignature(baselinePartyPlayers, state.activePlayerId),
      );
      const currentSignature = buildQueuePartySignature(state.players, state.activePlayerId);
      const hasMismatch = baselineSignature !== currentSignature;
      return {
        hasMismatch,
        messageKey: hasMismatch ? 'common:queue.partyChangedSinceBaseline' : '',
        memberNames,
      };
    },
    activeImportedBaselineSnapshot(state) {
      return state.queue.importedBaselineByPlayer?.[state.activePlayerId] ?? null;
    },
    isAnyQueueRunning(state) {
      return Object.values(state.queue.byPlayer).some((queueState) => Boolean(queueState?.isRunning));
    },
    detectedHardwareCoreCount() {
      return getDetectedHardwareCoreCount();
    },
    queueParallelWorkerHardMax() {
      return getParallelWorkerHardMaxForCurrentMachine();
    },
    queueParallelWorkerRecommended() {
      return getRecommendedParallelWorkerLimit();
    },
    equipmentSetEntries(state) {
      return Object.entries(state.equipmentSets || {})
        .map(([name, entry]) => ({
          name,
          savedAt: Number(entry?.savedAt ?? 0),
          queueChangeCount: Array.isArray(entry?.queueChanges?.items) ? entry.queueChanges.items.length : 0,
        }))
        .sort((a, b) => b.savedAt - a.savedAt || a.name.localeCompare(b.name));
    },
    playerDataSnapshotRows(state) {
      const sourceMap = state.playerDataSnapshot?.playerDataMap || {};
      return QUEUE_PLAYER_IDS.map((playerId) => {
        const rawText = sourceMap[playerId];
        const hasSnapshot = typeof rawText === 'string' && rawText.trim().length > 0;
        const summary = hasSnapshot ? parsePlayerSnapshotSummary(rawText) : null;
        return {
          playerId,
          hasSnapshot,
          zoneHrid: summary?.zoneHrid || '',
          dungeonHrid: summary?.dungeonHrid || '',
          labyrinthHrid: summary?.labyrinthHrid || '',
          zone: summary?.zone || '-',
          dungeon: summary?.dungeon || '-',
          difficulty: summary?.difficulty || '-',
          simulationTime: summary?.simulationTime || '-',
          labyrinth: summary?.labyrinth || '-',
          roomLevel: summary?.roomLevel || '-',
        };
      });
    },
  },
  actions: {
    // 装备下拉的唯一入口（基础设置页等）：返回该槽位的「战斗向」选项，并把当前已装备的
    // 被过滤项（战斗惰性护符；当前数据即生活技能护符）补回列表末尾，避免 SearchCombobox
    // 的 displayValue 落空。
    // 「保留已选中」例外必须查原始索引（模块常量 equipmentOptionsBySlot）——不能改读
    // this.options.equipmentBySlot：后者已是过滤后的结果，读它会静默丢掉例外。
    getEquipmentComboboxOptions(slotKey, selectedItemHrid = '') {
      return resolveEquipmentComboboxItems(equipmentOptionsBySlot[slotKey] || [], selectedItemHrid);
    },
    // 技能槽顺序切换（首页「基础设置」技能面板的唯一写入点）：技能槽 1（index 0）是特殊技能
    // 槽，固定在最前、不参与切换；其余槽位点箭头按钮与相邻槽位「互换占位」。
    // 随行搬运：① 条目本身（{ abilityHrid, level } 一起走——技能等级属于技能，不属于槽位）；
    // ② 触发器不用搬——triggerMap 以 hrid 为键，随技能走。
    // ③ 手工覆盖的技能升级成本键（queueState.abilityUpgradeCosts）不用搬、也无从搬：键按技能锚定
    // （`hrid|from|to`，见 queueUpgradeCost.getAbilityUpgradeCostKey），成本模型同样按 hrid 匹配基准
    // 等级推导 from（resolveAbilityUpgradeFromLevel）⇒ 重排后同一技能在任何槽位读到的都是同一条覆盖，
    // 键本身与槽位无关，整表无需改动。重排是纯优先级调整，不产生任何升级开销（与游戏内一致）。
    // 槽位顺序 = 引擎的施法优先级（combatSimulator.addNextAttackEvent 按 abilities 数组顺序取
    // 第一个就绪技能 ⇒ 顺序会改变模拟结果）；与面板既有的「下拉选技能」路径同款不做运行中禁用
    // （G1 只封定价/设置类写入，技能槽编辑本就允许）。
    swapActivePlayerAbilitySlots(firstIndex, secondIndex) {
      const abilities = this.activePlayer?.abilities;
      if (!Array.isArray(abilities)) {
        return false;
      }

      // 槽位号与首页 UI 共用同一口径（utils 的 normalizeAbilitySlotIndex）：UI 侧必须用完全相同的两个
      // 数字判断「编辑器是否正开在被交换的槽位上」，两侧各写一份归一化会在小数入参上静默分叉。
      const first = normalizeAbilitySlotIndex(firstIndex);
      const second = normalizeAbilitySlotIndex(secondIndex);
      if (first <= 0 || second <= 0 || first >= abilities.length || second >= abilities.length || first === second) {
        return false;
      }

      const beforeHridBySlot = abilities.map((entry) => String(entry?.abilityHrid || ''));
      const firstAbility = abilities[first];
      abilities[first] = abilities[second];
      abilities[second] = firstAbility;

      // 手工覆盖的升级成本表（abilityUpgradeCosts）在此刻意不动：键按技能锚定、与槽位无关（见上方注释）。
      const movedHrids = new Set(
        [String(firstAbility?.abilityHrid || ''), String(beforeHridBySlot[second] || '')].filter(Boolean),
      );
      for (const hrid of movedHrids) {
        this.ensureActivePlayerTriggerDefaults(hrid);
      }

      return true;
    },
    // 套用配装时，装备、符石、食物、饮品、技能与触发器一起切换。
    // 等级/房屋/公会增益/卷轴/制作茶槽不属于配装，保持不变。
    // 技能等级按 hrid 从玩家当前技能配置取（配装快照不含等级），缺失时回落 1 级。
    applyActivePlayerLoadout(loadoutId) {
      const player = this.activePlayer;
      const loadout = (player?.loadouts || []).find((entry) => entry.id === String(loadoutId));
      if (!player || !loadout) {
        return false;
      }

      for (const [slot, entry] of Object.entries(loadout.equipment || {})) {
        if (player.equipment[slot] === undefined) {
          continue;
        }
        player.equipment[slot] = {
          itemHrid: String(entry.itemHrid || ''),
          enhancementLevel: clamp(entry.enhancementLevel, 0, 20),
        };
      }

      player.talismans = deepClone(loadout.talismans || []);
      player.food = (loadout.food || []).map((itemHrid) => String(itemHrid || ''));
      player.drinks = (loadout.drinks || []).map((itemHrid) => String(itemHrid || ''));

      // 技能等级属于技能（角色全局，不随配装走）：套用前先把当前已装备技能的等级并入
      // 已学等级表（abilityLevels），新槽位按 hrid 从该表取（配装快照不含等级），缺失
      // 回落 1 级——这样技能哪怕不在当前槽位 / 上个配装里，切回来也不会掉成 1 级。
      this.rememberActivePlayerAbilityLevels(player);
      player.abilities = (loadout.abilities || []).map((entry) => {
        const abilityHrid = String(entry?.abilityHrid || '');
        return {
          abilityHrid,
          level: abilityHrid ? this.resolveActivePlayerAbilityLevelFor(player, abilityHrid) : 1,
        };
      });
      this.rememberActivePlayerAbilityLevels(player);

      player.triggerMap = sanitizeTriggerMap(deepClone(loadout.triggerMap || {}));
      for (const entry of player.abilities) {
        if (entry.abilityHrid) {
          this.ensureActivePlayerTriggerDefaults(entry.abilityHrid);
        }
      }
      for (const itemHrid of [...player.food, ...player.drinks]) {
        if (itemHrid) {
          this.ensureActivePlayerTriggerDefaults(itemHrid);
        }
      }

      return true;
    },
    // —— 技能等级权威表（abilityLevels）——
    // 技能（Ability）等级属于技能本身（角色全局属性，不随装备槽/配装走）；槽位上的 level
    // 只是「当前模拟等级」。玩家配置的 abilityLevels（hrid → level）保存「已学技能等级」
    // 权威表，套用配装与换技能都按 hrid 查表，避免「技能不在当前槽位就掉回 1 级」。
    // 两个写入口径完全一致（共用模块级 rememberAbilityLevelInto）：只持久化「已学」等级——
    // 槽位等级为 1 是「未学过 / 导入归一化回退」的缺省展示值，一律跳过、不新建 1 级条目；
    // 且只升不降，槽位显示值绝不覆盖更高的已学等级。把技能等级调低做 what-if 只改槽位
    // （当前模拟等级），权威表保持原值——否则套用配装会先按被污染的表把等级改回低值，再随
    // 导出/导入永久固化（payload 的 abilityLevels 是表级权威证据）。需要调小已学等级时，
    // 重新导入角色数据（主站载荷携带全量等级表）。
    rememberActivePlayerAbilityLevels(player = this.activePlayer) {
      if (!player || !Array.isArray(player.abilities)) {
        return false;
      }
      if (!player.abilityLevels || typeof player.abilityLevels !== 'object') {
        player.abilityLevels = {};
      }
      let changed = false;
      for (const entry of player.abilities) {
        if (rememberAbilityLevelInto(player.abilityLevels, entry?.abilityHrid, entry?.level)) {
          changed = true;
        }
      }
      return changed;
    },
    resolveActivePlayerAbilityLevelFor(player, abilityHrid) {
      const known = Number(player?.abilityLevels?.[String(abilityHrid || '')]);
      return Number.isFinite(known) && known > 0 ? clamp(Math.floor(known), 1, MAX_ABILITY_LEVEL) : 1;
    },
    resolveActivePlayerAbilityLevel(abilityHrid) {
      const known = Number(this.activePlayer?.abilityLevels?.[String(abilityHrid || '')]);
      return Number.isFinite(known) && known > 0 ? clamp(Math.floor(known), 1, MAX_ABILITY_LEVEL) : null;
    },
    // 单技能版：与批量版同一不变量（只升不降、跳过 1 级）。用户把等级调低做 what-if 时
    // 只改槽位（当前模拟等级），不会污染权威表；详见上方注释与 rememberAbilityLevelInto。
    rememberActivePlayerAbilityLevel(abilityHrid, rawLevel) {
      const player = this.activePlayer;
      const hrid = String(abilityHrid || '').trim();
      if (!player || !hrid) {
        return false;
      }
      if (!player.abilityLevels || typeof player.abilityLevels !== 'object') {
        player.abilityLevels = {};
      }
      return rememberAbilityLevelInto(player.abilityLevels, hrid, rawLevel);
    },
    setActivePlayerAbilityLevel(slotIndex, rawLevel) {
      const player = this.activePlayer;
      const index = normalizeAbilitySlotIndex(slotIndex);
      if (!player || !Array.isArray(player.abilities) || index < 0 || index >= player.abilities.length) {
        return false;
      }
      const raw = Math.floor(Number(rawLevel));
      if (!Number.isFinite(raw)) {
        return false;
      }
      const level = clamp(raw, 1, MAX_ABILITY_LEVEL);
      player.abilities[index].level = level;
      this.rememberActivePlayerAbilityLevel(player.abilities[index].abilityHrid, level);
      return true;
    },
    ensurePlayerConfig(player = this.activePlayer) {
      return ensurePlayerAdvancedState(player);
    },
    syncActiveResultPlayerToActivePlayer(playerId = this.activePlayerId) {
      const targetPlayerHrid = toPlayerHrid(playerId);
      const summaryRow = Array.isArray(this.results.summaryRows)
        ? this.results.summaryRows.find((row) => String(row?.playerHrid || '') === targetPlayerHrid)
        : null;
      this.results.activeResultPlayerHrid = summaryRow?.playerHrid || targetPlayerHrid;
      return this.results.activeResultPlayerHrid;
    },
    resetIroncowInputs(replacedIds = this.players.map((p) => p.id)) {
      // Imported character slots can reuse the same IDs. Never transfer a previous
      // character's inventory or book progress to its replacement.
      const state = this.ironcowOptimizer;
      for (const id of replacedIds) delete state.sources[id];
      state.draft = null;
      state.reports = {};
      if (!state.runtime.isRunning) {
        state.runtime.phase = '';
        state.runtime.error = '';
      }
    },
    clearOtherPlayersForSoloImport(targetPlayerId = this.activePlayerId) {
      const normalizedTargetId = String(targetPlayerId || this.activePlayerId);
      const hasTargetPlayer = this.players.some((player) => String(player.id) === normalizedTargetId);
      if (!hasTargetPlayer) {
        return false;
      }

      this.players = this.players.map((player) => {
        if (String(player.id) === normalizedTargetId) {
          return player;
        }

        const clearedPlayer = createEmptyPlayerConfig(player.id);
        clearedPlayer.selected = false;
        return clearedPlayer;
      });

      if (!this.queue.byPlayer || typeof this.queue.byPlayer !== 'object') {
        this.queue.byPlayer = createQueueStateByPlayer(this.players);
      }

      for (const player of this.players) {
        if (String(player.id) === normalizedTargetId) {
          continue;
        }

        this.queue.byPlayer[String(player.id)] = createQueuePlayerState(
          this.queue.byPlayer[String(player.id)]?.settings,
        );
        this.setImportedProfileState(player.id, false);
      }

      this.resetIroncowInputs(this.players.filter((p) => String(p.id) !== normalizedTargetId).map((p) => p.id));
      this.persistPlayerAchievements();
      return true;
    },
    clearPlayerSlots(playerIds = []) {
      const normalizedIds = Array.from(
        new Set(
          (Array.isArray(playerIds) ? playerIds : [])
            .map((playerId) => String(playerId || '').trim())
            .filter((playerId) => this.players.some((player) => String(player.id) === playerId)),
        ),
      );
      if (normalizedIds.length === 0) {
        return false;
      }

      const targetIdSet = new Set(normalizedIds);
      this.players = this.players.map((player) => {
        if (!targetIdSet.has(String(player.id))) {
          return player;
        }

        const clearedPlayer = createEmptyPlayerConfig(player.id);
        clearedPlayer.selected = false;
        return clearedPlayer;
      });

      if (!this.queue.byPlayer || typeof this.queue.byPlayer !== 'object') {
        this.queue.byPlayer = createQueueStateByPlayer(this.players);
      }

      for (const playerId of normalizedIds) {
        this.queue.byPlayer[playerId] = createQueuePlayerState(this.queue.byPlayer[playerId]?.settings);
        this.setImportedProfileState(playerId, false);
      }

      this.resetIroncowInputs(normalizedIds);
      this.persistPlayerAchievements();
      return true;
    },
    refreshPlayerDataSnapshot() {
      this.playerDataSnapshot = createPlayerDataSnapshotState();
      return this.playerDataSnapshot;
    },
    async savePlayerDataSnapshot() {
      // ③ 动态化（2026-10-03）：序列化模块按需加载；模块加载失败（刷新页面通常可恢复）与
      // 序列化/落盘等业务失败分开归因，各自 console.warn 留痕（不再向上抛同步异常）。
      let exportSoloConfig;
      try {
        ({ exportSoloConfig } = await loadImportExportMapperModule());
      } catch (error) {
        console.warn('[playerSnapshot] save module load failed:', error);
        return {
          ok: false,
          messageKey: 'common:settingsPage.playerSaveModuleError',
        };
      }

      const snapshotMap = {};
      try {
        for (const player of this.players) {
          const playerId = String(player.id || '');
          if (!playerId) {
            continue;
          }
          snapshotMap[playerId] = exportSoloConfig(player, this.simulationSettings);
        }

        savePlayerDataSnapshotToStorage(snapshotMap);
        this.playerDataSnapshot = createPlayerDataSnapshotState();
        return {
          ok: true,
          savedAt: this.playerDataSnapshot.savedAt,
          messageKey: 'common:settingsPage.playerSaveSuccess',
        };
      } catch (error) {
        console.warn('[playerSnapshot] save failed:', error);
        return {
          ok: false,
          messageKey: 'common:settingsPage.playerSaveError',
        };
      }
    },
    async loadPlayerDataSnapshot() {
      // 玩家配置整体替换入口（2026-10-03）：与 importSoloConfig / importGroupConfig 共用
      // 玩家配置写入串行器——先发起者的 await 后置动作（如桥接侧 clearPlayerSlots）一定排在
      // 后发起者的写入之前，await 窗口内落地的手动写入不再被清除动作误伤。
      return runPlayerConfigMutationExclusive(async () => {
        const loadResult = loadPlayerDataSnapshotFromStorage();
        if (loadResult.status === 'not_found') {
          this.playerDataSnapshot = createPlayerDataSnapshotState();
          return {
            ok: false,
            messageKey: 'common:settingsPage.playerLoadNotFound',
          };
        }

        if (loadResult.status !== 'ok') {
          this.playerDataSnapshot = createPlayerDataSnapshotState();
          return {
            ok: false,
            messageKey: 'common:settingsPage.playerLoadInvalid',
          };
        }

        const loadedPlayerIds = Object.keys(loadResult.playerDataMap || {});
        if (loadedPlayerIds.length === 0) {
          this.playerDataSnapshot = createPlayerDataSnapshotState();
          return {
            ok: false,
            messageKey: 'common:settingsPage.playerLoadInvalid',
          };
        }

        let parseSoloImportConfig;
        try {
          // ③ 动态化（2026-10-03）：快照恢复同样按需加载序列化模块；模块加载失败在此单独
          // 归因并留痕，不再与快照数据问题共用 playerLoadInvalid 反馈。
          ({ importSoloConfig: parseSoloImportConfig } = await loadImportExportMapperModule());
        } catch (error) {
          console.warn('[playerSnapshot] load module load failed:', error);
          this.playerDataSnapshot = createPlayerDataSnapshotState();
          return {
            ok: false,
            messageKey: 'common:settingsPage.playerLoadModuleError',
          };
        }

        try {
          let nextPlayers = [...this.players];
          const sources = {};
          let preferredSimulationSettings = null;
          let fallbackSimulationSettings = null;

          for (const playerId of loadedPlayerIds) {
            const snapshotText = loadResult.playerDataMap[playerId];
            const sourcePlayer =
              nextPlayers.find((player) => String(player.id) === String(playerId)) || createEmptyPlayerConfig(playerId);

            const parsed = parseSoloImportConfig(snapshotText, sourcePlayer, this.simulationSettings);
            if (parsed.ironcowSource) sources[playerId] = parsed.ironcowSource;
            this.ensurePlayerConfig(parsed.player);
            nextPlayers = nextPlayers.map((player) =>
              String(player.id) === String(playerId) ? parsed.player : player,
            );

            if (!fallbackSimulationSettings && parsed?.simulationSettings) {
              fallbackSimulationSettings = {
                ...parsed.simulationSettings,
              };
            }
            if (String(playerId) === String(this.activePlayerId) && parsed?.simulationSettings) {
              preferredSimulationSettings = {
                ...parsed.simulationSettings,
              };
            }

            this.queue.byPlayer[String(playerId)] = createQueuePlayerState(
              this.queue.byPlayer[String(playerId)]?.settings,
            );
            this.setImportedProfileState(playerId, true);
            this.setImportedBaselineSnapshot(playerId, parsed.player);
          }

          this.players = this.players.map((player) => {
            const resolved = nextPlayers.find((candidate) => String(candidate.id) === String(player.id));
            return resolved || player;
          });
          this.persistPlayerAchievements();
          // 快照恢复同样整体替换玩家配置，触发器/预算优化结果随之失效。
          this.resetIroncowInputs(loadedPlayerIds);
          Object.assign(this.ironcowOptimizer.sources, sources);
          this.resetTriggerOptimizerResults();
          this.resetBudgetOptimizerResults();

          const nextSimulationSettings = preferredSimulationSettings || fallbackSimulationSettings;
          if (nextSimulationSettings) {
            this.simulationSettings = {
              ...this.simulationSettings,
              ...nextSimulationSettings,
            };
            // 恢复角色数据时应默认回到常规区域视图，便于立即编辑。
            this.simulationSettings.mode = 'zone';
            this.simulationSettings.useDungeon = false;
            if (!this.simulationSettings.zoneHrid) {
              this.simulationSettings.zoneHrid = String(this.options?.zones?.[0]?.hrid || '');
            }
            this.normalizeRunScope();
            this.normalizeDifficulty();
            // 导入合并携带的 UI 级字段（含主站带回的迷宫升级等级）随之落盘，防止刷新后
            // 回落到上次持久化值；persist 只写 8 字段白名单，mode/zone 等会话级字段不入存储。
            this.persistSimulationUiSettings();
          }

          this.playerDataSnapshot = {
            savedAt: Number(loadResult.savedAt || 0),
            playerDataMap: loadResult.playerDataMap || {},
          };

          return {
            ok: true,
            savedAt: this.playerDataSnapshot.savedAt,
            loadedPlayerIds,
            messageKey: 'common:settingsPage.playerLoadSuccess',
          };
        } catch (error) {
          console.warn('[playerSnapshot] load failed:', error);
          this.playerDataSnapshot = createPlayerDataSnapshotState();
          return {
            ok: false,
            messageKey: 'common:settingsPage.playerLoadInvalid',
          };
        }
      });
    },
    deleteSinglePlayerDataSnapshot(playerId) {
      const targetPlayerId = String(playerId || '');
      if (!targetPlayerId) {
        return {
          ok: false,
          messageKey: 'common:settingsPage.playerDeleteError',
        };
      }

      const loadResult = loadPlayerDataSnapshotFromStorage();
      if (loadResult.status !== 'ok') {
        this.playerDataSnapshot = createPlayerDataSnapshotState();
        return {
          ok: false,
          messageKey: 'common:settingsPage.playerLoadNotFound',
        };
      }

      const nextPlayerDataMap = {
        ...(loadResult.playerDataMap || {}),
      };
      if (!Object.prototype.hasOwnProperty.call(nextPlayerDataMap, targetPlayerId)) {
        return {
          ok: false,
          messageKey: 'common:settingsPage.playerLoadNotFound',
        };
      }

      delete nextPlayerDataMap[targetPlayerId];

      try {
        if (Object.keys(nextPlayerDataMap).length === 0) {
          clearPlayerDataSnapshotFromStorage();
        } else {
          upsertPlayerDataSnapshotToStorage(nextPlayerDataMap);
        }

        this.playerDataSnapshot = createPlayerDataSnapshotState();
        return {
          ok: true,
          messageKey: 'common:settingsPage.playerDeleteSingleSuccess',
          messageOptions: {
            playerId: targetPlayerId,
          },
        };
      } catch (error) {
        return {
          ok: false,
          messageKey: 'common:settingsPage.playerDeleteError',
        };
      }
    },
    deleteAllPlayerDataSnapshots() {
      try {
        clearPlayerDataSnapshotFromStorage();
        this.playerDataSnapshot = createPlayerDataSnapshotState();
        return {
          ok: true,
          messageKey: 'common:settingsPage.playerDeleteAllSuccess',
        };
      } catch (error) {
        return {
          ok: false,
          messageKey: 'common:settingsPage.playerDeleteError',
        };
      }
    },
    persistPlayerAchievements() {
      persistPlayerAchievementsToStorage(this.players);
    },
    clearPersistedPlayerAchievements() {
      clearPlayerAchievementsFromStorage();
    },
    ensureActivePlayerTriggerDefaults(targetHrid) {
      const hrid = String(targetHrid || '');
      if (!hrid) {
        return [];
      }

      const player = this.activePlayer;
      if (!player) {
        return [];
      }

      if (!isPlainObject(player.triggerMap)) {
        player.triggerMap = {};
      }

      const triggers = ensureTriggerMapEntry(player.triggerMap, hrid);
      player.triggerMap[hrid] = sanitizeTriggerList(triggers);
      return deepClone(player.triggerMap[hrid]);
    },
    getActivePlayerTriggers(targetHrid) {
      const hrid = String(targetHrid || '');
      if (!hrid) {
        return [];
      }

      const triggerMap = isPlainObject(this.activePlayer?.triggerMap) ? this.activePlayer.triggerMap : {};
      return deepClone(sanitizeTriggerList(triggerMap[hrid]));
    },
    setActivePlayerTriggers(targetHrid, triggerList) {
      const hrid = String(targetHrid || '');
      if (!hrid) {
        return [];
      }

      const player = this.activePlayer;
      if (!player) {
        return [];
      }

      if (!isPlainObject(player.triggerMap)) {
        player.triggerMap = {};
      }

      player.triggerMap[hrid] = sanitizeTriggerList(triggerList);
      return deepClone(player.triggerMap[hrid]);
    },
    resetActivePlayerTriggersToDefault(targetHrid) {
      const hrid = String(targetHrid || '');
      if (!hrid) {
        return [];
      }

      const player = this.activePlayer;
      if (!player) {
        return [];
      }

      if (!isPlainObject(player.triggerMap)) {
        player.triggerMap = {};
      }

      player.triggerMap[hrid] = sanitizeTriggerList(getDefaultTriggerDtosForHrid(hrid));
      return deepClone(player.triggerMap[hrid]);
    },
    refreshEquipmentSets() {
      this.equipmentSets = loadEquipmentSetsFromStorage();
      return this.equipmentSetEntries;
    },
    saveEquipmentSet(name, playerId = this.activePlayerId) {
      const setName = String(name || '').trim();
      if (!setName) {
        throw new Error('Equipment set name is empty.');
      }

      const normalizedPlayerId = String(playerId || this.activePlayerId);
      const queueState = this.ensureQueueState(normalizedPlayerId);
      if (queueStateHasUnsupportedEquipmentSetQueueChanges(queueState)) {
        throw new Error('common:settingsPage.queueSaveErrorUnsupportedTriggerChange');
      }
      const queueChanges = normalizeEquipmentSetQueueChanges(buildEquipmentSetQueueChangesFromQueueState(queueState));

      this.equipmentSets = {
        ...this.equipmentSets,
        [setName]: {
          savedAt: Date.now(),
          queueChanges,
        },
      };
      persistEquipmentSetsToStorage(this.equipmentSets);
      return this.equipmentSets[setName];
    },
    /**
     * @deprecated 装备套装现在存储队列变更模板。请改用
     * importEquipmentSetQueueChanges(name, playerId) 来应用已保存的套装。
     */
    loadEquipmentSet() {
      return false;
    },
    importEquipmentSetQueueChanges(name, playerId = this.activePlayerId) {
      const setName = String(name || '').trim();
      if (!setName) {
        return {
          ok: false,
          importedCount: 0,
          messageKey: 'common:vue.settings.msgQueueChangesImportFailed',
        };
      }

      const entry = this.equipmentSets?.[setName];
      if (!entry) {
        return {
          ok: false,
          importedCount: 0,
          messageKey: 'common:vue.settings.msgQueueChangesImportFailed',
        };
      }

      const normalizedPlayerId = String(playerId || this.activePlayerId);
      const sourcePlayer = this.players.find((player) => String(player.id) === normalizedPlayerId);
      if (!sourcePlayer) {
        return {
          ok: false,
          importedCount: 0,
          messageKey: 'common:vue.settings.msgQueueChangesImportFailed',
        };
      }

      const queueChanges = normalizeEquipmentSetQueueChanges(entry.queueChanges);
      if (!Array.isArray(queueChanges.items) || queueChanges.items.length <= 0) {
        return {
          ok: false,
          importedCount: 0,
          messageKey: 'common:vue.settings.msgQueueChangesImportEmpty',
        };
      }

      const currentBaselineSnapshot = createEquipmentSetSnapshotFromPlayer(sourcePlayer);
      const importedItems = buildQueueItemsFromQueueChangeTemplates(currentBaselineSnapshot, queueChanges.items);
      if (importedItems.length <= 0) {
        return {
          ok: false,
          importedCount: 0,
          messageKey: 'common:vue.settings.msgQueueChangesImportEmpty',
        };
      }

      const queueState = this.ensureQueueState(normalizedPlayerId);
      queueState.baseline = createQueueBaselineRecord(
        currentBaselineSnapshot,
        null,
        buildQueueBaselineSettings(this.simulationSettings, queueState.settings),
      );
      queueState.items = importedItems;
      queueState.results = [];
      queueState.rawRuns = [];
      queueState.ranking = [];
      queueState.abilityUpgradeCosts = {};
      queueState.isRunning = false;
      queueState.progress = 0;
      queueState.error = '';
      queueState.lastRunAt = 0;

      return {
        ok: true,
        importedCount: importedItems.length,
        messageKey: 'common:vue.settings.msgQueueChangesImported',
      };
    },
    deleteEquipmentSet(name) {
      const setName = String(name || '').trim();
      if (!setName || !this.equipmentSets?.[setName]) {
        return false;
      }

      const nextSets = { ...this.equipmentSets };
      delete nextSets[setName];
      this.equipmentSets = nextSets;
      persistEquipmentSetsToStorage(this.equipmentSets);
      return true;
    },
    setActivePlayer(id) {
      this.activePlayerId = String(id);
      this.ensurePlayerConfig(this.activePlayer);
      this.ensureQueueState(this.activePlayerId);
      if (!Object.prototype.hasOwnProperty.call(this.queue.importedProfileByPlayer, this.activePlayerId)) {
        this.setImportedProfileState(this.activePlayerId, false);
      }
      const player = this.activePlayer;
      if (player && !isPlainObject(player.triggerMap)) {
        player.triggerMap = {};
      }
      this.syncActiveResultPlayerToActivePlayer(this.activePlayerId);
    },
    setLanguage(language) {
      this.ui.language = language === 'zh' ? 'zh' : 'en';
    },
    // 全局游戏模式切换：归一化后写入 state 并立即落盘（persistGameModeToStorage
    // 返回归一化值，非法输入回落标准模式）。
    setGameMode(mode) {
      this.gameMode = persistGameModeToStorage(mode);
    },
    async exportGroupConfig() {
      // 备忘录 0364491149911703552（2026-10-03）：导出前刷新失败不阻断导出，但置位 runtime
      // 标记供反馈面区分「已导出但资产分未刷新」；标记为会话内瞬态（runtime 不落盘），
      // 每次导出开始时重置为未失败，刷新失败的 catch 中置位（并发导出以最后一次写入为准）。
      this.runtime.assetScoreRefreshFailedOnExport = false;
      // ③ 动态化（2026-10-03）：显式导入导出入口共用按需加载的序列化模块。
      const { exportGroupConfig: buildGroupExport } = await loadImportExportMapperModule();
      // 导出前刷新资产分快照，保证导出 JSON 携带的分数与当前配置/行情一致。
      // 候选 A：刷新链路为按需加载（异步）；失败降级 + 控制台告警——不阻断导出，
      // 载荷携带旧快照、下次触发/调用自动重试，仅 console.warn 留痕。
      await this.refreshAssetScores().catch((error) => {
        console.warn('[assetScore] refresh failed (before group export):', error);
        this.runtime.assetScoreRefreshFailedOnExport = true;
      });
      return buildGroupExport(this.players, this.simulationSettings);
    },
    async exportSoloConfig(playerId) {
      // 同 exportGroupConfig：标记为会话内瞬态，每次导出开始时重置为未失败。
      this.runtime.assetScoreRefreshFailedOnExport = false;
      const { exportSoloConfig: buildSoloExport } = await loadImportExportMapperModule();
      const targetId = String(playerId || this.activePlayerId);
      const targetPlayer = this.players.find((player) => player.id === targetId) || this.activePlayer;
      // 导出前刷新（单人）：失败降级 + 控制台告警，不阻断导出。
      await this.refreshAssetScores([targetPlayer.id]).catch((error) => {
        console.warn('[assetScore] refresh failed (before solo export):', error);
        this.runtime.assetScoreRefreshFailedOnExport = true;
      });
      return buildSoloExport(targetPlayer, this.simulationSettings);
    },
    async importGroupConfig(text) {
      // 玩家配置整体替换入口（2026-10-03）：与 importSoloConfig / loadPlayerDataSnapshot 共用
      // 玩家配置写入串行器，语义见 playerConfigMutationQueue 注释。
      return runPlayerConfigMutationExclusive(async () => {
        const { importGroupConfig: parseGroupImportConfig } = await loadImportExportMapperModule();
        const result = parseGroupImportConfig(text, this.players, this.simulationSettings);
        if (result.marketItemValues) {
          this.applyImportedMarketItemValues(
            result.marketItemValues,
            result.marketEstimateSource,
            result.syntheticItemHrids,
            result.syntheticLevelKeys,
          );
        }
        result.players.forEach((player) => this.ensurePlayerConfig(player));
        const byId = Object.fromEntries(result.players.map((player) => [String(player.id), player]));
        this.players = this.players.map((player) => byId[String(player.id)] || player);
        this.persistPlayerAchievements();
        result.players.forEach((player) => {
          this.setImportedProfileState(player.id, true);
          this.setImportedBaselineSnapshot(player.id, player);
        });
        // 玩家配置被整体替换，既有触发器/预算优化结果不再对应任何当前输入。
        this.resetIroncowInputs();
        this.resetTriggerOptimizerResults();
        this.resetBudgetOptimizerResults();
        this.simulationSettings = {
          ...this.simulationSettings,
          ...result.simulationSettings,
        };
        this.normalizeRunScope();
        this.normalizeDifficulty();
        // 导入合并携带的 UI 级字段（含迷宫升级等级）随之落盘（白名单口径同快照恢复分支）。
        this.persistSimulationUiSettings();
        // 导入完成后刷新资产分快照：失败降级 + 控制台告警，不阻断导入；保持
        // await resolve 语义（主站桥接的 await 后置动作时序不变）。
        await this.refreshAssetScores().catch((error) => {
          console.warn('[assetScore] refresh failed (after group import):', error);
        });
        return result;
      });
    },
    async importSoloConfig(text, playerId) {
      // 玩家配置整体替换入口（2026-10-03）：与 importGroupConfig / loadPlayerDataSnapshot 共用
      // 玩家配置写入串行器。主站桥接在 await 之后才执行 clearPlayerSlots 等后置动作，该动作的
      // 先后顺序依赖本队列（见 tampermonkeyImportBridge 的顺序不变量注释）。
      return runPlayerConfigMutationExclusive(async () => {
        const { importSoloConfig: parseSoloImportConfig } = await loadImportExportMapperModule();
        const targetId = String(playerId || this.activePlayerId);
        const currentPlayer = this.players.find((player) => player.id === targetId) || this.activePlayer;
        const result = parseSoloImportConfig(text, currentPlayer, this.simulationSettings);
        // Solo 导入是「替换目标槽位配置」而非「身份迁移」：sanitizePlayerConfig 是
        // 导出/group/快照恢复共用的清洗函数，通用 id 语义（source.id || fallback.id）
        // 的 source.id 优先只在「载荷 id 与目标 id 分歧」时改变结果——solo 的目标由
        // 入参 playerId 决定、载荷 id 无槽位路由职责（group 按载荷 id 路由槽位，匹配
        // 后 source.id 与 fallback.id 恒同值），任由载荷 id 胜出会让携带 id 的 native
        // solo 载荷（modern-solo / modern-player-only；原生导出经 buildExportPlayer
        // 恒携带 id）在顶替目标槽位后带着来源 id——目标 id 从玩家列表消失，此后按
        // 玩家 id 过滤的即时资产分刷新落空（只能等 App.vue 250ms 防抖兜底；导入配置
        // 与槽位原配置签名一致时 watch 不触发，载荷携带的跨会话行情快照将无限期
        // 滞留），imported 标记 / 基线快照 / 桥接 selectAfterImport 全部挂错 id，且
        // 来源 id 撞上其他现有玩家时产生重复 id。与 share-profile /
        // main-site-current-character 分支恒用 fallback.id（= 目标 id）的既有语义
        // 对齐：写入前归一为目标槽位 id。不影响快照保留守卫：configSignature 不含
        // id（equipment/houseRooms/abilities/guildBuffs/工匠茶）；group 导入与快照
        // 恢复按 id 合并的路径不经此处，零影响。
        result.player.id = targetId;
        if (result.marketItemValues) {
          this.applyImportedMarketItemValues(
            result.marketItemValues,
            result.marketEstimateSource,
            result.syntheticItemHrids,
            result.syntheticLevelKeys,
          );
        }
        this.ensurePlayerConfig(result.player);

        this.players = this.players.map((player) => (player.id === targetId ? result.player : player));
        this.persistPlayerAchievements();
        this.setImportedProfileState(targetId, true);
        this.setImportedBaselineSnapshot(targetId, result.player);
        // 玩家配置被替换，既有触发器/预算优化结果不再对应任何当前输入。
        this.resetIroncowInputs([targetId]);
        if (result.ironcowSource) this.ironcowOptimizer.sources[targetId] = result.ironcowSource;
        this.resetTriggerOptimizerResults();
        this.resetBudgetOptimizerResults();
        this.simulationSettings = {
          ...this.simulationSettings,
          ...result.simulationSettings,
        };
        this.normalizeRunScope();
        this.normalizeDifficulty();
        // 导入合并携带的 UI 级字段（含主站桥带回的迷宫升级等级）随之落盘
        // （白名单口径同快照恢复分支），防止刷新后回落。
        this.persistSimulationUiSettings();
        // 导入完成后刷新资产分快照（单人）：失败降级 + 控制台告警，不阻断导入。
        await this.refreshAssetScores([targetId]).catch((error) => {
          console.warn('[assetScore] refresh failed (after solo import):', error);
        });
        return result;
      });
    },
    // 资产分（Gear Score）重算：市场数据不可用且玩家已有快照时的保留语义——
    // 快照仅在「仍与当前配置对应」时保留（导入携带语义的兜底：快照带 configSignature，
    // 与当前配置签名一致，或旧格式快照无签名时向后兼容维持旧行为）；
    // 签名不一致（导入后改配置 / 旧行情快照遇行情重置后改配置）则视为过时，
    // 按当前配置 + 取价链重算（无行情时降级为 vendor/成本法口径，tooltip 来源标记可见）。
    // 值未变化时不写回（App.vue 的资产分 watch 源只跟踪配置签名与行情引用、
    // 不跟踪快照本身；等值守卫同时避免
    // 无谓的引用替换与 UI 重渲染）。
    async refreshAssetScores(playerIds = null) {
      const targets = Array.isArray(playerIds) ? new Set(playerIds.map((id) => String(id))) : null;
      // 候选 A（2026-10-03）：重计算链按需加载（首次经 loadAssetScoreModule 拉取，
      // 此后命中缓存）；加载失败向上抛，调用方以 .catch 兜底为「本次不刷新」+
      // console.warn 留痕（App.vue 与导出/导入调用点，统一 [assetScore] 前缀）。
      const { computePlayerAssetScore, isPricingDataAvailableForAssetScore } = await loadAssetScoreModule();
      const pricingReady = isPricingDataAvailableForAssetScore(this.pricing);
      for (const player of this.players) {
        if (targets && !targets.has(String(player.id))) {
          continue;
        }
        // 保留分支前置短路：行情不可用且已有快照时，仅凭签名比对即可判定保留，
        // 不必先全量 compute 再只为拿 computed.configSignature（该结果在保留时整体丢弃；
        // 记忆化只覆盖装备成本，冷缓存与房屋/技能书/神龛估值每次现算）。
        // 快照无签名（旧格式）时短路在前，不触发签名计算。
        if (!pricingReady && player.assetScore) {
          const snapshotSignature = String(player.assetScore?.configSignature || '');
          // computePlayerAssetScore 写入的 configSignature 即 computeAssetScoreConfigSignature(player)
          //（服务内同一函数、同一 player 归一化），此处直算签名与旧比对严格同值：
          // 与快照签名一致（或快照无签名）才保留，否则视为过时走下方重算。
          if (!snapshotSignature || snapshotSignature === computeAssetScoreConfigSignature(player)) {
            continue;
          }
        }
        const computed = computePlayerAssetScore(player, this.pricing);
        if (computed === null) {
          if (!assetScoreEquals(player.assetScore, null)) {
            player.assetScore = null;
          }
          continue;
        }
        if (!assetScoreEquals(player.assetScore, computed)) {
          player.assetScore = computed;
        }
      }
    },
    ...createPricingActions(),
    ...createFoodOptimizerActions({ loadPlayerMapperModule }),
    ...createTriggerOptimizerActions({ loadPlayerMapperModule }),
    ...createBudgetOptimizerActions({ loadPlayerMapperModule }),
    ...createAdvisorActions({
      loadPlayerMapperModule,
    }),
    ...createSimulationActions({
      loadPlayerMapperModule,
      workerClient,
    }),
    ...createQueueActions({
      ensureQueueMarketPriceSnapshot,
      loadPlayerMapperModule,
      workerClient,
    }),
  },
});
