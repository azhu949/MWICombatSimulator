<template>
  <div ref="picker" class="book-picker mb-4 min-w-0">
    <h3 class="control-label">
      {{ l('bookTargets') }}<template v-if="draft.books.length"> · {{ draft.books.length }}</template>
    </h3>
    <IroncowPicker
      :options="options"
      :label="l('addBook')"
      :selected="draft.books.map((b) => b.ability)"
      :disabled="disabled"
      @add="addIroncowBook(draft, players, $event)"
    />
  </div>
  <div ref="targets" class="col-span-full min-w-0 pb-3">
    <p v-if="party.length !== 3" role="status" class="pb-2 text-xs text-muted-foreground">{{ l('three') }}</p>
    <p v-else-if="!draft.books.length" role="status" class="pb-2 text-xs text-muted-foreground">
      {{ l('selectBooks') }}
    </p>
    <p v-if="invalid" role="alert" class="pb-2 text-xs text-destructive">{{ l('bookRange') }}</p>
    <div v-for="(book, index) in draft.books" :key="book.ability" class="book-target">
      <details class="min-w-0">
        <summary class="cursor-pointer">
          <span class="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 pr-11">
            <strong class="wrap-anywhere">{{ name(book.ability) }}</strong>
            <span v-if="manual" class="text-xs">{{ l('stage') }} {{ book.stage }}</span>
            <span class="text-xs text-muted-foreground">{{ number(info[book.ability].xpPerBook) }} XP</span>
            <span class="ml-auto flex items-center gap-1 text-xs font-medium text-primary">
              {{ l('bookProgress') }}<ChevronDown class="size-4" aria-hidden="true" />
            </span>
          </span>
          <span class="book-preview">
            <span v-for="p in party" :key="p.id" class="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <strong class="wrap-anywhere">{{ p.name }}</strong>
              <span class="tabular-nums">Lv.{{ book.progress[p.id].level }} → {{ book.progress[p.id].goal }}</span>
              <span class="font-medium text-primary">{{ l('needed') }} {{ missing(book, p.id) }}</span>
            </span>
          </span>
        </summary>
        <div class="my-2 flex flex-wrap items-center gap-x-5 gap-y-2">
          <label v-if="manual" class="flex items-center gap-2">
            {{ l('stage') }}
            <input
              v-model.number="book.stage"
              type="number"
              class="control-input max-w-20"
              min="1"
              :max="Number.MAX_SAFE_INTEGER"
              required
            />
          </label>
          <p class="min-w-0 flex-1 basis-60 text-xs leading-5 text-muted-foreground">{{ l('bookHint') }}</p>
        </div>
        <div v-for="p in party" :key="p.id" class="book-player" role="group" :aria-label="p.name">
          <strong class="wrap-anywhere">{{ p.name }}</strong>
          <label v-for="field in ['level', 'into', 'stock', 'goal']" :key="field">
            <span class="control-label">{{ l(field === 'stock' ? 'stockBooks' : field) }}</span>
            <input
              v-model.number="book.progress[p.id][field]"
              type="number"
              min="0"
              :required="field !== 'into'"
              :step="field === 'into' ? 'any' : 1"
              :max="
                field === 'goal' || (field === 'level' && !aboveCap(p, book))
                  ? maxBookLevel
                  : field === 'stock'
                    ? Number.MAX_SAFE_INTEGER
                    : undefined
              "
              :readonly="field === 'level' && aboveCap(p, book)"
              :disabled="field === 'into' && aboveCap(p, book)"
              :aria-invalid="field === 'into' && invalidXp(book.progress[p.id]) ? true : undefined"
              :placeholder="field === 'into' ? l('estimate') : ''"
              class="control-input"
            />
          </label>
          <span class="font-medium text-primary" aria-live="polite">{{ l('needed') }} {{ missing(book, p.id) }}</span>
          <p v-if="aboveCap(p, book)" class="col-span-full text-xs text-muted-foreground">{{ l('aboveCap') }}</p>
        </div>
      </details>
      <button
        type="button"
        class="remove-book button-secondary"
        :aria-label="l('remove') + ' ' + name(book.ability)"
        @click="remove(index)"
      >
        <X class="size-4" aria-hidden="true" />
      </button>
    </div>
    <details ref="route" class="border-t border-border">
      <summary class="flex min-h-10 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 pt-2">
        <strong>{{ l('routeOptions') }}</strong>
        <span class="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
          {{ l(manual ? 'manualRoute' : 'autoRoute') }} · {{ l(draft.bookPreference + 'Label') }}
          <template v-if="draft.deadline !== ''"> · {{ draft.deadline }} h</template>
        </span>
        <ChevronDown class="size-4" aria-hidden="true" />
      </summary>
      <div class="route-options mt-3">
        <label>
          <span class="control-label">{{ l('bookRoute') }}</span>
          <select v-model="draft.bookRoute" class="control-select" aria-describedby="ironcow-book-hint">
            <option value="manual">{{ l('manualRoute') }}</option>
            <option value="auto">{{ l('autoRoute') }}</option>
          </select>
        </label>
        <label>
          <span class="control-label">{{ l('bookPreference') }}</span>
          <select v-model="draft.bookPreference" class="control-select" aria-describedby="ironcow-preference">
            <option v-for="key in ['fast', 'steady', 'frugal']" :key="key" :value="key">{{ l(key + 'Label') }}</option>
          </select>
        </label>
        <label>
          <span class="control-label">{{ l('deadlineInput') }}</span>
          <input
            id="ironcow-deadline"
            v-model.number="draft.deadline"
            type="number"
            step="any"
            min="0"
            class="control-input scroll-mt-24"
            :aria-invalid="invalidDeadline"
            :placeholder="l('any')"
          />
        </label>
      </div>
      <p v-if="invalidDeadline" role="alert" class="mt-2 text-xs text-destructive">{{ l('deadlineRange') }}</p>
      <div class="mt-2 text-xs leading-5 text-muted-foreground">
        <p id="ironcow-book-hint">{{ l(manual ? 'manualRouteHint' : 'autoRouteHint') }}</p>
        <p id="ironcow-preference">{{ l(draft.bookPreference) }}</p>
      </div>
    </details>
  </div>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { ChevronDown, X } from '@lucide/vue';
import { abilityBookInfoByAbilityHrid as info, levelExperienceTable as table } from '../../../shared/gameDataIndex.js';
import { knownAbilities } from '../../../services/ironcowCandidates.js';
import { missingBooks, maxBookLevel } from '../../../services/ironcowBookPlanner.js';
import { addIroncowBook } from '../../../services/ironcowOptimizer.js';
import { useIroncowText } from '../../composables/useIroncowText.js';
import IroncowPicker from './IroncowPicker.vue';

const props = defineProps({ draft: Object, players: Array, party: Array, disabled: Boolean, invalid: Boolean });
const { l, name, number } = useIroncowText();
const picker = ref(null);
const targets = ref(null);
const route = ref(null);
const options = computed(() => Object.keys(info).map((value) => ({ value, label: name(value) })));
const manual = computed(() => props.draft.bookRoute !== 'auto');
const invalidDeadline = computed(() => props.draft.deadline !== '' && !(props.draft.deadline > 0));

watch(
  [invalidDeadline, () => props.invalid, () => props.party, manual],
  async ([deadline, invalid]) => {
    if (!deadline && !invalid) return;
    await nextTick();
    if (deadline && route.value) route.value.open = true;
    if (!invalid || !targets.value) return;
    for (const section of targets.value.querySelectorAll(
      '.book-target details:has(input:invalid, [aria-invalid="true"])',
    )) {
      section.open = true;
    }
  },
  { immediate: true },
);

async function remove(index) {
  props.draft.books.splice(index, 1);
  await nextTick();
  const buttons = targets.value?.querySelectorAll('.remove-book');
  (buttons?.[index] ?? buttons?.[index - 1] ?? picker.value?.querySelector('input'))?.focus();
}
function aboveCap(player, book) {
  return knownAbilities(player)[book.ability] > maxBookLevel;
}
function invalidXp({ level, into }) {
  return into > 0 && !(into < table[level + 1] - table[level]);
}
function missing(book, id) {
  const n = missingBooks(book, id);
  return Number.isSafeInteger(n) ? number(n) : '—';
}
</script>
<style scoped>
.book-target {
  position: relative;
  border-top: 1px solid var(--border);
  padding-block: 0.625rem;
}
.remove-book {
  position: absolute;
  top: 0.625rem;
  right: 0;
  width: 2.25rem;
  padding: 0;
}
summary {
  list-style: none;
}
details[open] > summary svg {
  transform: rotate(180deg);
}
.book-preview,
.route-options,
.book-player {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem 1rem;
}
.book-preview {
  margin-block: 0.25rem;
  font-size: 0.8125rem;
}
details[open] .book-preview {
  display: none;
}
.book-player {
  grid-template-columns: minmax(0, 1.2fr) repeat(4, minmax(0, 1fr)) minmax(0, 0.8fr);
  align-items: end;
  margin-block: 0.5rem;
}
.book-player > :is(strong, span) {
  padding-block: 0.5rem;
  overflow-wrap: anywhere;
}
.route-options {
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr);
  align-items: end;
}
@container (width < 56rem) {
  .book-picker {
    grid-column: 1 / -1;
  }
  .book-preview {
    grid-template-columns: minmax(0, 1fr);
  }
  .book-player {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .book-player > strong {
    grid-column: 1 / 4;
  }
  .book-player > span {
    grid-column: 4;
    grid-row: 1;
  }
}
@container (width < 38rem) {
  .route-options,
  .book-player {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 0.5rem;
  }
  .route-options > :first-child {
    grid-column: 1 / -1;
  }
  .book-player > strong {
    grid-column: 1;
  }
  .book-player > span {
    grid-column: 2;
    text-align: right;
  }
}
</style>
