<template>
  <div class="space-y-3 py-3 text-left text-sm font-normal">
    <div class="flex flex-wrap gap-x-5 gap-y-2 tabular-nums">
      <span>{{ l('combat') }} {{ number(row.hours) }} h</span>
      <span>{{ l('production') }} {{ number(row.production) }} h</span>
      <span>{{ l('total') }} {{ number(row.total) }} h</span>
      <span v-if="!config.subject">{{ l('labor') }} {{ number(row.labor) }} h</span>
      <span v-if="row.oom" class="font-semibold text-destructive">{{ l('mana') }}</span>
    </div>
    <div v-if="!config.subject && !config.serial && row.production > 0" class="text-xs">
      {{ l('longest') }} ·
      {{
        row.members
          .filter((m) => m.supply.hours === row.production)
          .map((m) => playerName(m.id))
          .join(' / ')
      }}
    </div>
    <div v-if="row.rounds?.length" class="flex flex-wrap gap-x-5 gap-y-1 text-xs tabular-nums">
      <strong>{{ l(row.rounds.length > 1 ? 'roundRange' : 'verifiedRounds') }} · {{ row.rounds.length }}</strong>
      <template v-if="row.rounds.length > 1">
        <span v-for="[key, values] in ranges" :key="key">
          {{ l(key) }} {{ number(Math.min(...values), 4) }}–{{ number(Math.max(...values), 4) }}
        </span>
      </template>
    </div>
    <div v-if="baseline" class="flex flex-wrap gap-x-5 gap-y-1 rounded-md bg-muted p-2 text-xs tabular-nums">
      <strong>{{ l('vsCurrent') }}</strong>
      <span v-if="baseline.reasons.length">{{ l('excluded') }} · {{ baseline.reasons.map(l).join(' / ') }}</span>
      <template v-else-if="!row.reasons.includes('unknown')">
        <span v-if="config.goal === 'items'"
          >{{ l('netItems') }} {{ delta(row.netItems, baseline.netItems, true) }}</span
        >
        <span>{{ l('netXp') }} {{ delta(row.netXpPerHour, baseline.netXpPerHour, true) }}</span>
        <span>{{ l('production') }} {{ delta(row.production, baseline.production) }} h</span>
        <span>{{ l('deathRate') }} {{ delta(row.deathsPerHour, baseline.deathsPerHour) }}</span>
      </template>
    </div>
    <div v-if="hasBatch" class="space-y-1">
      <strong>{{ l('endurance') }} · </strong>
      <span v-if="!endurance.items.length">{{ l('noUse') }}</span>
      <span v-else-if="endurance.hours == null">{{ l('unknownStock') }}</span>
      <template v-else>
        <strong class="text-primary">{{ number(endurance.hours) }} h</strong>
        <span>
          · {{ l('firstEmpty') }}
          {{ endurance.bottlenecks.map((b) => playerName(b.id) + ' ' + name(b.key)).join(' / ') }}</span
        >
      </template>
      <p class="text-xs text-muted-foreground">{{ l('enduranceHint') }}</p>
    </div>
    <div v-for="item in config.items" :key="item">
      {{ name(item) }} × {{ number(row.drops[item] || 0, 4) }} · {{ l('perCombat') }}
      {{ number((row.drops[item] || 0) / row.hours, 5) }} · {{ l('perTotal') }}
      {{ number((row.drops[item] || 0) / row.total, 5) }}
    </div>
    <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      <div
        v-for="(member, index) in row.members"
        :key="member.id"
        class="min-w-0 space-y-2 rounded-md border border-border p-3 text-xs leading-5"
      >
        <strong class="text-sm">{{ row.party[index].name }} · {{ number(member.supply.hours) }} h</strong>
        <span class="ml-2">{{ l('fatalRounds') }} {{ member.fatalRounds || 0 }}/{{ row.sample.rounds }}</span>
        <span class="ml-2" :class="member.oom ? 'text-destructive' : ''"
          >{{ l('mana') }} {{ member.oom }}/{{ row.sample.rounds }}</span
        >
        <p>
          {{ l('deathRate') }} {{ number(member.deaths / row.hours) }} · {{ l('rawXp') }}
          {{ number(xp(member) / row.hours) }}
        </p>
        <p>
          {{ l('perCombat') }} · {{ l('food') }} {{ number(member.supply.foodSeconds / row.hours) }} s ·
          {{ l('drinks') }} {{ number(member.supply.drinkSeconds / row.hours) }} s · {{ l('precursor') }}
          {{ number(member.supply.precursorSeconds / row.hours) }} s
        </p>
        <div v-if="config.profiles[member.id].batch" class="space-y-1 border-t border-border pt-1 tabular-nums">
          <strong>{{ l('readyStock') }}</strong>
          <p v-if="!Object.keys(member.supply.consumed).length">{{ l('noUse') }}</p>
          <div v-for="item in endurance.items.filter((i) => i.id === member.id)" :key="item.key">
            <p class="flex flex-wrap justify-between gap-x-2 font-medium">
              <span>{{ name(item.key) }}</span>
              <span>{{ item.hours == null ? l('unfilled') : number(item.hours) + ' h' }}</span>
            </p>
            <p>
              {{ l('stock') }} {{ item.count == null ? '—' : number(item.count) }} · {{ number(item.rate, 3) }}/h ·
              <template v-if="item.count == null">{{ l('checkStock') }} {{ number(item.needed) }}</template>
              <template v-else>{{ l('toPrepare') }} {{ number(item.shortage) }}</template>
            </p>
          </div>
        </div>
        <p v-for="item in config.items" :key="item">
          {{ name(item) }} × {{ number(member.drops[item] || 0, 4) }} ·
          {{ number((member.drops[item] || 0) / row.hours, 5) }}/h
        </p>
        <p v-if="member.supply.temporary" class="text-muted-foreground">{{ l('temporaryUsed') }}</p>
        <p v-for="(amount, key) in member.supply.teas" :key="'tea' + key">
          {{ l('teaUsed') }} · {{ name(key) }} × {{ number(amount, 3) }}
        </p>
        <p v-for="key in member.supply.forbidden" :key="'ban' + key" class="text-destructive">
          {{ l('forbidden') }} · {{ name(key) }}
        </p>
        <p v-for="key in member.supply.unknown" :key="key" class="text-destructive">
          {{ l(member.supply.locked.includes(key) ? 'lockedRecipe' : 'unknown') }} · {{ name(key) }}
        </p>
        <p v-for="(amount, key) in member.supply.missing" :key="key" class="font-semibold text-destructive">
          {{ l(config.profiles[member.id].batch ? 'beforeCombat' : 'shortage') }} · {{ name(key) }} ×
          {{ number(amount, 4) }} ({{ number(amount / row.hours, 5) }}/h)
        </p>
        <div v-if="config.goal === 'books' || config.goal === 'growth'">
          <strong>{{ l('planned') }}</strong>
          <p>
            {{ describe('gear', row.party[index].equipment.weapon) }} ·
            {{
              row.party[index].abilities
                .filter((a) => a.abilityHrid)
                .map((a) => describe('abilities', a))
                .join(' / ')
            }}
          </p>
        </div>
        <p>
          <strong>{{ l('supplies') }}</strong> ·
          {{
            Object.entries(member.supply.consumed)
              .map(([k, n]) => name(k) + ' × ' + number(n))
              .join(' / ') || l('empty')
          }}
        </p>
        <details v-if="Object.keys(member.supply.actions).length">
          <summary class="cursor-pointer text-primary">{{ l('actions') }}</summary>
          <p v-for="(action, key) in member.supply.actions" :key="key">
            {{ name(key) }} × {{ number(action.count) }} · {{ number(action.seconds / 3600, 3) }} h ·
            {{ l(action.source) }}
          </p>
        </details>
        <div
          v-for="(change, i) in row.changes.filter((c) => c.id === member.id)"
          :key="i"
          class="break-words border-t border-border pt-1"
        >
          <strong>{{ label(change) }}</strong>
          {{ describe(change.kind, change.from) }} → {{ describe(change.kind, change.to) }}
        </div>
      </div>
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue';
import { rankIroncowRows } from '../../../services/ironcowMetrics.js';
import { ironcowEndurance } from '../../../services/ironcowSupply.js';
import { useIroncowText } from '../../composables/useIroncowText.js';
const props = defineProps({ row: Object, config: Object, baseline: Object });
const { l, number, name, describe, getEquipmentSlotName } = useIroncowText();
const hasBatch = computed(() => props.row.members.some((m) => props.config.profiles[m.id].batch));
const ranges = computed(() => {
  const fields = [
    ['netXp', 'netXpPerHour'],
    ['kills', 'killsPerHour'],
    ['deathRate', 'deathsPerHour'],
  ];
  if (props.config.goal === 'items') fields.unshift(['netItems', 'netItems']);
  const rounds = rankIroncowRows(props.row.rounds, props.config);
  return fields.map(([key, field]) => [key, rounds.map((r) => r[field])]);
});
const endurance = computed(() => ironcowEndurance(props.row));
const playerName = (id) => props.row.party.find((p) => p.id === id)?.name;
function delta(current, previous, relative = false) {
  const percent = relative && previous > 0;
  const value = percent ? (100 * (current - previous)) / previous : current - previous;
  return (value > 0 ? '+' : '') + number(value, percent ? 2 : 5) + (percent ? '%' : '');
}
function xp(member) {
  return props.config.xpSkill
    ? member.xp[props.config.xpSkill] || 0
    : Object.values(member.xp).reduce((a, b) => a + b, 0);
}
function label(change) {
  if (change.kind === 'gear') return getEquipmentSlotName(change.slot);
  if (change.kind === 'trigger') return name(change.key) + ' · ' + l('trigger');
  return l(change.kind) + (change.kind === 'talismans' ? '' : ' ' + (change.slot + 1));
}
</script>
