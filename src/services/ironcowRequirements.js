import { LEVEL_KEYS } from '../shared/gameDataIndex.js';

export function ironcowSkillLevels(source) {
  if (source?.skillLevels) return { ...source.skillLevels };
  const levels = Object.fromEntries(
    Object.entries(source?.skilling?.skills || {}).map(([hrid, skill]) => [hrid.split('/').at(-1), skill.level]),
  );
  if (levels.power != null && levels.melee == null) levels.melee = levels.power;
  return levels;
}

// Combat levels can change during a route. Keep the imported total as the base
// and count only changes to combat skills represented in that snapshot.
function requirementLevel(player, skill, imported) {
  if (LEVEL_KEYS.includes(skill)) return player.levels[skill];
  if (skill !== 'total_level') return imported[skill];
  const combatTotal = LEVEL_KEYS.reduce((sum, key) => sum + (player.levels[key] || 0), 0);
  if (imported.total_level == null)
    return (
      combatTotal +
      Object.entries(imported).reduce(
        (sum, [key, level]) => sum + (LEVEL_KEYS.includes(key) || key === 'power' ? 0 : level),
        0,
      )
    );
  return LEVEL_KEYS.reduce(
    (total, key) => total + (imported[key] == null ? 0 : player.levels[key] - imported[key]),
    imported.total_level,
  );
}

export function unmetIroncowRequirements(player, detail, profile) {
  return (detail?.levelRequirements || []).filter(
    ({ skillHrid, level }) =>
      !(requirementLevel(player, skillHrid.split('/').at(-1), profile?.skillLevels || {}) >= level),
  );
}
