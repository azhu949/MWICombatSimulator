import { describe, expect, it, vi } from 'vitest';
import actionDetailMap from '../data/actionDetailMap.json';
import Zone from '../zone.js';

describe('Zone', () => {
  it('preserves the official battles-per-boss value for boss zones', () => {
    const zoneHrid = '/actions/combat/gobo_planet';
    const fightInfo = actionDetailMap[zoneHrid].combatZoneInfo.fightInfo;

    expect(fightInfo.bossSpawns).toBeTruthy();
    expect(fightInfo.battlesPerBoss).toBe(10);

    const zone = new Zone(zoneHrid, 0);

    expect(zone.monsterSpawnInfo.battlesPerBoss).toBe(10);
    expect(fightInfo.battlesPerBoss).toBe(10);
  });

  it('isolates spawn metadata between Zone instances and shared game data', () => {
    const zoneHrid = '/actions/combat/abyssal_imp';
    const fightInfo = actionDetailMap[zoneHrid].combatZoneInfo.fightInfo;
    const firstZone = new Zone(zoneHrid, 0);
    const secondZone = new Zone(zoneHrid, 0);

    expect(firstZone.monsterSpawnInfo.battlesPerBoss).toBe(0);
    expect(firstZone.monsterSpawnInfo).not.toBe(fightInfo);
    expect(secondZone.monsterSpawnInfo).not.toBe(firstZone.monsterSpawnInfo);

    firstZone.monsterSpawnInfo.battlesPerBoss = 99;

    expect(secondZone.monsterSpawnInfo.battlesPerBoss).toBe(0);
    expect(fightInfo.battlesPerBoss).toBe(0);
  });

  it('allows repeated normal monsters in the same encounter', () => {
    // 两个区域的第一种普通怪均可重复生成，固定抽样使测试无需多次试跑。
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      for (const [hrid, tier] of [
        ['/actions/combat/sorcerers_tower', 4],
        ['/actions/combat/jungle_planet', 2],
      ]) {
        const monsters = new Zone(hrid, tier).getRandomEncounter();
        expect(monsters.length, hrid).toBeGreaterThan(1);
        expect(new Set(monsters.map((monster) => monster.hrid)).size, hrid).toBe(1);
      }
    } finally {
      random.mockRestore();
    }
  });
});
