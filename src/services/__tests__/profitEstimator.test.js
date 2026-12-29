import { describe, expect, it } from 'vitest';
import combatMonsterDetailMap from '../../combatsimulator/data/combatMonsterDetailMap.json';
import {
  buildNoRngDropCountMap,
  buildNoRngProfitBreakdown,
  buildRandomProfitBreakdown,
  estimateNoRngProfit,
} from '../profitEstimator.js';
import { hydratePriceTableWithMarketData, resolveMarketSalePrice } from '../marketPriceService.js';

const MONSTER_HRID = '/monsters/abyssal_imp';
const COIN_HRID = '/items/coin';

function dropBucket(overrides = {}) {
  return {
    killCount: 5,
    dropRateMultiplier: 1,
    rareFindMultiplier: 1,
    combatDropQuantity: 0,
    debuffOnLevelGap: 0,
    ...overrides,
  };
}

function bucketResult(buckets, snapshot = {}, monsterHrid = MONSTER_HRID) {
  return {
    isDungeon: false,
    numberOfPlayers: 1,
    difficultyTier: 0,
    dropContextBuckets: { player1: { [monsterHrid]: buckets } },
    ...snapshot,
  };
}

describe('profitEstimator', () => {
  it('prices consumables at the requested ask or the first available fallback', () => {
    for (const [consumableMode, amount, quote, expenses] of [
      ['ask', 3, { ask: 5, bid: 2, vendor: 1 }, 15],
      ['bid', 4, { ask: 3, bid: -1, vendor: 1 }, 12],
      ['ask', 7, { ask: -1, bid: -1, vendor: 2 }, 14],
    ]) {
      const result = estimateNoRngProfit(
        { deaths: {}, consumablesUsed: { player1: { [COIN_HRID]: amount } } },
        'player1',
        { consumableMode, priceTable: { [COIN_HRID]: quote } },
      );
      expect(result, JSON.stringify(quote)).toMatchObject({ revenue: 0, expenses, profit: -expenses });
    }
  });

  it('returns line-item breakdown for consumable expenses', () => {
    const simResult = {
      deaths: {},
      consumablesUsed: {
        player1: {
          '/items/coin': 2.5,
        },
      },
    };

    const breakdown = buildNoRngProfitBreakdown(simResult, 'player1', {
      consumableMode: 'bid',
      priceTable: {
        '/items/coin': { ask: 9, bid: 4, vendor: 1 },
      },
    });

    expect(breakdown.revenue).toBe(0);
    expect(breakdown.expenses).toBe(10);
    expect(breakdown.profit).toBe(-10);
    expect(breakdown.revenueItems).toEqual([]);
    expect(breakdown.expenseItems).toHaveLength(1);
    expect(breakdown.expenseItems[0]).toMatchObject({
      itemHrid: '/items/coin',
      amount: 2.5,
      unitPrice: 4,
      totalValue: 10,
    });
  });

  it('returns empty breakdown for null result', () => {
    const breakdown = buildNoRngProfitBreakdown(null, 'player1', {});

    expect(breakdown).toEqual({
      revenueItems: [],
      expenseItems: [],
      revenue: 0,
      expenses: 0,
      profit: 0,
    });
  });

  it('ignores dungeon revenue and charges consumables for both drop modes', () => {
    for (const [build, amount] of [
      [buildNoRngProfitBreakdown, 3],
      [buildRandomProfitBreakdown, 2],
    ]) {
      const result = build(
        { isDungeon: true, deaths: { [MONSTER_HRID]: 999 }, consumablesUsed: { player1: { [COIN_HRID]: amount } } },
        'player1',
        {
          dropMode: 'bid',
          consumableMode: 'ask',
          priceTable: { [COIN_HRID]: { ask: 1, bid: 1, vendor: 1 } },
          useDropCache: false,
          randomSource: () => 0,
        },
      );
      expect(result, build.name).toMatchObject({ revenue: 0, expenses: amount, profit: -amount });
    }
  });

  it('returns an empty drop count map for dungeons, null and non-object results', () => {
    expect(buildNoRngDropCountMap(null, 'player1').size).toBe(0);
    expect(buildNoRngDropCountMap(42, 'player1').size).toBe(0);
    expect(buildNoRngDropCountMap('result', 'player1').size).toBe(0);
    expect(
      buildNoRngDropCountMap(
        {
          isDungeon: true,
          deaths: { '/monsters/abyssal_imp': 999 },
          dropRateMultiplier: { player1: 1 },
        },
        'player1',
      ).size,
    ).toBe(0);
  });

  it('uses the cached drop map for revenue and returns independent copies per result', () => {
    const monster = combatMonsterDetailMap[MONSTER_HRID];
    const simResult = bucketResult(
      [
        dropBucket({ difficultyTier: 0 }),
        dropBucket({
          killCount: 4,
          difficultyTier: 3,
          dropRateMultiplier: 1.5,
          rareFindMultiplier: 2,
          combatDropQuantity: 0.5,
          debuffOnLevelGap: -0.1,
        }),
      ],
      {
        numberOfPlayers: 3,
        difficultyTier: 2,
        deaths: { [MONSTER_HRID]: 12 },
        dropRateMultiplier: { player1: 2 },
        rareFindMultiplier: { player1: 1 },
        combatDropQuantity: { player1: 0 },
        debuffOnLevelGap: { player1: 0 },
      },
    );

    const priceTable = { '/items/coin': { ask: 1, bid: 1, vendor: 1 } };
    for (const drop of [...(monster?.dropTable ?? []), ...(monster?.rareDropTable ?? [])]) {
      if (!priceTable[drop.itemHrid]) {
        priceTable[drop.itemHrid] = { ask: 2, bid: 2, vendor: 2 };
      }
    }

    const dropCountMap = buildNoRngDropCountMap(simResult, 'player1');
    const breakdown = buildNoRngProfitBreakdown(simResult, 'player1', {
      dropMode: 'bid',
      priceTable,
    });

    // 硬币期望数量：5*0.8*1500/3 + 4*1*2025/3 + 3*1*1500/3 = 6200。
    expect(dropCountMap.get('/items/coin')).toBe(6200);

    const amountByItem = new Map(breakdown.revenueItems.map((row) => [row.itemHrid, row.amount]));
    expect(amountByItem.size).toBe(dropCountMap.size);
    for (const [itemHrid, amount] of dropCountMap.entries()) {
      expect(amountByItem.get(itemHrid)).toBe(amount);
    }
    expect(breakdown.revenue).toBeCloseTo(
      breakdown.revenueItems.reduce((total, row) => total + row.amount * row.unitPrice, 0),
      6,
    );

    // 若未命中缓存而重算，删掉第二个桶会触发 legacy 兜底（剩余 7 次击杀），
    // 硬币期望变为 5*0.8*1500/3 + 7*1*1500/3 = 5500，与 6200 可区分。
    simResult.dropContextBuckets.player1[MONSTER_HRID].pop();
    const second = buildNoRngDropCountMap(simResult, 'player1');

    // 命中缓存：数值不受篡改影响，且返回的是独立副本（防别名污染）。
    expect(second.get('/items/coin')).toBe(6200);
    expect(second).not.toBe(dropCountMap);
    expect([...second.entries()]).toEqual([...dropCountMap.entries()]);
  });

  it('isolates the per-result cache between players', () => {
    // Different player kill counts expose accidental sharing of the same drop map.
    const monsterHrid = '/monsters/abyssal_imp';
    const simResult = {
      isDungeon: false,
      numberOfPlayers: 1,
      difficultyTier: 0,
      dropRateMultiplier: { player1: 1, player2: 1 },
      rareFindMultiplier: { player1: 1, player2: 1 },
      combatDropQuantity: { player1: 0, player2: 0 },
      debuffOnLevelGap: { player1: 0, player2: 0 },
      dropContextBuckets: {
        player1: { [monsterHrid]: [dropBucket({ killCount: 10, difficultyTier: 0 })] },
        player2: { [monsterHrid]: [dropBucket({ difficultyTier: 0 })] },
      },
    };

    const player1First = buildNoRngDropCountMap(simResult, 'player1');
    const player2First = buildNoRngDropCountMap(simResult, 'player2');
    // 硬币期望：0.8 掉率 × 1500 中点 ÷ 1 玩家；player1 分桶杀 10 次、player2 杀 5 次。
    expect(player1First.get('/items/coin')).toBe(12000);
    expect(player2First.get('/items/coin')).toBe(6000);

    // 篡改 player1 的桶后二次调用：player1 仍命中自己的缓存，
    // player2 的缓存不受 player1 输入变化影响（键隔离）。
    simResult.dropContextBuckets.player1[monsterHrid].pop();
    const player1Second = buildNoRngDropCountMap(simResult, 'player1');
    const player2Second = buildNoRngDropCountMap(simResult, 'player2');

    expect(player1Second.get('/items/coin')).toBe(12000);
    expect(player2Second.get('/items/coin')).toBe(6000);
    expect(player1Second).not.toBe(player1First);
  });

  // ===== 计税模式与牛铃估值端到端（设计 §6 测试矩阵 T14/T15）=====

  it('计税模式两档仅作用于收入侧，成本侧两档逐位不变（T14）', () => {
    const monsterHrid = '/monsters/abyssal_imp';
    const simResult = {
      isDungeon: false,
      numberOfPlayers: 1,
      difficultyTier: 0,
      deaths: { [monsterHrid]: 1 },
      dropRateMultiplier: { player1: 1 },
      rareFindMultiplier: { player1: 1 },
      combatDropQuantity: { player1: 0 },
      debuffOnLevelGap: { player1: 0 },
      consumablesUsed: { player1: { '/items/coin': 3 } },
    };
    const priceTable = {
      '/items/coin': { ask: 100, bid: 100, vendor: 1 },
      '/items/red_tea_leaf': { ask: -1, bid: -1, vendor: 30 },
      '/items/emp_tea_leaf': { ask: -1, bid: -1, vendor: 30 },
      // vendor 兜底来源掉落：market 免税 / none 税前的两档锚点。
      '/items/abyssal_essence': { ask: -1, bid: -1, vendor: 200 },
      '/items/quick_aid': { ask: -1, bid: -1, vendor: 500 },
      '/items/firestorm': { ask: -1, bid: -1, vendor: 900 },
      // 市场来源掉落（bid=100）；宝箱行按面值 1000 参与收入（卖出免税：费率表 0，
      // 牛铃 18% 修订 §1.2b——旧模型此处会被按默认税率计税）。
      '/items/fireball': { ask: 120, bid: 100, vendor: 1 },
      '/items/large_treasure_chest': { ask: -1, bid: 1000, vendor: 1 },
    };
    const breakdownByTaxMode = (taxMode) =>
      buildNoRngProfitBreakdown(simResult, 'player1', {
        dropMode: 'bid',
        consumableMode: 'ask',
        taxMode,
        priceTable,
      });
    const unitPriceByTaxMode = (taxMode, itemHrid) =>
      breakdownByTaxMode(taxMode).revenueItems.find((row) => row.itemHrid === itemHrid)?.unitPrice;

    // vendor 来源掉落：market 免税 200 / none 税前 200（原 'all' 计税 190 已随档位移除）。
    expect(unitPriceByTaxMode('market', '/items/abyssal_essence')).toBe(200);
    expect(unitPriceByTaxMode('none', '/items/abyssal_essence')).toBe(200);

    // 市场来源掉落（fireball bid=100）：market 计税 96 / none 税前 100。
    expect(unitPriceByTaxMode('market', '/items/fireball')).toBe(96);
    expect(unitPriceByTaxMode('none', '/items/fireball')).toBe(100);

    // coin（bid=100）：两档统一免税（决策③：费率表 0）——牛铃 18% 修订 §4。
    // 'market' 档从旧模型的 95 变为 100。
    expect(unitPriceByTaxMode('market', '/items/coin')).toBe(100);
    expect(unitPriceByTaxMode('none', '/items/coin')).toBe(100);

    // RNG 口径同样吃到 taxMode（vendor 来源免税锚点）。
    const rngUnitPrice = (taxMode, itemHrid) =>
      buildRandomProfitBreakdown(simResult, 'player1', {
        dropMode: 'bid',
        consumableMode: 'ask',
        taxMode,
        priceTable,
        useDropCache: false,
        randomSource: () => 0,
      }).revenueItems.find((row) => row.itemHrid === itemHrid)?.unitPrice;
    expect(rngUnitPrice('market', '/items/abyssal_essence')).toBe(200);
    expect(rngUnitPrice('none', '/items/abyssal_essence')).toBe(200);

    // 成本侧（D2 定案锚点）：两档下 expenses 逐位不变——消耗品 coin 按 ask 全价
    // 100 入账（若成本侧被错误计税会变成 96）。
    for (const taxMode of ['market', 'none']) {
      const breakdown = breakdownByTaxMode(taxMode);
      expect(breakdown.expenses).toBe(300);
      expect(breakdown.expenseItems[0].unitPrice).toBe(100);
    }
  });

  it('牛铃估值端到端抬升宝箱掉落收入（no-RNG 与 RNG 双口径），地牢两态恒 0（T15）', () => {
    const monsterHrid = '/monsters/abyssal_imp';
    const marketData = { '/items/bag_of_10_cowbells': { 0: { a: 1090000, b: 1060000 } } };
    const priceTableOn = hydratePriceTableWithMarketData(marketData, undefined, { nonTradableValuation: true });
    const priceTableOff = hydratePriceTableWithMarketData(marketData);
    const chestHrid = '/items/large_treasure_chest';

    const simResult = {
      isDungeon: false,
      numberOfPlayers: 1,
      difficultyTier: 0,
      deaths: { [monsterHrid]: 4 },
      dropRateMultiplier: { player1: 1 },
      rareFindMultiplier: { player1: 1 },
      combatDropQuantity: { player1: 0 },
      debuffOnLevelGap: { player1: 0 },
    };

    // 税后单价：宝箱税已逐内容内嵌合成（牛铃净额 86,920 × 1.35 = 117,342）、卖出
    // 按费率表 0 免税不再二次征税（牛铃 18% 修订 §1.2/§8.2）——开档 218,250、
    // 关档 100,908，增量精确 117,342（fixture 整数报价下无取整漂移）。
    const unitOn = resolveMarketSalePrice(priceTableOn, chestHrid, 'bid');
    const unitOff = resolveMarketSalePrice(priceTableOff, chestHrid, 'bid');
    expect(unitOn).toBe(218250);
    expect(unitOff).toBe(100908);
    expect(unitOn).toBeGreaterThan(unitOff);
    expect(unitOn - unitOff).toBeCloseTo(86920 * 1.35, 4);

    // no-RNG 口径：收入差 = 宝箱单价差（117,342）× 期望掉落数（稀有表 0.0010872…×4 击杀）。
    const dropCountMap = buildNoRngDropCountMap(simResult, 'player1');
    const chestCount = dropCountMap.get(chestHrid);
    expect(chestCount).toBeGreaterThan(0);
    const noRngOn = buildNoRngProfitBreakdown(simResult, 'player1', { dropMode: 'bid', priceTable: priceTableOn });
    const noRngOff = buildNoRngProfitBreakdown(simResult, 'player1', { dropMode: 'bid', priceTable: priceTableOff });
    expect(noRngOn.revenue - noRngOff.revenue).toBeCloseTo((unitOn - unitOff) * chestCount, 6);

    // RNG 口径（randomSource 恒 0 → 每击杀必掉 1 只宝箱，确定性）：收入差 = 单价差 × 4
    //（117,342 × 4 = 469,368）。
    const rngOptions = { dropMode: 'bid', useDropCache: false, randomSource: () => 0 };
    const rngOn = buildRandomProfitBreakdown(simResult, 'player1', { ...rngOptions, priceTable: priceTableOn });
    const rngOff = buildRandomProfitBreakdown(simResult, 'player1', { ...rngOptions, priceTable: priceTableOff });
    const rngChestRowOn = rngOn.revenueItems.find((row) => row.itemHrid === chestHrid);
    expect(rngChestRowOn.amount).toBe(4);
    expect(rngOn.revenue - rngOff.revenue).toBeCloseTo((unitOn - unitOff) * 4, 6);

    // 地牢收入恒 0（勿改清单①锁定不破）：开关两态一致。
    const dungeonResult = {
      isDungeon: true,
      deaths: { [monsterHrid]: 999 },
      consumablesUsed: { player1: { '/items/coin': 3 } },
    };
    for (const priceTable of [priceTableOn, priceTableOff]) {
      expect(buildNoRngProfitBreakdown(dungeonResult, 'player1', { dropMode: 'bid', priceTable }).revenue).toBe(0);
      expect(
        buildRandomProfitBreakdown(dungeonResult, 'player1', {
          dropMode: 'bid',
          priceTable,
          useDropCache: false,
          randomSource: () => 0,
        }).revenue,
      ).toBe(0);
    }
  });
});

describe('timed-scroll result contexts', () => {
  function priceTable() {
    return {
      [COIN_HRID]: { ask: 1, bid: 1, vendor: 1 },
      '/items/large_treasure_chest': { ask: 0, bid: 0, vendor: 0 },
      '/items/red_tea_leaf': { ask: 0, bid: 0, vendor: 0 },
      '/items/emp_tea_leaf': { ask: 0, bid: 0, vendor: 0 },
      '/items/abyssal_essence': { ask: 0, bid: 0, vendor: 0 },
      '/items/quick_aid': { ask: 0, bid: 0, vendor: 0 },
      '/items/firestorm': { ask: 0, bid: 0, vendor: 0 },
      '/items/fireball': { ask: 0, bid: 0, vendor: 0 },
    };
  }

  it('uses bucket multipliers before the final snapshot and falls back only for remaining kills', () => {
    const full = bucketResult([dropBucket(), dropBucket({ dropRateMultiplier: 2 })], {
      deaths: { [MONSTER_HRID]: 10 },
      dropRateMultiplier: { player1: 99 },
      rareFindMultiplier: { player1: 99 },
      combatDropQuantity: { player1: 99 },
      debuffOnLevelGap: { player1: 0 },
    });
    const partial = bucketResult([dropBucket()], {
      deaths: { [MONSTER_HRID]: 10 },
      dropRateMultiplier: { player1: 2 },
      rareFindMultiplier: { player1: 1 },
      combatDropQuantity: { player1: 0 },
      debuffOnLevelGap: { player1: 0 },
    });
    // Five kills at 80% and five at the 100% cap, with a mean of 1,500 coins.
    for (const [label, result] of [
      ['full', full],
      ['partial', partial],
    ]) {
      const breakdown = buildNoRngProfitBreakdown(result, 'player1', { dropMode: 'bid', priceTable: priceTable() });
      expect(breakdown.revenueItems.find((row) => row.itemHrid === COIN_HRID)?.amount, label).toBe(13_500);
      expect(breakdown.revenue, label).toBe(13_500);
    }
  });

  it('uses bucket windows for random drops', () => {
    const simResult = bucketResult([dropBucket(), dropBucket({ combatDropQuantity: 1 })], {
      deaths: { [MONSTER_HRID]: 10 },
    });
    const breakdown = buildRandomProfitBreakdown(simResult, 'player1', {
      dropMode: 'bid',
      priceTable: priceTable(),
      randomSource: () => 0,
      useDropCache: false,
    });

    // random=0 始终通过 .8 硬币判定并选择 minCount=500：
    // 五次无加成击杀加五次 +100% 数量的击杀。
    expect(breakdown.revenue).toBe(7_500);
  });

  it('uses buckets as the complete source when deaths omits the monster', () => {
    const simResult = bucketResult([dropBucket()]);
    const breakdown = buildNoRngProfitBreakdown(simResult, 'player1', {
      dropMode: 'bid',
      priceTable: priceTable(),
    });

    expect(breakdown.revenueItems.find((row) => row.itemHrid === COIN_HRID)?.amount).toBe(6_000);
    expect(breakdown.revenue).toBe(6_000);

    const randomBreakdown = buildRandomProfitBreakdown(simResult, 'player1', {
      dropMode: 'bid',
      priceTable: priceTable(),
      randomSource: () => 0,
      useDropCache: false,
    });
    expect(randomBreakdown.revenueItems.find((row) => row.itemHrid === COIN_HRID)?.amount).toBe(2_500);
    expect(randomBreakdown.revenue).toBe(2_500);
  });

  it('prefers the monster tier and falls back to the zone tier for old buckets', () => {
    const flyDrops = (tier) =>
      buildNoRngDropCountMap(bucketResult([dropBucket({ killCount: 1, ...tier })], {}, '/monsters/fly'), 'player1');
    expect(flyDrops({ difficultyTier: 2 }).get('/items/blue_key_fragment')).toBeGreaterThan(0);
    expect(flyDrops({}).has('/items/blue_key_fragment')).toBe(false);
  });
});
