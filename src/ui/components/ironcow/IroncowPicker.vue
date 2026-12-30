<template>
  <SearchCombobox
    :options="available"
    :clear-search-on-open="false"
    :placeholder="label"
    :aria-label="label"
    :open-label="label"
    :disabled="disabled"
    :empty-label="t('common:vue.common.noResults', 'No results')"
    :more-results-label="t('common:vue.common.refineSearchMoreResults', 'Refine search to see {count} more results')"
    @update:model-value="add"
  />
  <div v-if="chips && selected.length" class="mt-2 flex flex-wrap gap-1.5">
    <button
      v-for="key in selected"
      :key="key"
      type="button"
      class="rounded-md border border-border bg-muted px-2 py-1 text-xs"
      :aria-label="l('remove') + ' ' + labelFor(key)"
      :disabled="disabled"
      @click="emit('remove', key)"
    >
      {{ labelFor(key) }} ×
    </button>
  </div>
</template>
<script setup>
import { computed } from 'vue';
import { SearchCombobox } from '../ui/combobox/index.js';
import { useIroncowText } from '../../composables/useIroncowText.js';
const props = defineProps({ options: Array, selected: Array, label: String, chips: Boolean, disabled: Boolean });
const emit = defineEmits(['add', 'remove']);
const { l, t } = useIroncowText();
const available = computed(() => props.options.filter((o) => !props.selected.includes(o.value)));
function labelFor(key) {
  return props.options.find((o) => o.value === key)?.label || key;
}
function add(key) {
  if (key && !props.selected.includes(key)) emit('add', key);
}
</script>
