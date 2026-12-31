class CombatUtilities {
  static getTarget(enemies) {
    if (!enemies) {
      return null;
    }
    let target = enemies.find((enemy) => enemy.combatDetails.currentHitpoints > 0);

    return target ?? null;
  }

  static randomInt(min, max) {
    if (max < min) {
      let temp = min;
      min = max;
      max = temp;
    }

    let minCeil = Math.ceil(min);
    let maxFloor = Math.floor(max);

    if (Math.floor(min) == maxFloor) {
      return Math.floor((min + max) / 2 + Math.random());
    }

    let minTail = -1 * (min - minCeil);
    let maxTail = max - maxFloor;

    let balancedWeight = 2 * minTail + (maxFloor - minCeil);
    let balancedAverage = (maxFloor + minCeil) / 2;
    let average = (max + min) / 2;
    let extraTailWeight = (balancedWeight * (average - balancedAverage)) / (maxFloor + 1 - average);
    let extraTailChance = Math.abs(extraTailWeight / (extraTailWeight + balancedWeight));

    if (Math.random() < extraTailChance) {
      if (maxTail > minTail) {
        return Math.floor(maxFloor + 1);
      } else {
        return Math.floor(minCeil - 1);
      }
    }

    if (maxTail > minTail) {
      return Math.floor(min + Math.random() * (maxFloor + minTail - min + 1));
    } else {
      return Math.floor(minCeil - maxTail + Math.random() * (max - (minCeil - maxTail) + 1));
    }
  }

  static getFinisherMultiplier(source, target) {
    return target.combatDetails.currentHitpoints < target.combatDetails.maxHitpoints * 0.5
      ? 1 + (source.combatDetails.combatStats.finisher ?? 0)
      : 1;
  }

  static getSmiteMultiplier(source, target) {
    const power = source.combatDetails.combatStats.smite || 0;
    return power ? 1 + power * Math.min(1, Math.max(0, target.combatDetails.maxHitpoints / 10000)) : 1;
  }

  // 与 Rust 引擎一致，先缩小随机区间，避免把低伤害集中到下限。
  static getDamageRollMinimum(min, max, abilityEffect, consistency) {
    if (abilityEffect?.combatStyleHrid === '/combat_styles/dragonbreath') return Math.max(min, max * 0.5);
    if (!abilityEffect && consistency > 0) return Math.max(min, max * consistency);
    return min;
  }

  static getDamageTakenRatio(resistance, penetration) {
    const effective = resistance > 0 ? resistance / (1 + penetration) : resistance;
    return effective < 0 ? (100 - effective) / 100 : 100 / (100 + effective);
  }

  static applyDamage(source, target, damage) {
    const hp = target.combatDetails.currentHitpoints;
    const power = source.combatDetails.combatStats.overkill;
    if (power > 0 && hp > 0 && damage > hp) {
      source.storedOverkill = (source.storedOverkill || 0) + Math.floor((damage - hp) * power);
    }
    const applied = Math.min(damage, hp);
    target.combatDetails.currentHitpoints -= applied;
    return applied;
  }

  static rollCriticalDamage(max, stats) {
    const damage = max * (1 + stats.criticalDamage);
    return CombatUtilities.randomInt(damage, damage);
  }

  static processAttack(source, target, abilityEffect = null) {
    let combatStyle = abilityEffect ? abilityEffect.combatStyleHrid : source.combatDetails.combatStats.combatStyleHrid;
    let damageType = abilityEffect ? abilityEffect.damageType : source.combatDetails.combatStats.damageType;

    let sourceAccuracyRating = 1;
    let sourceAutoAttackMaxDamage = 1;
    let targetEvasionRating = 1;

    switch (combatStyle) {
      case '/combat_styles/stab':
        sourceAccuracyRating = source.combatDetails.stabAccuracyRating;
        sourceAutoAttackMaxDamage = source.combatDetails.stabMaxDamage;
        targetEvasionRating = target.combatDetails.stabEvasionRating;
        break;
      case '/combat_styles/slash':
        sourceAccuracyRating = source.combatDetails.slashAccuracyRating;
        sourceAutoAttackMaxDamage = source.combatDetails.slashMaxDamage;
        targetEvasionRating = target.combatDetails.slashEvasionRating;
        break;
      case '/combat_styles/smash':
        sourceAccuracyRating = source.combatDetails.smashAccuracyRating;
        sourceAutoAttackMaxDamage = source.combatDetails.smashMaxDamage;
        targetEvasionRating = target.combatDetails.smashEvasionRating;
        break;
      case '/combat_styles/ranged':
        sourceAccuracyRating = source.combatDetails.rangedAccuracyRating;
        sourceAutoAttackMaxDamage = source.combatDetails.rangedMaxDamage;
        targetEvasionRating = target.combatDetails.rangedEvasionRating;
        break;
      case '/combat_styles/magic':
        sourceAccuracyRating = source.combatDetails.magicAccuracyRating;
        sourceAutoAttackMaxDamage = source.combatDetails.magicMaxDamage;
        targetEvasionRating = target.combatDetails.magicEvasionRating;
        break;
      case '/combat_styles/dragonbreath':
        // 2026-12-24 更新：龙息命中与伤害取施法者攻击等级，闪避取目标防御等级。
        sourceAccuracyRating = source.combatDetails.dragonbreathAccuracyRating;
        sourceAutoAttackMaxDamage = source.combatDetails.dragonbreathMaxDamage;
        targetEvasionRating = target.combatDetails.dragonbreathEvasionRating;
        break;
      default:
        throw new Error('Unknown combat style: ' + combatStyle);
    }

    let sourceDamageMultiplier = 1;
    let sourceResistance = 0;
    let sourcePenetration = 0;
    let targetResistance = 0;
    let targetThornPower = 0;
    let targetPenetration = 0;
    let thornType;

    switch (damageType) {
      case '/damage_types/physical':
        sourceDamageMultiplier = 1 + source.combatDetails.combatStats.physicalAmplify;
        sourceResistance = source.combatDetails.totalArmor;
        sourcePenetration = source.combatDetails.combatStats.armorPenetration;
        targetResistance = target.combatDetails.totalArmor;
        targetThornPower = target.combatDetails.combatStats.physicalThorns;
        targetPenetration = target.combatDetails.combatStats.armorPenetration;
        thornType = 'physicalThorns';
        break;
      case '/damage_types/water':
        sourceDamageMultiplier = 1 + source.combatDetails.combatStats.waterAmplify;
        sourceResistance = source.combatDetails.totalWaterResistance;
        sourcePenetration = source.combatDetails.combatStats.waterPenetration;
        targetResistance = target.combatDetails.totalWaterResistance;
        targetThornPower = target.combatDetails.combatStats.elementalThorns;
        targetPenetration = target.combatDetails.combatStats.waterPenetration;
        thornType = 'elementalThorns';
        break;
      case '/damage_types/nature':
        sourceDamageMultiplier = 1 + source.combatDetails.combatStats.natureAmplify;
        sourceResistance = source.combatDetails.totalNatureResistance;
        sourcePenetration = source.combatDetails.combatStats.naturePenetration;
        targetResistance = target.combatDetails.totalNatureResistance;
        targetThornPower = target.combatDetails.combatStats.elementalThorns;
        targetPenetration = target.combatDetails.combatStats.naturePenetration;
        thornType = 'elementalThorns';
        break;
      case '/damage_types/fire':
        sourceDamageMultiplier = 1 + source.combatDetails.combatStats.fireAmplify;
        sourceResistance = source.combatDetails.totalFireResistance;
        sourcePenetration = source.combatDetails.combatStats.firePenetration;
        targetResistance = target.combatDetails.totalFireResistance;
        targetThornPower = target.combatDetails.combatStats.elementalThorns;
        targetPenetration = target.combatDetails.combatStats.firePenetration;
        thornType = 'elementalThorns';
        break;
      case '/damage_types/dragonbreath':
        // 2026-12-24 更新：龙息伤害按综合抗性减免，另受龙息抗性减免；无增幅、无穿透、不触发反伤。
        sourceDamageMultiplier = 1;
        sourceResistance = source.combatDetails.totalOverallResistance;
        sourcePenetration = 0;
        targetResistance = target.combatDetails.totalOverallResistance + target.combatDetails.dragonbreathResistance;
        targetThornPower = 0;
        targetPenetration = 0;
        thornType = 'elementalThorns';
        break;
      default:
        throw new Error('Unknown damage type: ' + damageType);
    }

    sourceDamageMultiplier *=
      CombatUtilities.getFinisherMultiplier(source, target) * CombatUtilities.getSmiteMultiplier(source, target);
    let hitChance = 1;
    let critChance = 0;
    let isCrit = false;
    let bonusCritChance = source.combatDetails.combatStats.criticalRate;
    let bonusCritDamage = source.combatDetails.combatStats.criticalDamage;

    if (abilityEffect) {
      sourceAccuracyRating *= 1 + abilityEffect.bonusAccuracyRatio;
    }

    if (source.isWeakened) {
      sourceAccuracyRating = sourceAccuracyRating - source.weakenPercentage * sourceAccuracyRating;
    }

    hitChance =
      Math.pow(sourceAccuracyRating, 1.4) / (Math.pow(sourceAccuracyRating, 1.4) + Math.pow(targetEvasionRating, 1.4));

    if (combatStyle == '/combat_styles/ranged') {
      critChance = 0.3 * hitChance;
    }

    critChance = critChance + bonusCritChance;

    let baseDamageFlat = abilityEffect ? abilityEffect.damageFlat : 0;
    let baseDamageRatio = abilityEffect ? abilityEffect.damageRatio : 1;

    let armorDamageRatioFlat = abilityEffect ? abilityEffect.armorDamageRatio * source.combatDetails.totalArmor : 0;
    // 2026-12-24 更新：基于综合抗性的额外伤害（盾击），与 Rust 引擎口径一致。
    let overallResistanceDamageRatioFlat = abilityEffect
      ? (abilityEffect.overallResistanceDamageRatio ?? 0) * source.combatDetails.totalOverallResistance
      : 0;

    let sourceMinDamage =
      sourceDamageMultiplier * (1 + baseDamageFlat + armorDamageRatioFlat + overallResistanceDamageRatioFlat);
    let sourceMaxDamage =
      sourceDamageMultiplier *
      (baseDamageRatio * sourceAutoAttackMaxDamage +
        baseDamageFlat +
        armorDamageRatioFlat +
        overallResistanceDamageRatioFlat);

    const stats = source.combatDetails.combatStats;
    sourceMinDamage = CombatUtilities.getDamageRollMinimum(
      sourceMinDamage,
      sourceMaxDamage,
      abilityEffect,
      stats.consistency,
    );
    if (Math.random() < critChance) {
      sourcePenetration += stats.shatter || 0;
      sourceMaxDamage = sourceMaxDamage * (1 + bonusCritDamage);
      sourceMinDamage = sourceMaxDamage;
      isCrit = true;
    }

    let damageRoll = CombatUtilities.randomInt(sourceMinDamage, sourceMaxDamage);
    damageRoll *= 1 + source.combatDetails.combatStats.taskDamage;
    damageRoll *= 1 + target.combatDetails.combatStats.damageTaken;
    if (!abilityEffect) {
      damageRoll += damageRoll * source.combatDetails.combatStats.autoAttackDamage;
    } else {
      damageRoll *= 1 + source.combatDetails.combatStats.abilityDamage;
    }

    let damageDone = 0;
    let thornDamageDone = 0;

    let didHit = false;
    if (Math.random() < hitChance) {
      didHit = true;
      const targetDamageTakenRatio = CombatUtilities.getDamageTakenRatio(
        targetResistance,
        Math.max(0, sourcePenetration || 0),
      );
      let mitigatedDamage = Math.ceil(targetDamageTakenRatio * damageRoll);
      if (stats.overkill > 0 && !abilityEffect?.secondaryTarget) {
        mitigatedDamage += source.storedOverkill || 0;
        source.storedOverkill = 0;
      }
      damageDone = CombatUtilities.applyDamage(source, target, mitigatedDamage);
    }

    if (targetThornPower > 0.0 && targetResistance > -99.0) {
      let targetTaskDamageMultiplier = 1.0 + target.combatDetails.combatStats.taskDamage;
      let sourceDamageTakenMultiplier = 1.0 + source.combatDetails.combatStats.damageTaken;
      const targetDamageMultiplier =
        targetTaskDamageMultiplier * sourceDamageTakenMultiplier * CombatUtilities.getSmiteMultiplier(target, source);

      // 2026-12-24 更新：荆棘伤害受持有者对应伤害类型的增幅加成，且可以暴击。
      let thornAmplify = 0;
      switch (damageType) {
        case '/damage_types/physical':
          thornAmplify = target.combatDetails.combatStats.physicalAmplify;
          break;
        case '/damage_types/water':
          thornAmplify = target.combatDetails.combatStats.waterAmplify;
          break;
        case '/damage_types/nature':
          thornAmplify = target.combatDetails.combatStats.natureAmplify;
          break;
        case '/damage_types/fire':
          thornAmplify = target.combatDetails.combatStats.fireAmplify;
          break;
        default:
          thornAmplify = 0;
          break;
      }
      const thornsMaxDamage =
        targetDamageMultiplier *
        target.combatDetails.defensiveMaxDamage *
        (1.0 + targetResistance / 100.0) *
        targetThornPower *
        (1.0 + thornAmplify);
      const thornCrit = Math.random() < target.combatDetails.combatStats.criticalRate;
      const thornsDamageRoll = thornCrit
        ? CombatUtilities.rollCriticalDamage(thornsMaxDamage, target.combatDetails.combatStats)
        : CombatUtilities.randomInt(1, thornsMaxDamage);
      const penetration = targetPenetration + (thornCrit ? target.combatDetails.combatStats.shatter || 0 : 0);
      const mitigatedThornsDamage = Math.ceil(
        CombatUtilities.getDamageTakenRatio(sourceResistance, penetration) * thornsDamageRoll,
      );
      thornDamageDone = CombatUtilities.applyDamage(target, source, mitigatedThornsDamage);
    }

    let retaliationDamageDone = 0;
    if (target.combatDetails.combatStats.retaliation > 0) {
      let retaliationHitChance =
        Math.pow(target.combatDetails.smashAccuracyRating, 1.4) /
        (Math.pow(target.combatDetails.smashAccuracyRating, 1.4) +
          Math.pow(source.combatDetails.smashEvasionRating, 1.4));

      if (retaliationHitChance > Math.random()) {
        let targetTaskDamageMultiplier = 1.0 + target.combatDetails.combatStats.taskDamage;
        let sourceDamageTakenMultiplier = 1.0 + source.combatDetails.combatStats.damageTaken;
        // 2026-12-24 更新：反伤（钝击 = 物理伤害）受持有者物理增幅加成，且可以暴击。
        let retaliationDamageMultiplier =
          targetTaskDamageMultiplier *
          sourceDamageTakenMultiplier *
          CombatUtilities.getSmiteMultiplier(target, source) *
          (1 + target.combatDetails.combatStats.physicalAmplify);

        let premitigatedDamage = damageRoll;
        premitigatedDamage = Math.min(premitigatedDamage, target.combatDetails.defensiveMaxDamage * 5);

        let retaliationMinDamage =
          retaliationDamageMultiplier * target.combatDetails.combatStats.retaliation * premitigatedDamage;
        let retaliationMaxDamage =
          retaliationDamageMultiplier *
          target.combatDetails.combatStats.retaliation *
          (target.combatDetails.defensiveMaxDamage + premitigatedDamage);

        // 与 Rust 保持一致，保留未暴击时的随机数顺序。
        let retaliationDamageRoll = CombatUtilities.randomInt(retaliationMinDamage, retaliationMaxDamage);
        let penetration = target.combatDetails.combatStats.armorPenetration;
        if (Math.random() < target.combatDetails.combatStats.criticalRate) {
          penetration += target.combatDetails.combatStats.shatter || 0;
          retaliationDamageRoll = CombatUtilities.rollCriticalDamage(
            retaliationMaxDamage,
            target.combatDetails.combatStats,
          );
        }
        const sourceDamageTakenRatio = CombatUtilities.getDamageTakenRatio(
          source.combatDetails.totalArmor,
          penetration,
        );
        const mitigatedRetaliationDamage = Math.ceil(sourceDamageTakenRatio * retaliationDamageRoll);
        retaliationDamageDone = CombatUtilities.applyDamage(target, source, mitigatedRetaliationDamage);
      }
    }

    let lifeStealHeal = 0;
    if (!abilityEffect && didHit && source.combatDetails.combatStats.lifeSteal > 0) {
      lifeStealHeal = source.addHitpoints(Math.floor(source.combatDetails.combatStats.lifeSteal * damageDone));
    }

    let hpDrain = 0;
    if (abilityEffect && didHit && abilityEffect.hpDrainRatio > 0) {
      let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
      hpDrain = source.addHitpoints(Math.floor(abilityEffect.hpDrainRatio * damageDone * healingAmplify));
    }

    let manaLeechMana = 0;
    if (!abilityEffect && didHit && source.combatDetails.combatStats.manaLeech > 0) {
      manaLeechMana = source.addManapoints(Math.floor(source.combatDetails.combatStats.manaLeech * damageDone));
    }

    return {
      damageDone,
      didHit,
      thornDamageDone,
      thornType,
      retaliationDamageDone,
      lifeStealHeal,
      hpDrain,
      manaLeechMana,
      isCrit,
    };
  }

  static processHeal(source, abilityEffect, target) {
    if (abilityEffect.combatStyleHrid != '/combat_styles/magic') {
      throw new Error('Heal ability effect not supported for combat style: ' + abilityEffect.combatStyleHrid);
    }

    let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
    let magicMaxDamage = source.combatDetails.magicMaxDamage;

    let baseHealFlat = abilityEffect.damageFlat;
    let baseHealRatio = abilityEffect.damageRatio;

    let minHeal = healingAmplify * (1 + baseHealFlat);
    let maxHeal = healingAmplify * (baseHealRatio * magicMaxDamage + baseHealFlat);

    let heal = this.randomInt(minHeal, maxHeal);
    let amountHealed = target.addHitpoints(heal);

    return amountHealed;
  }

  static processRevive(source, abilityEffect, target) {
    if (abilityEffect.combatStyleHrid != '/combat_styles/magic') {
      throw new Error('Heal ability effect not supported for combat style: ' + abilityEffect.combatStyleHrid);
    }

    let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
    let magicMaxDamage = source.combatDetails.magicMaxDamage;

    let baseHealFlat = abilityEffect.damageFlat;
    let baseHealRatio = abilityEffect.damageRatio;

    let minHeal = healingAmplify * (1 + baseHealFlat);
    let maxHeal = healingAmplify * (baseHealRatio * magicMaxDamage + baseHealFlat);

    let heal = this.randomInt(minHeal, maxHeal);
    let amountHealed = target.addHitpoints(heal);
    target.combatDetails.currentManapoints = target.combatDetails.maxManapoints;
    target.clearCCs();

    // target.clearBuffs();

    return amountHealed;
  }

  static processSpendHp(source, abilityEffect) {
    let currentHp = source.combatDetails.currentHitpoints;
    let spendHpRatio = abilityEffect.spendHpRatio;

    let spentHp = Math.floor(currentHp * spendHpRatio);

    source.combatDetails.currentHitpoints -= spentHp;

    return spentHp;
  }

  static calculateTickValue(totalValue, totalTicks, currentTick) {
    let currentSum = Math.floor((currentTick * totalValue) / totalTicks);
    let previousSum = Math.floor(((currentTick - 1) * totalValue) / totalTicks);

    return currentSum - previousSum;
  }
}

export default CombatUtilities;
