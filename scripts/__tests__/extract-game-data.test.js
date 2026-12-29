import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { hasRequiredClientDataKeys } from '../game-data-targets.js';

const SCRIPT_PATH = path.resolve('scripts/extract-game-data.js');

const BASE_CLIENT_DATA = {
  abilityDetailMap: {
    '/abilities/test': {
      hrid: '/abilities/test',
      name: 'Test Ability',
    },
  },
  achievementDetailMap: {
    '/achievements/test': {
      hrid: '/achievements/test',
      name: 'Test Achievement',
    },
  },
  actionDetailMap: {
    '/actions/combat/test': {
      hrid: '/actions/combat/test',
      name: 'Test Action',
    },
  },
  buffTypeDetailMap: {
    '/buff_types/wisdom': {
      hrid: '/buff_types/wisdom',
      name: 'Test Buff Type',
    },
  },
  combatMonsterDetailMap: {
    '/combat_monsters/test': {
      hrid: '/combat_monsters/test',
      name: 'Test Monster',
    },
  },
  itemDetailMap: {
    '/items/test': {
      hrid: '/items/test',
      name: 'Test Item',
    },
  },
  openableLootDropMap: {
    '/items/test_box': {
      hrid: '/items/test_box',
      loot: [],
    },
  },
  personalBuffTypeDetailMap: {
    '/personal_buff_types/test_combat': {
      hrid: '/personal_buff_types/test_combat',
      name: 'Test Combat Scroll Buff',
      usableInActionTypeMap: {
        '/action_types/combat': true,
      },
      buff: {
        uniqueHrid: '/buff_uniques/test_combat_scroll',
        typeHrid: '/buff_types/damage',
        ratioBoost: 0.08,
        ratioBoostLevelBonus: 0,
        flatBoost: 0,
        flatBoostLevelBonus: 0,
        duration: 1_800_000_000_000,
      },
    },
  },
  abilitySlotsLevelRequirementList: [
    {
      level: 1,
      abilitySlots: 1,
    },
  ],
  levelExperienceTable: [0, 100],
  achievementTierDetailMap: {
    '/achievement_tiers/test': {
      hrid: '/achievement_tiers/test',
      name: 'Test Tier',
    },
  },
  combatStyleDetailMap: {
    '/combat_styles/test': {
      hrid: '/combat_styles/test',
      name: 'Test Combat Style',
    },
  },
  combatTriggerComparatorDetailMap: {
    '/combat_trigger_comparators/test': {
      hrid: '/combat_trigger_comparators/test',
      name: 'Test Comparator',
    },
  },
  combatTriggerConditionDetailMap: {
    '/combat_trigger_conditions/test': {
      hrid: '/combat_trigger_conditions/test',
      name: 'Test Condition',
    },
  },
  combatTriggerDependencyDetailMap: {
    '/combat_trigger_dependencies/test': {
      hrid: '/combat_trigger_dependencies/test',
      name: 'Test Dependency',
    },
  },
  communityBuffTypeDetailMap: {
    '/community_buff_types/experience': {
      hrid: '/community_buff_types/experience',
      name: 'Test Community Buff',
      buff: {
        uniqueHrid: '/buff_uniques/test_community_buff',
        typeHrid: '/buff_types/wisdom',
        ratioBoost: 0,
        ratioBoostLevelBonus: 0,
        flatBoost: 0.2,
        flatBoostLevelBonus: 0.005,
        startTime: '0001-01-01T00:00:00Z',
        duration: 0,
      },
    },
  },
  damageTypeDetailMap: {
    '/damage_types/test': {
      hrid: '/damage_types/test',
      name: 'Test Damage Type',
    },
  },
  enhancementLevelSuccessRateTable: [0.5, 0.45],
  enhancementLevelTotalBonusMultiplierTable: {
    0: 1,
    1: 1.1,
  },
  guildBuffDetailMap: {
    '/guild_buffs/test_combat': {
      hrid: '/guild_buffs/test_combat',
      shrineHrid: '/guild_shrines/test',
      isCombat: true,
      buffs: [],
      levelCosts: {},
    },
  },
  guildShrineDetailMap: {
    '/guild_shrines/test': {
      hrid: '/guild_shrines/test',
      name: 'Test Shrine',
      maxLevel: 20,
    },
  },
  houseRoomDetailMap: {
    '/house_rooms/test': {
      hrid: '/house_rooms/test',
      name: 'Test Room',
    },
  },
  itemCategoryDetailMap: {
    '/item_categories/equipment': {
      hrid: '/item_categories/equipment',
      name: 'Test Item Category',
      pluralName: 'Test Item Categories',
    },
  },
  itemLocationDetailMap: {
    '/item_locations/test': {
      hrid: '/item_locations/test',
      name: 'Test Item Location',
    },
  },
  equipmentTypeDetailMap: {
    '/equipment_types/test': {
      hrid: '/equipment_types/test',
      name: 'Test Equipment Type',
      itemLocationHrid: '/item_locations/test',
      sortIndex: 1,
    },
  },
  labyrinthCrateDetailMap: {
    '/items/test_crate': {
      hrid: '/items/test_crate',
      name: 'Test Crate',
    },
  },
  shopItemDetailMap: {
    '/shop_items/test': {
      hrid: '/shop_items/test',
      category: '/shop_categories/dungeon',
      itemHrid: '/items/test',
      costs: [
        {
          itemHrid: '/items/test_token',
          count: 100,
        },
      ],
      sortIndex: 1,
    },
  },
  taskShopItemDetailMap: {
    '/task_shop_items/test': {
      hrid: '/task_shop_items/test',
      name: 'Test Task Shop Item',
      itemHrid: '/items/test',
      cost: {
        itemHrid: '/items/test_task_token',
        count: 30,
      },
      sortIndex: 2,
    },
  },
  labyrinthShopItemDetailMap: {
    '/labyrinth_shop_items/test': {
      hrid: '/labyrinth_shop_items/test',
      name: 'Test Labyrinth Shop Item',
      itemHrid: '/items/test',
      cost: {
        itemHrid: '/items/test_labyrinth_token',
        count: 10000,
      },
      outputCount: 1,
      sortIndex: 3,
    },
  },
  skillDetailMap: {
    '/skills/attack': {
      hrid: '/skills/attack',
      name: 'Test Skill',
    },
  },
  // 2026-12-24 更新：符石（talisman）数据映射纳入跟踪清单。
  talismanIconDetailMap: {
    '/talisman_icons/test': {
      hrid: '/talisman_icons/test',
      name: 'Test Talisman Icon',
    },
  },
  talismanModifierDetailMap: {
    '/talisman_modifiers/test': {
      hrid: '/talisman_modifiers/test',
      name: 'Test Talisman Modifier',
    },
  },
  talismanTypeDetailMap: {
    '/talisman_types/test': {
      hrid: '/talisman_types/test',
      name: 'Test Talisman Type',
    },
  },
  talismanInfo: {
    '/items/test_talisman': {
      typeHrid: '/talisman_types/test',
      iconHrid: '/talisman_icons/test',
    },
  },
  versionTimestamp: 1234567890,
  extraDetailMap: {
    '/extra/test': {
      hrid: '/extra/test',
    },
  },
};

const EXPECTED_OUTPUT_FILES = [
  'abilityDetailMap.json',
  'abilitySlotsLevelRequirementList.json',
  'levelExperienceTable.json',
  'achievementDetailMap.json',
  'achievementTierDetailMap.json',
  'actionDetailMap.json',
  'buffTypeDetailMap.json',
  'combatMonsterDetailMap.json',
  'combatStyleDetailMap.json',
  'combatTriggerComparatorDetailMap.json',
  'combatTriggerConditionDetailMap.json',
  'combatTriggerDependencyDetailMap.json',
  'communityBuffTypeDetailMap.json',
  'damageTypeDetailMap.json',
  'enhancementLevelSuccessRateTable.json',
  'enhancementLevelTotalBonusMultiplierTable.json',
  'guildBuffDetailMap.json',
  'guildShrineDetailMap.json',
  'houseRoomDetailMap.json',
  'equipmentTypeDetailMap.json',
  'itemCategoryDetailMap.json',
  'itemDetailMap.json',
  'itemLocationDetailMap.json',
  'labyrinthCrateDetailMap.json',
  'labyrinthShopItemDetailMap.json',
  'openableLootDropMap.json',
  'personalBuffTypeDetailMap.json',
  'shopItemDetailMap.json',
  'skillDetailMap.json',
  'taskShopItemDetailMap.json',
  'talismanIconDetailMap.json',
  'talismanInfo.json',
  'talismanModifierDetailMap.json',
  'talismanTypeDetailMap.json',
].sort();

const EXPECTED_OUTPUT_FILES_WITHOUT_LEVEL_EXPERIENCE_TABLE = EXPECTED_OUTPUT_FILES.filter(
  (fileName) => fileName !== 'levelExperienceTable.json',
);

const tempDirs = [];

function createTempDir() {
  const dirPath = fs.mkdtempSync(path.join(os.tmpdir(), 'mwi-extract-game-data-'));
  tempDirs.push(dirPath);
  return dirPath;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('extract-game-data CLI', () => {
  it('rejects payloads that omit the required enhancement success-rate table', () => {
    const tempDir = createTempDir();
    const inputPath = path.join(tempDir, 'initClientData.json');
    const outputDir = path.join(tempDir, 'maps');
    const incompleteClientData = { ...BASE_CLIENT_DATA };

    delete incompleteClientData.enhancementLevelSuccessRateTable;
    fs.mkdirSync(outputDir, { recursive: true });
    const existingTable = path.join(outputDir, 'enhancementLevelSuccessRateTable.json');
    fs.writeFileSync(existingTable, '[0.99]\n', 'utf8');
    fs.writeFileSync(inputPath, `${JSON.stringify(incompleteClientData, null, 2)}\n`, 'utf8');

    expect(() =>
      execFileSync(process.execPath, [SCRIPT_PATH, '--input', inputPath, '--output', outputDir], {
        cwd: path.resolve('.'),
        stdio: 'pipe',
      }),
    ).toThrow('Unable to resolve init client data');
    expect(fs.readdirSync(outputDir)).toEqual(['enhancementLevelSuccessRateTable.json']);
    expect(JSON.parse(fs.readFileSync(existingTable, 'utf8'))).toEqual([0.99]);
  });

  it.each(['guildBuffDetailMap', 'guildShrineDetailMap'])(
    'rejects missing and empty %s in the client data validator',
    (requiredKey) => {
      const clientData = { ...BASE_CLIENT_DATA };
      delete clientData[requiredKey];
      expect(hasRequiredClientDataKeys(clientData)).toBe(false);
      expect(hasRequiredClientDataKeys({ ...clientData, [requiredKey]: {} })).toBe(false);
    },
  );

  it('writes the full resolved clientData JSON when --all is enabled', () => {
    const tempDir = createTempDir();
    const inputPath = path.join(tempDir, 'initClientData.json');
    const outputDir = path.join(tempDir, 'maps');
    const allOutputPath = path.join(tempDir, 'initClientData.full.json');

    fs.writeFileSync(inputPath, `${JSON.stringify(BASE_CLIENT_DATA, null, 2)}\n`, 'utf8');

    execFileSync(
      process.execPath,
      [SCRIPT_PATH, '--input', inputPath, '--output', outputDir, '--all', '--all-output', allOutputPath],
      {
        cwd: path.resolve('.'),
        stdio: 'pipe',
      },
    );

    expect(fs.readdirSync(outputDir).sort()).toEqual(EXPECTED_OUTPUT_FILES);
    expect(JSON.parse(fs.readFileSync(path.join(outputDir, 'enhancementLevelSuccessRateTable.json'), 'utf8'))).toEqual(
      BASE_CLIENT_DATA.enhancementLevelSuccessRateTable,
    );
    expect(JSON.parse(fs.readFileSync(path.join(outputDir, 'personalBuffTypeDetailMap.json'), 'utf8'))).toEqual(
      BASE_CLIENT_DATA.personalBuffTypeDetailMap,
    );
    expect(fs.existsSync(allOutputPath)).toBe(true);
    expect(JSON.parse(fs.readFileSync(allOutputPath, 'utf8'))).toEqual(BASE_CLIENT_DATA);
  });

  it('skips missing tracked files, resets stale optional maps and preserves the payload in --all output', () => {
    const tempDir = createTempDir();
    const inputPath = path.join(tempDir, 'initClientData.json');
    const outputDir = path.join(tempDir, 'maps');
    const allOutputPath = path.join(tempDir, 'initClientData.full.json');
    const clientData = { ...BASE_CLIENT_DATA };
    const optionalMaps = ['communityBuffTypeDetailMap', 'buffTypeDetailMap', 'itemCategoryDetailMap', 'skillDetailMap'];

    delete clientData.levelExperienceTable;
    fs.mkdirSync(outputDir, { recursive: true });
    for (const key of optionalMaps) {
      fs.writeFileSync(path.join(outputDir, `${key}.json`), JSON.stringify(clientData[key]), 'utf8');
      delete clientData[key];
    }
    fs.writeFileSync(inputPath, JSON.stringify(clientData), 'utf8');

    const output = execFileSync(
      process.execPath,
      [SCRIPT_PATH, '--input', inputPath, '--output', outputDir, '--all', '--all-output', allOutputPath],
      { encoding: 'utf8' },
    );

    expect(fs.readdirSync(outputDir).sort()).toEqual(EXPECTED_OUTPUT_FILES_WITHOUT_LEVEL_EXPERIENCE_TABLE);
    expect(JSON.parse(fs.readFileSync(allOutputPath, 'utf8'))).toEqual(clientData);
    expect(output).toContain('Skipped 1 tracked game-data file because the payload did not include it:');
    expect(output).toContain('levelExperienceTable.json');
    expect(output).toContain(
      'Reset 4 optional tracked game-data file to fallback because the payload did not include it:',
    );
    for (const key of optionalMaps) {
      const file = `${key}.json`;
      expect(JSON.parse(fs.readFileSync(path.join(outputDir, file), 'utf8'))).toEqual({});
      expect(output).toContain(file);
    }
  });
});
