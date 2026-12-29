import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, vi } from 'vitest';
import { createEmptyPlayerConfig } from '../../../shared/playerConfig.js';
import { dungeonOptions, labyrinthOptions } from '../../../shared/gameDataIndex.js';
import { buildPlayersForSimulation } from '../../playerMapper.js';
import {
  buildFoodCandidate,
  generateFoodOptimizerCompositionCandidates,
  getFoodOptimizerItems,
} from '../../foodOptimizerDomain.js';
import { materializeFoodOptimizerOutcome } from '../../foodOptimizerPruning.js';
import { createFoodOptimizerSearch } from '../../foodOptimizerSearch.js';
import { createFoodOptimizerEvaluator, getFoodOptimizerResources } from '../../foodOptimizerSimulation.js';
import { loadWasmEngine } from '../../wasmEngineLoader.js';
import { setWasmProductionEngineForTests } from '../../wasmProductionSimulation.js';

// JS 引擎（CombatSimulator）已物理删除——本文件不再提供 JS 引擎 oracle
// （referenceFoodOptimizerRound / simulateFoodOptimizerRoundOnJsEngine）。等价性
// 断言改用生产 wasm 轮（simulateFoodOptimizerRound 本身）；引擎输出漂移防线在
// fixtures/golden 快照 + cargo test。真轮次用例统一由这里注入真实 wasm 引擎。
const supportRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const supportGluePath = resolve(supportRoot, 'engine', 'pkg', 'mwi_combat_engine.js');
const supportWasmPath = resolve(supportRoot, 'engine', 'pkg', 'mwi_combat_engine_bg.wasm');
if (existsSync(supportGluePath) && existsSync(supportWasmPath)) {
  setWasmProductionEngineForTests(
    await loadWasmEngine({ glueUrl: pathToFileURL(supportGluePath).href, moduleOrPath: readFile(supportWasmPath) }),
  );
}

export function createFoodOptimizerFixture({
  target = 'zone',
  foodSlots = 2,
  activePlayerId = '1',
  party = false,
  scrolls = false,
  seconds = 600,
  rounds = 3,
  thresholdStepPercent = 25,
  fullCatalog = false,
  noManaUse = false,
  intelligenceLevel = 1,
  staminaLevel = 100,
  zoneHrid = '/actions/combat/fly',
  equippedHpThreshold,
  level = 30,
} = {}) {
  const configs = Array.from({ length: party ? 2 : 1 }, (_, index) => {
    const player = createEmptyPlayerConfig(index + 1);
    player.selected = true;
    for (const key of Object.keys(player.levels)) player.levels[key] = level;
    if (player.id === activePlayerId && !noManaUse)
      player.abilities[0] = { abilityHrid: '/abilities/fireball', level: 1 };
    return player;
  });
  const players = structuredClone(buildPlayersForSimulation(configs));
  const player = players.find((entry) => entry.hrid === `player${activePlayerId}`);
  player.intelligenceLevel = intelligenceLevel;
  player.staminaLevel = staminaLevel;
  if (foodSlots > 1)
    player.equipment['/equipment_types/pouch'] = {
      hrid: foodSlots === 3 ? '/items/large_pouch' : '/items/small_pouch',
      enhancementLevel: 0,
    };
  if (scrolls) player.combatScrolls = { '/items/seal_of_combat_drop': { quantity: 1 } };
  const foods = ['/items/gummy', '/items/star_fruit_yogurt', '/items/donut', '/items/blueberry_cake'];
  const request = {
    activePlayerId,
    rounds,
    seeds: Array.from({ length: rounds }, (_, index) => index + 1),
    prices: {
      priceTable: Object.fromEntries(foods.map((hrid, index) => [hrid, { ask: (index + 1) * 10 }])),
      consumableMode: 'ask',
    },
    payload: {
      players,
      extra: { combatScrollsEnabled: scrolls },
      simulationTimeLimit: seconds * 1e9,
      zone:
        target === 'labyrinth'
          ? null
          : { zoneHrid: target === 'dungeon' ? dungeonOptions[0].hrid : zoneHrid, difficultyTier: 0 },
      labyrinth: target === 'labyrinth' ? { labyrinthHrid: labyrinthOptions[0].hrid, roomLevel: 40, crates: [] } : null,
    },
  };
  const resources = getFoodOptimizerResources(request);
  if (resources.foodSlots !== foodSlots) throw new Error('Fixture food slot count does not match its equipment.');
  const items = getFoodOptimizerItems({
    ...resources,
    thresholdStepPercent,
    prices: request.prices.priceTable,
    consumableMode: request.prices.consumableMode,
  }).filter((food) => fullCatalog || foods.includes(food.hrid));
  if (equippedHpThreshold !== undefined) {
    const equipped = buildFoodCandidate(
      items
        .filter((item) => item.kind === 'hp')
        .slice(0, foodSlots)
        .map((item) => ({ ...item, threshold: equippedHpThreshold })),
    );
    player.food = Array.from({ length: 3 }, (_, index) =>
      equipped.food[index] ? { hrid: equipped.food[index], triggers: equipped.triggerMap[equipped.food[index]] } : null,
    );
  }
  return { request, items, foodSlots };
}

// 死亡预算的独立实现（刻意不复用生产侧 helper，避免同一个错误在两边同时成立）：候选少带
// 食物（槽位少于基线携带槽位数）时必须严格更少死，其余情况沿用「不高于基线累计死亡」。
export function referenceDeathBudget(request, candidate, baselineDeaths = Infinity) {
  if (!candidate) return baselineDeaths;
  const food = request.payload.players.find((player) => player.hrid === `player${request.activePlayerId}`)?.food || [];
  return candidate.slots.length < food.filter(Boolean).length ? Math.max(0, baselineDeaths - 1) : baselineDeaths;
}

export function physicalFoodOptimizerResult(result) {
  if (!result.feasible) return { feasible: false };
  return {
    feasible: true,
    deaths: result.deaths,
    costPerHour: result.costPerHour,
    foodUsed: result.foodUsed,
    roundsCompleted: result.roundsCompleted,
    samples: result.samples.map(
      ({ seed, deaths, ranOutOfMana, foodUsed, costPerHour, stoppedEarly, simulatedTime }) => ({
        seed,
        deaths,
        ranOutOfMana,
        foodUsed,
        costPerHour,
        stoppedEarly,
        simulatedTime,
      }),
    ),
  };
}

export const rankedPhysical = (results) =>
  results.map((result) => ({ signature: result.signature, result: physicalFoodOptimizerResult(result) }));

export async function runSerialFoodSearch(fixture, searchMode) {
  const request = { ...fixture.request };
  if (searchMode !== undefined) request.searchMode = searchMode;
  const covered = new Map();
  const duplicates = [];
  const sentCutoffs = [];
  const progressValues = [];
  const accept = (candidate, result) => {
    if (covered.has(candidate.signature)) duplicates.push(candidate.signature);
    covered.set(candidate.signature, result);
  };
  let evaluate;
  const client = {
    stop: vi.fn(),
    async call(message, progress) {
      if (message.type === 'init') {
        evaluate = createFoodOptimizerEvaluator(message.request, {
          collectThresholds: message.collectThresholds,
          sharedRounds: message.sharedRounds,
          items: message.items,
        });
        return;
      }
      if (message.candidate) sentCutoffs.push(message.costCutoff);
      return evaluate(message.candidate, message.deathBudget, progress, message.reusableSamples, message.costCutoff);
    },
  };
  // workerLimit 1 保持 oracle 对照串行（覆盖率记账免于并发竞态）；轮次种子本身
  // 确定，真 worker 池的并发分发由 pool 相关测试覆盖。
  const report = await createFoodOptimizerSearch({
    ...fixture,
    request,
    workerLimit: 1,
    workerFactory: () => client,
    onUpdate(_, progress) {
      progressValues.push(progress.progress);
    },
    onCoverage(coverage) {
      if (coverage.candidate) accept(coverage.candidate, coverage.result);
      else
        for (const candidate of generateFoodOptimizerCompositionCandidates(coverage.items)) {
          if (candidate.signature === coverage.excludedSignature) continue;
          accept(candidate, materializeFoodOptimizerOutcome(coverage.evidence, candidate));
        }
    },
  }).done;
  expect(report.status, report.error).toBe('completed');
  expect(report.complete).toBe(true);
  expect(duplicates).toEqual([]);
  expect(client.stop).toHaveBeenCalled();
  expect(progressValues.at(-1)).toBe(1);
  expect(progressValues.every((value, index) => index === 0 || value >= progressValues[index - 1])).toBe(true);
  expect(report.request.searchMode).toBe(searchMode ?? 'complete');
  if (report.request.searchMode === 'complete') {
    expect(report.stats.prunedCandidates).toBe(0);
    expect(sentCutoffs.every((cutoff) => cutoff == null || cutoff === Infinity)).toBe(true);
  }
  return { report, covered, sentCutoffs };
}
