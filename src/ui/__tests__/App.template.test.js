import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_REMINDER_STORAGE_KEY,
  BASELINE_REMINDER_STORAGE_VERSION,
  dismissBaselineReminder,
  isBaselineReminderDismissed,
  readBaselineReminderState,
} from '../baselineReminder.js';

const appSource = readFileSync(new URL('../App.vue', import.meta.url), 'utf8');
const homePageSource = readFileSync(new URL('../pages/HomePage.vue', import.meta.url), 'utf8');
const homeSimulationPanelSource = readFileSync(
  new URL('../components/home/HomeSimulationPanel.vue', import.meta.url),
  'utf8',
);
const commandBarSource = readFileSync(new URL('../components/CombatCommandBar.vue', import.meta.url), 'utf8');
const playerCards = readFileSync(new URL('../components/PlayerCardsStrip.vue', import.meta.url), 'utf8');
const importModal = readFileSync(new URL('../components/home/HomeImportExportModal.vue', import.meta.url), 'utf8');

// 铁牛模式源 watcher 的定向契约（2026-10-19）：替代原 `not.toContain('watch(isIroncowMode,')`
// 全局字面负断言——后者只拦「单行 hug」一种书写形态，getter 形态（() => isIroncowMode.value）
// 与带 options / async 回调的折行形态都能绕过，且会一并拒绝以模式为源的其它自然 watcher
//（清理定时器、关闭其它弹窗、埋点）。这里收窄为「模式源 watcher 块内不得出现完成弹窗清扫」：
// 允许自然写法，继续禁止「模式切换 → 清扫完成弹窗」的补偿回补（删除依据：关闭分支经
// 遮罩+单向锁+抑制条件三重堵截不可达，见 App.vue 完成通知 watch 注释）。
const ironcowSourcedWatchPattern = /watch\(\s*(?:\(\s*\)\s*=>\s*)?isIroncowMode(?:\.value)?\s*,/g;
function expectNoIroncowWatchClearsCompletionDialog(source) {
  const matches = [...source.matchAll(ironcowSourcedWatchPattern)];
  matches.forEach((match, index) => {
    // 切片到本 watch 调用结尾与下一个模式源 watch 起点中的较近者（后者兜底防跨块）。
    const callEnd = source.indexOf('});', match.index);
    const nextStart = matches[index + 1]?.index ?? source.length;
    const blockEnd = Math.min(callEnd === -1 ? source.length : callEnd + 3, nextStart);
    const block = source.slice(match.index, blockEnd);
    expect(block).not.toContain('closeSimulationCompleteModal');
    expect(block).not.toContain('simulationCompleteModalOpen');
  });
}

describe('App shell contracts', () => {
  it('binds the command bar and player cards to route and game mode', () => {
    expect(appSource).toContain('<CombatCommandBar');
    expect(appSource).toContain('<PlayerCardsStrip');
    expect(appSource).toContain('v-if="showCombatToolbar"');
    expect(appSource).toContain('route.meta?.showCombatToolbar !== false');
    expect(appSource).toContain('v-if="showPlayerCardsStrip && simulator.players.length"');
    expect(appSource).toContain(':players="simulator.players"');
    expect(appSource).toContain(':active-player-id="simulator.activePlayerId"');
    expect(appSource).toContain('@select-player="simulator.setActivePlayer"');
    // 铁牛态隐藏战斗指令栏，但顶栏玩家卡片条保留（角色选择/命名与市场无关），
    // 资产分徽章按模式关闭（铁牛不计金币口径价值）。
    expect(appSource).toContain(':show-asset-score="!isIroncowMode"');
    expect(appSource).toContain(
      '() => (showCombatToolbar.value || isIroncowMode.value) && route.meta?.showCombatToolbar !== false,',
    );
    expect(playerCards).toContain('v-if="showAssetScore && player.assetScore"');
    expect(playerCards).toContain('v-model="player.name"');
    expect(commandBarSource).not.toContain('player.assetScore');
  });

  it('shows scores in both player selectors and falls back for unnamed import targets', () => {
    expect(homeSimulationPanelSource).toContain('formatAssetScoreLabel');
    expect(homeSimulationPanelSource).toContain('assetScoreText');
    expect(importModal).toContain('playerAssetScoreLabel(player)');
    expect(importModal).toContain('formatAssetScoreLabel');
    expect(importModal).toContain("`Player ${player?.id || ''}`");
  });

  it('PlayerCardsStrip（顶栏）：面板坐标随滚动/缩放跟随（scroll capture + resize）', () => {
    // fixed 面板不能只算一次坐标：scroll 事件不冒泡，必须 capture 注册才能捕获
    // overflow-x-auto 容器的横向滚动；resize 覆盖窗口尺寸变化与浏览器缩放。
    expect(playerCards).toContain("window.addEventListener('scroll', scheduleAssetScoreDetailsPositionUpdate, true)");
    expect(playerCards).toContain("window.addEventListener('resize', scheduleAssetScoreDetailsPositionUpdate)");
    // 注销与注册的 capture 标志一致；rAF 合帧重算并在组件卸载时取消，避免泄漏。
    expect(playerCards).toContain(
      "window.removeEventListener('scroll', scheduleAssetScoreDetailsPositionUpdate, true)",
    );
    expect(playerCards).toContain("window.removeEventListener('resize', scheduleAssetScoreDetailsPositionUpdate)");
    expect(playerCards).toContain('window.requestAnimationFrame');
    expect(playerCards).toContain('window.cancelAnimationFrame');
  });

  it('keeps cached score text sensitive to the active language', () => {
    expect(playerCards).toContain(
      'const buildAssetScoreTooltip = memoizeAssetScoreTextBySnapshot(buildAssetScoreTooltipUncached)',
    );
    expect(playerCards).toContain(
      'const buildAssetScoreDetailsText = memoizeAssetScoreTextBySnapshot(buildAssetScoreDetailsTextUncached)',
    );
    const memoStart = playerCards.indexOf('function memoizeAssetScoreTextBySnapshot');
    const memoEnd = playerCards.indexOf('const buildAssetScoreTooltip =');
    expect(memoStart).toBeGreaterThan(-1);
    expect(memoEnd).toBeGreaterThan(memoStart);
    const memoBody = playerCards.slice(memoStart, memoEnd);
    expect(memoBody.indexOf('language.value')).toBeGreaterThan(-1);
    expect(memoBody.indexOf('return cached;')).toBeGreaterThan(memoBody.indexOf('language.value'));
  });

  it('previews unread patch notes on request and marks entries read on page entry', () => {
    expect(appSource).toContain("nextRouteName === 'patch-notes'");
    expect(appSource).toContain('markPatchNotesReadOnPageEntry();');
    expect(appSource).toContain('@open-patch-notes="openPatchNotesUnreadModal"');
    expect(appSource).not.toContain('nextCount > 0 && prevCount === 0');
    expect(appSource).toContain(':open="patchNotesUnreadModalOpen"');
    expect(appSource).toContain('patchNotesUnreadPreviewEntryIds.value = unread.map((entry) => entry.entryId)');
    expect(appSource).toContain(
      'const previewEntryIds = patchNotesUnreadPreviewItems.value.map((entry) => entry.entryId);',
    );
    expect(appSource).toContain('markPatchNoteEntriesAsRead({');
    expect(appSource).toContain('refreshPatchNoteUnreadEntries();');
    expect(appSource).toContain("await router.push({ name: 'patch-notes' });");
    expect(appSource).toContain('initial-focus-selector="[data-patch-notes-dismiss]"');
    expect(appSource).toContain("closePatchNotesUnreadModal('programmatic')");
    expect(appSource).toContain("closeReason === 'escape' || closeReason === 'backdrop'");
    expect(appSource).toContain('<PatchNoteSections :sections="entry.sections" />');
  });

  it('keeps theme and language as accessible global actions', () => {
    const indicatorIndex = appSource.indexOf('<MarketPriceIndicator');
    expect(indicatorIndex).toBeGreaterThan(-1);
    expect(appSource.indexOf(':aria-label="themeToggleAriaLabel"')).toBeGreaterThan(indicatorIndex);
    expect(appSource).toContain('@click="toggleTheme"');
    expect(appSource).toContain(':aria-label="languageToggleAriaLabel"');
    expect(appSource).toContain('languageToggleLabel');
    expect(appSource).toContain('common:vue.app.switchToLightTheme');
    expect(appSource).toContain('common:vue.app.switchToDarkTheme');
  });

  it('renders an empty placeholder instead of pages while in ironcow mode, except home and advisor', () => {
    // 铁牛模式空态契约：尚未按铁牛口径接入的页面替换为极简占位；首页（玩家数据
    // 导入入口）与刷图推荐页放行，补丁说明页例外；战斗工具栏与市场价指示器隐藏。
    expect(appSource).toContain(
      'const showCombatToolbar = computed(() => !isIroncowMode.value && route.meta?.showCombatToolbar !== false);',
    );
    // 占位条件逐项断言（规避 prettier 折行差异）：三种放行页 + 铁牛模式门。
    expect(appSource).toContain("route.name !== 'patch-notes'");
    expect(appSource).toContain("route.name !== 'home'");
    expect(appSource).toContain("route.name !== 'advisor'");
    expect(appSource).toContain('data-ironcow-placeholder');
    expect(appSource).toContain('common:vue.app.ironcowInProgress');
    expect(appSource).toContain('common:vue.app.ironcowJoinGroup');
    expect(appSource).toContain('FALLBACK_IRONCOW_JOIN_GROUP');
    expect(appSource).toContain('<MarketPriceIndicator v-if="!isIroncowMode" />');
    expect(appSource).toContain(':ironcow-mode="isIroncowMode"');
    // 铁牛态首页保留装备、配装、等级与战斗属性（含基础设置/战斗属性分页），
    // 只隐藏模拟入口（模拟参数、完整结果分页、工作台摘要）与市场相关块；
    // 数据导入入口留在「角色与加成」面板的按钮区（不设独立导入卡片）。
    expect(homePageSource).not.toContain('data-ironcow-home-import');
    expect(homePageSource).toContain('const isIroncowMode = computed(() => simulator.gameMode === GAME_MODE_IRONCOW);');
    expect(homePageSource).toContain("tab.value !== 'results'");
    expect(homePageSource).toContain('v-if="!isIroncowMode"');
    // 铁牛态仍保留加成来源与加成开关（房屋 / 成就 / 公会 shrine / 战斗卷轴 / MooPass /
    // 社区经验与掉落），只隐藏模拟参数、市场估值与开始/停止按钮。
    expect(homeSimulationPanelSource).toContain("t('common:vue.home.ironcowPanelTitle', 'Character & Bonuses')");
    expect(homeSimulationPanelSource).toContain("$emit('open-import-export')");
    expect(homeSimulationPanelSource).toContain("$emit('open-house-rooms')");
    expect(homeSimulationPanelSource).toContain("$emit('open-achievements')");
    expect(homeSimulationPanelSource).toContain("$emit('open-guild-buffs')");
    expect(homeSimulationPanelSource).toContain('simulator.simulationSettings.mooPass');
    expect(homeSimulationPanelSource).toContain('simulator.simulationSettings.comExpEnabled');
    expect(homeSimulationPanelSource).toContain('simulator.simulationSettings.comDropEnabled');
  });

  it('suppresses the simulation complete dialog in ironcow mode without a switch-cleanup watcher', () => {
    // 铁牛模式完成弹窗契约：完成通知 watch 追加 isIroncowMode 抑制（铁牛态下引导
    // 按钮必然落空）。切入铁牛的完成弹窗清扫 watcher 已删除，不得回补（删除依据：
    // 关闭分支经遮罩+单向锁+抑制条件三重堵截不可达，详见 App.vue 注释）；本用例的
    // 定向断言只禁止「模式源 + 完成弹窗清扫」组合，不禁止以模式为源的其它自然
    // watcher（清理定时器、关闭其它弹窗、埋点）。
    expect(appSource).toContain(
      "if (nextId <= prevId || !hasSimulationResults.value || route.name === 'home' || isIroncowMode.value) {",
    );
    expectNoIroncowWatchClearsCompletionDialog(appSource);
  });

  it('keeps the command bar and live runtime progress visible below the app header', () => {
    expect(commandBarSource).toContain("emit('height-change', height)");
    expect(appSource).toContain("'--app-sticky-shell-height': stickyShellHeight");
    expect(appSource).toContain('@height-change="setCombatCommandBarHeight"');
    expect(commandBarSource).toContain('v-if="showRuntimeSummary"');
    expect(commandBarSource).toContain(':value="runtimeProgress * 100"');
  });

  it('exposes start and stop simulation actions from the sticky bar on Home', () => {
    expect(appSource).toContain("const showHomeSimulationActions = computed(() => route.name === 'home')");
    expect(appSource).toContain(':show-simulation-actions="showHomeSimulationActions"');
    expect(appSource).toContain('@start-simulation="simulator.startSimulation()"');
    expect(appSource).toContain('@stop-simulation="simulator.stopSimulation()"');
  });

  it('exposes start and stop advisor actions and progress from the sticky bar on Advisor', () => {
    // advisor 路由顶栏契约：App.vue 绑定 showAdvisorActions 一族 computed 与
    // run/stop handler；CombatCommandBar 发射 run-advisor/stop-advisor 事件
    // 并常驻显示进度摘要行（进度条 + 百分比 + 阶段文案）。
    expect(appSource).toContain("const showAdvisorActions = computed(() => route.name === 'advisor')");
    expect(appSource).toContain(':show-advisor-actions="showAdvisorActions"');
    expect(appSource).toContain(':advisor-running="advisorRunning"');
    expect(appSource).toContain(':show-advisor-summary="showAdvisorSummary"');
    expect(appSource).toContain('@run-advisor="runAdvisorFromTopbar"');
    expect(appSource).toContain('@stop-advisor="stopAdvisorFromTopbar"');
    expect(appSource).toContain('simulator.requestAdvisorRun();');
    expect(appSource).toContain('simulator.stopAdvisorScan();');
    expect(commandBarSource).toContain("emit('run-advisor')");
    expect(commandBarSource).toContain("emit('stop-advisor')");
    expect(commandBarSource).toContain('v-if="showAdvisorSummary"');
    expect(commandBarSource).toContain(':value="advisorProgress * 100"');
    expect(commandBarSource).toContain('v-if="showAdvisorActions && !advisorRunning"');
    expect(commandBarSource).toContain('v-else-if="showAdvisorActions"');
    expect(appSource).toContain(
      'const advisorPhaseText = computed(() => buildAdvisorRuntimePhaseText(simulator.advisor.runtime || {}, t));',
    );
    expect(appSource).toContain(
      'const advisorProgressText = computed(() => `${buildAdvisorProgressPercent(simulator.advisor.runtime)}%`);',
    );
  });

  it('renders a baseline reminder before running topbar baseline', () => {
    expect(appSource).toContain(':open="baselineReminderModalOpen"');
    expect(appSource).toContain('@click="acknowledgeBaselineReminderAndRun"');
    expect(appSource).toContain('@click="openBaselineReminderSettings"');
    expect(appSource).toContain('if (!baselineReminderDismissed.value)');
    expect(appSource).toContain('dismissBaselineReminder();');
    expect(appSource).toContain('await runTopbarBaselineSimulation();');
  });

  it('remembers a baseline dismissal and recovers from missing or invalid storage', () => {
    const data = new Map();
    const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
    expect(readBaselineReminderState({ storage })).toEqual({
      version: BASELINE_REMINDER_STORAGE_VERSION,
      dismissed: false,
      updatedAt: 0,
    });
    expect(dismissBaselineReminder({ storage })).toBe(true);
    expect(isBaselineReminderDismissed({ storage })).toBe(true);
    expect(JSON.parse(data.get(BASELINE_REMINDER_STORAGE_KEY))).toEqual({
      version: BASELINE_REMINDER_STORAGE_VERSION,
      dismissed: true,
      updatedAt: expect.any(Number),
    });
    data.set(BASELINE_REMINDER_STORAGE_KEY, '{broken');
    expect(isBaselineReminderDismissed({ storage })).toBe(false);
    expect(isBaselineReminderDismissed({ storage: null })).toBe(false);
    expect(dismissBaselineReminder({ storage: null })).toBe(false);
  });

  it('confirms official averages and historical Ask prices before adding missing-ask equipment', () => {
    expect(appSource).toContain(':open="equipmentPriceConfirmationModalOpen"');
    expect(appSource).toContain('pendingEquipmentPriceConfirmations');
    expect(appSource).toContain('@click="confirmEquipmentPricesAndAdd"');
    expect(appSource).toContain('await simulator.prepareActivePlayerQueueAddition()');
    expect(appSource).toContain('common:queue.confirmPriceSourceHistoricalAsk');
    expect(appSource).toContain('if (!entry?.reference) {');
    expect(appSource).toContain('formatConfirmedMarketPrice(entry.reference.price)');
    expect(appSource).toContain('common:queue.confirmPriceLeft1');
    expect(appSource).toContain('common:queue.confirmPriceRight1');
    expect(appSource).toContain('common:queue.right1Unavailable');
    expect(appSource).toContain('common:queue.left1Unavailable');
    expect(appSource).toContain('common:queue.confirmPriceMirrorCost');
    expect(appSource).toContain('common:queue.mirrorTotalBreakdown');
    // 无顶替（跨物品换装）时 tooltip 必须返回 null 而非渲染残缺的基准件文案。
    expect(appSource).toMatch(
      /function getMirrorTotalCostTooltip\(entry\) \{\s*if \(!isMirrorBaselineSubstituted\(entry\)\) \{\s*return null;/,
    );
    expect(appSource).toContain('price: mirrorCost + baselinePieceSaleValue');
    expect(appSource).toContain('QUEUE_PRICE_METHOD_LEFT1');
    expect(appSource).toContain('QUEUE_PRICE_METHOD_RIGHT1');
    expect(appSource).toContain('QUEUE_PRICE_METHOD_MANUAL');
    expect(appSource).toContain('QUEUE_PRICE_METHOD_MIRROR');
  });

  it('accepts a manually entered buy price for equipment without any market price', () => {
    expect(appSource).toContain('common:queue.manualPriceInvalidRow');
    expect(appSource).toContain("{ value: 'k', multiplier: 1000 }");
    expect(appSource).toContain('inputmode="numeric"');
    expect(appSource).toContain('@input="sanitizeManualPriceInput($event, entry)"');
    expect(appSource).toContain('normalizeManualPriceDraft(');
    expect(appSource).toContain('evaluateManualPriceDraft(');
    expect(appSource).toContain('manualPriceUnits[getManualPriceKey(entry)]');
    expect(appSource).toContain('manualPriceErrors[getManualPriceKey(entry)]');
    expect(appSource).toContain('common:queue.manualPriceDigitsOnly');
    expect(appSource).toContain('role="group"');
    expect(appSource).toContain('v-for="unit in MANUAL_PRICE_UNITS"');
    expect(appSource).toContain('@click="handleManualPriceUnitChange(unit.value, entry)"');
    expect(appSource).toContain(':aria-pressed=');
  });

  it('accepts manual fill-in prices for missing mirror input pieces', () => {
    expect(appSource).toContain('computeMirrorPlan');
    expect(appSource).toContain('data-mirror-manual-input');
    expect(appSource).toContain('@input="sanitizeMirrorManualPriceInput($event, entry, missingItem)"');
    expect(appSource).toContain('v-for="(missingItem, mIndex) in getMirrorMissingLevels(entry)"');
    expect(appSource).toContain('common:queue.mirrorPlanMissingInputs');
    expect(appSource).toContain('manualInputPrices: manualPrices');
    expect(appSource).toContain('v-if="manualPriceErrors[getManualPriceKey(entry)]"');
    expect(appSource).toContain('delete manualPriceErrors.value[getManualPriceKey(entry)]');
    expect(appSource).toContain('!isSharedMirrorPriceMissing()');
    // 价格域感知（精炼目标修复）：补价草稿与标签按 "itemHrid|level" 区分基础/精炼物品，
    // 跨域缺价件显示物品名，防止用户把精炼物品价格误填到基础物品输入上。
    expect(appSource).toContain('common:queue.mirrorInputMissingItem');
    expect(appSource).toContain('common:queue.mirrorInputMissingItemNoCount');
    expect(appSource).toContain(':data-mirror-item="missingItem.itemHrid"');
    expect(appSource).toContain('missingItem.itemHrid || entry.itemHrid');
  });

  it('keeps the price confirmation modal open with an in-modal error banner on confirm failure', () => {
    expect(appSource).toContain("const equipmentPriceConfirmationError = ref('')");
    expect(appSource).toContain('v-if="equipmentPriceConfirmationError"');
    expect(appSource).toContain('equipmentPriceConfirmationError.value = resolveQueueActionErrorMessage(error)');
    // 仅草稿指纹失效（行数据已过期）才关闭弹窗；其余失败保留弹窗与全部行的选择/补价草稿。
    expect(appSource).toContain('QUEUE_DRAFT_CHANGED_MESSAGE_KEY');
    expect(appSource).not.toMatch(
      /} catch \(error\) \{\s*cancelEquipmentPriceConfirmation\(\);\s*setTopQueueActionStatus/,
    );
  });

  it('refreshes scores when pricing sources change', () => {
    expect(appSource).toContain('simulator.pricing?.marketItemValueSources ?? null');
    // 【一般-5】等级级来源覆盖在触发向量内（整体替换引用、浅跟踪）。
    expect(appSource).toContain('simulator.pricing?.marketItemValueSourcesByLevel ?? null');
    expect(appSource).toContain('simulator.pricing?.basePriceTable ?? simulator.pricing?.priceTable ?? null');
    expect(appSource).toContain('simulator.pricing?.enhancementQuotesByItem ?? null');
    expect(appSource).toContain('simulator.pricing?.lastFetchedAt ?? 0');
  });
});
