<template>
  <details v-if="capacity || stones.length" class="min-w-0 border-t border-border pt-3" data-talisman-editor>
    <summary
      class="cursor-pointer rounded text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-ring"
    >
      {{
        skilling
          ? t('common:talismans.skilling', 'Skilling talismans')
          : t('common:talismans.combat', 'Combat talismans')
      }}
      <span class="ml-2 inline-block text-xs font-normal text-muted-foreground">
        {{ summary }}
      </span>
    </summary>
    <p v-if="locked" class="mt-2 text-xs text-warning">
      {{ lockedNotice }}
    </p>
    <p v-if="capacity" class="mt-2 text-xs leading-relaxed text-muted-foreground">
      {{
        t(
          'common:talismans.help',
          'Values include belt power. Regular modifiers stack. Only the highest grade of each ✦ special modifier applies.',
        )
      }}
      {{ skilling ? t('common:talismans.scope', 'Changes here apply only to this page.') : '' }}
    </p>
    <div class="mt-3 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
      <fieldset v-for="slot in slots" :key="slot.index" class="min-w-0 space-y-2" :disabled="disabled">
        <legend class="mb-1 text-sm font-medium">{{ slot.label }}</legend>
        <template v-if="slot.other">
          <p class="text-xs text-muted-foreground">
            {{
              t('common:talismans.other', 'This slot holds the other type of talisman. Its effects do not apply here.')
            }}
          </p>
          <button type="button" class="control-input text-sm" @click="replace(slot.index, [])">
            {{ t('common:talismans.remove', 'Unequip') }}
          </button>
        </template>
        <template v-else>
          <div
            v-for="(line, i) in slot.rows"
            :key="i"
            class="grid min-w-0 grid-cols-[minmax(0,1fr)_4.5rem] gap-x-2 gap-y-1"
          >
            <SearchCombobox
              :model-value="line?.hrid || ''"
              :options="options(slot, line)"
              :disabled="disabled"
              :aria-label="lineLabel(slot, i)"
              :placeholder="t('common:talismans.pick', 'Choose modifier')"
              :open-label="t('common:vue.common.openOptions', 'Open options')"
              :empty-label="t('common:vue.common.noResults', 'No results')"
              :max-results="60"
              @update:model-value="change(slot, i, $event, line?.grade || 1)"
            />
            <Select
              :model-value="String(line?.grade || 1)"
              :disabled="disabled || !line"
              @update:model-value="change(slot, i, line?.hrid, Number($event))"
            >
              <SelectTrigger
                :aria-label="lineLabel(slot, i) + ' ' + t('common:talismans.grade', 'Grade')"
                class="px-2"
              />
              <SelectContent>
                <SelectItem v-for="grade in maxGrade" :key="grade" :value="String(grade)">G{{ grade }}</SelectItem>
              </SelectContent>
            </Select>
            <span
              v-if="line"
              class="col-span-2 text-xs tabular-nums"
              :class="isActive(slot, line) ? 'text-primary' : 'text-muted-foreground'"
            >
              {{ effectValue(line) }}
              <template v-if="!isActive(slot, line)"> · {{ t('common:talismans.inactive', 'Inactive') }}</template>
            </span>
          </div>
        </template>
      </fieldset>
    </div>
  </details>
</template>

<script setup>
import { computed } from 'vue';
import { useI18nText } from '../composables/useI18nText.js';
import { useGameDataText } from '../composables/useGameDataText.js';
import { talismanModifierName } from '../talismanPresentation.js';
import { SearchCombobox } from './ui/combobox/index.js';
import { Select, SelectContent, SelectItem, SelectTrigger } from './ui/select/index.js';
import { getTalismanBelt } from '../../shared/talismanBelt.js';
import {
  COMBAT_TALISMAN,
  SKILLING_TALISMAN,
  normalizeTalismans,
  talismanModifiers,
  isSpecialModifier,
  maxModifierCount,
  maxGrade,
} from '../../shared/talismans.js';

const props = defineProps({
  modelValue: Array,
  belt: Object,
  mode: { type: String, default: 'combat' },
  disabled: Boolean,
});
const emit = defineEmits(['update:modelValue']);
const { t } = useI18nText();
const { getOfficialGameText } = useGameDataText();
const skilling = computed(() => props.mode !== 'combat');
const type = computed(() => (skilling.value ? SKILLING_TALISMAN : COMBAT_TALISMAN));
const stones = computed(() => normalizeTalismans(props.modelValue));
const beltStats = computed(() => getTalismanBelt(props.belt));
const capacity = computed(() => beltStats.value.talismanSlots);
const locked = computed(() => stones.value.filter((s) => s.slotIndex > capacity.value).length);
const summary = computed(() =>
  t('common:talismans.summary', '{{count}} / {{slots}} equipped · Power +{{power}}', {
    count: stones.value.length - locked.value,
    slots: capacity.value,
    power: percent(beltStats.value.talismanPower),
  }),
);
const lockedNotice = computed(() =>
  t('common:talismans.locked', '{{count}} talisman(s) exceed belt capacity. Saved but inactive.', {
    count: locked.value,
  }),
);
const slots = computed(() =>
  Array.from({ length: capacity.value }, (_, i) => {
    const index = i + 1;
    const stone = stones.value.find((s) => s.slotIndex === index);
    const lines = stone?.modifiers || [];
    return {
      index,
      label: t('common:talismans.slot', 'Talisman {{slot}}', { slot: index }),
      other: stone && stone.talismanTypeHrid !== type.value,
      lines,
      rows: lines.length < maxModifierCount ? [...lines, null] : lines,
    };
  }),
);
const definitions = new Map(talismanModifiers.map((detail) => [detail.hrid, detail]));
// Keep every imported line, but offer new choices only for effects modelled on this page.
const enhancingStats = new Set([
  'EnhancingSpeed',
  'EnhancingExperience',
  'SkillingSpeed',
  'SkillingExperience',
  'Conservation',
  'Epiphany',
]);
function supportedHere(detail) {
  const key = detail.keys[0];
  if (props.mode === 'enhancing') return enhancingStats.has(key);
  if (props.mode === 'skilling')
    return !/^(Milking|Woodcutting|Alchemy|Enhancing|Conservation|SkillingChallengeSuccess)/.test(key);
  return true;
}
const choices = computed(() =>
  talismanModifiers
    .filter((detail) => detail.talismanTypeHrid === type.value)
    .map((detail) => ({ value: detail.hrid, label: talismanModifierName(detail, getOfficialGameText) })),
);
function lineLabel(slot, i) {
  return slot.label + ' ' + t('common:talismans.line', 'Modifier {{number}}', { number: i + 1 });
}
function options(slot, line) {
  const available = choices.value.filter(
    ({ value }) =>
      value === line?.hrid || (supportedHere(definitions.get(value)) && !slot.lines.some((m) => m.hrid === value)),
  );
  if (line) available.unshift({ value: '', label: t('common:vue.common.none', 'None') });
  return available;
}
function isActive(slot, line) {
  if (!supportedHere(definitions.get(line.hrid))) return false;
  if (!isSpecialModifier(definitions.get(line.hrid))) return true;
  return !slots.value.some((s) =>
    s.lines.some(
      (m) => m.hrid === line.hrid && (m.grade > line.grade || (m.grade === line.grade && s.index < slot.index)),
    ),
  );
}
function percent(value) {
  return Number((value * 100).toFixed(4)) + '%';
}
function effectValue(line) {
  const detail = definitions.get(line.hrid);
  const value = detail.gradeValues[line.grade - 1] * (1 + beltStats.value.talismanPower);
  return (value > 0 ? '+' : '') + (detail.isPercent ? percent(value) : Number(value.toFixed(4)));
}
function replace(slotIndex, modifiers) {
  if (props.disabled) return;
  const next = stones.value.filter((s) => s.slotIndex !== slotIndex);
  next.push({ slotIndex, talismanTypeHrid: type.value, modifiers });
  emit('update:modelValue', normalizeTalismans(next));
}
function change(slot, i, hrid, grade) {
  const lines = slot.lines.slice();
  if (hrid) lines[i] = { hrid, grade };
  else lines.splice(i, 1);
  replace(slot.index, lines);
}
</script>
