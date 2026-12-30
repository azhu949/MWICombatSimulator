<template>
  <div v-if="issues.length" class="space-y-2 border-l-2 border-destructive pl-3" data-ironcow-diagnosis>
    <p role="status" class="font-semibold">{{ l(planning ? 'stageIssue' : 'notRanked') }}</p>
    <div v-for="{ reason, count } in issues" :key="reason" class="text-xs leading-5">
      <strong
        >{{ l(reason) }}<template v-if="!planning"> · {{ count }} / {{ rows.length }}</template></strong
      >
      <p>{{ l('fix_' + reason) }}</p>
    </div>
    <div class="flex flex-wrap gap-2">
      <button
        v-for="target in actions"
        :key="target"
        type="button"
        class="button-secondary max-w-full whitespace-normal"
        @click="emit('adjust', target)"
      >
        {{ l(target) }}
      </button>
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue';
import { useIroncowText } from '../../composables/useIroncowText.js';

const props = defineProps({ rows: Array, goal: String });
const emit = defineEmits(['adjust']);
const { l } = useIroncowText();
const planning = computed(() => ['books', 'growth'].includes(props.goal));
const issues = computed(() => {
  const counts = new Map();
  for (const row of props.rows) {
    for (const reason of new Set(row.reasons)) counts.set(reason, (counts.get(reason) || 0) + 1);
  }
  // A failed encounter can also mean zero drops and XP. Put the cause before those symptoms on ties.
  const targets = {
    noKills: 'zones',
    unknown: 'profiles',
    forbidden: 'profiles',
    shortage: 'profiles',
    deaths: 'filters',
    mana: 'filters',
    minimum: 'filters',
    xpLoss: 'filters',
    deathIncrease: 'filters',
    noXp: props.goal === 'xp' ? 'skill' : 'profiles',
    noDrops: 'zones',
  };
  return Object.entries(targets)
    .filter(([reason]) => counts.has(reason))
    .map(([reason, target]) => ({ reason, count: counts.get(reason), target }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
});
const actions = computed(() => [...new Set(issues.value.map((issue) => issue.target))]);
</script>
