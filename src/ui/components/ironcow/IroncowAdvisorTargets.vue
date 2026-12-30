<template>
  <div data-advisor-drop-items class="min-w-0">
    <div class="target-fields">
      <div class="min-w-0">
        <div class="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <label for="advisor-search" class="font-semibold">{{ a('dropItemsTitle') }}</label>
          <span class="text-xs text-muted-foreground" role="status">
            {{ a('dropItemsSelectedCount', { selected: selected.length, total }) }}
          </span>
          <button
            v-if="selected.length"
            type="button"
            class="ml-auto text-xs font-medium text-primary hover:underline"
            data-advisor-drop-item-clear
            @click="changeSelection()"
          >
            {{ a('dropItemsClear') }}
          </button>
        </div>
        <div class="flex items-center gap-2">
          <input
            id="advisor-search"
            ref="search"
            class="control-input min-w-0"
            type="search"
            :value="query"
            :placeholder="a('dropItemsSearchPlaceholder')"
            data-advisor-drop-item-search
            :disabled="!total"
            aria-controls="advisor-options"
            @input="updateSearch"
            @click="open = true"
            @keydown.down.prevent="focusOption"
            @keydown.enter.prevent="focusOption"
            @keydown.esc.prevent="close"
          />
          <button
            class="button-secondary shrink-0"
            type="button"
            :disabled="!total"
            :aria-expanded="open"
            aria-controls="advisor-options"
            @click="toggle"
          >
            {{ a(open ? 'hideList' : 'browse')
            }}<ChevronDown class="size-4" :class="open && 'rotate-180'" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div>
        <span class="control-label">{{ l('zones') }}</span>
        <div class="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-1">
          <label class="flex min-h-9 cursor-pointer items-center gap-2">
            <input type="checkbox" v-model="draft.includeSoloZones" class="accent-primary" />{{ a('includeSolo') }}
          </label>
          <label class="flex min-h-9 cursor-pointer items-center gap-2">
            <input type="checkbox" v-model="draft.includeGroupZones" class="accent-primary" />{{ a('includeGroup') }}
          </label>
        </div>
      </div>
    </div>
    <div v-show="open && total" id="advisor-options" ref="options" class="candidate-list" @keydown.esc.prevent="close">
      <label
        v-for="entry in open ? entries : []"
        :key="entry.itemHrid"
        class="flex min-h-9 min-w-0 cursor-pointer items-center gap-2 rounded px-2 hover:bg-muted focus-within:bg-muted"
      >
        <input
          type="checkbox"
          class="shrink-0 accent-primary"
          :checked="chosen.has(entry.itemHrid)"
          :disabled="atLimit && !chosen.has(entry.itemHrid)"
          @change="emit('select', entry.itemHrid, $event.target.checked, $event)"
        />
        <svg v-if="iconVisible(entry.itemHrid)" class="size-5 shrink-0" viewBox="0 0 50 50" aria-hidden="true">
          <use :href="itemIconHref(entry.itemHrid)" />
        </svg>
        <span class="wrap-anywhere">{{ entry.name }}</span>
      </label>
      <p v-if="!entries.length" class="col-span-full p-3 text-muted-foreground" role="status">
        {{ a('dropItemsEmpty') }}
      </p>
    </div>
    <p v-if="atLimit" class="mt-2 text-xs" role="status">
      {{ a('selectionLimit', { count: ADVISOR_DROP_ITEM_HRID_MAX_COUNT }) }}
    </p>
    <div v-if="selected.length" class="selected-list mt-3">
      <div
        v-for="entry in selected"
        :key="entry.itemHrid"
        class="flex min-w-0 items-center gap-2 border-t border-border pt-2"
      >
        <svg v-if="iconVisible(entry.itemHrid)" class="size-5 shrink-0" viewBox="0 0 50 50" aria-hidden="true">
          <use :href="itemIconHref(entry.itemHrid)" />
        </svg>
        <div class="min-w-0 flex-1 wrap-anywhere">
          <strong class="font-medium">{{ entry.name }}</strong>
          <p v-if="entry.outOfRange" class="text-xs text-destructive" data-advisor-drop-item-out-of-range>
            {{ a('dropItemOutOfRange') }}
          </p>
        </div>
        <label class="flex items-center gap-2 text-xs text-muted-foreground">
          <span aria-hidden="true">×</span>
          <input
            type="number"
            class="control-input w-20! px-2!"
            min="0"
            max="1000"
            step="any"
            :value="draft.dropItemWeights[entry.itemHrid] ?? 1"
            :aria-label="entry.name + ' · ' + a('dropItemWeight')"
            data-advisor-drop-item-weight
            @change="emit('weight', entry.itemHrid, $event)"
          />
        </label>
        <button
          type="button"
          class="grid size-9 shrink-0 place-items-center rounded-md hover:bg-muted hover:text-destructive"
          :aria-label="l('remove') + ' ' + entry.name"
          :title="l('remove')"
          @click="changeSelection(entry.itemHrid)"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
    <p v-if="selected.length" class="mt-2 text-xs leading-5 text-muted-foreground">{{ a('itemWeightHint') }}</p>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { ChevronDown, X } from '@lucide/vue';
import { ADVISOR_DROP_ITEM_HRID_MAX_COUNT } from '../../../services/advisorDropItems.js';
import { itemIconHref } from '../../../services/itemIconSprite.js';
import { useIroncowText } from '../../composables/useIroncowText.js';

const props = defineProps({
  draft: Object,
  entries: Array,
  total: Number,
  selected: Array,
  query: String,
  iconVisible: Function,
  busy: Boolean,
});
const emit = defineEmits(['update:query', 'select', 'remove', 'weight', 'clear']);
const { l, t } = useIroncowText();
const a = (key, data) => t(`common:advisor.${key}`, key, data);
const chosen = computed(() => new Set(props.draft.dropItemHrids));
const atLimit = computed(() => chosen.value.size >= ADVISOR_DROP_ITEM_HRID_MAX_COUNT);
const search = ref(null);
const options = ref(null);
const open = ref(false);
watch(
  () => props.busy || !props.total,
  (locked) => {
    if (locked) open.value = false;
  },
);
function updateSearch(event) {
  open.value = true;
  emit('update:query', event.target.value);
  options.value.scrollTop = 0;
}
function toggle() {
  if (open.value) return close();
  open.value = true;
  search.value.focus();
}
function close() {
  open.value = false;
  search.value.focus();
}
async function changeSelection(item) {
  const count = props.selected.length;
  if (item) emit('remove', item);
  else emit('clear');
  await nextTick();
  // A pending confirmation keeps the selection and owns focus until dismissed.
  if (props.selected.length < count) search.value?.focus();
}
async function focusOption() {
  open.value = true;
  await nextTick();
  options.value?.querySelector('input:enabled')?.focus();
}
</script>

<style scoped>
.target-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(17rem, 34%);
  align-items: end;
  gap: 1rem 2rem;
}
.selected-list,
.candidate-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
  gap: 0.5rem 1.5rem;
}
.candidate-list {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
  gap: 0.25rem;
  padding: 0.375rem;
  margin-top: 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  max-height: 15rem;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.candidate-list label:has(:checked) {
  color: var(--primary);
  background: color-mix(in oklab, var(--primary) 8%, var(--card));
}
@container (width < 46rem) {
  .target-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container (width < 28rem) {
  .target-fields > div:first-child > div:last-child {
    flex-wrap: wrap;
  }
  .target-fields button[aria-expanded] {
    width: 100%;
  }
}
</style>
