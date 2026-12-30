<template>
  <section class="surface-panel space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <h3 class="font-heading text-lg font-semibold">{{ a('tableTitle') }}</h3>
        <p class="text-xs leading-5 text-muted-foreground">{{ metricPlayer }} · {{ summary }}</p>
      </div>
      <div class="flex min-w-0 items-center gap-2">
        <select
          class="control-select min-w-0"
          :aria-label="a('sortBy')"
          :value="sort.key"
          @change="emit('sort', $event.target.value)"
        >
          <option value="">{{ a('defaultOrder') }}</option>
          <option v-for="(label, key) in sortKeys" :key="key" :value="key">{{ a(label) }}</option>
        </select>
        <button
          type="button"
          class="button-secondary shrink-0"
          :aria-label="a(ascending ? 'descending' : 'ascending')"
          :title="a(ascending ? 'descending' : 'ascending')"
          @click="emit('sort', sort.key || 'rank')"
        >
          <ArrowUp v-if="ascending" class="size-4" aria-hidden="true" />
          <ArrowDown v-else class="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
    <p
      v-if="stale"
      role="status"
      data-advisor-drop-data-stale
      class="rounded-md border border-warning/40 bg-warning/10 px-3 py-2"
    >
      {{ a('ironStale') }}
    </p>
    <div v-if="!stale && picks.length" class="advisor-picks">
      <button
        v-for="group in groupedPicks"
        :key="group.row.id"
        type="button"
        class="min-w-0 border-l-2 border-primary pl-3 text-left hover:text-primary"
        @click="showPick(group.row.id)"
      >
        <strong class="flex items-center gap-2"
          >{{ format.target(group.row) }} · T{{ group.row.difficultyTier }}
          <ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </strong>
        <span class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span v-for="pick in group.picks" :key="pick.key"
            >{{ pick.title }}
            <span class="font-medium tabular-nums text-primary">{{ pickValue(pick) }}</span>
          </span>
        </span>
      </button>
    </div>
    <div ref="results" class="tabular-nums">
      <div class="ranking columns text-xs text-muted-foreground" aria-hidden="true">
        <span>{{ a('target') }}</span>
        <span v-for="key in columns" :key="key">{{ a(sortKeys[key]) }}</span>
      </div>
      <details v-for="row in rows" :key="row.id" :data-rank="row.rank" class="border-t border-border">
        <summary class="ranking cursor-pointer scroll-mt-24 py-3 hover:bg-muted/50">
          <span class="flex min-w-0 items-baseline gap-2">
            <span class="text-xs text-muted-foreground">#{{ row.rank }}</span>
            <span class="min-w-0">
              <strong>{{ format.target(row) }} · T{{ row.difficultyTier }}</strong>
              <span class="block text-xs text-muted-foreground"
                >{{ format.type(row) }} · {{ a(row.isRefined ? 'verified' : 'quick') }}</span
              >
            </span>
          </span>
          <span v-for="key in columns" :key="key" class="min-w-0">
            <span class="metric-label text-xs text-muted-foreground">{{ a(sortKeys[key]) }}</span>
            <span :class="(key === 'finalScore' || maxima[key] === row[key]) && 'font-semibold text-primary'">{{
              value(row, key)
            }}</span>
          </span>
          <ChevronDown class="size-4 text-muted-foreground" aria-hidden="true" />
        </summary>
        <div class="space-y-2 pb-4 pt-1 text-xs leading-5">
          <p class="flex flex-wrap gap-x-5 gap-y-1">
            <span>{{ a('killsPerHour') }} {{ format.metric(row.killsPerHour, 1) }}</span>
            <span v-if="row.isRefined">{{
              a('refinedRounds', { done: row.successfulRounds, total: row.refineRounds })
            }}</span>
            <span v-if="row.isRefined && row.confidenceScore != null"
              >{{ a('confidence') }} {{ format.metric(row.confidenceScore, 0) }}%</span
            >
            <span v-if="row.reasons?.length">{{ a('reason') }} · {{ row.reasons.map(format.reason).join(' / ') }}</span>
          </p>
          <div class="breakdown rounded-md bg-muted/50 p-3">
            <div>
              <strong>{{ a('dropItemsColumn') }}</strong>
              <div v-if="Object.keys(row.dropRatesByItem || {}).length" data-advisor-dropping-items>
                <p v-for="(rate, item) in row.dropRatesByItem" :key="item" class="flex items-center gap-2">
                  <svg v-if="format.icon(item)" class="size-4 shrink-0" viewBox="0 0 50 50" aria-hidden="true">
                    <use :href="itemIconHref(item)" />
                  </svg>
                  <span class="min-w-0"
                    >{{ getItemName(item, item) }} ×{{ format.rate(row.dropItemWeights?.[item] ?? 1) }}</span
                  >
                  <span class="ml-auto shrink-0 tabular-nums">{{ format.rate(rate) }}/h</span>
                </p>
              </div>
              <p v-else>—</p>
            </div>
            <div>
              <strong>{{ a('efficiencyTotalHours') }}</strong>
              <p class="whitespace-pre-line">{{ format.efficiency(row) }}</p>
            </div>
          </div>
        </div>
      </details>
    </div>
  </section>
</template>
<script setup>
import { computed, ref } from 'vue';
import { ArrowDown, ArrowUp, ChevronDown } from '@lucide/vue';
import { formatAdvisorCompactValue } from '../../../services/advisorFormatting.js';
import { itemIconHref } from '../../../services/itemIconSprite.js';
import { useGameDataText } from '../../composables/useGameDataText.js';
import { useI18nText } from '../../composables/useI18nText.js';

const props = defineProps({
  rows: Array,
  picks: Array,
  sort: Object,
  maxima: Object,
  summary: String,
  metricPlayer: String,
  stale: Boolean,
  format: Object,
});
const emit = defineEmits(['sort']);
const { t } = useI18nText();
const { getItemName } = useGameDataText();
const groupedPicks = computed(() => {
  const groups = new Map();
  for (const pick of props.picks) {
    if (!pick.row) continue;
    if (!groups.has(pick.rowId)) groups.set(pick.rowId, { row: pick.row, picks: [] });
    groups.get(pick.rowId).picks.push(pick);
  }
  return [...groups.values()];
});
const a = (key, data) => t(`common:advisor.${key}`, key, data);
const results = ref(null);
const sortKeys = {
  rank: 'rank',
  target: 'target',
  type: 'contentType',
  difficulty: 'difficulty',
  finalScore: 'score',
  efficiencyPerHour: 'efficiencyPerHour',
  weightedDropsPerHour: 'weightedDropsPerHour',
  xpPerHour: 'xpPerHour',
  killsPerHour: 'killsPerHour',
  deathsPerHour: 'deathsPerHour',
};
const columns = ['finalScore', 'efficiencyPerHour', 'weightedDropsPerHour', 'xpPerHour', 'deathsPerHour'];
const ascending = computed(() => !props.sort.key || props.sort.direction === 'asc');
function value(row, key) {
  if (key === 'xpPerHour') return formatAdvisorCompactValue(row[key]);
  if (key === 'finalScore') return props.format.metric(row[key], 1);
  if (key === 'deathsPerHour') return props.format.metric(row[key], 2);
  return props.format.rate(row[key]);
}
function pickValue(pick) {
  const key = {
    overall: 'finalScore',
    efficiency: 'efficiencyPerHour',
    quantity: 'weightedDropsPerHour',
    xp: 'xpPerHour',
  }[pick.key];
  return key ? value(pick.row, key) : '';
}
function showPick(id) {
  const index = props.rows.findIndex((row) => row.id === id);
  const target = results.value.querySelectorAll('details')[index];
  if (!target) return;
  target.open = true;
  const heading = target.querySelector('summary');
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'start' });
}
</script>
<style scoped>
.advisor-picks,
.breakdown,
.ranking {
  display: grid;
  gap: 0.75rem 1rem;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
}
.breakdown {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.ranking {
  align-items: center;
  grid-template-columns: minmax(0, 2.2fr) minmax(0, 0.8fr) repeat(2, minmax(0, 1.2fr)) repeat(2, minmax(0, 1fr)) 1rem;
  text-align: right;
}
.ranking > :first-child {
  text-align: left;
}
.ranking::-webkit-details-marker {
  display: none;
}
.ranking > svg {
  justify-self: end;
}
details[open] > .ranking > svg {
  transform: rotate(180deg);
}
.columns {
  padding-bottom: 0.5rem;
}
.metric-label {
  display: block;
}
@container (width >= 54rem) {
  .metric-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
@container (width < 54rem) {
  .columns {
    display: none;
  }
  .ranking {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    text-align: left;
    position: relative;
    gap: 0.5rem;
  }
  .ranking > :first-child {
    grid-column: 1/-1;
    padding-right: 2rem;
  }
  .ranking > svg {
    position: absolute;
    right: 0.5rem;
    top: 1rem;
  }
}
@container (width < 42rem) {
  .ranking {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@container (width < 31rem) {
  .breakdown {
    grid-template-columns: minmax(0, 1fr);
  }
  .ranking {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
