import { itemDetailIndex, enhancementData } from './gameDataIndex.js';
import { resolveTalismans, SKILLING_TALISMAN } from './talismans.js';

export function getTalismanBelt(belt) {
  const item = itemDetailIndex[belt?.itemHrid];
  const level = Math.min(20, Math.max(0, Math.trunc(Number(belt?.enhancementLevel) || 0)));
  const multiplier = enhancementData.totalBonusMultipliers[level] || 0;
  return {
    talismanSlots: item?.talismanSlots || 0,
    talismanPower: (item?.talismanPower || 0) + multiplier * (item?.talismanPowerPerLevel || 0),
  };
}

export function skillingTalismanStats(talismans, belt) {
  return resolveTalismans(talismans, getTalismanBelt(belt), SKILLING_TALISMAN);
}
