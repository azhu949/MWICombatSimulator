<template>
  <section ref="page" class="space-y-4 text-sm ironcow supply-page">
    <IroncowOptimizerLayout :goal="draft.goal" :saved="saved">
      <p v-if="feedback === 'restoredPlan'" ref="restoreNotice" role="status" tabindex="-1" class="scroll-mt-20">
        {{ l(feedback) }}
      </p>
      <fieldset
        v-show="items || xp || planning || settingsOpen"
        id="ironcow-conditions"
        :disabled="running"
        class="min-w-0 surface-panel supply-form"
      >
        <IroncowItems v-if="items" :draft="draft" :disabled="running" :invalid="issue === 'weights'" />
        <div v-else-if="xp" class="col-span-full flex flex-wrap items-center gap-x-6 gap-y-2 pb-4">
          <label class="min-w-0 flex-1 basis-56">
            <span class="control-label">{{ l('skill') }}</span>
            <select ref="xpSkill" v-model="draft.xpSkill" class="control-select scroll-mt-24">
              <option value="">{{ l('totalXp') }}</option>
              <option v-for="key in LEVEL_KEYS" :key="key" :value="key">{{ getSkillName(key) }}</option>
            </select>
          </label>
          <div class="min-w-0 grow-[2] basis-72 text-xs leading-5">
            <p class="font-semibold wrap-anywhere">{{ l('subject') }} · {{ filterSummary.subjectName }}</p>
            <p class="text-muted-foreground">{{ l('xpRateHint') }}</p>
          </div>
        </div>
        <div v-show="planning || settingsOpen" class="party-options min-w-0">
          <strong class="control-label">
            {{ l('party') }} · {{ party.length }} / {{ books ? 3 : simulator.players.length }}
          </strong>
          <div class="party-list">
            <label
              v-for="player in simulator.players"
              :key="player.id"
              class="flex min-w-0 items-center gap-1.5 break-words"
            >
              <input
                type="checkbox"
                v-model="draft.memberIds"
                :value="player.id"
                :disabled="books && party.length >= 3 && !draft.memberIds.includes(player.id)"
                @change="checkSubject"
              />
              <span class="min-w-0 wrap-anywhere">{{ player.name }}</span>
            </label>
          </div>
        </div>
        <IroncowBooks
          v-if="books"
          :draft="draft"
          :players="simulator.players"
          :party="party"
          :disabled="running"
          :invalid="issue === 'bookRange'"
        />
        <IroncowGrowth
          v-else-if="growth"
          :draft="draft"
          :party="party"
          :players="simulator.players"
          :disabled="running"
        />
        <div class="contents">
          <div v-if="!planning" v-show="settingsOpen">
            <label class="control-label" for="ironcow-hours">{{ l('hours') }}</label>
            <div class="hour-presets">
              <input
                id="ironcow-hours"
                type="number"
                min="0"
                step="any"
                v-model.number="draft.hours"
                :aria-invalid="!(draft.hours > 0) ? true : undefined"
                class="control-input"
              />
              <button
                v-for="h in [8, 12, 24, 48]"
                type="button"
                :key="h"
                class="min-h-9 rounded-md border px-2 text-xs"
                :aria-pressed="draft.hours === h"
                :class="draft.hours === h ? 'border-primary bg-primary/5 font-semibold text-primary' : 'border-border'"
                @click="draft.hours = h"
              >
                {{ h }} h
              </button>
            </div>
          </div>
          <IroncowZoneScope
            :draft="draft"
            :home="simulator.simulationSettings"
            :matches="matches"
            :targets="targets"
            compact
            :collapsed="!settingsOpen"
          >
            <IroncowZonePicker compact :draft="draft" :disabled="running" />
            <div class="grid grid-cols-2 gap-3">
              <label v-for="field in ['minTier', 'maxTier']" :key="field">
                <span class="control-label">{{ l(field) }}</span>
                <select v-model="draft[field]" class="control-select" :aria-invalid="draft.minTier > draft.maxTier">
                  <option v-for="tier in [0, 1, 2, 3, 4, 5]" :key="tier" :value="tier">T{{ tier }}</option>
                </select>
              </label>
            </div>
          </IroncowZoneScope>
        </div>
        <details v-show="settingsOpen" class="border-t border-border">
          <summary class="cursor-pointer font-semibold">
            <Settings2 class="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{{ l('simulation') }}</span>
            <span class="text-xs font-normal text-muted-foreground">{{ roundSummary }}</span>
            <ChevronDown class="size-4 text-muted-foreground" aria-hidden="true" />
          </summary>
          <div class="supply-numbers">
            <label v-for="(range, field) in simulationRanges" :key="field">
              <span class="control-label">{{ l(field) }}</span>
              <input
                type="number"
                v-model.number="draft[field]"
                :min="range[0]"
                :max="range[1]"
                required
                class="control-input"
              />
            </label>
          </div>
          <p class="mt-3 text-xs leading-5 text-muted-foreground">{{ l('supplySearch') }} {{ l('extraHint') }}</p>
        </details>
        <details v-show="settingsOpen" ref="limits" class="border-t border-border">
          <summary class="cursor-pointer font-semibold">
            <SlidersHorizontal class="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{{ l('filters') }}</span>
            <span class="text-xs font-normal text-muted-foreground">{{ filterSummary.text }}</span>
            <ChevronDown class="size-4 text-muted-foreground" aria-hidden="true" />
          </summary>
          <div class="supply-limits">
            <div :class="items || xp ? 'contents' : 'grid gap-3 supply-subject'">
              <label v-if="!planning"
                ><span class="control-label">{{ l('subject') }}</span>
                <select class="control-select" v-model="draft.subject">
                  <option value="">{{ l('all') }}</option>
                  <option v-for="p in party" :key="p.id" :value="p.id">{{ p.name }}</option>
                </select>
              </label>
              <label v-if="planning || !draft.subject"
                ><span class="control-label">{{ l('production') }}</span>
                <select class="control-select" v-model="draft.serial">
                  <option :value="false">{{ l('parallel') }}</option>
                  <option :value="true">{{ l('serial') }}</option>
                </select>
              </label>
            </div>
            <div class="contents">
              <div v-for="field in limitFields" :key="field">
                <label>
                  <span class="control-label">{{ l(field) }}</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    v-model.number="draft[field]"
                    :required="field !== 'maxDeaths'"
                    class="control-input"
                    :placeholder="field === 'maxDeaths' ? l('any') : '0'"
                  />
                </label>
              </div>
            </div>
            <div class="flex flex-wrap gap-x-6 gap-y-2 col-span-full">
              <label v-if="!growth" class="flex items-center gap-2"
                ><input type="checkbox" v-model="draft.strict" /> {{ l('strict') }}</label
              >
              <label class="flex items-center gap-2"
                ><input type="checkbox" v-model="draft.noManaLoss" /> {{ l('noManaLoss') }}</label
              >
            </div>

            <div class="contents">
              <label v-for="key in ['maxXpLoss', 'maxDeathIncrease', 'maxManaPercent']" :key="key">
                <span class="control-label">{{ l(key) }}</span>
                <input
                  class="control-input"
                  type="number"
                  min="0"
                  :max="key === 'maxDeathIncrease' ? undefined : 100"
                  step="any"
                  :disabled="key === 'maxManaPercent' && draft.noManaLoss"
                  :placeholder="l('any')"
                  :value="key === 'maxManaPercent' && draft.noManaLoss ? 0 : draft[key]"
                  @input="draft[key] = $event.target.value === '' ? '' : $event.target.valueAsNumber"
                />
              </label>
            </div>
          </div>
        </details>
      </fieldset>
      <dl v-if="!settingsOpen" class="surface-panel supply-overview" :class="{ 'route-overview': planning }">
        <div v-if="!planning">
          <dt class="control-label">{{ l('party') }}</dt>
          <dd>{{ party.map((p) => p.name).join(' / ') }}</dd>
        </div>
        <div v-if="!planning">
          <dt class="control-label">{{ l('combatDuration') }}</dt>
          <dd class="tabular-nums">{{ draft.hours }} h</dd>
        </div>
        <div>
          <dt class="control-label">{{ l('zones') }}</dt>
          <dd>{{ zoneSummary }}</dd>
        </div>
        <div>
          <dt class="control-label">{{ l('supplyMode') }}</dt>
          <dd>{{ supplyMode }}</dd>
        </div>
        <div v-if="supplyLimits" class="col-span-full border-t border-border pt-3">
          <dt class="inline font-semibold">{{ l('filters') }}</dt>
          <dd class="inline text-muted-foreground">· {{ supplyLimits }}</dd>
        </div>
      </dl>
      <fieldset
        v-if="party.length"
        v-show="settingsOpen"
        id="ironcow-profiles"
        :disabled="running"
        class="min-w-0 surface-panel supply-profiles"
      >
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 ref="profiles" tabindex="-1" class="font-semibold flex items-center gap-2 scroll-mt-20 text-base">
            <Backpack class="size-4 text-primary" aria-hidden="true" />{{ l('profiles') }}
          </h3>
          <button v-if="!growth" class="button-secondary" type="button" @click="setBatch(!allBatch)">
            {{ l(allBatch ? 'allLong' : 'allBatch') }}
          </button>
        </div>
        <IroncowPlayerOptions
          v-for="p in party"
          :key="p.id"
          :player="p"
          :profile="draft.profiles[p.id]"
          :has-skilling="Boolean(state.sources[p.id]?.skilling)"
          :disabled="running"
          :growth="growth"
          supply
          :future="
            books
              ? draft.books.map((b) => b.ability)
              : growth
                ? draft.growthGoals.filter((g) => g.kind === 'learn' && g.id === p.id).map((g) => g.key)
                : []
          "
          @reset="draft.profiles[p.id] = createIroncowProfile(state.sources[p.id]?.inventory)"
        />
      </fieldset>
      <template #plan>
        <p class="my-2 text-xs leading-5 text-muted-foreground">{{ l('planHint') }}</p>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="button-secondary" :disabled="running" @click="savePlan">
            {{ l('savePlan') }}
          </button>
          <button type="button" class="button-secondary" :disabled="running || !saved" @click="restorePlan">
            {{ l('restorePlan') }}
          </button>
          <button type="button" class="button-secondary" :disabled="running || !saved" @click="deletePlan">
            {{ l('deletePlan') }}
          </button>
          <span v-if="feedback && feedback !== 'restoredPlan'" role="status">{{ l(feedback) }}</span>
        </div>
      </template>
      <template #action>
        <button
          type="button"
          class="button-secondary"
          :aria-expanded="settingsOpen"
          :aria-controls="party.length ? 'ironcow-conditions ironcow-profiles' : 'ironcow-conditions'"
          :disabled="Boolean(settingsIssue)"
          @click="settingsOpen = !settingsOpen"
        >
          {{ l(settingsOpen ? 'hideSettings' : 'editSettings') }}
          <ChevronDown class="size-4" :class="settingsOpen && 'rotate-180'" aria-hidden="true" />
        </button>
        <button
          v-if="!running || currentRun"
          type="button"
          :class="running ? 'button-danger' : 'button-primary'"
          :disabled="running ? runtime.cancelled : Boolean(issue)"
          @click="toggleRun"
        >
          <component :is="running ? Square : Play" class="size-4" aria-hidden="true" />
          {{ l(running ? 'stop' : runLabel) }}
        </button>
      </template>
      <template #coverage>
        <span
          v-if="!running && !growth && (!(items || books) || targets.length)"
          class="text-xs tabular-nums text-muted-foreground border-l border-border pl-3"
          >{{ matches.length }} {{ l(matches.length === 1 ? 'onePlace' : 'places') }}</span
        >
      </template>
      <template #status>
        <div v-if="!running || currentRun" class="supply-status">
          <span v-if="!running && settingsIssue" role="status" class="text-sm font-medium">{{ l(settingsIssue) }}</span>
          <span v-else-if="!issue && currentRun && runtime.error" role="alert" class="text-destructive">{{
            l(runtime.error)
          }}</span>
          <span
            v-else-if="!issue && currentRun && runtime.phase && !(runtime.phase === 'done' && (stale || report?.error))"
            role="status"
            class="text-muted-foreground"
          >
            <template v-if="running && runtime.stage">{{ l('stage') }} {{ runtime.stage }} · </template>
            {{ l(runtime.phase) }}
            <template v-if="running && runtime.total">{{ runtime.completed }} / {{ runtime.total }}</template>
          </span>
          <progress
            v-if="running && runtime.total"
            class="h-2 min-w-32 flex-1 accent-primary"
            :aria-label="l('progress')"
            :value="runtime.completed"
            :max="runtime.total"
          />
          <button
            v-if="report && !running"
            type="button"
            class="ml-auto font-medium text-primary hover:underline"
            @click="showResults"
          >
            {{ l('viewResults') }}
          </button>
        </div>
      </template>
    </IroncowOptimizerLayout>
    <div
      v-if="report"
      ref="results"
      tabindex="-1"
      role="region"
      :aria-label="l(planning ? 'bookResult' : 'results')"
      class="scroll-mt-20"
    >
      <IroncowReport
        :key="draft.goal + runtime.runId"
        :report="report"
        :stale="stale"
        :draft="draft"
        :running="running"
        @verify="runIroncow(simulator, true)"
        @adjust="adjust"
      />
    </div>
  </section>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { Backpack, ChevronDown, Play, Settings2, SlidersHorizontal, Square } from '@lucide/vue';
import { useRoute, useRouter } from 'vue-router';
import { useSimulatorStore } from '../../stores/simulatorStore.js';
import { LEVEL_KEYS, abilityBookInfoByAbilityHrid } from '../../shared/gameDataIndex.js';
import { missingBooks } from '../../services/ironcowBookPlanner.js';
import {
  createIroncowDraft,
  ironcowSignature,
  ironcowInput,
  ironcowValidation,
  runIroncow,
  stopIroncow,
} from '../../services/ironcowOptimizer.js';
import { createIroncowProfile } from '../../services/ironcowCandidates.js';
import { hasIroncowPlan, saveIroncowPlan, restoreIroncowPlan, deleteIroncowPlan } from '../../services/ironcowPlans.js';
import { ironcowZones } from '../../services/ironcowSearch.js';
import { useIroncowText } from '../composables/useIroncowText.js';
import IroncowZoneScope from '../components/ironcow/IroncowZoneScope.vue';
import IroncowZonePicker from '../components/ironcow/IroncowZonePicker.vue';
import IroncowOptimizerLayout from '../components/ironcow/IroncowOptimizerLayout.vue';
import IroncowItems from '../components/ironcow/IroncowItems.vue';
import IroncowPlayerOptions from '../components/ironcow/IroncowPlayerOptions.vue';
import IroncowGrowth from '../components/ironcow/IroncowGrowth.vue';
import IroncowBooks from '../components/ironcow/IroncowBooks.vue';
import IroncowReport from '../components/ironcow/IroncowReport.vue';

const simulator = useSimulatorStore();
const route = useRoute();
const router = useRouter();
const state = simulator.ironcowOptimizer;
const saved = ref(hasIroncowPlan());
const feedback = ref('');
const restoreNotice = ref(null);
watch(
  [() => route.meta.ironcowGoal, () => state.draft],
  ([goal, current]) => {
    if (!goal) return;
    if (!current) state.draft = createIroncowDraft(simulator.players, state.sources);
    if (state.draft.goal !== goal || !current) feedback.value = '';
    state.draft.goal = goal;
  },
  { immediate: true },
);
const draft = computed(() => state.draft);
const report = computed(() => state.reports[draft.value.goal]);
const runtime = state.runtime;
const currentRun = computed(() => runtime.goal === draft.value.goal);
const running = computed(() => runtime.isRunning);
const { l, t, getActionName, getSkillName, number } = useIroncowText();
const items = computed(() => draft.value.goal === 'items');
const xp = computed(() => draft.value.goal === 'xp');
const books = computed(() => draft.value.goal === 'books');
const growth = computed(() => draft.value.goal === 'growth');
const planning = computed(() => growth.value || books.value);
const results = ref(null);
function showResults() {
  results.value?.focus({ preventScroll: true });
  results.value?.scrollIntoView({ block: 'start' });
}
const roundSummary = computed(() => {
  const { sampleHours, quick, top, refine } = draft.value;
  return t('common:ironcowOptimizer.roundSummary', '', { hours: sampleHours, quick, top, refine });
});
const party = computed(() => simulator.players.filter((p) => draft.value.memberIds.includes(p.id)));
const allBatch = computed(() => party.value.every((p) => draft.value.profiles[p.id].batch));
const supplyMode = computed(() => {
  if (growth.value) return l('growthSupply');
  if (allBatch.value) return l('batch');
  return l(party.value.some((p) => draft.value.profiles[p.id].batch) ? 'mixedSupply' : 'long');
});
function setBatch(batch) {
  for (const p of party.value) draft.value.profiles[p.id].batch = batch;
}
const runLabel = computed(() => {
  if (!planning.value) return 'run';
  return report.value ? 'replan' : 'plan';
});
const input = computed(() => ironcowInput(simulator));
const targets = computed(() => {
  if (items.value) return draft.value.items;
  if (!books.value) return [];
  return draft.value.books
    .filter((book) => party.value.some((p) => missingBooks(book, p.id) > 0))
    .map((book) => abilityBookInfoByAbilityHrid[book.ability].itemHrid);
});
const matches = computed(() => ironcowZones(draft.value, targets.value));
const issue = computed(() => {
  if (draft.value.minTier > draft.value.maxTier) return 'tierRange';
  if (planning.value && draft.value.deadline !== '' && !(draft.value.deadline > 0)) return 'deadlineInput';
  return ironcowValidation(input.value) || (!planning.value && !matches.value.length ? 'noZones' : '');
});
const page = ref(null);
const settingsOpen = ref(false);
// Keep corrections next to the visible targets. Only expand settings for errors inside them.
const settingsIssue = computed(() => {
  if (items.value && ['selectItems', 'weights', 'noZones'].includes(issue.value)) return '';
  if (books.value && ['noPlayers', 'three', 'selectBooks', 'bookRange', 'deadlineInput'].includes(issue.value))
    return '';
  if (growth.value && ['noPlayers', 'growthInvalid', 'deadlineInput'].includes(issue.value)) return '';
  return issue.value;
});
watch(
  [() => draft.value.goal, settingsIssue],
  async ([goal, error], [previousGoal]) => {
    if (goal !== previousGoal) settingsOpen.value = false;
    if (error) settingsOpen.value = true;
    // A shared draft can arrive with invalid fields inside closed sections.
    if (error !== 'invalid') return;
    await nextTick();
    if (!page.value) return;
    for (const section of page.value.querySelectorAll(
      'fieldset details:has(input:invalid, input[aria-invalid="true"])',
    )) {
      section.open = true;
    }
  },
  { immediate: true },
);
const xpSkill = ref(null);
const limits = ref(null);
const profiles = ref(null);
async function adjust(target) {
  if (target === 'growthEdit' && growth.value) {
    const row = page.value.querySelectorAll('.growth-goal')[report.value.completed];
    row?.focus();
    return;
  }
  if (target === 'deadlineInput' && planning.value) {
    const deadline = page.value.querySelector('#ironcow-deadline');
    if (books.value) deadline.closest('details').open = true;
    await nextTick();
    deadline.focus();
    return;
  }
  if (target === 'skill' && xpSkill.value) {
    xpSkill.value.focus();
    return;
  }
  settingsOpen.value = true;
  await nextTick();
  if (target === 'filters') {
    limits.value.open = true;
    limits.value.querySelector('summary').focus();
  } else if (target === 'profiles') profiles.value?.focus();
  else document.getElementById('ironcow-zone-scope')?.focus();
}
const zoneSummary = computed(() => {
  const { zones, scope, minTier, maxTier } = draft.value;
  const map = zones.length === 1 ? getActionName(zones[0]) : l(scope);
  const selected = zones.length > 1 ? ' · ' + zones.length + ' ' + l('specified') : '';
  return map + selected + ' · T' + minTier + (minTier === maxTier ? '' : '–' + maxTier);
});
const filterSummary = computed(() => {
  const d = draft.value;
  const subject = !planning.value && party.value.find((p) => p.id === d.subject);
  const subjectName = subject ? subject.name : l('all');
  const scoring = subject ? [subjectName] : [subjectName, l(d.serial ? 'serial' : 'parallel')];
  const labels = [];
  if (d.strict || growth.value) labels.push(l('strict'));
  if (d.noManaLoss) labels.push(l('noManaLoss'));
  const count = [
    ...(d.goal === 'supply' ? [d.minKills !== 0, d.minXp !== 0] : []),
    d.maxDeaths !== '',
    d.maxXpLoss !== '',
    d.maxDeathIncrease !== '',
    !d.noManaLoss && d.maxManaPercent !== '',
  ].filter(Boolean).length;
  if (count) labels.push(count + ' ' + l(count === 1 ? 'activeLimit' : 'activeLimits'));
  const text = [...scoring, ...labels].join(' · ');
  // The XP target already names the selected player above the overview.
  const showScoring = subject ? !xp.value : d.serial;
  return { subjectName, text, custom: showScoring ? text : labels.join(' · ') };
});
const supplyLimits = computed(() => {
  const labels = [];
  if (filterSummary.value.custom) labels.push(filterSummary.value.custom);
  for (const player of party.value) {
    const { forbidden, required } = draft.value.profiles[player.id];
    if (forbidden.length) labels.push(player.name + ' ' + l('ban') + ' ' + forbidden.length);
    if (required.length) labels.push(player.name + ' ' + l('required') + ' ' + required.length);
  }
  return labels.join(' · ');
});
function toggleRun() {
  if (running.value) return stopIroncow(simulator);
  feedback.value = '';
  return runIroncow(simulator);
}
function savePlan() {
  const error = ironcowValidation(ironcowInput(simulator));
  if (error) {
    feedback.value = error;
    return;
  }
  if (hasIroncowPlan() && !window.confirm(l('overwritePlan'))) return;
  feedback.value = saveIroncowPlan(draft.value, state.sources);
  saved.value = hasIroncowPlan();
}
async function restorePlan() {
  const result = restoreIroncowPlan(simulator.players, state.sources, draft.value);
  if (result.error) {
    feedback.value = result.error;
    return;
  }
  if (!window.confirm(l('confirmRestore'))) return;
  if (result.draft.goal !== draft.value.goal) {
    await router.push({ name: `ironcow-${result.draft.goal}` });
    if (route.meta.ironcowGoal !== result.draft.goal) return;
  }
  state.draft = result.draft;
  state.reports = {};
  runtime.phase = runtime.error = '';
  feedback.value = 'restoredPlan';
  await nextTick();
  restoreNotice.value?.focus();
}
function deletePlan() {
  if (!window.confirm(l('confirmDelete'))) return;
  feedback.value = deleteIroncowPlan() ? 'planDeleted' : 'planUnavailable';
  saved.value = hasIroncowPlan();
}
const stale = computed(() =>
  Boolean(report.value && (issue.value || ironcowSignature(input.value) !== report.value.signature)),
);
const simulationRanges = {
  sampleHours: [1, 168],
  quick: [1, 10],
  top: [1, 32],
  refine: [1, 30],
  extraRounds: [0, 20],
  pairBudget: [0, 32],
};
const limitFields = computed(() => ['maxDeaths', ...(draft.value.goal === 'supply' ? ['minKills', 'minXp'] : [])]);
function checkSubject() {
  if (!draft.value.memberIds.includes(draft.value.subject)) draft.value.subject = '';
}
</script>
<style scoped>
.ironcow :deep(input[type='checkbox']) {
  accent-color: var(--primary);
  width: 1rem;
  height: 1rem;
  vertical-align: middle;
}
.ironcow :deep(summary:focus-visible),
.ironcow :deep(h3:focus),
.ironcow :deep(button:focus-visible) {
  outline: 2px solid var(--ring);
  outline-offset: 3px;
}
.supply-page {
  container-type: inline-size;
}
.supply-overview {
  display: grid;
  grid-template-columns: 1.5fr 1fr 1.5fr 1fr;
  gap: 0.875rem 1.25rem;
  overflow-wrap: anywhere;
}
.supply-overview dd {
  font-weight: 500;
}
.route-overview {
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
}
.supply-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
  font-size: 0.8125rem;
}
.supply-status:empty {
  display: none;
}
.supply-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(18rem, 32%);
  column-gap: 1.5rem;
  padding-bottom: 0;
}
.party-list,
.hour-presets {
  display: grid;
  gap: 0.5rem;
  margin-bottom: 1rem;
  grid-template-columns: repeat(5, minmax(0, 1fr));
}
.party-list label {
  min-height: 2.25rem;
  padding: 0.375rem 0.625rem;
  border: 1px solid var(--border);
  border-radius: calc(var(--radius) - 2px);
  cursor: pointer;
}
.supply-page :deep(input[type='checkbox']) {
  flex: none;
}
.party-list label:has(:checked) {
  background: color-mix(in oklab, var(--primary) 8%, var(--card));
  border-color: color-mix(in oklab, var(--primary) 68%, var(--border));
  font-weight: 600;
}
.party-list label:has(input[disabled]) {
  cursor: default;
  color: var(--muted-foreground);
}
.hour-presets {
  grid-template-columns: minmax(4rem, 1.6fr) repeat(4, minmax(0, 1fr));
  gap: 0.375rem;
}
.hour-presets button {
  padding-inline: 0.125rem;
  white-space: nowrap;
}
.supply-page :deep(fieldset :is(input:invalid, [aria-invalid='true'])) {
  border-color: var(--destructive);
}
.party-list label:hover,
.hour-presets button:enabled:hover {
  border-color: var(--primary);
}
.supply-form > details {
  grid-column: 1 / -1;
  min-width: 0;
  scroll-margin-top: 4rem;
}
.supply-form > details:first-of-type {
  margin-top: 1rem;
}
.supply-form > details[open] {
  padding-bottom: 1rem;
}
.supply-form > details > summary {
  display: grid;
  grid-template-columns: auto minmax(8rem, auto) 1fr auto;
  align-items: center;
  gap: 0.625rem;
  min-height: 3rem;
  padding-block: 0.625rem;
}
.supply-form > details > summary:hover,
.supply-form > details[open] > summary > svg:first-child {
  color: var(--primary);
}
.supply-form > details[open] > summary > svg:last-child {
  transform: rotate(180deg);
}
.supply-form summary span {
  overflow-wrap: anywhere;
}
.supply-numbers,
.supply-limits {
  display: grid;
  align-items: end;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.875rem 1rem;
  padding-top: 0.25rem;
}
.supply-limits > .supply-subject {
  grid-column: 1 / -1;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.supply-limits :is(div, label) {
  min-width: 0;
}
.supply-profiles {
  padding-bottom: 0;
}
@container (width < 56rem) {
  .supply-form {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container (34rem <= width < 56rem) {
  .supply-form:has(.supply-zones:not(.single)) {
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
    column-gap: 1rem;
  }
  .supply-form:has(.single) .hour-presets {
    max-width: 22rem;
  }
  .supply-form > .party-options {
    grid-column: 1 / -1;
  }
}
@container (width < 44rem) {
  .supply-overview {
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  }
  .supply-form > details > summary {
    grid-template-columns: auto 1fr auto;
    gap: 0.25rem 0.625rem;
  }
  .supply-form > details > summary > span:last-of-type {
    grid-column: 2;
  }
  .supply-form > details > summary > svg:last-child {
    grid-row: 1 / 3;
    grid-column: 3;
  }
  .supply-numbers {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@container (width < 36rem) {
  .party-list {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .supply-limits > .supply-subject,
  .supply-limits {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container (width < 24rem) {
  .supply-overview {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 0.625rem;
  }
  .supply-overview > div:not(.col-span-full) {
    display: grid;
    grid-template-columns: 6rem minmax(0, 1fr);
    gap: 0.5rem;
    align-items: baseline;
  }
  .supply-overview dt {
    margin: 0;
  }
  .party-list {
    grid-template-columns: repeat(auto-fit, minmax(6.25rem, 1fr));
  }
}
</style>
