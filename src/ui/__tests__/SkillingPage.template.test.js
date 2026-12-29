import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pageSource = readFileSync(new URL('../pages/SkillingPage.vue', import.meta.url), 'utf8');

describe('SkillingPage workspace', () => {
  it('binds target levels and guards worker actions while running', () => {
    expect(pageSource).toContain('await skilling.initialize();');
    expect(pageSource).toContain('skilling.targetLevels[skillHrid]');
    expect(pageSource).toContain('await skilling.run();');
    expect(pageSource).toContain('skilling.cancel()');
    expect(pageSource).toContain(':disabled="skilling.priceStatus.loading || skilling.running"');
    expect(pageSource).toContain(':disabled="skilling.running"');
    expect(pageSource).toContain('!skilling.profile || skilling.priceStatus.loading');
  });

  it('offers accessible cost, balanced, and speed optimization modes with an explanation dialog', () => {
    expect(pageSource).toContain('data-skilling-optimization-help-dialog');
    expect(pageSource).toContain('role="radiogroup"');
    expect(pageSource).toContain('type="radio"');
    expect(pageSource).toContain('skilling.optimizationMode === mode.value');
    expect(pageSource).toContain('skilling.setOptimizationMode(mode.value)');
    expect(pageSource).toContain("{ value: 'cost'");
    expect(pageSource).toContain("{ value: 'balanced'");
    expect(pageSource).toContain("{ value: 'speed'");
    expect(pageSource).toContain('data-skilling-balanced-tolerance');
    expect(pageSource).toContain('inputmode="decimal"');
    expect(pageSource).toContain('min="0"');
    expect(pageSource).toContain('max="100"');
    expect(pageSource).toContain('step="0.01"');
    expect(pageSource).toContain(':value="balancedCostTolerancePercent"');
    expect(pageSource).toContain('@input="setBalancedCostTolerance"');
    expect(pageSource).toContain('@blur="normalizeBalancedCostToleranceInput"');
    expect(pageSource).toMatch(/:aria-describedby="\s*balancedToleranceResultDiffers/);
    expect(pageSource).toContain('id="skilling-balanced-cost-tolerance-hint"');
    expect(pageSource).toContain('id="skilling-balanced-cost-tolerance-status"');
    expect(pageSource).toContain('role="status"');
    expect(pageSource).toContain('aria-live="polite"');
    expect(pageSource).toContain('skilling.setBalancedCostTolerance(percent / 100)');
    expect(pageSource).toContain('skilling.result?.balancedCostTolerance ?? selectedPlan.value?.balancedCostTolerance');
    expect(pageSource).toContain("resultRecordedOptimizationMode.value === 'balanced'");
    expect(pageSource).toContain('common:skilling.balancedCostToleranceChanged');
    expect(pageSource).toContain('formatDuration(candidate.durationHours)');
    expect(pageSource).toContain("if (skilling.resultStale) return '';");
    expect(pageSource).toContain('skilling.result?.optimizationMode || selectedPlan.value?.optimizationMode');
    expect(pageSource).toContain('resultUsesCostMode.value || resultUsesBalancedMode.value');
    expect(pageSource).toContain('resultUsesSpeedMode.value || resultUsesBalancedMode.value');
    expect(pageSource).toContain('row.plan?.materialPurchaseCostPerExperience');
    expect(pageSource).toContain('candidate.materialPurchaseCostPerExperience');
  });

  it('supports calculating one selected skill or all skills', () => {
    expect(pageSource).toContain('name="skilling-run-scope"');
    expect(pageSource).toContain('name="skilling-run-skill"');
    expect(pageSource).toContain('skilling.runScope === scope.value');
    expect(pageSource).toContain('skilling.setRunScope(scope.value)');
    expect(pageSource).toContain('skilling.selectedRunSkillHrid');
    expect(pageSource).toContain('skilling.setSelectedRunSkillHrid(selected)');
    expect(pageSource).toContain('common:skilling.calculateAll');
    expect(pageSource).toContain('common:skilling.calculateSelected');
    expect(pageSource).toContain(':disabled="skilling.running || skilling.runScope === \'all\'"');
    expect(pageSource).toContain('skilling.result?.skillHrids');
  });

  it('accepts only skilling-targeted Tampermonkey imports', () => {
    expect(pageSource).toContain('data-tm-import-anchor="skilling-actions"');
    expect(pageSource).toContain('data-tm-import-reference="skilling-refresh"');
    expect(pageSource).toContain('applyTampermonkeySkillingImportMessage');
    expect(pageSource).toContain("data.importTarget !== 'skilling'");
    expect(pageSource).toContain("window.addEventListener('message', handleTampermonkeySkillingImportWindowMessage)");
    expect(pageSource).toContain(
      "window.removeEventListener('message', handleTampermonkeySkillingImportWindowMessage)",
    );
  });

  it('renders route stages, equipment, drink details and enhanced prices', () => {
    expect(pageSource).toContain('foragingProcessingNoticeVisible');
    expect(pageSource).toContain("activeSegment.value?.skillHrid === '/skills/foraging'");
    expect(pageSource).toContain('common:skilling.processingHint');
    expect(pageSource).toContain('buildSkillingRangeSummary');
    expect(pageSource).toContain('routeRecipeSummary(selectedRangeSummary)');
    expect(pageSource).toContain('totalDrinkSummary(selectedRangeSummary)');
    expect(pageSource).toContain('routeEquipmentSummary(selectedRangeSummary)');
    expect(pageSource).toContain('v-for="(stage, stageIndex) in activeRouteStages"');
    expect(pageSource).toContain('activeEquipmentStrategies');
    expect(pageSource).toContain('role="region"');
    expect(pageSource).toContain('tabindex="0"');
    expect(pageSource).toContain('activeSegment.inputItems');
    expect(pageSource).toContain('activeSegment.outputItems');
    expect(pageSource).toContain('formatCount(candidate.completionCount)');
    expect(pageSource).toContain('candidateDrinkSummary(candidate)');
    expect(pageSource).toContain('drinkSummary(segment)');
    expect(pageSource).toContain('buildSkillingDrinkStatuses');
    expect(pageSource).toContain('segmentLevelLabel(selectedRangeSummary)');
    expect(pageSource).toContain('segmentLevelLabel(stage)');
    expect(pageSource).toContain(':aria-label="rangeDetailsAriaLabel(selectedRangeSummary)"');
    expect(pageSource).toContain(':aria-label="candidateDetailsAriaLabel(candidate, index)"');
    expect(pageSource).toContain('candidateEquipmentSummary(candidate)');
    expect(pageSource).toContain("formatCompactAmount(numeric, { locale: displayLocale(), unitCase: 'lower' })");
    expect(pageSource).toContain('openSegment(candidate, true)');
    expect(pageSource).toContain('handleTabKeydown');
    expect(pageSource).toContain(':key="row.priceKey"');
    expect(pageSource).toContain('simulator.pricing?.enhancementQuotesByItem');
    expect(pageSource).toContain('row.enhancementLevel > 0');
    expect(pageSource).toContain('<Progress :value="progressPercent" :aria-label="progressLabel" />');
    expect(pageSource).toContain('role="tabpanel"');
    expect(pageSource).toContain("priceOverrideAriaLabel(row, 'ask')");
    expect(pageSource).toContain("priceOverrideAriaLabel(row, 'bid')");

    const routeHeader = pageSource.match(/data-skilling-routes[\s\S]*?<TableHeader[\s\S]*?<\/TableHeader>/)?.[0] || '';
    const candidateHeader =
      pageSource.match(/data-skilling-alternatives[\s\S]*?<TableHeader[\s\S]*?<\/TableHeader>/)?.[0] || '';
    expect(routeHeader).toContain('common:skilling.actions');
    expect(routeHeader).not.toContain('common:skilling.nextLevelActions');
    expect(candidateHeader).toContain('common:skilling.nextLevelActions');
    expect(candidateHeader).not.toContain("t('common:skilling.actions', 'Actions')");
  });

  it('locks price override inputs while combat, queue, or advisor runs (G-1)', () => {
    // 宽容正则锚定（prettier 可能折行加长属性行）：三个 override 控件运行中合并禁用，
    // pricingMutationLocked 与 store isPricingMutationBlocked 同口径五条件。
    expect(pageSource).toContain('const pricingMutationLocked = computed(');
    expect(pageSource).toContain('simulator.pricing.isLoading ||');
    expect(pageSource).toContain('simulator.runtime.isRunning ||');
    expect(pageSource).toContain('simulator.isAnyQueueRunning ||');
    expect(pageSource).toContain('simulator.advisor.runtime?.isRunning === true ||');
    expect(pageSource).toContain('simulator.advisor.runtime?.scanInFlight === true,');
    expect(pageSource.match(/:disabled="row\.overrideDisabled\s*\|\|\s*pricingMutationLocked"/g)).toHaveLength(3);
  });

  it('invalidates an existing result immediately when a temporary Buff expired off-page', () => {
    expect(pageSource).toMatch(/watch\(\s*buffExpiredSinceResult\s*,[\s\S]*?\{\s*immediate\s*:\s*true\s*\}\s*,?\s*\);/);
  });
});
