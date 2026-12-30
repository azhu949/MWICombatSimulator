<template>
  <label class="growth-deadline mb-4 min-w-0">
    <span class="control-label">{{ l('deadlineInput') }}</span>
    <input
      id="ironcow-deadline"
      v-model.number="draft.deadline"
      type="number"
      step="any"
      min="0"
      class="control-input scroll-mt-24"
      :placeholder="l('any')"
      :aria-invalid="invalidDeadline || undefined"
    />
    <span v-if="invalidDeadline" role="alert" class="mt-1 block text-xs text-destructive">{{
      l('deadlineRange')
    }}</span>
  </label>
  <div ref="editor" class="col-span-full min-w-0 pb-4">
    <div class="growth-picker">
      <label>
        <span class="control-label">{{ l('forPlayer') }}</span>
        <select v-model="member" class="control-select" :disabled="!party.length">
          <option v-for="p in party" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <label>
        <span class="control-label">{{ l('milestone') }}</span>
        <select v-model="kind" class="control-select">
          <option v-for="type in ['gear', 'material', 'train', 'learn']" :key="type" :value="type">
            {{ kindName(type) }}
          </option>
        </select>
      </label>
      <div class="min-w-0">
        <p class="control-label">{{ l('addMilestone') }}</p>
        <IroncowPicker
          :key="kind"
          :options="options"
          :selected="[]"
          :label="l('addMilestone')"
          :disabled="disabled || !party.length"
          @add="add"
        />
      </div>
    </div>
    <p v-if="!party.length || !goals.length" role="status" class="mt-3 text-xs leading-5 text-muted-foreground">
      {{ l(party.length ? 'growthEmpty' : 'growthParty') }}
    </p>
    <template v-if="goals.length">
      <div class="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-2">
        <h3 class="font-semibold" aria-live="polite">{{ l('growthOrder') }} · {{ goals.length }}</h3>
        <p v-if="goals.length > 1" class="text-xs leading-5 text-muted-foreground">{{ l('growthHint') }}</p>
      </div>
      <ol :aria-label="l('growthOrder')">
        <li v-for="(g, i) in goals" :key="i" class="growth-goal scroll-mt-24 border-t border-border" tabindex="-1">
          <div class="flex min-w-0 items-baseline gap-3">
            <span class="min-w-5 text-right font-semibold tabular-nums text-muted-foreground">{{ i + 1 }}.</span>
            <div class="min-w-0 wrap-anywhere">
              <strong>{{ goalName(g) }}</strong>
              <p class="text-xs leading-5 text-muted-foreground">
                {{ player(g)?.name }} · {{ kindName(g.kind) }}
                <template v-if="g.kind !== 'gear' && player(g)"> · {{ startValue(g) }}</template>
              </p>
              <div v-if="!draft.memberIds.includes(g.id)" class="flex flex-wrap items-center gap-2 text-xs">
                <span role="alert" class="text-destructive">{{ l('growthAbsent') }}</span>
                <button
                  v-if="player(g)"
                  type="button"
                  class="min-h-8 font-semibold text-primary hover:underline"
                  @click="rejoin(g, i)"
                >
                  {{ l('growthRejoin') }}
                </button>
              </div>
            </div>
          </div>
          <label v-if="g.kind !== 'gear'" class="growth-value">
            <span class="text-xs">{{ l(g.kind === 'material' ? 'amount' : 'goal') }}</span>
            <input
              v-model.number="g.goal"
              class="control-input"
              type="number"
              min="1"
              required
              :max="maxGoal(g)"
              :aria-invalid="invalidGoal(g) || undefined"
              :aria-label="
                [i + 1, player(g)?.name, goalName(g), l(g.kind === 'material' ? 'amount' : 'goal')].join(' · ')
              "
            />
            <span v-if="invalidGoal(g)" role="alert" class="col-span-full text-xs text-destructive">
              {{
                g.kind === 'material'
                  ? l('growthCountError')
                  : t('common:ironcowOptimizer.growthLevelError', '', { max: maxBookLevel })
              }}
            </span>
          </label>
          <div class="growth-actions">
            <template v-if="goals.length > 1">
              <button
                type="button"
                class="button-secondary"
                :aria-label="l('moveUp') + ' ' + (i + 1)"
                :title="l('moveUp')"
                :disabled="i === 0"
                @click="move(i, -1)"
              >
                <ArrowUp class="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="button-secondary"
                :aria-label="l('moveDown') + ' ' + (i + 1)"
                :title="l('moveDown')"
                :disabled="i === goals.length - 1"
                @click="move(i, 1)"
              >
                <ArrowDown class="size-4" aria-hidden="true" />
              </button>
            </template>
            <button
              type="button"
              class="button-secondary"
              :aria-label="l('remove') + ' ' + (i + 1) + ' · ' + goalName(g)"
              :title="l('remove')"
              @click="remove(i)"
            >
              <X class="size-4" aria-hidden="true" />
            </button>
          </div>
        </li>
      </ol>
    </template>
  </div>
</template>
<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { ArrowUp, ArrowDown, X } from '@lucide/vue';
import { LEVEL_KEYS, itemDetailIndex, abilityBookInfoByAbilityHrid } from '../../../shared/gameDataIndex.js';
import { ironcowGrowthItems, gearSlots, initialStock } from '../../../services/ironcowSupply.js';
import { knownAbilities } from '../../../services/ironcowCandidates.js';
import { maxBookLevel } from '../../../services/ironcowBookPlanner.js';
import { useIroncowText } from '../../composables/useIroncowText.js';
import IroncowPicker from './IroncowPicker.vue';
const props = defineProps({ draft: Object, party: Array, players: Array, disabled: Boolean });
const { l, t, name, number, getSkillName } = useIroncowText();
const member = ref('');
const kind = ref('gear');
watch(
  () => props.party,
  (players) => {
    if (!players.some((p) => p.id === member.value)) member.value = players[0]?.id || '';
  },
  { immediate: true },
);
const kindName = (type) => l(type === 'gear' ? 'equip' : type);
const options = computed(() => {
  const keys =
    kind.value === 'train'
      ? LEVEL_KEYS
      : kind.value === 'learn'
        ? Object.keys(abilityBookInfoByAbilityHrid)
        : kind.value === 'gear'
          ? [...gearSlots.keys()]
          : [...ironcowGrowthItems()].filter((k) => !gearSlots.has(k) && !itemDetailIndex[k]?.abilityBookAbilityHrid);
  return keys.map((value) => ({ value, label: kind.value === 'train' ? getSkillName(value) : name(value) }));
});
function add(key) {
  const p = props.party.find((p) => p.id === member.value);
  if (!p) return;
  const current = kind.value === 'train' ? p.levels[key] : kind.value === 'learn' ? knownAbilities(p)[key] : 0;
  props.draft.growthGoals.push({ id: p.id, kind: kind.value, key, goal: Math.min(maxBookLevel, (current || 0) + 1) });
}

const goals = computed(() => props.draft.growthGoals);
const editor = ref(null);
const invalidDeadline = computed(() => props.draft.deadline !== '' && !(props.draft.deadline > 0));
const player = (g) => props.players.find((p) => p.id === g.id);
const goalName = (g) => (g.kind === 'train' ? getSkillName(g.key) : name(g.key));
const maxGoal = (g) => (g.kind === 'material' ? Number.MAX_SAFE_INTEGER : maxBookLevel);
const invalidGoal = (g) => !Number.isSafeInteger(g.goal) || g.goal < 1 || g.goal > maxGoal(g);
const startingStocks = computed(() => {
  const byPlayer = new Map();
  for (const g of goals.value) {
    if (g.kind === 'material' && !byPlayer.has(g.id) && props.draft.profiles[g.id]) {
      byPlayer.set(g.id, initialStock(props.draft.profiles[g.id]));
    }
  }
  return byPlayer;
});
function startValue(g) {
  if (g.kind === 'material') {
    const stock = startingStocks.value.get(g.id)?.[g.key] ?? 0;
    return l('growthStockStart') + ' ' + number(stock);
  }
  const p = player(g);
  const level = g.kind === 'train' ? p.levels[g.key] : knownAbilities(p)[g.key];
  return l('growthStart') + ' ' + (level || 0);
}

async function rejoin(g, i) {
  props.draft.memberIds.push(g.id);
  await nextTick();
  editor.value?.querySelectorAll('.growth-goal')[i]?.focus();
}
async function move(i, delta) {
  const list = goals.value;
  const dest = i + delta;
  list.splice(dest, 0, list.splice(i, 1)[0]);
  await nextTick();
  const buttons = editor.value?.querySelectorAll('.growth-actions')[dest]?.querySelectorAll('button');
  if (!buttons) return;
  const [up, down] = buttons;
  const preferred = delta < 0 ? up : down;
  (preferred.disabled ? (delta < 0 ? down : up) : preferred).focus();
}
async function remove(i) {
  goals.value.splice(i, 1);
  await nextTick();
  const buttons = editor.value?.querySelectorAll('.growth-actions button:last-child');
  (
    buttons?.[i] ??
    buttons?.[i - 1] ??
    editor.value?.querySelector('.growth-picker input:enabled, .growth-picker select:enabled')
  )?.focus();
}
</script>

<style scoped>
.growth-picker,
.growth-goal,
.growth-value {
  display: grid;
  gap: 0.5rem 1rem;
  align-items: center;
}
.growth-picker {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1.8fr);
  align-items: end;
}
.growth-picker label {
  min-width: 0;
}
.growth-goal {
  grid-template-columns: minmax(0, 1fr) minmax(13rem, auto) auto;
  padding-block: 0.75rem;
}
.growth-goal:last-child {
  padding-bottom: 0;
}
.growth-goal:focus {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
.growth-value {
  grid-template-columns: minmax(0, 1fr) 7rem;
  gap: 0.25rem 0.5rem;
  max-width: 16rem;
}
.growth-actions {
  grid-column: 3;
  display: flex;
  justify-self: end;
  gap: 0.375rem;
}
.growth-actions button {
  width: 2.25rem;
  padding: 0;
}
@container (width < 56rem) {
  .growth-deadline {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem 0.75rem;
  }
  .growth-deadline .control-label {
    margin-bottom: 0;
  }
  .growth-deadline input {
    width: 8rem;
  }
  .growth-picker {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    row-gap: 0.875rem;
  }
  .growth-picker > div {
    grid-column: 1/-1;
  }
}
@container (width < 46rem) {
  .growth-goal {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .growth-goal:has(.growth-value) > div:first-child {
    grid-column: 1/-1;
  }
  .growth-actions {
    grid-column: 2;
  }
}
@container (width < 31rem) {
  .growth-picker,
  .growth-goal {
    grid-template-columns: minmax(0, 1fr);
  }
  .growth-actions {
    grid-column: 1;
  }
  .growth-value {
    max-width: none;
  }
}
</style>
