import actionDetailMap from '../combatsimulator/data/actionDetailMap.json';
import { skillingData } from '../shared/gameDataIndex.js';
import { buffExpirationAt, equippedSkillingBonuses, skillingActionRates } from './skillingPlanner.js';
import { buildIroncowItemProductionIndex } from './ironcowProductionCost.js';
import { ironcowGrowthItems, ironcowSupplyItems } from './ironcowSupply.js';
import { ironcowSkillLevels } from './ironcowRequirements.js';

function productionSkilling(source, profile) {
  if (source?.skilling) return source.skilling;
  const skillLevels = profile.skillLevels ?? ironcowSkillLevels(source);
  return {
    skills: Object.fromEntries(Object.entries(skillLevels).map(([key, level]) => [`/skills/${key}`, { level }])),
    equipment: [],
    talismans: [],
    buffsBySource: {},
    drinkSlotsByActionType: {},
  };
}

// Build once per selected character and run. The shared base recipe cache must
// never contain another player's speed, level, equipment, or adjusted output.
export function personalProductionIndex(skilling, options = {}, now = Date.now()) {
  const index = buildIroncowItemProductionIndex();
  const bonusesByType = new Map();
  const buffsBySource = {};
  const drinkEffects = new Set(skillingData.drinks.flatMap((d) => d.buffs.map((b) => b.uniqueHrid)));
  let expires = Infinity;
  for (const [source, map] of Object.entries(skilling.buffsBySource || {})) {
    buffsBySource[source] = {};
    for (const [type, buffs] of Object.entries(map)) {
      buffsBySource[source][type] = buffs.filter((b) => {
        if (source === 'personal' && (drinkEffects.has(b.uniqueHrid) || !b.duration)) return false;
        if (!b.duration) return true;
        const end = buffExpirationAt(b);
        if (!options.temporary || !(end > now) || Date.parse(b.startTime) > now) return false;
        expires = Math.min(expires, end);
        return true;
      });
    }
  }
  const profile = { ...skilling, buffsBySource };
  for (const item of options.growth ? ironcowGrowthItems() : ironcowSupplyItems()) {
    const recipes = index.recipesByItem.get(item) || [];
    for (const recipe of recipes) {
      const action = actionDetailMap[recipe.actionHrid];
      const skill = action?.levelRequirement?.skillHrid;
      const level = skilling.skills[skill]?.level;
      if (!level) {
        if (options.growth) recipe.locked = true;
        continue;
      }
      if (!bonusesByType.has(action.type)) {
        bonusesByType.set(action.type, equippedSkillingBonuses(profile, action.type, skill, options.useTea, now));
      }
      const bonuses = bonusesByType.get(action.type);
      const rates = skillingActionRates(
        { levelRequirement: action.levelRequirement, baseTimeSeconds: recipe.baseSeconds },
        level,
        bonuses,
        bonuses.abundance,
      );
      recipe.personal = true;
      recipe.teas = bonuses.teas;
      recipe.locked = !rates.unlocked || rates.actionsPerHour <= 0 || rates.outputMultiplier <= 0;
      if (recipe.locked) continue;
      recipe.baseSeconds = 3600 / rates.actionsPerHour;
      recipe.outputCount *= rates.outputMultiplier;
      recipe.inputItems = recipe.inputItems.map((entry) =>
        entry.itemHrid === recipe.upgradeItemHrid ? entry : { ...entry, count: entry.count * rates.artisanMultiplier },
      );
    }
  }
  // Tea and its inputs are prepared without renewing any tea. A temporary boost
  // is used only if the complete preparation fits before its first expiry.
  if (options.useTea) index.withoutTea = personalProductionIndex(skilling, { ...options, useTea: false }, now);
  if (Number.isFinite(expires)) {
    index.windowSeconds = (expires - now) / 1000;
    index.lasting = personalProductionIndex(skilling, { ...options, temporary: false }, now);
  }
  return index;
}

export function withPersonalProduction(config, sources, now = Date.now()) {
  const profiles = { ...config.profiles };
  for (const [id, profile] of Object.entries(profiles)) {
    if (profile.growth || (profile.personal && sources[id]?.skilling))
      profiles[id] = {
        ...profile,
        skillLevels: profile.skillLevels ?? ironcowSkillLevels(sources[id]),
        productionIndex: personalProductionIndex(productionSkilling(sources[id], profile), profile, now),
      };
  }
  return { ...config, profiles };
}
