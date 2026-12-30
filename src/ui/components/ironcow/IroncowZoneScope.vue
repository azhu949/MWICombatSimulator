<template>
  <div
    v-show="!collapsed"
    class="min-w-0 gap-3"
    :class="compact ? ['supply-zones', { single }] : 'flex flex-wrap items-end'"
  >
    <label class="min-w-0 flex-1 basis-36">
      <span class="control-label">{{ l('zones') }}</span>
      <select
        id="ironcow-zone-scope"
        ref="scopeSelect"
        class="control-select"
        :value="single ? 'one' : draft.scope"
        @change="setScope($event.target.value)"
      >
        <option v-for="key in ['group', 'solo', 'both', 'one']" :key="key" :value="key">{{ l(key) }}</option>
      </select>
    </label>
    <template v-if="single">
      <label class="min-w-0 flex-[2_1_10rem]">
        <span class="control-label">{{ l('zone') }}</span>
        <select class="control-select" :value="draft.zones[0]" @change="choose($event.target.value, draft.minTier)">
          <optgroup v-for="(list, group) in groups" :key="group" :label="l(group)">
            <option v-for="id in list" :key="id" :value="id">{{ getActionName(id) }}</option>
          </optgroup>
        </select>
      </label>
      <label class="w-20">
        <span class="control-label">{{ l('tier') }}</span>
        <select
          class="control-select"
          :value="draft.minTier"
          @change="choose(draft.zones[0], Number($event.target.value))"
        >
          <option v-for="tier in tiers.get(draft.zones[0])" :key="tier" :value="tier">T{{ tier }}</option>
        </select>
      </label>
    </template>
    <slot v-else />
    <button v-if="history.length && !showSourceActions" type="button" class="button-secondary" @click="restore">
      {{ l('restoreRange') }}
    </button>
  </div>
  <div
    v-if="targets.length"
    ref="sourcePanel"
    :class="compact && (collapsed ? 'pb-4' : 'pt-3')"
    :tabindex="collapsed ? -1 : undefined"
    class="col-span-full flex min-w-0 flex-wrap items-start gap-2 break-words text-xs leading-5"
    data-ironcow-sources
  >
    <div class="min-w-0 flex-1 basis-60">
      <p v-if="missing.length" role="status" class="font-medium text-destructive">
        {{ l('outsideScope') }} · {{ missing.map(name).join(' / ') }}
      </p>
      <details v-if="sources.length">
        <summary class="cursor-pointer font-semibold">
          {{ l('dropSources') }} · {{ sources.length }}
          <span class="ml-1 font-normal text-muted-foreground">{{ l('anyTarget') }}</span>
        </summary>
        <ul class="mt-1 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <li v-for="source in sources" :key="source.id">
            <strong>{{ getActionName(source.id) }}</strong> · {{ source.items.join(' / ') }}
          </li>
        </ul>
      </details>
    </div>
    <button v-if="showSourceActions && history.length" type="button" class="button-secondary" @click="restore">
      {{ l('restoreRange') }}
    </button>
    <button v-if="canExpand" type="button" class="button-secondary max-w-full whitespace-normal" @click="expand">
      {{ l('allSources') }}
    </button>
  </div>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { useIroncowText } from '../../composables/useIroncowText.js';
import { groupZoneHrids, soloZoneHrids } from '../../../shared/gameDataIndex.js';
import { buildZoneDropAvailabilityIndex } from '../../../services/advisorDropItems.js';
import { ironcowZones } from '../../../services/ironcowSearch.js';

const props = defineProps({
  draft: Object,
  home: Object,
  matches: Array,
  targets: Array,
  compact: Boolean,
  collapsed: Boolean,
});
const { l, getActionName, name } = useIroncowText();
const fullRange = { scope: 'both', zones: [], minTier: 0, maxTier: 5 };
const tiers = new Map();
for (const { targetHrid, difficultyTier } of ironcowZones(fullRange)) {
  if (!tiers.has(targetHrid)) tiers.set(targetHrid, []);
  tiers.get(targetHrid).push(difficultyTier);
}
const groups = {
  group: groupZoneHrids.filter((key) => tiers.has(key)),
  solo: soloZoneHrids.filter((key) => tiers.has(key)),
};
const scopeSelect = ref(null);
const sourcePanel = ref(null);
const showSourceActions = computed(() => props.compact && props.targets.length > 0);
function focusRange() {
  nextTick(() => (props.collapsed ? sourcePanel : scopeSelect).value?.focus());
}
const history = ref([]);
const canExpand = computed(() => ironcowZones(fullRange, props.targets).length > props.matches.length);
// Show only tiers the search will simulate. Different items can unlock at different tiers on the same map.
const coverage = computed(() => {
  const drops = buildZoneDropAvailabilityIndex();
  const covered = new Set();
  const zones = new Map();
  for (const { targetHrid, difficultyTier } of props.matches) {
    if (!zones.has(targetHrid)) zones.set(targetHrid, []);
    zones.get(targetHrid).push(difficultyTier);
  }
  const sources = [];
  for (const [id, levels] of zones) {
    const items = [];
    for (const key of props.targets) {
      const gate = drops.get(id)?.get(key);
      const valid = levels.filter((tier) => tier >= gate);
      if (!valid.length) continue;
      covered.add(key);
      const low = Math.min(...valid),
        high = Math.max(...valid);
      items.push(name(key) + ' T' + low + (low === high ? '' : '–' + high));
    }
    sources.push({ id, items });
  }
  return { sources, missing: props.targets.filter((key) => !covered.has(key)) };
});
const sources = computed(() => coverage.value.sources);
const missing = computed(() => coverage.value.missing);
const single = computed(
  () =>
    // A one-zone, one-tier multi-select must stay editable until the user chooses the shortcut.
    (!props.compact || history.value.length > 0) &&
    props.draft.zones.length === 1 &&
    props.draft.minTier === props.draft.maxTier &&
    tiers.get(props.draft.zones[0])?.includes(props.draft.minTier),
);
watch(
  () => props.draft,
  () => {
    history.value = [];
  },
);
const expanded = computed(() => {
  const d = props.draft;
  return d.scope === 'both' && !d.zones.length && d.minTier === 0 && d.maxTier === 5;
});
watch([single, expanded], ([one, all]) => {
  if (!one && !all) history.value = [];
});

function remember() {
  const { zones, scope, minTier, maxTier } = props.draft;
  // Keep the original custom range and the last shortcut, even after repeated switches.
  const first = history.value[0];
  const range = { zones: [...zones], scope, minTier, maxTier };
  history.value = first && !sameRange(first, range) ? [first, range] : [range];
}

function sameRange(a, b) {
  return (
    a.scope === b.scope &&
    a.minTier === b.minTier &&
    a.maxTier === b.maxTier &&
    a.zones.length === b.zones.length &&
    a.zones.every((id, i) => id === b.zones[i])
  );
}

function expand() {
  remember();
  Object.assign(props.draft, fullRange, { zones: [] });
  focusRange();
}

function choose(id, tier) {
  const choices = tiers.get(id);
  if (!choices) return;
  const selected = choices.includes(tier) ? tier : choices[0];
  Object.assign(props.draft, {
    zones: [id],
    scope: groups.solo.includes(id) ? 'solo' : 'group',
    minTier: selected,
    maxTier: selected,
  });
}

function restore() {
  Object.assign(props.draft, history.value.pop());
  focusRange();
}

function setScope(scope) {
  const { draft, home } = props;
  if (scope === 'one') {
    const { zones, scope: original, minTier } = draft;
    remember();
    if (props.targets.length && props.matches.length) {
      const match = props.matches[0];
      choose(match.targetHrid, match.difficultyTier);
      return;
    }
    const existing = zones.find((key) => tiers.has(key));
    const homeId =
      home.mode === 'zone' && home.runScope === 'single' && !home.useDungeon && tiers.has(home.zoneHrid)
        ? home.zoneHrid
        : null;
    choose(
      existing || homeId || (groups[original] || groups.group)[0],
      existing || !homeId ? minTier : home.difficultyTier,
    );
  } else {
    if (single.value && history.value.length) restore();
    else if (single.value) Object.assign(draft, { minTier: 0, maxTier: 5 });
    history.value = [];
    if (draft.scope !== scope || draft.zones.length) Object.assign(draft, { scope, zones: [] });
  }
}
</script>

<style scoped>
.supply-zones {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: minmax(10rem, 1fr) minmax(15rem, 2fr) minmax(13rem, 1fr);
  align-items: start;
}
.supply-zones.single {
  grid-template-columns: minmax(10rem, 1fr) minmax(12rem, 2fr) auto auto;
  align-items: end;
}
@container (width < 34rem) {
  .supply-zones {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container (width < 44rem) {
  .supply-zones.single {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .supply-zones.single > :first-child,
  .supply-zones.single > button {
    grid-column: 1 / -1;
  }
}
@container (34rem <= width < 56rem) {
  .supply-zones:not(.single) {
    display: contents;
  }
}
</style>
