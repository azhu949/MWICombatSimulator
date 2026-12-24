import Ability from './ability';
import CombatUnit, { FRESH_COMBAT_STATS } from './combatUnit';
import combatMonsterDetailMap from './data/combatMonsterDetailMap.json';
import Drops from './drops';

const OPTIONAL_COMBAT_STATS = [
  'stabAccuracy',
  'slashAccuracy',
  'smashAccuracy',
  'rangedAccuracy',
  'magicAccuracy',
  'stabDamage',
  'slashDamage',
  'smashDamage',
  'rangedDamage',
  'magicDamage',
  'defensiveDamage',
  'taskDamage',
  'physicalAmplify',
  'waterAmplify',
  'natureAmplify',
  'fireAmplify',
  'healingAmplify',
  'stabEvasion',
  'slashEvasion',
  'smashEvasion',
  'rangedEvasion',
  'magicEvasion',
  'armor',
  'waterResistance',
  'natureResistance',
  'fireResistance',
  'maxHitpoints',
  'maxManapoints',
  'lifeSteal',
  'hpRegenPer10',
  'mpRegenPer10',
  'physicalThorns',
  'elementalThorns',
  'combatDropRate',
  'combatRareFind',
  'combatDropQuantity',
  'combatExperience',
  'criticalRate',
  'criticalDamage',
  'armorPenetration',
  'waterPenetration',
  'naturePenetration',
  'firePenetration',
  'abilityHaste',
  'tenacity',
  'manaLeech',
  'castSpeed',
  'threat',
  'parry',
  'mayhem',
  'pierce',
  'curse',
  'fury',
  'weaken',
  'ripple',
  'bloom',
  'blaze',
  'attackSpeed',
  'foodHaste',
  'drinkConcentration',
  'autoAttackDamage',
  'abilityDamage',
  'retaliation',
  'dragonbreathResistance',
  'talismanSlots',
  'talismanPower',
];

class Monster extends CombatUnit {
  difficultyTier = 0;

  LabyrinthMonsterBaseRoomLevel = 100; // 基础属性以房间等级 100 为基准设计，并按比例缩放
  roomLevel = 0;

  constructor(hrid, difficultyTier = 0, roomLevel = 0) {
    super();

    this.isPlayer = false;
    this.hrid = hrid;
    this.difficultyTier = difficultyTier;
    this.roomLevel = roomLevel;
    if (this.roomLevel <= 0) {
      this.roomLevel = this.LabyrinthMonsterBaseRoomLevel;
    }

    let gameMonster = combatMonsterDetailMap[this.hrid];
    if (!gameMonster) {
      throw new Error('No monster found for hrid: ' + this.hrid);
    }

    this.enrageTime = gameMonster.enrageTime;
    // 2026-12-24 更新：Boss 标记（boss_status 触发条件）。
    this.isBoss = Boolean(gameMonster.isBoss);

    let labyrinthScaleFactor = this.roomLevel / this.LabyrinthMonsterBaseRoomLevel;
    for (let i = 0; i < gameMonster.abilities.length; i++) {
      if (gameMonster.abilities[i].minDifficultyTier > this.difficultyTier) {
        continue;
      }
      this.abilities[i] = new Ability(
        gameMonster.abilities[i].abilityHrid,
        Math.floor(gameMonster.abilities[i].level * labyrinthScaleFactor),
      );
    }
    if (gameMonster.dropTable)
      for (let i = 0; i < gameMonster.dropTable.length; i++) {
        this.dropTable[i] = new Drops(
          gameMonster.dropTable[i].itemHrid,
          gameMonster.dropTable[i].dropRate,
          gameMonster.dropTable[i].minCount,
          gameMonster.dropTable[i].maxCount,
          gameMonster.dropTable[i].difficultyTier,
        );
      }
    for (let i = 0; i < gameMonster.rareDropTable.length; i++) {
      let dropTableItem = gameMonster.dropTable && i < gameMonster.dropTable.length ? gameMonster.dropTable[i] : null;
      let difficultyTier = dropTableItem?.difficultyTier ?? gameMonster.rareDropTable[i].minDifficultyTier;

      this.rareDropTable[i] = new Drops(
        gameMonster.rareDropTable[i].itemHrid,
        gameMonster.rareDropTable[i].dropRate,
        gameMonster.rareDropTable[i].minCount,
        difficultyTier,
      );
    }
  }

  updateCombatDetails() {
    let gameMonster = combatMonsterDetailMap[this.hrid];

    let levelMultiplier = 1.0 + 0.25 * this.difficultyTier;
    let staminaLevelMultiplier = 1.0 + 0.5 * this.difficultyTier;
    let defLevelMultiplier = 1.0 + 0.15 * this.difficultyTier;
    let levelBonus = 20.0 * this.difficultyTier;

    let labyrinthScaleFactor = this.roomLevel / this.LabyrinthMonsterBaseRoomLevel;

    this.staminaLevel =
      staminaLevelMultiplier * (gameMonster.combatDetails.staminaLevel + levelBonus) * labyrinthScaleFactor;
    this.intelligenceLevel =
      levelMultiplier * (gameMonster.combatDetails.intelligenceLevel + levelBonus) * labyrinthScaleFactor;
    this.attackLevel = levelMultiplier * (gameMonster.combatDetails.attackLevel + levelBonus) * labyrinthScaleFactor;
    this.meleeLevel = levelMultiplier * (gameMonster.combatDetails.meleeLevel + levelBonus) * labyrinthScaleFactor;
    this.defenseLevel =
      defLevelMultiplier * (gameMonster.combatDetails.defenseLevel + levelBonus) * labyrinthScaleFactor;
    this.rangedLevel = levelMultiplier * (gameMonster.combatDetails.rangedLevel + levelBonus) * labyrinthScaleFactor;
    this.magicLevel = levelMultiplier * (gameMonster.combatDetails.magicLevel + levelBonus) * labyrinthScaleFactor;

    let expMultiplier = 1.0 + 0.6 * this.difficultyTier + 0.15 * this.difficultyTier * (this.difficultyTier - 1);
    let expBonus = 5.0 * this.difficultyTier;

    this.experience = expMultiplier * (gameMonster.experience + expBonus);

    this.combatDetails.combatStats.combatStyleHrid = gameMonster.combatDetails.combatStats.combatStyleHrids[0];

    Object.assign(this.combatDetails.combatStats, gameMonster.combatDetails.combatStats);

    this.combatDetails.combatStats.armor *= labyrinthScaleFactor;
    this.combatDetails.combatStats.waterResistance *= labyrinthScaleFactor;
    this.combatDetails.combatStats.natureResistance *= labyrinthScaleFactor;
    this.combatDetails.combatStats.fireResistance *= labyrinthScaleFactor;

    for (const stat of OPTIONAL_COMBAT_STATS) {
      if (gameMonster.combatDetails.combatStats[stat] == null) {
        this.combatDetails.combatStats[stat] = 0;
      }
    }

    if (this.combatDetails.combatStats.attackInterval == 0) {
      this.combatDetails.combatStats.attackInterval = gameMonster.combatDetails.attackInterval;
    }

    this.refreshBaseCombatStats();
    super.updateCombatDetails(FRESH_COMBAT_STATS);
  }
}

export default Monster;
