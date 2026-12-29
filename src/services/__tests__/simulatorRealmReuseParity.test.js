import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

import Player from '../../combatsimulator/player.js';
import Zone from '../../combatsimulator/zone.js';
import { buildSimulationExtraBuffs } from '../../shared/simulationExtraBuffs.js';
import { importSoloConfig } from '../importExportMapper.js';
import { buildPlayersForSimulation, createEmptyPlayerConfig } from '../playerMapper.js';
import { buildSimulationExtra, buildSingleSimulationPayload } from '../simulationDomain.js';
import {
  getWasmProductionDiagnostics,
  setWasmProductionEngineForTests,
  tryRunWasmProductionRound,
} from '../wasmProductionSimulation.js';
import fixture from './fixtures/modernPlayerJunglePlanetFixture.json';

// wasm 产物目录按候选链回退解析：engine/pkg 是本地构建产物（npm run build:wasm 输出，被
// .gitignore 忽略，新 clone / CI / 未跑构建的机器上不存在），优先取最新构建；public/engine/pkg
// 是随仓库提交的部署口径产物，作兜底 —— 避免 describe.runIf 在产物缺失时静默跳过、防线落空。
// 每个候选目录须同时存在 glue（mwi_combat_engine.js）与 wasm（mwi_combat_engine_bg.wasm）才生效。
function resolveWasmPackageDir(root, candidates) {
  for (const segments of candidates) {
    const dir = resolve(root, ...segments);
    if (existsSync(resolve(dir, 'mwi_combat_engine.js')) && existsSync(resolve(dir, 'mwi_combat_engine_bg.wasm'))) {
      return dir;
    }
  }
  return null;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const pkgDir = resolveWasmPackageDir(root, [
  ['engine', 'pkg'],
  ['public', 'engine', 'pkg'],
]);
const gluePath = pkgDir === null ? null : resolve(pkgDir, 'mwi_combat_engine.js');
const wasmPath = pkgDir === null ? null : resolve(pkgDir, 'mwi_combat_engine_bg.wasm');
const wasmPackageBuilt = pkgDir !== null;

const FIXTURE_ZONE_HRID = '/actions/combat/jungle_planet';

// 全新引擎实例：每次用带独立 query 的 glue URL —— 绕过 glue 的「已初始化即返回」保护，
// 取得独立模块实例并各自完成 init（「每场全新 realm」的 wasm 等价物）。
async function loadFreshEngine(realmTag) {
  const glue = await import(/* @vite-ignore */ `${pathToFileURL(gluePath).href}?realm=${realmTag}`);
  await glue.default({ module_or_path: await readFile(wasmPath) });
  return glue;
}

function createSimulationSettings() {
  return {
    mode: 'zone',
    runScope: 'single',
    useDungeon: false,
    zoneHrid: FIXTURE_ZONE_HRID,
    dungeonHrid: '',
    difficultyTier: 1,
    labyrinthHrid: '',
    roomLevel: 100,
    simulationTimeHours: 1,
    mooPass: false,
    comExpEnabled: false,
    comExp: 1,
    comDropEnabled: false,
    comDrop: 1,
    enableHpMpVisualization: false,
  };
}

function buildSeededPayload(seed) {
  const settings = createSimulationSettings();
  const imported = importSoloConfig(JSON.stringify(fixture), createEmptyPlayerConfig(1), settings);
  const playersDto = buildPlayersForSimulation([{ ...imported.player, selected: true }]);
  const payload = buildSingleSimulationPayload(playersDto, settings, [], {
    workerId: 'realm-reuse-parity',
    extra: { ...buildSimulationExtra(settings), enableHpMpVisualization: false },
  });
  payload.logCombatEvents = false;
  payload.seed = seed;
  return payload;
}

// 与生产 worker.js 'start_simulation' 分支同构的装配 + full-result wasm 单轮。
async function runRound(seed) {
  const payload = buildSeededPayload(seed);
  const extraBuffs = buildSimulationExtraBuffs(payload.extra || {});
  const zone = new Zone(payload.zone.zoneHrid, payload.zone.difficultyTier);
  const players = payload.players.map((dto) => {
    const player = Player.createFromDTO(structuredClone(dto));
    player.zoneBuffs = zone.buffs || [];
    player.extraBuffs = extraBuffs;
    return player;
  });

  const output = await tryRunWasmProductionRound({
    useWasmEngine: true,
    players,
    zone,
    labyrinth: null,
    simulationContext: null,
    seed: payload.seed,
    simulationTimeLimit: payload.simulationTimeLimit,
    options: {
      minimalResult: false,
      logCombatEvents: false,
      enableHpMpVisualization: false,
      combatScrollsEnabled: false,
      isGuildTrial: false,
    },
  });
  if (!output) {
    throw new Error(`wasm round unavailable: ${getWasmProductionDiagnostics().lastFallbackReason}`);
  }
  return output.simResult;
}

const describeTitle = wasmPackageBuilt
  ? 'worker realm 复用 parity'
  : 'worker realm 复用 parity（SKIPPED：未找到 wasm 产物，先运行 npm run build:wasm）';

describe.runIf(wasmPackageBuilt)(describeTitle, () => {
  it('独立引擎首场与另一引擎跑过不同种子后的同种子结果逐位一致', async () => {
    // 先在本文件尚未模拟过的模块图中取冷启动结果，立即序列化，避免后续就地修改污染对照。
    const fresh = await loadFreshEngine('fresh');
    setWasmProductionEngineForTests(fresh);
    const first = await runRound(101);
    expect(first.encounters).toBeGreaterThan(0);
    const expected = JSON.stringify(first);

    // 复用 JS 模块图，另起独立 wasm 实例，跑过不同种子后再验证同一个输入。
    const shared = await loadFreshEngine('shared');
    expect(shared).not.toBe(fresh);
    expect(shared.bridge_probe).not.toBe(fresh.bridge_probe);
    setWasmProductionEngineForTests(shared);
    expect(JSON.stringify(await runRound(202))).not.toBe(expected);
    expect(JSON.stringify(await runRound(101))).toBe(expected);
  });
});
