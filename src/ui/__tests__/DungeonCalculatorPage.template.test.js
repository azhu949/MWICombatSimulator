import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import enCommon from '../../../locales/en/common.json';
import zhCommon from '../../../locales/zh/common.json';

const pageSource = readFileSync(resolve(process.cwd(), 'src/ui/pages/DungeonCalculatorPage.vue'), 'utf8');

const controlsStart = pageSource.indexOf('data-dungeon-calculator-controls');
const overviewStart = pageSource.indexOf('data-dungeon-calculator-overview');
const itemsStart = pageSource.indexOf('data-dungeon-calculator-items');
const configCard = pageSource.slice(controlsStart, overviewStart);
const overviewPanel = pageSource.slice(overviewStart, itemsStart);

describe('DungeonCalculatorPage number presentation', () => {
  it('localizes loot names, compact money, precise quantities and the data version', () => {
    expect(pageSource).toContain(
      "return formatCompactAmountForLocale(value, language.value === 'zh' ? 'zh-CN' : 'en-US');",
    );
    expect(pageSource).toContain('formatNumber(item.qty, 3)');
    expect(pageSource).toContain('itemName(item.itemHrid)');
    expect(pageSource).not.toContain('{{ item.itemName }}');
    expect(pageSource).toContain('const dataVersionText = formatDataVersionText(GAME_DATA_VERSION);');
    expect(pageSource).toContain('{{ dataVersionText }}');
    // 原始 ISO UTC 串（含尾部 Z）不得直接上屏。
    expect(pageSource).not.toContain('{{ GAME_DATA_VERSION }}');
  });
});

describe('DungeonCalculatorPage party simulation entry', () => {
  it('binds the simulate entry to the store run state and domain round bounds', () => {
    expect(pageSource).toContain('calculator.simulateRunMinutes()');
    expect(pageSource).toContain('calculator.stopRunMinutesSimulation()');
    expect(pageSource).toContain('calculator.simulation.isRunning');
    expect(pageSource).toContain('calculator.simulationPartySize === 0');
    expect(pageSource).toContain('DUNGEON_CALCULATOR_SIMULATION_MIN_ROUNDS');
    expect(pageSource).toContain('DUNGEON_CALCULATOR_SIMULATION_MAX_ROUNDS');
    expect(pageSource).toContain('simulationProgressText');
    expect(pageSource).toContain('simulationResultText');
    expect(pageSource).toContain('simulationErrorText');
    expect(pageSource).toContain("'common:dungeonCalculator.simulateSummaryConsumables'");
    expect(pageSource).toContain('appliedConsumablesTargets');
  });

  it('binds the overview minutes column to per-dungeon-tier overrides and simulation summaries', () => {
    expect(pageSource).toContain('runMinutesTargetRows');
    expect(pageSource).toContain('onTargetRunMinutesInput');
    expect(pageSource).toContain('setRunMinutesOverride(');
    expect(pageSource).toContain('clearRunMinutesOverride(');
    expect(pageSource).toContain('getRunMinutesOverride(');
    expect(pageSource).toContain('runMinutesInputValue(');
    expect(pageSource).toContain('targetStatusText');
  });

  it('keeps the dungeonCalculator locale namespace symmetric across zh and en', () => {
    expect(Object.keys(enCommon?.dungeonCalculator || {}).sort()).toEqual(
      Object.keys(zhCommon?.dungeonCalculator || {}).sort(),
    );
  });
});

describe('DungeonCalculatorPage configuration and loot', () => {
  it('keeps the consumables and alignment switches in the config card', () => {
    expect(controlsStart).toBeGreaterThan(-1);
    expect(overviewStart).toBeGreaterThan(controlsStart);
    expect(itemsStart).toBeGreaterThan(overviewStart);
    for (const anchor of [
      '@input="onDailyConsumablesCostInput"',
      'calculator.setArtisanTea',
      'calculator.setGuzzlingPouch',
      'calculator.setCommunityBuffLevel',
    ]) {
      expect(configCard).toContain(anchor);
    }
    expect(pageSource).toContain('calculator.setDailyConsumablesCostMillions');
    expect(configCard).toContain(':checked="calculator.config.artisanTea"');
    expect(configCard).toContain(':checked="calculator.config.guzzlingPouch"');
    expect(pageSource).toContain(':disabled="!calculator.config.guzzlingPouch"');
    expect(pageSource).toContain(':model-value="calculator.config.guzzlingLevel"');
    expect(pageSource).toContain('@update:model-value="calculator.setGuzzlingLevel"');
    expect(configCard).toContain(':checked="calculator.config.excludeCapeValue"');
    expect(pageSource).toContain('calculator.setExcludeCapeValue($event.target.checked)');
    expect(configCard).toContain(':checked="calculator.config.excludeCowbellValue"');
    expect(pageSource).toContain('calculator.setExcludeCowbellValue($event.target.checked)');
  });

  it('shows price overrides in the loot dialog and resets invalid edits', () => {
    expect(overviewPanel).toContain('data-dungeon-calculator-open-items');
    expect(pageSource).toContain(':open="itemsDialogOpen"');
    expect(pageSource).toContain('event.target.value = overrideEntryValue(');
    const itemsDialog = pageSource.slice(itemsStart, pageSource.indexOf('</section>', itemsStart));
    expect(itemsDialog).toContain('overrideSummaryText');
    expect(itemsDialog).toContain('calculator.clearAllPriceOverrides()');
    expect(itemsDialog).toContain("'common:dungeonCalculator.priceEditHint'");
    expect(pageSource).toContain("'common:dungeonCalculator.refinementRateLabel'");
  });
});

describe('DungeonCalculatorPage overview', () => {
  it('selects a target on focus and binds the party size to the overview', () => {
    expect(pageSource).toContain('@focus="selectTarget(');
    expect(pageSource).toContain('isCurrentTarget(row.dungeonHrid, row.difficultyTier)');
    expect(overviewPanel).toContain(':model-value="calculator.config.partySize"');
    expect(overviewPanel).toContain('@update:model-value="calculator.setPartySize"');
    expect(overviewPanel).toContain("'common:dungeonCalculator.partySizeHint'");
    expect(zhCommon?.dungeonCalculator?.partySizeHint).toContain('默认 5');
    expect(enCommon?.dungeonCalculator?.partySizeHint).toContain('Defaults to 5');
  });

  it('cycles column sorting through cost and profit and keeps missing values last', () => {
    expect(pageSource).toContain('getCompareSortIndicator');
    expect(pageSource).toContain("compareSort.value = { key: columnKey, metric: 'cost', direction: 'desc' }");
    expect(pageSource).toContain("compareSort.value = { key: '', metric: 'cost', direction: 'desc' }");
    // 缺失值恒排末尾（与多轮结果页 compareRankingRows 同款）。
    expect(pageSource).toContain('if (leftValue == null) return 1;');
    expect(pageSource).toContain('if (rightValue == null) return -1;');
    expect(pageSource).toContain("const COMPARE_BASIS_COLUMNS = Object.freeze(['craft', 'market']);");
    expect(pageSource).toContain(
      "const COMPARE_BASIS_METRIC_FIELDS = Object.freeze({ cost: 'dailyCost', profit: 'dailyProfit' });",
    );
    expect(pageSource).toContain("if (basisColumn && compareSort.value.metric !== 'profit') {");
    expect(pageSource).toContain("compareSort.value.metric = 'profit';");
    expect(pageSource).toContain('const nested = Number(row.keySourceBreakdown?.[key]?.[field]);');
    // 每日产出列与死亡列为纯展示列（2026-10-15）：不提供列头排序入口。
    expect(pageSource).not.toContain("toggleCompareSort('runsPerDay')");
    expect(pageSource).not.toContain("toggleCompareSort('deathsPerRun')");
  });

  it('defaults the compare table to the D1 to D4 dungeon order with tiers ascending', () => {
    expect(pageSource).toContain(
      'const serialDiff = dungeonSerialRank(left.dungeonHrid) - dungeonSerialRank(right.dungeonHrid);',
    );
    expect(pageSource).toContain('return left.difficultyTier - right.difficultyTier;');
    expect(pageSource).toContain('return compareDefaultOrder(a.row, b.row) || a.index - b.index;');
    // 未通关分层优先于默认顺序（门禁不因默认排序而失效）。
    expect(pageSource).toContain('if (a.noClear !== b.noClear) {');
    expect(pageSource).toContain(
      'const columnSortActive = Boolean(sortKey) && COMPARE_SORT_COLUMNS.includes(sortKey);',
    );
    expect(pageSource).toContain(
      'return compareCompareRows(a.row, b.row, sortKey, sortMetric, directionFactor) || a.index - b.index;',
    );
  });

  it('pins non-clear rows last and blocks both selection and minutes edits', () => {
    expect(pageSource).toContain('calculator.simulation.lastResult?.targets');
    expect(pageSource).toContain('compareRowNoClear');
    expect(pageSource).toContain("'common:dungeonCalculator.compareNoClearHint'");
    expect(pageSource).toContain('return a.noClear ? 1 : -1;');
    expect(pageSource).toContain('@click="selectTarget(row.dungeonHrid, row.difficultyTier)"');
    expect(pageSource).toContain('simulationClearedTargetsExist');
    expect(pageSource).toContain(':disabled="targetNoClear(row.dungeonHrid, row.difficultyTier)"');
    expect(pageSource).toContain('if (targetNoClear(dungeonHrid, tier)) {');
  });

  it('compares craft and market cost, profit and delta using the same price basis', () => {
    const craftHeadIndex = pageSource.indexOf("toggleCompareSort('craft')");
    const marketHeadIndex = pageSource.indexOf("toggleCompareSort('market')");
    const deltaHeadIndex = pageSource.indexOf("toggleCompareSort('profitDelta')");
    expect(craftHeadIndex).toBeGreaterThan(-1);
    expect(marketHeadIndex).toBeGreaterThan(craftHeadIndex);
    expect(deltaHeadIndex).toBeGreaterThan(marketHeadIndex);
    const craftCellIndex = pageSource.indexOf('formatMoney(row.keySourceBreakdown.craft.dailyCost)');
    const marketCellIndex = pageSource.indexOf('formatMoney(row.keySourceBreakdown.market.dailyCost)');
    expect(craftCellIndex).toBeGreaterThan(-1);
    expect(marketCellIndex).toBeGreaterThan(craftCellIndex);
    expect(pageSource).toContain('formatMoney(row.keySourceBreakdown.market.dailyProfit)');
    expect(pageSource).toContain('formatMoney(row.keySourceBreakdown.craft.dailyProfit)');
    expect(pageSource).toContain('formatMoney(row.keySourceBreakdown.profitDelta)');
    expect(pageSource).toContain('profitTone(row.keySourceBreakdown.market.dailyProfit)');
    expect(pageSource).toContain('profitTone(row.keySourceBreakdown.craft.dailyProfit)');
    expect(pageSource).toContain('profitTone(row.keySourceBreakdown.profitDelta)');
    expect(zhCommon?.dungeonCalculator?.overviewHint).toContain('左买右卖');
    expect(zhCommon?.dungeonCalculator?.overviewHint).toContain('买成品钥匙');
    expect(enCommon?.dungeonCalculator?.overviewHint).toContain('ask buy / bid sell');
    expect(enCommon?.dungeonCalculator?.overviewHint).toContain('finished keys');
  });

  it('renders the daily output column with runs, entry keys and both chest counts', () => {
    expect(overviewPanel).toContain("t('common:dungeonCalculator.dailyEntryKeysLabel', 'Daily entry keys')");
    expect(overviewPanel).toContain('formatNumber(row.runsPerDay, 2)');
    expect(overviewPanel).toContain('formatNumber(row.mainChestCount * row.runsPerDay, 2)');
    expect(overviewPanel).toContain('formatNumber(row.refinementChestCount * row.runsPerDay, 2)');
  });

  it('binds the deaths column in the overview table to the simulated per-run death average', () => {
    expect(pageSource).toContain('function deathsPerRunText(dungeonHrid, tier)');
    expect(pageSource).toContain('simulationTargetMap.value.get(');
    expect(pageSource).toContain('simRow.deathsPerRun == null');
    expect(pageSource).toContain('return formatNumber(simRow.deathsPerRun, 2);');
    expect(pageSource).toContain('deathsPerRunText(row.dungeonHrid, row.difficultyTier)');
  });

  it('filters overview rows by dungeon and tier before sorting', () => {
    expect(overviewPanel).toContain('v-for="entry in calculator.catalog"');
    expect(overviewPanel).toContain('v-for="tier in COMPARE_FILTER_TIERS"');
    expect(pageSource).toContain('const COMPARE_FILTER_TIERS = Object.freeze([0, 1, 2]);');
    expect(pageSource).toContain('const uncheckedDungeonHrids = ref(new Set());');
    expect(pageSource).toContain('const uncheckedTiers = ref(new Set());');
    expect(pageSource).toContain('return !uncheckedDungeonHrids.value.has(dungeonHrid);');
    expect(pageSource).toContain('return !uncheckedTiers.value.has(tier);');
    expect(overviewPanel).toContain(':checked="isDungeonFilterChecked(entry.actionHrid)"');
    expect(overviewPanel).toContain(':checked="isTierFilterChecked(tier)"');
    expect(overviewPanel).toContain('@change="toggleDungeonFilter(entry.actionHrid, $event.target.checked)"');
    expect(overviewPanel).toContain('@change="toggleTierFilter(tier, $event.target.checked)"');
    expect(pageSource).toContain(
      '(row) => isDungeonFilterChecked(row.dungeonHrid) && isTierFilterChecked(row.difficultyTier),',
    );
    const filterIndex = pageSource.indexOf('calculator.compareRows.filter(');
    const layeredIndex = pageSource.indexOf('const layered = rows.map(');
    expect(filterIndex).toBeGreaterThan(-1);
    expect(filterIndex).toBeLessThan(layeredIndex);
    expect(pageSource).not.toContain('config.uncheckedDungeonHrids');
    expect(pageSource).not.toContain('config.uncheckedTiers');
  });
});
