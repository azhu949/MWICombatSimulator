import { describe, expect, it } from 'vitest';
import { buildAdvisorProgressPercent, buildAdvisorRuntimePhaseText } from '../advisorRuntimePresentation.js';
import { formatCurrency } from '../components/home/homeFormatters.js';
import {
  DEFAULT_MAIN_SITE_IMPORT_SCRIPT_URL,
  GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL,
  resolveMainSiteImportScriptUrl,
} from '../config/externalLinks.js';
import {
  IMPORT_SCRIPT_CHANNEL_GREASYFORK,
  IMPORT_SCRIPT_CHANNEL_SITE,
  buildImportScriptChannels,
  resolveLocalImportScriptUrl,
  resolveMainSiteImportScriptInstallUrl,
} from '../config/importScriptDistribution.js';
import { formatDataVersionText } from '../dataVersionPresentation.js';
import {
  MARKET_SNAPSHOT_STATE_FRESH,
  MARKET_SNAPSHOT_STATE_MISSING,
  MARKET_SNAPSHOT_STATE_STALE,
  buildMarketPriceAgeText,
  formatMarketSnapshotTime,
  resolveMarketSnapshotStatus,
} from '../marketPriceStatusPresentation.js';
import { MARKET_PRICE_SNAPSHOT_MAX_AGE_MS } from '../../services/marketPriceService.js';
import { isQueueRunInProgress } from '../multiResultsPresentation.js';
import { deriveQueueItemStatusName } from '../queueItemStatusPresentation.js';
import { buildTriggerChangeLabel, formatQueueTriggerDetailLine } from '../queueTriggerPresentation.js';
import { buildSkillingDrinkStatuses } from '../skillingDrinkPresentation.js';

describe('home formatters', () => {
  it('distinguishes non-finite currency values from empty ones', () => {
    for (const value of [NaN, Infinity, -Infinity, 'NaN', 'invalid']) {
      expect(formatCurrency(value), String(value)).toBe('-');
    }
    for (const value of [null, undefined, '']) {
      expect(formatCurrency(value), String(value)).toBe('0');
    }
  });

  it('rounds and localizes finite currency values', () => {
    expect(formatCurrency(1234.6)).toBe(
      (1234.6).toLocaleString(undefined, {
        maximumFractionDigits: 0,
      }),
    );
  });
});

describe('formatDataVersionText', () => {
  it('covers timezone formatting, calendar boundaries, shape, and invalid inputs', () => {
    const cases = [
      { input: '2026-09-14T06:40:54.365Z', expected: '2026-09-14 14:40:54' },
      { input: '2026-01-01T18:30:00.000Z', expected: '2026-01-02 02:30:00' },
      { input: '2025-12-31T16:00:00.000Z', expected: '2026-01-01 00:00:00' },
      { input: '2026-03-05T00:00:00.000Z', expected: '2026-03-05 08:00:00' },
      { input: 'unknown', expected: 'unknown' },
      { input: 'not-a-date', expected: 'not-a-date' },
      { input: '', expected: 'unknown' },
      { input: null, expected: 'unknown' },
      { input: undefined, expected: 'unknown' },
    ];

    for (const { input, expected } of cases) {
      expect(formatDataVersionText(input), String(input)).toBe(expected);
    }
  });
});

describe('external link configuration', () => {
  it('defaults to the site-hosted script in a browser, GreasyFork outside one', () => {
    // 国内 GreasyFork 常打不开：浏览器里默认入口必须是站内同源下载。
    // 非浏览器环境（无 location，如 SSR / 本测试）无从拼站内地址，回退 GreasyFork。
    const browserLocation = {
      origin: 'https://mwi-combatsi-mulator.pages.dev',
      href: 'https://mwi-combatsi-mulator.pages.dev/',
    };
    const browserUrl = resolveMainSiteImportScriptInstallUrl(browserLocation);
    expect(browserUrl).toContain('/userscript/mwi-main-site-import.user.js');
    expect(browserUrl).not.toContain('greasyfork.org');

    expect(resolveMainSiteImportScriptInstallUrl(null)).toBe(GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL);

    // 模块级常量按当前运行环境的 location 求值：二者必须与解析结果一致，不能各说各话。
    expect(DEFAULT_MAIN_SITE_IMPORT_SCRIPT_URL).toBe(resolveMainSiteImportScriptInstallUrl());
    expect(resolveMainSiteImportScriptUrl(undefined)).toBe(DEFAULT_MAIN_SITE_IMPORT_SCRIPT_URL);
  });

  it('resolves the site-hosted path under every deployment base', () => {
    // 三种部署形态都必须落到同一份站内副本：GitHub Pages 子路径 / Cloudflare 根路径 / 本地 dev。
    const cases = [
      [
        { origin: 'https://azhu949.github.io', href: 'https://azhu949.github.io/MWICombatSimulator/#/home' },
        'https://azhu949.github.io/MWICombatSimulator/userscript/mwi-main-site-import.user.js',
      ],
      [
        { origin: 'https://mwi-combatsi-mulator.pages.dev', href: 'https://mwi-combatsi-mulator.pages.dev/' },
        'https://mwi-combatsi-mulator.pages.dev/userscript/mwi-main-site-import.user.js',
      ],
      [
        { origin: 'http://localhost:5173', href: 'http://localhost:5173/' },
        'http://localhost:5173/userscript/mwi-main-site-import.user.js',
      ],
    ];
    for (const [location, expected] of cases) {
      expect(resolveLocalImportScriptUrl(location)).toBe(expected);
    }
  });

  it('accepts only non-empty HTTP(S) overrides', () => {
    expect(resolveMainSiteImportScriptUrl('  https://example.com/import-script  ')).toBe(
      'https://example.com/import-script',
    );
    for (const value of ['', '   ', 'not a URL', 'javascript:alert(1)', 'false']) {
      expect(resolveMainSiteImportScriptUrl(value), value).toBe('');
    }
  });

  it('offers site download first and GreasyFork second as update channels', () => {
    const channels = buildImportScriptChannels({
      primaryUrl: '  https://mwi-combatsi-mulator.pages.dev/userscript/mwi-main-site-import.user.js  ',
      greasyforkUrl: GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL,
    });

    expect(channels).toEqual([
      {
        key: IMPORT_SCRIPT_CHANNEL_SITE,
        url: 'https://mwi-combatsi-mulator.pages.dev/userscript/mwi-main-site-import.user.js',
      },
      { key: IMPORT_SCRIPT_CHANNEL_GREASYFORK, url: GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL },
    ]);
  });

  it('de-duplicates identical channel URLs and skips blank entries', () => {
    // 无 location 的 SSR/测试环境里主入口会回退到 GreasyFork：不能显示两个同样的选项。
    expect(
      buildImportScriptChannels({
        primaryUrl: GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL,
        greasyforkUrl: GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL,
      }),
    ).toEqual([{ key: IMPORT_SCRIPT_CHANNEL_SITE, url: GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL }]);

    // 主入口被禁用时只剩 GreasyFork，且必须保持 greasyfork 标识（不能标成站点下载）。
    expect(buildImportScriptChannels({ primaryUrl: '   ', greasyforkUrl: ' https://greasyfork.org/x ' })).toEqual([
      { key: IMPORT_SCRIPT_CHANNEL_GREASYFORK, url: 'https://greasyfork.org/x' },
    ]);
    expect(buildImportScriptChannels({ primaryUrl: '', greasyforkUrl: '' })).toEqual([]);
  });
});

describe('multiResultsPresentation', () => {
  it('classifies active, baseline, and finished queue runs', () => {
    for (const [runtime, expected] of [
      [{ isRunning: true, lastRunStatus: 'running' }, true],
      [{ isRunning: true, lastRunStatus: 'idle' }, false],
      [{ isRunning: false, lastRunStatus: 'completed' }, false],
    ]) {
      expect(isQueueRunInProgress(runtime)).toBe(expected);
    }
  });
});

describe('queueItemStatusPresentation', () => {
  function translate(key, fallback, params = {}) {
    const table = {
      'common:queue.itemEnhancementChange': '{{name}}: 强化 {{from}} -> {{to}}',
      'common:queue.skillLevelChange': '{{name}}: 等级 {{from}} -> {{to}}',
      'common:queue.itemNameWithMore': '{{name}} +{{count}}',
      'common:queue.triggerLabel': '触发器',
    };
    const template = String(table[key] || fallback || key);
    return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, token) => String(params[token] ?? ''));
  }

  it('localizes equipment enhancement status names', () => {
    expect(
      deriveQueueItemStatusName(
        [
          {
            kind: 'equipment',
            slot: 'ring',
            beforeItemHrid: '/items/ring_of_regeneration',
            afterItemHrid: '/items/ring_of_regeneration',
            beforeEnhancementLevel: 5,
            afterEnhancementLevel: 6,
          },
        ],
        {
          t: translate,
          resolveItemName: (hrid) => (hrid === '/items/ring_of_regeneration' ? '再生之戒' : String(hrid || '')),
        },
      ),
    ).toBe('再生之戒: 强化 5 -> 6');
  });

  it('collapses multiple localized changes into a compact summary', () => {
    expect(
      deriveQueueItemStatusName(
        [
          {
            kind: 'equipment',
            beforeItemHrid: '/items/ring_of_regeneration',
            afterItemHrid: '/items/ring_of_regeneration',
            beforeEnhancementLevel: 5,
            afterEnhancementLevel: 6,
          },
          {
            kind: 'ability',
            beforeAbilityHrid: '/abilities/fireball',
            afterAbilityHrid: '/abilities/fireball',
            beforeLevel: 1,
            afterLevel: 2,
          },
        ],
        {
          t: translate,
          resolveItemName: (hrid) => (hrid === '/items/ring_of_regeneration' ? '再生之戒' : String(hrid || '')),
          resolveAbilityName: (hrid) => (hrid === '/abilities/fireball' ? '火球术' : String(hrid || '')),
        },
      ),
    ).toBe('再生之戒: 强化 5 -> 6 +1');
  });
});

describe('queueTriggerPresentation', () => {
  function translate(_key, fallback) {
    const table = {
      'common:queue.triggerLabel': 'Trigger',
      'common:queue.triggerState.default': 'Default',
      'common:queue.triggerState.custom': 'Custom',
      'common:queue.triggerState.disabled': 'No conditions',
      'translation:combatTriggerDependencyNames./combat_trigger_dependencies/targeted_enemy': "Target Enemy's",
      'translation:combatTriggerConditionNames./combat_trigger_conditions/current_hp': 'Current Hp',
      'translation:combatTriggerConditionNames./combat_trigger_conditions/number_of_active_units': '# of Active Units',
      'translation:combatTriggerComparatorNames./combat_trigger_comparators/greater_than_equal': '>=',
    };
    return String(table[_key] || fallback || '');
  }

  function resolveTargetName(targetHrid) {
    if (targetHrid === '/abilities/fireball') {
      return 'Fireball';
    }
    if (targetHrid === '/items/sandwich') {
      return 'Sandwich';
    }
    return String(targetHrid || '');
  }

  it('formats default, custom, and unconditional trigger state changes', () => {
    for (const [change, expected] of [
      [
        { targetHrid: '/abilities/fireball', beforeState: 'default', afterState: 'custom' },
        'Trigger Fireball: Default -> Custom',
      ],
      [
        { label: buildTriggerChangeLabel('/items/sandwich'), beforeState: 'custom', afterState: 'disabled' },
        'Trigger Sandwich: Custom -> No conditions',
      ],
      [
        { targetHrid: '/abilities/fireball', beforeState: 'disabled', afterState: 'default' },
        'Trigger Fireball: No conditions -> Default',
      ],
    ]) {
      expect(formatQueueTriggerDetailLine(change, { t: translate, resolveTargetName })).toBe(expected);
    }
  });

  it('includes readable trigger rule summaries when both sides are custom', () => {
    const triggers = (hp) => [
      {
        dependencyHrid: '/combat_trigger_dependencies/targeted_enemy',
        conditionHrid: '/combat_trigger_conditions/number_of_active_units',
        comparatorHrid: '/combat_trigger_comparators/greater_than_equal',
        value: 1,
      },
      {
        dependencyHrid: '/combat_trigger_dependencies/targeted_enemy',
        conditionHrid: '/combat_trigger_conditions/current_hp',
        comparatorHrid: '/combat_trigger_comparators/greater_than_equal',
        value: hp,
      },
    ];
    expect(
      formatQueueTriggerDetailLine(
        {
          targetHrid: '/abilities/fireball',
          beforeState: 'custom',
          afterState: 'custom',
          beforeTriggers: triggers(85),
          afterTriggers: triggers(60),
        },
        {
          t: translate,
          resolveTargetName,
        },
      ),
    ).toBe(
      "Trigger Fireball: Target Enemy's # of Active Units >= 1 / Target Enemy's Current Hp >= 85 -> Target Enemy's # of Active Units >= 1 / Target Enemy's Current Hp >= 60",
    );
  });
});

describe('advisorRuntimePresentation', () => {
  // 页面与顶栏共用的阶段文案 helper：t 未命中时回退默认英文文案。
  const fallbackTranslate = (_key, fallback) => fallback;

  it('labels scan phases with their counters and defaults missing counters to zero', () => {
    for (const [phase, prefix, label] of [
      ['quick_scan', 'quick', 'Quick scan in progress'],
      ['refine_top', 'refine', 'Refining top picks'],
    ]) {
      const runtime = { phase, [prefix + 'Completed']: 3, [prefix + 'Total']: 10 };
      expect(buildAdvisorRuntimePhaseText(runtime, fallbackTranslate)).toBe(label + ' · 3/10');
      expect(buildAdvisorRuntimePhaseText({ phase })).toBe(label + ' · 0/0');
    }
  });

  it('distinguishes completion, cancellation and missing or unknown phases', () => {
    expect(buildAdvisorRuntimePhaseText({ phase: 'done' })).toBe('Scan complete');
    expect(buildAdvisorRuntimePhaseText({ phase: 'cancelled' }, fallbackTranslate)).toBe('Scan stopped');
    expect(buildAdvisorRuntimePhaseText(null, fallbackTranslate)).toBe('Idle');
    expect(buildAdvisorRuntimePhaseText({ phase: 'unexpected' }, fallbackTranslate)).toBe('Idle');
  });

  it('rounds progress to whole percentages and falls back to zero', () => {
    expect(buildAdvisorProgressPercent({ progress: 0.123 })).toBe(12);
    expect(buildAdvisorProgressPercent({ progress: 0.456 })).toBe(46);
    expect(buildAdvisorProgressPercent({ progress: 1 })).toBe(100);
    expect(buildAdvisorProgressPercent({ progress: '0.42' })).toBe(42);
    expect(buildAdvisorProgressPercent(null)).toBe(0);
    expect(buildAdvisorProgressPercent({ progress: NaN })).toBe(0);
  });
});

describe('skillingDrinkPresentation', () => {
  it('describes newly consumed drinks and their ending remainder', () => {
    expect(
      buildSkillingDrinkStatuses({
        drinks: [{ itemHrid: '/items/artisan_tea', count: 1, carriedDurationSeconds: 0 }],
        endingDrinkState: {
          itemsByHrid: { '/items/artisan_tea': { remainingSeconds: 291 } },
        },
      }),
    ).toEqual([
      {
        itemHrid: '/items/artisan_tea',
        consumedCount: 1,
        continued: false,
        endingKnown: true,
        remainingSeconds: 291,
        usedUp: false,
      },
    ]);
  });

  it('distinguishes a continued drink from an additional consumed drink', () => {
    expect(
      buildSkillingDrinkStatuses({
        drinks: [{ itemHrid: '/items/artisan_tea', count: 0, carriedDurationSeconds: 291 }],
        endingDrinkState: {
          itemsByHrid: { '/items/artisan_tea': { remainingSeconds: 282 } },
        },
      })[0],
    ).toMatchObject({
      consumedCount: 0,
      continued: true,
      remainingSeconds: 282,
      usedUp: false,
    });
    expect(
      buildSkillingDrinkStatuses({
        drinks: [{ itemHrid: '/items/artisan_tea', count: 2, carriedDurationSeconds: 30 }],
        endingDrinkState: {
          itemsByHrid: { '/items/artisan_tea': { remainingSeconds: 120 } },
        },
      })[0],
    ).toMatchObject({
      consumedCount: 2,
      continued: true,
      remainingSeconds: 120,
    });
  });

  it('reports a known exhausted drink without treating unknown state as exhausted', () => {
    expect(
      buildSkillingDrinkStatuses({
        drinks: [{ itemHrid: '/items/artisan_tea', count: 111 }],
        endingDrinkState: {
          itemsByHrid: { '/items/artisan_tea': { remainingSeconds: 0 } },
        },
      })[0],
    ).toMatchObject({ endingKnown: true, usedUp: true });
    expect(
      buildSkillingDrinkStatuses({
        drinks: [{ itemHrid: '/items/artisan_tea', count: 1 }],
      })[0],
    ).toMatchObject({ endingKnown: false, usedUp: false });
  });

  it('keeps exhaustion known when a merged route ends with a no-drink tail', () => {
    expect(
      buildSkillingDrinkStatuses({
        drinks: [{ itemHrid: '/items/artisan_tea', count: 1 }],
        endingDrinkState: null,
        phases: [
          {
            drinks: [{ itemHrid: '/items/artisan_tea', count: 1 }],
            endingDrinkState: {
              itemsByHrid: { '/items/artisan_tea': { remainingSeconds: 0 } },
            },
          },
          { drinks: [], endingDrinkState: null },
        ],
      })[0],
    ).toMatchObject({
      endingKnown: true,
      remainingSeconds: 0,
      usedUp: true,
    });
  });

  it('keeps independent status for multiple drinks in a merged stage', () => {
    const statuses = buildSkillingDrinkStatuses({
      drinks: [
        { itemHrid: '/items/artisan_tea', count: 2, carriedDurationSeconds: 30 },
        { itemHrid: '/items/wisdom_tea', count: 0, carriedDurationSeconds: 180 },
      ],
      endingDrinkState: {
        itemsByHrid: {
          '/items/artisan_tea': { remainingSeconds: 120 },
          '/items/wisdom_tea': { remainingSeconds: 0 },
        },
      },
    });

    expect(statuses).toEqual([
      expect.objectContaining({
        itemHrid: '/items/artisan_tea',
        consumedCount: 2,
        continued: true,
        remainingSeconds: 120,
        usedUp: false,
      }),
      expect.objectContaining({
        itemHrid: '/items/wisdom_tea',
        consumedCount: 0,
        continued: true,
        remainingSeconds: 0,
        usedUp: true,
      }),
    ]);
  });
});

describe('market snapshot presentation', () => {
  const NOW_MS = 1_800_000_000_000;
  const MINUTE_MS = 60_000;
  const HOUR_MS = 60 * MINUTE_MS;
  const DAY_MS = 24 * HOUR_MS;

  function secondsAgo(ageMs) {
    return Math.floor((NOW_MS - ageMs) / 1000);
  }

  // 记录型假翻译：断言键、英文兜底与插值参数，不依赖 i18next 初始化。
  function recordingTranslate(key, fallback, options) {
    return { key, fallback, options };
  }

  describe('resolveMarketSnapshotStatus', () => {
    it('treats zero, negative, and non-numeric timestamps as missing', () => {
      for (const value of [0, -5, NaN, undefined, null, 'abc']) {
        const status = resolveMarketSnapshotStatus(value, NOW_MS);
        expect(status.state).toBe(MARKET_SNAPSHOT_STATE_MISSING);
        expect(status.ageMs).toBe(0);
        expect(formatMarketSnapshotTime(value)).toBe('');
      }
    });

    it('keeps snapshots fresh through the inclusive max age and honors a custom limit', () => {
      for (const age of [
        MARKET_PRICE_SNAPSHOT_MAX_AGE_MS - 1000,
        MARKET_PRICE_SNAPSHOT_MAX_AGE_MS,
        MARKET_PRICE_SNAPSHOT_MAX_AGE_MS + MINUTE_MS,
      ]) {
        const status = resolveMarketSnapshotStatus(secondsAgo(age), NOW_MS);
        expect(status.state, String(age)).toBe(
          age > MARKET_PRICE_SNAPSHOT_MAX_AGE_MS ? MARKET_SNAPSHOT_STATE_STALE : MARKET_SNAPSHOT_STATE_FRESH,
        );
        expect(status.ageMs).toBe(age);
      }
      const status = resolveMarketSnapshotStatus(secondsAgo(30 * MINUTE_MS), NOW_MS, 10 * MINUTE_MS);
      expect(status.state).toBe(MARKET_SNAPSHOT_STATE_STALE);
    });

    it('clamps future ages to zero but marks large clock differences stale', () => {
      for (const [offset, state] of [
        [5 * MINUTE_MS, MARKET_SNAPSHOT_STATE_FRESH],
        [2 * HOUR_MS, MARKET_SNAPSHOT_STATE_STALE],
      ]) {
        const timestamp = secondsAgo(-offset);
        expect(resolveMarketSnapshotStatus(timestamp, NOW_MS)).toMatchObject({ state, ageMs: 0 });
        expect(buildMarketPriceAgeText(timestamp, NOW_MS, recordingTranslate).key).toBe(
          'common:vue.app.marketPriceJustNow',
        );
      }
    });
  });

  describe('buildMarketPriceAgeText', () => {
    it('selects the age label and the whole number of elapsed units', () => {
      for (const [age, suffix, options] of [
        [30_000, 'JustNow', {}],
        [23 * MINUTE_MS, 'MinutesAgo', { count: 23 }],
        [5 * HOUR_MS + 30 * MINUTE_MS, 'HoursAgo', { count: 5 }],
        [3 * DAY_MS + 2 * HOUR_MS, 'DaysAgo', { count: 3 }],
      ]) {
        const result = buildMarketPriceAgeText(secondsAgo(age), NOW_MS, recordingTranslate);
        expect(result.key, String(age)).toBe(`common:vue.app.marketPrice${suffix}`);
        expect(result.options).toEqual(options);
      }
      expect(buildMarketPriceAgeText(secondsAgo(30_000), NOW_MS, null)).toBe('Just now');
      expect(buildMarketPriceAgeText(secondsAgo(2 * MINUTE_MS), NOW_MS, null)).toBe('2 min ago');
    });
  });

  describe('formatMarketSnapshotTime', () => {
    it('formats timestamps with a valid or invalid locale', () => {
      for (const locale of ['zh-CN', 'not-a-locale']) {
        expect(formatMarketSnapshotTime(secondsAgo(HOUR_MS), locale)).toMatch(/\d/);
      }
    });
  });
});
