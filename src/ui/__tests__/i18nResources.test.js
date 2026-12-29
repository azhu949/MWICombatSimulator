import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import enCommon from '../../../locales/en/common.json';
import zhCommon from '../../../locales/zh/common.json';
import {
  FOOD_OPTIMIZER_MAX_ROUNDS,
  FOOD_OPTIMIZER_MAX_STEP_PERCENT,
  FOOD_OPTIMIZER_MIN_ROUNDS,
  FOOD_OPTIMIZER_MIN_STEP_PERCENT,
} from '../../services/foodOptimizerDomain.js';
import {
  TRIGGER_OPTIMIZER_MAX_CANDIDATE_LIMIT,
  TRIGGER_OPTIMIZER_MAX_MAX_ROUNDS,
  TRIGGER_OPTIMIZER_MAX_ROUNDS,
  TRIGGER_OPTIMIZER_MAX_SIMULATION_HOURS,
  TRIGGER_OPTIMIZER_MIN_CANDIDATE_LIMIT,
  TRIGGER_OPTIMIZER_MIN_MAX_ROUNDS,
  TRIGGER_OPTIMIZER_MIN_ROUNDS,
  TRIGGER_OPTIMIZER_MIN_SIMULATION_HOURS,
} from '../../services/triggerOptimizerDomain.js';

const SRC_ROOT = fileURLToPath(new URL('../../../src', import.meta.url));

function collectUiSourceFiles() {
  const files = [];
  (function walk(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);
      if (entry.name === '__tests__') continue;
      if (entry.isDirectory()) walk(entryPath);
      else if (/\.(js|vue|mjs)$/.test(entry.name)) files.push(entryPath);
    }
  })(SRC_ROOT);
  return files;
}

const UI_SOURCE_TEXTS = collectUiSourceFiles().map((file) => ({
  file,
  source: readFileSync(file, 'utf8'),
}));

describe('common locale resources', () => {
  it('keeps non-empty common resource keys synchronized across locales', () => {
    function keys(bundle, prefix = '') {
      return Object.entries(bundle).flatMap(([name, value]) => {
        const key = prefix + name;
        if (value && typeof value === 'object') return keys(value, key + '.');
        if (typeof value !== 'string' || !value.trim()) throw new Error('Empty locale key: ' + key);
        return key;
      });
    }
    expect(keys(enCommon).sort()).toEqual(keys(zhCommon).sort());
  });

  it('keeps the Iron Cow scoring explanation consistent with the time-based objective', () => {
    // 铁牛口径：不涉及金币市场，目标是「自己时间内的物品产出效率」（递归全链工时）。
    expect(zhCommon?.advisor?.scoreExplainIroncow1).toContain('自己时间内的物品产出效率');
    expect(zhCommon?.advisor?.scoreExplainIroncow1).toContain('递归');
    expect(zhCommon?.advisor?.scoreExplainIroncow1).not.toContain('收益不参与评分');
    expect(enCommon?.advisor?.scoreExplainIroncow1).toContain('item throughput per hour of your own time');
    expect(enCommon?.advisor?.scoreExplainIroncow1).not.toContain('profit does not affect the score');
  });

  it('explains the balanced skilling tolerance relative to the absolute baseline', () => {
    expect(zhCommon?.skilling?.balancedModeDescription).toContain('最低净成本/经验');
    expect(zhCommon?.skilling?.balancedModeDescription).toContain('基准 + |基准| × {{percent}}%');
    expect(zhCommon?.skilling?.balancedCostTolerance).toBe('成本容忍度');
    expect(zhCommon?.skilling?.balancedCostToleranceHint).toContain('当前等级净成本/经验');
    expect(zhCommon?.skilling?.balancedCostToleranceChanged).toContain('{{resultPercent}}%');
    expect(enCommon?.skilling?.balancedModeDescription).toContain('full-level route');
    expect(enCommon?.skilling?.balancedModeDescription).toContain('baseline + {{percent}}% of |baseline|');
  });

  it('describes empty trigger rules as unconditional in both languages', () => {
    expect(enCommon.queue.triggerState.disabled).toBe('No conditions');
    expect(zhCommon.queue.triggerState.disabled).toBe('无条件');
    expect(zhCommon?.triggerOptimizer?.candidate?.disabledHint).toContain('并非禁用');
    expect(enCommon?.triggerOptimizer?.candidate?.disabledHint).toContain('not disabled');
  });

  it('keeps the trigger optimizer bound copy in sync with the domain range constants', () => {
    // invalidSettings 内嵌「权重 0–100（出现两次）/ 搜索轮数 1–5 / 每技能候选 2–20 / 重复次数 1–12 /
    // 时长 1–168」；常量改了文案没改，提示就会与校验不一致（2026-09-27 正是这样抓到「候选上限」文案
    // 停在 16、常量已是 20 的漂移）。按出现顺序比对（两种语言同序）。
    const bounds = [
      0,
      100,
      100,
      TRIGGER_OPTIMIZER_MIN_MAX_ROUNDS,
      TRIGGER_OPTIMIZER_MAX_MAX_ROUNDS,
      TRIGGER_OPTIMIZER_MIN_CANDIDATE_LIMIT,
      TRIGGER_OPTIMIZER_MAX_CANDIDATE_LIMIT,
      TRIGGER_OPTIMIZER_MIN_ROUNDS,
      TRIGGER_OPTIMIZER_MAX_ROUNDS,
      TRIGGER_OPTIMIZER_MIN_SIMULATION_HOURS,
      TRIGGER_OPTIMIZER_MAX_SIMULATION_HOURS,
    ];
    for (const locale of [enCommon, zhCommon]) {
      const numbers = (locale.triggerOptimizer.invalidSettings.match(/\d+/g) || []).map(Number);
      expect(numbers).toEqual(bounds);
    }
  });

  it('does not duplicate game-defined labels in the common locale', () => {
    for (const common of [enCommon, zhCommon]) {
      expect(common?.vue?.home?.levelLabels).toBeUndefined();
      expect(common?.vue?.home?.equipmentLabels).toBeUndefined();
      expect(common?.vue?.home?.combatStats).toBeUndefined();
      expect(common?.vue?.home?.combatStatsTitle).toBeUndefined();
      expect(common?.vue?.home?.dungeon).toBeUndefined();
      expect(common?.vue?.home?.guildBuffCombat).toBeUndefined();
      expect(common?.vue?.results?.ability).toBeUndefined();
      expect(common?.queue?.changeCategory?.food).toBeUndefined();
      expect(common?.queue?.changeCategory?.drink).toBeUndefined();
      expect(common?.settingsPage?.playerSnapshotTableDungeon).toBeUndefined();
      expect(common?.settingsPage?.playerSnapshotTableLabyrinth).toBeUndefined();
    }
    expect(zhCommon?.enhancement?.observatoryLevel).toBeUndefined();
    expect(zhCommon?.enhancement?.philosophersMirror).toBeUndefined();
  });

  it('keeps the manual price validation message tied to the item, level and positive price', () => {
    for (const { queue } of [enCommon, zhCommon]) {
      expect(queue.manualPriceInvalidRow).toContain('{{name}} +{{level}}');
    }
    expect(enCommon.queue.manualPriceInvalidRow).toContain('greater than 0');
    expect(zhCommon.queue.manualPriceInvalidRow).toContain('大于 0');
  });

  it('keeps the multi-round first-round note interpolating the real first successful round', () => {
    // 首轮失败时明细来自第 2+ 个成功轮：两种语言的 firstRoundNote 都必须带 {{round}} 插值
    // （store 的 firstSuccessfulRound 提供），否则页面会退回写死的「第 1 轮」误导解读。
    // 该键同时用于时序图与结果详情标注，两处文案必须覆盖「timeline / result details」。
    expect(enCommon?.vue?.results?.multiRound?.firstRoundNote).toContain('{{round}}');
    expect(enCommon?.vue?.results?.multiRound?.firstRoundNote).toContain('{{rounds}}');
    expect(zhCommon?.vue?.results?.multiRound?.firstRoundNote).toContain('{{round}}');
    expect(zhCommon?.vue?.results?.multiRound?.firstRoundNote).toContain('{{rounds}}');
    expect(enCommon?.vue?.results?.multiRound?.firstRoundNote).toContain('result details');
    expect(zhCommon?.vue?.results?.multiRound?.firstRoundNote).toContain('结果详情');
  });

  it('keeps the multi-round wipe-events empty note synchronized across locales', () => {
    // 多轮运行逐轮关闭战斗事件日志（内存权衡）：Wipe 空态必须说明真实原因（未采集），
    // 不能沿用单轮的「未检测到团灭事件」——两种语言都必须存在该说明键，且键集对齐。
    expect(enCommon?.vue?.results?.multiRound?.wipeEventsNotRecorded).toContain('combat event logs');
    expect(enCommon?.vue?.results?.multiRound?.wipeEventsNotRecorded).toContain('single round');
    expect(zhCommon?.vue?.results?.multiRound?.wipeEventsNotRecorded).toContain('战斗事件日志');
    expect(zhCommon?.vue?.results?.multiRound?.wipeEventsNotRecorded).toContain('1 轮');
  });

  it('keeps the ironcow game mode copy using the established Iron Cow spelling', () => {
    // 铁牛的英文文案必须统一沿用既有译法 Iron Cow（见 advisor.presetIroncow /
    // scoreExplainIroncow*），不允许再次漂移为 Ironcow 连写造成英文界面两种拼法。
    const appCopy = enCommon?.vue?.app || {};
    const ironcowCopyValues = [
      appCopy.gameModeIroncow,
      appCopy.switchToIroncowMode,
      appCopy.gameModeSwitchLocked,
      appCopy.ironcowInProgress,
    ];
    for (const value of ironcowCopyValues) {
      expect(value).toContain('Iron Cow');
      expect(value).not.toMatch(/Ironcow/);
    }
  });

  it('references only English fallbacks inside the market indicator', () => {
    const indicatorPath = path.join(SRC_ROOT, 'ui/components/MarketPriceIndicator.vue');
    const indicatorSource = UI_SOURCE_TEXTS.find(({ file }) => file === indicatorPath).source;
    const cjk = /[\u3000-\u303F\u4E00-\u9FFF\uFF00-\uFFEF]/;
    const fallbackStrings = [...indicatorSource.matchAll(/FALLBACK_[A-Z_]+ = '([^']*)'/g)].map((match) => match[1]);
    expect(fallbackStrings.length).toBeGreaterThan(0);
    for (const fallback of fallbackStrings) {
      expect(cjk.test(fallback)).toBe(false);
    }
  });

  it('keeps every t() fallback string in English across the UI source', () => {
    // 缺键时直接显示 fallback，避免英文界面漏出中文文案。
    const cjk = /[\u3000-\u303F\u4E00-\u9FFF\uFF00-\uFFEF]/;
    const callRe = /\bt\(\s*'(common:[^']+)'\s*,\s*('((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\])*)`)/gs;
    const offenders = [];
    for (const { file, source } of UI_SOURCE_TEXTS) {
      let match;
      while ((match = callRe.exec(source))) {
        const fallback = match[3] ?? match[4] ?? match[5] ?? '';
        if (cjk.test(fallback)) offenders.push(`${path.relative(SRC_ROOT, file)}: ${match[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the food optimizer bound copy in sync with the domain range constants', () => {
    // invalidSettings 内嵌 1/100/1/10；常量改了文案没改，提示就会与校验不一致。
    // 按出现顺序比对，既允许两种语言的措辞差异，又能捕捉区间错位或漏改。
    const bounds = [
      FOOD_OPTIMIZER_MIN_STEP_PERCENT,
      FOOD_OPTIMIZER_MAX_STEP_PERCENT,
      FOOD_OPTIMIZER_MIN_ROUNDS,
      FOOD_OPTIMIZER_MAX_ROUNDS,
    ];
    for (const locale of [enCommon, zhCommon]) {
      const numbers = (locale.foodOptimizer.invalidSettings.match(/\d+/g) || []).map(Number);
      expect(numbers).toEqual(bounds);
    }
  });

  it('resolves every literal common: t() key from both locale files', () => {
    // UI 引用的字面 common: 键必须在 en/zh 的 common.json 中均可解析：漏键时
    // fallback 文案会直接上屏（zh 模式侥幸正确、en 模式语言错乱），且模板
    // 测试只锚定已知键，无法发现这类缺键。
    const keyRe = /\bt\(\s*'(common:[^']+)'/g;
    const resolve = (resources, key) =>
      key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), resources);
    const missing = [];
    const seen = new Set();
    for (const { file, source } of UI_SOURCE_TEXTS) {
      let match;
      while ((match = keyRe.exec(source))) {
        const key = match[1];
        if (seen.has(key)) continue;
        seen.add(key);
        const dotted = key.slice('common:'.length);
        if (resolve(enCommon, dotted) === undefined || resolve(zhCommon, dotted) === undefined) {
          missing.push(`${path.relative(SRC_ROOT, file)}: ${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
