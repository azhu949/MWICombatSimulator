<template>
  <div class="space-y-2 border-l-2 border-primary pl-3 text-sm" data-ironcow-summary>
    <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <strong class="text-base">{{ l('bestVerified') }} · {{ zone }}</strong>
      <span class="font-semibold tabular-nums text-primary">{{ metric }}</span>
      <span v-if="config.goal === 'xp'" class="tabular-nums"
        >{{ l('expectedXp') }} {{ number(row.xpPerHour * row.hours) }}</span
      >
      <span>{{ l('combat') }} {{ number(row.hours) }} h · {{ l('production') }} {{ number(row.production, 3) }} h</span>
      <span>{{ setup }}</span>
    </div>
    <div v-if="config.goal === 'items'" class="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums">
      <strong>{{ l('expectedDrops') }}</strong>
      <span v-for="key in config.items" :key="key" class="wrap-anywhere">
        {{ name(key) }} × {{ number(row.drops[key] || 0, 5) }}
      </span>
    </div>
    <div class="space-y-1 text-xs leading-5" data-ironcow-reason>
      <p>
        <strong>{{ l('whyFirst') }}</strong> · {{ l(reason) }}
        <template v-if="config.goal === 'items' && config.itemMode === 'mix'">
          ({{ l('preference') }} {{ 100 - config.quantity }}% · {{ l('quantity') }} {{ config.quantity }}%)
        </template>
      </p>
      <p v-if="row.changes.length && baseline">
        {{ l('vsCurrent') }} ·
        <template v-if="baseline.reasons.length"
          >{{ l('baselineExcluded') }} ({{ baseline.reasons.map(l).join(' / ') }})</template
        >
        <template v-else>
          {{ preparationChange }}
          <template v-if="config.goal !== 'supply'"> · {{ scoreChange }}</template>
        </template>
      </p>
    </div>
    <p v-if="row.deathsPerHour || row.oom" class="text-xs font-medium">
      {{ l('deathRate') }} {{ number(row.deathsPerHour, 3) }}<template v-if="row.oom"> · {{ l('mana') }}</template>
    </p>
    <div v-if="lines.length" class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0 flex-1 basis-56 space-y-1 break-words text-xs leading-5">
        <strong>{{ l('partyList') }}</strong>
        <p v-for="(line, i) in lines" :key="i">{{ line }}</p>
      </div>
      <button type="button" class="button-secondary" @click="copyList">{{ l('copyList') }}</button>
    </div>
    <p v-else class="text-xs text-muted-foreground">{{ l('noUse') }}</p>
    <p v-if="feedback" role="status" class="text-xs">{{ l(feedback) }}</p>
    <textarea
      v-if="feedback === 'manualCopy'"
      readonly
      class="control-input w-full"
      rows="5"
      :aria-label="l('partyList')"
      :value="text"
      @focus="$event.target.select()"
    />
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import { ironcowEndurance } from '../../../services/ironcowSupply.js';
import { useIroncowText } from '../../composables/useIroncowText.js';

const props = defineProps({ row: Object, config: Object, runnerUp: Object, baseline: Object });
const { l, getActionName, name, number } = useIroncowText();
const zone = computed(() => getActionName(props.row.zone.targetHrid) + ' T' + props.row.zone.difficultyTier);
const setup = computed(() =>
  props.row.changes.length ? props.row.changes.length + ' ' + l('variant') : l('baseline'),
);
const reason = computed(() => {
  const { row, runnerUp, config } = props;
  if (!runnerUp || runnerUp.reasons.length) return 'onlyEligible';
  if (row.score === runnerUp.score) {
    if (row.deathsPerHour < runnerUp.deathsPerHour) return 'fewerDeaths';
    if (row.netXpPerHour > runnerUp.netXpPerHour) return 'tieXp';
    return 'tiedFirst';
  }
  if (config.goal === 'supply') return 'leastPrep';
  if (config.goal === 'xp') return 'bestXp';
  return config.itemMode === 'mix' ? 'bestMix' : 'bestItems';
});
const preparationChange = computed(() => {
  const saved = props.baseline.production - props.row.production;
  if (saved === 0) return l('samePrep');
  const seconds = Math.abs(saved) * 3600;
  const duration =
    seconds >= 3600 ? number(seconds / 3600, 3) + ' h' : (seconds < 0.01 ? '<0.01' : number(seconds)) + ' s';
  return l(saved > 0 ? 'savedPrep' : 'morePrep') + ' ' + duration;
});
const scoreChange = computed(() => {
  const { row, baseline, config } = props;
  const key = config.goal === 'xp' ? 'netXp' : config.itemMode === 'mix' ? 'score' : 'netItems';
  const diff = row.score - baseline.score;
  const amount = Math.abs(diff) > 0 && Math.abs(diff) < 0.00001 ? '<0.00001' : number(Math.abs(diff), 5);
  return l(key) + ' ' + (diff < 0 ? '−' : diff > 0 ? '+' : '') + amount;
});
const metric = computed(() => {
  const { config, row } = props;
  if (config.goal === 'xp') return l('netXp') + ' ' + number(row.netXpPerHour);
  if (config.goal === 'items')
    return config.itemMode === 'mix'
      ? l('score') + ' ' + number(row.score)
      : l('netItems') + ' ' + number(row.netItems, 5);
  return l('combatShare') + ' ' + number(row.combatShare * 100) + '%';
});

// The score can refer to one character. Supplies always stay with the person using them.
const lines = computed(() => {
  const { row, config } = props;
  const { items } = ironcowEndurance(row);
  const result = [];
  for (const [i, member] of row.members.entries()) {
    const batch = config.profiles[member.id].batch;
    const details = [];
    const list = (label, entries) => {
      if (entries.length) details.push(l(label) + ' ' + entries.join(' / '));
    };
    const format = (key, amount) => name(key) + ' × ' + (amount > 0 && amount < 0.0001 ? '<0.0001' : number(amount, 4));
    const used = items.filter((entry) => entry.id === member.id);
    if (batch) {
      list(
        'toPrepare',
        used.filter((e) => e.count != null && e.shortage > 0).map((e) => format(e.key, e.shortage)),
      );
      list(
        'checkStock',
        used.filter((e) => e.count == null).map((e) => format(e.key, e.needed)),
      );
      if (used.length && !details.length) details.push(l('stockReady'));
    } else {
      list(
        'expectedUse',
        used.map((e) => format(e.key, e.needed)),
      );
    }
    list(
      batch ? 'beforeCombat' : 'shortage',
      Object.entries(member.supply.missing).map(([key, amount]) => format(key, amount)),
    );
    list('unknown', member.supply.unknown.map(name));
    list(
      'teaUsed',
      Object.entries(member.supply.teas).map(([key, amount]) => format(key, amount)),
    );
    if (details.length || items.length) result.push(row.party[i].name + ' · ' + (details.join(' · ') || l('noUse')));
  }
  return result;
});
const text = computed(() =>
  [zone.value + ' · ' + l('combat') + ' ' + number(props.row.hours) + ' h · ' + setup.value, ...lines.value].join('\n'),
);
const feedback = ref('');
watch(text, () => {
  feedback.value = '';
});

async function copyList() {
  const value = text.value;
  try {
    await navigator.clipboard.writeText(value);
    if (value === text.value) feedback.value = 'listCopied';
  } catch {
    if (value === text.value) feedback.value = 'manualCopy';
  }
}
</script>
