import { formatTalismans, isSpecialModifier, SKILLING_TALISMAN, statKey } from '../shared/talismans.js';

export function talismanModifierName(detail, getOfficialGameText) {
  const resource = detail.talismanTypeHrid === SKILLING_TALISMAN ? 'noncombatStats' : 'combatStats';
  const name =
    detail.keys.length > 1
      ? getOfficialGameText('talismanModifierNames', detail.hrid, detail.name)
      : getOfficialGameText(resource, statKey(detail.keys[0]), detail.name);
  return (isSpecialModifier(detail) ? '✦ ' : '') + name;
}

export function formatTalismanChange(change, t, getOfficialGameText) {
  const name = (detail) => talismanModifierName(detail, getOfficialGameText);
  const before = formatTalismans(change.beforeTalismans, name);
  const after = formatTalismans(change.afterTalismans, name);
  return `${t('common:talismans.label', 'Talismans')}: ${before} → ${after}`;
}
