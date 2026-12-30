<template>
  <div class="growth-report space-y-3">
    <div class="flex flex-wrap items-baseline gap-x-5 gap-y-2 border-l-2 border-primary pl-3 tabular-nums">
      <strong class="text-base text-primary">{{ l('routeTotal') }} {{ number(report.elapsed, 3) }} h</strong>
      <strong>{{ l('finished') }} {{ report.completed }} / {{ config.growthGoals.length }}</strong>
    </div>
    <div v-if="report.error" class="space-y-1 rounded-md bg-muted p-3">
      <strong>{{ l('growthPending') }} · {{ goalText(report.completed + 1) }}</strong>
      <p v-if="report.needs?.length">{{ l('remaining') }} · {{ describeNeeds(report.needs) }}</p>
      <p v-if="report.blocked?.length">{{ report.blocked.map(name).join(' / ') }}</p>
      <p v-if="report.pendingHours">{{ l('production') }} {{ number(report.pendingHours, 3) }} h</p>
      <p v-for="(_, i) in config.growthGoals.slice(report.completed + 1)" :key="i" class="text-xs">
        {{ goalText(report.completed + 2 + i) }}
      </p>
      <details v-if="report.rejected">
        <summary>{{ l('stageDetails') }} · {{ zoneName(report.rejected) }}</summary>
        <p>{{ report.rejected.reasons.map(l).join(' · ') }}</p>
        <IroncowRowDetails :row="report.rejected" :config="config" />
      </details>
    </div>
    <p class="text-xs leading-5 text-muted-foreground">{{ l('growthNote') }}</p>
    <article v-for="stage in stages" :key="stage.id" class="space-y-2 border-t border-border pt-3">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 class="font-semibold">{{ goalText(stage.id) }}</h4>
        <span class="text-xs tabular-nums text-muted-foreground">
          {{ l('growthDuration') }} {{ number(stage.elapsed - stage.start, 3) }} h · {{ l('elapsed') }}
          {{ number(stage.elapsed, 3) }} h
        </span>
      </div>
      <div v-for="(step, i) in stage.legs" :key="i" class="space-y-1">
        <strong>{{ zoneName(step.leg) }} · {{ number(step.leg.total, 3) }} h</strong>
        <p class="text-xs leading-5">{{ l('growthSwitch') }} · {{ describeNeeds(step.needs) }}</p>
        <details class="text-xs">
          <summary>
            {{ l('legDetails') }} · {{ l('production') }} {{ number(step.leg.production, 3) }} h
            <template v-if="stage.legs.length > 1"> · {{ l('elapsed') }} {{ number(step.elapsed, 3) }} h</template>
            <template v-if="step.leg.deathsPerHour">
              · {{ l('deathRate') }} {{ number(step.leg.deathsPerHour) }}</template
            >
            <template v-if="step.leg.oom"> · {{ l('mana') }}</template>
          </summary>
          <IroncowRowDetails :row="step.leg" :config="config" :baseline="step.baseline" />
        </details>
      </div>
      <details v-if="stage.craft && Object.keys(stage.craft.actions).length" class="text-xs leading-5">
        <summary>{{ l('actions') }} · {{ number(stage.craft.hours, 3) }} h</summary>
        <p v-for="(a, key) in stage.craft.actions" :key="key">
          {{ name(key) }} × {{ number(a.count) }} · {{ number(a.seconds) }} s
        </p>
        <p v-for="(n, key) in stage.craft.teas" :key="key">{{ l('teaUsed') }} · {{ name(key) }} × {{ number(n) }}</p>
      </details>
      <p v-if="stage.id <= report.completed" class="text-xs font-medium text-primary">
        {{ l(stage.changed || stage.legs.length ? 'milestoneDone' : 'reached') }}
      </p>
    </article>
  </div>
</template>
<script setup>
import { computed } from 'vue';
import { useIroncowText } from '../../composables/useIroncowText.js';
import IroncowRowDetails from './IroncowRowDetails.vue';

const props = defineProps({ report: Object });
const config = computed(() => props.report.config);
const { l, name, number, getSkillName, getActionName } = useIroncowText();

// One goal can require several zones before its final crafting or level check.
const stages = computed(() => {
  const list = [];
  for (const step of props.report.steps) {
    let stage = list.at(-1);
    if (stage?.id !== step.stage) {
      stage = { id: step.stage, start: stage?.elapsed ?? 0, legs: [] };
      list.push(stage);
    }
    stage.elapsed = step.elapsed;
    if (step.leg) stage.legs.push(step);
    else {
      stage.craft = step.craft;
      stage.changed = step.changed;
    }
  }
  return list;
});
function zoneName(row) {
  return getActionName(row.zone.targetHrid) + ' T' + row.zone.difficultyTier;
}
function goalText(stage) {
  const g = config.value.growthGoals[stage - 1];
  const player = props.report.party.find((p) => p.id === g.id);
  const label = g.kind === 'train' ? getSkillName(g.key) : name(g.key);
  const target = g.kind === 'material' ? ' × ' + number(g.goal) : g.kind === 'gear' ? '' : ' Lv.' + g.goal;
  return [stage, player.name, l(g.kind === 'gear' ? 'equip' : g.kind), label + target].join(' · ');
}
function describeNeeds(needs) {
  return needs
    .map((n) =>
      n.skill ? getSkillName(n.skill) + ' +' + number(n.amount) + ' XP' : name(n.item) + ' × ' + number(n.amount, 4),
    )
    .join(' / ');
}
</script>
<style scoped>
.growth-report summary {
  cursor: pointer;
  padding-block: 0.375rem;
  font-weight: 600;
}
.growth-report summary:hover {
  color: var(--primary);
}
</style>
