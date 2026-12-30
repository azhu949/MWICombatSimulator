<template>
  <section class="surface-panel space-y-4" :class="planning && 'book-report wrap-anywhere'">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="font-heading text-xl font-semibold">{{ l(planning ? 'bookResult' : 'results') }}</h3>
      <span class="min-w-0 text-muted-foreground wrap-anywhere">
        {{ l(config.goal) }} ·
        <template v-if="config.goal === 'xp'"
          >{{ config.xpSkill ? getSkillName(config.xpSkill) : l('totalXp') }} ·
        </template>
        <template v-if="route"
          >{{ l(config.bookRoute === 'auto' ? 'autoRoute' : 'manualRoute') }} ·
          {{ l(config.bookPreference + 'Label') }} ·
        </template>
        <template v-if="planning && config.deadline">{{ l('deadlineInput') }} {{ config.deadline }} · </template>
        {{ config.subject ? playerName(config.subject) : l('all') + ' · ' + l(config.serial ? 'serial' : 'parallel') }}
      </span>
    </div>
    <p v-if="message" role="status" class="font-semibold">{{ l(message) }}</p>
    <p v-if="stale && message !== 'applied'" role="status" class="text-sm text-destructive">{{ l('stale') }}</p>
    <div v-if="report.error" class="flex flex-wrap items-center gap-2">
      <p role="alert" class="text-destructive">{{ l(report.error) }}</p>
      <button
        v-if="!stale && !running && report.error === 'noZones'"
        type="button"
        class="button-secondary"
        @click="emit('adjust', 'zones')"
      >
        {{ l('zones') }}
      </button>
      <button
        v-if="planning && !stale && !running && report.error === 'deadline'"
        type="button"
        class="button-secondary"
        @click="emit('adjust', 'deadlineInput')"
      >
        {{ l('deadlineInput') }}
      </button>
      <template v-if="report.steps && !stale && !running">
        <button
          v-if="['growthLocked', 'forbidden'].includes(report.error)"
          type="button"
          class="button-secondary"
          @click="emit('adjust', 'profiles')"
        >
          {{ l('profiles') }}
        </button>
        <button
          v-if="report.error === 'growthLocked'"
          type="button"
          class="button-secondary"
          @click="emit('adjust', 'zones')"
        >
          {{ l('zones') }}
        </button>
        <button type="button" class="button-secondary" @click="emit('adjust', 'growthEdit')">
          {{ l('growthEdit') }}
        </button>
      </template>
    </div>
    <IroncowDiagnosis
      v-if="!stale && !running && report.rejected"
      :rows="[report.rejected]"
      :goal="config.goal"
      @adjust="emit('adjust', $event)"
    />
    <IroncowGrowthReport v-if="report.steps" :report="report" />
    <template v-else-if="route">
      <p v-if="!bookGoals.length" role="status">{{ l('noBookGoals') }}</p>
      <p v-else-if="!report.legs.length && !report.error" role="status" class="font-semibold">{{ l('booksReady') }}</p>
      <div
        v-if="bookGoals.length"
        class="flex flex-wrap items-baseline gap-x-5 gap-y-2 border-l-2 border-primary pl-3 tabular-nums"
      >
        <strong v-if="report.legs.length" class="text-base text-primary"
          >{{ l('routeTotal') }} {{ number(report.elapsed) }} h</strong
        >
        <span v-if="report.legs.length"
          >{{ l('production') }} {{ number(report.legs.reduce((sum, leg) => sum + leg.production, 0)) }} h</span
        >
        <strong
          >{{ l('finished') }} {{ bookGoals.filter((e) => e.level >= e.goal).length }} / {{ bookGoals.length }}</strong
        >
        <span v-if="report.skipped.length">{{ l('skip') }} {{ report.skipped.join(', ') }}</span>
      </div>
      <p v-if="report.remaining.length">
        <strong>{{ l('remaining') }}</strong> ·
        {{
          report.remaining
            .map((n) => playerName(n.id) + ' ' + name(n.ability) + ' × ' + Math.ceil(n.amount - 1e-8))
            .join(' / ')
        }}
      </p>
      <div v-if="report.legs.length > 1" class="space-y-1 text-sm">
        <p class="font-semibold">{{ report.legs.map(zoneName).join(' → ') }}</p>
        <p v-if="report.singleMap" class="text-muted-foreground">
          {{ l('singleMap') }} · {{ zoneName(report.singleMap) }} · {{ l('total') }}
          {{ number(report.singleMap.elapsed) }} h · {{ l('production') }} {{ number(report.singleMap.production) }} h
        </p>
      </div>
      <details v-if="report.legs.length && report.routeOdds">
        <summary class="cursor-pointer font-semibold">
          {{ l('routeChance') }} · {{ percent(report.routeOdds.chance) }}
        </summary>
        <p class="my-2 text-xs leading-5 text-muted-foreground">{{ l('routeHint') }}</p>
        <p v-for="t in report.routeOdds.targets" :key="t.id + t.ability" class="text-xs leading-5">
          {{ playerName(t.id) }} · {{ name(t.ability) }} · {{ percent(t.chance) }} · {{ l('extraBooks') }}
          {{ number(t.extra) }}
        </p>
      </details>
      <p v-if="report.legs.length" class="text-xs leading-5 text-muted-foreground">{{ l('bookNote') }}</p>
      <article v-for="(leg, i) in report.legs" :key="i" class="space-y-2 border-t border-border pt-4">
        <h4 class="font-semibold">
          {{ l('stage') }} {{ leg.stage }} · {{ zoneName(leg) }} · {{ number(leg.total) }} h
        </h4>
        <p class="control-label">{{ l(leg.partial ? 'partialTargets' : 'next') }}</p>
        <div class="flex flex-wrap gap-3">
          <label
            v-for="need in leg.needs.filter((n) => leg.members.find((m) => m.id === n.id).drops[n.item] > 0)"
            :key="need.id + need.item"
            class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
          >
            <input
              type="checkbox"
              :disabled="running || !editableBook(need)"
              :checked="collected(need)"
              @change="mark(need, $event.target.checked)"
            />
            {{ playerName(need.id) }} · {{ name(need.ability) }} × {{ Math.ceil(need.amount - 1e-8) }}
            <span class="text-xs text-muted-foreground"
              >({{ number(leg.members.find((m) => m.id === need.id).drops[need.item] / leg.hours, 4) }}/h)</span
            >
          </label>
        </div>
        <p v-if="leg.incidental?.length" class="text-xs leading-5 text-muted-foreground">
          {{ l('incidentalBooks') }} ·
          {{
            leg.incidental
              .map((n) => playerName(n.id) + ' ' + name(n.ability) + ' × ' + number(n.amount, 3))
              .join(' / ')
          }}
        </p>
        <p v-if="config.bookPreference === 'steady' && leg.partial && leg.odds?.chance < 0.9" class="font-semibold">
          {{ l('steadyShort') }}
        </p>
        <details v-if="leg.odds" class="space-y-2 text-xs tabular-nums">
          <summary class="cursor-pointer font-semibold">
            {{ l('legChance') }} · {{ number(leg.hours) }} h · {{ percent(leg.odds.chance) }}
          </summary>
          <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span>{{ l('rateTime') }} {{ number(leg.rateHours) }} h</span>
            <span>{{ l('meanTime') }} {{ number(leg.odds.mean) }} h</span>
            <span
              >{{ l('slowest') }}
              {{ leg.odds.bottlenecks.map((t) => playerName(t.id) + ' · ' + name(t.ability)).join(' / ') }}</span
            >
          </div>
          <div class="flex flex-wrap gap-x-5 gap-y-1">
            <span v-for="(h, q) in leg.odds.quantiles" :key="q">{{ q }}% · {{ number(h) }} h</span>
          </div>
          <label class="flex flex-wrap items-center gap-2">
            {{ l('chanceHours') }}
            <input
              type="number"
              class="control-input max-w-24"
              min="0"
              step="any"
              :placeholder="number(leg.hours)"
              v-model.number="oddsHours[i]"
            />
            <span aria-live="polite">{{
              percent(
                oddsHours[i] == null || oddsHours[i] === ''
                  ? leg.odds.chance
                  : oddsHours[i] < 0
                    ? NaN
                    : bookCompletionChance(leg.odds.targets, oddsHours[i]),
              )
            }}</span>
          </label>
          <p class="leading-5 text-muted-foreground">{{ l('oddsHint') }}</p>
        </details>
        <details class="text-xs">
          <summary class="cursor-pointer font-semibold">
            {{ l('legDetails') }} · {{ l('production') }} {{ number(leg.production) }} h
            <template v-if="leg.deathsPerHour"> · {{ l('deathRate') }} {{ number(leg.deathsPerHour) }}</template>
            <template v-if="leg.oom"> · {{ l('mana') }}</template>
          </summary>
          <IroncowRowDetails :row="leg" :config="config" :baseline="leg.baseline" />
        </details>
        <button
          v-if="i === 0 && leg.changes.length && leg.baseline"
          type="button"
          class="button-secondary"
          :disabled="stale || running"
          @click="apply(leg)"
        >
          {{ l('apply') }}
        </button>
      </article>
      <details v-if="bookGoals.length" class="border-t border-border pt-3">
        <summary class="cursor-pointer font-semibold">{{ l('bookLedger') }}</summary>
        <div class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <p v-for="entry in bookGoals" :key="entry.id + entry.ability">
            {{ playerName(entry.id) }} · {{ name(entry.ability) }} · Lv.{{ entry.level }} / {{ entry.goal }}
            <span v-if="entry.goal > entry.level" class="text-destructive">
              · {{ l('needed') }} {{ Math.max(0, booksNeeded(entry) - Math.floor(entry.stock)) }}</span
            >
          </p>
        </div>
      </details>
      <details v-if="report.rejected">
        <summary class="cursor-pointer font-semibold">
          {{ l('stageDetails') }} · {{ zoneName(report.rejected) }}
        </summary>
        <p>{{ report.rejected.reasons.map(l).join(' · ') }}</p>
        <IroncowRowDetails :row="report.rejected" :config="config" />
      </details>
    </template>
    <template v-else-if="report.verified.length">
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="key in ['verified', 'quick']"
          :key="key"
          type="button"
          :class="tab === key ? 'button-primary' : 'button-secondary'"
          :aria-pressed="tab === key"
          @click="
            tab = key;
            limit = 12;
            opened = null;
          "
        >
          {{ l(key === 'quick' ? 'screened' : key) }} · {{ report[key].length }}
        </button>
        <span class="text-xs text-muted-foreground"
          >{{ l('excluded') }} {{ ranked.filter((r) => r.reasons.length).length }}</span
        >
      </div>
      <div v-if="pending && !running" class="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted p-3">
        <span role="status"
          >{{ l('untested') }} · {{ zoneName(pending) }} · {{ pending.changes.length }} {{ l('variant') }}</span
        >
        <button class="button-secondary" type="button" @click="emit('verify')">{{ l('verifyWinner') }}</button>
      </div>
      <IroncowSummary
        v-if="tab === 'verified' && !stale && !running && ranked[0] && !ranked[0].reasons.length"
        :row="ranked[0]"
        :runner-up="ranked[1]"
        :baseline="baselineFor(ranked[0])"
        :config="liveConfig"
      />
      <IroncowDiagnosis
        v-if="!stale && !running && ranked.length && ranked.every((row) => row.reasons.length)"
        :rows="ranked"
        :goal="config.goal"
        @adjust="emit('adjust', $event)"
      />
      <p class="text-xs text-muted-foreground">{{ l('costHint') }}</p>
      <div class="overflow-x-auto">
        <table class="w-full text-right text-xs tabular-nums">
          <thead>
            <tr class="border-b border-border text-muted-foreground">
              <th class="text-left">{{ l('zone') }}</th>
              <th v-for="key in columns" :key="key">{{ l(key) }}</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="(row, i) in ranked.slice(0, limit)" :key="row.zone.id + '-' + i">
              <tr class="border-b border-border" :class="i === 0 && !row.reasons.length ? 'bg-primary/5' : ''">
                <td class="text-left">
                  <button
                    type="button"
                    class="text-left font-semibold text-primary"
                    :aria-expanded="isOpen(row, i)"
                    @click="toggle(row, i)"
                  >
                    {{ isOpen(row, i) ? '▾' : '▸' }} {{ zoneName(row) }}
                  </button>
                  <div class="mt-1 text-muted-foreground">
                    {{ row.changes.length ? row.changes.length + ' ' + l('variant') : l('baseline') }}
                  </div>
                  <p v-if="row.reasons.length" class="text-destructive">{{ row.reasons.map(l).join(' · ') }}</p>
                  <p
                    v-else-if="
                      row.members.some(
                        (m) => (!config.subject || m.id === config.subject) && Object.keys(m.supply.missing).length,
                      )
                    "
                    class="text-destructive"
                  >
                    {{ l('shortage') }}
                  </p>
                </td>
                <td
                  v-for="key in columns"
                  :key="key"
                  :data-label="l(key)"
                  :class="key === columns[0] && 'font-semibold'"
                >
                  {{ metric(row, key) }}
                </td>
              </tr>
              <tr v-if="isOpen(row, i)" class="border-b border-border">
                <td :colspan="columns.length + 1" class="!whitespace-normal">
                  <IroncowRowDetails :row="row" :config="liveConfig" :baseline="baselineFor(row)" />
                  <button
                    v-if="!row.reasons.length && baselineFor(row)"
                    class="button-secondary"
                    type="button"
                    :disabled="stale || running"
                    @click="apply(row)"
                  >
                    {{ l('apply') }}
                  </button>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <button v-if="ranked.length > limit" class="button-secondary" type="button" @click="limit += 24">
        {{ l('showMore') }}
      </button>
    </template>
  </section>
</template>
<script setup>
import { computed, ref } from 'vue';
import { useIroncowText } from '../../composables/useIroncowText.js';
import { useSimulatorStore } from '../../../stores/simulatorStore.js';
import { applyIroncowRow } from '../../../services/ironcowOptimizer.js';
import { booksNeeded } from '../../../services/ironcowBookPlanner.js';
import { bookCompletionChance } from '../../../services/ironcowBookOdds.js';
import { rankIroncowRows } from '../../../services/ironcowMetrics.js';
import IroncowSummary from './IroncowSummary.vue';
import IroncowDiagnosis from './IroncowDiagnosis.vue';
import IroncowGrowthReport from './IroncowGrowthReport.vue';
import IroncowRowDetails from './IroncowRowDetails.vue';
import { pendingIroncowWinner } from '../../../services/ironcowSearch.js';
const props = defineProps({ report: Object, draft: Object, stale: Boolean, running: Boolean });
const emit = defineEmits(['verify', 'adjust']);
const { l, number, name, getActionName, getSkillName } = useIroncowText();
const store = useSimulatorStore();
const config = computed(() => props.report.config);
const route = config.value.goal === 'books';
const planning = route || config.value.goal === 'growth';
const bookGoals = computed(() => props.report.ledger.filter((entry) => entry.goal));
const oddsHours = ref([]);
function percent(p) {
  if (!Number.isFinite(p)) return '—';
  if (p > 0.9999) return '>99.99%';
  if (p > 0 && p < 0.0001) return '<0.01%';
  return number(100 * p, 2) + '%';
}
const tab = ref('verified'),
  limit = ref(12),
  opened = ref(null),
  message = ref('');
const liveConfig = computed(() =>
  props.stale
    ? config.value
    : {
        ...config.value,
        weights: props.draft.weights,
        quantity: props.draft.quantity,
        itemMode: props.draft.itemMode,
      },
);
const pending = computed(() => !props.stale && pendingIroncowWinner(props.report, liveConfig.value));
const ranked = computed(() => rankIroncowRows(props.report[tab.value], liveConfig.value));
const baselines = computed(
  () =>
    new Map(tab.value === 'verified' ? ranked.value.filter((r) => !r.changes.length).map((r) => [r.zone.id, r]) : []),
);
function baselineFor(row) {
  if (!row.changes.length) return null;
  // Zone IDs include the tier. Only compare samples from the same verification rounds.
  const baseline = baselines.value.get(row.zone.id);
  return baseline && baseline.sample.rounds === row.sample.rounds ? baseline : null;
}
const columns = computed(() => [
  ...(config.value.goal === 'supply' ? ['prepHours'] : []),
  ...(config.value.goal === 'items'
    ? [...(liveConfig.value.itemMode === 'mix' ? ['score'] : []), 'netItems', 'rawItems']
    : []),
  ...(config.value.goal === 'xp' ? ['netXp', 'rawXp', 'ratio'] : ['ratio', 'netXp', 'rawXp']),
  'kills',
  'deathRate',
]);
const playerName = (id) => props.report.party.find((p) => p.id === id)?.name;
const zoneName = (row) => getActionName(row.zone.targetHrid) + ' T' + row.zone.difficultyTier;
function isOpen(row, i) {
  if (opened.value !== null) return opened.value === row.sample;
  return i === 0 && ranked.value.length === 1;
}
function toggle(row, i) {
  opened.value = isOpen(row, i) ? false : row.sample;
}
function metric(r, key) {
  if (key === 'ratio' || key === 'prepHours') {
    if (r.reasons.includes('unknown') || !r.killsPerHour) return '—';
    if (key === 'prepHours') return r.production > 0 && r.production < 0.001 ? '<0.001' : number(r.production, 3);
    return r.combatSupplyRatio === Infinity ? l('free') : number(r.combatSupplyRatio, 3);
  }
  if (key === 'score' && r.reasons.length) return '—';
  return number(
    {
      score: r.score,
      rawItems: r.weightedPerHour,
      netItems: r.netItems,
      netXp: r.netXpPerHour,
      rawXp: r.xpPerHour,
      kills: r.killsPerHour,
      deathRate: r.deathsPerHour,
    }[key],
    key.includes('Items') || key === 'score' ? 5 : 2,
  );
}
function matchingBook(n) {
  return props.draft.books.find((b) => b.ability === n.ability)?.progress[n.id];
}
function initial(n) {
  return config.value.books.find((b) => b.ability === n.ability).progress[n.id];
}
// Checking one target makes the report stale. Keep other checks usable while protecting manual edits.
function editableBook(n) {
  const current = matchingBook(n);
  const saved = initial(n);
  return (
    current &&
    props.draft.memberIds.includes(n.id) &&
    ['level', 'into', 'goal'].every((key) => current[key] === saved[key]) &&
    (current.stock === saved.stock || current.stock === n.requiredStock)
  );
}
function collected(n) {
  return matchingBook(n)?.stock >= n.requiredStock;
}
function mark(n, checked) {
  matchingBook(n).stock = checked ? n.requiredStock : initial(n).stock;
}
function apply(row) {
  if (window.confirm(l('confirm'))) message.value = applyIroncowRow(store, row) ? 'applied' : 'notApplied';
}
</script>
<style scoped>
.book-report summary {
  padding-block: 0.375rem;
}
.book-report summary:hover {
  color: var(--primary);
}
td,
th {
  padding: 0.7rem 0.5rem;
  white-space: nowrap;
}
@media (max-width: 767px) {
  table,
  tbody {
    display: block;
  }
  thead {
    display: none;
  }
  tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: 0.4rem 0;
  }
  td {
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
    padding: 0.4rem;
  }
  td:first-child {
    grid-column: 1 / -1;
  }
  td[data-label]::before {
    content: attr(data-label);
    display: block;
    color: var(--muted-foreground);
    margin-bottom: 0.25rem;
  }
}
</style>
