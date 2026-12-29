import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pageSource = readFileSync(new URL('../pages/EnhancementPage.vue', import.meta.url), 'utf8');

describe('EnhancementPage tool surface', () => {
  it('binds the independent enhancement store and initializes it', () => {
    expect(pageSource).toContain('await enhancement.initialize();');
    expect(pageSource).toContain('enhancement.config.startLevel');
    expect(pageSource).toContain('enhancement.config.targetLevel');
  });

  it('uses official names for game-defined enhancement labels', () => {
    expect(pageSource).toContain("getGameItemName('/items/blessed_tea'");
    expect(pageSource).toContain("getGameItemName('/items/wisdom_tea'");
    expect(pageSource).toContain("getBuffTypeName('/buff_types/enhancing_level'");
    expect(pageSource).toContain("getHouseRoomName('/house_rooms/observatory'");
    expect(pageSource).toContain('getEquipmentTypeName(');
    expect(pageSource).toContain('getAchievementTierName(tierHrid, fallbackName)');
    expect(pageSource).toContain("getGameItemName('/items/philosophers_mirror'");
  });

  it('accepts enhancement-only imports from the Tampermonkey bridge', () => {
    expect(pageSource).toContain('data-tm-import-anchor="enhancement-actions"');
    expect(pageSource).toContain('data-tm-import-reference="enhancement-refresh"');
    expect(pageSource).toContain('applyTampermonkeyEnhancementImportMessage');
    expect(pageSource).toContain("data.importTarget !== 'enhancement'");
    expect(pageSource).toContain(
      "window.addEventListener('message', handleTampermonkeyEnhancementImportWindowMessage)",
    );
    expect(pageSource).toContain(
      "window.removeEventListener('message', handleTampermonkeyEnhancementImportWindowMessage)",
    );
  });

  it('renders searchable, filterable, favorite item selection', () => {
    expect(pageSource).toContain('data-enhancement-item-search');
    expect(pageSource).toContain('enhancement.itemFilters.equipmentType');
    expect(pageSource).toContain('item.equipmentType !== enhancement.itemFilters.equipmentType');
    expect(pageSource).toContain('itemTypeGroups');
    expect(pageSource).toContain('<optgroup');
    expect(pageSource).toContain('enhancement.itemFilters.favoritesOnly');
    expect(pageSource).toContain('enhancement.toggleFavorite(item.hrid)');
    expect(pageSource).toContain('itemIconHref(item.hrid)');
    expect(pageSource).toContain('itemIconHref(enhancement.config.itemHrid)');
    expect(pageSource).toContain('role="list"');
    expect(pageSource).toContain("officialItemName(item, 'zh').toLowerCase()");
    expect(pageSource).toContain("officialItemName(item, 'en').toLowerCase()");
  });

  it('binds the material price overrides and strategy estimates', () => {
    expect(pageSource).toContain('common:enhancement.expectedResets');
    expect(pageSource).toContain("rowValue(row, 'expectedResetCount', 'expectedResets', 'resetCount')");
    expect(pageSource).toContain('common:enhancement.priceOverrideTaxNote');
    expect(pageSource).toContain('hasLiquidationPriceOverride');
    expect(pageSource).toContain('common:enhancement.protectionItemUsed');
    expect(pageSource).toContain('enhancement.config.startingItemPriceOverride');
    expect(pageSource).toContain('row.priceMode');
    expect(pageSource).toContain('v-model.number="markupPercent"');
    expect(pageSource).toContain('percent / 100');
  });

  it('opens the equipment and material dialogs and supports keyboard navigation', () => {
    expect(pageSource).toContain(':open="equipmentModalOpen"');
    expect(pageSource).toContain(':open="pricesModalOpen"');
    expect(pageSource).toContain('@click="openPricesModal"');
    expect(pageSource).toContain('acquisitionEstimateSummary');
    expect(pageSource).toContain('acquisitionVendorFloorLabel');
    expect(pageSource).toContain('protectionOptionLabel(item)');
    expect(pageSource).toContain('v-show="activeResultTab === \'strategies\'"');
    expect(pageSource).toContain('v-show="activeResultTab === \'mirror\'"');
    expect(pageSource).toContain('v-show="activeResultTab === \'risk\'"');
    expect(pageSource).toContain('handleTabKeydown');
  });

  it('supports deterministic risk execution, progress, and cancellation', () => {
    expect(pageSource).toContain('enhancement.config.sampleCount');
    expect(pageSource).toContain('enhancement.config.seed');
    expect(pageSource).toContain('enhancement.config.riskStrategy');
    expect(pageSource).toContain('await enhancement.runRisk();');
    expect(pageSource).toContain('enhancement.cancelRisk()');
    expect(pageSource).toContain('riskQuantileDefinitions');
    expect(pageSource).toContain('quantile.record');
    expect(pageSource).toContain("const budgetUnit = ref('M')");
    expect(pageSource).toContain('convertAmountToBaseUnits');
    expect(pageSource).toContain('commitBudgetInput');
    expect(pageSource).toContain('handleBudgetUnit');
    expect(pageSource).toContain('@change="normalizeRiskSampleCount"');
    expect(pageSource).toContain('Math.max(1024, Math.min(1_000_000, sampleCount))');
    expect(pageSource).toContain('riskLoadLabel');
    expect(pageSource).toContain('riskFallbackLabel');
    expect(pageSource).toContain("method === 'moment_gamma'");
    expect(pageSource).toContain(
      ':disabled="!enhancement.config.itemHrid || enhancement.riskRunning || !budgetInputValid"',
    );
    expect(pageSource).toContain('source: priceSourceLabel(decompositionValue.value?.priceSource)');
    expect(pageSource).toContain('localizeRiskError');
    expect(pageSource).toContain('row?.materialPricesAvailable === false');
    expect(pageSource).toContain('decompositionValue.value.priceAvailable === false');
  });
});
