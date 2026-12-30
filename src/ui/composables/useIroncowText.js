import { useI18nText } from './useI18nText.js';
import { useGameDataText } from './useGameDataText.js';
import { formatTalismans } from '../../shared/talismans.js';

export function useIroncowText() {
  const { t, language } = useI18nText();
  const names = useGameDataText();
  const l = (key) => t(`common:ironcowOptimizer.${key}`, key);
  const name = (key) => (key?.startsWith('/abilities/') ? names.getAbilityName(key) : names.getItemName(key));
  const number = (value, precision = 2) =>
    Number(value).toLocaleString(language.value, { maximumFractionDigits: precision });
  function describe(kind, value) {
    if (kind === 'talismans') return formatTalismans(value);
    if (kind === 'trigger') {
      if (!value) return l('default');
      if (!value.length) return l('always');
      return value
        .map((tr) =>
          [
            names.getOfficialGameText('combatTriggerDependencyNames', tr.dependencyHrid),
            names.getOfficialGameText('combatTriggerConditionNames', tr.conditionHrid),
            names.getOfficialGameText('combatTriggerComparatorNames', tr.comparatorHrid),
            tr.value || '',
          ].join(' '),
        )
        .join(' + ');
    }
    const key = value?.abilityHrid ?? value?.itemHrid ?? value;
    if (!key) return l('empty');
    return (
      name(key) +
      (value.level ? ' Lv.' + value.level : '') +
      (value.enhancementLevel ? ' +' + value.enhancementLevel : '')
    );
  }
  return { ...names, t, l, name, number, describe };
}
