import itemDetailMap from '../combatsimulator/data/itemDetailMap.json';
import { initialStock } from './ironcowSupply.js';
import { unmetIroncowRequirements } from './ironcowRequirements.js';
import { abilityOptions, specialAbilityOptions, drinkOptions, itemDetailIndex } from '../shared/gameDataIndex.js';
import {
  getFoodOptimizerCatalogHrids,
  getFoodOptimizerFamilyKey,
  buildFoodThresholds,
  buildFoodTrigger,
  getFoodRestore,
} from './foodOptimizerDomain.js';
import { generateAbilityCandidates, isAbilitySlotActive } from './triggerOptimizerCandidates.js';
import { applyCandidateToTriggerMap, resolveOptimizerResources } from './triggerOptimizerSimulation.js';
import { getDefaultTriggerDtosForHrid } from './triggerMapper.js';

export const ironcowPools = {
  abilities: [...specialAbilityOptions, ...abilityOptions].map((a) => a.hrid),
  food: getFoodOptimizerCatalogHrids(),
  drinks: drinkOptions.filter((item) => item.combatUsable !== false).map((item) => item.hrid),
};
const special = new Set(specialAbilityOptions.map((a) => a.hrid));

export function createIroncowProfile(inventory = null) {
  return {
    inventory,
    personal: false,
    useTea: false,
    temporary: false,
    autoSupply: false,
    removeSupply: false,
    forbidden: [],
    batch: false,
    supplies: [],
    loadouts: [],
    gear: [],
    required: [],
    slots: { abilities: [0, 1, 2, 3, 4], food: [0, 1, 2], drinks: [0, 1, 2] },
    pools: { abilities: [], food: [], drinks: [] },
    triggers: { abilities: false, food: false, drinks: false },
  };
}

export function knownAbilities(player) {
  const levels = { ...player.abilityLevels };
  for (const { abilityHrid, level } of player.abilities) {
    if (abilityHrid) levels[abilityHrid] = Math.max(levels[abilityHrid] || 0, level);
  }
  return levels;
}

function slotKey(entry) {
  return entry?.abilityHrid ?? entry;
}

function valid(player, profile) {
  const weapon = itemDetailIndex[player.equipment.weapon?.itemHrid];
  if (weapon?.equipmentType === '/equipment_types/two_hand' && player.equipment.off_hand?.itemHrid) return false;
  if (!profile.required.every((key) => player.abilities.some((a) => a.abilityHrid === key))) return false;
  for (const kind of Object.keys(ironcowPools)) {
    const seen = new Set();
    for (const [slot, entry] of player[kind].entries()) {
      const key = slotKey(entry);
      if (!key) continue;
      if (!ironcowPools[kind].includes(key)) return false;
      if (kind === 'abilities' && special.has(key) !== (slot === 0)) return false;
      const family =
        kind === 'food'
          ? getFoodOptimizerFamilyKey(key)
          : kind === 'drinks'
            ? key.replace(/^\/items\/(ultra_|super_)/, '/items/')
            : key;
      if (seen.has(family)) return false;
      seen.add(family);
    }
  }
  return true;
}

export function canWearIroncowItem(player, key, profile) {
  if (!key) return true;
  const gear = itemDetailMap[key]?.equipmentDetail;
  return Boolean(gear) && !unmetIroncowRequirements(player, gear, profile).length;
}

// Snapshots do not carry learned levels. Never invent a learned skill from a loadout.
export function loadoutVariants(player, profile) {
  const levels = knownAbilities(player);
  const variants = [player];
  for (const kit of player.loadouts.filter((k) => profile.loadouts.includes(k.id))) {
    const next = { ...player, equipment: { ...player.equipment }, triggerMap: { ...player.triggerMap } };
    for (const slot of profile.gear) {
      if (slot === 'talismans') next.talismans = kit.talismans;
      else if (kit.equipment[slot]) next.equipment[slot] = kit.equipment[slot];
    }
    let usable = profile.gear.every(
      (slot) =>
        slot === 'talismans' ||
        next.equipment[slot]?.itemHrid === player.equipment[slot]?.itemHrid ||
        canWearIroncowItem(player, next.equipment[slot]?.itemHrid, profile),
    );
    const pouch = itemDetailMap[next.equipment.pouch?.itemHrid]?.equipmentDetail?.combatStats;
    const slots = { food: 1 + (pouch?.foodSlots || 0), drinks: 1 + (pouch?.drinkSlots || 0) };
    for (const kind of Object.keys(ironcowPools)) {
      next[kind] = [...player[kind]];
      for (const slot of profile.slots[kind]) {
        if (kind !== 'abilities' && slot >= slots[kind]) continue;
        const key = slotKey(kit[kind][slot]);
        if (key && kind === 'abilities' && !levels[key]) usable = false;
        if (
          key &&
          key !== slotKey(player[kind][slot]) &&
          profile.pools[kind].length &&
          !profile.pools[kind].includes(key)
        )
          usable = false;
        next[kind][slot] = kind === 'abilities' ? { abilityHrid: key, level: levels[key] || 1 } : key;
        if (key && profile.triggers[kind]) {
          if (kit.triggerMap[key]) next.triggerMap[key] = kit.triggerMap[key];
          else delete next.triggerMap[key];
        }
      }
    }
    if (usable && valid(next, profile)) {
      const available = next.abilities.every(
        (entry, i) =>
          !entry.abilityHrid || entry.abilityHrid === player.abilities[i].abilityHrid || isAbilitySlotActive(next, i),
      );
      if (available && ironcowChanges([player], [next]).length) variants.push(next);
    }
  }
  return variants;
}

export function ironcowAxes(profile) {
  const axes = [];
  for (const kind of Object.keys(ironcowPools)) {
    for (const slot of profile.slots[kind]) {
      if (profile.pools[kind].length || (kind !== 'abilities' && (profile.autoSupply || profile.removeSupply)))
        axes.push({ kind, slot });
      if (profile.triggers[kind]) axes.push({ kind, slot, trigger: true });
    }
  }
  return axes;
}

export function slotVariants(player, profile, { kind, slot, trigger }, payload) {
  const mapped = payload.players.find((p) => p.hrid === 'player' + player.id);
  const stats = mapped.combatDetails.combatStats;
  if ((kind === 'food' && slot >= stats.foodSlots) || (kind === 'drinks' && slot >= stats.drinkSlots)) return [];
  const key = slotKey(player[kind][slot]);
  const variants = [];
  if (!trigger) {
    const levels = knownAbilities(player);
    const choices = new Set(profile.pools[kind]);
    if (kind !== 'abilities') {
      if (profile.removeSupply && key) choices.add('');
      if (profile.autoSupply && key && !profile.pools[kind].length) {
        const stock = initialStock(profile);
        const family =
          kind === 'food' ? getFoodOptimizerFamilyKey : (hrid) => hrid.replace(/^\/items\/(ultra_|super_)/, '/items/');
        const alternatives = ironcowPools[kind].filter(
          (hrid) => hrid !== key && family(hrid) === family(key) && !profile.forbidden.includes(hrid),
        );
        alternatives.sort(
          (a, b) =>
            (stock[b] || 0) - (stock[a] || 0) ||
            Math.abs(itemDetailIndex[a].itemLevel - itemDetailIndex[key].itemLevel) -
              Math.abs(itemDetailIndex[b].itemLevel - itemDetailIndex[key].itemLevel),
        );
        for (const option of alternatives.slice(0, 3)) choices.add(option);
      }
    }
    for (const replacement of choices) {
      if (replacement === key || (kind === 'abilities' && !levels[replacement])) continue;
      const next = { ...player, [kind]: [...player[kind]] };
      next[kind][slot] = kind === 'abilities' ? { abilityHrid: replacement, level: levels[replacement] } : replacement;
      if (kind === 'abilities' && !isAbilitySlotActive(next, slot)) continue;
      if (valid(next, profile)) variants.push(next);
    }
    return variants;
  }
  if (!key) return [];
  const resources = resolveOptimizerResources(payload, player.id) || {
    maxHp: mapped.combatDetails.maxHitpoints,
    maxMp: mapped.combatDetails.maxManapoints,
  };
  let alternatives;
  if (kind === 'abilities') {
    alternatives = generateAbilityCandidates(player, slot, { resources, candidateLimit: 8 }).map((c) => c.triggers);
  } else if (kind === 'food') {
    const resource = getFoodRestore(key).mp > 0 ? 'mp' : 'hp';
    alternatives = [
      null,
      ...buildFoodThresholds({ ...resources, foodHrid: key, thresholdStepPercent: 25 }).map((threshold) =>
        buildFoodTrigger({ kind: resource, threshold }),
      ),
    ];
  } else {
    // Only refresh an expired buff, optionally waiting for a minimum number of enemies.
    const defaults = getDefaultTriggerDtosForHrid(key);
    alternatives = [
      null,
      ...[2, 3].map((value) => [
        ...defaults,
        {
          dependencyHrid: '/combat_trigger_dependencies/all_enemies',
          conditionHrid: '/combat_trigger_conditions/number_of_active_units',
          comparatorHrid: '/combat_trigger_comparators/greater_than_equal',
          value,
        },
      ]),
    ];
  }
  for (const triggers of alternatives) {
    const triggerMap = applyCandidateToTriggerMap({ ...player.triggerMap }, { abilityHrid: key, triggers });
    if (JSON.stringify(triggerMap[key]) !== JSON.stringify(player.triggerMap[key]))
      variants.push({ ...player, triggerMap });
  }
  return variants;
}

export function ironcowChanges(before, after) {
  const changes = [];
  for (const player of after) {
    const old = before.find((p) => p.id === player.id);
    const note = (kind, slot, from, to, key = '') => {
      if (JSON.stringify(from) !== JSON.stringify(to)) changes.push({ id: player.id, kind, slot, from, to, key });
    };
    for (const slot of Object.keys(player.equipment)) note('gear', slot, old.equipment[slot], player.equipment[slot]);
    note('talismans', '', old.talismans, player.talismans);
    for (const kind of Object.keys(ironcowPools)) {
      player[kind].forEach((entry, i) => {
        const key = slotKey(entry);
        note(kind, i, old[kind][i], entry);
        if (key) note('trigger', i, old.triggerMap[key], player.triggerMap[key], key);
      });
    }
  }
  return changes;
}
