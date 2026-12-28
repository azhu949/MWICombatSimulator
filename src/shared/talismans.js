import details from '../combatsimulator/data/talismanModifierDetailMap.json';
import info from '../combatsimulator/data/talismanInfo.json';

export const COMBAT_TALISMAN = '/talisman_types/combat';
export const SKILLING_TALISMAN = '/talisman_types/skilling';
export const { maxGrade, maxModifierCount, maxSlotCount } = info;
export const talismanModifiers = Object.values(details).sort((a, b) => a.sortIndex - b.sortIndex);
export const isSpecialModifier = (detail) => detail.groupHrid === '/talisman_modifier_groups/special';
export const statKey = (key) => key[0].toLowerCase() + key.slice(1);

function values(input) {
  return input && typeof input === 'object' ? Object.values(input) : [];
}

// Slot numbers in characterTalismans, slottedTalismans and talismanIdMap are one-based.
// Preserve gaps and inactive slots, never infer an equipped slot from bag order.
export function normalizeTalismans(raw) {
  const slots = new Map();
  const ids = new Set();
  for (const entry of values(raw)) {
    const slotIndex = Number(entry?.slotIndex);
    if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > maxSlotCount || slots.has(slotIndex)) continue;
    const id = String(entry?.id || '');
    if (id && ids.has(id)) continue;
    let type = entry.talismanTypeHrid;
    const modifiers = [];
    const seen = new Set();
    for (const line of values(entry.modifiers)) {
      const hrid = String(line?.hrid || '');
      const grade = Number(line?.grade);
      if (!Object.hasOwn(details, hrid) || seen.has(hrid) || !Number.isInteger(grade) || grade < 1 || grade > maxGrade)
        continue;
      const detail = details[hrid];
      type ||= detail.talismanTypeHrid;
      if (type !== detail.talismanTypeHrid) continue;
      seen.add(hrid);
      modifiers.push({ hrid, grade });
      if (modifiers.length === maxModifierCount) break;
    }
    if (!modifiers.length) continue;
    if (id) ids.add(id);
    slots.set(slotIndex, { slotIndex, talismanTypeHrid: type, modifiers });
  }
  return [...slots.values()].sort((a, b) => a.slotIndex - b.slotIndex);
}

export function getTalismanChange(baseline, candidate) {
  const beforeTalismans = normalizeTalismans(baseline?.talismans);
  const afterTalismans = normalizeTalismans(candidate?.talismans);
  if (JSON.stringify(beforeTalismans) === JSON.stringify(afterTalismans)) return null;
  return { kind: 'talismans', beforeTalismans, afterTalismans };
}

export function formatTalismans(stones, getName = (detail) => detail.name) {
  return (
    normalizeTalismans(stones)
      .map(
        ({ slotIndex, modifiers }) =>
          `#${slotIndex} ${modifiers.map(({ hrid, grade }) => `${getName(details[hrid])} G${grade}`).join(', ')}`,
      )
      .join(' / ') || '-'
  );
}

export function readSlottedTalismans(snapshot, owner = snapshot) {
  if (snapshot?.slottedTalismans != null) return normalizeTalismans(snapshot.slottedTalismans);
  if (snapshot?.talismanIdMap) {
    const byId = new Map(values(owner?.characterTalismans).map((stone) => [String(stone?.id), stone]));
    const selected = [];
    for (let slotIndex = 1; slotIndex <= maxSlotCount; slotIndex++) {
      const id = snapshot.talismanIdMap[slotIndex];
      const stone = id && byId.get(String(id));
      if (stone) selected.push({ ...stone, slotIndex });
    }
    return normalizeTalismans(selected);
  }
  return normalizeTalismans(snapshot?.characterTalismans ?? snapshot?.talismans);
}

// Only committed modifiers count. The grade table already encodes signs and percentage units.
export function resolveTalismans(raw, belt, type) {
  const grades = new Map();
  for (const stone of normalizeTalismans(raw)) {
    if (!(stone.slotIndex <= belt?.talismanSlots) || stone.talismanTypeHrid !== type) continue;
    for (const { hrid, grade } of stone.modifiers) {
      const detail = details[hrid];
      const base = detail.gradeValues[grade - 1];
      const previous = grades.get(hrid) ?? 0;
      grades.set(hrid, isSpecialModifier(detail) ? Math.max(previous, base) : previous + base);
    }
  }
  const stats = {};
  const power = 1 + (belt?.talismanPower || 0);
  for (const [hrid, value] of grades) {
    for (const key of details[hrid].keys) {
      const name = statKey(key);
      stats[name] = (stats[name] || 0) + value * power;
    }
  }
  return stats;
}
