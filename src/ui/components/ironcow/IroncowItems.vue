<template>
  <div ref="targets" class="col-span-full min-w-0 pb-4">
    <div class="target-row">
      <div class="min-w-0">
        <h3 class="mb-2 font-semibold">
          {{ l('drops') }}<span v-if="draft.items.length"> · {{ draft.items.length }}</span>
        </h3>
        <IroncowPicker
          :options="options"
          :selected="draft.items"
          :label="l('addItem')"
          :disabled="disabled"
          @add="add"
        />
      </div>
      <div v-if="draft.items.length" class="flex min-w-0 flex-wrap gap-2">
        <button
          v-for="key in draft.items"
          :key="key"
          type="button"
          class="target-item"
          :aria-label="l('remove') + ' ' + name(key)"
          @click="remove(key)"
        >
          <span class="min-w-0 wrap-anywhere">{{ name(key) }}</span>
          <span v-if="draft.weights[key] !== 1 && draft.weights[key] > 0" class="tabular-nums text-muted-foreground">
            ×{{ draft.weights[key] }}
          </span>
          <X class="size-4 shrink-0" aria-hidden="true" />
        </button>
      </div>
    </div>
    <details v-if="draft.items.length" ref="ranking" class="mt-3">
      <summary class="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
        <SlidersHorizontal class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="font-semibold">{{ l('itemRanking') }}</span>
        <span class="min-w-0 flex-1 text-muted-foreground">
          {{ l(draft.itemMode) }}
          <template v-if="draft.itemMode === 'mix'"> · {{ l('quantity') }} {{ draft.quantity }}%</template>
        </span>
        <ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </summary>
      <div class="ranking-options mt-2">
        <div>
          <label>
            <span class="control-label">{{ l('score') }}</span>
            <select v-model="draft.itemMode" class="control-select">
              <option value="net">{{ l('net') }}</option>
              <option value="mix">{{ l('mix') }}</option>
            </select>
          </label>
          <label v-if="draft.itemMode === 'mix'" class="mt-3 block">
            <span class="flex flex-wrap justify-between gap-x-2 text-xs">
              <span>{{ l('preference') }} {{ 100 - draft.quantity }}%</span>
              <span>{{ l('quantity') }} {{ draft.quantity }}%</span>
            </span>
            <input
              v-model.number="draft.quantity"
              :aria-label="l('quantity')"
              class="w-full accent-primary"
              type="range"
              min="0"
              max="100"
            />
          </label>
          <p class="mt-2 text-xs leading-5 text-muted-foreground">{{ l('weightHint') }} {{ l('rerank') }}</p>
        </div>
        <div>
          <p class="control-label">{{ l('value') }}</p>
          <label v-for="key in draft.items" :key="key" class="mb-2 flex items-center justify-between gap-2">
            <span class="min-w-0 wrap-anywhere">{{ name(key) }}</span>
            <input
              v-model.number="draft.weights[key]"
              required
              type="number"
              min="0"
              max="1000"
              step="any"
              class="control-input max-w-24 shrink-0"
              :aria-invalid="!(draft.weights[key] > 0 && draft.weights[key] <= 1000)"
              :aria-label="name(key) + ' ' + l('value')"
            />
          </label>
        </div>
      </div>
    </details>
    <p v-if="invalid" role="status" class="mt-2 text-xs font-medium text-destructive">{{ l('weights') }}</p>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { ChevronDown, SlidersHorizontal, X } from '@lucide/vue';
import { buildAdvisorDropItemOptions } from '../../../services/advisorDropItems.js';
import { useIroncowText } from '../../composables/useIroncowText.js';
import IroncowPicker from './IroncowPicker.vue';

const props = defineProps({ draft: Object, disabled: Boolean, invalid: Boolean });
const { l, name } = useIroncowText();
const targets = ref(null);
const ranking = ref(null);
const options = computed(() =>
  buildAdvisorDropItemOptions({ includeSoloZones: true, includeGroupZones: true }).map(({ itemHrid: value }) => ({
    value,
    label: name(value),
  })),
);
watch(
  () => props.invalid,
  async (invalid) => {
    if (!invalid) return;
    await nextTick();
    if (ranking.value) ranking.value.open = true;
  },
  { immediate: true },
);
function add(key) {
  props.draft.items.push(key);
  props.draft.weights[key] ??= 1;
}
async function remove(key) {
  const { items } = props.draft;
  const index = items.indexOf(key);
  items.splice(index, 1);
  await nextTick();
  const buttons = targets.value?.querySelectorAll('.target-item');
  (buttons?.[index] ?? buttons?.[index - 1] ?? targets.value?.querySelector('input'))?.focus();
}
</script>

<style scoped>
.target-row,
.ranking-options {
  display: grid;
  grid-template-columns: minmax(16rem, 40%) minmax(0, 1fr);
  gap: 1rem 1.5rem;
}
.target-row {
  align-items: end;
}
.target-item {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  max-width: 100%;
  min-height: 2.25rem;
  padding: 0.375rem 0.625rem;
  border-radius: calc(var(--radius) - 2px);
  border: 1px solid var(--border);
  background: var(--muted);
}
.target-item:enabled:hover {
  border-color: var(--primary);
}
details[open] summary > svg:last-child {
  transform: rotate(180deg);
}
@container (width < 42rem) {
  .target-row,
  .ranking-options {
    grid-template-columns: minmax(0, 1fr);
  }
  summary {
    flex-wrap: wrap;
  }
  summary > span:last-of-type {
    order: 1;
    flex-basis: 100%;
    padding-left: 1.5rem;
  }
  summary > svg:last-child {
    margin-left: auto;
  }
}
</style>
