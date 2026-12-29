// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createRouter, createMemoryHistory } from 'vue-router';
import { createPinia, setActivePinia } from 'pinia';
import AdvisorPage from '../pages/AdvisorPage.vue';
import { useSimulatorStore } from '../../stores/simulatorStore.js';
import i18next, { initI18n } from '../i18n/i18n.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table/index.js';

// 物品图标 sprite 依赖官方资源网络拉取，单测环境打桩防真实请求混入。
vi.mock('../../services/itemIconSprite.js', () => ({
  ensureItemIconSymbols: vi.fn(async () => undefined),
  hasItemIconSymbol: vi.fn(() => false),
  itemIconHref: vi.fn(() => '#'),
}));

// Vite 会静态转换字面量 new URL('...', import.meta.url)，在 jsdom 下以 window.location 为基址得到 http: 资源 URL，导致 readFileSync 失败。
// import.meta.url 本身仍为 file: URL；改用项目根相对路径绕过该转换（vitest 以项目根为 cwd）。
const pageSource = readFileSync(resolve(process.cwd(), 'src/ui/pages/AdvisorPage.vue'), 'utf8');

function sliceBetween(startAnchor, endAnchor) {
  const start = pageSource.indexOf(startAnchor);
  const end = pageSource.indexOf(endAnchor);
  expect(start, `Missing start anchor: ${startAnchor}`).toBeGreaterThan(-1);
  expect(end, `Missing end anchor: ${endAnchor}`).toBeGreaterThan(-1);
  expect(end, `End anchor must follow start anchor: ${startAnchor}`).toBeGreaterThan(start);
  return pageSource.slice(start, end);
}

describe('AdvisorPage iron-cow surface', () => {
  it('uses the shared iron-cow weight tolerance and localized preset labels', () => {
    expect(pageSource).toContain("t('common:advisor.presetIroncow', 'Iron Cow')");
    // 展示有效权重必须走三参形式（铁牛下读取用户调整值）。
    expect(pageSource).toMatch(
      /resolveAdvisorWeights\(\s*simulator\.advisor\.goalPreset,\s*simulator\.advisor\.customWeights,\s*simulator\.advisor\.ironcowWeights,?\s*\)/,
    );
    expect(pageSource).toMatch(
      /import \{[^}]*ADVISOR_IRONCOW_WEIGHT_SUM_TOLERANCE[^}]*\} from '\.\.\/\.\.\/services\/advisorScoring\.js';/,
    );
    expect(pageSource).toContain("t('common:advisor.weightSumError', 'The four weights must sum to 1')");
  });

  it('renders a searchable multi-select panel for target drop items', () => {
    expect(pageSource).toContain('buildAdvisorDropItemOptions');
    expect(pageSource).toContain('data-advisor-drop-items');
    // 目标掉落物品是铁牛模式的主角配置：独立全宽面板（跨两列），
    // 不再嵌在扫描设置面板尾部。
    expect(pageSource).toContain('class="rounded-md border border-border bg-muted/40 p-4 lg:col-span-2"');
    expect(pageSource).toContain("t('common:advisor.dropItemsTitle', 'Target drop items')");
    expect(pageSource).toContain("t('common:advisor.dropItemsSearchPlaceholder', 'Search item name or HRID')");
    expect(pageSource).toContain('dropItemSearchQuery');
    expect(pageSource).toContain('filteredDropItemEntries');
    // 候选列表为自适应多列卡片网格，选中行整卡高亮（checkbox 视觉隐藏保留键盘可达）。
    expect(pageSource).toContain('grid max-h-72 grid-cols-1 gap-1.5 overflow-y-auto');
    expect(pageSource).toContain('sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4');
    expect(pageSource).toContain('class="sr-only"');
    // sr-only checkbox 是绝对定位：卡片 label 必须 relative 作为包含块，
    // 否则 input 以网格滚动内容的静态位置布局，会把文档撑高 ~2700px 空白，
    // 且点击聚焦时页面跳滚到文档底部（2026-09-03 实测 bug）。
    expect(pageSource).toContain('class="flex relative min-h-9 cursor-pointer');
    expect(pageSource).toContain(
      "t('common:advisor.dropItemsSelectedCount', 'Selected {selected} / {total} in scope', {",
    );
    expect(pageSource).toContain("t('common:advisor.dropItemsClear', 'Clear')");
    expect(pageSource).toContain('clearSelectedDropItems');
    expect(pageSource).toContain(
      "t('common:advisor.dropItemOutOfRange', 'This item is outside the current scan scope')",
    );
    expect(pageSource).toContain("t('common:advisor.dropItemsEmpty', 'No matching items.')");
    // 选择写入草稿并经 store 动作持久化，但不自动扫描。必须提交整份 filterDraft
    // （与 runAdvisor 同形态）：updateAdvisorFilters 以「旧 store filters + patch」
    // 整体替换后，页面深度 watch 会回声 syncFilterDraft——只传 dropItemHrids 补丁
    // 会把用户未提交的范围/轮数草稿编辑静默回滚（solo 弹回 off → 划线 chip → NO_TARGETS）。
    expect(pageSource).toContain('filterDraft.dropItemHrids = [...cleanHrids];');
    // 区域限定锁定新调用在 applyDropItemSelection 内（runAdvisor 也有同串调用），
    // 并断言旧的部分补丁调用形态已全局消失。
    expect(pageSource).toMatch(
      /function applyDropItemSelection\(nextHrids\) \{[\s\S]{0,1600}?simulator\.updateAdvisorFilters\(\{ \.\.\.filterDraft \}\);/,
    );
    expect(pageSource).not.toContain('simulator.updateAdvisorFilters({ dropItemHrids: [...cleanHrids] });');
    // 官方图标 sprite + 本地化名称。
    expect(pageSource).toContain('ensureItemIconSymbols');
    expect(pageSource).toContain('itemIconHref(entry.itemHrid)');
  });

  it('locks drop-item editing while scanning and gates edits behind clearing results', () => {
    // 运行中：候选卡片/已选 chips/清空按钮全部禁用（指针与键盘都不可达）。
    expect(pageSource).toContain('pointer-events-none cursor-not-allowed opacity-60');
    expect(pageSource.match(/:disabled="isRunning"/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    // 页面门与 store updateAdvisorFilters 守卫同口径（isRunning || scanInFlight）：
    // 防首扫动态导入窗口/停止后收尾期间「页面放行、store 拒绝」导致勾选态闪烁。
    expect(pageSource).toMatch(
      /function requestDropItemSelection\(cleanHrids\) \{[\s\S]{0,600}?isRunning\.value \|\| runtime\.value\?\.scanInFlight/,
    );
    // 已有结果：不再直接放行修改，而是挂起本次修改并弹窗提醒清空结果。
    expect(pageSource).toContain('const advisorHasResults = computed(() => displayRows.value.length > 0);');
    expect(pageSource).toContain('pendingDropItemSelection = [...cleanHrids];');
    expect(pageSource).toContain('dropItemsResultsDialogOpen.value = true;');
    // 确认：清空结果并应用挂起的修改；取消（X / Esc / 遮罩 / 按钮）：丢弃修改。
    expect(pageSource).toContain('simulator.clearAdvisorResults();');
    expect(pageSource).toContain('function confirmClearAdvisorResultsForDropItems');
    expect(pageSource).toContain('function cancelDropItemsResultsDialog');
    // 拒绝变更时回滚 checkbox 的 DOM 勾选态（否则视觉与数据不一致）。
    expect(pageSource).toContain('event.target.checked = isDropItemSelected(itemHrid);');
    // 弹窗本体（BaseModal）与确认按钮。
    expect(pageSource).toContain('<BaseModal');
    expect(pageSource).toContain('data-advisor-drop-items-results-confirm');
    expect(pageSource).toContain("t('common:advisor.dropItemsResultsTitle', 'Scan results exist')");
    expect(pageSource).toContain("'common:advisor.dropItemsResultsBody',");
    expect(pageSource).toContain("'You already have scan results. Clear them before changing target drop items.',");
    expect(pageSource).toContain("'common:advisor.dropItemsResultsHint',");
  });

  it('locks goal preset, weight, and filter inputs while scanning', () => {
    // persist:false 流式优化的前提是「扫描期间设置不可变」：除掉落物品面板外，
    // 预设按钮、铁牛/自定义权重、筛选复选框与轮数输入在运行中也必须禁用，
    // 否则运行中的 rerank（persist 默认 true）会与扫描开始的快照排名口径
    // 分裂、dropDataStale 误报，并打破「每次扫描恰好 2 次落盘」。
    expect(pageSource).toMatch(/:disabled="isRunning"\s+@click="setPreset\(preset\.value\)"/);
    expect(pageSource).toContain("isRunning ? 'cursor-not-allowed opacity-60' : '',");
    expect(pageSource).toContain(':disabled="isRunning || !isCustomGoal"');
    expect(pageSource).toMatch(
      /:disabled="isRunning"\s+@input="\(event\) => onIroncowWeightInput\(weight\.key, event\)"/,
    );
    for (const filterKey of ['includeSoloZones', 'includeGroupZones', 'refineTopEnabled']) {
      expect(pageSource).toMatch(
        new RegExp(`v-model="filterDraft\\.${filterKey}"[\\s\\S]{0,120}:disabled="isRunning"`),
      );
    }
    for (const fieldId of ['advisor-refine-count', 'advisor-refine-rounds', 'advisor-quick-rounds']) {
      expect(pageSource).toMatch(new RegExp(`id="${fieldId}"[\\s\\S]{0,160}:disabled="isRunning"`));
    }
    // 处理函数兜底拦截：与 requestDropItemSelection 同款防御，防程序化触发绕过禁用。
    expect(pageSource).toMatch(
      /function setPreset\(preset\) \{[\s\S]{0,200}?if \(isRunning\.value\) \{\s*return;\s*\}/,
    );
    expect(pageSource).toMatch(
      /function applyCustomWeights\(\) \{[\s\S]{0,200}?if \(isRunning\.value\) \{\s*return;\s*\}/,
    );
    expect(pageSource).toMatch(
      /function applyIroncowWeights\(\) \{[\s\S]{0,200}?if \(isRunning\.value\) \{\s*return;\s*\}/,
    );
  });

  it('sorts every result column on click and resets on a new scan', () => {
    expect(pageSource).toContain("const sortState = ref({ key: '', direction: 'desc' })");
    for (const columnKey of [
      'rank',
      'type',
      'target',
      'difficulty',
      'profitPerHour',
      'efficiencyPerHour',
      'weightedDropsPerHour',
      'xpPerHour',
      'killsPerHour',
      'deathsPerHour',
      'finalScore',
    ]) {
      expect(pageSource).toContain(`@click="toggleAdvisorSort('${columnKey}')"`);
      expect(pageSource).toContain(`advisorSortIndicator('${columnKey}')`);
    }
    expect(pageSource).toContain('v-for="row in sortedRows"');
    expect(pageSource).toContain("direction: sortState.value.direction === 'desc' ? 'asc' : 'desc'");
    expect(pageSource).toContain('cursor-pointer select-none px-2 py-3');
  });

  it('adds the efficiency and weighted-drops columns with per-item tooltips only in iron-cow mode', () => {
    expect(pageSource).toContain('v-if="isIroncowGoal"\n              class="cursor-pointer select-none px-2 py-3"');
    expect(pageSource).toContain('{{ formatDropRate(row.efficiencyPerHour) }}');
    expect(pageSource).toContain('{{ formatDropRate(row.weightedDropsPerHour) }}');
    expect(pageSource).toContain(':title="getEfficiencyCellTitle(row)"');
    expect(pageSource).toContain(':title="getDropsCellTitle(row)"');
    expect(pageSource).toContain('getDropsCellTitle');
    expect(pageSource).toContain('Number(row.efficiencyPerHour) === maxAdvisorRowMetrics.efficiencyPerHour');
    expect(pageSource).toContain('Number(row.weightedDropsPerHour) === maxAdvisorRowMetrics.weightedDropsPerHour');
    expect(pageSource).toContain('dropRatesByItem');
  });

  it('formats tiny non-zero drop rates with significant digits instead of rounding them to 0.0', () => {
    // 极低速率（boss 专属/负掉率开门物品，如高级魔法护符 ~0.0004/h）曾因
    // formatMetric 的 2 位小数上限被显示成 "0.0"，与真 0 无法区分。
    // formatDropRate 对 0 < 值 < 0.01 改用 2 位有效数字，四个消费点
    // （效率列、加权产出列、顶卡数值、分物品悬浮提示）必须全部走它。
    expect(pageSource).toContain('function formatDropRate(value)');
    expect(pageSource).toContain('maximumSignificantDigits: 2');
    expect(pageSource).toContain('formatDropRate(row.efficiencyPerHour)');
    expect(pageSource).toContain('formatDropRate(row.weightedDropsPerHour)');
    expect(pageSource).toContain('formatDropRate(card.row.efficiencyPerHour)');
    expect(pageSource).toContain('formatDropRate(card.row.weightedDropsPerHour)');
    expect(pageSource).toContain(
      '${getItemName(itemHrid, itemHrid)} ×${formatDropRate(weight)}: ${formatDropRate(rate)}/h',
    );
  });

  it('renders a drop-items column with positive-rate badges only in iron-cow mode', () => {
    // 「掉落物品」列：与「掉落/h」一样仅铁牛模式渲染，展示该行实际有掉落
    //（rate > 0）的目标物品徽章（官方图标 + 本地化名称 + 各自速率），
    // 无掉落的行显示占位符，不与真 0 混淆。
    expect(pageSource).toContain('<TableHead v-if="isIroncowGoal" class="px-2 py-3">');
    expect(pageSource).toContain("t('common:advisor.dropItemsColumn', 'Drop Items')");
    expect(pageSource).toContain('v-if="getDroppingItems(row).length > 0"');
    expect(pageSource).toContain('data-advisor-dropping-items');
    expect(pageSource).toContain('v-for="entry in getDroppingItems(row)"');
    expect(pageSource).toContain('dropItemIconVisible(entry.itemHrid)');
    expect(pageSource).toContain('<use :href="itemIconHref(entry.itemHrid)"></use>');
    // 徽章只显示图标 + 物品名，不内联速率（总量看「掉落/h」列；
    // 分物品速率仅保留在悬浮 title 与单元格 title 中）。
    expect(pageSource).not.toContain('{{ formatDropRate(entry.rate) }}');
    expect(pageSource).toContain('getDroppingItemTitle(entry)');
    expect(pageSource).toContain('getItemName(entry.itemHrid, entry.itemHrid)');
    expect(pageSource).toContain('function getDroppingItems(row)');
    expect(pageSource).toMatch(/rate <= 0[\s\S]{0,80}continue;/);
    // 结果行掉落物品的图标 sprite 走与面板相同的加载队列。
    expect(pageSource).toMatch(/droppingHrids[\s\S]{0,120}loadDropItemIcons\(hrids\)/);
  });

  it('warns about stale drop data and swaps the ironcow top cards in iron-cow mode', () => {
    expect(pageSource).toContain('v-if="simulator.advisor.dropDataStale"');
    expect(pageSource).toContain('border-warning/40 bg-warning/10');
    expect(pageSource).toContain("'common:advisor.dropDataStale',");
    expect(pageSource).toContain('data-advisor-drop-data-stale');
    expect(pageSource).toContain("best_efficiency: t('common:advisor.bestEfficiency', 'Best Efficiency')");
    expect(pageSource).toContain("best_quantity: t('common:advisor.bestQuantity', 'Best Quantity')");
    expect(pageSource).toContain(
      "isIroncowGoal\n                      ? t('common:advisor.efficiencyPerHour', 'Efficiency')",
    );
  });

  it('maps the iron-cow scan errors, reasons, and scoring explanation copy', () => {
    expect(pageSource).toContain("'Please select at least one target drop item.': t(");
    expect(pageSource).toMatch(
      /'common:advisor\.errorNoDropItems',\s*'Please select at least one target drop item\.',/,
    );
    expect(pageSource).toContain("top_drops: t('common:advisor.reasonTopDrops', 'Top Drops')");
    expect(pageSource).toContain("top_efficiency: t('common:advisor.reasonTopEfficiency', 'Top Efficiency')");
    expect(pageSource).toContain("top_quantity: t('common:advisor.reasonTopQuantity', 'Top Quantity')");
    expect(pageSource).toContain("'common:advisor.scoreExplainIroncow1',");
    expect(pageSource).toContain("'common:advisor.scoreExplainIroncow2',");
  });

  it('starts advisor scans from the topbar run request token watch', () => {
    // 顶栏「开始推荐」经 store 的 runRequestToken 发起：页面 watch 后执行本地
    // runAdvisor()，而不是直接调 runAdvisorScan（后者会跳过 filterDraft 提交）。
    expect(pageSource).toContain(
      'watch(\n  () => simulator.advisor.runRequestToken,\n  () => {\n    void runAdvisor();\n  },\n);',
    );
    const scan = sliceBetween('async function runAdvisor(', 'watch(\n  () => simulator.advisor.runRequestToken,');
    expect(scan).not.toContain('syncCustomWeightDraft(');
    expect(scan).toContain('syncIroncowWeightDraft(simulator.advisor.ironcowWeights);');
    expect(scan).toContain('resetAdvisorSort();');
    expect(scan).toContain('simulator.updateAdvisorFilters({ ...filterDraft });');
    expect(pageSource).toContain('filterDraft.dropItemHrids = Array.isArray(safeSource.dropItemHrids)');
    // 运行阶段文案改走共享 helper，与顶栏进度摘要行保持同一口径。
    expect(pageSource).toContain("import { buildAdvisorRuntimePhaseText } from '../advisorRuntimePresentation.js';");
    expect(pageSource).toContain(
      'const runtimePhaseText = computed(() => buildAdvisorRuntimePhaseText(runtime.value, t));',
    );
  });

  it('removes the legacy header action column and in-page progress panel', () => {
    // 开始/停止按钮与进度面板已上移至粘性工具栏，页头旧操作列整体删除。
    expect(pageSource).not.toContain('lg:w-[280px]');
    expect(pageSource).not.toContain('button-danger w-full justify-center');
    expect(pageSource).not.toContain('function stopAdvisor()');
    // 页内 Progress 组件与 progressPercent/progressText computed 一并移除。
    expect(pageSource).not.toContain("import { Progress } from '../components/ui/progress/index.js';");
    expect(pageSource).not.toContain('const progressPercent = computed(');
    expect(pageSource).not.toContain('const progressText = computed(');
    expect(pageSource).not.toContain(' lg:justify-between');
    // 运行中禁用点共 12 处：掉落物品面板 3 处（「清空」/已选 chips/候选
    // checkbox）+ 预设按钮 1 + 铁牛权重输入 1 + 筛选复选框 3 + 轮数
    // NumberField 3 + 铁牛态页面内运行按钮 1；逐物品权重框改为
    // isRunning || scanInFlight（需覆盖首扫/收尾窗口），不计入精确计数；
    // 自定义权重为合并条件 isRunning || !isCustomGoal，同样不计入。
    expect(pageSource.match(/:disabled="isRunning"/g)?.length ?? 0).toBe(12);
  });
});

describe('AdvisorPage 权重输入行为（挂载级）', () => {
  beforeAll(async () => {
    await initI18n();
  });

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  const EmptyPage = { template: '<div />' };

  function createTestRouter() {
    return createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', name: 'advisor', component: EmptyPage }],
    });
  }

  async function mountAdvisorPage() {
    const pinia = createPinia();
    setActivePinia(pinia);
    const simulator = useSimulatorStore();
    const router = createTestRouter();
    await router.push('/advisor');
    await router.isReady();
    const wrapper = mount(AdvisorPage, {
      global: {
        plugins: [pinia, router],
        // Table 系列在 main.js 全局注册，挂载单页时需手动补齐。
        components: { Table, TableBody, TableCell, TableHead, TableHeader, TableRow },
      },
    });
    await flushPromises();
    return { wrapper, simulator };
  }

  // 权重输入框按 type="number" 过滤：铁牛模式的物品搜索框同为 control-input
  // 但 type="text"，避免误选。
  function findWeightInputs(wrapper) {
    return wrapper.findAll('input.control-input').filter((input) => input.attributes('type') === 'number');
  }

  function findSumAlert(wrapper) {
    return wrapper.find('[role="alert"]');
  }

  function findSumText(wrapper) {
    const label = i18next.t('common:advisor.weightSumLabel');
    return wrapper
      .findAll('p')
      .find((paragraph) => paragraph.text().startsWith(`${label}:`))
      .text();
  }

  async function editCustomWeight(value) {
    const { wrapper, simulator } = await mountAdvisorPage();
    simulator.rerankAdvisorResults({ goalPreset: 'custom' });
    await flushPromises();
    const inputs = findWeightInputs(wrapper);
    expect(inputs).toHaveLength(2);
    await inputs[0].setValue(value);
    await inputs[0].trigger('change');
    await flushPromises();
    return { wrapper, simulator, inputs };
  }

  it('custom mode: preserves weight ratios through edits and clearing an input', async () => {
    const { wrapper, simulator, inputs } = await editCustomWeight('0.6');
    // 核心回归：blur 归一化不得把输入框改写成中间值（旧实现立即变 0.53）。
    expect(inputs[0].element.value).toBe('0.6');
    // 归一化摘要显示有效权重（label 与数值交错：「每日收益 0.53 · 每小时经验
    // 0.37 · 安全性 0.1」）：0.6/(0.6+0.42)×0.9 ≈ 0.53，经验 0.42 → 0.37。
    expect(wrapper.text()).toContain('0.53 · ');
    expect(wrapper.text()).toContain('0.37 · ');
    expect(simulator.advisor.customWeights.profitPerHour).toBeCloseTo(0.5294, 3);
    expect(simulator.advisor.customWeights.xpPerHour).toBeCloseTo(0.3706, 3);

    await inputs[1].setValue('0.3');
    await inputs[1].trigger('change');
    await flushPromises();

    // 第一个字段的中间 blur 不得破坏比例（旧实现最终得到 0.57/0.33）。
    expect(simulator.advisor.customWeights.profitPerHour).toBeCloseTo(0.6, 12);
    expect(simulator.advisor.customWeights.xpPerHour).toBeCloseTo(0.3, 12);
    expect(simulator.advisor.customWeights.safety).toBeCloseTo(0.1, 12);
    expect(inputs[0].element.value).toBe('0.6');
    expect(inputs[1].element.value).toBe('0.3');

    const weightsBeforeClear = { ...simulator.advisor.customWeights };

    // 清空即放弃本次编辑，不能把空串当作 0 重新归一化。
    await inputs[0].setValue('');
    await inputs[0].trigger('change');
    await flushPromises();
    expect(simulator.advisor.customWeights).toEqual(weightsBeforeClear);
    expect(inputs[1].element.value).toBe('0.3');

    wrapper.unmount();
  });

  it('custom mode: keeps unrounded inputs after blur, remount and preset changes', async () => {
    const { wrapper, simulator, inputs } = await editCustomWeight('0.1234');
    // 核心回归：apply 不得对草稿原地取整改写（旧实现 blur 后回显 0.12，
    // 与铁牛 0.333 verbatim 口径相悖；现有 0.6 级测试因 roundTo 恒等测不出）。
    expect(inputs[0].element.value).toBe('0.1234');
    expect(inputs[1].element.value).toBe('0.42');
    // store 按原始比例归一化：0.1234/(0.1234+0.42)×0.9 ≈ 0.2044（旧实现先
    // 取整 0.12 → 0.12/0.54×0.9 = 0.2，用户输入的比例被悄悄改变）。
    expect(simulator.advisor.customWeights.profitPerHour).toBeCloseTo(0.2044, 3);
    expect(simulator.advisor.customWeights.xpPerHour).toBeCloseTo(0.6956, 3);
    expect(simulator.advisor.customWeightInputs).toEqual({ profitPerHour: 0.1234, xpPerHour: 0.42 });
    wrapper.unmount();

    // 新 Pinia 从存储恢复原始输入，不能回显归一化后的权重。
    const second = await mountAdvisorPage();
    const restored = findWeightInputs(second.wrapper);
    expect(restored[0].element.value).toBe('0.1234');
    expect(restored[1].element.value).toBe('0.42');
    for (const goalPreset of ['balanced', 'custom']) {
      second.simulator.rerankAdvisorResults({ goalPreset });
      await flushPromises();
    }
    expect(findWeightInputs(second.wrapper).map((input) => input.element.value)).toEqual(['0.1234', '0.42']);
    second.wrapper.unmount();
  });

  it('ironcow mode: clamps negative weights and accepts only an exact sum of 1.000', async () => {
    const { wrapper, simulator } = await mountAdvisorPage();
    simulator.rerankAdvisorResults({ goalPreset: 'ironcow' });
    await flushPromises();

    const inputs = findWeightInputs(wrapper);
    expect(inputs).toHaveLength(4);
    // 输入框顺序为效率、加权产出、安全性、经验。
    async function enterWeights(values) {
      for (const [index, value] of values.entries()) {
        await inputs[index].setValue(value);
        await inputs[index].trigger('change');
        await flushPromises();
      }
    }

    // 再次输入负数时草稿已经是 0，仍须修正输入框里的负值。
    for (let attempt = 0; attempt < 2; attempt++) {
      await inputs[0].setValue('-0.5');
      await flushPromises();
      expect(inputs[0].element.value).toBe('0');
      expect(findSumText(wrapper)).toBe(`${i18next.t('common:advisor.weightSumLabel')}: 0.650`);
      expect(findSumAlert(wrapper).exists()).toBe(true);
    }
    // blur 的 apply 被拒（和 0.650 ≠ 1），store 保持上次合法权重。
    await inputs[0].trigger('change');
    await flushPromises();
    expect(simulator.advisor.ironcowWeights).toEqual({
      efficiency: 0.35,
      quantity: 0.35,
      safety: 0.15,
      xp: 0.15,
    });

    await enterWeights(['0.333', '0.334', '0.333', '0']);
    // 原始和 1.000：无红字，store 原样保留 3 位小数输入值。
    expect(findSumAlert(wrapper).exists()).toBe(false);
    expect(findSumText(wrapper)).toBe(`${i18next.t('common:advisor.weightSumLabel')}: 1.000`);
    expect(simulator.advisor.ironcowWeights).toEqual({
      efficiency: 0.333,
      quantity: 0.334,
      safety: 0.333,
      xp: 0,
    });
    // 应用后回显不取整，输入框仍是 3 位小数（旧 roundTo(·,2) 口径会回显 0.33）。
    expect(inputs.map((input) => input.element.value)).toEqual(['0.333', '0.334', '0.333', '0']);

    // 改用四项都非零的合法权重，随后验证非法输入不会覆盖它们。
    await enterWeights(['0.2', '0.3', '0.4', '0.1']);
    expect(simulator.advisor.ironcowWeights).toEqual({ efficiency: 0.2, quantity: 0.3, safety: 0.4, xp: 0.1 });

    // 输入 0.351/0.35/0.301/0（原始和 1.002）：红字出现（role="alert"），blur 的
    // apply 被拒绝，store 保持上次合法值。
    await enterWeights(['0.351', '0.35', '0.301', '0']);
    expect(findSumAlert(wrapper).exists()).toBe(true);
    expect(findSumAlert(wrapper).classes()).toContain('text-destructive');
    expect(findSumText(wrapper)).toBe(`${i18next.t('common:advisor.weightSumLabel')}: 1.002`);
    expect(simulator.advisor.ironcowWeights).toEqual({ efficiency: 0.2, quantity: 0.3, safety: 0.4, xp: 0.1 });

    // 小于 1 的非法和也必须显示差值，避免 0.998 被取整为 1.00。
    await inputs[2].setValue('0.297');
    await inputs[2].trigger('change');
    await flushPromises();
    expect(findSumText(wrapper)).toBe(`${i18next.t('common:advisor.weightSumLabel')}: 0.998`);
    expect(findSumAlert(wrapper).exists()).toBe(true);
    expect(simulator.advisor.ironcowWeights).toEqual({ efficiency: 0.2, quantity: 0.3, safety: 0.4, xp: 0.1 });

    wrapper.unmount();
  });
});
